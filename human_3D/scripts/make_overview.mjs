// 把所有角色的正面视角拼成一张对比总览图，方便一眼比较不同体系
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { savePng } from './raster.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.dirname(HERE)
const PREVIEWS = path.join(ROOT, 'previews')

// 复用已渲染的单角色三视角图：每张 1040x460，取中间偏左的正面视角区块(0..340)
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'manifest.json'), 'utf8'))
const chars = manifest.characters

// 用 Node canvas 不可用，直接操作 PNG 需要解码。改用让 render_previews 额外输出单视角原始数据。
// 这里简化：读取每张预览 PNG，用最小 PNG 解码器（仅处理我们的无滤波 IDAT）提取像素。
import zlib from 'node:zlib'

function decodePng(file) {
  const buf = fs.readFileSync(file)
  let off = 8, w = 0, h = 0, idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4) }
    if (type === 'IDAT') idat.push(data)
    off += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const out = new Uint8ClampedArray(w * h * 4)
  const stride = w * 4
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const row = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y*stride + x - 4] : 0
      const b = y > 0 ? out[(y-1)*stride + x] : 0
      const c = (x >= 4 && y > 0) ? out[(y-1)*stride + x - 4] : 0
      let v = row[x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += Math.floor((a + b) / 2)
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p-a), pb = Math.abs(p-b), pc = Math.abs(p-c)
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c)
      }
      out[y*stride + x] = v
    }
  }
  return { w, h, data: out }
}

const CELL_W = 250, CELL_H = 300, COLS = 5, GAP = 12, LABEL_H = 34, BG = [20, 24, 31]
const rows = Math.ceil(chars.length / COLS)
const outW = COLS * CELL_W + (COLS + 1) * GAP
const outH = rows * (CELL_H + LABEL_H) + (rows + 1) * GAP
const out = new Uint8ClampedArray(outW * outH * 4)
for (let i = 0; i < outW * outH; i++) { out[i*4]=BG[0]; out[i*4+1]=BG[1]; out[i*4+2]=BG[2]; out[i*4+3]=255 }

chars.forEach((ch, k) => {
  const file = path.join(PREVIEWS, ch.id + '.png')
  if (!fs.existsSync(file)) return
  const im = decodePng(file)
  const col = k % COLS, row = Math.floor(k / COLS)
  const ox = GAP + col * (CELL_W + GAP)
  const oy = GAP + row * (CELL_H + LABEL_H + GAP)
  // 取正面视角：单张 1040 宽 = 340*3 + 10*2，正面在第 0 块
  const s = Math.min(CELL_W / 340, CELL_H / 460)
  const drawW = Math.round(340 * s), drawH = Math.round(460 * s)
  const dx = ox + Math.floor((CELL_W - drawW) / 2)
  for (let y = 0; y < drawH; y++) {
    for (let x = 0; x < drawW; x++) {
      const sx = Math.min(339, Math.floor(x / s)), sy = Math.min(459, Math.floor(y / s))
      const si = (sy * im.w + sx) * 4
      const di = ((oy + y) * outW + dx + x) * 4
      out[di]=im.data[si]; out[di+1]=im.data[si+1]; out[di+2]=im.data[si+2]; out[di+3]=255
    }
  }
})

savePng(path.join(PREVIEWS, '_overview_front.png'), outW, outH, out)
console.log(`_overview_front.png  ${outW}x${outH}  ${chars.length} characters`)
console.log('Order (row-major):')
chars.forEach((c,i)=>console.log(`  ${i+1}. ${c.name}`))
