// 离线检查新蒙皮 GLB：结构、权重分布、与 avatar-f 的重叠、穿模统计
import fs from 'node:fs'
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const cache = JSON.parse(fs.readFileSync(`${ROOT}/scripts/data/avatar-rig-cache.json`, 'utf8'))
const tpl = JSON.parse(fs.readFileSync(`${ROOT}/human_3D/.tmp/template.json`, 'utf8'))
const H = cache.H
const names = ['g_iryv9do3amw', 'g_zqmbc5pak9z']

function bodyRadius(y, theta) {
  const rows = cache.radius, ANG = cache.ang
  const fy = Math.min(rows.length - 1, Math.max(0, y * (rows.length - 1)))
  const i0 = Math.floor(fy), i1 = Math.min(rows.length - 1, i0 + 1), ty = fy - i0
  let a = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * ANG
  const a0 = Math.floor(a) % ANG, a1 = (a0 + 1) % ANG, ta = a - Math.floor(a)
  return ((1 - ty) * ((1 - ta) * rows[i0].r[a0] + ta * rows[i0].r[a1])
    + ty * ((1 - ta) * rows[i1].r[a0] + ta * rows[i1].r[a1])) / H
}

for (const name of names) {
  const g = loadGlb(`${ROOT}/public/wardrobe/${name}-rigged.glb`)
  const node = g.json.nodes.find((n) => n.mesh !== undefined)
  console.log('\n===', name, 'nodes', g.json.nodes.length, 'skins', g.json.skins?.length, 'scene', JSON.stringify(g.json.scenes[0].nodes), 'meshNode', g.json.nodes.indexOf(node))
  const prim = g.json.meshes[node.mesh].primitives[0]
  console.log(' attrs', Object.keys(prim.attributes), 'material', prim.material, 'uv', prim.attributes.TEXCOORD_0)
  const { pos, jnt, wgt, idx } = readPrim(g, prim)
  console.log(' verts', pos.count, 'tris', idx?.count / 3, 'skin', !!jnt, !!wgt)
  const positions = Float32Array.from(pos.data)
  let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity
  for (let i = 0; i < pos.count; i++) {
    y0 = Math.min(y0, positions[i * 3 + 1]); y1 = Math.max(y1, positions[i * 3 + 1])
    x0 = Math.min(x0, positions[i * 3]); x1 = Math.max(x1, positions[i * 3])
  }
  console.log(' bbox x', x0.toFixed(3), x1.toFixed(3), 'y', y0.toFixed(3), y1.toFixed(3))
  const names19 = cache.bones.map((b) => b.name)
  const tally = new Map()
  for (let i = 0; i < pos.count; i++) {
    for (let k = 0; k < 4; k++) {
      const w = wgt.data[i * 4 + k]
      if (w < 0.25) continue
      const bn = names19[jnt.data[i * 4 + k]]
      tally.set(bn, (tally.get(bn) ?? 0) + 1)
    }
  }
  console.log(' weights(>0.25):', [...tally].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${(v / pos.count * 100).toFixed(0)}%`).join(' '))

  // 穿模：人身上比衣面更靠外的比例（按躯干 z 方向主截面近似）
  const isBottom = name.startsWith('g_zq')
  let bad = 0, tot = 0
  for (let i = 0; i < pos.count; i += 3) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2]
    if (y < 0.12 || y > 0.86) continue
    if (!isBottom && Math.abs(x) > 0.16) continue
    if (isBottom && Math.abs(x) > 0.2) continue
    const r = Math.hypot(x, z)
    const need = bodyRadius(y, Math.atan2(x, z))
    if (r < need - 0.006) bad++
    tot++
  }
  console.log(' 埋入人体(躯干带):', (bad / tot * 100).toFixed(1), '% of', tot)

  // 渲染人体 + 衣服（人体半透明用暗色，衣服亮色，肉眼判断覆盖）
  const body = { positions: Float32Array.from(tpl.positions), indices: Uint32Array.from(tpl.indices), color: [120, 150, 130] }
  const parts = []
  for (const pr of g.json.meshes[node.mesh].primitives) {
    const q = readPrim(g, pr)
    parts.push({ positions: Float32Array.from(q.pos.data), indices: Uint32Array.from(q.idx.data), color: [225, 205, 175] })
  }
  const garment = parts[0]
  for (const view of ['front', 'side']) {
    const img = render(360, 520, [body, ...parts], { view, box: [-0.45, 0.45, 0, 1] })
    savePng(`${ROOT}/human_3D/.tmp/${name}_rigged_${view}.png`, 360, 520, img)
  }
}
