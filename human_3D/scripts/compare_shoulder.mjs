/**
 * 对比 HEAD(无 girth) vs WIP(有 girth) 骨架下，基础白T肩膀的穿模/露肉。
 * 用同一份合成 anchor（从 body.json torsoProfile 展开），只切换 skeleton 实现。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const ROOT = 'D:/lilili_all/ClothTwin'
const eb = ROOT + '/human_3D/.tmp/esbuild'
const bj = JSON.parse(fs.readFileSync(ROOT + '/public/models/body.json', 'utf8'))
const jh = bj.jointHeads, tp = bj.torsoProfile
const profAt = (y) => tp.reduce((a, r) => (Math.abs(r.y - y) < Math.abs(a.y - y) ? r : a), tp[0])
const ANG = 48
const synthSlice = tp.map((row) => {
  const r = new Array(ANG)
  for (let i = 0; i < ANG; i++) { const th = i / ANG * Math.PI * 2; r[i] = 1 / Math.hypot(Math.sin(th) / row.rx, Math.cos(th) / row.rz) }
  return { y: row.y, r }
})
const anchor = {
  crotchY: jh.hips[1] - 0.02, hipY: jh.hips[1], waistY: jh.spine[1], chestY: jh.chest[1],
  shoulderY: jh.shoulderL[1], neckY: jh.neck[1], headY: jh.head[1], headCenterY: jh.head[1],
  headR: jh.head[1] - jh.neck[1], armLen: 0.44, armOriginX: jh.upperArmL[0], elbowT: 0.5,
  torsoProfile: tp, sliceProfile: synthSlice,
  chestRadii: { rx: profAt(jh.chest[1]).rx, rz: profAt(jh.chest[1]).rz },
  waistRadii: { rx: profAt(jh.spine[1]).rx, rz: profAt(jh.spine[1]).rz },
  hipRadii: { rx: profAt(jh.hips[1]).rx, rz: profAt(jh.hips[1]).rz },
}
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const THREE = await import('three')
const G = await import(pathToFileURL(eb + '/g/garment.js').href)

const teeSpec = { category: 'tee', chest: 94, waist: 80, hip: 96, shoulder: 44, hem: 0, pattern: 'solid', patternScale: 1, material: 'cotton', pleats: 0, ease: 5, isBase: true, length: 46, sleeve: 17, collar: 'crew', color: '#fff' }
const mat = new THREE.MeshStandardMaterial()

function diag(S, tag) {
  const rig = new S.BodyRig(body, anchor)
  const lm = rig.lm
  const meshesT = G.buildGarment(rig, teeSpec, mat, 0)
  const v = new THREE.Vector3()
  const pts = []
  for (const m of meshesT) { m.updateMatrixWorld(true); const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); pts.push([v.x, v.y, v.z]) } }
  // 肩膀带：肩线 ±0.04H，只看躯干侧面(|x|<0.22H)，排除袖筒
  const y0 = lm.shoulderY - 0.05 * lm.H, y1 = lm.shoulderY + 0.015 * lm.H
  let total = 0, inside = 0, deep = 0, sum = 0, worst = null
  for (const [x, y, z] of pts) {
    if (y < y0 || y > y1) continue
    const r = Math.hypot(x, z); if (r < 1e-4) continue
    const th = Math.atan2(x, z)
    const rBody = Math.max(rig.radiusAtTheta(y, th), rig.shoulderRadiusAt(y, th))
    const d = rBody + 0.004 - r
    total++
    if (d > 0) { inside++; sum += d; if (d > 0.008) deep++; if (!worst || d > worst.d) worst = { y, th, r, rBody, d } }
  }
  console.log(`${tag}: 肩部埋入 ${inside}/${total}=${(inside / total * 100).toFixed(1)}% 深>8mm:${deep} avg${(inside ? sum / inside * 1000 : 0).toFixed(1)}mm`)
  if (worst) console.log(`   最深 y=${worst.y.toFixed(3)} θ=${(worst.th * 180 / Math.PI).toFixed(0)}° 布r=${(worst.r * 1000).toFixed(0)}mm 人体r=${(worst.rBody * 1000).toFixed(0)}mm 埋${(worst.d * 1000).toFixed(0)}mm  girthAt(shoulderY)=${rig.girthAt?.(lm.shoulderY).toFixed(3) ?? 'n/a'}`)
  // 胸部带对照
  let ct = 0, ci = 0
  for (const [x, y, z] of pts) {
    if (Math.abs(y - lm.chestY) > 0.02 * lm.H) continue
    const r = Math.hypot(x, z); if (r < 1e-4) continue
    const rBody = rig.radiusAtTheta(y, Math.atan2(x, z))
    ct++; if (rBody + 0.004 - r > 0) ci++
  }
  console.log(`   胸部埋入 ${ci}/${ct}=${(ci / ct * 100).toFixed(1)}%`)
}
const HEAD = await import(pathToFileURL(eb + '/skel_head/skeleton.js').href + '?t=' + Date.now())
const WIP = await import(pathToFileURL(eb + '/skeleton.js').href + '?t=' + Date.now())
diag(HEAD, 'HEAD(无girth)')
diag(WIP, 'WIP(有girth) ')
