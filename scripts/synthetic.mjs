/**
 * 合成测试图 + 最小 PNG 编码器。
 *
 * 用途有两个：
 * 1. 给回归测试提供「已知答案」的输入（纯色背景、可控轮廓）；
 * 2. 把图写进 work/reconstruct-samples/，便于人眼检查分析器到底看到了什么。
 *
 * 不引第三方依赖：PNG 用 zlib 手写，够画色块和抗锯齿边缘。
 */

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function makeImage(width, height, fill = [245, 245, 245]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0]
    data[i * 4 + 1] = fill[1]
    data[i * 4 + 2] = fill[2]
    data[i * 4 + 3] = 255
  }
  return { data, width, height }
}

function setPx(img, x, y, rgb) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return
  const i = (y * img.width + x) * 4
  img.data[i] = rgb[0]
  img.data[i + 1] = rgb[1]
  img.data[i + 2] = rgb[2]
  img.data[i + 3] = 255
}

export function rect(img, x0, y0, x1, y1, rgb) {
  polygon(img, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], rgb)
}

/** 奇偶规则多边形填充：画袖子、A 字裙这类斜边比堆矩形干净得多 */
export function polygon(img, points, rgb) {
  const ys = points.map((p) => p[1])
  const y0 = Math.max(0, Math.floor(Math.min(...ys)))
  const y1 = Math.min(img.height - 1, Math.ceil(Math.max(...ys)))
  for (let y = y0; y <= y1; y++) {
    const xs = []
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      if (a[1] === b[1]) continue
      if ((y >= a[1] && y < b[1]) || (y >= b[1] && y < a[1])) {
        const t = (y - a[1]) / (b[1] - a[1])
        xs.push(a[0] + (b[0] - a[0]) * t)
      }
    }
    xs.sort((p, q) => p - q)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.round(xs[k])
      const xb = Math.round(xs[k + 1])
      for (let x = xa; x <= xb; x++) setPx(img, x, y, rgb)
    }
  }
}

export function taper(img, cy0, cy1, w0, w1, rgb) {
  polygon(
    img,
    [
      [img.width / 2 - w0 / 2, cy0],
      [img.width / 2 + w0 / 2, cy0],
      [img.width / 2 + w1 / 2, cy1],
      [img.width / 2 - w1 / 2, cy1],
    ],
    rgb,
  )
}

export function disc(img, cx, cy, r, rgb) {
  for (let y = Math.round(cy - r); y <= Math.round(cy + r); y++) {
    for (let x = Math.round(cx - r); x <= Math.round(cx + r); x++) {
      if (Math.hypot(x - cx, y - cy) <= r) setPx(img, x, y, rgb)
    }
  }
}

/** 在区域内叠加明暗竖条纹，只作用于已经属于该衣物的像素 */
export function stripes(img, x0, y0, x1, y1, rgb, period, alpha = 0.55, target = null) {
  for (let y = Math.round(y0); y <= Math.round(y1); y++) {
    for (let x = Math.round(x0); x <= Math.round(x1); x++) {
      if (Math.floor((x - x0) / period) % 2 !== 1) continue
      const i = (y * img.width + x) * 4
      if (img.data[i + 3] === 0) continue
      if (target) {
        const d = Math.hypot(img.data[i] - target[0], img.data[i + 1] - target[1], img.data[i + 2] - target[2])
        if (d > 40) continue
      }
      img.data[i] = Math.round(img.data[i] * (1 - alpha) + rgb[0] * alpha)
      img.data[i + 1] = Math.round(img.data[i + 1] * (1 - alpha) + rgb[1] * alpha)
      img.data[i + 2] = Math.round(img.data[i + 2] * (1 - alpha) + rgb[2] * alpha)
    }
  }
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

export function encodePng(img) {
  const { width, height, data } = img
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width * 4; x++) {
      raw[y * (width * 4 + 1) + 1 + x] = data[y * width * 4 + x]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function savePng(path, img) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, encodePng(img))
  return path
}

// ---------------------------------------------------------------- 样例场景
//
// 比例统一按 M 码推，这样测试才能断言「厘米数是否落在真实版型的区间」：
//   上衣：平铺躯干宽 100px ↔ 胸围 106cm → 1cm ≈ 0.53px
//   裤装：髋宽 111px ↔ 臀围 96cm     → 1cm ≈ 0.43px
//   半裙：腰口 90px ↔ 腰围 74cm      → 1cm ≈ 0.41px

const NAVY = [59, 90, 122]
const WHITE = [232, 231, 226]
const BLACK = [35, 33, 31]
const GREY = [140, 133, 120]
const SKIN = [196, 158, 130]

export const SAMPLES = {
  /** 短袖 T 恤平铺：衣长 68cm≈128px，袖外伸 15cm≈28px、下垂 25cm≈47px */
  tee() {
    const img = makeImage(240, 200)
    polygon(img, [[70, 24], [170, 24], [170, 152], [70, 152]], NAVY) // 躯干
    polygon(img, [[70, 30], [44, 42], [42, 77], [58, 83], [70, 68]], NAVY) // 左袖
    polygon(img, [[170, 30], [196, 42], [198, 77], [182, 83], [170, 68]], NAVY) // 右袖
    return img
  },

  /** 长袖衬衫平铺：衣长 74cm≈140px，袖长 58cm≈110px，袖尖远低于腋下 */
  shirt() {
    const img = makeImage(260, 180)
    polygon(img, [[80, 20], [180, 20], [180, 160], [80, 160]], WHITE)
    polygon(img, [[80, 26], [56, 36], [12, 122], [32, 130], [66, 74], [80, 64]], WHITE)
    polygon(img, [[180, 26], [204, 36], [248, 122], [228, 130], [194, 74], [180, 64]], WHITE)
    return img
  },

  /** 条纹 T 恤：验证图案检测（只在衣物像素上叠条纹，背景保持干净） */
  teeStripe() {
    const img = SAMPLES.tee()
    stripes(img, 0, 0, 239, 199, [20, 20, 20], 9, 0.55, NAVY)
    return img
  },

  /** 长裤平铺：裤长 98cm≈227px，下半身有明显分腿空档 */
  pants() {
    const img = makeImage(220, 280)
    polygon(img, [[55, 24], [165, 24], [165, 118], [55, 118]], BLACK) // 髋部
    polygon(img, [[55, 116], [107, 116], [107, 250], [55, 250]], BLACK) // 左腿
    polygon(img, [[113, 116], [165, 116], [165, 250], [113, 250]], BLACK) // 右腿
    return img
  },

  /** A 字半裙：裙长 58cm≈141px，下摆围 168cm≈204px */
  skirt() {
    const img = makeImage(260, 200)
    taper(img, 26, 167, 90, 204, GREY)
    return img
  },

  /** 正面全身照：纯色墙前站姿，双臂与躯干之间留缝（这也是界面上要求用户的姿势） */
  person() {
    const img = makeImage(240, 480, [226, 228, 232])
    const top = [60, 64, 72]
    const bottom = [126, 92, 58]
    disc(img, 120, 46, 22, SKIN) // 头
    rect(img, 110, 66, 130, 82, SKIN) // 颈
    // 上身：肩 92px → 腰 74px（腰线约在身高 40% 处）
    polygon(img, [[74, 84], [166, 84], [157, 205], [83, 205]], top)
    polygon(img, [[60, 90], [68, 94], [64, 250], [56, 250]], SKIN) // 左臂，与躯干留缝
    polygon(img, [[180, 90], [172, 94], [176, 250], [184, 250]], SKIN) // 右臂
    // 髋：腰 74px → 大转子 85px（约身高 49% 处）→ 腿根
    polygon(img, [[83, 203], [157, 203], [162, 250], [158, 300], [82, 300], [78, 250]], bottom)
    rect(img, 90, 298, 116, 458, bottom) // 左腿
    rect(img, 124, 298, 150, 458, bottom) // 右腿
    return img
  },
}
