# ClothTwin 后端 MVP（server/）

零依赖 Node 服务，用来把 ClothTwin 从「纯前端本地 demo」先跑成「前后端分离」。
**仅用于开发联调与验证 API 契约，内存存储、重启即清空。**

## 运行

```bash
node server/index.mjs          # 默认端口 8787
PORT=9000 node server/index.mjs
```

健康检查：

```bash
curl http://localhost:8787/api/health
```

## 提供的接口（契约）

| 方法 | 路径 | 说明 | 负责模块 |
|---|---|---|---|
| POST | `/api/auth/register` | 注册（返回假 token） | 用户体系（全栈） |
| POST | `/api/auth/login` | 登录 | 用户体系 |
| GET | `/api/care/orders` | 洗护订单列表 | 赵同学·洗护 |
| POST | `/api/care/orders` | 创建洗护订单 | 赵同学·洗护 |
| GET | `/api/resale/listings` | 二手在售列表 | 赵同学·二手 |
| POST | `/api/resale/listings` | 发布二手商品 | 赵同学·二手 |
| GET | `/api/resale/trades` | 二手交易记录 | 赵同学·二手 |
| POST | `/api/resale/trades` | 创建交易 | 赵同学·二手 |
| GET | `/api/models` | 3D 模型列表 | 文同学·衣服3D / 我·人物 |
| POST | `/api/models` | 登记模型（真实生成异步调 Python 3D 微服务） | 3D 生成 |

## 生产目标架构

当前 MVP 是占位实现。**生产后端将替换为 RuoYi（Spring Boot）**：

- 用户/权限/订单/支付/洗护/二手交易 → **RuoYi + MySQL + Redis**（开箱即用的 RBAC、代码生成、定时任务）
- 3D 模型生成 → 独立 **Python 3D 微服务**（包装 img2threejs/forge），由 RuoYi 通过 HTTP 异步调用
- 前端 React（张同学）→ 继续调 `/api`，生产指向 RuoYi（:8080），dev 指向本 MVP（:8787）

迁移到 RuoYi 时，本文件里的接口路径与 JSON 结构即为契约基线，前端无需改动。
