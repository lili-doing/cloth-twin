# ClothTwin 人体与衣服建模参数规范

> **强制约束文件** — 人物建模（我）与衣服建模（文同学）双方必须遵循此规范。
> 任何一方修改涉及本文件的参数，必须同步通知另一方并更新此文档。
> 最后更新：2026-11-05 · 对应代码提交：`1e52d1f` (dev)

---

## 一、核心原则

### 不穿模的数学保证

```
衣服半径(y, θ) ≥ 人体 radiusAtTheta(y, θ) + FABRIC_CLEARANCE + ease_radius + LAYER_GAP × 层序
```

- `radiusAtTheta(y, θ)` — 人体在高度 y、方位角 θ 处的实测表面半径（米）
- `FABRIC_CLEARANCE` — 面料与皮肤最小间隙，固定 **0.004m (4mm)**
- `ease_radius` — 衣物松量换算到半径方向的值，= `spec.ease / 100 / (2π)`
- `LAYER_GAP` — 层间外扩量，固定 **0.012m (12mm)**，按叠穿层数累加

**`radiusAtTheta(y, θ)` 是人体与衣服的共同基线。** 人体侧负责量取并提供这张表，衣服侧和布料物理都从它取半径。量得不准，衣服就会在量不准的部位穿模或悬空。

### 坐标系约定

| 约定 | 说明 |
|---|---|
| 长度单位 | 代码内部统一用**米**；用户输入和衣物档案用**厘米**；`H = height / 100` 做换算 |
| y 轴 | 向上，原点在脚底（地面 y=0） |
| x 轴 | 左右，x+ 朝右 |
| z 轴 | 前后，z+ 朝前（面朝方向） |
| 归一化 | `LandmarksAnchor` 中所有值相对身高归一化（0-1），×H 得到米 |
| 角度 θ | `atan2(x, z)`，0=正前方，π/2=右侧，π=正后方，-π/2=左侧 |
| 角度分格 | 32 格，`Math.round((θ/2π + 0.5) * 32) % 32`（居中分格，不是 floor 左闭） |

---

## 二、人物建模产出参数（我负责，衣服侧消费）

### 2.1 体型参数 BodyParams

> 定义位置：`src/types.ts` → `BodyParams`
> 消费方：`garment.ts` → `girthScale()` 算围度倍率

| 参数 | 类型 | 单位 | 含义 | 精度要求 |
|---|---|---|---|---|
| `height` | number | cm | 身高 | ±0.5cm |
| `chest` | number | cm | 胸围（过乳头最大周长） | ±1cm |
| `waist` | number | cm | 腰围（最细处周长） | ±1cm |
| `hip` | number | cm | 臀围（臀部最宽处周长） | ±1cm |
| `shoulder` | number | cm | 双肩峰宽（肩峰点到肩峰点） | ±1cm |
| `arm` | number | cm | 手臂长（肩峰点到腕骨） | ±1cm |
| `leg` | number | cm | 腿长（股骨大转子到地面） | ±1cm |
| `build` | number | 0-1 | 丰满度（0=纤细，1=丰满） | ±0.1 |

**当前缺失、后续需补充的参数**（做"按用户身材建模"时新增）：

| 参数 | 含义 | 当前兜底值 | 需要精度 |
|---|---|---|---|
| 颈围 | 颈根周长 | `neckR = {0.034H, 0.032H}` 猜测 | ±0.5cm |
| 大腿围 | 大腿最大周长 | `thighR = hipR.rx * 0.46` 推算 | ±1cm |
| 小腿围 | 小腿最大周长 | `kneeR = 0.036H` 固定比 | ±1cm |
| 踝围 | 踝骨周长 | `ankleR = 0.03H` 固定比 | ±0.5cm |
| 上臂围 | 上臂最大周长 | 无独立参数 | ±1cm |
| 前臂围 | 前臂最大周长 | 无独立参数 | ±1cm |
| 头围 | 头部最大周长 | `headR` 固定比 | ±1cm |
| 躯干长 | 坐高（头顶到坐骨） | 各高度按 crotchY 推算 | ±1cm |
| 肩斜角 | 肩线从颈到肩的倾斜 | 无（当前水平） | ±3° |
| 胸凸量 | 胸部最高点突出量 | `bustLift = bustT * 0.025H` | ±5mm |
| 腹凸量 | 腹部突出量（腹围-腰围差） | 无 | ±1cm |
| 臀凸量 | 臀部突出量（臀围-髋围差） | 无 | ±1cm |

### 2.2 骨架关键高度 LandmarksAnchor

> 定义位置：`src/three/skeleton.ts` → `LandmarksAnchor`
> 消费方：`garment.ts`（衣长/裤长/领圈高度）、`cloth.ts`（碰撞分界）

全部相对身高归一化（0-1），×H 得到米。

| 参数 | 含义 | 兜底值（无资产时） | 精度要求 |
|---|---|---|---|
| `ankleY` | 踝骨高度 | 0.04H | ±5mm |
| `kneeY` | 膝盖高度 | 按腿长推算 | ±10mm |
| `crotchY` | 股骨关节高度 | legLen (约 0.54H) | ±10mm |
| `perineumY` | **真实裆点**（两腿分开处） | crotchY - 0.05H | **±5mm（最关键）** |
| `hipY` | 臀围线高度 | crotchY + 0.062H | ±10mm |
| `waistY` | 腰围线高度 | crotchY + 0.145H | ±10mm |
| `chestY` | 胸围线高度 | crotchY + 0.255H | ±10mm |
| `shoulderY` | 肩线高度 | crotchY + 0.345H | ±10mm |
| `neckY` | 颈根高度 | crotchY + 0.385H | ±10mm |
| `headCenterY` | 头部中心高度 | crotchY + 0.455H | ±15mm |
| `headR` | 头部半径 | 0.11H | ±5mm |
| `armLen` | 手臂总长 | shoulderY - 0.014H 到腕 | ±10mm |
| `armOriginX` | 肩关节 x（肱骨头） | shoulderHalf * 0.78 | ±5mm |
| `elbowT` | 肘在肩→腕连线上的归一化位置 | 0.47 | ±0.02 |

**⚠ 高风险参数：**

- **`perineumY`**：真实裆点，不是股骨关节。比 `crotchY` 低约 8cm。下装分腿点和碰撞分界都用它。量错 → 裆部穿模 62mm。
- **`neckCz`**：颈根中心的 z 偏移。资产实测约 5.6cm 偏后。量错 → 领口前后不对称 6cm。

### 2.3 截面半轴 Vec2

> 定义位置：`src/three/skeleton.ts` → `Vec2 { rx, rz }`
> 消费方：`garment.ts`（围度倍率）、`cloth.ts`（碰撞检测）

单位：米。`rx` = 左右半轴，`rz` = 前后半轴。

| 参数 | 含义 | 当前来源 | 精度要求 |
|---|---|---|---|
| `chestR` | 胸围线截面半轴 | 资产实测 `chestRadii` | rx ±3mm, rz ±3mm |
| `waistR` | 腰围线截面半轴 | 资产实测 `waistRadii` | ±3mm |
| `hipR` | 臀围线截面半轴 | 资产实测 `hipRadii` | **±2mm（最易穿模）** |
| `shoulderR` | 肩部截面半轴 | `chestR.rx*1.03, chestR.rz*0.9` | ±5mm |
| `neckR` | 颈根截面半轴 | `{0.034H, 0.032H}` | ±5mm |
| `thighR` | 大腿截面半轴 | 资产实测 `thigh.rx/rz` | ±3mm |

### 2.4 实测轮廓表（最核心）

> 定义位置：`src/three/skeleton.ts` → `LandmarksAnchor`
> 消费方：`BodyRig.radiusAtTheta()` — 人体与衣服的共同基线

| 表名 | 数据结构 | 行数 | 含义 | 量取规则 |
|---|---|---|---|---|
| `torsoProfile` | `{y, rx, rz}[]` | ≥80 | 躯干逐高度截面半轴 | 排除手臂/腿关节顶点，保留躯干/头/肩；包含乳房、三角肌、肩胛骨 |
| `sliceProfile` | `{y, r[32]}[]` | ≥80 | 按角度 32 格的实测轮廓 | 每高度按 `atan2(x,z)` 分 32 格取最大半径；**衣服生成和碰撞检测共用此表** |
| `legProfile` | `{y, cx, cz, rx, rz}[]` | ≥40 | 单腿（左腿）逐高度截面 | 分腿点以下量取；丢弃比下一行窄 15% 以上的顶部桶 |
| `shoulderProfile` | `{y, r[]}[]` | ≥5 | 肩部截面（含三角肌） | 覆盖肩线 ±3cm 范围 |

**全部相对身高归一化（0-1）。**

**量取规则（必须遵守）：**

1. `torsoProfile` 的顶点过滤：按骨骼主导关节排除 `upperArm/foreArm/hand/thigh/shin/foot`，保留 `hips/spine/chest/neck/head/shoulder`。否则乳房顶点会被手臂关节"抢走"，截面窄 2-3cm。
2. `sliceProfile` 的角度分格用 `Math.round` 居中分格，不用 `Math.floor` 左闭。差半格 → 髋部左右不对称 1.6cm。
3. `legProfile` 只量左腿（右腿镜像），股骨中心 `cx` 取绝对值。
4. 分腿点（`perineumY`）以上的整身截面用 `sliceProfile`；分腿点以下用 `legProfile` 的两腿凸包 `max(sliceProfile, legHull)`。

### 2.5 股骨与大腿定位

> 消费方：`garment.ts` → `buildPants()` 腿管定位

| 参数 | 含义 | 兜底值 | 精度要求 |
|---|---|---|---|
| `thigh.cx` | 股骨中心 x（归一化，正数） | `hipR.rx * 0.46` | ±5mm |
| `thigh.cz` | 股骨中心 z（归一化，偏后） | 0 | ±5mm |
| `thigh.rx` | 大腿截面左右半轴 | `hipR.rx * 0.46` | ±3mm |
| `thigh.rz` | 大腿截面前后半轴 | `hipR.rx * 0.46` | ±3mm |

**量错 `thigh.cx` → 腿管同时出现"内侧粘连 + 外侧露肉"。量错 `thigh.cz` → 臀部从裤后穿出。**

### 2.6 颈根偏移

| 参数 | 含义 | 来源 | 精度要求 |
|---|---|---|---|
| `neckCz` | 颈根中心 z（米） | `anchor.joints.neck[2] * H` | ±5mm |

领圈以 `(0, neckY, neckCz)` 为圆心画椭圆，不是以原点。量错 → 前领空 6.6cm、后领切进 5cm。

### 2.7 19 骨实测位置

| 参数 | 含义 | 用途 |
|---|---|---|
| `joints` | `Record<string, [x, y, z]>` 归一化 | 骨架完全跟随资产，`buildRealBody` 退化成纯缩放，避免关节折痕 |

19 骨名称：`hips · spine · chest · neck · head · leftShoulder · leftUpperArm · leftForeArm · leftHand · rightShoulder · rightUpperArm · rightForeArm · rightHand · leftThigh · leftShin · leftFoot · rightThigh · rightShin · rightFoot`。

### 2.8 形状形变场（Phase 2，仅「新人物」变体启用）

> 定义：`public/models/body-morphs.json` + `src/three/bodymorph.ts`
> 数据源：MakeHuman CC0 1.0 的 `data/targets/measure/*-circ-{incr,decr}.target`

`girth` 只是等比缩放整个截面，而真实体型变化不是等比的：乳房前侧涨得比后背多、腰侧收得比腹部深。形变场补的就是这部分**形状分布**，不负责围度。

| 字段 | 含义 |
|---|---|
| `binsY / binsA` | 48 层归一化身高 × 32 格角度（与 `SLICE_ANG` 一致） |
| `channels.{bust,waist,hips}.dr` | 径向位移场，单位 = 归一化身高 |
| `channels.*.dy` | 竖直位移场，**保留但暂不施加**（改顶点 y 却不改轮廓表行 y 会让两层错位） |
| `channels.*.peakY / yLo / yHi` | MakeHuman 坐标系下的形变质心与有效区 |

**双方必须遵守：**

1. **零均值**：每层高度的环向 `dr` 均值为 0。整体围度只由 `girthAt(y)` 负责，形变场不得贡献围度。
2. **同步写入**：形变必须同时施加到人体 `positions` **和** `meta.sliceProfile` / `meta.shoulderProfile` 的 `r[]`。衣服读的是后者，只改顶点必然穿模。`scripts/verify-body-morphs.mjs` 断言两者变化量偏差 < 1e-6。
3. **不改 `torsoProfile`**：它是 `landmarks()` 计算 `girth` 的基线，改它会让围度反馈漂移。
4. **不改 `jointHeads`**：骨位不随体型变，骨架仍完全跟随资产。
5. **解剖对齐**：两套资产头身比不同，运行时按实测 `chestY / waistY / hipY` 平移形变质心，并用高斯窗限制在躯干。
6. **衣服侧无需改动**：`radiusAtTheta()` 仍是唯一基线，衣服继续按它取点 + `FABRIC_CLEARANCE` 即可。

**变体开关**：`TwinViewer.setBodyVariant('original' | 'morph')`。`original`（默认）= `avatar-f.glb`，零形变、现有渲染结果不变；`morph` = 备份资产 `avatar-morph.glb` + 上述形变。两份资产文件内容相同，可直接对比、随时回退。

---

## 三、衣服建模产出参数（文同学负责，人体侧消费）

### 3.1 版型参数 GarmentSpec

> 定义位置：`src/types.ts` → `GarmentSpec`
> 消费方：`garment.ts` → `buildTop()` / `buildPants()` / `buildSkirt()`

| 参数 | 类型 | 单位 | 含义 | 精度要求 |
|---|---|---|---|---|
| `category` | Category | — | 品类（tee/shirt/hoodie/sweater/dress/coat/vest/pants/skirt/shorts） | 必填 |
| `length` | number | cm | 衣长（肩线到下摆） | ±1cm |
| `chest` | number | cm | 成衣胸围 | ±1cm |
| `waist` | number | cm | 成衣腰围（下装必填） | ±1cm |
| `hip` | number | cm | 成衣臀围（下装必填） | ±1cm |
| `shoulder` | number | cm | 成衣肩宽 | ±1cm |
| `sleeve` | number | cm | 袖长 | ±1cm |
| `hem` | number | cm | 下摆围度（裙/裤） | ±1cm |
| `ease` | number | cm | 松量 = 成衣围度 - 人体围度 | ±0.5cm |
| `collar` | CollarKind | — | 领型（crew/v/band/hood/shirt） | 必填 |
| `material` | MaterialKind | — | 面料（cotton/polyester/wool/denim/silk/leather/blend） | 必填 |
| `pleats` | number | 0-1 | 褶量 | ±0.1 |

**`spec.ease` 是成衣围度与人体围度之差。** 8cm 以内按贴身处理（`loose` 取下限），超过 8cm 开始加松。这个值必须和 `BodyParams` 的对应围度配对算，不能单独填死。

### 3.2 间隙常量（双方共同遵守，不可单方面修改）

> 定义位置：`src/three/garment.ts`

| 常量 | 值 | 含义 | 修改约束 |
|---|---|---|---|
| `FABRIC_CLEARANCE` | **0.004m (4mm)** | 面料与皮肤最小间隙（半径方向） | 不可大于 6mm（会虚报尺码）；不可小于 2mm（会 z-fighting） |
| `LAYER_GAP` | **0.012m (12mm)** | 外层比内层最小外扩量 | 不可小于 8mm（薄截面处层间共面）；不可大于 16mm（腰腹过厚） |

### 3.3 品类松量表 FIT（文同学维护）

> 定义位置：`src/three/garment.ts` → `FIT`

每种品类的松量下限。`spec.ease` 只在这个下限之上继续加松。

| 品类 | loose | hang | flare | neckPad | neckDrop | sleevePad |
|---|---|---|---|---|---|---|
| tee | 0.3 | 0.010 | 0.003 | 0.018 | 0.026 | 0 |
| shirt | 0.5 | 0.024 | 0.008 | 0.016 | 0.018 | 0.008 |
| hoodie | 0.85 | 0.040 | 0.014 | 0.026 | 0.012 | 0.026 |
| sweater | 0.6 | 0.030 | 0.010 | 0.022 | 0.026 | 0.016 |
| dress | 0.35 | 0.010 | 0.004 | 0.020 | 0.024 | 0.010 |
| coat | 0.9 | 0.045 | 0.022 | 0.018 | 0.038 | 0.040 |
| vest | 0.65 | 0.030 | 0.010 | 0.024 | 0.026 | 0 |
| pants | 0 | 0 | 0 | — | — | — |
| skirt | 0 | 0 | 0 | — | — | — |
| shorts | 0 | 0 | 0 | — | — | — |

### 3.4 面料风格表 FABRIC_STYLE（文同学维护）

> 定义位置：`src/three/cloth.ts` → `FABRIC_STYLE`

| 材质 | wind | rate | swing | damp | stiff |
|---|---|---|---|---|---|
| silk | 1.0 | 1.4 | 1.25 | 0.985 | 0.5 |
| polyester | 0.85 | 1.15 | 1.0 | 0.978 | 0.62 |
| cotton | 0.62 | 1.0 | 0.75 | 0.97 | 0.72 |
| blend | 0.66 | 0.96 | 0.8 | 0.972 | 0.68 |
| wool | 0.4 | 0.78 | 0.45 | 0.962 | 0.88 |
| denim | 0.32 | 0.7 | 0.3 | 0.955 | 0.94 |
| leather | 0.24 | 0.64 | 0.18 | 0.945 | 1.0 |

### 3.5 照片纹理参数（路径 B：平铺照覆盖）

| 参数 | 含义 | 要求 |
|---|---|---|
| `photoTextureUrl` | 正面平铺照 URL | 分辨率 ≥ 512×512，正面平铺拍摄，背景纯色 |
| `backTextureUrl` | 背面平铺照 URL（可选） | 同上；没有则正面纹理镜像到背面 |
| `photoMeshPhotos` | `{front, back?}` | 用于纯代码伪 3D 的轮廓挤出 + 贴图 |

---

## 四、布料物理参数（双方共用，不可单方面修改）

> 定义位置：`src/three/cloth.ts`

### 4.1 摆幅控制

| 参数 | full 模式 | hem 模式 | 含义 |
|---|---|---|---|
| `maxOffXZ` | 0.075 × flutter × swing | 0.05 × flutter × swing | xz 最大位移（离体+贴体共用） |
| `maxOffY` | 0.022 | 0.022 | y 最大位移（衣长不变） |
| `maxInXZ` | **0.0015 (1.5mm)** | 0.0015 | 径向朝内最大位移（只夹朝身体方向） |
| `springXZ` | 0.05 / max(0.3, flutter) | 0.1 / max(0.3, flutter) | xz 回中弹簧刚度 |
| `springY` | 0.45 | 0.45 | y 强锚定刚度 |

### 4.2 基础层动态强度 BASE_FLUTTER

| 品类 | flutter | 说明 |
|---|---|---|
| shorts | 0 | 完全静止，不做物理 |
| tee | 0.35 | 轻微呼吸感，摆幅 ≤ 2.6cm |
| shirt | 0.35 | 同上 |
| vest | 0.3 | 更紧 |
| 外衣（默认） | 1 | 正常摆幅 |

### 4.3 碰撞参数

| 参数 | 值 | 含义 |
|---|---|---|
| 碰撞外推余量 | 0.012m (12mm) | 推到 `radiusAtTheta(y, θ) + 12mm` |
| 躯干/腿区分界 | `perineumY` | 真实裆点以上按整块躯干碰撞 |
| 裆部补兜范围 | `perineumY ± 3cm` | 两腿刚分开处仍按整块兜一遍 |
| 腿圆柱半径 | `thighR = 0.058 × H × (1 + build × 0.14)` | 髋部 |
| 膝圆柱半径 | `kneeR = 0.036 × H` | 膝盖 |
| 踝圆柱半径 | `ankleR = 0.03 × H` | 脚踝 |
| 腿碰撞余量 | +0.015m (15mm) | 圆柱半径外扩 |

---

## 五、参数依赖链

```
人体侧（我）                         衣服侧（文同学）
─────────                           ─────────
BodyParams                           GarmentSpec
  height ─────────┐                   category ──→ FIT 表
  chest ──────────┼──→ girthScale ←── chest
  waist ──────────┤                   waist
  hip ────────────┤                   hip
  build ──────────┤                   ease ──→ ease_radius
                  │                   material ──→ FABRIC_STYLE
LandmarksAnchor    │                  length
  perineumY ──────┼──→ 分腿点         sleeve
  neckCz ─────────┼──→ 领圈圆心       collar
  crotchY ────────┤                   hem
  chestY/waistY...┘

实测轮廓表
  torsoProfile ──┐
  sliceProfile ──┼──→ radiusAtTheta(y,θ) ──┬──→ 衣服生成半径
  legProfile ────┘                         └──→ 碰撞检测半径
  shoulderProfile

间隙常量（共同遵守）
  FABRIC_CLEARANCE = 4mm
  LAYER_GAP = 12mm
```

---

## 六、变更协议

### 谁改什么必须通知谁

| 改动 | 影响方 | 必须通知 |
|---|---|---|
| `BodyParams` 新增字段 | 衣服侧 `girthScale` | 文同学 |
| `LandmarksAnchor` 新增字段 | 衣服侧 `garment.ts` | 文同学 |
| `torsoProfile` / `sliceProfile` 格式变 | `BodyRig.radiusAtTheta` | 文同学 |
| `perineumY` 定义变 | 下装分腿 + 碰撞分界 | 文同学 |
| `FABRIC_CLEARANCE` / `LAYER_GAP` 改值 | 人体侧碰撞 + 分层渲染 | 我 |
| `FIT` 表改值 | 人体侧 `girthScale` 依赖 | 我 |
| `FABRIC_STYLE` 改值 | 物理摆幅 | 双方 |
| `BASE_FLUTTER` 改值 | 基础层物理 | 双方 |

### 换人体资产时的强制检查清单

1. [ ] 重新量取 `torsoProfile`（排除手臂/腿关节顶点）
2. [ ] 重新量取 `sliceProfile`（32 格居中分格）
3. [ ] 重新量取 `legProfile`（左腿，丢掉顶部窄桶）
4. [ ] 重新量取 `perineumY`（中缝 |x|<1cm 的最低层）
5. [ ] 重新量取 `neckCz`（颈根 z 偏移）
6. [ ] 重新量取 `thigh.cx / thigh.cz / thigh.rx / thigh.rz`
7. [ ] 重新量取 `shoulderProfile`（含三角肌）
8. [ ] 重新量取 19 骨 `joints` 位置
9. [ ] 重新量取 `elbowT`（肩→腕连线上肘的归一化位置）
10. [ ] 重算 `chestRadii / waistRadii / hipRadii`
11. [ ] 跑 `npm run typecheck` 确认类型通过
12. [ ] 跑离线渲染体检（`tmp/basewear-check.mjs`）确认穿模为 0

### 录入真实衣服时的强制检查清单

1. [ ] 从照片/尺码标签重建 `spec.chest / waist / hip`（cm）
2. [ ] 量取 `spec.length / sleeve / hem`（cm）
3. [ ] 计算 `spec.ease = 成衣围度 - 人体围度`
4. [ ] 确认 `spec.category` 对应 `FIT` 表有正确行
5. [ ] 确认 `spec.material` 对应 `FABRIC_STYLE` 表有正确行
6. [ ] 如有平铺照，填 `photoTextureUrl` 和 `backTextureUrl`
7. [ ] 跑试穿渲染确认无穿模

---

## 七、参数精度与穿模的关系

根据历史修复数据，参数误差与穿模量的关系：

| 误差来源 | 误差量 | 导致的穿模量 | 历史提交 |
|---|---|---|---|
| `sliceProfile` 角度分格差半格 | 1.6cm（髋部） | 白T歪斜、短裤偏窄侧顶出 | `31cecec` |
| `perineumY` 用错（拿了 crotchY） | 8cm | 裆中心人体穿出 62mm | `31cecec` |
| `torsoProfile` 漏量乳房顶点 | 2-3cm | 胸部穿模 8.83% | `f604635` |
| 髋部碰撞用椭圆而非实测截面 | 1-2cm | 臀部动态穿模 17848px / 15.4mm | `701e1e3` |
| 髋部碰撞按两根大腿圆柱算 | 3.8cm | 白T下摆撑到直径 43cm | `701e1e3` |
| `maxOffXZ` 不区分内外方向 | 全摆幅 7.5cm | 臀部内摆穿模 15.4mm | `701e1e3` |
| `neckCz` 未量取 | 5.6cm | 前领空 6.6cm、后领切进 5cm | `31cecec` |
| `thighCx` 用错 | 2.4cm | 内侧粘连 + 外侧露肉 | `31cecec` |

**结论：截面表 2mm 的误差就足以导致可见穿模。所有实测参数必须精确到毫米级。**

---

## 八、文件与代码位置索引

| 参数/定义 | 文件 | 行号（约） |
|---|---|---|
| `BodyParams` | `src/types.ts` | L33-42 |
| `GarmentSpec` | `src/types.ts` | L48-78 |
| `Landmarks` | `src/three/skeleton.ts` | L9-71 |
| `LandmarksAnchor` | `src/three/skeleton.ts` | L102-145 |
| `ellipseFromCircumference` | `src/three/skeleton.ts` | L79-90 |
| `FABRIC_CLEARANCE` | `src/three/garment.ts` | L206 |
| `LAYER_GAP` | `src/three/garment.ts` | L225 |
| `girthScale` | `src/three/garment.ts` | L241-260 |
| `FIT` 表 | `src/three/garment.ts` | L288-306 |
| `BASE_FLUTTER` | `src/three/cloth.ts` | L49-54 |
| `FABRIC_STYLE` | `src/three/cloth.ts` | L22-33 |
| `maxOffXZ / maxInXZ / maxOffY` | `src/three/cloth.ts` | L282-289 |
| `resolveBody` | `src/three/cloth.ts` | L446-525 |
| `pushOutRadial` | `src/three/cloth.ts` | L534-543 |
| `radiusAtTheta` | `src/three/skeleton.ts` | L421+ |
| `templateAnchors` | `src/three/avatar.ts` | L885+ |
| `torsoProfile`（量取） | `src/three/avatar.ts` | L251+ |
| 基础层 specs | `src/three/basewear.ts` | L25-65 |
