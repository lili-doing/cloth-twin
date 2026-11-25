#!/usr/bin/env python3
"""经 GitHub API 逐文件下载 TripoSR 代码（codeload tarball 在本机被中断）。"""
import base64, json, os, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, "triposr", "src")
REPO = "VAST-AI-Research/TripoSR"
REF = "main"

FILES = [
    "README.md", "requirements.txt", "run.py", "gradio_app.py",
    "tsr/__init__.py", "tsr/system.py", "tsr/utils.py", "tsr/bake_texture.py",
    "tsr/models/__init__.py", "tsr/models/isosurface.py", "tsr/models/nerf_renderer.py",
    "tsr/models/network_utils.py",
    "tsr/models/tokenizers/__init__.py", "tsr/models/tokenizers/image.py", "tsr/models/tokenizers/triplane.py",
    "tsr/models/transformer/__init__.py", "tsr/models/transformer/attention.py",
    "tsr/models/transformer/basic_transformer_block.py", "tsr/models/transformer/transformer_1d.py",
]

def api(path):
    p = subprocess.run(["curl", "-sS", "--max-time", "60", "--noproxy", "*", path],
                       capture_output=True, text=True)
    return json.loads(p.stdout)

ok = 0
for rel in FILES:
    try:
        meta = api(f"https://api.github.com/repos/{REPO}/contents/{rel}?ref={REF}")
        if "content" not in meta:
            # 空文件（如 __init__.py）API 也返回 content=""
            raw = b""
        else:
            raw = base64.b64decode(meta["content"])
        out = os.path.join(DST, rel)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(raw)
        ok += 1
        print(f"  {rel}: {len(raw)}B")
    except Exception as e:
        print(f"  FAIL {rel}: {e}")

print(f"\n下载 {ok}/{len(FILES)} 个文件 -> {DST}")
