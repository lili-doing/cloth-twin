// 逐高度带统计 AI 衣物的 |x| 分布，用来区分躯干/袖子、找到腰头与裤裆
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'

const names = process.argv.slice(2).length ? process.argv.slice(2) : ['g_iryv9do3amw', 'g_zqmbc5pak9z']
for (const name of names) {
  const g = loadGlb(`D:/lilili_all/ClothTwin/public/wardrobe/${name}.glb`)
  const world = nodeWorld(g)
  const pts = []
  for (const m of meshes(g)) {
    const { pos } = readPrim(g, m.prim)
    const ni = g.json.nodes.findIndex(n => n.mesh === m.meshIndex)
    const mat = world[ni] || M.id()
    for (let i = 0; i < pos.count; i++) pts.push(M.xform(mat, [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]]))
  }
  const ys = pts.map(p => p[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys)
  const B = 24
  console.log('\n===', name, 'y', y0.toFixed(3), y1.toFixed(3))
  console.log(' yc    n    |x|:min p10 p25 p50 p75 p90 max   z:p05 p50 p95')
  for (let b = B - 1; b >= 0; b--) {
    const yc = y0 + (b + 0.5) * (y1 - y0) / B
    const inB = pts.filter(p => Math.abs(p[1] - yc) < (y1 - y0) / B / 2)
    if (inB.length < 10) continue
    const ax = inB.map(p => Math.abs(p[0])).sort((a, c) => a - c)
    const z = inB.map(p => p[2]).sort((a, c) => a - c)
    const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))]
    console.log(yc.toFixed(3), String(inB.length).padStart(6),
      [0, .1, .25, .5, .75, .9, 1].map(f => q(ax, f).toFixed(3)).join(' '),
      '  ', [.05, .5, .95].map(f => q(z, f).toFixed(3)).join(' '))
  }
}
