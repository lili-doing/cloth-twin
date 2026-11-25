/**
 * 用真实 avatar-f 人体 + 白T 渲染肩膀，并做深度穿模比较。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const ROOT = 'D:/lilili_all/ClothTwin', eb = ROOT + '/human_3D/.tmp/esbuild', OUT = ROOT + '/human_3D/previews'
const THREE = await import('three')
const S = await import(pathToFileURL(eb + '/skel_head/skeleton.js').href + '?t=' + Date.now())
const A = await import(pathToFileURL(eb + '/av/avatar.js').href + '?t=' + Date.now())
const G = await import(pathToFileURL(eb + '/g/garment.js').href + '?t=' + Date.now())
const { renderDepth, savePng } = await import(pathToFileURL(ROOT + '/human_3D/scripts/raster.mjs').href)

const d = JSON.parse(fs.readFileSync(ROOT + '/human_3D/.tmp/template.json', 'utf8'))
const template = { meta: d.meta, positions: Float32Array.from(d.positions), joints: Uint16Array.from(d.joints), weights: Float32Array.from(d.weights), vertexCount: d.vertexCount }
const anchor = A.templateAnchors(template)
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const rig = new S.BodyRig(body, anchor), lm = rig.lm, H = lm.H

// 真实人体顶点 + girth 躯干缩放（复刻 body.ts 303-315）
const p = template.positions, jnt = template.joints, wgt = template.weights, n = template.vertexCount
const bodyPos = new Float32Array(n * 3)
for (let i = 0; i < n; i++) {
  let x = p[i * 3] * H, y = p[i * 3 + 1] * H, z = p[i * 3 + 2] * H
  let tw = 0
  for (let k = 0; k < 4; k++) if (jnt[i * 4 + k] <= 2) tw += wgt[i * 4 + k]
  if (tw > 1e-3) { const k = rig.girthAt ? rig.girthAt(y) : 1; if (Math.abs(k - 1) > 1e-4) { const s = 1 + (k - 1) * tw; x *= s; z *= s } }
  bodyPos[i * 3] = x; bodyPos[i * 3 + 1] = y; bodyPos[i * 3 + 2] = z
}
const bodyIdx = Uint32Array.from(d.indices)

// 白T 顶点+索引
const spec = { category: 'tee', chest: 94, waist: 80, hip: 96, shoulder: 44, hem: 0, pattern: 'solid', patternScale: 1, material: 'cotton', pleats: 0, ease: 5, isBase: true, length: 46, sleeve: 17, collar: 'crew', color: '#fff' }
const gm = G.buildGarment(rig, spec, new THREE.MeshStandardMaterial(), 0)
const cp = [], ci = []
const v = new THREE.Vector3()
for (const m of gm) {
  m.updateMatrixWorld(true)
  const gpos = m.geometry.attributes.position, gidx = m.geometry.index
  const off = cp.length / 3
  for (let i = 0; i < gpos.count; i++) { v.fromBufferAttribute(gpos, i).applyMatrix4(m.matrixWorld); cp.push(v.x, v.y, v.z) }
  if (gidx) for (let i = 0; i < gidx.count; i++) ci.push(off + gidx.getX(i))
}
const clothPos = Float32Array.from(cp), clothIdx = Uint32Array.from(ci)
console.log('body tris', bodyIdx.length / 3, 'cloth tris', clothIdx.length / 3)

const HUMAN = [212, 175, 155], CLOTH = [235, 235, 232]
const box = [-0.30, 0.30, 1.15, 1.50]  // 肩膀特写
for (const view of ['front', 'side', 'back']) {
  // 只人体
  const dh = renderDepth(400, 380, [{ positions: bodyPos, indices: bodyIdx, color: HUMAN }], { view, box, bg: [28, 30, 36] })
  // 人体+衣服
  const both = renderDepth(400, 380, [
    { positions: bodyPos, indices: bodyIdx, color: HUMAN },
    { positions: clothPos, indices: clothIdx, color: CLOTH },
  ], { view, box, bg: [28, 30, 36] })
  savePng(path.join(OUT, `shoulder_body_${view}.png`), 400, 380, dh.img)
  savePng(path.join(OUT, `shoulder_head_${view}.png`), 400, 380, both.img)
  // 深度比较：人体可见但被衣服盖住的区域 = 正常；人体比衣服近 = 穿模
  const zh = dh.zbuf, zb = both.zbuf
  let clothPix = 0, penetr = 0
  for (let i = 0; i < zh.length; i++) {
    if (!Number.isFinite(zh[i]) || !Number.isFinite(zb[i])) continue
    // both 的 z 是最终可见面的深度。若该像素被衣服覆盖，zb 应≈衣服深度。
    // 用颜色判断：both 像素是衣服色说明衣服在前。
    const o = i * 4
    const isCloth = both.img[o] > 220 && both.img[o + 1] > 220
    if (isCloth) {
      clothPix++
      // 该像素若人体深度 < 衣服深度(更近)则穿模 —— 但 both 已选最近面，
      // 若衣服在最近面则人体更远，没穿。真正的穿模是：布面像素处人体在更前方。
      // 这里改用：人体单独渲染可见(zh有限) 且 both 该像素是人体色 -> 布没盖住=露肉
    }
  }
  console.log(`${view}: 衣服像素 ${clothPix}`)
}
console.log('done')
