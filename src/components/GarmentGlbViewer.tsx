import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** 把外部 GLB URL 包进后端代理，绕过 COS CORS */
function proxyGlbUrl(url: string): string {
  if (url.startsWith('/') || url.startsWith('data:')) return url
  return `/api/glb-proxy?url=${encodeURIComponent(url)}`
}

/**
 * 静态 GLB 查看器。用于展示 AI 生成的写实衣物模型（不绑骨架，不做试穿）。
 * 只有展示功能：旋转、缩放、自动居中到相机视野中心。
 */
export function GarmentGlbViewer({ url, className }: { url: string; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host || !url) return
    const fetchUrl = proxyGlbUrl(url)

    const scene = new THREE.Scene()
    scene.background = null

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.1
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
    controls.minDistance = 0.2
    controls.maxDistance = 5
    controls.target.set(0, 0, 0)

    let frameId = 0
    function tick() {
      frameId = requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    // ---- 加载 GLB ----
    const loader = new GLTFLoader()
    let disposed = false
    loader.load(
      fetchUrl,
      (gltf) => {
        if (disposed) return
        const model = gltf.scene

        // 居中并归一化尺寸，让模型落在 [0,1] 的参考盒里
        const box = new THREE.Box3().setFromObject(model)
        const size = new THREE.Vector3()
        const center = new THREE.Vector3()
        box.getSize(size)
        box.getCenter(center)
        const maxDim = Math.max(size.x, size.y, size.z)
        if (maxDim > 0) {
          const scale = 1.6 / maxDim
          model.scale.setScalar(scale)
          model.position.sub(center.multiplyScalar(scale))
        }
        scene.add(model)

        // 相机定一个能看全的距离
        const fov = (camera.fov * Math.PI) / 180
        const dist = 1.0 / Math.tan(fov / 2) * 1.2
        camera.position.set(dist * 0.7, dist * 0.3, dist)
        camera.lookAt(0, 0, 0)
        controls.update()

        setStatus('ready')
      },
      undefined,
      (err) => {
        console.warn('[GarmentGlbViewer] load failed', err)
        setStatus('error')
        setErrorMsg(err instanceof Error ? err.message : '加载失败')
      },
    )

    // ---- resize ----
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
  }, [url])

  return (
    <div ref={hostRef} className={className}>
      {status === 'loading' && (
        <div className="grid h-full w-full place-items-center bg-surface/30 text-[11px] text-faint">
          AI 模型加载中…
        </div>
      )}
      {status === 'error' && (
        <div className="grid h-full w-full place-items-center bg-danger/10 text-center text-[11px] text-danger">
          模型加载失败
          {errorMsg && <div className="mt-1 text-faint">{errorMsg}</div>}
        </div>
      )}
    </div>
  )
}
