import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BodyRig } from './skeleton'
import { buildMannequin } from './mannequin'
import { buildRealBody, getCachedBodyTemplate, loadBodyTemplate, type BodyTemplate } from './body'
import { buildGarment } from './garment'
import { createFabricMaterial, mannequinMaterial } from './fabric'
import { buildCap, wearCap } from './accessories'
import type { BodyParams, GarmentSpec } from '../types'

export type PoseName = 'a' | 't' | 'walk' | 'reach'

type PoseMap = Record<string, [number, number, number]>

const ZERO: [number, number, number] = [0, 0, 0]

const POSES: Record<PoseName, PoseMap> = {
  a: {},
  t: {
    upperArmL: [0, 0, 1.19],
    upperArmR: [0, 0, -1.19],
  },
  walk: {
    thighL: [-0.52, 0, 0],
    shinL: [0.38, 0, 0],
    thighR: [0.42, 0, 0],
    shinR: [0.1, 0, 0],
    upperArmL: [0.34, 0, 0.24],
    upperArmR: [-0.34, 0, -0.24],
    foreArmR: [-0.4, 0, 0],
    spine: [0.02, 0.08, 0],
    chest: [0, -0.1, 0],
  },
  reach: {
    upperArmL: [0, 0, 1.55],
    upperArmR: [0, 0, -1.55],
    foreArmL: [0, -0.5, 0.15],
    foreArmR: [0, 0.5, -0.15],
    chest: [-0.06, 0, 0],
  },
}

export class TwinViewer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls
  readonly model = new THREE.Group()

  private rig: BodyRig | null = null
  /** 当前显示的人体：优先写实网格，加载失败/未就绪时退回程序化人台 */
  private body: THREE.SkinnedMesh | null = null
  private bodyToken = 0
  private garments: THREE.SkinnedMesh[] = []
  private cap: THREE.Group | null = null
  private specs: GarmentSpec[] = []
  private poseTargets = new Map<string, THREE.Euler>()
  private clock = new THREE.Clock()
  private raf = 0
  private observer: ResizeObserver | null = null
  private disposed = false
  autoRotate = false

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30)
    this.camera.position.set(0.2, 1.15, 3.6)

    this.scene.add(this.model)
    this.setupLights()
    this.setupEnvironment()
    // 不铺接地面：参考图里的物体是悬浮展示的，落地圆盘会带来硬边和拉长的影子

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.target.set(0, 0.94, 0)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.075
    this.controls.enablePan = false
    this.controls.minDistance = 1.5
    this.controls.maxDistance = 6
    this.controls.minPolarAngle = 0.3
    this.controls.maxPolarAngle = 1.62
    this.controls.update()

    this.observer = new ResizeObserver(() => this.resize())
    if (canvas.parentElement) this.observer.observe(canvas.parentElement)
    this.resize()
    this.start()
  }

  private setupLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcfc7bb, 0.5)
    this.scene.add(hemi)

    const key = new THREE.DirectionalLight(0xfff6ec, 2.4)
    // 主光偏陡：阴影落在脚下而不是拖出去一米，才像棚拍而不是户外
    key.position.set(0.9, 4.8, 1.9)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.left = -1.2
    key.shadow.camera.right = 1.2
    key.shadow.camera.top = 2.4
    key.shadow.camera.bottom = -0.4
    key.shadow.camera.near = 0.5
    key.shadow.camera.far = 10
    key.shadow.bias = -0.0006
    key.shadow.normalBias = 0.02
    key.shadow.radius = 5
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.75)
    fill.position.set(-2.8, 1.8, 1.6)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffffff, 1.1)
    rim.position.set(-0.6, 2.2, -3.2)
    this.scene.add(rim)
  }

  private setupEnvironment() {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer)
      const env = pmrem.fromScene(new RoomEnvironment(), 0.06)
      this.scene.environment = env.texture
      this.scene.environmentIntensity = 0.5
      pmrem.dispose()
    } catch {
      /* 环境贴图失败不影响主渲染 */
    }
  }

  setBody(params: BodyParams) {
    this.clearModel()
    this.rig = new BodyRig(params)
    this.model.add(this.rig.root)

    // 先用程序化人台占位（同步、零等待），写实人体在模板加载完成后替换
    this.body = buildMannequin(this.rig, mannequinMaterial())
    this.body.bind(this.rig.skeleton, new THREE.Matrix4())
    this.model.add(this.body)
    this.upgradeBody()

    this.rebuildGarments()
    this.applyPoseInstant()
  }

  /** 写实人体就绪后替换人台；失败则保持人台，页面不会空白 */
  private upgradeBody() {
    const rig = this.rig
    if (!rig) return
    const token = ++this.bodyToken
    const cached = getCachedBodyTemplate()
    if (cached) {
      this.useRealBody(cached)
      return
    }
    void loadBodyTemplate().then((template) => {
      if (!template || token !== this.bodyToken || this.rig !== rig) return
      this.useRealBody(template)
    })
  }

  private useRealBody(template: BodyTemplate) {
    if (!this.rig) return
    const mesh = buildRealBody(this.rig, template)
    if (this.body) {
      this.model.remove(this.body)
      this.body.geometry.dispose()
    }
    this.body = mesh
    this.model.add(mesh)
  }

  setGarments(specs: GarmentSpec[]) {
    this.specs = specs
    this.rebuildGarments()
  }

  private rebuildGarments() {
    for (const g of this.garments) {
      this.model.remove(g)
      g.geometry.dispose()
    }
    this.garments = []
    if (!this.rig) return
    for (const spec of this.specs) {
      const mesh = buildGarment(this.rig, spec, createFabricMaterial(spec))
      mesh.bind(this.rig.skeleton, new THREE.Matrix4())
      this.garments.push(mesh)
      this.model.add(mesh)
    }
  }

  setCap(opts?: { color?: string; distressed?: boolean }) {
    this.clearCap()
    if (!this.rig) return
    const c = buildCap(opts)
    const head = new THREE.Vector3(0, this.rig.lm.headCenterY, 0)
    wearCap(c, head, this.rig.lm.headR)
    this.cap = c
    this.model.add(c)
  }

  clearCap() {
    if (this.cap) {
      this.model.remove(this.cap)
      this.cap = null
    }
  }

  setPose(name: PoseName) {
    const map = POSES[name] ?? {}
    this.poseTargets.clear()
    for (const [bone, euler] of Object.entries(map)) {
      this.poseTargets.set(bone, new THREE.Euler(euler[0], euler[1], euler[2]))
    }
  }

  private applyPoseInstant() {
    if (!this.rig) return
    for (const bone of this.rig.bones) {
      const t = this.poseTargets.get(bone.name)
      bone.rotation.set(t ? t.x : 0, t ? t.y : 0, t ? t.z : 0)
    }
  }

  private applyPose(dt: number) {
    if (!this.rig) return
    const k = Math.min(1, dt * 9)
    for (const bone of this.rig.bones) {
      const t = this.poseTargets.get(bone.name)
      const tx = t ? t.x : 0
      const ty = t ? t.y : 0
      const tz = t ? t.z : 0
      bone.rotation.x += (tx - bone.rotation.x) * k
      bone.rotation.y += (ty - bone.rotation.y) * k
      bone.rotation.z += (tz - bone.rotation.z) * k
    }
  }

  frameCamera(zoom = 1) {
    if (!this.rig) return
    const h = this.rig.lm.H
    this.controls.target.set(0, h * 0.5, 0)
    this.camera.position.set(0.1, h * 0.57, h * 2.1 * zoom)
    this.controls.update()
  }

  private clearModel() {
    for (const g of this.garments) {
      this.model.remove(g)
      g.geometry.dispose()
    }
    this.garments = []
    if (this.body) {
      this.model.remove(this.body)
      this.body.geometry.dispose()
      this.body = null
    }
    if (this.rig) {
      this.model.remove(this.rig.root)
      this.rig = null
    }
  }

  private resize() {
    const parent = this.canvas.parentElement
    if (!parent) return
    const w = parent.clientWidth
    const h = parent.clientHeight
    if (w === 0 || h === 0) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private start() {
    const loop = () => {
      if (this.disposed) return
      this.raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, this.clock.getDelta())
      this.applyPose(dt)
      if (this.autoRotate) {
        this.model.rotation.y += dt * 0.35
      }
      this.controls.update()
      this.renderer.render(this.scene, this.camera)
    }
    this.raf = requestAnimationFrame(loop)
  }

  /** 导出当前视角的缩略图，用于数字橱窗卡片 */
  snapshot(width = 480, height = 640): string {
    this.renderer.render(this.scene, this.camera)
    const src = this.renderer.domElement
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(src, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', 0.82)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.observer?.disconnect()
    this.clearModel()
    this.controls.dispose()
    this.renderer.dispose()
  }
}
