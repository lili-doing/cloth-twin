// 探针：查看 AI 衣物 GLB 的节点/网格/包围盒/轴分布，为蒙皮预处理定对齐策略
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'

for (const name of ['g_iryv9do3amw', 'g_zqmbc5pak9z', 'g_phtlo9awxr3']) {
  const g = loadGlb(`D:/lilili_all/ClothTwin/public/wardrobe/${name}.glb`)
  const world = nodeWorld(g)
  console.log('\n===', name, '===')
  console.log('nodes', g.json.nodes.length, 'meshes', g.json.meshes.length, 'skins', g.json.skins?.length ?? 0, 'anims', g.json.animations?.length ?? 0)
  g.json.nodes.forEach((n, i) => {
    console.log(' node', i, n.name, 'mesh', n.mesh, 'children', n.children?.length ?? 0, 'T', n.translation, 'R', n.rotation, 'S', n.scale, 'M', n.matrix ? n.matrix.map(v => +v.toFixed(3)) : null)
  })
  for (const m of meshes(g)) {
    const { pos, idx, uv, jnt, wgt } = readPrim(g, m.prim)
    const ni = g.json.nodes.findIndex(n => n.mesh === m.meshIndex)
    const mat = world[ni] || M.id()
    const pts = []
    for (let i = 0; i < pos.count; i++) pts.push(M.xform(mat, [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]]))
    const bb = axis => [Math.min(...pts.map(p => p[axis])), Math.max(...pts.map(p => p[axis]))]
    console.log(' prim', m.primIndex, 'name', m.name, 'verts', pos.count, 'tris', idx ? idx.count / 3 : 0, 'uv', !!uv, 'jnt', !!jnt, 'mat', m.material?.name, 'tex', m.material?.pbrMetallicRoughness?.baseColorTexture)
    console.log('  bbox x', bb(0).map(v => +v.toFixed(3)), 'y', bb(1).map(v => +v.toFixed(3)), 'z', bb(2).map(v => +v.toFixed(3)))
    // 逐高度带看 x/z 半径和数量
    const [y0, y1] = bb(1)
    const bands = 10
    for (let b = 0; b < bands; b++) {
      const yc = y0 + (b + 0.5) * (y1 - y0) / bands
      const inB = pts.filter(p => Math.abs(p[1] - yc) < (y1 - y0) / bands / 2)
      if (inB.length < 5) continue
      console.log('   y', yc.toFixed(3), 'n', inB.length,
        'x', Math.min(...inB.map(p => p[0])).toFixed(3), Math.max(...inB.map(p => p[0])).toFixed(3),
        'z', Math.min(...inB.map(p => p[2])).toFixed(3), Math.max(...inB.map(p => p[2])).toFixed(3))
    }
  }
}
