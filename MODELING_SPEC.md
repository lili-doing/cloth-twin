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

---

## 九、实拍衣物 GLB 的蒙皮版（2026-11-23 新增）

用户实拍衣物由 AI 生成的 GLB 是**真实 3D 衣服**（有袖筒、裤腿、3D 褶皱），
但 `skins: 0`，袖子/裤腿不会随身体动。试穿时优先用蒙皮版，不用参数化网格、
也不贴照片——后两种做法会丢掉原衣版型。

### 9.1 产物契约

| 项 | 约定 |
|---|---|
| 文件名 | `<原 id>-rigged.glb`，与原 GLB 同目录 |
| 顶点空间 | **归一化人体空间**：身高=1、脚底 y=0；运行时按 `rig.lm.H` 等比缩放 |
| 骨骼 | 19 根，顺序/命名与 `BodyRig.bones` 完全一致 |
| 属性 | 保留 `POSITION/NORMAL/TEXCOORD_0`，追加 `JOINTS_0`（UNSIGNED_SHORT VEC4）+ `WEIGHTS_0`（FLOAT VEC4） |
| 材质 | 原 GLB 的 material / texture / UV 原样保留，不重建、不替换 |
| 运行时 | `src/three/riggedGarment.ts::bindRiggedAiGarment` 重绑到 `rig.skeleton`，`bindMatrix = 该网格绑骨那一刻的 matrixWorld`（含身高缩放与 `this.model` 的转台旋转）；失败回退原静态 GLB |

### 9.2 生成链路

```
node scripts/export-rig-cache.mjs        # 从 avatar-f.glb + 默认身材导出 BodyRig 采样表（半径表 + 椭圆半轴 + 骨位）
node scripts/build-rigged-garments.mjs   # 原 GLB → -rigged.glb
node scripts/test-rigged-runtime.mjs     # Node 里验证 GLTFLoader 解析 + 绑定 + 静止零漂移 + 骨骼驱动
node human_3D/scripts/render_rigged_final.mjs   # 离线光栅化出正/侧视图（含运行时那条髋带兜底）
```

### 9.3 对齐规则（2026-11-23 定稿：回到"原始整件摆放"）

**核心原则：横向一律不逐点改写。** 形状必须与用户认可的原始静态 GLB 逐点一致，
只允许"整件各向异性缩放 + 平移"这一种摆放，蒙皮只加权重、不改版型。

摆放完全复刻 `viewer.fitAiGarment`（`originalPlacement()`）：

| 参数 | 上装 | 下装 |
|---|---|---|
| 纵向 `sy` | 档案 `length` ÷ 模型高度，顶边锚 `shoulderY` | 档案 `length` ÷ 模型高度，顶边锚 `waistY + 0.01H` |
| 横向 `sx` | 胸线带上实测模型宽 → 人体 `radiusAt(chestY).rx×2×1.05` | 臀线带上实测模型宽 → `radiusAt(hipY).rx×2×1.08` |
| 深度 `sz` | 胸线带上实测模型深 → `radiusAt(chestY).rz×2×1.05` | 臀线带上实测模型深 → `radiusAt(hipY).rz×2×1.08` |
| 上限 | `sx/sz ≤ 2.0`，只放大不缩小 | `sx/sz ≤ 1.6`，只放大不缩小 |

这条路线保住了：喇叭裤脚、膝部褶皱、臀部曲线、针织衫的 V 领交叠与肩缝连续性。

1. **不要按部位逐点映射。** 试过"裤腿逐高度对齐 `legAt()` + 躯干逐点缩放"和
   "袖子沿轴压缩 + 袖山 blend"，都会把布料揉成积木/把袖子甩开，用户已否决。
2. **上装可以叠一层保守贴身**（`TOP_CONFORM = 0.5`）：只把"离人体表面 + 4mm + 档案 ease
   的悬空量"收掉一半，收的是**相对量**，所以同截面上褶皱的起伏只被等比压小、不会被抹平；
   袖子整段跳过（袖轴不是人体中轴，按中轴收会把袖子压扁）。下装**不做**这层。
3. **按语义区域生成权重**：袖子按袖轴 t 分配到 `shoulder/upperArm/foreArm/hand`，
   裤腿按高度分配到 `thigh/shin/foot`，躯干才用 `hips/spine/chest`。
   不能从人体顶点做 KDTree 继承——袖子会被误绑到躯干骨。
4. **4mm 间隙兜底留在运行时**（`clampAiGarmentToBody`）：它要用 `radiusAtTheta`
   （含分腿点以下的腿区凸包），离线算不出同一套值。带宽：上装 `[hipY-0.02, shoulderY+0.02]`，
   下装 `[crotchY-0.08, waistY+0.05]`。
   **必须带 `r < 0.015` 守卫**：中缝/裆尖顶点贴在人体中轴上（r 只有几毫米），
   按方向外推会放大几十倍甩出一根尖刺。
5. **静止必须零漂移**：`bindMatrix` 取 `matrixWorld`（attached 模式），静止时
   `matrixWorld · bindMatrix⁻¹ · I · bindMatrix = matrixWorld`，渲染位置与未蒙皮逐点相同。
   `test-rigged-runtime.mjs` 会断言 `restDriftMm = 0`，不为 0 就是 bindMatrix 配错了。
6. **法线**：下装是纯仿射，法线按 `S⁻¹·R` 精确变换，保留原 GLB 的分缝/硬边；
   上装叠了贴身修正（非仿射），只能重算。


---

## 十、基础黑短裤版型（2026-11-24 定稿）

基础黑短裤（`base-bottom`，`spec.isBase && category==='shorts'`）是**最内层贴身件**，
没有外衣要盖，也没有"从外衣腰口翻出来"的问题，因此**不复用**外衣那套兜底曲面。

### 10.1 专用分支

`buildPants()` 一进来就分流：

```
if (spec.isBase && spec.category === 'shorts') { buildBaseShorts(...); return }
```

`buildBaseShorts()` 复刻 `31cecec`/`284d6fa` 的简洁版型（离线渲染逐像素一致）：

- **髋筒**：`r = radiusAtTheta(y, θ) + clear`（clear = ease + 4mm + outset），
  一条光滑曲面从腰口到 `hipBottom`，**不叠加** `hipSurface` 的 `legTopOuter` 侧补。
- **裤腿**：`rx = legAt(y).rx × flare + clear`、`rz = legAt(y).rz × flare + clear`
  （`flare = 1 + 0.05t`），直接取实测腿型，**不叠加** `legFloor` / `rzCrotch` / `nearCrotch` 兜底。
- 髋筒下端封盘、裤腿上下端封盘。

### 10.2 为什么不能用外衣那套兜底

外衣/宽松下装的 `buildPants` 为了"盖住内层 + 不穿模"叠加了
`hipSurface`（含 `legTopOuter` 侧补、`side` 从 t=0.6 或 0.86 起外翻）、`waistband` 带、
`legFloor`、`baseW2`、`rzCrotch` 等 5 层修正。用在最内层会在布面上留下
一圈一圈的横向台阶、腰头凸环、髋筒下沿翻边——用户反馈的"面料不平整"就是这个。
`HEAD` 相对 `aecda03` 把 `side` 的外翻区间从 `(t-0.6)/0.4` 收紧到 `(t-0.86)/0.14`，
反而让翻边更集中在髋筒下沿。

### 10.3 验证方式

```bash
node human_3D/scripts/render_base_shorts.mjs current   # 渲染当前黑短裤三视图
node human_3D/scripts/render_base_shorts.mjs 31cecec   # 渲染历史好版本做对比
# 两版 PNG 的 md5 应一致（edd9833d…），即布面回到平整版型
```

注意渲染脚本每次用 esbuild 重新打包源码；比对历史版本时会把该 commit 的
`garment.ts` 取到独立目录，与当前 `builder.ts`/`mannequin.ts`/`skeleton.ts` 打包，
保证只看曲面差异。

---

## 十一、茶歇裙（g_dress_floral）改良（2026-11-24）

`g_dress_floral`「法式碎花茶歇裙」的三处定制，全部由档案 `details` 触发，
不改动其他连衣裙的默认行为。

### 11.1 碎花图案（fabric.ts）

2026-11-25 按用户新参考图重画：底色从 `#F0EAE0` 调到米杏 `#EFE3D4`，
`pattern:'floral'` 改为 6×6 网格、棕色系（`#8B6F5A`/`#A98B72`/`#C8B39C`/`#9C8570`），
四种元素错落混排：**线描空心玫瑰**（三层弧瓣 + 花心圈）、实心叠瓣玫瑰、
五瓣小花、浆果点簇 + 对生叶枝。不再有粉/红/绿饱和色，接近参考图的米棕线稿碎花。
`patternScale=0.7`、`PATTERN_TILE_CM.floral=18` 不变，单花间距约 2cm。

### 11.2 薄袖空筒（addSleeves 的 openSleeve）

连衣裙短袖走 `openSleeve=true`：袖山顶与袖口**都不封盖**，袖子只是一层空布筒，
从肩/袖口看进去是空的，像真实短袖；`domeFloor` 从 0.82 收到 0.68，让袖山入口贴肩，
不留悬空横边。**不是挖肩/露肩**——肩线仍完整，只是袖子本身是薄的单层布。

### 11.3 修身细腰（details.fittedWaist）

`buildDress` 主筒身：启用时以腰线为中心的高斯窗
（`0.012m × exp(-((y-waistY)/(0.085H))²)`）收窄布面，下限取
`radiusAtTheta + 4mm` 防穿模。收腰款跳过腰节带（未收腰轮廓会凸出硬边）。

### 11.4 藏基础白 T（viewer.ts effectiveSpecs）

连衣裙自带完整上衣与袖子，里面基础白 T 会从 V 领/薄袖口顶出来。
`effectiveSpecs` 增加 `hasDress` 判定：存在连衣裙时过滤掉 `isBase && tee`；
黑短裤保留（A 字裙摆敞开，需要贴身层打底）。

### 11.5 棕色皮质细腰带（替代腰节带）

修身款的腰节不再是同色布带：`addLeatherBelt()` 走独立 `leather` builder +
棕色皮革材质（2026-11-25 从 `#6B3F2A` 加深到 `#5B3522`），细带身半高
`0.009H`（全宽约 3cm）。`lift` 曾为看得清抬到 `0.010`，但侧视像悬空的箍；
按用户明确要求改为 `0.003`（只浮出 3mm，紧贴收腰后的衣身）。
金色扣环/孔眼走 `metal` builder，但**连衣裙专用金色五金**
（`dressBuckleMaterial()` `#D9AE45`，金属度 0.72；大衣带扣仍用银灰 `metalMaterial()`）。
扣环 `0.022H × (2×halfH + 0.004H)`，即上下只比带身略长一点，不再是大挂扣；
孔眼和扣环都只比带身浮出 2~3mm。`buildGarment` 的第三个结构件网格 `-belt`
由 `viewer.rebuildGarments()` 正常挂载，不参与布料模拟（`userData.noCloth`）。

### 11.6 对称尖 V 领（2026-11-25 按参考图定型，v32 最终版）

用户明确纠偏两次：参考图的 V 领是「从**脖子与肩膀的交界点**到胸口前
对称的**两条直线**」。不是贴脖子的钥匙孔，也不是圆弧、S 形。

档案 `collar:'v'` 必须真的在三维上挖出 V 口，而不只是把领圈往前下方拉：
主筒顶部按角度下挖，capRows 收口起点同步使用该 V 形顶部，V 口才透出皮肤
而不是在胸前压出一道弧形折痕。

**直线成立的数学条件（关键）**：正面投影要成直线，`x` 与 `y` 必须**同为
`sinθ` 的线性函数**，且横向半径必须是**常数**：

- `vShape(θ) = 1 - |sinθ|`（`cosθ>0` 的前半圈），纯线性，不用 smoothstep
  （S 形）、不用 `cos^n`（圆弧）。`SEG 96` 保证折点采样细。
- 领口圈横向用常数锚半径 `vAnchorR = lm.shoulderHalf × 0.62`，
  于是 `x = sinθ · vAnchorR`；y 用 `vShape` 从 V 尖线性升到肩颈点，
  代入后 `y = (shoulderY - vDepth) + (vDepth + rise)·sinθ`。
  两者同为 `sinθ` 线性 → `y(x)` 是严格直线。
  **绝不能用随角度变化的 `shR` 当等效半径**：`x` 变成二次量，斜边弯成弧。
  也不能按 `vs` 插值领圈半径：`θ=±π/2` 处 `vs=0` 会把肩颈点退回颈根，
  开口变窄成钥匙孔。
- `vDepth=0.055H`（前中约 9.4cm），主筒下挖用
  `smooth(clamp((t-0.82)/0.18,0,1))` 平滑摊到顶部约 9 行。**不能只挖最后
  一行**：`vDepth≈0.09` 远大于行距 `≈0.02`，只挖一行会让最后一行 plunge
  到倒数第二行下方，行序倒转、胸口拖出两道细裂缝；摊到多行后相邻行仍递增。
- **主筒横向半径必须按下挖后的实际高度 `yDraw=y-vCut` 计算**（不能按原始
  y）：原始 y 在肩线附近、壳半径偏小，若画到低处胸口（人体更宽）布就陷进
  身体，皮肤从 V 口两侧穿出成两块椭圆缺布。v36 用 `yDraw` 取壳半径后缺口
  消失。也不要把主筒顶横向收向 `vAnchorR`（旧的 `vRamp`）——同样会把 V
  斜边外侧胸口布收掉露皮肤；侧视尖片的真因是 shoulder floor（见下一条），
  主筒无需横向收窄。
- capRows 的 V 区起点贴主筒顶行实际点（`mainTop.points[i]`），不要用肩宽
  `shR`：shR≈0.14 比主筒顶 V 区 x≈0.02~0.08 宽一大截，中间折面会盖住 V
  斜边（看着像浅领）并拖出细缝。非 V 区仍用 shR 撑三角肌。
- V 区领圈**每一圈** z 都推到胸表面（`pz → cs·surfR`，权重 `vs`），
  不能随 e 淡入：靠近 V 尖的前几圈若退回颈圈 z，就会从里侧盖住主筒下挖
  露出的胸口，正面看成胸口两块悬空方布片。
- V 领肩颈处的 shoulder floor 提前淡出（`vShoulderFade`，`|sinθ|→1` 侧方
  且 `e>0.2`），否则 floor 在 `e≈0.44~0.56` 把 x 撑到比主筒顶还外、
  随后又收回领圈，侧视形成一枚三角尖片。
- V 区滚边退化（保持与领圈同点，不放大不抬高）：尖角处放大滚边会自交出
  一条细白线；非 V 区仍用薄滚边，贴肤余量 5mm 不变。
- 后领贴身：后半圈（cosθ<0）的领圈余量从 5mm 按 `1-0.7·|cosθ|` 收到
  约 1.5mm，后领滚边高度也按同一权重减半；前领 V 区仍保留 5mm。

验证坐标（`diag_v31.mjs` 实测）：V 尖 `(x=0, y=1.2947)`、肩颈锚点
`(x=0.1086, y=1.4392)`、中点 `(x=0.0543, y=1.3670)` 与线性插值完全吻合。
最终版 v36 叠加特写：V 口两侧缺布、细裂缝、肩颈尖片均消失，皮肤只在
V 形三角区露出。

**存档兼容（腰带，2026-11-25 v8 迁移）**：老存档的茶歇裙建档时还没有
`details.fittedWaist`，`structureOf` 判定为 false → 走 `waistband` 分支生成
同色布腰带（用户看到"白色一圈"），看不到棕色皮带。两处修复：
① `structureOf.fittedWaist` 对 `category==='dress' && pattern==='floral'`
兜底为 true，老存档不改数据也能拿到皮带+收腰；
② store `version 8` 迁移给碎花连衣裙补 `details.fittedWaist`，非碎花裙不受影响。

注意：参考照里左右襟**交叉叠压**的裹身细节未做，当前是对称尖 V；
用户若明确要交叉襟线再单独加叠片。

### 11.7 验证

```bash
node tmp/t/render_dress.mjs current-v36             # 三视图（tag 以 current 开头用工作树）
node tmp/t/render_vneck_sides.mjs current-v36       # V 领高分辨率叠加特写（查缺布/裂缝）
node tmp/t/render_dress_overlay.mjs                 # 人体+领口特写，确认 V 口与皮肤
node tmp/t/check_belt_fallback.mjs                  # 验证旧存档 spec 腰带兜底
npx tsc --noEmit                                    # 类型检查
```
