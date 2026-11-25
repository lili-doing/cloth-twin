# AGENTS.md — 给所有 AI 助手的项目约定

本项目是 ClothTwin（服装数字孪生）：Three.js 写实人体 + 参数化/GLB 衣物 + 试穿 + 洗护/二手。
任何 AI 助手（WorkBuddy / Cursor / Claude Code / Copilot 等）在本仓库工作前，先读本文件。

## 一、必读

1. [`docs/KNOWLEDGE_BASE.md`](docs/KNOWLEDGE_BASE.md) — 经验知识库（衣服 3D 生成 / 人物建模 /
   合身调整三类，含被否决过的做法）。**动手前先读对应章节，避免重复踩坑。**
2. [`MODELING_SPEC.md`](MODELING_SPEC.md) — 技术规范（接口契约、参数定义、数学条件）。

## 二、自动记录经验（硬性要求）

**只要你的改动涉及以下任一文件，并且产生了可复用的经验/结论/踩坑，就必须把经验追加到
`docs/KNOWLEDGE_BASE.md` 对应章节**（1 衣服 3D 生成 / 2 人物建模 / 3 合身调整 / 4 通用坑）：

- `src/three/garment.ts`、`src/three/fabric.ts`、`src/three/viewer.ts`
- `src/three/avatar.ts`、`src/three/body.ts`、`src/three/skeleton.ts`
- `src/data/seed.ts`、`src/types.ts`

追加格式（四段，缺一不可）：

```
### <YYYY-MM-DD> <一句话标题>
- 现象/需求：用户看到什么、要什么
- 根因：真正的技术原因（不是表面现象）
- 解法：改了哪个文件、关键参数/函数
- 验证：怎么确认对了（tsc / 离线渲染 tag / 坐标诊断）
```

规则细则：
- **只记有复用价值的结论**。临时调试、搜索过程、报错堆栈 → 放当日
  `.workbuddy-ai/memory/YYYY-MM-DD.md`，不进知识库。
- **被否决过的做法也要记**，并写明"为什么否决"，避免下一个人重犯。
- 若结论改变了既有经验，**更新原条目**而不是重复追加（保持知识库不臃肿）。
- 追加用 `Edit` 工具直接改 `docs/KNOWLEDGE_BASE.md`；也可用
  `node scripts/log-knowledge.mjs` 按模板追加。
- **自动提醒已启用**：`.githooks/pre-commit` 会在提交时检测——若改动了上述核心文件
  却没更新 `docs/KNOWLEDGE_BASE.md`，会打印提醒（不阻断提交）。已通过
  `git config core.hooksPath .githooks` 启用；换机器后执行一次即可。

## 三、WIP 隔离（重要）

`src/three/avatar.ts`、`src/three/body.ts`、`src/three/skeleton.ts` 是用户进行中的工作，
**除非用户明确要求，不要改动**。改动后用 `git diff --numstat` 核对这三文件行数
（基线 17/0、44/4、60/7），确认未误改。

## 四、验证与交付

- 改完必须 `npx tsc --noEmit` 通过。
- 视觉改动必须用离线渲染确认（本机不能开浏览器）：
  `tmp/t/render_dress.mjs <tag>`、`tmp/t/render_vneck_sides.mjs <tag>`、`tmp/render_face_tex.mjs`。
- 交付说明里写清"本机无法目视、待用户浏览器确认"的项。

## 五、协作

- 全员直接推 `dev`；`main` 只用于发版（PR + 审批 + tag）。
- 实验性/需隔离的改动另开分支（如 `feat/body-morph`），不要落在 `dev` 上。
- `human_3D/` 目录 1.7GB（triposr 权重 + .tmp 渲染图），**不要提交**。
- 涉及用户存档字段（IndexedDB `clothtwin-v1`）的改动，要考虑老存档兼容：
  用 `structureOf` 固有特征兜底，或在 `src/store/useStore.ts` 加 `migrate`。
