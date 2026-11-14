# ClothTwin Python 3D 微服务

对应 `FRAMEWORK_MIGRATION.md` 里的「Python 3D 微服务」：
包装 `img2threejs/forge`，由 RuoYi 主平台通过 HTTP 调用，**不承载用户/订单/交易业务**。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 存活 + forge 探测结果 + 任务数 |
| POST | `/3d/jobs` | 提交生成任务，立即返回 `{id, status, createdAt}` |
| GET | `/3d/jobs` | 任务列表 `{items:[...]}` |
| GET | `/3d/jobs/{id}` | 单个任务（含 `status` / `result` / `mock`） |

任务在后台线程执行，状态 `queued → running → succeeded | failed`。

## 启动

```bash
cd services/3d
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 9000
```

本机若装不上 fastapi/uvicorn（例如内网 pip 源 + 代理证书问题），
可用零依赖降级启动器提供同一组接口：

```bash
python -m app.stdlib_server      # 同样监听 :9000
```

生产用 `Dockerfile`（`python:3.12-slim` + uvicorn），由 `docker-compose.yml` 编排。

## forge 接入状态（如实说明）

`forge_bridge.py` 只做确定性工作：探测 `FORGE_ROOT` 是否有 `SKILL.md` / `forge/`，
再验证 stage3 入口的 CLI 可达性。**当前不产出 3D 模型文件**，返回值一律带 `mock: true`。

原因是 forge 的真实生成是「以 `ObjectSculptSpec` 为中央产物的 pass 状态机」，
需要逐 pass 的 render、comparison sheet 与视觉评分，不能由一次 HTTP 请求越级完成。
接入顺序：设置 `FORGE_ROOT` 指向 `img2threejs` 仓库 → 主平台提供 spec →
按 `grimoire/review/gates_reference.md` 驱动 pass → 回写模型元数据。
本服务不会伪造一个"生成成功"的 GLB。
