"""Bake a procedural skin texture for public/models/body.glb.

No external texture pack is used: the colour comes from anatomy (position in the
normalized body space), rasterised into the MakeHuman UV layout that the ANNY mesh
already carries. Lips, brows, lids, blush and the warmer extremities survive at
2048 px, which is what makes the head stop looking like a statue.

Run: python scripts/bake-skin.py
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GLB = ROOT / "public" / "models" / "body.glb"
OUT = ROOT / "public" / "models" / "skin.jpg"
PREVIEW = ROOT / "tmp" / "avatar-ref" / "skin-texture.jpg"
SIZE = 2048


def load_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    _, _, total = struct.unpack("<III", data[:12])
    off = 12
    js, buf = None, None
    while off < total:
        clen, ctype = struct.unpack("<II", data[off : off + 8])
        off += 8
        chunk = data[off : off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            buf = chunk
    assert js is not None and buf is not None
    return js, buf


COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_accessor(js: dict, buf: bytes, index: int) -> np.ndarray:
    acc = js["accessors"][index]
    bv = js["bufferViews"][acc["bufferView"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    dtype = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    count = acc["count"]
    arr = np.frombuffer(buf, dtype=dtype, count=count * n, offset=start).reshape(count, n)
    return arr


# ------------------------------------------------------------------ colour

BASE = np.array([0.93, 0.795, 0.715])
LIP = np.array([0.78, 0.44, 0.44])
BROW = np.array([0.24, 0.17, 0.14])
LID = np.array([0.72, 0.52, 0.50])
BLUSH = np.array([0.95, 0.68, 0.64])
NAIL = np.array([0.90, 0.66, 0.62])


def gauss(p: np.ndarray, centre: np.ndarray, radii: np.ndarray) -> np.ndarray:
    d = (p - centre) / radii
    return np.exp(-np.einsum("ij,ij->i", d, d))


def paint(p: np.ndarray, face_z: float) -> np.ndarray:
    """p: Nx3 positions in normalized body space (y 0 = feet, 1 = head top)."""
    n = len(p)
    col = np.tile(BASE, (n, 1))
    y, x, z = p[:, 1], p[:, 0], p[:, 2]
    ax = np.abs(x)

    # 面部只在前半球生效，避免后脑勺被画出嘴唇
    front = np.clip((z - (face_z - 0.045)) / 0.02, 0, 1)
    head = np.clip((y - 0.870) / 0.01, 0, 1) * np.clip((0.985 - y) / 0.01, 0, 1)

    def blend(weight: np.ndarray, target: np.ndarray) -> None:
        w = np.clip(weight, 0, 1)[:, None]
        col[:] += (target - col) * w

    # 嘴唇
    lips = gauss(p, np.array([0.0, 0.9055, face_z - 0.006]), np.array([0.021, 0.0075, 0.030]))
    blend(lips * 0.85 * front * head, LIP)
    # 眉
    for sx in (-1.0, 1.0):
        brow = gauss(p, np.array([sx * 0.019, 0.9465, face_z - 0.010]), np.array([0.014, 0.0045, 0.024]))
        blend(brow * 0.9 * front * head, BROW)
    # 上眼睑 / 睫毛线
    for sx in (-1.0, 1.0):
        lid = gauss(p, np.array([sx * 0.017, 0.9335, face_z - 0.008]), np.array([0.012, 0.0035, 0.022]))
        blend(lid * 0.65 * front * head, LID)
    # 鼻尖与鼻翼
    nose = gauss(p, np.array([0.0, 0.9185, face_z - 0.004]), np.array([0.010, 0.007, 0.020]))
    blend(nose * 0.18 * front * head, LIP)
    # 脸颊
    for sx in (-1.0, 1.0):
        cheek = gauss(p, np.array([sx * 0.030, 0.9245, face_z - 0.030]), np.array([0.020, 0.016, 0.045]))
        blend(cheek * 0.30 * front * head, BLUSH)
    # 眼窝阴影
    socket = gauss(p, np.array([0.0, 0.9385, face_z - 0.030]), np.array([0.036, 0.010, 0.040]))
    blend(socket * 0.12 * front * head, LID)

    # 手、脚末端更红润
    hand = np.clip((ax - 0.14) / 0.06, 0, 1) * np.clip((0.68 - y) / 0.05, 0, 1)
    blend(hand * 0.35, NAIL)
    foot = np.clip((0.10 - y) / 0.04, 0, 1)
    blend(foot * 0.30, NAIL)

    # 关节、脖颈轻微压暗
    for cy in (0.574, 0.42, 0.235):
        blend(gauss(p, np.array([0.0, cy, 0.0]), np.array([0.14, 0.016, 0.14])) * 0.05, LID)

    return col


def main() -> None:
    js, buf = load_glb(GLB)
    prim = js["meshes"][0]["primitives"][0]
    pos = read_accessor(js, buf, prim["attributes"]["POSITION"]).astype(np.float64)
    uv = read_accessor(js, buf, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    faces = read_accessor(js, buf, prim["indices"]).reshape(-1, 3).astype(np.int64)

    head_mask = (pos[:, 1] > 0.90) & (pos[:, 1] < 0.95) & (np.abs(pos[:, 0]) < 0.03)
    face_z = float(np.percentile(pos[head_mask, 2], 90)) if head_mask.any() else 0.06
    print(f"face_z={face_z:.4f}  head verts={int(head_mask.sum())}")

    W = H = SIZE
    img = np.empty((H, W, 3), dtype=np.float64)
    img[:] = BASE
    filled = np.zeros((H, W), dtype=bool)

    uvp = uv * np.array([W, H])
    for f in range(len(faces)):
        tri = faces[f]
        u = uvp[tri]
        x0 = max(0, int(np.floor(u[:, 0].min())) - 1)
        x1 = min(W, int(np.ceil(u[:, 0].max())) + 1)
        y0 = max(0, int(np.floor(u[:, 1].min())) - 1)
        y1 = min(H, int(np.ceil(u[:, 1].max())) + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        xs = np.arange(x0, x1) + 0.5
        ys = np.arange(y0, y1) + 0.5
        gx, gy = np.meshgrid(xs, ys)
        ax_, ay_ = u[0, 0], u[1, 0]
        bx_, by_ = u[2, 0] - ax_, u[2, 1] - ay_
        cx_, cy_ = u[0, 0] - ax_, u[0, 1] - ay_
        den = (u[1, 0] - u[0, 0]) * (u[2, 1] - u[0, 1]) - (u[2, 0] - u[0, 0]) * (u[1, 1] - u[0, 1])
        if abs(den) < 1e-9:
            continue
        w0 = ((u[1, 0] - gx) * (u[2, 1] - gy) - (u[2, 0] - gx) * (u[1, 1] - gy)) / den
        w1 = ((u[2, 0] - gx) * (u[0, 1] - gy) - (u[0, 0] - gx) * (u[2, 1] - gy)) / den
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
        if not inside.any():
            continue
        p = w0[..., None] * pos[tri[0]] + w1[..., None] * pos[tri[1]] + w2[..., None] * pos[tri[2]]
        flat = p.reshape(-1, 3)
        col = paint(flat, face_z).reshape(p.shape)
        sub = img[y0:y1, x0:x1]
        sub[inside] = col[inside]
        filled[y0:y1, x0:x1][inside] = True
        del ax_, ay_, bx_, by_, cx_, cy_, den, w0, w1, w2, inside, p, col, sub

    # 细颗粒：纯色最容易显塑料
    rng = np.random.default_rng(7)
    noise = rng.normal(0.0, 0.012, (H, W, 1))
    img = np.clip(img * (1.0 + noise), 0, 1)

    print(f"covered {filled.mean() * 100:.1f}% of the atlas")
    image = (img ** (1 / 1.0) * 255).astype(np.uint8)
    Image.fromarray(image).save(OUT, quality=92, subsampling=0)
    PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(image).resize((768, 768), Image.LANCZOS).save(PREVIEW, quality=90)
    print("wrote", OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
