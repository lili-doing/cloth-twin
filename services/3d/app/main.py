"""ClothTwin Python 3D 微服务（FastAPI）。

职责边界：只负责「接收生成任务 → 异步执行 → 查询任务状态」，
不承载用户/订单/交易业务（那些归 RuoYi 主平台）。
任务执行体在 forge_bridge.py，未接好 forge 时如实返回 mock 元数据。
"""

from __future__ import annotations

import threading
import time
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .forge_bridge import probe, run_forge

app = FastAPI(title="ClothTwin 3D service", version="1.0.0")

JOBS: dict[str, dict[str, Any]] = {}
_LOCK = threading.Lock()


def now_ms() -> int:
    return int(time.time() * 1000)


class JobRequest(BaseModel):
    name: str = "未命名"
    kind: str = "garment"
    imageUrl: str | None = None
    spec: dict[str, Any] | None = None
    note: str | None = None


def _execute(jid: str, payload: dict[str, Any]) -> None:
    with _LOCK:
        JOBS[jid]["status"] = "running"
    try:
        result = run_forge(payload)
        with _LOCK:
            JOBS[jid].update({"status": "succeeded", "result": result,
                              "mock": bool(result.get("mock")), "finishedAt": now_ms()})
    except Exception as exc:  # fail-closed：任何异常都要落到可查询的失败态
        with _LOCK:
            JOBS[jid].update({"status": "failed", "error": str(exc), "finishedAt": now_ms()})


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "ts": now_ms(), "forge": probe(), "jobs": len(JOBS)}


@app.post("/3d/jobs", status_code=201)
def submit(req: JobRequest) -> dict[str, Any]:
    jid = str(uuid.uuid4())
    job: dict[str, Any] = {
        "id": jid,
        "name": req.name,
        "kind": req.kind,
        "status": "queued",
        "createdAt": now_ms(),
        "mock": None,
    }
    with _LOCK:
        JOBS[jid] = job
    threading.Thread(target=_execute, args=(jid, req.model_dump()), daemon=True).start()
    return {"id": jid, "status": "queued", "createdAt": job["createdAt"]}


@app.get("/3d/jobs")
def list_jobs() -> dict[str, Any]:
    with _LOCK:
        return {"items": list(JOBS.values())}


@app.get("/3d/jobs/{jid}")
def get_job(jid: str) -> dict[str, Any]:
    with _LOCK:
        job = JOBS.get(jid)
    if job is None:
        raise HTTPException(status_code=404, detail={"error": f"unknown job: {jid}"})
    return job
