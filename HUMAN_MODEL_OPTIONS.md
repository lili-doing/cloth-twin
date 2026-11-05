# 开源仿真人 3D 建模方案调研（人物建模升级选型）

> 调研目的：为 ClothTwin「更真实的人物建模」升级选型。
> **当前形象（2026-11-05 离线核实更正）**：`public/models/avatar-f.glb` —— 26.5k 顶点写实女性网格，自带照片级皮肤贴图、真实眼球、长发。它正是 Mixamo `catwalk.glb` 剥掉连衣裙/高跟鞋后的裸身版（见第 8 节）。`src/three/avatar.ts` 已在运行时完成 65 骨 → 19 骨重映射、T-pose→A-pose、归一化与截面实测。旧文档里「ANNY 0.6.1 卡通网格」是过时的兜底路径描述，`body.ts` 只在 `avatar-f.glb` 加载失败时才回退到它。
> 真正的问题：资产**无 morph targets**，无法按身材真实形变（只能整体缩放）；发色/材质渲染仍偏卡通。这两点不是"换一个更真实的成品人物"能解决的。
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
- 因此：**MakeHuman 官网下载、RPM 在线生成、Daz/CC/MetaHuman 成品获取**当前在本机均不可行；**可落地资产仅限本地已有**（`public/models/avatar-f.glb` 等 + `/d/3D_clothes/three-simplecloth-main/public/*.glb`）。
- 联网资产获取需**在有网机器操作**，或**走 gitee 中转**回本机。

---

## 5. 推荐路线

### 5.1 长期精确路线（推荐）：MakeHuman 系 + Morph Targets
- **理由**：完全本地、开源（AGPL3）、3000+ morph 参数（体型/年龄/性别/肌肉全可调），与「按用户身材形变 + 参数精确对齐」目标最契合。
- **做法**：在有网机器用 MakeHuman 导出带完整 morph targets 的精细 glb → gitee 中转回本机 → 按 `avatar.ts` 现有流程重映射到 19 骨；用 morph 权重驱动 chest/waist/hip 围度，反推衣服 `radiusAtTheta`。
- **商用**：导出模型资产可商用；AGPL 不约束使用其输出。
- **注意**：当前在用资产是 Mixamo/catwalk 系（不是 MakeHuman 衍生），换资产后 `avatar.ts` 的 `BONE_MAP` 需按新骨骼命名调整。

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

详细「做好的成品人物能否直接用」结论见第 8 节。

---

## 7. 下一步行动

1. ~~检查本地 ANNY 资产是否带 morph targets~~ —— **已核实：本机 5 个 glb 的 `morph` 全为 0，无一支持体型形变**（见第 8 节）。
2. **本机不需要再"接入 catwalk"**：`avatar-f.glb` 就是 catwalk 的裸身版，已接入。完整版 catwalk 多出来的只是连衣裙/高跟鞋/走秀动画，接进来不会让人物更真实，反而与分层穿衣冲突。
3. **有网机器**：用 MakeHuman 导出一个带完整 morph 的精细 glb，gitee 中转回本机，验证 19 骨重映射 + 围度反推。
4. **若需快速真实形象演示**：在有网环境生成 RPM glb 走 gitee 中转。
5. **Phase 2 起**：用 morph targets 替换当前「纯缩放骨架」方案（`body.ts` 的 `M_j = T·S·T` 仅整体缩放，无法真实改变体型轮廓）。

---

## 8. 「做好的成品人物能直接用吗」——核实结论（2026-11-05）

### 8.1 结论：Daz3D / CC5 / MetaHuman 的成品人物，本机都不能直接用

| 障碍 | 说明 |
|---|---|
| **不是开源** | 三者均为商业产品/Daz 商店内容，没有「开源人物形象」这一说；成品人物的使用受各自 EULA 约束，不能当作开源资产自由分发或二次发布。 |
| **格式与渲染绑定** | Daz (`.duf`/OBJ/FBX)、CC5 (`.ccProject`/FBX)、MetaHuman (UE 资产) 都不是 glb；MetaHuman 明确要求「必须通过虚幻引擎进行最终渲染」，不能导出网格给 Three.js/Web 直接用。Daz/CC 的成品要进 Web 需经 Blender 转 glb + 重绑骨骼 + 材质重做。 |
| **骨骼与本项目不兼容** | 三者骨骼（Genesis 8/9、CC 骨架、MetaHuman 面部+身体 rig）与 ClothTwin 的 19 骨完全不同，必须重映射蒙皮权重，并重新实测 `torsoProfile`/`sliceProfile`/`legProfile`，否则衣服立刻穿模。 |
| **无 morph / 体型不可调** | 成品人物是固定体型的单体网格；即使导入，也只能整体缩放，仍然做不到「按用户三围形变」。 |
| **本机无外网** | Daz/CC 需下载安装器与商店内容，MetaHuman Creator 是云端服务；本机 `curl`/`Invoke-WebRequest` 超时，仅 WebFetch 可读文本，三者都下载不到。 |

> 补充：Daz 官网确有 `daz-licenses` 页说明「在游戏等交互场景使用 3D 模型」属于单独授权类别；CC5 于 2025-08-27 发布、商业化授权；MetaHuman Creator 2025 起完全并入 UE 5.6。三者都更接近「付费/受限授权的素材生态」，不是可直接放入开源项目的资产。

### 8.2 本机离线核实：现有资产清单（`tmp/inspect_glb.mjs` 解析 GLB JSON chunk）

| 文件 | 骨架 | mesh / 材质 | 顶点数 | morph | 动画 |
|---|---|---|---|---|---|
| `public/models/avatar-f.glb`（**当前在用**） | 132 节点 | 3 mesh：`body`(26591) / `hair_inner`(8184) / `eyes_inner`(386)，5 张贴图 | 35161 | **0** | 0 |
| `/d/3D_clothes/.../catwalk.glb` | Mixamo `mixamorig:*` 139 节点 | 10 mesh，8 材质：含 `dress`(1891) / `body`(26591) / `hair_inner`(8184) / `eyes_inner`(386) / `Heels_V1` | 61500 | **0** | `catwalk` 走秀 |
| `.../dude.glb` | Rigify `DEF-*` 88 节点 | 5 mesh，含顶点色 | — | **0** | 1 |
| `.../dance.glb` | Mixamo 103 节点 | 4 mesh（Beta_Surface 等） | — | **0** | 1 |
| `.../skirt.glb` | Rigify `DEF-*` 40 节点 | 3 mesh | — | **0** | 1 |

**关键发现**：`avatar-f.glb` 的 `body`/`hair_inner`/`eyes_inner` 三个 mesh 的顶点数与 `catwalk.glb` **逐一完全一致**（26591 / 8184 / 386），材质名也相同 —— 它就是 catwalk 剥掉 `dress` 连衣裙、`Heels_V1` 高跟鞋、`Plane`/`Cylinder` 道具与走秀动画后的裸身版。`avatar.ts` 头部注释也写明「现成的写实人物（catwalk.glb，26.5k 顶点）已经在本地，运行时做一次提取」。

**所以**：项目里其实早就用上了一个「做好的真实人物形象」，且 19 骨重映射、截面实测链路全部跑通。用户感觉"卡通"的根因不是缺写实资产，而是 ① 无 morph 导致身材不可变 ② 发色/皮肤材质渲染观感 ③ 头发造型。换 Daz/CC/MetaHuman 成品既下载不到、也不能解决 ①。
