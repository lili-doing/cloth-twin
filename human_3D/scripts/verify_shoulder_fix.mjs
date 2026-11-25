/**
 * 验证肩部修复：真实人体 + 多件上衣（T恤/毛衣/大衣）渲染肩膀正面+背面。
 * 确认三角肌不再露肉，且宽松款没有"肩章台面"。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const ROOT = 'D:/lilili_all/ClothTwin', eb = ROOT + '/human_3D/.tmp/esbuild', OUT = ROOT + '/human_3D/previews'
const THREE = await import('three')
const S = await import(pathToFileURL(eb + '/skeleton.js').href + '?t=' + Date.now())
const A = await import(pathToFileURL(eb + '/av/avatar.js').href + '?t=' + Date.now())
const G = await import(pathToFileURL(eb + '/g/garment.js').href + '?t=' + Date.now())
const { renderDepth, savePng } = await import(pathToFileURL(ROOT + '/human_3D/scripts/raster.mjs').href)

const d = JSON.parse(fs.readFileSync(ROOT + '/human_3D/.tmp/template.json', 'utf8'))
const template = { meta: d.meta, positions: Float32Array.from(d.positions), joints: Uint16Array.from(d.joints), weights: Float32Array.from(d.weights), vertexCount: d.vertexCount }
const anchor = A.templateAnchors(template)
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const rig = new S.BodyRig(body, anchor), H = rig.lm.H

const p = template.positions, jnt = template.joints, wgt = template.weights, n = template.vertexCount
const bodyPos = new Float32Array(n * 3)
for (let i = 0; i < n; i++) {
  let x = p[i * 3] * H, y = p[i * 3 + 1] * H, z = p[i * 3 + 2] * H
  let tw = 0
  for (let k = 0; k < 4; k++) if (jnt[i * 4 + k] <= 2) tw += wgt[i * 4 + k]
  if (tw > 1e-3) { const k = rig.girthAt(y); if (Math.abs(k - 1) > 1e-4) { const s = 1 + (k - 1) * tw; x *= s; z *= s } }
  bodyPos[i * 3] = x; bodyPos[i * 3 + 1] = y; bodyPos[i * 3 + 2] = z
}
const bodyIdx = Uint32Array.from(d.indices)

const common = { waist: 80, hip: 96, hem: 0, pattern: 'solid', patternScale: 1, pleats: 0, collar: 'crew' }
const items = [
  { tag: 'tee', spec: { ...common, category: 'tee', chest: 94, shoulder: 44, material: 'cotton', ease: 5, length: 46, sleeve: 17 } },
  { tag: 'sweater', spec: { ...common, category: 'sweater', chest: 98, shoulder: 45, material: 'wool', ease: 8, length: 60, sleeve: 56 } },
  { tag: 'coat', spec: { ...common, category: 'coat', chest: 122, shoulder: 50, material: 'wool', ease: 18, length: 92, sleeve: 60, collar: 'band', details: { buttons: true, pockets: true } } },
]
const box = [-0.30, 0.30, 1.15, 1.50]
for (const { tag, spec } of items) {
  const gm = G.buildGarment(rig, spec, new THREE.MeshStandardMaterial(), 0)
  const cp = [], ci = [], v = new THREE.Vector3()
  for (const m of gm) {
    m.updateMatrixWorld(true)
    const gp = m.geometry.attributes.position, gi = m.geometry.index, off = cp.length / 3
    for (let i = 0; i < gp.count; i++) { v.fromBufferAttribute(gp, i).applyMatrix4(m.matrixWorld); cp.push(v.x, v.y, v.z) }
    if (gi) for (let i = 0; i < gi.count; i++) ci.push(off + gi.getX(i))
  }
  const parts = [{ positions: bodyPos, indices: bodyIdx, color: [212, 175, 155] }, { positions: Float32Array.from(cp), indices: Uint32Array.from(ci), color: tag === 'tee' ? [235, 235, 232] : tag === 'coat' ? [184, 168, 138] : [225, 180, 120] }]
  for (const view of ['front', 'back']) {
    savePng(path.join(OUT, `fixshoulder_${tag}_${view}.png`), 400, 380, renderDepth(400, 380, parts, { view, box, bg: [28, 30, 36] }).img)
  }
  console.log(tag, 'done')
}
