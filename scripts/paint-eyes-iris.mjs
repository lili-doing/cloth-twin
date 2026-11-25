// 把「深棕虹膜 + 黑色瞳孔」画到皮肤贴图的眼球 UV 岛上。
//
// 为什么画在贴图上：body.ts 的 buildEyes 会把独立眼球网格缩到 62% 并往脸里推 4mm，
// 运行时眼球被头部表面完全挡住（离线按同样参数复现，虹膜完全消失，页面只剩白眼球），
// 所以换眼球贴图在页面上看不到任何变化。
//
// 关键：眼球在贴图上**不是** x≈762/y≈686 那块（那是眼睑），而是左上角的独立 UV 岛：
//   实测 x 1–20、y 20–39（20×20 像素），左右眼共用同一块（UV 镜像）。
// 判定方法：筛出 3D 位置在眼睛附近（z≈1.665、|x|≈0.032、y<-0.06）的顶点，读它们的 UV。
import fs from 'node:fs'

const W = 1024
const [srcPath, dstPath] = process.argv.slice(2)
const buf = fs.readFileSync(srcPath)

// 眼球 UV 岛中心与半径（贴图像素）
const CX = 10.5
const CY = 29.5
const R = 4.2

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

const x0 = Math.floor(CX - R - 2)
const x1 = Math.ceil(CX + R + 2)
const y0 = Math.floor(CY - R - 2)
const y1 = Math.ceil(CY + R + 2)

for (let y = y0; y <= y1; y++) {
  for (let x = x0; x <= x1; x++) {
    if (x < 0 || y < 0 || x >= W) continue
    const d = Math.hypot(x - CX, y - CY)
    if (d > R + 1) continue

    const i = (y * W + x) * 3
    const k = clamp(d / R, 0, 1)

    // 虹膜：深棕，中心略暖、边缘更深
    let ir = lerp(104, 48, Math.pow(k, 0.7))
    let ig = lerp(64, 27, Math.pow(k, 0.7))
    let ib = lerp(38, 16, Math.pow(k, 0.7))

    // 瞳孔：黑色，约占虹膜 42%
    const pr = R * 0.42
    const pupA = 1 - smooth(clamp((d - pr) / (R * 0.18), 0, 1))
    ir = lerp(ir, 9, pupA)
    ig = lerp(ig, 8, pupA)
    ib = lerp(ib, 8, pupA)

    // 角膜高光（左上），让眼睛有神
    const hd = Math.hypot(x - (CX - R * 0.32), y - (CY - R * 0.3))
    const hi = Math.pow(clamp(1 - hd / (R * 0.36), 0, 1), 2) * 0.9
    ir = lerp(ir, 248, hi)
    ig = lerp(ig, 246, hi)
    ib = lerp(ib, 242, hi)

    // 外缘柔化 1px，避免硬边
    const edge = 1 - smooth(clamp((d - (R - 0.9)) / 1.2, 0, 1))
    const a = edge
    buf[i] = Math.round(lerp(buf[i], ir, a))
    buf[i + 1] = Math.round(lerp(buf[i + 1], ig, a))
    buf[i + 2] = Math.round(lerp(buf[i + 2], ib, a))
  }
}

fs.writeFileSync(dstPath, buf)
console.log('iris painted into eye UV island ->', dstPath)
