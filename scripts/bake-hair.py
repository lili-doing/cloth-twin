"""Bake a hair shell for public/models/body.glb.

The MakeHuman hair packs are 100-200 MB downloads and the asset host is throttled to
a few KB/s here, so this builds a parametric hair shell instead: a dome that follows
the scalp plus a curtain that falls outside the torso profile. It is intentionally
simple (dark silhouette framing the face), and can be swapped for an MPFB2 hair proxy
later without touching the runtime.

Run: python scripts/bake-hair.py
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BODY = ROOT / "public" / "models" / "body.glb"
META = ROOT / "public" / "models" / "body.json"
OUT = ROOT / "public" / "models" / "hair.glb"
HEAD_JOINT = 4  # JOINTS order: hips, spine, chest, neck, head

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def load_glb(path: Path):
    data = path.read_bytes()
    _, _, total = struct.unpack("<III", data[:12])
    off, js, buf = 12, None, None
    while off < total:
        clen, ctype = struct.unpack("<II", data[off : off + 8])
        off += 8
        chunk = data[off : off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            buf = chunk
    return js, buf


def accessor(js, buf, index):
    acc = js["accessors"][index]
    bv = js["bufferViews"][acc["bufferView"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    arr = np.frombuffer(buf, dtype=COMP[acc["componentType"]], count=acc["count"] * NCOMP[acc["type"]], offset=start)
    return arr.reshape(acc["count"], NCOMP[acc["type"]])


def write_glb(pos: np.ndarray, nrm: np.ndarray, faces: np.ndarray, path: Path) -> None:
    n = len(pos)
    joints = np.full((n, 4), HEAD_JOINT, dtype=np.uint16)
    weights = np.zeros((n, 4), dtype=np.float32)
    weights[:, 0] = 1.0
    blobs = [
        pos.astype(np.float32).reshape(-1),
        nrm.astype(np.float32).reshape(-1),
        joints.reshape(-1),
        weights.reshape(-1),
        faces.astype(np.uint32).reshape(-1),
    ]
    specs = [(5126, "VEC3", n, 34962), (5126, "VEC3", n, 34962), (5123, "VEC4", n, 34962),
             (5126, "VEC4", n, 34962), (5125, "SCALAR", len(faces) * 3, 34963)]
    names = ["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0", None]
    buf = bytearray()
    views, accessors = [], []
    for blob, (ctype, atype, count, target) in zip(blobs, specs):
        raw = blob.tobytes()
        while len(buf) % 4:
            buf += b"\0"
        views.append({"buffer": 0, "byteOffset": len(buf), "byteLength": len(raw), "target": target})
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": count, "type": atype}
        if ctype == 5126:
            arr = blob.reshape(count, -1)
            acc["min"] = [float(v) for v in arr.min(0)]
            acc["max"] = [float(v) for v in arr.max(0)]
        else:
            acc["min"] = [int(blob.min())]
            acc["max"] = [int(blob.max())]
        accessors.append(acc)
        buf += raw
    while len(buf) % 4:
        buf += b"\0"
    gltf = {
        "asset": {"version": "2.0", "generator": "clothtwin bake-hair"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "hair", "mesh": 0}],
        "meshes": [{"name": "hair", "primitives": [{
            "attributes": {names[i]: i for i in range(4)},
            "indices": 4, "mode": 4, "material": 0}]}],
        "materials": [{"name": "hair", "doubleSided": True,
                       "pbrMetallicRoughness": {"baseColorFactor": [0.09, 0.07, 0.06, 1.0],
                                                "metallicFactor": 0.0, "roughnessFactor": 0.55}}],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(buf)}],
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


def smoothstep(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def main() -> None:
    js, buf = load_glb(BODY)
    prim = js["meshes"][0]["primitives"][0]
    pos = accessor(js, buf, prim["attributes"]["POSITION"]).astype(np.float64)
    meta = json.loads(META.read_text(encoding="utf-8"))
    torso = meta["torsoProfile"]

    # 头部半径剖面（只取头部附近的顶点，避开手臂）
    head = pos[(pos[:, 1] > 0.86) & (np.abs(pos[:, 0]) < 0.14)]
    ys = np.arange(0.86, 1.0, 0.005)
    prof_y, prof_rx, prof_rz = [], [], []
    for y in ys:
        band = head[np.abs(head[:, 1] - y) < 0.006]
        if len(band) < 8:
            continue
        prof_y.append(y)
        prof_rx.append(float(np.percentile(np.abs(band[:, 0]), 92)))
        prof_rz.append(float(np.percentile(np.abs(band[:, 2] + 0.008), 92)))
    prof_y = np.array(prof_y)
    prof_rx = np.array(prof_rx)
    prof_rz = np.array(prof_rz)
    crown = float(head[:, 1].max())
    print(f"head profile {len(prof_y)} rows, crown y={crown:.3f}, rx={prof_rx.max():.3f}, rz={prof_rz.max():.3f}")

    torso_y = np.array([p["y"] for p in torso])
    torso_rx = np.array([p["rx"] for p in torso])
    torso_rz = np.array([p["rz"] for p in torso])

    def head_rx(y: float) -> float:
        return float(np.interp(y, prof_y, prof_rx))

    def head_rz(y: float) -> float:
        return float(np.interp(y, prof_y, prof_rz))

    def torso_r(y: float) -> float:
        rx = float(np.interp(y, torso_y, torso_rx))
        rz = float(np.interp(y, torso_y, torso_rz))
        return 0.5 * (rx + rz)

    THICK = 0.011
    SEG = 96
    BOTTOM = 0.848  # 齐下巴的短发
    hairline_front, hairline_side, hairline_back = 0.9525, 0.9075, 0.8925

    def hairline(theta: float) -> float:
        # theta 0 = 正前方
        a = abs(((theta + np.pi) % (2 * np.pi)) - np.pi)
        if a < 0.9:
            return hairline_front
        if a < 1.9:
            return hairline_front + (hairline_side - hairline_front) * smoothstep((a - 0.9) / 1.0)
        return hairline_side + (hairline_back - hairline_side) * smoothstep((a - 1.9) / 1.1)

    thetas = np.linspace(-np.pi, np.pi, SEG, endpoint=False)
    rows = 22
    verts, faces = [], []

    # ---- 头顶穹面：从发际线一路收到头顶 ----
    for i, th in enumerate(thetas):
        y_top = crown + 0.002
        y_bot = hairline(th)
        for j in range(rows + 1):
            t = j / rows
            y = y_bot + (y_top - y_bot) * t
            yc = min(y, crown)
            k = max(0.04, (1 - t) / 0.10) if t > 0.90 else 1.0
            rx = head_rx(yc) + THICK
            rz = head_rz(yc) + THICK
            verts.append((np.sin(th) * rx * k, y, np.cos(th) * rz * k - 0.008))
    for i in range(SEG):
        i2 = (i + 1) % SEG
        for j in range(rows):
            a = i * (rows + 1) + j
            b = i2 * (rows + 1) + j
            faces.append((a, a + 1, b + 1))
            faces.append((a, b + 1, b))

    # ---- 侧后方发帘：露出脸，向下垂到下巴，外侧贴着躯干 -> 短发轮廓 ----
    curtain = [th for th in thetas if abs(((th + np.pi) % (2 * np.pi)) - np.pi) > 0.95]
    c_rows = 14
    base = len(verts)
    for th in curtain:
        y_top = hairline(th)
        base_rx = head_rx(y_top) + THICK * 1.2
        base_rz = head_rz(y_top) + THICK * 1.2
        for j in range(c_rows + 1):
            t = j / c_rows
            y = y_top + (BOTTOM - y_top) * t
            # 发帘只比头略大：跟着下颌走，不要变成套在脖子上的桶
            flare = 0.006 * smoothstep(t)
            taper = 1.0 - 0.10 * smoothstep((t - 0.80) / 0.20)
            rx = (base_rx + flare) * taper
            rz = (base_rz + flare) * taper
            verts.append((np.sin(th) * rx, y, np.cos(th) * rz - 0.010))
    ncol = len(curtain)
    for i in range(ncol - 1):
        for j in range(c_rows):
            a = base + i * (c_rows + 1) + j
            b = base + (i + 1) * (c_rows + 1) + j
            faces.append((a, a + 1, b + 1))
            faces.append((a, b + 1, b))

    v = np.array(verts, dtype=np.float64)
    f = np.array(faces, dtype=np.int64)
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    n = n / np.where(ln > 1e-9, ln, 1.0)

    write_glb(v, n, f, OUT)
    print("wrote", OUT, OUT.stat().st_size // 1024, "KB", len(v), "verts", len(f), "tris")

    # 预览：身体浅灰 + 头发深色
    js2, buf2 = load_glb(BODY)
    prim2 = js2["meshes"][0]["primitives"][0]
    bp = accessor(js2, buf2, prim2["attributes"]["POSITION"]).astype(np.float64)
    bf = accessor(js2, buf2, prim2["indices"]).reshape(-1, 3).astype(np.int64)
    render(bp, bf, v, f, ROOT / "tmp" / "avatar-ref" / "hair-front.png", 0.0)
    render(bp, bf, v, f, ROOT / "tmp" / "avatar-ref" / "hair-side.png", 1.15)


def render(bp, bf, hp, hf, path, yaw, size=(520, 860), crop=(0.55, 1.02)) -> None:
    from PIL import Image

    ca, sa = np.cos(yaw), np.sin(yaw)
    W, H = size
    pad = 0.03
    y0, y1 = crop
    ppu = H * (1 - 2 * pad) / (y1 - y0)
    img = np.zeros((H, W, 3))
    zbuf = np.full((H, W), -1e9)

    def draw(p, f, color):
        x = p[:, 0] * ca - p[:, 2] * sa
        z = p[:, 0] * sa + p[:, 2] * ca
        sx = W / 2 + x * ppu
        sy = H * (1 - pad) - (p[:, 1] - y0) * ppu
        depth = z
        fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-12
        light = np.array([-0.35, 0.45, 0.82])
        light /= np.linalg.norm(light)
        lam = np.clip(fn @ light, 0, 1) * 0.7 + 0.3
        col = lam[:, None] * np.array(color)[None, :]
        for i in range(len(f)):
            tri = f[i]
            px, py = sx[tri], sy[tri]
            xa = int(max(0, px.min()))
            xb = int(min(W - 1, px.max() + 1))
            ya = int(max(0, py.min()))
            yb = int(min(H - 1, py.max() + 1))
            if xb <= xa or yb <= ya:
                continue
            gx, gy = np.meshgrid(np.arange(xa, xb) + 0.5, np.arange(ya, yb) + 0.5)
            d = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0])
            if abs(d) < 1e-9:
                continue
            w0 = ((px[1] - gx) * (py[2] - gy) - (px[2] - gx) * (py[1] - gy)) / d
            w1 = ((px[2] - gx) * (py[0] - gy) - (px[0] - gx) * (py[2] - gy)) / d
            w2 = 1 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not inside.any():
                continue
            zz = w0 * depth[tri[0]] + w1 * depth[tri[1]] + w2 * depth[tri[2]]
            zz = np.where(inside, zz, -1e9)
            sub = zbuf[ya:yb, xa:xb]
            win = zz > sub
            sub[win] = zz[win]
            img[ya:yb, xa:xb][win] = col[i]

    draw(bp, bf, (0.82, 0.78, 0.74))
    draw(hp, hf, (0.07, 0.055, 0.05))
    Image.fromarray((np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(path)


if __name__ == "__main__":
    main()
