/**
 * 对照实验：把原始 AI GLB 按 viewer.fitAiGarment 的原始整件缩放摆上去，
 * 与离线"按部位映射"版本对比，判断哪种更像"原来"。
 * 输出 human_3D/.tmp/<id>_orig_{front,side}.png
 */
import fs from 'node:fs'
import { loadGlb, readPrim, nodeWorld, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const cache = JSON.parse(fs.readFileSync(`${ROOT}/scripts/data/avatar-rig-cache.json`, 'utf8'))
const tpl = JSON.parse(fs.readFileSync(`${ROOT}/human_3D/.tmp/template.json`, 'utf8'))
const H = cache.H, lm = cache.lm

function ellipseAt(y) {
  const rows = cache.ellipse
  const fy = Math.min(rows.length - 1, Math.max(0, (y / H) * (rows.length - 1)))
  const i0 = Math.floor(fy), i1 = Math.min(rows.length - 1, i0 + 1), t = fy - i0
  return { rx: rows[i0].rx + (rows[i1].rx - rows[i0].rx) * t, rz: rows[i0].rz + (rows[i1].rz - rows[i0].rz) * t }
}

/** 完全复刻 viewer.fitAiGarment（上装分支） */
function originalFit(id, spec, isBottom) {
  const g = loadGlb(`${ROOT}/public/wardrobe/${id}.glb`)
  const world = nodeWorld(g)
  const ni = g.json.nodes.findIndex((n) => n.mesh !== undefined)
  const prim = g.json.meshes[g.json.nodes[ni].mesh].primitives[0]
  const { pos, idx } = readPrim(g, prim)
  const P = new Float64Array(pos.count * 3)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const v = M.xform(world[ni] || M.id(), [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]])
    P[i * 3] = v[0]; P[i * 3 + 1] = v[1]; P[i * 3 + 2] = v[2]
    if (v[0] < minX) minX = v[0]; if (v[0] > maxX) maxX = v[0]
    if (v[1] < minY) minY = v[1]; if (v[1] > maxY) maxY = v[1]
    if (v[2] < minZ) minZ = v[2]; if (v[2] > maxZ) maxZ = v[2]
  }
  const sizeY = maxY - minY
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
  const anchorY = isBottom ? lm.waistY + 0.01 * H : lm.shoulderY
  const desired = Math.max(spec.length / 100, 0.15)
  const sy = desired / sizeY
  const zoneY = isBottom ? lm.hipY : lm.chestY
  const fracTop = Math.min(0.75, Math.max(0, (anchorY - zoneY) / desired))
  const slabCenter = maxY - fracTop * sizeY
  const slabHalf = Math.max(0.025 * sizeY, 0.01)
  let gMinX = Infinity, gMaxX = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(P[i * 3 + 1] - slabCenter) > slabHalf) continue
    const x = P[i * 3], z = P[i * 3 + 2]
    if (x < gMinX) gMinX = x; if (x > gMaxX) gMaxX = x
    if (z < gMinZ) gMinZ = z; if (z > gMaxZ) gMaxZ = z
  }
  const gw = gMaxX - gMinX, gd = gMaxZ - gMinZ
  const margin = isBottom ? 1.08 : 1.05
  const cap = isBottom ? 1.6 : 2.0
  const e = ellipseAt(zoneY)
  const sx = gw > 1e-4 ? Math.min(cap, Math.max(1, (e.rx * 2 * margin) / gw)) : 1
  const sz = gd > 1e-4 ? Math.min(cap, Math.max(1, (e.rz * 2 * margin) / gd)) : 1
  const tx = -cx * sx, ty = anchorY - maxY * sy, tz = -cz * sz
  const out = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = (P[i * 3] * sx + tx) / H
    out[i * 3 + 1] = (P[i * 3 + 1] * sy + ty) / H
    out[i * 3 + 2] = (P[i * 3 + 2] * sz + tz) / H
  }
  console.log(id, 'scale', sx.toFixed(3), sy.toFixed(3), sz.toFixed(3), 'box y', minY.toFixed(3), maxY.toFixed(3))
  return { positions: out, indices: Uint32Array.from(idx.data) }
}

const body = { positions: Float32Array.from(tpl.positions), indices: Uint32Array.from(tpl.indices), color: [120, 150, 130] }
const CASES = [
  ['g_iryv9do3amw', { length: 66, sleeve: 58 }, false],
  ['g_zqmbc5pak9z', { length: 98 }, true],
]
for (const [id, spec, isBottom] of CASES) {
  const g = originalFit(id, spec, isBottom)
  const garment = { ...g, color: [225, 205, 175] }
  for (const view of ['front', 'side']) {
    const img = render(360, 520, [body, garment], { view, box: [-0.45, 0.45, 0, 1] })
    savePng(`${ROOT}/human_3D/.tmp/${id}_orig_${view}.png`, 360, 520, img)
  }
}
