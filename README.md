# ClothTwin · 衣物全周期数字孪生档案

给一件衣服拍张照，得到它的 3D 孪生体；把这个孪生体穿到自己的数字形象上；
此后洗护、转卖、二手估价都沿着同一份档案往下走。

讯飞杯参赛版本，Web 端，**纯前端、离线可跑**，数据存在本地 IndexedDB。

```bash
npm install
npm run dev          # http://localhost:5180
npm run build        # 产出 dist/
npm run typecheck
```

---

## 它解决什么

一件衣服的信息现在散落在四个互不相通的地方：吊牌（洗护方式）、相册（磨损情况）、
订单（购买记录）、二手平台（残值）。ClothTwin 把这条链收敛成**一份随实物同步更新的数字档案**。

档案里存的不是网格文件，而是**参数化定义**（约 1KB）：

```ts
interface GarmentSpec {
  category: 'tee' | 'shirt' | 'hoodie' | 'pants' | 'skirt'
  length: number; chest: number; shoulder: number; sleeve: number
  hem: number; waist: number; hip: number; ease: number
  collar: CollarKind; color: string; pattern: PatternKind
  patternScale: number; material: MaterialKind; pleats: number
}
```

3D 模型在打开时按**当前体型**实时生成。改一次身材参数，所有衣物同步合身——
这是参数化路线相对「照片重建网格」的核心优势。

---

## 页面结构

底部五个 Tab：**首页 · 衣橱 · 试穿 · 商城 · 我的**

| 路由 | 说明 |
| --- | --- |
| `/` | 3D 数字人舞台 + 三项指标 + 快捷入口 + 今日搭配 + 进行中订单 |
| `/wardrobe` | 数字衣橱，搜索 / 筛选 / 拍照建档入口 |
| `/wardrobe/new` | 三步建档向导：拍照 → 版型面料 → 元数据，全程 3D 实时预览 |
| `/wardrobe/:id` | 单件档案：参数、瑕疵记录、洗护时间线、单次穿着成本 |
| `/try-on` | 3D 空间：上身预览 + 合身分析 + 搭配得分 |
| `/shop` | 商城：品牌数字档案入口、同款推荐、**一键试穿（自动建档）** |
| `/orders` | 订单列表 + 流转详情弹层 |
| `/care` | 面料识别 → 养护建议 → 透明报价 |
| `/resale` | 残值估价与挂售 |
| `/outfits` | 可解释的搭配推荐 |
| `/body` | 体型精调：预设、八项周长、照片估算 |
| `/agent` | 代理端：接单、核验拍照、地理围栏 |
| `/admin` | 后台：订单分布、品类构成、代理绩效、档案完整度 |

---

## 3D 是怎么生成的

没有用神经网络重建网格。整条链路是**参数化纸样**：

```
周长(cm) ──逆解椭圆──► 截面半轴 ──► 截面栈 ──► 蒙皮网格
                          │
                          └── 人体与衣物共用同一套半径函数
```

**关键点：人体和衣物共用同一个参数。**

- `ellipseFromCircumference` 用 Ramanujan 近似反解椭圆半轴（`C = π(a+b)(1+3h/(10+√(4-3h)))`）；
- `BodyRig.radiusAt(y)` 是一条平滑过的躯干截面曲线，人体网格和衣物网格都从这里取半径；
- 骨骼权重按**同一个归一化参数**分配：躯干用 `torsoT(y)`，手臂用 `armT`，腿用 `legT`。
  衣物上任意一点和它覆盖的身体表面拿到的是同一组权重，所以抬手、走路时两层网格同步形变，
  不需要做权重迁移。

衣物的松量、下摆、袖长、领型都是独立可调项。裤装是「单筒髋部 + 分腿」的常规拓扑，
上衣腰线以下有与自身松量无关的最小垂坠量，保证永远压在下装外面。

渲染层：Three.js + `MeshPhysicalMaterial`（sheen / clearcoat 按面料分档），
图案用 Canvas 程序化生成，不依赖任何贴图资源。

### 写实人体（ANNY）

人体网格由 `scripts/bake-body.py` 离线烘焙，来源是 [ANNY 0.6.1](https://github.com/naver/anny)
（Apache-2.0，基于 MakeHuman 的 CC0 资产）：

```
ANNY ──► 女性 / 172cm / 常规体型，A-pose，UV + 蒙皮权重按本仓库的 19 根骨重排
     ──► public/models/body.glb（1.1 MB，14.9k 顶点 / 27.4k 三角面）
     ──► public/models/body.json（模板骨位、躯干截面曲线）
```

运行时 `src/three/body.ts` 把人体**贴回参数化骨架**，而不是整体缩放：

```
每个关节 M_j = T(目标骨位) · S(围度比, 身高, 围度比) · T(-模板骨位)
顶点位置    = Σ w_j · M_j · v      // w_j 来自 ANNY 自己的蒙皮
```

因为衣服仍然只认 `BodyRig.radiusAt(y)`，改身材参数时人体和衣服一起变，版型不用重做。
模板加载失败或未就绪时自动退回原来的程序化人台，页面不会空白。

配套两个纯离线的外观步骤（都不依赖外部贴图包）：

- `scripts/bake-skin.py`：按解剖位置把肤色、唇色、眉、眼睑、腮红烘进 MakeHuman UV
  → `public/models/skin.jpg`（2048²，660 KB）；
- `scripts/bake-hair.py`：按头部剖面生成短发外壳 → `public/models/hair.glb`（3.2k 顶点）。
  这是**临时方案**（没有发丝细节）；换成 MPFB2 的 CC0 发型时，只要保证
  `hair.glb` 与 `body.glb` 同一坐标空间、权重全给 `head`，运行时代码不用改。

重新烘焙：`pip install anny && python scripts/bake-body.py`（首次实例化要解析 MakeHuman 资产，偏慢），
然后 `python scripts/bake-skin.py && python scripts/bake-hair.py`。

---

## 目录

```
src/
├─ three/            参数化建模与渲染
│  ├─ skeleton.ts    椭圆反解、landmark、骨骼、截面曲线
│  ├─ builder.ts     累加式几何构建（position/uv/skinIndex/skinWeight 一次成型）
│  ├─ mannequin.ts   程序化人台（模板加载失败时回退）
│  ├─ body.ts        写实人体：加载 glb、按身材参数贴合、蒙皮
│  ├─ garment.ts     上衣 / 裤装 / 半裙
│  ├─ fabric.ts      面料材质与程序化图案
│  └─ viewer.ts      场景、灯光、姿态、相机、截图
├─ pages/            13 个页面
├─ components/       UI 基础件、3D 画布、衣物平铺图、底部弹层
├─ services/ai/      AiProvider 接口 + 本地规则引擎 + 网关转发
├─ store/            Zustand + IndexedDB 持久化
├─ lib/              图片压缩、主色提取、体型估算、格式化
└─ data/seed.ts      默认体型、8 件种子衣物、代理、订单
```

---

## AI 层

四个能力（面料识别、洗护报价、残值估价、搭配推荐）统一在 `AiProvider` 接口后面。
配置 `VITE_AI_GATEWAY` 即走远端，未配置或调用失败时**静默退回本地规则引擎**，
保证断网也能完整演示。契约与接入方式见 [`docs/AI_INTEGRATION.md`](docs/AI_INTEGRATION.md)。

---

## 诚实的边界

- **拍照建档**目前做的是主色提取 + 参数预填，不是从单张照片重建网格。
  单张平铺照无法还原背面与内里，界面上也这么写了。
- **照片估体型**给的是几何估算（前景包围盒长宽比 → 身高与体型）并附带置信度，
  不是三维重建，需要用户确认。
- **面料识别**是规则先验，不是视觉模型；置信度反映的是规则命中强度。
- 载具、电脑等其他物品的孪生属于二期，本版本只做衣物。

这些限制都写在对应页面的文案里，不做「看起来像 AI」的包装。

---

## 协作约定

仓库：<https://gitee.com/lilili_22/clothes-digital-twin-archive>

- 主干是 `main`，**不要直接往 main 推**。每人开 `feat/xxx`、`fix/xxx` 分支，走 Pull Request。
- 提交信息用 `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` 前缀。
- 改 `src/three/` 下的几何参数前，先跑一遍页面截图对比，几何改动很容易出现穿模且不易察觉。
- `node_modules/`、`dist/`、`*.tsbuildinfo`、`.env.local` 已在 `.gitignore` 中，不要强行 `git add -f`。
- 换行符由 `.gitattributes` 统一为 LF，不要改本机 `core.autocrlf` 去覆盖它。

### 队友首次上手

```bash
git clone https://gitee.com/lilili_22/clothes-digital-twin-archive.git
cd clothes-digital-twin-archive
npm install
npm run dev          # 打开 http://localhost:5180
```

数据全在浏览器 IndexedDB 里，首次打开会自动灌入示例衣物，不需要后端或数据库。

## 人物资产管线

人体不是自己建的，用的是第三方写实资产（`public/models/avatar-f.glb`，26.5k 顶点、
真实眼球、长发，源自 `catwalk.glb` 的 Sketchfab 素材）。**商用前需自行确认授权**。

### 为什么运行时提取，不离线烘焙

`anny` 包只发在 GitHub，这台机器装不上。所以改成运行时把资产的 Mixamo 65 骨
重映射到项目的 19 骨（`src/three/avatar.ts`）：骨骼合并 → T-pose 转 A-pose →
身高归一化 → 量截面。产出的结构与旧的 `body.json` 同构，`buildRealBody` 一行没改。

合并丢掉的是手指和脚趾的独立弯曲，网格顶点、UV、贴图、蒙皮权重全部原样保留，
静止姿势下不改变任何外形。

### 比例以资产为准

`BodyRig` 原先用固定系数假设比例（胯 = 腿长、头 = 胯 + 0.455H）。真实资产的腿长、
腰线、头身比跟这组系数差 3-8%，把顶点硬映射过去就会明显拉长或压扁。
现在改成 `templateAnchors()` 从资产实测比例，骨架和衣服都跟着资产走，
人体顶点退化成纯缩放。**要调比例先看这条，别再去改 `landmarks()` 里的系数。**

另外 `head`/`neck` 走 `SEMANTIC_JOINTS`：Mixamo 的 Head 骨在颅底，MakeHuman 系在头骨
中心，差 4 个百分点，直接用会把头往上拉 6cm、脖子拉长 4cm。

### 性别与打底衣物

`BodyParams.sex` 缺省女性。男性没有独立资产（本机唯一的男性模型 `dude.glb` 身体是
碎片网格且裸露），所以是"同一套网格 + 体型参数化"：压胸、方下颌、寸头（从身体顶点
派生）、胸廓深度比单独给 0.6。**脸型仍偏女性，这是资产限制**，换真正的男性资产需要外网。

`src/three/basewear.ts` 生成常驻的打底衣物：女白短袖 + 黑短裤，男白背心 + 黑短裤。
复用 `buildGarment`，所以和外衣共用截面与权重，叠穿不打架。打底衣不参与布料模拟。

### 重新裁剪资产

```bash
cp node_modules/three/examples/jsm/libs/draco/gltf/* public/draco/
npm run dev
```

然后打开 `/scripts/crop-avatar.html?src=<源路径>&keep=her-body,hair-main,ojos&out=avatar-f.glb`，
页面导出未压缩 GLB，用 Playwright 取 `window.__b64` 写盘即可。

## 分层渲染（内衣 → 基础贴身服饰 → 外衣）

由内向外四层，上层几何包住下层，所以遮挡是几何遮挡，不靠渲染顺序：

| 层 | 内容 | 能否脱下 | 实现 |
| --- | --- | --- | --- |
| L0 人体 | 骨骼 + 碰撞体 | — | `body.ts` / `skeleton.ts` |
| L1 内衣 | 女：胸衣 + 内裤；男：内裤 | 不可 | `underwear.ts` |
| L2 基础贴身服饰 | 女：白短袖 + 黑短裤；男：白背心 + 黑短裤 | 可以 | `basewear.ts` |
| L3 用户穿搭 | 上衣 / 下装 / 连衣裙 / 外套 | 可以 | `garment.ts` |

**内衣为什么不是画出来的网格。** 内衣必须严丝合缝贴住身体：留一点松量就露皮肤，
松量归零又和皮肤 z-fighting。所以 L1 直接从**已经蒙好皮的人体顶点**里挑出胸部和
胯部那一圈，沿法线外扩 4mm，得到一层和身体完全同形、永远在皮肤外面的壳。
好处是换身材、换姿势、布料模拟都不用管它，它天然跟着骨架走，
而且和外衣共用同一个碰撞体（人体本身），不会穿模。

**基础贴身服饰是衣橱里的普通衣物。** `baseWearGarments()` 把它包装成正常的
`Garment` 档案（id 固定为 `base-top` / `base-bottom`），试穿页把它和用户衣物合并成
同一个列表，所以可以像普通衣服一样穿上脱下。唯一特殊的地方是围度跟着当前体型重算
（`viewer.effectiveSpecs()`），否则用户把胸围从 88 调到 96，白短袖就会绷在身上。
"全部脱下"之后只剩 L1 内衣，不会露出裸身。

调用方一件基础服饰都没传时（首屏、橱窗缩略图），viewer 会自动补一套默认的，
避免那些页面出现"只剩内衣"的画面。

## 这一轮修的两个瑕疵

**手腕折痕。** 骨架把肘放在 47%、腕放在 92% 臂长处，而资产实测是 51% 和 100%。
`buildRealBody` 给每根骨算 `M = T(骨位)·S·T(-模板骨位)`，同一根骨上是纯缩放，
但相邻两根骨的平移量不同 —— 腕部差了 8% 臂长（约 4cm），手部顶点被硬拽回来，
手腕就折出一道明显的褶。现在 `LandmarksAnchor` 带上实测的 `elbowT`，腕落在 100%，
整条手臂退化成纯缩放，折痕消失。

**头发空缺。** 资产的长发是 1 万来个三角形的发片，发片之间必然有缝，缝里露出来的是
皮肤，看起来就像"头发缺了一块"。现在在长发下面垫一层同色的头皮壳
（`scalpShell()`：颅顶皮肤顶点沿法线外扩 2.5mm），缝里透出来的是头发色。
同一个函数在男性身上外扩 5mm，直接就是寸头。
另外资产的发色是接近白的米色（`baseColorFactor` 0.98/0.95/0.93）且没有颜色贴图，
透传会渲染成一头白发，所以按深棕重新上了色，法线贴图仍用资产自带的。

## 男性角色

**没有换掉。** 这一版仍然是「女性网格 + 体型参数化」，原因是这台机器拿不到可用的
男性人物资产：

- `dude.glb`：身体是 3248 顶点的碎片网格，且**衣服是烘焙在网格上的**（白衬衫 + 深蓝长裤），
  不能当底模
- `open-anatomy-3d`（npm，男女一对、CC BY 4.0）：128 个器官网格，**`skins: 0`，没有骨骼**，
  没法做蒙皮和布料碰撞
- `humanforge`（npm，宣称 MakeHuman CC0 写实人体）：只有代码，模型要另外下载
- Sketchfab / GitHub / Ready Player Me：本机网络全部不通（只有 npm 镜像和 gitee 可达）

所以这一版做的是**把接口留出来**：只要往 `public/models/` 放一份 `avatar-m.glb`
（要求：Mixamo 骨名、T-pose、材质名 `body` / `hair_inner` / `eyes_inner`，
和 `avatar-f.glb` 同构），`body.ts` 的 `fetchTemplate()` 会自动优先用它，
不再走参数化那条路。裁剪工具 `scripts/crop-avatar.html` 可以直接复用。

参数化那一版也加强了：压胸、下颌加宽 8.5%、眉弓前顶、脖子加粗 9%，配寸头。
但**脸型仍偏女性**，这是网格本身的限制，换真资产才能解决。
