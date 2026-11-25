// 把原贴图上的「白色/淡绿眉毛」按原形状压暗成黑色，不重画形状。
// 思路：色相偏黄绿(hue 30-50) + 低彩度(chroma<=64) + 高亮度 的像素视为眉毛，
// 生成软 alpha（再高斯模糊），按 alpha 把原像素压向深棕黑。
// 这样眉形、粗细、边缘柔化全部沿用原贴图，只改颜色。
import fs from 'node:fs'

const [srcPath, dstPath] = process.argv.slice(2)
const W = 1024
const H = 1024
const buf = fs.readFileSync(srcPath)
if (buf.length !== W * H * 3) throw new Error('期望 1024x1024 rgb24, 实际 ' + buf.length)

// 眉毛包围盒（贴图坐标，预翻转：3D 上方 = 贴图下方）
const boxes = [
  { x0: 750, x1: 782, y0: 694, y1: 703 }, // 左眉（实测 x752-780 / y696-701）
  { x0: 794, x1: 826, y0: 694, y1: 703 }, // 右眉（实测 x796-824，x826+ 是拖尾，切掉）
]

const mask = new Float32Array(W * H)

for (const { x0, x1, y0, y1 } of boxes) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * W + x) * 3
      const r = buf[i], g = buf[i + 1], b = buf[i + 2]
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
      const d = mx - mn
      let hue = 0
      if (d > 0) {
        if (mx === r) hue = 60 * ((g - b) / d)
        else if (mx === g) hue = 60 * (2 + (b - r) / d)
        else hue = 60 * (4 + (r - g) / d)
      }
      if (hue < 0) hue += 360
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      const chroma = d
      // 三个软门限
      const aHue = Math.max(0, Math.min(1, (hue - 28) / 7))
      const aChroma = Math.max(0, Math.min(1, (66 - chroma) / 12))
      const aLum = Math.max(0, Math.min(1, (lum - 172) / 16))
      mask[y * W + x] = aHue * aChroma * aLum
    }
  }
}

// 3x3 两遍盒式模糊 ≈ 高斯，让 alpha 平滑过渡（边缘不硬）
function blur(src, r) {
  const tmp = new Float32Array(W * H)
  const out = new Float32Array(W * H)
  const k = 2 * r + 1
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0
      for (let dx = -r; dx <= r; dx++) {
        const xx = Math.min(W - 1, Math.max(0, x + dx))
        s += src[y * W + xx]
      }
      tmp[y * W + x] = s / k
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0
      for (let dy = -r; dy <= r; dy++) {
        const yy = Math.min(H - 1, Math.max(0, y + dy))
        s += tmp[yy * W + x]
      }
      out[y * W + x] = s / k
    }
  }
  return out
}

const soft = blur(mask, 1)

// 目标眉色：深棕黑（比纯黑自然，与发色协调）
const TARGET = [32, 26, 22]
// 增益：让核心区 alpha 接近 1，边缘保留过渡（过高会让眉毛变成实心黑块）
const GAIN = 1.1

let touched = 0
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const idx = y * W + x
    let a = soft[idx] * GAIN
    if (a <= 0.02) continue
    if (a > 1) a = 1
    const i = idx * 3
    // 保留原像素的相对明暗（乘以原亮度系数），避免眉带变成死黑平板
    const r = buf[i], g = buf[i + 1], b = buf[i + 2]
    const lum = 0.299 * r + 0.587 * g + 0.114 * b
    const shade = Math.max(0.72, Math.min(1.12, lum / 205))
    buf[i] = Math.round(r + (TARGET[0] * shade - r) * a)
    buf[i + 1] = Math.round(g + (TARGET[1] * shade - g) * a)
    buf[i + 2] = Math.round(b + (TARGET[2] * shade - b) * a)
    touched++
  }
}

fs.writeFileSync(dstPath, buf)
console.log('darkened pixels:', touched, '->', dstPath)
