// 生成「白色瞳仁 + 黑色瞳孔」的眼球贴图（512x512 rgb24）。
// 用户要求：瞳仁(虹膜)白色、瞳孔黑色。保留球面明暗与极淡的放射纹理，
// 避免纯白平板；角膜高光点保留一点点，眼睛才不呆。
import fs from 'node:fs'

const W = 512
const H = 512
const cx = 256
const cy = 242
const out = Buffer.alloc(W * H * 3)

// 半径定义（像素）——按原贴图实测：虹膜半径≈50、瞳孔半径≈13、同心于(256,256)
const R_PUPIL = 18
const R_PUPIL_SOFT = 22
const R_IRIS = 50
const R_LIMBAL = 51

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => t * t * (3 - 2 * t)

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = x - cx
    const dy = y - cy
    const d = Math.hypot(dx, dy)
    const ang = Math.atan2(dy, dx)

    // 球面明暗：中心略亮，边缘收暗（巩膜不是纯白平板）
    const sphere = 1 - 0.16 * Math.pow(clamp(d / 250, 0, 1), 2)

    // 巩膜基色：偏冷的乳白
    let r = 250 * sphere
    let g = 249 * sphere
    let b = 246 * sphere

    if (d < R_IRIS + 6) {
      // 虹膜：白色，但向边缘略压暗（读成一个圆盘，而不是和眼白糊成一片）
      const striate = 1 + 0.006 * Math.sin(ang * 26)
      const irisLum = (244 - 24 * Math.pow(clamp(d / R_IRIS, 0, 1), 2)) * sphere * striate
      const irisMix = 1 - smooth(clamp((d - R_IRIS) / 6, 0, 1)) // 虹膜边缘柔化
      r = r + (irisLum - r) * irisMix
      g = g + (irisLum * 0.995 - g) * irisMix
      b = b + (irisLum * 0.985 - b) * irisMix

      // 角膜缘环：略深的细环，给白虹膜一个明确边界
      const limb = 1 - clamp(Math.abs(d - R_LIMBAL) / 3.2, 0, 1)
      const limbA = limb * 0.5
      r = r + (196 - r) * limbA
      g = g + (191 - g) * limbA
      b = b + (186 - b) * limbA

      // 瞳孔：黑，边缘 5px 柔化
      const pupA = 1 - smooth(clamp((d - R_PUPIL) / (R_PUPIL_SOFT - R_PUPIL), 0, 1))
      r = r + (16 - r) * pupA
      g = g + (15 - g) * pupA
      b = b + (15 - b) * pupA

      // 角膜高光：左上方一点，让眼睛有神
      const hx = cx - 26
      const hy = cy - 30
      const hd = Math.hypot(x - hx, y - hy)
      const hi = Math.pow(clamp(1 - hd / 20, 0, 1), 2) * 0.85
      r = r + (255 - r) * hi
      g = g + (255 - g) * hi
      b = b + (255 - b) * hi
    }

    const i = (y * W + x) * 3
    out[i] = clamp(Math.round(r), 0, 255)
    out[i + 1] = clamp(Math.round(g), 0, 255)
    out[i + 2] = clamp(Math.round(b), 0, 255)
  }
}

fs.writeFileSync(process.argv[2] ?? 'eye-white.rgb', out)
console.log('eye-white generated:', process.argv[2])
