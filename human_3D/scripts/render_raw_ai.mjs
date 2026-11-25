// 把原始 AI GLB 按正面/侧面渲染成灰度图，确认它是平铺还是立体版型
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const names = ['g_iryv9do3amw', 'g_zqmbc5pak9z', 'g_phtlo9awxr3']
for (const name of names) {
  const g = loadGlb(`D:/lilili_all/ClothTwin/public/wardrobe/${name}.glb`)
  const world = nodeWorld(g)
  const positions = []
  const indices = []
  for (const m of meshes(g)) {
    const { pos, idx } = readPrim(g, m.prim)
    const ni = g.json.nodes.findIndex(n => n.mesh === m.meshIndex)
    const mat = world[ni] || M.id()
    const base = positions.length / 3
    for (let i = 0; i < pos.count; i++) {
      const v = M.xform(mat, [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]])
      positions.push(...v)
    }
    if (idx) for (let i = 0; i < idx.count; i++) indices.push(base + idx.data[i])
    else for (let i = 0; i < pos.count; i++) indices.push(base + i)
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    x0 = Math.min(x0, positions[i]); x1 = Math.max(x1, positions[i])
    y0 = Math.min(y0, positions[i + 1]); y1 = Math.max(y1, positions[i + 1])
    z0 = Math.min(z0, positions[i + 2]); z1 = Math.max(z1, positions[i + 2])
  }
  const pad = 0.03
  for (const view of ['front', 'side']) {
    const span = view === 'front' ? [x0 - pad, x1 + pad] : [z0 - pad, z1 + pad]
    const img = render(340, 460, [{ positions, indices, color: [210, 195, 170] }], {
      view,
      box: [span[0], span[1], y0 - pad, y1 + pad],
    })
    savePng(`D:/lilili_all/ClothTwin/human_3D/.tmp/${name}_raw_${view}.png`, 340, 460, img)
  }
  console.log(name, 'bbox', [x0, x1, y0, y1, z0, z1].map(v => v.toFixed(3)).join(' '))
}
