// 导出默认身材下的 BodyRig 采样表，供离线蒙皮脚本使用（运行时仍用真实 rig）
import esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const tmp = path.join(root, 'tmp', 't', 'rig-export')
fs.mkdirSync(tmp, { recursive: true })
await esbuild.build({
  entryPoints: [path.join(root, 'scripts/rig-export.entry.ts')],
  outfile: path.join(tmp, 'entry.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: ['three'],
  define: { 'import.meta.env.BASE_URL': '"/"' },
})

// GLTFLoader 在 Node 里需要的最小 polyfill
globalThis.ProgressEvent = class ProgressEvent { constructor(t, o) { this.type = t; Object.assign(this, o) } }
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
globalThis.Image = class { constructor() { this.width = 1; this.height = 1 } set src(v) { if (this.onload) queueMicrotask(() => this.onload()) } }

const buf = fs.readFileSync(path.join(root, 'public/models/avatar-f.glb'))
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
globalThis.fetch = async (url) => {
  const u = String(url?.url || url)
  if (u.includes('avatar-f.glb')) return new Response(ab, { status: 200, headers: { 'content-type': 'model/gltf-binary' } })
  return new Response(null, { status: 404 })
}

const { exportRig } = await import(pathToFileURL(path.join(tmp, 'entry.mjs')).href)
const cache = await exportRig('http://localhost/models/avatar-f.glb', {
  height: 172, chest: 92, waist: 76, hip: 96, shoulder: 44, arm: 60, leg: 80, build: 0.45,
})
const out = path.join(root, 'scripts/data/avatar-rig-cache.json')
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(cache))
console.log('wrote', out, 'H=', cache.H, 'bones=', cache.bones.length, 'radius rows=', cache.radius.length)
