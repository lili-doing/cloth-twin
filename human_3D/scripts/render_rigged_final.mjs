/**
 * 离线复核「原始版型 + 蒙皮」的最终观感。
 *
 * 与运行时严格同序：
 *   1. 顶点 × H（mesh.scale = 身高）
 *   2. clampAiGarmentToBody —— 原静态 GLB 路径那条"髋带/胸带径向兜底"
 *   3. 与人体模板叠加光栅化，出正/侧视图
 * 输出 human_3D/.tmp/<id>_final_{front,side}.png
 */
import fs from 'node:fs'
import { loadGlb, readPrim } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const cache = JSON.parse(fs.readFileSync(`${ROOT}/scripts/data/avatar-rig-cache.json`, 'utf8'))
const tpl = JSON.parse(fs.readFileSync(`${ROOT}/human_3D/.tmp/template.json`, 'utf8'))
const H = cache.H
const lm = cache.lm
const CLEARANCE = 0.004

/** 与 BodyRig.radiusAtTheta 同源（rig-export 采样的就是它） */
function radiusAtTheta(y, theta) {
  const rows = cache.radius, ANG = cache.ang
  const fy = Math.min(rows.length - 1, Math.max(0, (y / H) * (rows.length - 1)))
  const i0 = Math.floor(fy), i1 = Math.min(rows.length - 1, i0 + 1), ty = fy - i0
  let a = (((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * ANG
  const a0 = Math.floor(a) % ANG, a1 = (a0 + 1) % ANG, ta = a - Math.floor(a)
  const L = (r) => (1 - ta) * r[a0] + ta * r[a1]
  return (1 - ty) * L(rows[i0].r) + ty * L(rows[i1].r)
}

function clampToBody(positions, count, isBottom) {
  const yLo = isBottom ? lm.crotchY - 0.08 : lm.hipY - 0.02
  const yHi = isBottom ? lm.waistY + 0.05 : lm.shoulderY + 0.02
  let pushed = 0, maxK = 1
  for (let i = 0; i < count; i++) {
    const y = positions[i * 3 + 1]
    if (y < yLo || y > yHi) continue
    const x = positions[i * 3], z = positions[i * 3 + 2]
    const r = Math.hypot(x, z)
    if (r < 0.015) continue // 与 clampAiGarmentToBody 同一条守卫：中缝顶点不外推
    const need = radiusAtTheta(y, Math.atan2(x, z)) + CLEARANCE
    if (r >= need) continue
    const k = need / r
    if (k > maxK) maxK = k
    positions[i * 3] = x * k
    positions[i * 3 + 2] = z * k
    pushed++
  }
  return { pushed, maxK }
}

const CASES = [
  { id: 'g_iryv9do3amw', isBottom: false },
  { id: 'g_zqmbc5pak9z', isBottom: true },
]
const body = { positions: Float32Array.from(tpl.positions), indices: Uint32Array.from(tpl.indices), color: [120, 150, 130] }

for (const { id, isBottom } of CASES) {
  const g = loadGlb(`${ROOT}/public/wardrobe/${id}-rigged.glb`)
  const node = g.json.nodes.find((n) => n.mesh !== undefined)
  const prim = g.json.meshes[node.mesh].primitives[0]
  const { pos } = readPrim(g, prim)
  const positions = Float32Array.from(pos.data)
  for (let i = 0; i < positions.length; i++) positions[i] *= H // mesh.scale = H
  const clamp = clampToBody(positions, pos.count, isBottom)
  for (let i = 0; i < positions.length; i++) positions[i] /= H // 光栅器用归一化身高
  console.log(id, 'verts', pos.count, 'clamp 推开', clamp.pushed, '处，最大倍率', clamp.maxK.toFixed(3))
  const garment = { positions, indices: Uint32Array.from(readPrim(g, prim).idx.data), color: [225, 205, 175] }
  for (const view of ['front', 'side']) {
    const img = render(360, 520, [body, garment], { view, box: [-0.45, 0.45, 0, 1] })
    savePng(`${ROOT}/human_3D/.tmp/${id}_final_${view}.png`, 360, 520, img)
  }
}
