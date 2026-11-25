// 生成眼球贴图：白色眼白 + 深棕虹膜 + 黑色瞳孔（512x512 rgb24）。
// 几何按原贴图实测：虹膜半径≈50px、瞳孔半径≈18px。
// 圆心 y 必须放在 242（不是 256）：眼睛贴图的 v 方向与 body 相反，
// 放 256 瞳孔会被上眼睑切掉、看着像在往上瞟。
import fs from 'node:fs'

const W = 512
const H = 512
const cx = 256
const cy = 242

const R_PUPIL = 18
const R_PUPIL_SOFT = 21
const R_IRIS = 50
const R_LIMBAL = 49

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

const out = Buffer.alloc(W * H * 3)

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = x - cx
    const dy = y - cy
    const d = Math.hypot(dx, dy)
    const ang = Math.atan2(dy, dx)

    // 球面明暗：中心亮、边缘收暗
    const sphere = 1 - 0.15 * Math.pow(clamp(d / 250, 0, 1), 2)

    // 眼白：乳白，略带暖调
    let r = 247 * sphere
    let g = 245 * sphere
    let b = 242 * sphere

    if (d < R_IRIS + 5) {
      // 虹膜：深棕，中心偏暖亮、边缘更深
      const k = clamp(d / R_IRIS, 0, 1)
      const striate = 1 + 0.045 * Math.sin(ang * 30) * (0.35 + 0.65 * k)
      const ir = lerp(112, 58, Math.pow(k, 0.8)) * striate
      const ig = lerp(70, 34, Math.pow(k, 0.8)) * striate
      const ib = lerp(44, 19, Math.pow(k, 0.8)) * striate

      // 虹膜与眼白之间柔化 5px
      const mix = 1 - smooth(clamp((d - R_IRIS) / 5, 0, 1))
      r = lerp(r, ir, mix)
      g = lerp(g, ig, mix)
      b = lerp(b, ib, mix)

      // 角膜缘环：更深的一圈，给虹膜明确边界
      const limb = 1 - clamp(Math.abs(d - R_LIMBAL) / 3.4, 0, 1)
      const limbA = limb * 0.6
      r = lerp(r, 30, limbA)
      g = lerp(g, 17, limbA)
      b = lerp(b, 9, limbA)

      // 瞳孔：黑，边缘柔化
      const pupA = 1 - smooth(clamp((d - R_PUPIL) / (R_PUPIL_SOFT - R_PUPIL), 0, 1))
      r = lerp(r, 11, pupA)
      g = lerp(g, 9, pupA)
      b = lerp(b, 9, pupA)

      // 角膜高光：左上一点，眼睛才有神
      const hx = cx - 20
      const hy = cy - 24
      const hd = Math.hypot(x - hx, y - hy)
      const hi = Math.pow(clamp(1 - hd / 13, 0, 1), 2) * 0.8
      r = lerp(r, 255, hi)
      g = lerp(g, 255, hi)
      b = lerp(b, 255, hi)
    }

    const i = (y * W + x) * 3
    out[i] = clamp(Math.round(r), 0, 255)
    out[i + 1] = clamp(Math.round(g), 0, 255)
    out[i + 2] = clamp(Math.round(b), 0, 255)
  }
}

fs.writeFileSync(process.argv[2] ?? 'eye-iris.rgb', out)
console.log('eye generated:', process.argv[2])
