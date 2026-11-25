// 在皮肤贴图上画「有形状的自然眉」：眉尾细 → 眉峰最粗 → 眉头略细，边缘柔化。
// 输入/输出都是 1024x1024 rgb24 raw。
//
// 坐标系注意：body-skin.jpg 是预翻转贴图（配合 three.js flipY=false），
// 图像 y 越大 = 3D 里越高。眼睛在 y≈687，眉毛画在 y≈696-703（即 3D 的眼睛上方）。
// 眉峰（3D 最高点）= 贴图里 y 更大的位置。
import fs from 'node:fs'

const W = 1024
const H = 1024
const [srcPath, dstPath] = process.argv.slice(2)
const buf = fs.readFileSync(srcPath)

// 每条眉：从「外侧眉尾」到「内侧眉头」的三次贝塞尔控制点（贴图坐标）
const BROWS = [
  // 左眉（图像左侧，眼睛中心 x≈761）：外侧眉尾 → 内侧眉头，微拱不夸张
  { p0: [750, 694.6], c1: [759, 699.6], c2: [772, 700.0], p3: [783, 696.4] },
  // 右眉（图像右侧，眼睛中心 x≈816）
  { p0: [828, 694.6], c1: [819, 699.6], c2: [806, 700.0], p3: [795, 696.4] },
]

// 半厚度随 t 变化：t=0 眉尾(细) → t≈0.45 眉峰(最粗) → t=1 眉头(略细)
const halfThickness = (t) => {
  const keys = [
    [0.0, 0.3],
    [0.1, 0.95],
    [0.28, 1.45],
    [0.5, 1.62],
    [0.75, 1.42],
    [1.0, 1.18],
  ]
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i]
    const [t1, v1] = keys[i + 1]
    if (t >= t0 && t <= t1) {
      const k = (t - t0) / (t1 - t0)
      return v0 + (v1 - v0) * (k * k * (3 - 2 * k))
    }
  }
  return keys[keys.length - 1][1]
}

const BROW_COLOR = [82, 68, 58] // 深棕黑，比纯黑自然
const SOFT = 1.5 // 边缘柔化宽度（px）

function bez(p0, c1, c2, p3, t) {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [
    a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
    a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1],
  ]
}

for (const brow of BROWS) {
  // 采样中心线
  const N = 240
  const pts = []
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const [x, y] = bez(brow.p0, brow.c1, brow.c2, brow.p3, t)
    pts.push({ x, y, h: halfThickness(t), t })
  }

  // 包围盒
  const maxH = 4
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of pts) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y)
  }
  x0 = Math.max(0, Math.floor(x0 - maxH - 2)); x1 = Math.min(W - 1, Math.ceil(x1 + maxH + 2))
  y0 = Math.max(0, Math.floor(y0 - maxH - 2)); y1 = Math.min(H - 1, Math.ceil(y1 + maxH + 2))

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // 到中心线的最短距离 + 最近点的半厚度
      let best = Infinity
      let bestH = 0
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]
        const b = pts[i + 1]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const len2 = dx * dx + dy * dy
        let k = len2 > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / len2 : 0
        k = k < 0 ? 0 : k > 1 ? 1 : k
        const px = a.x + dx * k
        const py = a.y + dy * k
        const d = Math.hypot(x - px, y - py)
        if (d < best) {
          best = d
          bestH = a.h + (b.h - a.h) * k
        }
      }

      // 软边：d 在 h±SOFT 之间过渡
      let alpha = (bestH + SOFT * 0.5 - best) / SOFT
      alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha
      if (alpha <= 0.01) continue

      // 眉尾方向（t 小）略淡，模拟毛发稀疏
      const near = pts.reduce((acc, p) => (Math.hypot(x - p.x, y - p.y) < Math.hypot(x - acc.x, y - acc.y) ? p : acc), pts[0])
      const fade = 0.78 + 0.22 * Math.min(1, near.t / 0.25)

      // 毛发质感：沿眉长方向的高频细纹，避免整条像实心色块
      const strand = 0.9 + 0.06 * Math.sin(x * 2.6 + y * 0.35) + 0.04 * Math.sin(x * 5.3 - y * 0.9)
      const a = alpha * fade * strand * 0.96
      const i = (y * W + x) * 3
      buf[i] = Math.round(buf[i] + (BROW_COLOR[0] - buf[i]) * a)
      buf[i + 1] = Math.round(buf[i + 1] + (BROW_COLOR[1] - buf[i + 1]) * a)
      buf[i + 2] = Math.round(buf[i + 2] + (BROW_COLOR[2] - buf[i + 2]) * a)
    }
  }
}

// 清理：资产自带的淡橄榄色眉带在眉毛上方留下一层绿色晕影。
// 判据：r-g 很小（偏黄绿）+ 亮度高（不是我们画的深色眉）+ 蓝通道偏低。
// 处理：按 alpha 拉回肤色，避免出现一条绿灰色的横带。
const SKIN = [232, 197, 169]
for (const brow of BROWS) {
  const bx0 = Math.min(brow.p0[0], brow.p3[0]) - 3
  const bx1 = Math.max(brow.p0[0], brow.p3[0]) + 3
  const by0 = Math.min(brow.p0[1], brow.c1[1], brow.c2[1], brow.p3[1]) - 2
  const by1 = Math.max(brow.p0[1], brow.c1[1], brow.c2[1], brow.p3[1]) + 7
  for (let y = Math.floor(by0); y <= Math.ceil(by1); y++) {
    for (let x = Math.floor(bx0); x <= Math.ceil(bx1); x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue
      const i = (y * W + x) * 3
      const r = buf[i], g = buf[i + 1], b = buf[i + 2]
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      if (lum < 165) continue // 保护画好的深色眉
      const rg = r - g
      if (rg > 16 || b > 196) continue // 正常肤色不动
      const a = 0.9
      buf[i] = Math.round(r + (SKIN[0] - r) * a)
      buf[i + 1] = Math.round(g + (SKIN[1] - g) * a)
      buf[i + 2] = Math.round(b + (SKIN[2] - b) * a)
    }
  }
}

fs.writeFileSync(dstPath, buf)
console.log('brows drawn ->', dstPath)
