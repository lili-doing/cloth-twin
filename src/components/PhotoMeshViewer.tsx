import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildPhotoExtrusionMesh } from '../services/photoMesh'
import { segment } from '../services/reconstruct'

/**
 * 纯代码伪 3D 衣物查看器：
 * 输入一张平铺照 → 浏览器里实时抠图 → 提轮廓 → 挤出浅壳 → 原照片贴图。
 * 不依赖任何外部 API，零成本，即时出结果。
 *
 * 和 GarmentGlbViewer 共用场景/灯光/控制器，只是网格来源不同。
 */
export function PhotoMeshViewer({
  photoUrl,
  backPhotoUrl,
  className,
}: {
  photoUrl: string
  backPhotoUrl?: string | null
  className?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (!photoUrl) {
      setStatus('error')
      setErrorMsg('这件衣物没有照片，无法生成伪 3D')
      return
    }

    const scene = new THREE.Scene()
    scene.background = null

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture

    const camera = new THREE.PerspectiveCamera(
      45,
      host.clientWidth / host.clientHeight,
      0.01,
      1000,
    )

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.enablePan = false
    controls.minDistance = 0.3
    controls.maxDistance = 5
    controls.target.set(0, 0, 0)

    let frameId = 0
    function tick() {
      frameId = requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    let disposed = false

    async function load() {
      try {
        setStatus('loading')
        // 1. 加载图片到 canvas
        const frontCanvas = await loadImageToCanvas(photoUrl)
        if (disposed) return

        // 2. 抠图 + 轮廓
        const frontImgData = frontCanvas.getContext('2d')!.getImageData(0, 0, frontCanvas.width, frontCanvas.height)
        const seg = segment({
          data: frontImgData.data,
          width: frontCanvas.width,
          height: frontCanvas.height,
        })

        // 3. 构建挤出网格
        const group = buildPhotoExtrusionMesh(frontCanvas, seg, 3)
        if (!group) {
          setStatus('error')
          setErrorMsg('照片里没识别到衣物区域')
          return
        }

        // 如果有背面照，尝试替换背面贴图
        if (backPhotoUrl) {
          try {
            const backCanvas = await loadImageToCanvas(backPhotoUrl)
            const backImgData = backCanvas.getContext('2d')!.getImageData(0, 0, backCanvas.width, backCanvas.height)
            const backSeg = segment({
              data: backImgData.data,
              width: backCanvas.width,
              height: backCanvas.height,
            })
            const backTex = extractBackTexture(backCanvas, backSeg)
            group.traverse((o) => {
              const m = o as THREE.Mesh
              if (m.isMesh) {
                const mats = m.material as THREE.Material[]
                if (Array.isArray(mats) && mats[2] && backTex) {
                  const bm = mats[2] as THREE.MeshStandardMaterial
                  bm.map = backTex
                  bm.needsUpdate = true
                }
              }
            })
          } catch { /* 背面照处理失败不影响 */ }
        }

        if (disposed) return

        // 自动居中
        const box = new THREE.Box3().setFromObject(group)
        const size = new THREE.Vector3()
        const center = new THREE.Vector3()
        box.getSize(size)
        box.getCenter(center)
        const maxDim = Math.max(size.x, size.y, size.z)
        if (maxDim > 0) {
          const scale = 1.6 / maxDim
          group.scale.setScalar(scale)
          group.position.sub(center.multiplyScalar(scale))
        }
        scene.add(group)

        // 自动居中
        const fov = (camera.fov * Math.PI) / 180
        const dist = 1.0 / Math.tan(fov / 2) * 1.3
        camera.position.set(dist * 0.7, dist * 0.3, dist)
        camera.lookAt(0, 0, 0)
        controls.update()

        setStatus('ready')
      } catch (err) {
        if (disposed) return
        console.warn('[PhotoMeshViewer] load failed', err)
        setStatus('error')
        setErrorMsg(err instanceof Error ? err.message : '生成失败')
      }
    }

    load()

    function onResize() {
      if (!host) return
      const w = host.clientWidth
      const h = host.clientHeight
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(host)

    return () => {
      disposed = true
      cancelAnimationFrame(frameId)
      ro.disconnect()
      controls.dispose()
      pmrem.dispose()
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh
          m.geometry?.dispose()
          const mat = m.material as THREE.Material | THREE.Material[]
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
          else mat?.dispose()
        }
      })
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [photoUrl, backPhotoUrl])

  return (
    <div ref={hostRef} className={className}>
      {status === 'loading' && (
        <div className="grid h-full w-full place-items-center bg-surface/30 text-[11px] text-faint">
          正在抠图 & 挤出 3D…
        </div>
      )}
      {status === 'error' && (
        <div className="grid h-full w-full place-items-center bg-danger/10 text-center text-[11px] text-danger">
          生成失败
          {errorMsg && <div className="mt-1 text-faint">{errorMsg}</div>}
        </div>
      )}
    </div>
  )
}

async function loadImageToCanvas(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    // dataURL 不受 CORS 限制，设 crossOrigin 反而可能导致 Chrome 不触发 onload
    if (!url.startsWith('data:')) img.crossOrigin = 'anonymous'
    let settled = false
    img.onload = () => {
      if (settled) return
      settled = true
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      resolve(c)
    }
    img.onerror = () => {
      if (settled) return
      settled = true
      reject(new Error('图片加载失败'))
    }
    img.src = url
    // 超时兜底：某些情况下 onload/onerror 都不触发（如超长 dataURL）
    setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new Error('图片加载超时'))
      }
    }, 10000)
  })
}

function extractBackTexture(canvas: HTMLCanvasElement, seg: { mask: Uint8Array; bbox: { x: number; y: number; w: number; h: number } }): THREE.CanvasTexture {
  const { bbox, mask } = seg
  const out = document.createElement('canvas')
  out.width = Math.max(2, bbox.w)
  out.height = Math.max(2, bbox.h)
  const ctx = out.getContext('2d')!
  const raw = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  const dest = ctx.createImageData(out.width, out.height)
  for (let y = 0; y < bbox.h; y++) {
    for (let x = 0; x < bbox.w; x++) {
      const sx = bbox.x + x, sy = bbox.y + y
      const masked = mask[sy * canvas.width + sx]
      const si = (sy * canvas.width + sx) * 4
      const di = (y * out.width + x) * 4
      dest.data[di] = raw.data[si]
      dest.data[di + 1] = raw.data[si + 1]
      dest.data[di + 2] = raw.data[si + 2]
      dest.data[di + 3] = masked ? 255 : 0
    }
  }
  ctx.putImageData(dest, 0, 0)
  const tex = new THREE.CanvasTexture(out)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}
