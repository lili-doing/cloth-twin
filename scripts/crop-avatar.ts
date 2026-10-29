/**
 * 资产裁剪工具：从 sketchfab 风格的人物包里只保留需要的网格，导出未压缩 GLB。
 *
 * 为什么要裁：catwalk.glb 5.3 MB 里一半是舞台背景、裙子和高跟鞋，
 * 还带 Draco 压缩（运行时得额外塞 300 KB 解码器）。裁完只剩身体 + 头发 + 眼球，
 * 体积和首屏时间都降一个量级，运行时也不需要 draco。
 *
 * 用法：起 dev server 后访问 /scripts/crop-avatar.html
 *   参数 src=源文件（public 下相对路径）  keep=逗号分隔的网格名  out=下载文件名
 * 例：/scripts/crop-avatar.html?src=models/probe/catwalk.glb&keep=her-body,hair-main,ojos&out=avatar-f.glb
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const log = document.getElementById('log')!
const lines: string[] = []
const say = (s: string) => {
  lines.push(s)
  log.textContent = lines.join('\n')
}

const params = new URLSearchParams(location.search)
const src = params.get('src') || 'models/probe/catwalk.glb'
const keep = (params.get('keep') || 'her-body,hair-main,ojos').split(',').map((s) => s.trim())
const out = params.get('out') || 'avatar.glb'

const draco = new DRACOLoader()
draco.setDecoderPath('/draco/')
const loader = new GLTFLoader()
loader.setDRACOLoader(draco)

async function run() {
  say(`source: ${src}`)
  say(`keep:   ${keep.join(', ')}`)

  const gltf = await loader.loadAsync(`/${src}`)
  const root = gltf.scene
  root.updateWorldMatrix(true, true)

  // 收集要删的节点：不属于 keep 的 Mesh，以及所有 Camera
  const drop: THREE.Object3D[] = []
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh && !keep.includes(o.name)) drop.push(o)
    if ((o as THREE.Camera).isCamera) drop.push(o)
  })
  for (const o of drop) o.parent?.remove(o)
  say(`dropped ${drop.length} nodes`)

  // 剩下的网格统计
  const kept: string[] = []
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const v = (m.geometry as THREE.BufferGeometry).getAttribute('position')?.count ?? 0
    kept.push(`  ${o.name}  verts=${v}  mat=${(m.material as THREE.Material)?.name ?? '-'}`)
  })
  say('kept:\n' + kept.join('\n'))

  const exporter = new GLTFExporter()
  const buf = await exporter.parseAsync(root, { binary: true, onlyVisible: false })
  const blob = new Blob([buf as ArrayBuffer], { type: 'model/gltf-binary' })
  say(`exported ${(blob.size / 1048576).toFixed(2)} MB`)

  // headless 里 a.click() 的下载会被拦，所以同时把字节以 base64 挂到 window 上，
  // 由驱动脚本（Playwright）取走写盘
  const b64 = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result).split(',')[1] ?? '')
    fr.onerror = () => reject(fr.error)
    fr.readAsDataURL(blob)
  })
  ;(window as unknown as Record<string, unknown>).__b64 = b64
  say('ready: ' + out)
  ;(window as unknown as Record<string, unknown>).__done = { size: blob.size, name: out }
}

run().catch((e) => {
  say('ERROR: ' + String(e))
  ;(window as unknown as Record<string, unknown>).__done = { error: String(e) }
})
