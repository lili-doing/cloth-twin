// 极简软件光栅器：把 GLB 里的网格画成 PNG，用来在无浏览器环境里"看"模型
import fs from 'node:fs'
import zlib from 'node:zlib'
import { loadGlb, meshes, readPrim } from './glb.mjs'

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function savePng(path, w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1)
  }
  const chunks = []
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
    chunks.push(len, td, crc)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  chunk('IHDR', ihdr)
  chunk('IDAT', zlib.deflateSync(raw))
  chunk('IEND', Buffer.alloc(0))
  fs.writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]))
}

/**
 * 正交投影 + z-buffer 平光栅化
 * view: 'front' | 'side' | 'back'
 * box: {x0,x1,y0,y1} 世界坐标裁剪框
 */
export function render(w, h, parts, opts = {}) {
  return renderDepth(w, h, parts, opts).img
}

/**
 * 同 render，但同时把 z-buffer 交出来。
 * 用来做「衣服 vs 人体」的深度比较：人体比衣服更靠近相机的地方就是穿模。
 */
export function renderDepth(w, h, parts, opts = {}) {
  const { view = 'front', box, bg = [26, 26, 30], light = [0.4, 0.7, 0.6] } = opts
  const [bx0, bx1, by0, by1] = box
  const sx = w / (bx1 - bx0)
  const sy = h / (by1 - by0)
  const s = Math.min(sx, sy)
  const ox = (w - (bx1 - bx0) * s) / 2
  const oy = (h - (by1 - by0) * s) / 2
  const img = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    img[i * 4] = bg[0]; img[i * 4 + 1] = bg[1]; img[i * 4 + 2] = bg[2]; img[i * 4 + 3] = 255
  }
  const zbuf = new Float32Array(w * h).fill(Infinity)
  const L = Math.hypot(...light)
  const lx = light[0] / L, ly = light[1] / L, lz = light[2] / L

  const proj = (x, y, z) => {
    // 相机看向 -z（front）；side 看向 -x
    let u, v, d
    if (view === 'front') { u = x; v = y; d = -z }
    else if (view === 'back') { u = -x; v = y; d = z }
    else { u = z; v = y; d = x }
    return [ox + (u - bx0) * s, h - (oy + (v - by0) * s), d]
  }

  for (const part of parts) {
    const { positions, indices, color, shade = true } = part
    // 逐顶点平滑法线：平面着色会把每一条网格带画成一块硬边，
    // 让人误以为衣服上有"横向台阶"。真实渲染用的是顶点法线，这里跟它对齐。
    if (!part._nrm) {
      const nv = positions.length / 3
      const acc = new Float32Array(nv * 3)
      for (let t = 0; t < indices.length; t += 3) {
        const ia = indices[t], ib = indices[t + 1], ic = indices[t + 2]
        const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2]
        const e1x = positions[ib * 3] - ax, e1y = positions[ib * 3 + 1] - ay, e1z = positions[ib * 3 + 2] - az
        const e2x = positions[ic * 3] - ax, e2y = positions[ic * 3 + 1] - ay, e2z = positions[ic * 3 + 2] - az
        const nx = e1y * e2z - e1z * e2y
        const ny = e1z * e2x - e1x * e2z
        const nz = e1x * e2y - e1y * e2x
        for (const i of [ia, ib, ic]) {
          acc[i * 3] += nx; acc[i * 3 + 1] += ny; acc[i * 3 + 2] += nz
        }
      }
      for (let i = 0; i < nv; i++) {
        const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]) || 1
        acc[i * 3] /= l; acc[i * 3 + 1] /= l; acc[i * 3 + 2] /= l
      }
      part._nrm = acc
    }
    const nrm = part._nrm
    const litAt = (i) => {
      let nd = nrm[i * 3] * lx + nrm[i * 3 + 1] * ly + nrm[i * 3 + 2] * lz
      if (view === 'front') nd = -nd
      return 0.35 + 0.75 * Math.abs(nd)
    }
    const tri = indices.length / 3
    for (let t = 0; t < tri; t++) {
      const ia = indices[t * 3], ib = indices[t * 3 + 1], ic = indices[t * 3 + 2]
      const A = [positions[ia * 3], positions[ia * 3 + 1], positions[ia * 3 + 2]]
      const B = [positions[ib * 3], positions[ib * 3 + 1], positions[ib * 3 + 2]]
      const C = [positions[ic * 3], positions[ic * 3 + 1], positions[ic * 3 + 2]]
      const la = shade ? litAt(ia) : 1
      const lb = shade ? litAt(ib) : 1
      const lc = shade ? litAt(ic) : 1
      // 背面剔除：法线朝后说明看到的是内表面，不该被画出来
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
      const e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]]
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
      const nl = Math.hypot(...n) || 1
      n = n.map((v) => v / nl)
      const P = [A, B, C].map((p) => proj(p[0], p[1], p[2]))
      const minX = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0])))
      const maxX = Math.min(w - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])))
      const minY = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1])))
      const maxY = Math.min(h - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])))
      if (minX > maxX || minY > maxY) continue
      const den = (P[1][1] - P[2][1]) * (P[0][0] - P[2][0]) + (P[2][0] - P[1][0]) * (P[0][1] - P[2][1])
      if (Math.abs(den) < 1e-9) continue
      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const a = ((P[1][1] - P[2][1]) * (px - P[2][0]) + (P[2][0] - P[1][0]) * (py - P[2][1])) / den
          const b = ((P[2][1] - P[0][1]) * (px - P[2][0]) + (P[0][0] - P[2][0]) * (py - P[2][1])) / den
          const c = 1 - a - b
          if (a < -1e-6 || b < -1e-6 || c < -1e-6) continue
          const d = a * P[0][2] + b * P[1][2] + c * P[2][2]
          const idx = py * w + px
          if (d >= zbuf[idx]) continue
          zbuf[idx] = d
          const lum = a * la + b * lb + c * lc
          img[idx * 4] = Math.min(255, color[0] * lum)
          img[idx * 4 + 1] = Math.min(255, color[1] * lum)
          img[idx * 4 + 2] = Math.min(255, color[2] * lum)
          img[idx * 4 + 3] = 255
        }
      }
    }
  }
  return { img, zbuf }
}

export { loadGlb, meshes, readPrim }
