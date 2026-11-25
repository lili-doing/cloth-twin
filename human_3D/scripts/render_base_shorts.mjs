/**
 * 离线渲染基础黑短裤：可传入不同历史版本的 garment.ts 做对比。
 * 用法：node human_3D/scripts/render_base_shorts.mjs [current|<commit>]
 * 输出 human_3D/.tmp/shorts_<tag>_{front,side,back}.png
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { render, savePng } from './raster.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const tag = process.argv[2] || 'current'
const OUT = ROOT + '/human_3D/.tmp'
const work = ROOT + '/human_3D/.tmp/shorts_' + tag
fs.mkdirSync(work, { recursive: true })

// 当前骨架 + 模板（所有版本共用同一套 BodyRig，保证对比公平）
const eb = work + '/eb'
await build({ entryPoints: [ROOT + '/src/three/skeleton.ts'], outdir: eb, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
const S = await import(pathToFileURL(path.join(eb, 'skeleton.js')).href + '?t=' + Date.now())
const THREE = await import('three')
const d = JSON.parse(fs.readFileSync(ROOT + '/human_3D/.tmp/template.json', 'utf8'))
const tmpl = {
  meta: d.meta,
  positions: Float32Array.from(d.positions),
  landmarks: d.landmarks || d.anchor,
  segments: d.segments,
  torsoProfile: d.torsoProfile,
}
// 兼容 templateAnchors：直接读 meta 里的锚点
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const { templateAnchors } = await (async () => {
  const aeb = work + '/aeb'
  await build({ entryPoints: [ROOT + '/src/three/avatar.ts'], outdir: aeb, bundle: true, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env.BASE_URL': '"/"' } })
  return import(pathToFileURL(path.join(aeb, 'avatar.js')).href + '?t=' + Date.now())
})()
const rig = new S.BodyRig(body, templateAnchors(tmpl))
const H = rig.lm.H

// garment.ts 入口：current=工作树，否则从 git 取该 commit 的版本
let entry
if (tag === 'current') {
  entry = ROOT + '/src/three/garment.ts'
} else {
  const src = (await import('node:child_process')).execFileSync('git', ['-C', ROOT, 'show', tag + ':src/three/garment.ts'], { encoding: 'utf8' })
  entry = work + '/garment.ts'
  fs.writeFileSync(entry, src, 'utf8')
}
// garment.ts 依赖 builder/mannequin/types，需要一并放进同一目录（用当前版本）
for (const f of ['builder.ts', 'mannequin.ts']) {
  fs.copyFileSync(ROOT + '/src/three/' + f, work + '/' + f)
}
fs.mkdirSync(work + '/types', { recursive: true })
fs.mkdirSync(work + '/three', { recursive: true })
const geb = work + '/geb'
await build({ entryPoints: [entry], outdir: geb, bundle: true, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env.BASE_URL': '"/"' } })
const G = await import(pathToFileURL(path.join(geb, 'garment.js')).href + '?t=' + Date.now())

// 基础黑短裤 spec（basewear.ts）
const spec = {
  category: 'shorts', length: 34, sleeve: 0, collar: 'crew',
  chest: body.chest, waist: body.waist, hip: body.hip, shoulder: body.shoulder,
  hem: 0, pattern: 'solid', patternScale: 1, material: 'cotton',
  pleats: 0, ease: 3, isBase: true, color: '#1c1c1e',
}
const gm = G.buildGarment(rig, spec, new THREE.MeshStandardMaterial(), 0)
const cp = [], ci = [], v = new THREE.Vector3()
for (const m of gm) {
  m.updateMatrixWorld(true)
  const gp = m.geometry.attributes.position, gi = m.geometry.index, off = cp.length / 3
  for (let i = 0; i < gp.count; i++) { v.fromBufferAttribute(gp, i).applyMatrix4(m.matrixWorld); cp.push(v.x, v.y, v.z) }
  if (gi) for (let i = 0; i < gi.count; i++) ci.push(off + gi.getX(i))
}
const parts = [{ positions: Float32Array.from(cp), indices: Uint32Array.from(ci), color: [150, 148, 152] }]
const box = [-0.30, 0.30, 0.70, 1.15]
for (const view of ['front', 'side', 'back']) {
  savePng(path.join(OUT, `shorts_${tag}_${view}.png`), 420, 460, render(420, 460, parts, { view, box, bg: [28, 30, 36] }))
}
console.log(tag, 'meshes', gm.length, 'verts', cp.length / 3, '-> .tmp/shorts_' + tag + '_{front,side,back}.png')
