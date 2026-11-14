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

| 阶段 | 内容 | 仓库现状（2026-11-14 更新） |
|---|---|---|
| **M1 前后端分离打通** | 零依赖 Node 后端 `server/index.mjs`（:8787）+ `src/lib/api.ts` + vite `/api` 代理 | ✅ 已落地，继续作为契约基线与兜底 |
| **M2 模块接后端** | 洗护/二手读写切到 `/api`，`VITE_USE_API` 灰度 | ✅ 主干已落地：`MarketFeed` / `MarketPublish` / `Care` / `CareHome` / `Trades`，`src/lib/remote.ts` 统一回落；下单流程（`createTrade`）与其余页面仍走本地 mock |
| **M3 上 RuoYi** | RuoYi 风格主平台 + Python 3D 微服务 | ✅ 骨架已落地：`backend/` 四模块（Spring Boot 3.1.5 / Java 17，H2 dev + MySQL prod）、`services/3d/`（FastAPI）、`docker-compose.yml`；⏳ 生产部署与 RuoYi 原生 RBAC / 代码生成待接 |
| **M4 交易闭环** | 支付、物流、评价、纠纷、后台管理 | ⏳ 待做 |

> 落地方式经确认采用「按 RuoYi 分层自建骨架」，**不引入 RuoYi-Vue 整包**：
> 避免几百个无关文件与 Vue 前端进仓库，且本机无 MySQL/Redis 也能用 H2 立即验证。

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

## 六、2026-11-14 重构后的目录与运行方式

```
ClothTwin/
├── src/                      React 前端（入口层保持张君涵版 UI 重排）
│   ├── lib/api.ts            /api 客户端，VITE_USE_API 灰度开关
│   ├── lib/remote.ts         远程优先 + 失败回落本地的薄封装
│   └── pages/*              洗护 / 二手等业务页面
├── server/                   Node MVP :8787 —— 契约基线，零依赖兜底
├── backend/                  RuoYi 风格主平台 :8080（Spring Boot 3.1.5 / Java 17）
│   ├── ruoyi-common/         统一响应与业务异常
│   ├── ruoyi-framework/      CORS、Bearer 解析、全局异常
│   ├── ruoyi-system/         业务 + JdbcTemplate 仓储
│   └── ruoyi-admin/          启动类、/api 控制器、3D 客户端、dev/prod 配置
├── services/3d/              Python FastAPI 微服务 :9000
└── docker-compose.yml        mysql + redis + backend + three-d 生产编排
```

三种运行模式：

```bash
# A. 纯前端演示（默认）：所有数据在 IndexedDB，零后端
npm run dev

# B. Node MVP：契约基线
node server/index.mjs
VITE_USE_API=true npm run dev                     # /api → :8787

# C. Java 主平台 + Python 3D 微服务
cd backend && mvn -B -DskipTests package
java -jar ruoyi-admin/target/ruoyi-admin-1.0.0.jar --spring.profiles.active=dev --server.port=8080
cd ../services/3d && python -m uvicorn app.main:app --port 9000
VITE_USE_API=true VITE_API_TARGET=http://localhost:8080 npm run dev
```

`VITE_API_TARGET` 控制 vite 的 `/api` 代理目标，默认仍是 `http://localhost:8787`，
不设置时现有联调行为完全不变。`VITE_USE_API=false`（默认）时页面一行远程逻辑都不走。

## 七、M2 灰度接线清单

所有接线都经 `src/lib/remote.ts`，`VITE_USE_API=false`（默认）时**一行远程逻辑都不执行**；
开启后后端不可用只 `console.warn` 并回落到 IndexedDB 本地数据，不会白屏。

| 页面 / 组件 | 读取 | 写入 | 备注 |
|---|---|---|---|
| `src/pages/CareHome.tsx` | `care.listOrders('anon')` → 进行中订单数 | — | 失败回落本地 `careOrders` |
| `src/pages/Care.tsx` | — | `care.createOrder()` | 本地 `createOrder()` 仍执行，远程为旁路 |
| `src/components/MarketFeed.tsx` | `resale.listListings()` → 合并挂牌商品 | — | `payload` 里是完整 `SecondhandItem` |
| `src/pages/market/MarketPublish.tsx` | — | `resale.createListing()` | 完整商品对象 JSON 序列化进 `payload` |
| `src/pages/Trades.tsx` | `resale.listTrades()` → 服务端交易台账 | — | 与本地演示交易分开统计，不伪造卡片 |

**仍未接后端**：商品详情「我想要」/下单（`resale.createTrade()` 已备好但无调用点，
属 M4 交易闭环）、`Orders`、`Resale`、`Sell*` 等页面，以及用户/登录（当前仅 Bearer 兼容解析）。
后端 `resale_trade` 只有 `id / buyerId / listingId / status / createdAt`，
没有 `payload`，因此服务端台账只显示原始字段，不冒充本地 `Trade` 卡片。

## 八、验证结果（2026-11-14）

- Maven：`ClothTwin backend` + 四模块全部 `BUILD SUCCESS`（Spring Boot 3.1.5 / Java 17）。
- Java `/api`：10 个接口字段与 Node MVP 逐项一致；`POST /api/resale/trades` → `GET /api/resale/trades` 读写闭环通过。
- Java → Python：`POST /api/models` 异步转发到 3D 微服务，模型状态 `queued → submitted`；
  Python 任务 `succeeded`、`mock: true`、`artifact: null`（forge 未挂载，fail-closed）。
- 前端：`npm run typecheck` 通过；`npx vite build --outDir tmp/build-check --emptyOutDir false` 通过（1667 模块）。
  构建走独立输出目录，避免清空 `dist/`。
- 生产 MySQL / Redis / Docker 本机未安装，只落地配置与 `docker-compose.yml`，未实际部署。

详见 `backend/README.md`、`services/3d/README.md`。

