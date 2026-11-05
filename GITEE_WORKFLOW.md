# Gitee 分支管理与分工方案（ClothTwin）

> 团队：文同学（衣服3D建模）· 我（人物建模）· 张同学（前端设计）· 赵同学（洗护 + 二手转卖）
> 远程：`https://gitee.com/lilili_22/clothes-digital-twin-archive.git`
> 当前长期分支：`main`（生产）· `dev`（集成）

## 一、分支模型（简化：全员在 dev 上协作）

```
main   ── 生产分支，保护。只用于发版：从 dev 合入后打 tag vX.Y.Z，日常不在此提交
dev    ── 集成分支，全员日常开发都直接在此分支提交并推送到远端（不强制开功能分支）
```

> 大功能 / 长周期改动可临时开个人分支，但须尽早合回 `dev`，避免分叉过久。

| 分支 | 保护 | 推送方式 | 负责人 |
|---|---|---|---|
| `main` | 保护：禁止 push、禁止 force | 仅发版时 PR（dev→main），≥1 审批 | 我（项目 owner） |
| `dev` | 不保护（允许直推） | 全员直接 `git push origin dev` | 全体 |

## 二、四人分工与模块归属

| 成员 | 职责 | 主要文件 / 目录 | 功能分支命名前缀 |
|---|---|---|---|
| **文同学** | 衣服 3D 建模（生成与衣服网格） | `src/three/garment.ts` `cloth.ts` `fabric.ts` `basewear.ts` `accessories.ts`；`services/3d/`（Python 3D 微服务） | `feat/clothing-3d-*` |
| **我（用户）** | 人物建模（人体/骨架/内衣壳） | `src/three/body.ts` `skeleton.ts` `underwear.ts` `mannequin.ts` `avatar.ts` `viewer.ts` | `feat/body-model-*` |
| **张同学** | 前端设计（页面/组件/样式/交互） | `src/pages/*` `src/components/*`（如有）`src/styles/*` `src/lib/ui*` `tailwind.config.js` `vite.config.ts` | `feat/frontend-*` |
| **赵同学** | 洗护 + 二手转卖（业务与后端模块） | `src/data/care.ts` `secondhand.ts`；`src/pages/Care.tsx` `Resale.tsx` `Listing.tsx` `Trades.tsx` `SellNew.tsx` `SellWizard.tsx` `Orders.tsx`；`server/` 业务模块 | `feat/laundry-*` `feat/resale-*` |

> 跨模块文件（如 `src/three/viewer.ts`、`src/lib/db.ts`）改动需 @ 相关 owner 审查。

## 三、工作流（每日节奏，全员同一套）

1. **同步**：开始工作前 `git switch dev && git pull --ff-only`（若本地有提交，用 `git pull --rebase`）
2. **开发**：直接在 `dev` 上改，小步提交，遵循提交规范（见下）
3. **自测**：`npm run typecheck && npm run build` 通过；后端相关先 `node server/index.mjs` 联调
4. **推送**：`git push origin dev`（若远端有他人新提交，先 `git pull --rebase` 再推）
5. **发版**：功能稳定后，从 `dev` 向 `main` 提 PR → 审批合入 → `git tag vX.Y.Z` 打版

## 四、提交规范（Conventional Commits）

```
<type>(<模块>): <简述>

type:   feat | fix | docs | refactor | style | test | chore
模块:   clothing-3d | body-model | frontend | laundry | resale | infra
```
示例：
- `feat(resale): 二手列表支持按价格筛选`
- `fix(body-model): 修复肩头骨骼权重导致的穿模`
- `refactor(infra): 抽离前端 API 客户端 src/lib/api.ts`

## 五、集成契约（避免各模块互相踩）

- **前端 ↔ 后端**：REST `/api/*`，JSON，鉴权 `Authorization: Bearer <token>`。
  - dev：vite(`:5180`) 代理 `/api` → Node MVP(`:8787`)
  - prod：vite 构建产物 + 反向代理 → RuoYi(`:8080`)
  - 开关：`VITE_USE_API=true` 时页面走真实后端，否则走本地 IndexedDB mock（`src/lib/api.ts`）
- **RuoYi ↔ Python 3D 微服务**：RuoYi 收到"生成模型"请求后异步 POST 到 3D 微服务，
  微服务用 `img2threejs/forge` 生成，回写模型元数据；接口路径与 JSON 以 `server/index.mjs` 的
  `/api/models` 为基线。
- **共同基线**：任何人改 `/api` 契约，必须同步更新 `server/README.md` 的接口表，并 @ 前端 owner。

## 六、Gitee 仓库设置建议

- 分支保护：仅 `main` 开启"禁止强制推送"+"必须通过 PR 合并"+"最少 1 人评审"；`dev` 放开直推，方便全员协作。
- 开启 PR 模板与 Issue 模板，关联看板（ClothTwin 需求/缺陷/技术债三列）。
- 开启 Gitee CI（或自有 Runner）跑 `npm run typecheck && npm run build`，作为合并门槛。
- 里程碑（Milestone）按发版 `vX.Y.Z` 管理；标签用 `vX.Y.Z`。
