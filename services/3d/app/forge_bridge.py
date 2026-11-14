"""img2threejs/forge 的接入边界。

设计原则（与 forge 的 fail-closed 约定一致）：
- 脚本只做确定性工作：探测环境、登记任务、返回可复现命令；不评判视觉质量。
- 没接好 forge 时明确返回 mock=True，绝不伪造一个"生成成功"的模型文件。
- 真实生成需要 ObjectSculptSpec（forge 流水线中央产物）+ 逐 pass 的 render 证据，
  由主平台在后续阶段按 grimoire/review/gates_reference.md 驱动，本服务不做越级调用。
"""

from __future__ import annotations

import hashlib
import os
import subprocess
from pathlib import Path
from typing import Any


def forge_root() -> Path | None:
    raw = os.environ.get("FORGE_ROOT", "").strip()
    if not raw:
        return None
    root = Path(raw).expanduser()
    return root if root.is_dir() else None


def probe() -> dict[str, Any]:
    """报告 forge 工具链是否就位，供 /health 与 /3d/jobs 标注。"""
    root = forge_root()
    if root is None:
        return {"available": False, "reason": "FORGE_ROOT 未设置"}
    skill = root / "SKILL.md"
    forge = root / "forge"
    if not (skill.is_file() and forge.is_dir()):
        return {"available": False, "reason": f"{root} 缺少 SKILL.md / forge/"}
    entry = forge / "stage3_build" / "generate_threejs_factory.py"
    return {
        "available": True,
        "root": str(root),
        "entry": str(entry) if entry.is_file() else None,
    }


def run_forge(payload: dict[str, Any]) -> dict[str, Any]:
    """执行一层可验证的适配，返回任务元数据而不是假模型。

    forge 可用时，调用它的 CLI 做一次 --help 探测，确认 Python 工具链真的能起；
    不可用或探测失败时降级为 mock，并在返回值里如实标注。
    """
    status = probe()
    digest = hashlib.sha256(
        repr(sorted((k, str(v)) for k, v in payload.items())).encode("utf-8")
    ).hexdigest()[:16]

    if not status["available"]:
        return {
            "engine": "mock",
            "mock": True,
            "digest": digest,
            "artifact": None,
            "note": "forge 未接入；返回任务占位元数据，未生成任何模型文件",
        }

    entry = status.get("entry")
    if not entry:
        return {
            "engine": "forge",
            "mock": True,
            "digest": digest,
            "artifact": None,
            "note": "forge 目录存在但缺少 stage3 入口，未生成模型",
        }

    try:
        done = subprocess.run(
            ["python3", str(entry), "--help"],
            capture_output=True,
            text=True,
            timeout=20,
            cwd=str(forge_root()),
        )
        reachable = done.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        reachable = False

    return {
        "engine": "forge",
        # 即使工具链可达，也还缺 spec 与逐 pass 证据，因此仍不产出模型
        "mock": True,
        "digest": digest,
        "artifact": None,
        "cliReachable": reachable,
        "next": "主平台需提供 ObjectSculptSpec 后按 forge 的 pass 顺序驱动生成",
    }
