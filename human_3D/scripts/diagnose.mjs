/**
 * 严格诊断两个穿模：
 *  1. 基础白T 肩膀：用真实 buildGarment 生成的顶点，按肩部高度带 + 角度测
 *     布料半径相对人体(含三角肌 shoulderRadiusAt)的差。负=布料埋进肉里(露肉/穿模)。
 *  2. 喇叭牛仔裤：按全高度 + 前后方向测穿模，覆盖之前 verify_fix.mjs 的盲区
 *     (那个脚本只统计腰臀带 yLo~yHi，大腿/膝/小腿完全没算)。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadGlb, nodeWorld, meshes, readPrim, M } from './glb.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const bj = JSON.parse(fs.readFileSync(ROOT + '/public/models/body.json', 'utf8'))
const jh = bj.jointHeads
const tp = bj.torsoProfile
const profAt = (y) => tp.reduce((a, r) => (Math.abs(r.y - y) < Math.abs(a.y - y) ? r : a), tp[0])
// 合成按角度的 slice：torsoProfile 只给半轴 rx/rz，按椭圆展开成 r[θ]（θ=atan2(x,z)）
// 这足以让 girthAt 用真实三围比（资产实测 80.8cm vs 用户 94cm → kChest≈1.16）
const ANG = 48
const synthSlice = tp.map((row) => {
  const r = new Array(ANG)
  for (let i = 0; i < ANG; i++) {
    const th = (i / ANG) * Math.PI * 2
    r[i] = 1 / Math.hypot(Math.sin(th) / row.rx, Math.cos(th) / row.rz)
  }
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
const eb = ROOT + '/human_3D/.tmp/esbuild'
await build({ entryPoints: [ROOT + '/src/three/skeleton.ts'], outdir: eb, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
await build({ entryPoints: [ROOT + '/src/three/garment.ts'], outdir: eb + '/g', bundle: true, format: 'esm', platform: 'node', logLevel: 'error', external: ['three'] })
const S = await import(pathToFileURL(path.join(eb, 'skeleton.js')).href + '?t=' + Date.now())
const G = await import(pathToFileURL(path.join(eb, 'g', 'garment.js')).href + '?t=' + Date.now())
const THREE = await import('three')

const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const rig = new S.BodyRig(body, anchor)
const lm = rig.lm
console.log(' landmark shoulderY=', lm.shoulderY.toFixed(3), 'neckY=', lm.neckY.toFixed(3), 'has shoulderProfile=', !!lm.shoulderProfile, 'girth=', JSON.stringify(lm.girth))

// ---------- 1. 白T 肩膀 ----------
const teeSpec = {
  category: 'tee', chest: body.chest, waist: body.waist, hip: body.hip, shoulder: body.shoulder,
  hem: 0, pattern: 'solid', patternScale: 1, material: 'cotton', pleats: 0, ease: 5, isBase: true,
  length: 46, sleeve: 17, collar: 'crew', color: '#ffffff',
}
const fakeMat = new THREE.MeshStandardMaterial()
const meshesT = G.buildGarment(rig, teeSpec, fakeMat, 0)
console.log(' tee meshes:', meshesT.map((m) => m.name + ':' + m.geometry.attributes.position.count).join(', '))

function gatherWorld(mesh) {
  mesh.updateMatrixWorld(true)
  const pos = mesh.geometry.attributes.position
  const v = new THREE.Vector3()
  const out = []
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
    out.push([v.x, v.y, v.z])
  }
  return out
}
const teePts = meshesT.flatMap((m) => gatherWorld(m))

// 肩部高度带（从 shoulderY-0.04H 到 neckY+0.01H），逐点测布料是否盖住人体外轮廓
function shoulderDiag(P) {
  const y0 = lm.shoulderY - 0.05 * lm.H, y1 = lm.neckY + 0.015 * lm.H
  let total = 0, inside = 0, deep = 0, sum = 0, worst = null
  const byDir = { front: [0, 0], back: [0, 0], left: [0, 0], right: [0, 0] }
  for (const [x, y, z] of P) {
    if (y < y0 || y > y1) continue
    const r = Math.hypot(x, z)
    if (r < 1e-4) continue
    const th = Math.atan2(x, z)
    const rBody = Math.max(rig.radiusAtTheta(y, th), rig.shoulderRadiusAt(y, th))
    const d = rBody + 0.004 - r // >0 表示布料埋进人体(需外推)
    const dir = z > 0.3 * r ? 'front' : z < -0.3 * r ? 'back' : x > 0 ? 'left' : 'right'
    byDir[dir][0]++
    total++
    if (d > 0) {
      inside++; byDir[dir][1]++; sum += d
      if (d > 0.008) deep++
      if (!worst || d > worst.d) worst = { x, y, z, th, d, rBody, r }
    }
  }
  return { total, inside, deep, rate: total ? inside / total : 0, avg: inside ? sum / inside : 0, worst, byDir }
}
const sd = shoulderDiag(teePts)
console.log('\n=== 白T肩膀 (布料埋进人体 = 露肉/穿模) ===')
console.log(`埋入 ${sd.inside}/${sd.total}=${(sd.rate * 100).toFixed(1)}% 深>8mm:${sd.deep} 平均${(sd.avg * 1000).toFixed(1)}mm`)
for (const [k, [t, i]] of Object.entries(sd.byDir)) console.log(`  ${k}: ${i}/${t}=${t ? (i / t * 100).toFixed(1) : 0}%`)
if (sd.worst) console.log(`  最深点 y=${sd.worst.y.toFixed(3)} θ=${(sd.worst.th * 180 / Math.PI).toFixed(0)}° r=${(sd.worst.r * 1000).toFixed(1)}mm 人体=${(sd.worst.rBody * 1000).toFixed(1)}mm 埋入${(sd.worst.d * 1000).toFixed(1)}mm`)

// ---------- 2. 喇叭裤 全高度分方向 ----------
function garmentRaw(file) {
  const g = loadGlb(ROOT + '/' + file), world = nodeWorld(g)
  const j2m = new Map(); g.json.nodes.forEach((n, i) => { if (n.mesh !== undefined && !j2m.has(n.mesh)) j2m.set(n.mesh, i) })
  const P = []
  for (const m of meshes(g)) {
    const { pos } = readPrim(g, m.prim); if (!pos?.data) continue
    const mat = world[j2m.get(m.meshIndex)] || M.id()
    for (let i = 0; i < pos.count; i++) { const v = M.xform(mat, [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]]); P.push(v) }
  }
  return P
}
function bbox(P) {
  const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]
  for (const p of P) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], p[k]); b[k] = Math.max(b[k], p[k]) }
  return { a, b, size: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] }
}
function slab(P, yc, half) {
  let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9
  for (const p of P) { if (Math.abs(p[1] - yc) > half) continue; mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mnz = Math.min(mnz, p[2]); mxz = Math.max(mxz, p[2]) }
  return { w: mxx - mnx, d: mxz - mnz }
}
const pantsSpec = { category: 'pants', length: 98 }
function fitPants(P) {
  const { b, size, center } = bbox(P)
  const isBottom = true
  const anchorY = lm.waistY + 0.01 * lm.H
  const desired = Math.max(pantsSpec.length / 100, 0.15), sy = desired / size[1]
  const zoneY = lm.hipY
  const fracTop = Math.min(0.75, Math.max(0, (anchorY - zoneY) / desired))
  const g = slab(P, b[1] - fracTop * size[1], Math.max(0.025 * size[1], 0.01))
  const margin = 1.08, cap = 1.6
  const targetW = rig.radiusAt(zoneY).rx * 2 * margin, targetD = rig.radiusAt(zoneY).rz * 2 * margin
  const sx = g.w > 1e-4 ? Math.min(cap, Math.max(1, targetW / g.w)) : 1
  const sz = g.d > 1e-4 ? Math.min(cap, Math.max(1, targetD / g.d)) : 1
  return P.map(([x, y, z]) => [(x - center[0]) * sx, anchorY + (y - b[1]) * sy, (z - center[2]) * sz])
}
function clampPants(P, yLo, yHi) {
  const O = P.map((p) => [...p]); let pushed = 0, maxPush = 0
  for (let i = 0; i < O.length; i++) {
    const [x, y, z] = O[i]
    if (y < yLo || y > yHi) continue
    const r = Math.hypot(x, z); if (r < 1e-5) continue
    const need = rig.radiusAtTheta(y, Math.atan2(x, z)) + 0.004
    if (r < need) { const k = need / r; O[i][0] = x * k; O[i][2] = z * k; pushed++; maxPush = Math.max(maxPush, need - r) }
  }
  return { O, pushed, maxPush }
}
function fullDiag(P, tag) {
  const yAll0 = -0.05, yAll1 = lm.waistY + 0.06 * lm.H
  let total = 0, inside = 0, deep = 0, sum = 0
  const byBand = { thigh: [0, 0], knee: [0, 0], hip: [0, 0], other: [0, 0] }
  const byDir = { front: [0, 0], back: [0, 0], left: [0, 0], right: [0, 0] }
  const worst = []
  for (const [x, y, z] of P) {
    if (y < yAll0 || y > yAll1) continue
    const r = Math.hypot(x, z); if (r < 1e-4) continue
    const th = Math.atan2(x, z)
    const rBody = rig.radiusAtTheta(y, th)
    const d = rBody + 0.004 - r
    const band = y < lm.chestY - 0.4 * lm.H ? 'thigh' : y < lm.hipY - 0.06 * lm.H ? 'knee' : y <= lm.waistY + 0.02 * lm.H ? 'hip' : 'other'
    const dir = z > 0.3 * r ? 'front' : z < -0.3 * r ? 'back' : x > 0 ? 'left' : 'right'
    byBand[band][0]++; byDir[dir][0]++; total++
    if (d > 0) {
      inside++; byBand[band][1]++; byDir[dir][1]++; sum += d
      if (d > 0.01) deep++
      worst.push({ y, th, d })
    }
  }
  worst.sort((a, b) => b.d - a.d)
  console.log(`\n--- ${tag} ---`)
  console.log(`埋入 ${inside}/${total}=${(inside / total * 100).toFixed(1)}% 深>1cm:${deep} 平均${(inside ? sum / inside * 1000 : 0).toFixed(1)}mm`)
  console.log('  by带: ' + Object.entries(byBand).map(([k, [t, i]]) => `${k} ${i}/${t}=${t ? (i / t * 100).toFixed(1) : 0}%`).join('  '))
  console.log('  by向: ' + Object.entries(byDir).map(([k, [t, i]]) => `${k} ${i}/${t}=${t ? (i / t * 100).toFixed(1) : 0}%`).join('  '))
  if (worst[0]) console.log(`  最深 y=${worst[0].y.toFixed(3)} θ=${(worst[0].th * 180 / Math.PI).toFixed(0)}° 埋入${(worst[0].d * 1000).toFixed(1)}mm`)
}
const pantsRaw = garmentRaw('public/wardrobe/g_zqmbc5pak9z.glb')
const pantsFit = fitPants(pantsRaw)
fullDiag(pantsFit, '喇叭裤 fit 后 (现状, clamp 只到腰臀带)')
const oldLo = lm.crotchY - 0.08, oldHi = lm.waistY + 0.05
const clampedOld = clampPants(pantsFit, oldLo, oldHi).O
fullDiag(clampedOld, `喇叭裤 旧clamp [${oldLo.toFixed(2)},${oldHi.toFixed(2)}]`)
const clampedFull = clampPants(pantsFit, -0.05, lm.waistY + 0.06 * lm.H).O
fullDiag(clampedFull, '喇叭裤 全高度clamp (候选修复)')
