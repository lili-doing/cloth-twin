import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronLeft,
  RotateCw,
  Share2,
  Heart,
  ShoppingBag,
  Camera,
  Video,
  Box,
  Scan,
} from 'lucide-react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildCap } from '../three/accessories'
import { cn } from '../lib/utils'

/* ---------------- 配色 ---------------- */
const PALETTE = [
  { color: '#8a4a56', name: '酒红做旧', distressed: true },
  { color: '#2c3e50', name: '藏蓝', distressed: false },
  { color: '#1a1a1a', name: '曜黑', distressed: false },
  { color: '#c4a77d', name: '卡其', distressed: false },
  { color: '#f5f0e8', name: '米白', distressed: false },
]

/* ---------------- 角度预设 ----------------
   yaw 为负 → 相机绕到帽子左前方，帽檐朝画面左下（与商品图习惯一致） */
const VIEWS = [
  { id: 'front', label: '正面', yaw: 0, pitch: 0.3 },
  { id: 'q45', label: '前 45°', yaw: -Math.PI / 4, pitch: 0.3 },
  { id: 'side', label: '侧面', yaw: -Math.PI / 2, pitch: 0.22 },
  { id: 'back45', label: '后 45°', yaw: -Math.PI * 0.75, pitch: 0.3 },
  { id: 'back', label: '背面', yaw: Math.PI, pitch: 0.3 },
  { id: 'top', label: '俯视', yaw: -Math.PI / 4, pitch: 1.15 },
]

/** 缩略图：用 SVG 画出该角度下的帽子剪影 */
function ViewThumb({ v, active, onClick }: { v: (typeof VIEWS)[number]; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title={v.label}
      aria-label={`切换到${v.label}视角`}
      className={cn(
        'grid h-[54px] w-[54px] shrink-0 place-items-center rounded-xl border transition-all',
        active ? 'border-ink bg-white shadow-card' : 'border-line bg-white/55 hover:bg-white',
      )}
    >
      <svg viewBox="0 0 48 48" className="h-9 w-9" fill="none">
        {v.id === 'top' ? (
          <>
            <ellipse cx="24" cy="26" rx="15" ry="13" stroke="#8E8A99" strokeWidth="1.6" />
            <path d="M9 26c3 6 9 9 15 9s12-3 15-9" stroke="#8E8A99" strokeWidth="1.6" />
            <path d="M24 13v22" stroke="#C9C5D2" strokeWidth="1.2" strokeDasharray="2 3" />
          </>
        ) : (
          <>
            {/* 帽冠 */}
            <path
              d="M12 30c0-9 5.5-16 12-16s12 7 12 16"
              stroke="#8E8A99"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* 帽檐 */}
            <path
              d={
                v.id === 'side'
                  ? 'M22 30c6 0 12 3 14 7-3 2-9 2-14 0z'
                  : v.id === 'back'
                    ? 'M12 30h24c0 3-3 5-12 5s-12-2-12-5z'
                    : 'M12 30c0 3 5 5 12 5s12-2 12-5z'
              }
              stroke="#8E8A99"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            {/* 接缝暗示 */}
            {v.id !== 'back' && (
              <path d="M24 14v16" stroke="#C9C5D2" strokeWidth="1.1" strokeDasharray="2 2.5" />
            )}
          </>
        )}
      </svg>
    </button>
  )
}

export default function CapView() {
  const navigate = useNavigate()
  const hostRef = useRef<HTMLDivElement>(null)
  const capRef = useRef<THREE.Group | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const camRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rafRef = useRef(0)
  const spinRef = useRef(false)

  const [spin, setSpin] = useState(false)
  const [view, setView] = useState('q45')
  const [active, setActive] = useState(0)
  const [liked, setLiked] = useState(false)

  spinRef.current = spin

  /* ---------------- 场景初始化 ---------------- */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const w = host.clientWidth
    const h = host.clientHeight

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#f6f6f8')

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.01, 10)
    camera.position.set(0.26, 0.17, 0.85)
    camRef.current = camera

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(w, h)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.82
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.42
    pmrem.dispose()

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.09
    controls.minDistance = 0.42
    controls.maxDistance = 1.5
    controls.target.set(0, 0.035, 0)
    controls.update()
    controlsRef.current = controls

    // 主光：偏陡，阴影落在帽下
    // 强度要压住：ACES 会把高光往白推，灯一强 #8a4a56 就被洗成粉色
    const key = new THREE.DirectionalLight('#fff6e8', 1.35)
    key.position.set(0.55, 1.1, 0.7)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.camera.near = 0.1
    key.shadow.camera.far = 3
    key.shadow.bias = -0.0012
    key.shadow.radius = 4
    scene.add(key)

    const fill = new THREE.DirectionalLight('#e9ecff', 0.32)
    fill.position.set(-0.6, 0.35, -0.35)
    scene.add(fill)

    const rim = new THREE.SpotLight('#ffffff', 0.85, 3, Math.PI / 5, 0.6, 1)
    rim.position.set(-0.25, 0.75, -0.55)
    rim.target.position.set(0, 0, 0)
    scene.add(rim)
    scene.add(rim.target)

    // 接地阴影
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 3),
      new THREE.ShadowMaterial({ opacity: 0.09 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.052
    ground.receiveShadow = true
    scene.add(ground)

    // 帽子
    const p = PALETTE[0]
    const cap = buildCap({ color: p.color, distressed: p.distressed })
    cap.scale.setScalar(1.25)
    cap.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    scene.add(cap)
    capRef.current = cap

    let last = performance.now()
    const animate = (t: number) => {
      rafRef.current = requestAnimationFrame(animate)
      const dt = Math.min((t - last) / 1000, 0.05)
      last = t
      // 用 ref 读当前帽子：换色会替换 capRef.current，闭包捕获会转错对象
      const live = capRef.current
      if (spinRef.current && live) live.rotation.y += dt * 0.55
      controls.update()
      renderer.render(scene, camera)
    }
    rafRef.current = requestAnimationFrame(animate)

    const ro = new ResizeObserver(() => {
      const cw = host.clientWidth
      const ch = host.clientHeight
      camera.aspect = cw / ch
      camera.updateProjectionMatrix()
      renderer.setSize(cw, ch)
    })
    ro.observe(host)

    return () => {
      cancelAnimationFrame(rafRef.current)
      ro.disconnect()
      controls.dispose()
      renderer.dispose()
      host.removeChild(renderer.domElement)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ---------------- 角度切换：绕着帽子转相机 ---------------- */
  useEffect(() => {
    const cam = camRef.current
    const ctl = controlsRef.current
    const cap = capRef.current
    if (!cam || !ctl) return
    const v = VIEWS.find((x) => x.id === view)
    if (!v) return

    // 只动相机，不转帽子：两者一起转的话看不出角度变化
    if (cap) cap.rotation.y = 0
    const dist = 0.85
    const cp = Math.cos(v.pitch)
    cam.position.set(
      Math.sin(v.yaw) * dist * cp,
      0.04 + Math.sin(v.pitch) * dist,
      Math.cos(v.yaw) * dist * cp,
    )
    ctl.update()
  }, [view])

  /* ---------------- 换色：重建帽子 ---------------- */
  useEffect(() => {
    const cap = capRef.current
    if (!cap) return
    const p = PALETTE[active]
    const next = buildCap({ color: p.color, distressed: p.distressed })
    next.position.copy(cap.position)
    next.rotation.copy(cap.rotation)
    next.scale.copy(cap.scale)
    next.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    cap.parent?.add(next)
    cap.parent?.remove(cap)
    capRef.current = next
  }, [active])

  const current = PALETTE[active]

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-[#f6f6f8]">
      {/* ---- 顶部导航 ---- */}
      <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),14px)]">
        <button
          onClick={() => navigate(-1)}
          className="grid h-10 w-10 place-items-center rounded-full text-ink"
        >
          <ChevronLeft size={22} />
        </button>
        <div className="flex items-center gap-1.5 rounded-full bg-white/70 px-3.5 py-1.5 backdrop-blur-md">
          <span className="grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-ink text-[8px] font-bold text-white">
            3D
          </span>
          <span className="text-[13px] font-medium text-ink">3D 空间</span>
        </div>
        <button className="grid h-10 w-10 place-items-center rounded-full text-ink">
          <Share2 size={19} />
        </button>
      </div>

      {/* ---- 3D 舞台 ---- */}
      <div ref={hostRef} className="absolute inset-0" />

      {/* ---- 水印 ---- */}
      <div className="pointer-events-none absolute inset-x-0 top-[16%] text-center text-[64px] font-black tracking-[0.18em] text-black/[0.035] select-none">
        CLOTH
      </div>

      {/* ---- 右侧竖排：AR / 3D 对比 ---- */}
      <div className="absolute right-4 top-[22%] z-20 flex flex-col items-center gap-3">
        <button className="flex flex-col items-center gap-1 text-ink">
          <Scan size={22} />
          <span className="text-[9px]">AR</span>
        </button>
        <button className="flex flex-col items-center gap-1 text-ink">
          <Box size={22} />
          <span className="text-[9px]">3D 对比</span>
        </button>
      </div>

      {/* ---- 左侧竖排：配色 ---- */}
      <div className="absolute left-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2.5">
        {PALETTE.map((p, i) => (
          <button
            key={p.color}
            onClick={() => setActive(i)}
            className={cn(
              'h-6 w-6 rounded-full border-2 transition-all',
              active === i ? 'border-ink scale-110' : 'border-white/80 shadow-sm',
            )}
            style={{ background: p.color }}
            title={p.name}
          />
        ))}
      </div>

      {/* ---- 自转开关 ---- */}
      <button
        onClick={() => setSpin((v) => !v)}
        className={cn(
          'absolute right-4 top-[38%] z-20 grid h-10 w-10 place-items-center rounded-full backdrop-blur-md transition-colors',
          spin ? 'bg-ink text-white' : 'bg-white/70 text-ink',
        )}
      >
        <RotateCw size={16} className={spin ? 'animate-[spin_6s_linear_infinite]' : ''} />
      </button>

      {/* ---- 文案层 ---- */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[168px] z-20 text-center">
        <p className="text-[12px] font-medium tracking-[0.22em] text-ink/45">CLOTHTWIN</p>
        <p className="mt-1 text-[15px] font-semibold tracking-tight text-ink">
          水洗做旧棉质棒球帽
        </p>
        <p className="mt-0.5 text-[11px] text-ink/40">
          {current.name} · 6 片式硬顶 · 可调节后扣
        </p>
      </div>

      {/* ---- 角度缩略图 ---- */}
      <div className="absolute inset-x-0 bottom-[92px] z-20">
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto px-5 pb-1">
          {VIEWS.map((v) => (
            <ViewThumb key={v.id} v={v} active={view === v.id} onClick={() => setView(v.id)} />
          ))}
        </div>
      </div>

      {/* ---- 底部操作栏 ---- */}
      <div className="absolute inset-x-0 bottom-0 z-30 flex items-center justify-around bg-white/85 px-4 pb-[max(env(safe-area-inset-bottom),10px)] pt-3 backdrop-blur-xl">
        <button
          onClick={() => setLiked((v) => !v)}
          className="flex flex-col items-center gap-0.5 text-[10px]"
        >
          <Heart size={21} className={cn(liked ? 'fill-danger text-danger' : 'text-ink')} />
          <span className={liked ? 'text-danger' : 'text-muted'}>想要</span>
        </button>
        <button className="flex flex-col items-center gap-0.5 text-[10px] text-muted">
          <Camera size={21} className="text-ink" />
          <span>截屏</span>
        </button>
        <button className="flex flex-col items-center gap-0.5 text-[10px] text-muted">
          <Video size={21} className="text-ink" />
          <span>录屏</span>
        </button>
        <button className="grid h-14 w-14 place-items-center rounded-full bg-accent text-white shadow-float">
          <ShoppingBag size={22} />
        </button>
      </div>
    </div>
  )
}
