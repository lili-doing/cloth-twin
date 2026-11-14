"""零依赖降级启动器（与项目里 server/index.mjs 的零依赖 MVP 同一思路）。

当本机装不上 fastapi/uvicorn 时，用标准库提供同一组接口，便于在主平台联调：
    python -m app.stdlib_server          # 在 services/3d 目录下执行，监听 :9000

生产仍用 uvicorn；这个文件不参与 Dockerfile 的启动命令。
"""

from __future__ import annotations

import json
import threading
import time
import urllib.parse
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .forge_bridge import probe, run_forge

JOBS: dict[str, dict] = {}
LOCK = threading.Lock()


def now_ms() -> int:
    return int(time.time() * 1000)


def _execute(jid: str, payload: dict) -> None:
    with LOCK:
        JOBS[jid]["status"] = "running"
    try:
        result = run_forge(payload)
        with LOCK:
            JOBS[jid].update({"status": "succeeded", "result": result,
                              "mock": bool(result.get("mock")), "finishedAt": now_ms()})
    except Exception as exc:
        with LOCK:
            JOBS[jid].update({"status": "failed", "error": str(exc), "finishedAt": now_ms()})


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _path(self) -> str:
        return urllib.parse.urlparse(self.path).path

    def do_GET(self) -> None:
        path = self._path()
        if path == "/health":
            return self._send(200, {"ok": True, "ts": now_ms(), "forge": probe(), "jobs": len(JOBS)})
        if path == "/3d/jobs":
            with LOCK:
                return self._send(200, {"items": list(JOBS.values())})
        if path.startswith("/3d/jobs/"):
            jid = path.rsplit("/", 1)[-1]
            with LOCK:
                job = JOBS.get(jid)
            return self._send(200, job) if job else self._send(404, {"error": f"unknown job: {jid}"})
        self._send(404, {"error": f"no route: {path}"})

    def do_POST(self) -> None:
        if self._path() != "/3d/jobs":
            return self._send(404, {"error": "no route"})
        length = int(self.headers.get("Content-Length", "0") or 0)
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            payload = {}
        jid = str(uuid.uuid4())
        job = {"id": jid, "name": payload.get("name", "未命名"),
               "kind": payload.get("kind", "garment"), "status": "queued",
               "createdAt": now_ms(), "mock": None}
        with LOCK:
            JOBS[jid] = job
        threading.Thread(target=_execute, args=(jid, payload), daemon=True).start()
        self._send(201, {"id": jid, "status": "queued", "createdAt": job["createdAt"]})

    def log_message(self, *_args) -> None:
        return


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 9000), Handler)
    print("[clothtwin-3d] stdlib fallback on http://127.0.0.1:9000", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
