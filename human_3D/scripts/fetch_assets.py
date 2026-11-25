#!/usr/bin/env python3
"""Download character assets via GitHub REST API (git blob endpoint).

The sandbox can reach api.github.com but not raw.githubusercontent.com, so we
fetch the base64 blob through the API and decode locally. No third-party deps.
"""
import base64
import json
import os
import subprocess
import sys

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")

# (label, repo, path-in-repo, ref, output filename)
ASSETS = [
    ("MetaHuman/Mixamo - Michelle (semi-realistic female)", "mrdoob/three.js",
     "examples/models/gltf/Michelle.glb", "dev", "metahuman_michelle.glb"),
    ("Mixamo - Soldier (realistic low-poly soldier)", "mrdoob/three.js",
     "examples/models/gltf/Soldier.glb", "dev", "mixamo_soldier.glb"),
    ("Photogrammetry - Lee Perry Smith (real human head scan)", "mrdoob/three.js",
     "examples/models/gltf/LeePerrySmith/LeePerrySmith.glb", "dev", "scan_lee_perry_smith.glb"),
    ("Cartoon - Xbot (stylized full body)", "mrdoob/three.js",
     "examples/models/gltf/Xbot.glb", "dev", "cartoon_xbot.glb"),
    ("Cartoon robot - RobotExpressive", "mrdoob/three.js",
     "examples/models/gltf/RobotExpressive/RobotExpressive.glb", "dev", "robot_expressive.glb"),
    ("Face capture - facecap", "mrdoob/three.js",
     "examples/models/gltf/facecap.glb", "dev", "facecap.glb"),
]

LICENSES = [
    ("mrdoob/three.js", "examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt",
     "dev", "LICENSE_scan_lee_perry_smith.txt"),
    ("mrdoob/three.js", "examples/models/gltf/RobotExpressive/README.md",
     "dev", "LICENSE_robot_expressive.txt"),
]


def api(url):
    p = subprocess.run(
        ["curl", "-sS", "--max-time", "90", "--noproxy", "*", url],
        capture_output=True, text=True,
    )
    if p.returncode != 0 or not p.stdout.strip():
        raise RuntimeError(f"curl failed: {p.stderr[:200]}")
    return json.loads(p.stdout)


def fetch(repo, path, ref, out):
    meta = api(f"https://api.github.com/repos/{repo}/contents/{path}?ref={ref}")
    sha = meta["sha"]
    blob = api(f"https://api.github.com/repos/{repo}/git/blobs/{sha}")
    raw = base64.b64decode(blob["content"])
    dst = os.path.join(OUT, out)
    with open(dst, "wb") as f:
        f.write(raw)
    print(f"  {out}: {len(raw)} bytes -> {dst}")
    return len(raw)


def main():
    os.makedirs(OUT, exist_ok=True)
    ok = 0
    for label, repo, path, ref, out in ASSETS:
        print(f"[{label}]")
        try:
            fetch(repo, path, ref, out)
            ok += 1
        except Exception as e:
            print(f"  FAILED: {e}")
    for repo, path, ref, out in LICENSES:
        print(f"[license {out}]")
        try:
            fetch(repo, path, ref, out)
        except Exception as e:
            print(f"  FAILED: {e}")
    print(f"\nDone: {ok}/{len(ASSETS)} assets")


if __name__ == "__main__":
    main()
