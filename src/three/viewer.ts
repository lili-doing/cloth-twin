import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BodyRig } from './skeleton'
import { buildMannequin } from './mannequin'
import { buildRealBody, getCachedBodyTemplate, loadBodyTemplate, type BodyTemplate } from './body'
import { templateAnchors } from './avatar'
import { buildGarment } from './garment'
import { createFabricMaterial, mannequinMaterial } from './fabric'
import { buildCap, disposeCap, measureHeadFit, wearCap, type HeadFit } from './accessories'
import { baseWearSpecs } from './basewear'
import { ClothSim, type PhysicsMode } from './cloth'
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
  /** 帽子的原始参数，用于换身材后重建 */
  private capOpts: { color?: string; distressed?: boolean } | null = null
  /** 头骨骨骼：帽子挂在这上面，摆姿势时跟着头转 */
  private headBone: THREE.Bone | null = null
  /** 头发网格：戴帽子时把帽带以上的部分裁掉，否则发型会从帽冠里穿出来 */
  private hairMesh: THREE.Mesh | null = null
  private capClipOn = false
  /** 帽带高度（模型空间 y），头发裁剪面就落在这里 */
  private capBandY = 0
  private readonly clipLocal = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)
  private readonly clipWorld = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)
  private garmentSpecs: GarmentSpec[] = []
  /** 用户选的外衣 */
  private specs: GarmentSpec[] = []
  /** 贴身基础衣物：常驻，不参与布料模拟，也不受"全部脱下"影响 */
  private baseSpecs: GarmentSpec[] = []
  private baseMeshes: THREE.SkinnedMesh[] = []
  private sims: ClothSim[] = []
  private physics: PhysicsMode = 'hem'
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
    // 戴帽子时要用裁剪面切掉头发上半部分，必须开局部裁剪
    this.renderer.localClippingEnabled = true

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
    // 有模板就按实测比例建骨架：人物的腿长、腰线、头身比都以资产为准，
    // 衣服跟着骨架走。没有模板（首屏第一次）才退回平均人假设。
    const sex = params.sex ?? 'female'
    const cached = getCachedBodyTemplate(sex)
    this.rig = new BodyRig(params, cached ? templateAnchors(cached) : null)
    this.model.add(this.rig.root)

    // 先用程序化人台占位（同步、零等待），写实人体在模板加载完成后替换
    this.body = buildMannequin(this.rig, mannequinMaterial())
    this.body.bind(this.rig.skeleton, new THREE.Matrix4())
    this.model.add(this.body)
    this.upgradeBody()

    // 打底衣物跟着身材走：换性别/改围度都要按新截面重建
    this.baseSpecs = baseWearSpecs(params, params.sex ?? 'female')
    this.rebuildGarments()
    // 换身材后按新头围把帽子重新戴上
    if (this.capOpts) this.setCap(this.capOpts)
    this.applyPoseInstant()
  }

  /** 写实人体就绪后替换人台；失败则保持人台，页面不会空白 */
  private upgradeBody() {
    const rig = this.rig
    if (!rig) return
    const token = ++this.bodyToken
    const sex = rig.params.sex ?? 'female'
    const cached = getCachedBodyTemplate(sex)
    if (cached) {
      this.useRealBody(cached)
      return
    }
    void loadBodyTemplate(sex).then((template) => {
      if (!template || token !== this.bodyToken || this.rig !== rig) return
      // 模板刚拿到时，骨架用的还是平均人比例。这里按资产比例重建一遍，
      // 否则人体会被拉伸成"腿短头大"。第二次进 setBody 时缓存已就绪，直接走 useRealBody。
      this.setBody(rig.params)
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
    this.hairMesh = (mesh.children.find((c) => c.name === 'hair') as THREE.Mesh | undefined) ?? null
    this.model.add(mesh)
    // 写实人体的头比人台大一圈，换完之后帽子必须重新量、重新戴
    this.placeCap()
  }

  setGarments(specs: GarmentSpec[]) {
    this.specs = specs
    this.rebuildGarments()
  }

  /** 贴身基础衣物（白短袖/白背心 + 黑短裤），跟随身材重建 */
  setBaseWear(specs: GarmentSpec[]) {
    this.baseSpecs = specs
    this.rebuildBaseWear()
  }

  private rebuildBaseWear() {
    for (const m of this.baseMeshes) {
      this.model.remove(m)
      m.geometry.dispose()
    }
    this.baseMeshes = []
    if (!this.rig) return
    for (const spec of this.baseSpecs) {
      for (const mesh of buildGarment(this.rig, spec, createFabricMaterial(spec))) {
        mesh.bind(this.rig.skeleton, new THREE.Matrix4())
        // 打底衣贴身，永远画在身体外侧一点，避免和皮肤 z-fighting
        mesh.renderOrder = 1
        this.baseMeshes.push(mesh)
        this.model.add(mesh)
      }
    }
  }

  private rebuildGarments() {
    for (const g of this.garments) {
      this.model.remove(g)
      g.geometry.dispose()
    }
    this.garments = []
    this.garmentSpecs = []
    if (!this.rig) return
    this.rebuildBaseWear()
    for (const spec of this.specs) {
      const meshes = buildGarment(this.rig, spec, createFabricMaterial(spec))
      for (const mesh of meshes) {
        mesh.bind(this.rig.skeleton, new THREE.Matrix4())
        this.garments.push(mesh)
        this.garmentSpecs.push(spec)
        this.model.add(mesh)
      }
    }
    this.rebuildCloth()
  }

  /** 布料物理模式：off 关闭 / hem 下摆轻摆 / full 全物理模拟 */
  setPhysics(mode: PhysicsMode) {
    if (this.physics === mode) return
    this.physics = mode
    this.rebuildCloth()
  }

  getPhysics(): PhysicsMode {
    return this.physics
  }

  private rebuildCloth() {
    for (const s of this.sims) s.dispose()
    this.sims = []
    if (!this.rig || this.physics === 'off') return
    for (const [i, g] of this.garments.entries()) {
      const spec = this.garmentSpecs[i]
      if (!spec) continue
      this.sims.push(new ClothSim(g, this.model, this.rig, this.physics, spec.material))
    }
  }

  setCap(opts?: { color?: string; distressed?: boolean }) {
    // 记住参数：改身材会重建整个模型，帽子需要按新头围重新戴上
    this.capOpts = opts ?? {}
    this.removeCapMesh()
    if (!this.rig) return
    this.cap = buildCap(this.capOpts)
    this.placeCap()
  }

  clearCap() {
    this.capOpts = null
    this.removeCapMesh()
  }

  /**
   * 把帽子按实测头型套上去，并挂到头骨上。
   *
   * 挂在头骨（而不是 this.model）有两个好处：摆姿势时帽子跟着头转；
   * 头骨静止时朝向与世界轴一致，所以局部偏移就是「模型空间位置 - 头骨原点」。
   */
  private placeCap() {
    const cap = this.cap
    const rig = this.rig
    if (!cap || !rig) return

    const fit = this.headFit()
    wearCap(cap, fit)

    const idx = rig.boneIndex.get('head')
    this.headBone = idx === undefined ? null : rig.bones[idx]
    if (this.headBone) {
      cap.position.sub(new THREE.Vector3(0, rig.lm.headCenterY, 0))
      if (cap.parent !== this.headBone) this.headBone.add(cap)
    } else if (cap.parent !== this.model) {
      this.model.add(cap)
    }

    // 帽带以下 8mm 处切掉头发：剪口藏在帽檐里，下面自然露出鬓角和发尾
    this.capBandY = fit.center.y - 0.008
    this.syncCapClip()
  }

  /** 头部椭球：优先实测网格，测不到就退回骨架的假设值 */
  private headFit(): HeadFit {
    const lm = this.rig!.lm
    const fallback: HeadFit = {
      center: new THREE.Vector3(0, lm.headCenterY, 0),
      halfWidth: lm.headR,
      halfDepth: lm.headR * 1.12,
      topY: lm.headCenterY + lm.headR * 1.15,
    }
    if (!this.body) return fallback
    return measureHeadFit(this.body.geometry, lm.H, fallback)
  }

  /**
   * 戴帽子时把头发沿水平面裁掉上半部分。
   *
   * 发型（这里是一顶及肩的 bob）体积比头骨大得多，帽冠是半球、
   * 发顶却是平的，无论把帽子放多大都会从顶部穿出来——真实世界靠压头发解决，
   * 这里用裁剪面做同样的事：帽带以上不画。
   */
  private syncCapClip() {
    const hair = this.hairMesh
    if (!hair) return
    const mat = hair.material as THREE.Material

    if (!this.cap || !this.headBone) {
      if (this.capClipOn) {
        mat.clippingPlanes = null
        mat.needsUpdate = true
        this.capClipOn = false
      }
      return
    }

    // 头骨静止时朝向与世界轴一致，局部平面就是 y = capBandY - headCenterY
    this.clipLocal.constant = this.capBandY - this.rig!.lm.headCenterY
    this.headBone.updateWorldMatrix(true, false)
    this.clipWorld.copy(this.clipLocal).applyMatrix4(this.headBone.matrixWorld)

    if (!this.capClipOn) {
      mat.clippingPlanes = [this.clipWorld]
      mat.needsUpdate = true
      this.capClipOn = true
    }
  }

  private removeCapMesh() {
    if (!this.cap) return
    this.cap.parent?.remove(this.cap)
    disposeCap(this.cap)
    this.cap = null
    this.syncCapClip()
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
    for (const s of this.sims) s.dispose()
    this.sims = []
    for (const g of this.garments) {
      this.model.remove(g)
      g.geometry.dispose()
    }
    this.garments = []
    this.garmentSpecs = []
    for (const m of this.baseMeshes) {
      this.model.remove(m)
      m.geometry.dispose()
    }
    this.baseMeshes = []
    this.removeCapMesh()
    this.hairMesh = null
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
      // 裁剪面要跟着头骨走，否则一转头头发就从切口里冒出来
      if (this.capClipOn) this.syncCapClip()
      if (this.autoRotate) {
        this.model.rotation.y += dt * 0.35
      }
      for (const sim of this.sims) sim.update(dt)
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
