#!/usr/bin/env python3
"""Convert MakeHuman CC0 base OBJ into a self-contained GLB, and inspect all GLBs.

Zero third-party dependencies: hand-rolled OBJ parser + minimal glTF 2.0 writer.
"""
import json
import os
import struct

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(BASE, "assets")


def convert_obj_to_glb(obj_path, glb_path):
    positions, uvs, normals = [], [], []
    # Face records hold (pos_idx, uv_idx, norm_idx) triples, 1-based -> 0-based.
    faces = []
    with open(obj_path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                p = line.split()
                positions.append((float(p[1]), float(p[2]), float(p[3])))
            elif line.startswith("vt "):
                p = line.split()
                uvs.append((float(p[1]), float(p[2])))
            elif line.startswith("vn "):
                p = line.split()
                normals.append((float(p[1]), float(p[2]), float(p[3])))
            elif line.startswith("f "):
                parts = line.split()[1:]
                tri = []
                for tok in parts:
                    s = tok.split("/")
                    pi = int(s[0]) - 1 if s[0] else -1
                    ui = int(s[1]) - 1 if len(s) > 1 and s[1] else -1
                    ni = int(s[2]) - 1 if len(s) > 2 and s[2] else -1
                    tri.append((pi, ui, ni))
                for k in range(1, len(tri) - 1):
                    faces.append((tri[0], tri[k], tri[k + 1]))

    # De-index into flat arrays (attributes share one index stream).
    out_pos, out_uv, out_norm, idx = [], [], [], []
    for a, b, c in faces:
        for v in (a, b, c):
            pi, ui, ni = v
            out_pos.extend(positions[pi])
            out_uv.extend(uvs[ui] if 0 <= ui < len(uvs) else (0.0, 0.0))
            out_norm.extend(normals[ni] if 0 <= ni < len(normals) else (0.0, 0.0, 1.0))
            idx.append(len(idx))

    def pad4(b):
        return b + b"\x00" * ((4 - len(b) % 4) % 4)

    pos_b = struct.pack("<%df" % len(out_pos), *out_pos)
    uv_b = struct.pack("<%df" % len(out_uv), *out_uv)
    norm_b = struct.pack("<%df" % len(out_norm), *out_norm)
    idx_b = struct.pack("<%dI" % len(idx), *idx)

    # glTF accessor min/max for POSITION is required.
    xs = out_pos[0::3]; ys = out_pos[1::3]; zs = out_pos[2::3]
    mn = [min(xs), min(ys), min(zs)]
    mx = [max(xs), max(ys), max(zs)]

    buffer = pad4(pos_b + uv_b + norm_b + idx_b)
    bpos = 0
    buv = len(pad4(pos_b))
    bnorm = buv + len(pad4(uv_b))
    bidx = bnorm + len(pad4(norm_b))

    gltf = {
        "asset": {"version": "2.0", "generator": "ClothTwin human_3D OBJ->GLB (CC0 MakeHuman base)"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "MakeHumanBase"}],
        "meshes": [{"name": "MakeHumanBase", "primitives": [{
            "attributes": {"POSITION": 0, "TEXCOORD_0": 1, "NORMAL": 2},
            "indices": 3, "material": 0,
        }]}],
        "materials": [{
            "name": "NeutralSkin",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.82, 0.68, 0.60, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.85,
            },
            "doubleSided": True,
        }],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(out_pos)//3, "type": "VEC3", "min": mn, "max": mx},
            {"bufferView": 1, "componentType": 5126, "count": len(out_uv)//2, "type": "VEC2"},
            {"bufferView": 2, "componentType": 5126, "count": len(out_norm)//3, "type": "VEC3"},
            {"bufferView": 3, "componentType": 5125, "count": len(idx), "type": "SCALAR"},
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": bpos, "byteLength": len(pos_b), "target": 34962},
            {"buffer": 0, "byteOffset": buv, "byteLength": len(uv_b), "target": 34962},
            {"buffer": 0, "byteOffset": bnorm, "byteLength": len(norm_b), "target": 34962},
            {"buffer": 0, "byteOffset": bidx, "byteLength": len(idx_b), "target": 34963},
        ],
        "buffers": [{"byteLength": len(buffer)}],
    }
    js = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"))
    total = 12 + 8 + len(js) + 8 + len(buffer)
    with open(glb_path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(js), b"JSON"))
        f.write(js)
        f.write(struct.pack("<I4s", len(buffer), b"BIN\x00"))
        f.write(buffer)
    return len(out_pos)//3, len(idx)//3


def inspect_glb(path):
    with open(path, "rb") as f:
        head = f.read(12)
        if head[:4] != b"glTF":
            return {"error": "not a glb"}
        _, _, _ = struct.unpack("<4sII", head)
        jlen, jtype = struct.unpack("<I4s", f.read(8))
        data = json.loads(f.read(jlen))
    meshes = data.get("meshes", [])
    verts = 0
    for m in meshes:
        for p in m.get("primitives", []):
            ai = p.get("attributes", {}).get("POSITION")
            if ai is not None:
                verts += data["accessors"][ai]["count"]
    return {
        "vertices": verts,
        "meshes": len(meshes),
        "materials": len(data.get("materials", [])),
        "skins": len(data.get("skins", [])),
        "bones": sum(len(s.get("joints", [])) for s in data.get("skins", [])),
        "morphTargets": sum(len(p.get("targets", [])) for m in meshes for p in m.get("primitives", [])),
        "animations": len(data.get("animations", [])),
        "textures": len(data.get("textures", [])),
    }


def main():
    obj = os.path.join(ASSETS, "makehuman_base.obj")
    glb = os.path.join(ASSETS, "makehuman_base.glb")
    if os.path.exists(obj) and not os.path.exists(glb):
        v, tri = convert_obj_to_glb(obj, glb)
        print(f"makehuman_base.glb: {v} verts, {tri} triangles -> {glb}")

    print("\n=== GLB inventory ===")
    report = {}
    for fn in sorted(os.listdir(ASSETS)):
        if fn.lower().endswith(".glb"):
            info = inspect_glb(os.path.join(ASSETS, fn))
            report[fn] = info
            print(f"{fn:34} {json.dumps(info)}")
    with open(os.path.join(ASSETS, "inventory.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()
