# 角色资产测试场（human_3D）

> 目标：**完全独立于 ClothTwin**，收集若干不同体系、不同写实度的现成 3D 人物资产，
> 用同一套光照/机位对比"哪个效果好"。这里不接入现有项目、不改任何现有代码。
> 建立日期：2026-11-19。

## 一、怎么"看效果"

### ★ 最省事：`总览-双击打开.html`（推荐先看这个）
**双击即可打开** —— 不需要服务器、不需要联网、不需要 Python，所有图片已内嵌进文件。
页面里每个角色都清楚标注了：走哪条路线（A/B/C/D/E）、来源、授权、写实度、形态、以及亮点说明；
顶部还有"五条路线速查表"解释 A~E 各是什么。**这是理解"谁对应哪条路线"最快的方式。**

### 方式 2：离线预览图（直接看）

- `previews/_overview_front.png` —— 10 个角色的正面总览，一眼对比。
- `previews/<id>.png` —— 每个角色的 **正 / 侧 / 背** 三视角。
- 说明：本机无法启动浏览器，这些图是用项目自带的软件光栅器渲染的，无贴图（只显示形体与明暗）。
  判断形体、比例、风格差异足够；皮肤/贴图效果要看方式 3。

### 方式 3：独立 HTML 查看器（浏览器里可旋转、切换、调光）
1. **双击 `启动查看器.bat`**（会先起本地服务器、等就绪后再自动打开浏览器）。
   - 必须通过它打开，不能直接双击 `index.html` —— 浏览器对 `file://` 读取本地 GLB/JSON 有跨域限制。
   - 若浏览器没自动打开，手动访问 `http://localhost:8899/`。这个窗口=本地服务器，别关。
2. 左侧列表点选角色；鼠标左键拖动旋转、滚轮缩放、右键平移。
3. 右上角按钮：灯光（影棚/柔和/硬光）、自动旋转、线框、复位视角。
4. Three.js 依赖已放在 `vendor/three/`，**不联网也能用**。

## 二、方案设计：五条"获得角色资产"的路线

| 路线 | 做法 | 本机能否拿到成品 | 实测结论 |
|---|---|---|---|
| **A · Ready Player Me** | 官网捏脸 → 导出 GLB | ⚠️ 半成品 | 官方域名 `models.readyplayer.me` 本机不通；GitHub 上只有未贴图的 Wolf3D 裸模板。真实形象需在你自己账号捏脸后下载，再把文件放进 `assets/`。 |
| **B · 写实扫描** | Sketchfab 筛 CC0/CC-BY 真人扫描 | ⚠️ 需授权 | Sketchfab 搜索 API 通（200），但下载接口需 OAuth token（401）。已用 three.js 官方的 **Lee Perry Smith 真人扫描头**代表这条路线——照片级写实度天花板。 |
| **C · MakeHuman** | 本地参数化捏人 → 导出 GLB | ✅ 可 | 拿到 CC0 的 `base.obj`（11 万顶点），本机用自写 `scripts/convert_and_inspect.py` 转成 GLB。授权最干净（CC0 公有领域），体型/脸型可参数化。当前是白模（程序化 litsphere 着色，贴图不在仓库）。 |
| **D · AI 文/图生 3D** | TripoSR（Tripo 开源）/ Hunyuan3D | ✅ 本机跑通 | **实测**：TripoSR（MIT，权重 1.6GB，8GB 显存）在本机完整跑通，见下方专节。Meshy/Tripo/Hyper3D 在线版因官网不通+需账号付费，未用。 |
| **E · 现成模型库** | three.js / Khronos 等公开 GLB | ✅ 可 | 拿到 Michelle、Soldier、Xbot、RobotExpressive、CesiumMan、BrainStem 等，作为风格/写实度对照组，`api.github.com` 通道稳定。 |

**关于 CC5 / Daz3D / 正版 MetaHuman（用户点名）**：三者都是闭源商业资产 + 引擎绑定（UE/CC 软件），
本机没有对应软件、也不允许自由分发成品 GLB，**本次不产出资产**。要测试它们，需在有正版授权 + 导出插件的机器上导出 GLB 再放进 `assets/`。

### D 路线实测专节：TripoSR 本机跑通，但**不适合人脸**

2026-11-19 在本机完整跑通 TripoSR（Tripo 的开源单图转 3D，MIT 协议）。环境：RTX 5060 Laptop 8GB，
系统 Python 3.12（已带 torch 2.11+CUDA），模型权重 1.6GB 从 `hf-mirror.com` 下载。

- **环境搭建的坑（已解决，脚本可复现）**：
  - Windows 无 torchmcubes 预编译包 → `triposr/torchmcubes.py` 用 scikit-image 做等价垫片；
  - rembg 与 numpy 版本冲突 → 抠图单独在 numpy2 环境做，推理用 numpy1.26 + rembg 空垫片 + `--no-remove-bg`；
  - ViT 键名不匹配 → 固定 transformers 4.44.2 + hub 0.35.3；
  - u2net 模型需从 GitHub API 下载（直链被代理拦）。
- **结论（关键）**：用你的照片生成，无论抠图好坏，结果都是**带人脸浮雕的方板**，不是立体人头；
  但用 **TripoSR 官方 robot.png 示例，同样环境生成出完美立体机器人**（两个对照资产都在 `assets/`，
  预览图 `previews/triposr_face.png` vs `triposr_robot_official.png`）。
  → 这证明**环境完全正确，是 TripoSR 这类通用物体重建模型对"单张正面人脸"的能力边界**：
  人脸缺少视差线索，模型无法可靠推断深度。
- **要生成真正立体的人脸**，需用专门的 3D 人脸重建模型（如 HRN / Deep3DFace / EMOCA 等，
  它们用回归人脸先验而非通用重建），或用多视角照片，这是另一条技术路线。

`scripts/fetch_triposr_code.py`、`download_weights.sh`、`render_triposr*.mjs` 保留了完整复现链路。

## 三、当前资产清单（12 个，写实度 1~5）

| # | 资产 | 路线 | 写实度 | 特点 | 授权 |
|---|---|---|---|---|---|
| 1 | RPM 半身模板 | A | ★★ | 72 面捕 morph，但官方公开的是灰模裸模板 | RPM 免费许可 |
| 2 | **Lee Perry Smith 真人扫描头** | B | ★★★★★ | 照片级真人皮肤/五官，最接近 MetaHuman | CC BY 3.0 |
| 3 | **MakeHuman 人台** | C | ★★ | 全身、11 万顶点、CC0、可参数化捏身材 | CC0 |
| 4 | Michelle 双马尾女孩 | E | ★★ | MetaHuman 管线导出的卡通渲染，全身带骨骼 | three.js(MIT) |
| 5 | Soldier 士兵 | E | ★★★ | Mixamo 写实低模，4 段动画 | Mixamo 免费 |
| 6 | CesiumMan | E | ★★ | 19 骨标准人形（正好对标项目骨架），轻量 | CC BY 4.0 |
| 7 | Xbot | E | ★ | 卡通全身，7 段动画 | Mixamo 免费 |
| 8 | RobotExpressive | E | ★ | 表情机器人，9 morph + 14 动画 | three.js(MIT) |
| 9 | BrainStem | E | ★★ | 机械人形，59 材质 | Khronos 示例 |
| 10 | RPM 头饰 | A | ★★ | 配件模板 | RPM 免费许可 |
| 11 | TripoSR 人脸生成 | D | ★ | 本次实验：浮雕板，人脸重建失败（见专节） | TripoSR MIT |
| 12 | TripoSR 官方机器人 | D | ★ | 对照组：立体完整，证明环境正确 | TripoSR MIT |

技术参数（顶点数/骨骼数/morph/贴图）见 `assets/inventory.json`；来源与授权详情见 `assets/manifest.json`。

## 四、网络环境实测（2026-11-19）

| 通道 | 状态 | 用途 |
|---|---|---|
| `api.github.com` | ✅ 200 | **主力**：通过 git blob 端点取任意 GitHub 仓库文件（绕过不通的 raw 域名） |
| `codeload.github.com` | ✅ 200 | 整仓库 tarball（244MB 实测可下） |
| `unpkg.com` | ✅ 200 | 下载 Three.js 本地依赖 |
| `api.sketchfab.com`（搜索） | ✅ 200 | 搜 CC0 模型元数据 |
| `api.sketchfab.com`（下载） | ❌ 401 | 需 OAuth token |
| `raw.githubusercontent.com` | ❌ 超时 | 已用 GitHub API 绕过 |
| `models.readyplayer.me` | ❌ 超时 | RPM 成品无法自动下载 |
| `huggingface.co` | ❌ 超时 | AI 生成模型无法下载 |
| 浏览器（Edge/Playwright） | ❌ 沙箱拦截 | 已用软件光栅器替代出图 |

## 五、可复现脚本

```
scripts/
├── fetch_assets.py          # 经 GitHub API 下载 6 个 three.js 角色 + 授权文件
├── convert_and_inspect.py   # MakeHuman OBJ→GLB 转换 + 解析所有 GLB 生成 inventory.json
├── glb.mjs / raster.mjs     # 项目自带的 GLB 解析器 + 软件光栅器（已复制来自包含）
├── render_previews.mjs      # 带蒙皮 bind pose 的三视角渲染
└── make_overview.mjs        # 拼正面总览图
```

重新生成：`python scripts/fetch_assets.py` → `python scripts/convert_and_inspect.py`
→ `node scripts/render_previews.mjs` → `node scripts/make_overview.mjs`

## 六、下一步（你测试后）

1. 在查看器里对比，挑出写实度/风格最合适的 1~2 个。
2. 若想要**真·MetaHuman 级写实**：你需在联网机器上用自己账号从 Sketchfab/CC5/MetaHuman 导出 GLB，
   放进 `assets/` 并在 `manifest.json` 加一条，查看器会自动列出。
3. 若想要**半写实虚拟形象**：去 readyplayer.me 捏脸，下载 `models.readyplayer.me/<你的avatarId>.glb`
   放进 `assets/`，即可替换掉那个灰模模板。
