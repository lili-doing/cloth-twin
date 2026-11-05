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
| **MakeHuman** | **资产 CC0 1.0** / 代码 AGPL3 | 半写实→较写实 | 需转（FBX/OBJ/Collada） | ✅ | ✅ 3000+ morph | 本地 | ✅ 资产公有领域可商用 | 中（转 glb + 19 骨重映射） |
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

> \* **授权已核实更正（2026-11-05）**：`makehumancommunity/makehuman` 把代码与资产分开授权 —— `LICENSE.ASSETS.md` 是 **CC0 1.0**（公有领域，可商用、可再分发、无需署名，每个 `.target` 文件头也写明「explicitly released as CC0 in september 2020」），`LICENSE.CODE.md` 才是 **AGPL-3.0**（仅约束软件代码本身）。旧版本文档写「AGPL3，模型资产可商用」是把两者混为一谈了；CC0 比"可商用"更彻底，对产品化最友好。

---

## 3. 与 ClothTwin 技术栈契合度

- 前端 **Three.js / WebGL** → GLB 是必需格式，RPM/SMPL 需转。
- **19 骨参数化骨架**（`src/three/skeleton.ts`）→ 新资产必须重映射蒙皮权重到 19 根骨，否则衣服立刻穿模。
- 体型变化需映射为衣服围度参数（chest/waist/hip）→ 反推 `radiusAtTheta(y,θ)` 与 `FABRIC_CLEARANCE`/`LAYER_GAP`。
- **可商用是硬性要求**（产品化），排除纯研究/需授权方案作为主路线。

---

## 4. 本机环境约束（2026-11-05 22:58 更新：外网已恢复）

> **用户告知并实测：外网已恢复，二进制文件也能直接下载。旧的「本机无外网 / 只能走 gitee 中转」约束作废。**

实测通（HTTP 200）的端点：`raw.githubusercontent.com`、`registry.npmjs.org`、`api.github.com`、`github.com`、`pypi.org`、`huggingface.co`、`smpl.is.tue.mpg.de`、`gitee.com`、`registry.npmmirror.com`、`sketchfab.com`。
二进制实测：从 GitHub raw 下载 `CesiumMan.glb` 成功（438044 字节，文件头 `glTF` 魔数校验通过），确认**不再需要中转**。

- **仍然存在的限制**：本机**无法启动浏览器**（Edge headless / Playwright / agent-browser 均被沙箱 SIGTERM），要看渲染结果仍需离线光栅器 `tmp/glb.mjs` + `tmp/raster.mjs`。
- 个别站点证书异常：`www.makehumancommunity.org` 报 `SEC_E_WRONG_PRINCIPAL`（SNI 主体不符），但 GitHub 上的 MakeHuman 仓库与 raw 文件完全可达，不影响取资产。
- 因此本文后续所有「有网机器导出 → gitee 中转回本机」的措辞均可简化为**本机直接下载 + 本地转换**。

---

## 5. 推荐路线

### 5.1 长期精确路线（推荐，且**现已可在本机直接执行**）：MakeHuman CC0 资产 + Morph Targets
- **理由**：资产 **CC0**（公有领域，商用无顾虑）、3000+ morph 参数、而且**自带按围度命名的 target**，与「按用户三围形变 + 参数精确对齐」目标最契合。
- **关键发现（2026-11-05 联网核实）**：`makehuman/data/targets/measure/` 下有 40 个（20 对）`*-incr/-decr` 成对的围度/长度 morph target，三围齐全：
  - `measure-bust-circ-incr/decr.target`（胸围）
  - `measure-waist-circ-incr/decr.target`（腰围）
  - `measure-hips-circ-incr/decr.target`（臀围）
  - 另有 neck / shoulder / thigh / calf / ankle / wrist / upperarm / underbust 等围度与长度 target —— 正好对上 `MODELING_SPEC.md` 里列的「待补参数」。
  - 配套：`makehuman/data/3dobjs/base.obj`（1.75MB 基础网格）、`data/rigs/default.mhskel`（骨架）、`data/rigs/default_weights.mhw`（蒙皮权重）、`data/skins/`（贴图）。
- **做法（无需再中转）**：本机直接下载上述文件 → 把 `.target` 转成 glTF morph targets（`.target` 是纯文本 `顶点索引 dx dy dz` 列表）→ 按 `avatar.ts` 现有流程重映射到 19 骨 → 用 chest/waist/hip 的比值驱动对应 morph 权重，再由同一组比值反推衣服 `radiusAtTheta`。
- **商用**：CC0，无署名/传染要求。
- **注意**：当前在用资产是 Mixamo/catwalk 系（不是 MakeHuman 衍生），换资产后 `avatar.ts` 的 `BONE_MAP` 需按新骨骼命名调整；`buildRealBody` 的「纯缩放」假设也要改成「morph 形变后重新量截面」。

### 5.2 快速 MVP 路线（演示用）：Ready Player Me
- **理由**：原生 glb + 官方 three.js SDK，集成最快，半写实形象立即可用。
- **限制**：体型滑块有限、依赖在线服务与账户、底层不透明，不适合「参数精确对齐」长期目标。外网已恢复，此路线现在技术上可达，但仍不推荐作为主路线。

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

## 7. 下一步行动（外网恢复后重排）

1. ~~检查本地 ANNY 资产是否带 morph targets~~ —— **已核实：本机 5 个 glb 的 `morph` 全为 0，无一支持体型形变**（见第 8 节）。
2. **本机不需要再"接入 catwalk"**：`avatar-f.glb` 就是 catwalk 的裸身版，已接入。完整版 catwalk 多出来的只是连衣裙/高跟鞋/走秀动画，接进来不会让人物更真实，反而与分层穿衣冲突。
3. **【现在可做，推荐】本机直接下载 MakeHuman CC0 资产**：`base.obj` + `default.mhskel` + `default_weights.mhw` + `targets/measure/*.target` + `skins/`，写一个 `.target → glTF morph target` 的转换脚本，产出带三围 morph 的 glb。不再需要 gitee 中转。
4. **验证链路**：按 `avatar.ts` 现有流程重映射 19 骨 → 用 chest/waist/hip 比值驱动 morph → 重新量 `sliceProfile`/`torsoProfile` → 反推衣服 `radiusAtTheta`，用离线光栅器检查穿模。
5. **Phase 2 落地**：用 morph targets 替换当前「纯缩放骨架」方案（`body.ts` 的 `M_j = T·S·T` 仅整体缩放，无法真实改变体型轮廓），让 6 种身材预设真正改变网格形状。
6. **可选**：若只需快速换脸/换发型演示，再考虑 RPM（仍需账户）。

---

## 8. 「做好的成品人物能直接用吗」——核实结论（2026-11-05）

### 8.1 结论：Daz3D / CC5 / MetaHuman 的成品人物，本机都不能直接用

| 障碍 | 说明 |
|---|---|
| **不是开源** | 三者均为商业产品/Daz 商店内容，没有「开源人物形象」这一说；成品人物的使用受各自 EULA 约束，不能当作开源资产自由分发或二次发布。 |
| **格式与渲染绑定** | Daz (`.duf`/OBJ/FBX)、CC5 (`.ccProject`/FBX)、MetaHuman (UE 资产) 都不是 glb；MetaHuman 明确要求「必须通过虚幻引擎进行最终渲染」，不能导出网格给 Three.js/Web 直接用。Daz/CC 的成品要进 Web 需经 Blender 转 glb + 重绑骨骼 + 材质重做。 |
| **骨骼与本项目不兼容** | 三者骨骼（Genesis 8/9、CC 骨架、MetaHuman 面部+身体 rig）与 ClothTwin 的 19 骨完全不同，必须重映射蒙皮权重，并重新实测 `torsoProfile`/`sliceProfile`/`legProfile`，否则衣服立刻穿模。 |
| **无 morph / 体型不可调** | 成品人物是固定体型的单体网格；即使导入，也只能整体缩放，仍然做不到「按用户三围形变」。 |
| ~~本机无外网~~（**已失效**） | 2026-11-05 22:58 外网已恢复，二进制可下载。此项不再是障碍，但**前四项（授权/格式/骨骼/morph）依然成立**，所以结论不变。 |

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

**所以**：项目里其实早就用上了一个「做好的真实人物形象」，且 19 骨重映射、截面实测链路全部跑通。用户感觉"卡通"的根因不是缺写实资产，而是 ① 无 morph 导致身材不可变 ② 发色/皮肤材质渲染观感 ③ 头发造型。换 Daz/CC/MetaHuman 成品**即使现在能下载也解决不了 ①**（固定体型单体网格 + 授权受限），真正该做的是换用带围度 morph 的 CC0 资产（第 5.1 节）。

---

## 9. Phase 2 落地（2026-11-05）：备份新人物 + 开关隔离

用户要求「不要在现在人物身上改」，所以形变**没有接入现有人物**，而是复制出一份新人物承载全部实验改动。

### 9.1 隔离方式

| 变体 | 资产 | 模板链路 | 形变 |
|---|---|---|---|
| `original`（**默认**） | `avatar-f.glb` | `body.ts::loadBodyTemplate()` | 无，与改动前逐字节一致 |
| `morph`（β） | `avatar-morph.glb`（`avatar-f.glb` 的副本，4.7 MB） | `bodymorph.ts::loadMorphTemplate()` | MakeHuman CC0 形状形变场 |

`TwinViewer.setBodyVariant('original' | 'morph')` 切换；「我的数字形象」页左上角有对比按钮。两份资产文件内容相同，可直接对比、随时回退。新人物加载失败会自动回退到原人物模板，页面不会空白。

### 9.2 为什么是「形变场迁移」而不是直接换 morph 资产

MakeHuman `base.obj` 是 19158 顶点，当前 `avatar-f.glb` 是 26591 顶点的另一套拓扑，顶点索引不通用；整套换成 MakeHuman 基础网格又会丢掉现有照片级皮肤贴图、真实眼球、长发，写实度倒退。所以把 `.target` 重采样成与拓扑无关的 `(归一化身高 y, 角度 θ) → 径向位移 dr` 场，运行时按每个顶点自身的 `(y,θ)` 查表施加。

**核实过的关键细节**：MakeHuman 的 `+z` 就是正面（bust `incr` 的最大 `dz=0.198` 落在 `z=+1.20`、`y=0.768`），与 ClothTwin `θ=0 → +z` 一致，不需要翻转坐标；否则乳房会跑到后背。

### 9.3 防穿模的处理

衣服半径来自 `BodyRig.radiusAtTheta()` → `meta.sliceProfile`，并不读人体顶点。所以形变**同时**写入人体 `positions` 与 `sliceProfile` / `shoulderProfile` 的 `r[]`。形变场逐层做了零均值，只改变形状分布、不改变整体围度（整体围度仍由 `skeleton.ts` 的 `girthAt()` 负责），两者不会重复放大。`torsoProfile` 与 `jointHeads` 故意不动，避免 girth 基线和骨位反馈漂移。详见 `MODELING_SPEC.md` §2.8。

### 9.4 文件与验证

| 文件 | 作用 |
|---|---|
| `scripts/fetch-makehuman-assets.mjs` | 可复现下载 43 个 CC0 资产到 `tmp/mh/`（含 40 个 `.target` = 20 对） |
| `scripts/build-body-morphs.mjs` | `.target` → `public/models/body-morphs.json`（31 KB，48×32×3 通道） |
| `scripts/verify-body-morphs.mjs` | 离线几何一致性验证 |
| `src/three/bodymorph.ts` | 新人物加载器 + 运行时形变（`applyBodyMorph`） |
| `src/three/viewer.ts` / `components/TwinCanvas.tsx` / `pages/Body.tsx` | 变体开关与 UI 入口 |

`npm run typecheck`、`npm run build` 均通过。`verify-body-morphs.mjs` 结果：三通道环向零均值（最大层均值 < 2.5e-7）、人体顶点与 `sliceProfile` 变化量偏差 `8.42e-8`、整体围度变化 `0.0000 cm`、头腿区形变量 `0.00 cm`、无 NaN。

### 9.5 已知限制

- 形变幅度保守：微胖预设（168 cm / 108-94-114）最大形状位移约 **0.93 cm**，是叠加在 girth 围度变化之上的形状微调。强度系数在 `bodymorph.ts::channelStrength()`，可按观感调整；零均值性质保证放大后仍不改变整体围度。
- 本机无法启动浏览器（Playwright / Edge headless 被沙箱终止），**尚未做目视渲染确认**；以上结论来自类型检查、构建与离线几何验证。装束穿模的目视复核需要在能起浏览器的机器上完成。
- `dy` 竖直位移场已生成但暂不施加（见 `MODELING_SPEC.md` §2.8），后续若要加需同步修改轮廓表的行 y。
- Phase 3（发型/面部选项）、Phase 4（拍照 AI 量体）、Phase 5（照片生成人脸头发）仍未开始。
