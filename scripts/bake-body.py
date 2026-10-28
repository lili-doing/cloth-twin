"""Bake a realistic, rig-ready human body from ANNY (Apache-2.0) into a glTF binary.

Output (public/models/):
  body.glb    ~13.7k verts / 27.4k tris, UVs, 4 joints per vertex, Y-up, 1.0 m tall
  body.json   joint order + template landmarks + torso cross-section profile

The mesh is exported in the app's 19-bone rig order so three.js can bind it to the
existing BodyRig with an identity bind matrix (same trick as buildMannequin()).

Run:  python scripts/bake-body.py
Deps: pip install anny (torch, roma, trimesh, safetensors)
"""

from __future__ import annotations

import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
from anny import Anny

# ---------------------------------------------------------------- constants

# Must match src/three/skeleton.ts boneSpecs() order.
JOINTS = [
    "hips", "spine", "chest", "neck", "head",
    "shoulderL", "upperArmL", "foreArmL", "handL",
    "thighL", "shinL", "footL",
    "shoulderR", "upperArmR", "foreArmR", "handR",
    "thighR", "shinR", "footR",
]
JOINT_INDEX = {n: i for i, n in enumerate(JOINTS)}

# ANNY (MakeHuman naming) -> the app's 19 joints
BONE_MAP: dict[str, str] = {}
for side in ("L", "R"):
    BONE_MAP.update({
        "clavicle." + side: f"shoulder{side}",
        "shoulder01." + side: f"shoulder{side}",
        "upperarm01." + side: f"upperArm{side}",
        "upperarm02." + side: f"upperArm{side}",
        "lowerarm01." + side: f"foreArm{side}",
        "lowerarm02." + side: f"foreArm{side}",
        "wrist." + side: f"hand{side}",
        "upperleg01." + side: f"thigh{side}",
        "upperleg02." + side: f"thigh{side}",
        "lowerleg01." + side: f"shin{side}",
        "lowerleg02." + side: f"shin{side}",
        "foot." + side: f"foot{side}",
    })
    for bone in (
        [f"finger{i}-{k}.{side}" for i in range(1, 6) for k in range(1, 4)]
        + [f"metacarpal{i}.{side}" for i in range(1, 5)]
        + [f"toe{i}-{k}.{side}" for i in range(1, 6) for k in range(1, 4)]
    ):
        BONE_MAP[bone] = f"hand{side}" if "finger" in bone or "metacarpal" in bone else f"foot{side}"

BONE_MAP.update({
    "root": "hips", "pelvis.L": "hips", "pelvis.R": "hips", "spine05": "hips",
    "spine04": "spine", "spine03": "spine",
    "spine02": "chest", "spine01": "chest",
    "neck01": "neck", "neck02": "neck", "neck03": "neck",
    "head": "head", "eye.L": "head", "eye.R": "head",
})

# Target look: young adult woman, ~1.7 m, slim (matches the reference photo).
PHENOTYPES = {
    "gender": 0.0,     # 0 = feminine
    "age": 0.58,       # adult
    "muscle": 0.32,
    "weight": 0.45,
    "height": 0.50,
    "proportions": 0.50,
}

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "models"

# Must match ARM_ANGLE in src/three/skeleton.ts (armFrame).
ARM_TARGET_ANGLE = 0.36


# ---------------------------------------------------------------- mesh build

def build_mesh() -> dict:
    model = Anny(topology="anny", rig="anny").to(dtype=torch.float32)
    pose = torch.eye(4, dtype=torch.float32)[None, None].repeat(1, model.bone_count, 1, 1)
    with torch.no_grad():
        out = model(pose_parameters=pose, phenotype_kwargs=PHENOTYPES)
    verts = out["vertices"][0].numpy().astype(np.float64)
    faces = model.faces.numpy().astype(np.int64)
    ftci = model.face_texture_coordinate_indices.numpy().astype(np.int64)
    uvs = model.texture_coordinates.numpy().astype(np.float64)
    bone_idx = model.vertex_bone_indices.numpy()
    bone_w = model.vertex_bone_weights.numpy().astype(np.float64)
    labels = list(model.bone_labels)
    heads = model.template_bone_heads.numpy().astype(np.float64)

    # ANNY is Z-up with the character facing -Y. Convert to Y-up, facing +Z.
    def to_app(p: np.ndarray) -> np.ndarray:
        return np.stack([p[..., 0], p[..., 2], -p[..., 1]], axis=-1)

    verts = to_app(verts)
    heads = to_app(heads)
    heads_by_joint = {}
    for i, label in enumerate(labels):
        joint = BONE_MAP.get(label)
        if joint and joint not in heads_by_joint:
            heads_by_joint[joint] = heads[i]

    # per-vertex 4-influence weights in the app's joint order
    n = len(verts)
    joints = np.zeros((n, 4), dtype=np.uint16)
    weights = np.zeros((n, 4), dtype=np.float64)
    dominant = np.zeros(n, dtype=np.int32)
    for v in range(n):
        acc: dict[int, float] = defaultdict(float)
        for bidx, bw in zip(bone_idx[v], bone_w[v]):
            if bw <= 1e-4:
                continue
            joint = BONE_MAP.get(labels[int(bidx)])
            if joint is None:
                continue
            acc[JOINT_INDEX[joint]] += float(bw)
        if not acc:
            acc[JOINT_INDEX["hips"]] = 1.0
        top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
        total = sum(w for _, w in top) or 1.0
        for k, (j, w) in enumerate(top):
            joints[v, k] = j
            weights[v, k] = w / total
        dominant[v] = top[0][0]

    # ANNY's rest pose is a wide A-pose (~39.5 deg from vertical). The app's rig uses
    # 0.36 rad (~20.6 deg), so repose the arms here and keep the runtime fit purely
    # translation + scale (no rotation guesswork, no shoulder shear).
    def arm_repose(side: str) -> None:
        pivot = heads_by_joint[f"upperArm{side}"]
        elbow = heads_by_joint[f"foreArm{side}"]
        dx = abs(elbow[0] - pivot[0])
        dy = abs(elbow[1] - pivot[1])
        current = float(np.arctan2(dx, dy))
        delta = current - ARM_TARGET_ANGLE
        sign = -1.0 if side == "L" else 1.0
        chain = {JOINT_INDEX[f"upperArm{side}"], JOINT_INDEX[f"foreArm{side}"], JOINT_INDEX[f"hand{side}"]}
        w = np.array([sum(wv for jv, wv in zip(joints[v], weights[v]) if jv in chain) for v in range(n)])
        theta = sign * delta * w
        rel_x = verts[:, 0] - pivot[0]
        rel_y = verts[:, 1] - pivot[1]
        c, s = np.cos(theta), np.sin(theta)
        verts[:, 0] = pivot[0] + rel_x * c - rel_y * s
        verts[:, 1] = pivot[1] + rel_x * s + rel_y * c
        names = [f"foreArm{side}", f"hand{side}"]
        for name in names:
            p = heads_by_joint[name]
            rx, ry = p[0] - pivot[0], p[1] - pivot[1]
            a = sign * delta
            heads_by_joint[name] = np.array([
                pivot[0] + rx * np.cos(a) - ry * np.sin(a),
                pivot[1] + rx * np.sin(a) + ry * np.cos(a),
                p[2],
            ])
        print(f"  arm {side}: template {np.degrees(current):.1f} deg -> {np.degrees(ARM_TARGET_ANGLE):.1f} deg")

    arm_repose("L")
    arm_repose("R")

    # Normalize: height -> 1.0, feet on y=0, torso centred on x=0/z=0.
    y0, y1 = verts[:, 1].min(), verts[:, 1].max()
    scale = 1.0 / (y1 - y0)
    verts = np.stack(
        [verts[:, 0], verts[:, 1] - y0, verts[:, 2]], axis=-1
    ) * scale
    heads_n = {k: (v - np.array([0.0, y0, 0.0])) * scale for k, v in heads_by_joint.items()}

    torso = np.isin(dominant, [JOINT_INDEX[j] for j in ("hips", "spine", "chest")])
    z_center = float(np.median(verts[torso][:, 2])) if torso.any() else 0.0
    verts[:, 2] -= z_center
    for k in heads_n:
        heads_n[k] = heads_n[k] - np.array([0.0, 0.0, z_center])

    # Split vertices at UV seams: glTF wants one uv per vertex.
    key_to_new: dict[tuple[int, int], int] = {}
    out_pos, out_uv, out_nrm, out_j, out_w = [], [], [], [], []
    out_faces = np.zeros_like(faces)
    for f in range(len(faces)):
        for k in range(3):
            v = int(faces[f, k])
            t = int(ftci[f, k])
            key = (v, t)
            idx = key_to_new.get(key)
            if idx is None:
                idx = len(out_pos)
                key_to_new[key] = idx
                out_pos.append(verts[v])
                out_uv.append(uvs[t])
                out_j.append(joints[v])
                out_w.append(weights[v])
            out_faces[f, k] = idx

    pos = np.array(out_pos)
    uv = np.array(out_uv)
    jj = np.array(out_j, dtype=np.uint16)
    ww = np.array(out_w, dtype=np.float64)
    nn = np.zeros_like(pos)
    tri = pos[out_faces]
    face_n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for k in range(3):
        np.add.at(nn, out_faces[:, k], face_n)
    ln = np.linalg.norm(nn, axis=1, keepdims=True)
    nn = nn / np.where(ln > 1e-9, ln, 1.0)

    return {
        "pos": pos.astype(np.float32),
        "nrm": nn.astype(np.float32),
        "uv": uv.astype(np.float32),
        "joints": jj,
        "weights": ww.astype(np.float32),
        "faces": out_faces.astype(np.uint32),
        "heads": heads_n,
        "dominant": dominant,
        "verts_raw": verts,
        "torso_mask": torso,
    }


def torso_profile(mesh: dict, step: float = 0.01) -> list[dict]:
    """Cross-section of the torso at every `step` of height, for the body-param fit."""
    v = mesh["verts_raw"]
    torso = mesh["torso_mask"]
    out = []
    for y in np.arange(0.05, 0.96, step):
        band = torso & (np.abs(v[:, 1] - y) < step * 1.5)
        if band.sum() < 20:
            continue
        x = np.abs(v[band, 0])
        z = np.abs(v[band, 2])
        out.append({
            "y": round(float(y), 4),
            "rx": round(float(np.percentile(x, 97)), 4),
            "rz": round(float(np.percentile(z, 97)), 4),
        })
    return out


# ---------------------------------------------------------------- glb writer

def write_glb(mesh: dict, path: Path) -> None:
    pos, nrm, uv = mesh["pos"], mesh["nrm"], mesh["uv"]
    jj, ww, faces = mesh["joints"], mesh["weights"], mesh["faces"]
    n = len(pos)

    blobs = [
        pos.reshape(-1).astype(np.float32),
        nrm.reshape(-1).astype(np.float32),
        uv.reshape(-1).astype(np.float32),
        jj.reshape(-1).astype(np.uint16),
        ww.reshape(-1).astype(np.float32),
        faces.reshape(-1).astype(np.uint32),
    ]
    specs = [
        (5126, "VEC3", n, 34962),
        (5126, "VEC3", n, 34962),
        (5126, "VEC2", n, 34962),
        (5123, "VEC4", n, 34962),
        (5126, "VEC4", n, 34962),
        (5125, "SCALAR", len(faces) * 3, 34963),
    ]
    names = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0", None]

    buf = bytearray()
    views, accessors = [], []
    for blob, (ctype, atype, count, target) in zip(blobs, specs):
        raw = blob.tobytes()
        while len(buf) % 4:
            buf += b"\0"
        offset = len(buf)
        buf += raw
        views.append({
            "buffer": 0, "byteOffset": offset, "byteLength": len(raw),
            "target": target,
        })
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": count, "type": atype}
        if ctype == 5126:
            acc["min"] = [float(x) for x in blob.reshape(count, -1).min(0)]
            acc["max"] = [float(x) for x in blob.reshape(count, -1).max(0)]
        if ctype == 5123 or ctype == 5125:
            acc["min"] = [int(blob.min())]
            acc["max"] = [int(blob.max())]
        accessors.append(acc)
    while len(buf) % 4:
        buf += b"\0"

    attributes = {names[i]: i for i in range(5)}
    gltf = {
        "asset": {"version": "2.0", "generator": "clothtwin bake-body (ANNY)"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "body", "mesh": 0}],
        "meshes": [{"name": "body", "primitives": [{
            "attributes": attributes,
            "indices": 5,
            "mode": 4,
            "material": 0,
        }]}],
        "materials": [{
            "name": "skin",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.86, 0.68, 0.60, 1.0],
                "metallicFactor": 0.0,
                "roughnessFactor": 0.62,
            },
            "doubleSided": False,
        }],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(buf)}],
    }

    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    total = 12 + 8 + len(js) + 8 + len(buf)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack("<II", len(buf), 0x004E4942))
        f.write(buf)


# ---------------------------------------------------------------- preview

def render(mesh: dict, path: Path, yaw: float = 0.0, size=(560, 900), crop: tuple[float, float] | None = None) -> None:
    """Tiny software rasteriser: enough to eyeball silhouette, face and proportions."""
    from PIL import Image

    v = mesh["pos"].astype(np.float64)
    f = mesh["faces"].astype(np.int64)
    ca, sa = np.cos(yaw), np.sin(yaw)
    x = v[:, 0] * ca - v[:, 2] * sa
    z = v[:, 0] * sa + v[:, 2] * ca
    W, H = size
    pad = 0.04
    y_lo, y_hi = crop if crop else (0.0, 1.0)
    ppu = H * (1 - 2 * pad) / (y_hi - y_lo)
    sx = W / 2 + x * ppu
    sy = H * (1 - pad) - (v[:, 1] - y_lo) * ppu
    depth = z
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    light = np.array([-0.35, 0.45, 0.82])
    light /= np.linalg.norm(light)
    lam = np.clip(n @ light, 0, 1) * 0.75 + 0.25
    base = np.array([205, 168, 148], dtype=np.float64) / 255.0
    color = (lam[:, None] * base[None, :]) ** (1 / 2.2)

    img = np.zeros((H, W, 3))
    zbuf = np.full((H, W), -1e9)
    for i in range(len(f)):
        p = np.stack([sx[f[i]], sy[f[i]]], axis=1)
        x0, x1 = int(max(0, p[:, 0].min())), int(min(W - 1, p[:, 0].max() + 1))
        y0, y1 = int(max(0, p[:, 1].min())), int(min(H - 1, p[:, 1].max() + 1))
        if x1 <= x0 or y1 <= y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        d = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if abs(d) < 1e-9:
            continue
        w0 = ((p[1, 0] - xs) * (p[2, 1] - ys) - (p[2, 0] - xs) * (p[1, 1] - ys)) / d
        w1 = ((p[2, 0] - xs) * (p[0, 1] - ys) - (p[0, 0] - xs) * (p[2, 1] - ys)) / d
        w2 = 1 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        zz = w0 * depth[f[i, 0]] + w1 * depth[f[i, 1]] + w2 * depth[f[i, 2]]
        zz = np.where(inside, zz, -1e9)
        sub = zbuf[y0:y1, x0:x1]
        win = zz > sub
        sub[win] = zz[win]
        img[y0:y1, x0:x1][win] = color[i]

    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mesh = build_mesh()
    write_glb(mesh, OUT_DIR / "body.glb")

    profile = torso_profile(mesh)
    meta = {
        "source": "ANNY 0.6.1 (Apache-2.0), MakeHuman-derived mesh",
        "height": 1.0,
        "joints": JOINTS,
        "jointHeads": {k: [round(float(c), 4) for c in v] for k, v in mesh["heads"].items()},
        "torsoProfile": profile,
        "vertexCount": int(len(mesh["pos"])),
        "triangleCount": int(len(mesh["faces"])),
    }
    (OUT_DIR / "body.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")

    ref = Path(__file__).resolve().parent.parent / "tmp" / "avatar-ref"
    ref.mkdir(parents=True, exist_ok=True)
    render(mesh, ref / "body-front.png", yaw=0.0)
    render(mesh, ref / "body-side.png", yaw=np.pi / 2 * 0.75)
    render(mesh, ref / "body-head.png", yaw=0.0, size=(480, 480), crop=(0.84, 1.0))
    print("wrote", OUT_DIR / "body.glb", (OUT_DIR / "body.glb").stat().st_size, "bytes")
    print("verts", meta["vertexCount"], "tris", meta["triangleCount"], "profile rows", len(profile))


if __name__ == "__main__":
    main()
