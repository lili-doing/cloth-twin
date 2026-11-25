/**
 * 精确诊断（真实 avatar-f 模板）：
 *  白T肩膀穿模 — 用 templateAnchors 构造 rig，buildGarment 生成白T，
 *  再用真实人体顶点（含 WIP girth 躯干缩放）按高度+角度测布面是否被人体包住。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const ROOT = 'D:/lilili_all/ClothTwin'
const eb = ROOT + '/human_3D/.tmp/esbuild'
const THREE = await import('three')
const S = await import(pathToFileURL(eb + '/skeleton.js').href + '?t=' + Date.now())
const A = await import(pathToFileURL(eb + '/av/avatar.js').href + '?t=' + Date.now())
const G = await import(pathToFileURL(eb + '/g/garment.js').href + '?t=' + Date.now())

const dump = JSON.parse(fs.readFileSync(ROOT + '/human_3D/.tmp/template.json', 'utf8'))
const template = {
  meta: dump.meta,
  positions: Float32Array.from(dump.positions),
  joints: Uint16Array.from(dump.joints),
  weights: Float32Array.from(dump.weights),
  vertexCount: dump.vertexCount,
}
const anchor = A.templateAnchors(template)
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const rig = new S.BodyRig(body, anchor)
const lm = rig.lm
console.log('real lm: shoulderY=', lm.shoulderY.toFixed(3), 'neckY=', lm.neckY.toFixed(3), 'chestY=', lm.chestY.toFixed(3), 'H=', lm.H.toFixed(3))
console.log('girth:', JSON.stringify(lm.girth))

// ---- 真实人体顶点（复刻 body.ts 303-315：骨骼变换 + torsoWeight girth） ----
// template.positions 已是归一化 A-pose（米制，身高1.0）。buildRealBody 把它们放大 H。
// 围度只作用躯干骨(joint<=2: hips/spine/chest)，按 torsoWeight 加权。
const H = lm.H
const pos = template.positions, jnt = template.joints, wgt = template.weights, n = template.vertexCount
const TO_JOINT = (name) => S.JOINTS ? S.JOINTS.indexOf(name) : -1
// skeleton.ts 未导出 JOINTS，骨骼 index 顺序：hips,spine,chest,... = 0,1,2
const bodyPts = []
for (let i = 0; i < n; i++) {
  let x = pos[i * 3] * H, y = pos[i * 3 + 1] * H, z = pos[i * 3 + 2] * H
  let torsoW = 0
  for (let k = 0; k < 4; k++) {
    const j = jnt[i * 4 + k]
    if (j <= 2) torsoW += wgt[i * 4 + k]
  }
  if (torsoW > 1e-3) {
    const k = rig.girthAt(y)
    if (Math.abs(k - 1) > 1e-4) { const s = 1 + (k - 1) * torsoW; x *= s; z *= s }
  }
  bodyPts.push([x, y, z])
}

// ---- 白T 顶点 ----
const teeSpec = { category: 'tee', chest: 94, waist: 80, hip: 96, shoulder: 44, hem: 0, pattern: 'solid', patternScale: 1, material: 'cotton', pleats: 0, ease: 5, isBase: true, length: 46, sleeve: 17, collar: 'crew', color: '#fff' }
const meshesT = G.buildGarment(rig, teeSpec, new THREE.MeshStandardMaterial(), 0)
const clothPts = []
const v = new THREE.Vector3()
for (const m of meshesT) { m.updateMatrixWorld(true); const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); clothPts.push([v.x, v.y, v.z]) } }
console.log('body pts', bodyPts.length, 'cloth pts', clothPts.length)

// 按高度分桶+角度分格建人体外轮廓半径表（真实顶点）
const NB = 60, NA = 72, ANG = Math.PI * 2
const yMin = lm.ankleY, yMax = lm.neckY + 0.06 * lm.H
const bodyMaxR = Array.from({ length: NB }, () => new Float64Array(NA).fill(-1))
for (const [x, y, z] of bodyPts) {
  if (y < yMin || y > yMax) continue
  const bi = Math.min(NB - 1, Math.max(0, Math.floor((y - yMin) / (yMax - yMin) * NB)))
  const th = Math.atan2(x, z); const ai = ((Math.round(th / ANG * NA) % NA) + NA) % NA
  const r = Math.hypot(x, z)
  if (r > bodyMaxR[bi][ai]) bodyMaxR[bi][ai] = r
}
// 空格沿角度补齐
for (let b = 0; b < NB; b++) {
  const arr = bodyMaxR[b]
  let known = []
  for (let a = 0; a < NA; a++) if (arr[a] > 0) known.push(a)
  if (!known.length) continue
  for (let a = 0; a < NA; a++) {
    if (arr[a] > 0) continue
    let best = known[0], bd = 1e9
    for (const k of known) { let d = Math.abs(a - k); d = Math.min(d, NA - d); if (d < bd) { bd = d; best = k } }
    arr[a] = arr[best]
  }
}
function humanR(y, th) {
  const bi = Math.min(NB - 1, Math.max(0, Math.floor((y - yMin) / (yMax - yMin) * NB)))
  const ai = ((Math.round(th / ANG * NA) % NA) + NA) % NA
  return bodyMaxR[bi][ai]
}

function diag(yc, half, tag) {
  let total = 0, inside = 0, deep = 0, sum = 0, worst = null
  const byDir = { front: [0, 0], back: [0, 0 ], side: [0, 0] }
  for (const [x, y, z] of clothPts) {
    if (Math.abs(y - yc) > half) continue
    const r = Math.hypot(x, z); if (r < 1e-4) continue
    const th = Math.atan2(x, z)
    // 用 rig 的截面基线（已含 girth，排除垂下的手臂），这是衣服生成用的同一套。
    // 真实顶点表 bodyMaxR 在侧面会把上臂算进来，不能直接用来判躯干穿模。
    const hr = Math.max(rig.radiusAtTheta(y, th), rig.shoulderRadiusAt(y, th))
    if (hr <= 0) continue
    const d = hr + 0.004 - r  // >0 表示布在人体表面内 = 穿模
    total++
    const dir = Math.abs(z) > Math.abs(x) ? (z > 0 ? 'front' : 'back') : 'side'
    byDir[dir][0]++
    if (d > 0.004) { inside++; byDir[dir][1]++; sum += d; if (d > 0.01) deep++; if (!worst || d > worst.d) worst = { x, y, z, th, r, hr, d } }
  }
  console.log(`\n${tag}: 穿模 ${inside}/${total}=${(inside / total * 100).toFixed(1)}% 深>1cm:${deep} avg${(inside ? sum / inside * 1000 : 0).toFixed(1)}mm`)
  console.log('  ' + Object.entries(byDir).map(([k, [t, i]]) => `${k} ${i}/${t}=${t ? (i / t * 100).toFixed(1) : 0}%`).join('  '))
  if (worst) console.log(`  最深 (${(worst.x*1000).toFixed(0)},${(worst.y*1000).toFixed(0)},${(worst.z*1000).toFixed(0)})mm θ=${(worst.th*180/Math.PI).toFixed(0)}° 布r=${(worst.r*1000).toFixed(0)} 人体r=${(worst.hr*1000).toFixed(0)} 穿${(worst.d*1000).toFixed(0)}mm`)
}
diag(lm.shoulderY, 0.05 * lm.H, '白T 肩膀带 (shoulderY±0.05H)')
diag(lm.shoulderY - 0.02 * lm.H, 0.02 * lm.H, '白T 肩线附近 (±0.02H)')
diag(lm.chestY, 0.02 * lm.H, '白T 胸部带 (对照)')
