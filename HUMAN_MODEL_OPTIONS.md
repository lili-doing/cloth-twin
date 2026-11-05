# 开源仿真人 3D 建模方案调研（人物建模升级选型）

> 调研目的：为 ClothTwin「更真实的人物建模」升级选型。
> 当前形象：ANNY 0.6.1（MakeHuman 衍生）网格，问题——太卡通、无法更换身材、发型/面部默认。
> 目标：更真实、可按用户身材（身高/体重/三围 或 身材类型）形变、且与衣服参数（`MODELING_SPEC.md` 的 `radiusAtTheta` 等）精确对齐的人物模型。

---

## 1. 评估维度

| 维度 | 说明 |
|---|---|
| 开源/协议 | 是否开源、授权传染性、商用是否允许 |
| 写实度 | 卡通 → 半写实 → 极写实 |
| GLB/glTF 导出 | Web/Three.js 必需格式 |
| 蒙皮骨骼 | 是否有 rig、能否驱动衣服/换装 |
| 体型形变 | 是否支持 Morph Target / Blend Shape / betas 体型参数 |
| 本地/在线 | 是否需要联网账户或在线生成 |
| 与 ClothTwin 集成 | 19 骨重映射、围度反推衣服参数的难易 |

---

## 2. 方案对比表

| 项目 | 协议 | 写实度 | GLB 导出 | 蒙皮骨 | 体型形变 | 本地/在线 | 商用 | 集成难度 |
|---|---|---|---|---|---|---|---|---|
| **MakeHuman** | AGPL3 | 半写实→较写实 | 需转（FBX/OBJ/Collada） | ✅ | ✅ 3000+ morph | 本地 | 模型资产可商用* | 中（转 glb + 19 骨重映射） |
| **HumGen3D** | GPL | 写实 | 经 Blender | ✅ | ✅ | 本地（需 Blender） | 研究/个人 | 高（依赖 Blender） |
| **Ready Player Me** | 自定义免费许可 | 半写实卡通 | ✅ 原生 glb | ✅ | ⚠️ 有限滑块 | 在线 | 可商用（需账户/品牌） | 极低（官方 three.js SDK） |
| **SMPL / SMPL-X** | 需申请授权 | 中性写实 | 需转 | ✅ + betas | ✅ betas 体型参数 | 本地（需模型文件） | 商用需授权 | 高（自建渲染） |
| **MetaHuman** | 闭源（Epic） | 极写实 | 需桥接 | ✅ + 面部 | ⚠️ 有限 | 在线/UE | UE 项目免费 | 极高（绑定 Unreal） |
| **Daz3D Genesis 8/9** | 商业（模型免费非开源） | 极写实 | 需桥接插件 | ✅ | ✅ morph | 本地 | 个人免费/部分商用限制 | 高（桥接导出） |
| **Character Creator 5** | 商业付费 | 极写实 | 需插件导出 glb | ✅ | ✅ morph | 本地 | 授权清晰可商用 | 高（付费+桥接） |
| **Mixamo** | Adobe 免费（非开源） | 卡通/写实混合 | ✅ 自动绑定 | ✅ | ❌ 无体型定制 | 在线 | 可商用 | 低（仅动画/绑定） |
| **3DPeople** | 学术数据集 | 穿衣人体网格 | ✅ | — | — | 数据集 | 学术 | 不适用（非生成器） |
| **SmartAvatar** | 研究 | 文本/图像引导 | 经 HumGen3D | ✅ | ✅ | 本地（需 Blender） | 研究 | 高 |
| **UniRig** | 开源 | 自动骨架绑定工具 | 辅助 | 自动 | — | 本地 | — | 辅助工具 |

> \* AGPL3 仅约束对 MakeHuman **代码本身**的修改分发；使用其导出模型资产不受传染，可商用。

---

## 3. 与 ClothTwin 技术栈契合度

- 前端 **Three.js / WebGL** → GLB 是必需格式，RPM/SMPL 需转。
- **19 骨参数化骨架**（`src/three/skeleton.ts`）→ 新资产必须重映射蒙皮权重到 19 根骨，否则衣服立刻穿模。
- 体型变化需映射为衣服围度参数（chest/waist/hip）→ 反推 `radiusAtTheta(y,θ)` 与 `FABRIC_CLEARANCE`/`LAYER_GAP`。
- **可商用是硬性要求**（产品化），排除纯研究/需授权方案作为主路线。

---

## 4. 本机环境约束（关键）

- **无外网**：`curl`/`Invoke-WebRequest` 超时；仅 `WebFetch` 可读文本；仅 `npm` 镜像 + `gitee` 可达；`raw.githubusercontent` / `npmjs` / `Sketchfab` / `Ready Player Me` 在线生成 **均不可达**。
- 因此：**MakeHuman 官网下载、RPM 在线生成**当前在本机不可行；**可落地资产仅限本地已有**（含 ANNY、`/d/3D_clothes/three-simplecloth-main/public/*.glb`）。
- 联网资产获取需**在有网机器操作**，或**走 gitee 中转**回本机。

---

## 5. 推荐路线

### 5.1 长期精确路线（推荐）：MakeHuman 系 + Morph Targets
- **理由**：完全本地、开源（AGPL3）、3000+ morph 参数（体型/年龄/性别/肌肉全可调），与「按用户身材形变 + 参数精确对齐」目标最契合；当前 ANNY 本就是其衍生，升级路径平滑。
- **做法**：在有网机器用 MakeHuman 导出带完整 morph targets 的精细 glb → gitee 中转回本机 → 重映射到 19 骨；用 morph 权重驱动 chest/waist/hip 围度，反推衣服 `radiusAtTheta`。
- **商用**：导出模型资产可商用；AGPL 不约束使用其输出。

### 5.2 快速 MVP 路线（演示用）：Ready Player Me
- **理由**：原生 glb + 官方 three.js SDK，集成最快，半写实形象立即可用。
- **限制**：体型滑块有限、依赖在线服务与账户、底层不透明，不适合「参数精确对齐」长期目标；本机需有网环境/gitee 中转。

### 5.3 数学内核备选：SMPL / SMPL-X
- **理由**：`betas` 参数直接对应体型（身高/围度），数学上最契合 `MODELING_SPEC` 的参数化思路，可作「体型参数模型」内核。
- **限制**：需申请授权、网格拓扑固定、需自建渲染管线、商用受限；工程量大，建议作为 Phase 2+ 的形变内核而非直接渲染资产。

---

## 6. 不推荐 / 仅参考

- **MetaHuman**：极写实但闭源、绑定 Unreal，不适合 Web/Three.js 轻量路线。
- **Daz3D / Character Creator**：极写实但商业授权（CC 付费），导出需桥接，非开源。
- **Mixamo**：仅自动绑定+动画，无体型定制，非开源。

---

## 7. 下一步行动

1. **检查本地 ANNY 资产是否带 morph targets**（决定能否在本机直接做真实体型形变）。
2. **有网机器**：用 MakeHuman 导出一个带完整 morph 的精细 glb，gitee 中转回本机，验证 19 骨重映射 + 围度反推。
3. **若需快速真实形象演示**：在有网环境生成 RPM glb 走 gitee 中转。
4. **Phase 2 起**：用 morph targets 替换当前「纯缩放骨架」方案（`body.ts` 的 `M_j = T·S·T` 仅整体缩放，无法真实改变体型轮廓）。
