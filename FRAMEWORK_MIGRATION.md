# 框架迁移说明（ClothTwin：从本地 demo → 全栈应用）

> 背景：原计划把 `img2threejs`（图片→3D 的 Agent 技能）做成"有前后端的应用"。
> 经评估，真实产品代码在 **ClothTwin** 仓库，当前是 **React + Vite + TS + Three.js** 的
> **纯前端本地演示**（`description: 本地 Web 端演示`），所有数据走浏览器 IndexedDB（`src/lib/db.ts`），无后端。

## 一、现状（改之前）

| 层 | 技术 | 状态 |
|---|---|---|
| 前端 | React 18 + Vite 6 + TS + Tailwind + Zustand | ✅ 完整（含洗护/二手 UI） |
| 3D | Three.js，`src/three/*`（人物/衣服/布料仿真） | ✅ 本地渲染 |
| 数据 | IndexedDB（仅浏览器本地，无服务端） | ⚠️ 不算"应用" |
| 后端 | 无 | ❌ |
| 用户/交易/支付 | 无 | ❌ |

## 二、目标架构（混合微服务，已与团队确认）

```
┌───────────────────────────────────────────────┐
│  前端 React (张同学)  ——  Vite :5180           │
│  src/pages/*  src/three/*  src/components/*     │
└───────────────────┬───────────────────────────┘
                     │  /api  (REST + JWT)
        ┌────────────┴─────────────┐
        │  RuoYi 主平台 (Java)      │  ← 生产后端（用户/权限/订单/支付/
        │  Spring Boot + MySQL      │     洗护/二手交易/后台管理/定时任务）
        │  + Redis + 代码生成器     │
        └────────────┬─────────────┘
                      │  HTTP 异步
        ┌────────────┴─────────────┐
        │  Python 3D 微服务         │  ← 包装 img2threejs/forge
        │  (FastAPI，独立于主平台)   │     图片→3D 模型生成
        └──────────────────────────┘
```

**为什么是 RuoYi + Python 微服务，而不是纯 RuoYi 或纯 Python：**
- 3D 生成是 Python（`forge/` 215 个 `.py`，模块间直接 import），硬塞进 Java 只能 subprocess，既慢又难维护 → 抽成独立 Python 微服务，RuoYi 通过 HTTP 调它。
- 用户/订单/支付/洗护/二手是交易型业务，RuoYi 开箱即用的 RBAC、代码生成、定时任务（洗护周期提醒）能省几个月重复造轮子。
- 前端 React 不动，继续调 `/api`。

## 三、分阶段落地（已在仓库落地的部分）

| 阶段 | 内容 | 仓库现状 |
|---|---|---|
| **M1 前后端分离打通** | 零依赖 Node 后端 `server/index.mjs`（:8787）+ 前端 `src/lib/api.ts` + vite `/api` 代理 | ✅ 已落地 |
| **M2 模块接后端** | 各 owner 把 `src/data/*` mock 逐步切到 `/api`（用 `VITE_USE_API` 开关灰度） | ⏳ 待做 |
| **M3 上 RuoYi** | 用 RuoYi 生成 user/care/resale 模块，替换 Node MVP；Python 3D 微服务独立部署 | ⏳ 待做（需联网拉 RuoYi） |
| **M4 交易闭环** | 支付、物流、评价、纠纷、后台管理 | ⏳ 待做 |

## 四、M1 已落地文件

- `server/index.mjs` —— 零依赖 Node 后端，含 auth/care/resale/models 桩接口，内存存储
- `server/README.md` —— 运行与接口说明
- `src/lib/api.ts` —— 前端 API 客户端，`VITE_USE_API` 开关（默认 false 走本地 mock）
- `vite.config.ts` —— 新增 `server.proxy['/api'] → :8787`
- `GITEE_WORKFLOW.md` —— 分支管理与四人分工方案

## 五、本地联调

```bash
# 终端1：后端
node server/index.mjs
# 终端2：前端
npm run dev          # vite :5180，/api 自动代理到 :8787
# 启用真实后端（替代本地 mock）：
VITE_USE_API=true npm run dev
```
