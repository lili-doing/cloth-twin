# ClothTwin 经验知识库

> 记录「衣服 3D 生成 / 人物建模改动 / 衣服合身调整」三类改动踩过的坑、根因与解法。
> 技术规范（接口契约、参数定义）见 [`MODELING_SPEC.md`](../MODELING_SPEC.md)；
> 本文件记录**经验**——为什么这么做、什么做法被否决过、怎么验证。

## 0. 怎么用这个知识库

- **动手前先读**对应章节，避免重复踩坑（尤其是"被否决过的做法"）。
- **改动后追加一条**：任何改动涉及 `src/three/{garment,avatar,body,skeleton,fabric,viewer}.ts`
  或 `src/data/seed.ts` 时，在对应章节末尾追加记录（格式见下）。规则写在根目录
  [`AGENTS.md`](../AGENTS.md)，任何 AI 助手都会遵守。
- 追加格式（四段，缺一不可）：
  ```
  ### <日期> <一句话标题>
  - 现象/需求：用户看到什么、要什么
  - 根因：真正的技术原因（不是表面现象）
  - 解法：改了哪个文件、关键参数/函数
  - 验证：怎么确认对了（tsc / 离线渲染 tag / 坐标诊断）
  ```
- 只记**有复用价值**的结论；临时调试、搜索过程、报错堆栈不进知识库（放当日
  `.workbuddy-ai/memory/YYYY-MM-DD.md`）。

---

## 1. 衣服 3D 生成

### 1.1 两条路线，别混用

| 路线 | 入口 | 适用 | 铁律 |
| --- | --- | --- | --- |
| AI GLB 蒙皮 | `src/three/riggedGarment.ts` + `scripts/build-rigged-garments.mjs` | 有照片级 AI 模型的衣物 | **保留原 GLB 版型/材质/UV，只追加蒙皮** |
| 参数化网格 | `src/three/garment.ts::buildGarment` | 基础款、连衣裙、短裤等 | 结构件拆独立网格 |

### 1.2 AI GLB 蒙皮（2026-11-23）

- 需求：保留 AI GLB 原 3D 版型/材质/纹理，只加骨骼蒙皮，让袖子随胳膊、裤腿随腿动。
- 做法：原 GLB 追加 `JOINTS_0` / `WEIGHTS_0` + skin，按语义区域写权重（袖子按
  shoulder/upperArm/foreArm/hand，裤腿按 thigh/shin/foot），**不逐点改写几何**。
- **被否决过的做法（别重犯）**：按部位逐高度对齐 `legAt()`、沿轴压缩袖子、深度分段
  `sZ`、KDTree 继承权重——都会把布料揉变形（用户："形状变了""像积木"）。
  最终定稿 `originalPlacement()`：完全复刻 `viewer.fitAiGarment` 的整件 `sx/sy/sz + 平移`。
- **坑**：
  - GLB 写入时新 `bufferView.byteOffset` 必须加原 BIN 长度；`scene.nodes` 索引要随
    前插的 19 根骨一起平移，否则场景只剩一根骨。
  - 米制/归一化混用会把裤子缩到 0.336 倍。统一：输入米制，输出顶点 `p / H`。
  - `bindMatrix` 必须取**绑骨那一刻的完整 matrixWorld**（含转台旋转），用 `scale(H)`
    会在转台旋转时静止漂移。`test-rigged-runtime.mjs` 断言 `restDriftMm = 0`。
  - `clampAiGarmentToBody` 对近中轴顶点（`r < 0.015`，裆尖/中缝）必须加守卫，否则
    按方向外推放大 40–90 倍甩出尖刺。

### 1.3 参数化网格（`buildGarment`）

- 四个 builder：`b` 主布 / `trim` 结构件 / `metal` 金属 / `leather` 皮革。结构件必须
  独立网格 + 独立材质，并入主网格会全变成布料色（腰带/门襟/扣环就看不出来了）。
- 结构件网格设 `userData.noCloth = true`：不参与布料模拟，否则会被横向推离衣身
  （腰带"飘"出来、纽扣被推走）。
- 行序自下而上 `bridge(下环, 上环)` 才是朝外法线；自上而下建时整条带背面朝外。

### 1.4 离线验证（本机无法开浏览器）

- 光栅器：`human_3D/scripts/raster.mjs`（`render` / `savePng`，支持 `box` 裁剪、正/侧/背）。
- 服装三视图：`node tmp/t/render_dress.mjs <tag>`，tag 以 `current` 开头用工作树源码，
  否则 `git show <tag>:src/three/garment.ts` 打包历史版本。
- V 领/领口高分辨率特写：`node tmp/t/render_vneck_sides.mjs <tag>` → `vneck_<tag>_cloth/body.png`。
- 领口圈逐圈坐标诊断：`node tmp/t/diag_v31.mjs`（打印各 θ 下主筒/capRows/滚边 xyz）。
- 带贴图的头部渲染：`node tmp/render_face_tex.mjs back` → `tmp/shots/face_3d.png`
  （读 avatar-f.glb 顶点 + UV + body-skin 贴图，验证面部贴图方向/位置）。

---

## 2. 人物建模改动

### 2.1 资产事实（别猜）

- 当前人体 `public/models/avatar-f.glb`：35161 顶点写实女性，自带照片级皮肤贴图 +
  真实眼球 + 长发；是 Mixamo `catwalk.glb` 剥掉连衣裙/高跟鞋/动画后的裸身版。
- **本机 5 个 glb 的 morph targets 全为 0** → 不能按三围换身材。要真实形变必须换带
  morph 的资产（MakeHuman 的 `measure-*` 围度 morph 是开源来源）。
- 成品写实人物路线已实测证伪：three.js 官方 `Michelle.glb` / `Soldier.glb` 写实度都
  低于当前 avatar-f；MetaHuman/Daz/CC5 闭源商业授权 + 引擎绑定。
- **卡通感根因是渲染参数，不是资产**——avatar-f 自带照片级皮肤贴图。

### 2.2 骨架与比例

- 65 骨 → 19 骨重映射（hips/spine/chest/neck/head + 四肢）。换人体资产时必须重映射
  蒙皮权重到 19 骨、重算 `jointHeads` 与 `torsoProfile`，否则衣服立刻穿模。
- **保持原资产比例优先**：和其他代码冲突就改其他代码，不许为适配骨架而拉伸人物。
  实现：`templateAnchors()` 从资产实测 `LandmarksAnchor`，骨架与衣服都跟随资产，
  人体顶点退化成纯缩放。
- 骨架手臂链（肩/肘/腕）必须和模板实测严格一致，否则相邻骨平移量不同会在关节处拽出折痕。

### 2.3 分层渲染

- 由内向外四层：**人体 → 内衣（不可脱）→ 基础贴身服饰（可穿脱）→ 用户穿搭外衣**。
- 全脱光只显示内衣，**不能露裸身**。内衣是从已蒙皮人体顶点派生的壳（`underwear.ts`）。
- 基础服饰是衣橱普通衣物（`base-top` / `base-bottom`），围度跟着体型重算。

### 2.4 面部贴图（有形状的眉 + 画在贴图上的虹膜，2026-11-25 定稿）

**结论先写：眼睛必须画在皮肤贴图上，不能靠换独立眼球网格的贴图。**

- 独立 `eyes` 网格在运行时被 `body.ts::buildEyes` **缩到 62% 并往脸里推 4mm**，
  结果被头部表面**完全挡住**。离线按同样参数（绕质心 ×0.62、沿入脸方向 +4mm）
  复现后，虹膜彻底消失、只剩一片空白眼球 —— 和页面上看到的「全白」一致。
  所以 `viewer.ts::applyEyeTexture()` 换 `eye-iris.png` 在页面上**看不到任何变化**。
  （该调用与 `eye-iris.png` 保留着，等 body.ts 允许改动时再启用。）
- **眼球在贴图上的位置不是眼睑那块**（x≈762 / y≈686 是眼睑，涂红只会在眼睛外围
  形成一圈红环）。真正的眼球 UV 是**左上角一块 20×20 的独立岛**：
  **x 1–20、y 20–39**，左右眼共用（UV 镜像）。
  定位方法：筛出 3D 位置在眼睛附近（`z≈1.665`、`|x|≈0.032`、`y<-0.06`）的 body
  顶点，读它们的 UV —— 得到 `(u≈0.014, v≈0.029)`。
- `scripts/paint-eyes-iris.mjs` 在这块岛里画：深棕虹膜（中心 `104,64,38` →
  边缘 `48,27,16`）+ 黑色瞳孔（约占虹膜 42%）+ 左上角膜高光 + 1px 软边。
  岛只有 20×20，所以虹膜实际约 11px，画质上限就在这，别指望更锐。
- **贴图方向：y 越大 = 3D 越高**（用四色点实测：y=704 最上 → y=680 最下）。
  `body-skin.jpg` 是**预翻转**贴图（配合 three.js `flipY = false`）。
- **眉形用 `scripts/paint-brows.mjs` 画**（沿三次贝塞尔中心线 + 变厚度 + 软边）：
  - 每条眉从「外侧眉尾」到「内侧眉头」，半厚度 `0.3 → 1.62（眉峰）→ 1.18（眉头）`，
    边缘 `SOFT=1.5px` 线性过渡，再叠高频细纹当毛发质感。
  - 实测包围盒：左眉 x750–783、右眉 x795–828，y 约 694.6–701。
    **眉长要跟眼宽相称**——41px（眼宽约 22px）明显过长，33px 才自然。
  - 半厚加到 3.1 会变成「香蕉/蜡笔块」；1.6 左右最像真眉。
  - 颜色 `[82,68,58]`（偏浅棕灰）。**太深会像蜡笔，太浅会发灰**。
  - **画完要清掉资产自带的淡橄榄色眉带残留**：它在本眉上方留一条绿灰晕影。
    判据 `r-g ≤ 16 且 亮度 ≥ 165 且 b ≤ 196`，按 0.9 拉回肤色 `[232,197,169]`。
- `scripts/paint-brows-darken.mjs` 是另一条路线（不重画、只把资产自带淡色眉
  颜色键压暗），用户改主意要「有形状」后不再使用，留作备选。
- 离线验证：`tmp/render_face_full.mjs back`（body + eyes 一起画）；
  只看贴图效果时用 `SKIP_EYES=1`，能准确复现页面所见。
  模型 **Z-up**（高度轴 = z），脸朝 ±y。
- 贴图生成链路（都在 `scripts/`，可复现）：
  `ffmpeg 解码 body-skin.orig.jpg → raw rgb` → `paint-brows.mjs` →
  `paint-eyes-iris.mjs` → `ffmpeg 编码回 jpg`。

### 2.5 形变实验隔离

- 不在当前人物身上做实验性改动。形变改动走 `feat/body-morph` 分支 +
  `setBodyVariant('original'|'morph')` 开关，默认 `original` 零改动。
- 形变必须**同步写入人体顶点与 `sliceProfile`/`shoulderProfile` 的 `r[]`**：衣服读
  `radiusAtTheta()` → 这两张表，不读顶点，只改顶点必穿模。
- **WIP 隔离**：`src/three/{avatar,body,skeleton}.ts` 是用户 WIP，除非用户明确要求，
  不要改（用 `git diff --numstat` 核对，保持 17/0、44/4、60/7 行）。

---

## 3. 衣服合身调整

### 3.1 叠穿 outset（层间外扩）

- `viewer.rebuildGarments` 按叠穿顺序算 `outset`：`prevSurface + LAYER_GAP - baseR - FABRIC_CLEARANCE`。
- `FABRIC_CLEARANCE = 0.004`（4mm）。衣服绝不能切进身体，下限是 `rig.radiusAtTheta + CLEARANCE + outset`。

### 3.2 收腰（`details.fittedWaist`）

- 高斯窗收窄：`tuck = 0.012 * exp(-((y - waistY)/(0.085H))²)`，下限
  `max(radiusAtTheta + 4mm + outset, rad - tuck)`。绝不让布料切进身体。
- 收腰款跳过腰节布带，改用 `addLeatherBelt`。
- **改完设计字段一定要检查老存档（zustand persist 迁移）**。衣橱里的衣物是
  用户 IndexedDB 里的副本，不是每次从 `seed.ts` 读——新加的 `pattern` / `collar` /
  `details` 字段老存档里根本不存在，3D 会渲染成「素色圆领裙」，看起来就像
  「今天改的效果全没了」。修复走 `useStore.ts` 的 migrate 分支，按 **id** 合并
  设计字段（底色/图案/领型/细节），尺码与穿着记录保持用户现状。
- **迁移判据别用新字段**：曾写 `if (s.pattern !== 'floral') return g`，而老存档
  恰恰**没有** `pattern`，条件永远成立 → 迁移等于没写。判据要用 id 这类稳定键。
- 加了迁移必须**同时 bump `version`**（远端已用到 v10，我们的顺延到 v12），
  否则已经存到旧版本号的浏览器不会重新执行。

### 3.3 V 领「两条直线」的数学条件（2026-11-25，反复踩坑后定稿）

用户要的是「从脖子与肩膀交界点到胸口前，对称的两条直线」。成直线的**充要条件**：
正面投影的 `x` 与 `y` 必须同为 `sinθ` 的线性函数，且横向半径是**常数**。

- `vShape(θ) = 1 - |sinθ|`（纯线性）。**不要** `cos^n`（圆弧）、不要 smoothstep（S 形）。
- 领口圈横向用常数锚 `vAnchorR = shoulderHalf × 0.62` → `x = sinθ · vAnchorR`；
  y 用 vShape 线性升 → 代入后 `y = (shoulderY - vDepth) + (vDepth + rise)·sinθ`。两者同线性 → 直线。
- **不能用随角度变的 `shR` 当半径**（x 变二次量、斜边弯成弧）；不能按 `vs` 插值
  领口半径（θ=±π/2 处退回颈根，开口变钥匙孔）。
- **缺布的两个根因**（用户反馈"V 领向外两侧布料缺失"）：
  1. 主筒下挖后横向半径仍按**原始 y**（肩线附近、壳半径偏小）算，画到低处胸口
     （人体更宽）就陷进身体，皮肤从两侧穿出 → 必须按 **`yDraw = y - vCut`** 取壳半径。
  2. 只挖最后一行会让 `vDepth≈0.09` plunge 超过行距 `≈0.02`，行序倒转拖出细裂缝 →
     多行平滑下挖 `smooth((t-0.82)/0.18)`。
- capRows 的 V 区起点贴主筒顶行实际点（`mainTop.points[i]`），不用肩宽 `shR`
  （否则折面盖住斜边、V 变浅）。
- 侧视肩颈三角尖片真因是 shoulder floor → `vShoulderFade`（`|sinθ|→1` 侧方且
  `e>0.2` 提前淡出），与主筒横向半径无关。
- 验证：`diag_v31.mjs` 确认 V 尖 `(0,1.2947)`、肩颈 `(0.1086,1.4392)`、中点
  `(0.0543,1.3670)` 完全线性。

### 3.4 腰带贴身（2026-11-25）

- `addTorsoBand` 增加可选 `innerLift` 参数：皮带外沿 `lift=0.001`、上下折边内沿
  `innerLift=0`（贴衣身），扣环 z 用 `lift + 0.0015`。大衣/布腰带仍用默认 `innerLift=0.001`。
- **腰带"看不到、只有白色一圈"的根因**：老存档茶歇裙建档时没有 `details.fittedWaist`，
  `structureOf` 判 false → 走 `waistband` 分支生成 `trimMaterial(spec.color)` **同色布腰带**。
  修复双保险：`structureOf.fittedWaist` 对 `category==='dress' && pattern==='floral'` 兜底；
  store `version 8` 迁移给碎花连衣裙补 `details.fittedWaist`。
- 验证：`tmp/t/check_belt_fallback.mjs`（旧 spec 生成 belt 192 顶点、非碎花裙 0 顶点）；
  `render_dress.mjs current-v37` 正/侧视，带身贴衣身、无悬空缝，金扣仍可见。

### 3.5 基础黑短裤（`buildBaseShorts`）

- 短裤是参数化网格、物理全关，不平整来自曲面本身（多层兜底叠加台阶）。
- 定稿：`if (spec.isBase && category==='shorts') → buildBaseShorts()`，复刻历史最平整
  版（`31cecec` / `284d6fa`，逐像素 md5 一致），**其他下装一行未动**。

---

## 4. 通用坑（跨三类都适用）

- **单位**：骨架/贴图有米制和归一化两套，混用会放大/缩小 1.7 倍。渲染前
  `×H` 算完再 `÷H`。`radiusAt`（rx/rz 椭圆）≠ `radiusAtTheta`（逐角截面），别混。
- **中文语义**：「肩膀镂空」= 短袖是单层薄布空筒，**不是露肩/挖肩**。误解会导致
  半天的拓扑开洞白做。
- **存档旧数据**：用户浏览器是 IndexedDB 持久化（`clothtwin-v1`），新增字段不会
  自动补到老存档。要么 `structureOf` 用固有特征兜底，要么加 store `migrate`。
- **WIP 隔离**：`avatar.ts` / `body.ts` / `skeleton.ts` 是用户 WIP，非明确要求不动。
- **协作**：全员直推 `dev`；`main` 只发版；实验性改动另开分支。
- **大目录**：`human_3D/` 1.7GB（含 triposr 权重与 .tmp 渲染图），**不能提交**。

---

## 5. 改动后验证清单

1. `npx tsc --noEmit` 通过（类型）。
2. 离线渲染三视图 + 相关特写，肉眼确认无穿模/破面/尖片。
3. 涉及存档字段时，跑兜底/migration 验证脚本。
4. 涉及 WIP 文件时，`git diff --numstat` 确认未误改。
5. 本机不能开浏览器，最终观感由用户目视确认——在交付说明里写清"待目视项"。
