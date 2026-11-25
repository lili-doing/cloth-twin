// 在 Node 里验证蒙皮 GLB：GLTFLoader 能解析、静止零漂移、转骨带动顶点
import esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const tmp = path.join(root, 'tmp/t/rigged-test')
fs.mkdirSync(tmp, { recursive: true })
await esbuild.build({
  entryPoints: [path.join(root, 'scripts/rigged-test.entry.ts')],
  outfile: path.join(tmp, 'entry.mjs'),
  bundle: true, format: 'esm', platform: 'node',
  define: { 'import.meta.env.BASE_URL': '"/"' },
})

globalThis.ProgressEvent = class ProgressEvent { constructor(t, o) { this.type = t; Object.assign(this, o) } }
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
globalThis.Image = class { constructor() { this.width = 1; this.height = 1 } set src(v) { if (this.onload) queueMicrotask(() => this.onload()) } }
const files = new Map([
  ['avatar-f.glb', fs.readFileSync(path.join(root, 'public/models/avatar-f.glb'))],
  ['g_iryv9do3amw-rigged.glb', fs.readFileSync(path.join(root, 'public/wardrobe/g_iryv9do3amw-rigged.glb'))],
  ['g_zqmbc5pak9z-rigged.glb', fs.readFileSync(path.join(root, 'public/wardrobe/g_zqmbc5pak9z-rigged.glb'))],
])
globalThis.fetch = async (url) => {
  const u = String(url?.url || url)
  for (const [name, buf] of files) {
    if (u.includes(name)) {
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      return new Response(ab, { status: 200, headers: { 'content-type': 'model/gltf-binary' } })
    }
  }
  return new Response(null, { status: 404 })
}

const { run } = await import(pathToFileURL(path.join(tmp, 'entry.mjs')).href)
const cases = [
  ['sweater', 'http://localhost/models/g_iryv9do3amw-rigged.glb', 'upperArmL',
    { category: 'sweater', length: 66, chest: 110, shoulder: 48, sleeve: 58, hem: 128, waist: 88, hip: 95, ease: 12 }],
  ['pants', 'http://localhost/models/g_zqmbc5pak9z-rigged.glb', 'thighL',
    { category: 'pants', length: 98, chest: 94, shoulder: 46, sleeve: 0, hem: 109, waist: 80, hip: 100, ease: 6 }],
]
for (const [label, url, bone, spec] of cases) {
  const out = await run(url, 'http://localhost/models/avatar-f.glb', spec, bone)
  console.log(`\n=== ${label} (转 ${bone}) ===`)
  console.log(' mesh', JSON.stringify(out.info))
  console.log(' bindMatrix≡matrixWorld', out.bindMatrixEqualsWorld.every((v) => v < 1e-5) ? 'YES' : 'NO', out.bindMatrixEqualsWorld)
  console.log(' 运行时改几何量(默认身材应为 0)', out.geometryDrift)
  console.log(' 骨骼静止矩阵为单位阵', out.restIdentity.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-3) ? 'YES' : 'NO')
  console.log(' 静止漂移(mm)', (out.restDriftMm * 1000).toFixed(4), ' skinned', out.restSkinned, ' raw', out.restRaw)
  console.log(' 转骨后位移(mm)', out.moveMm, out.movedSkinned)
  console.log(' 骨权重占比', out.boneShare.join(' '))
}
