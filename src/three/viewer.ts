import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BodyRig } from './skeleton'
import { buildMannequin } from './mannequin'
import { buildRealBody, getCachedBodyTemplate, loadBodyTemplate, type BodyTemplate } from './body'
import { templateAnchors } from './avatar'
import { buildGarment, FABRIC_CLEARANCE, girthScale, isCoatTryOnTemplate, isTop, LAYER_GAP } from './garment'
import { buildPhotoGirthTexture, createFabricMaterial, mannequinMaterial } from './fabric'
import { buildCap, disposeCap, measureHeadFit, wearCap, type HeadFit } from './accessories'
import { baseWearSpecs } from './basewear'
import { BASE_FLUTTER, ClothSim, type PhysicsMode } from './cloth'
import { proxyGlbUrl } from '../lib/glb'
import { bindRiggedAiGarment, RIGGED_MODELS } from './riggedGarment'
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

/**
 * 图案按厘米折算所需的衣物尺寸。
 *
 * UV 是"绕一圈 / 贯穿全长"的参数化坐标，所以横向重复次数必须按实际周长算：
 * 上衣用档案胸围，裙装用腰围到下摆的均值，裤装的横向 UV 是单条裤腿一圈、
 * 取腿围 58cm 左右。
 */
function fabricDims(spec: GarmentSpec) {
  const girthCm =
    spec.category === 'pants' || spec.category === 'shorts'
      ? 58
      : spec.category === 'skirt' || spec.category === 'dress'
        ? (spec.waist + spec.hem) / 2
        : spec.chest
  return { girthCm, lengthCm: spec.length }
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
  /** 人体躯干逐高度带的前后表面（世界 z），AI 上衣按它撑深度；换身材/换人体时清空 */
  private depthCache: {
    y0: number
    dy: number
    bands: number
    front: Float32Array
    back: Float32Array
  } | null = null
  private garments: THREE.SkinnedMesh[] = []
  /** 路径 B：已加载好的照片贴图缓存（photoTextureUrl → girthTexture） */
  private photoTexCache = new Map<string, THREE.Texture>()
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
  /** 用户当前穿在身上的（外衣 + 基础服饰，按调用方传进来的顺序） */
  private specs: GarmentSpec[] = []
  /**
   * aiGlb：GLB 场景缓存（url → 原始 scene，挂载时 clone）。
   * clone 共享 geometry/material，重建衣物时绝不 dispose 它们，
   * 只在 viewer.dispose() 时随缓存一起释放。
   */
  private gltfCache = new Map<string, Promise<THREE.Group | null>>()
  /** 本轮重建中 aiGlb 衣物的挂载点；异步加载完成后回填模型 */
  private aiGroups = new Set<THREE.Group>()
  /** 加载失败的 aiGlb URL：之后按参数化网格回退 */
  private aiFailed = new Set<string>()
  /** 调用方没传基础服饰时是否自动补一套。试穿页关掉，其余页面保持默认 */
  private autoBaseWear = true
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
    // 原先 ACES 会把中深色压暗、把饱和色往灰白拉：藏青 #31405A 渲染成近黑，
    // 驼色 #B8A88A 渲染成灰棕。Neutral（Khronos PBR Neutral）在保持色相与
    // 饱和度的前提下只压高光，衣服颜色才和档案色对得上。
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0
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
    // 半球光抬高一档：Neutral 色调映射不再像 ACES 那样自动提亮中间调，
    // 靠环境光把深色面料（藏青、墨绿）从"近黑"拉回到档案色
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcfc7bb, 0.72)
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
      this.scene.environmentIntensity = 0.62
      pmrem.dispose()
    } catch {
      /* 环境贴图失败不影响主渲染 */
    }
  }

  setBody(params: BodyParams) {
    this.clearModel()
    this.depthCache = null
    // 有模板就按实测比例建骨架：人物的腿长、腰线、头身比都以资产为准，
    // 衣服跟着骨架走。没有模板（首屏第一次）才退回平均人假设。
    const cached = getCachedBodyTemplate()
    this.rig = new BodyRig(params, cached ? templateAnchors(cached) : null)
    this.model.add(this.rig.root)

    // 先用程序化人台占位（同步、零等待），写实人体在模板加载完成后替换
    this.body = buildMannequin(this.rig, mannequinMaterial())
    this.body.bind(this.rig.skeleton, new THREE.Matrix4())
    this.model.add(this.body)
    this.upgradeBody()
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
    const cached = getCachedBodyTemplate()
    if (cached) {
      this.useRealBody(cached)
      return
    }
    void loadBodyTemplate().then((template) => {
      if (!template || token !== this.bodyToken || this.rig !== rig) return
      // 模板刚拿到时，骨架用的还是平均人比例。这里按资产比例重建一遍，
      // 否则人体会被拉伸成"腿短头大"。第二次进 setBody 时缓存已就绪，直接走 useRealBody。
      this.setBody(rig.params)
    })
  }

  private useRealBody(template: BodyTemplate) {
    if (!this.rig) return
    const mesh = buildRealBody(this.rig, template)
    this.depthCache = null
    if (this.body) {
      this.model.remove(this.body)
      this.body.geometry.dispose()
    }
    this.body = mesh
    this.hairMesh = (mesh.children.find((c) => c.name === 'hair') as THREE.Mesh | undefined) ?? null
    this.model.add(mesh)
    this.applyEyeTexture()
    // 写实人体的头比人台大一圈，换完之后帽子必须重新量、重新戴
    this.placeCap()
  }

  /**
   * 眼球贴图换成「白色眼白 + 深棕虹膜 + 黑色瞳孔」版（眉毛已画在 body-skin 贴图上）。
   * 资产自带眼睛是灰绿色虹膜，用户要求白眼球、深棕虹膜、黑瞳孔。眼睛是独立
   * eyes 子网格，只换它的 map，不动皮肤贴图与骨架。flipY=false 与 GLB 内嵌
   * 纹理保持一致，否则虹膜会上下颠倒。
   *
   * 贴图由 scripts/paint-eye.mjs 生成：虹膜半径 50px、瞳孔半径 18px，
   * 圆心按渲染实测放在 (256,242)——眼睛贴图 v 方向与 body 相反，圆心必须偏上，
   * 瞳孔才会落在可见眼裂中央（cy=256 时瞳孔被上眼睑切掉）。
   */
  private applyEyeTexture() {
    const eyes = this.body?.children.find((c) => c.name === 'eyes') as THREE.Mesh | undefined
    if (!eyes) return
    const base = import.meta.env.BASE_URL || '/'
    new THREE.TextureLoader().load(`${base}models/eye-iris.png`, (tex) => {
      if (!eyes.parent) return
      tex.colorSpace = THREE.SRGBColorSpace
      tex.flipY = false
      tex.anisotropy = 4
      const mat = (Array.isArray(eyes.material) ? eyes.material[0] : eyes.material) as THREE.MeshStandardMaterial
      if (mat) {
        mat.map = tex
        mat.needsUpdate = true
      }
    })
  }

  setGarments(specs: GarmentSpec[]) {
    this.specs = specs
    this.rebuildGarments()
  }

  /**
   * 一件基础服饰都没传时，是否自动补一套默认的。
   * 试穿页要关掉：用户"全部脱下"之后应该只剩内衣。
   */
  setAutoBaseWear(on: boolean) {
    if (this.autoBaseWear === on) return
    this.autoBaseWear = on
    this.rebuildGarments()
  }

  private rebuildGarments() {
    for (const g of this.garments) {
      this.model.remove(g)
      g.geometry.dispose()
    }
    this.garments = []
    this.garmentSpecs = []
    // aiGlb 挂载点也一并撤下。缓存里的 geometry 是共享的不能 dispose，
    // 只释放 wrapFlatAiGarment 克隆出来做变形的那些。
    for (const grp of this.aiGroups) {
      grp.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh && m.geometry?.userData.aiClone) m.geometry.dispose()
      })
      this.model.remove(grp)
    }
    this.aiGroups.clear()
    if (!this.rig) return

    const list = this.effectiveSpecs()
    // 平铺 AI 外套缺少可靠肩盖和闭合袖筒。试穿时用带完整肩袖结构的程序化
    // 外套作为中间模板，并复用原衣照片纹理；衣橱详情仍独立展示原始 GLB。
    // aiGlb 上衣在身上时把内衣 bra 一并藏掉：AI 领口（V 领/大圆领）直接对着
    // 皮肤，bra 从领口探出来是一块边缘锐利的白补丁，比露出皮肤难看得多。
    // briefs 保留——下装无论怎么穿都需要它兜底。
    const hideBra = list.some((s) => !!s.aiModelUrl && isTop(s.category))
    const bra = this.body?.children.find((c) => c.name === 'underwear-bra')
    if (bra) bra.visible = !hideBra
    const bottomLike = (s: GarmentSpec) =>
      s.category === 'pants' || s.category === 'shorts' || s.category === 'skirt'
    const tierOf = (s: GarmentSpec) => (s.isBase ? 0 : 2) + (bottomLike(s) ? 0 : 1)
    const lm = this.rig.lm
    const refR = Math.min(this.rig.radiusAt(lm.waistY).rz, this.rig.radiusAt(lm.chestY).rz)
    const ordered = [...list].sort(
      (a, b) => tierOf(a) - tierOf(b) || girthScale(this.rig!, a) - girthScale(this.rig!, b),
    )
    const outsetOf = new Map<GarmentSpec, number>()
    let prevSurface = -Infinity
    for (const spec of ordered) {
      if (spec.aiModelUrl && !isCoatTryOnTemplate(spec) && !this.aiFailed.has(spec.aiModelUrl)) continue
      const baseR = girthScale(this.rig, spec) * refR
      const outset =
        prevSurface === -Infinity
          ? 0
          : Math.max(0, prevSurface + LAYER_GAP - baseR - FABRIC_CLEARANCE)
      outsetOf.set(spec, outset)
      prevSurface = baseR + FABRIC_CLEARANCE + outset
    }

    // 路径 B：给有照片纹理的衣物挂上缓存好的 girthTexture
    // photoTexCache 的 key 是 photoTextureUrl（字符串），不是 spec 对象，避免每次重建 key 失效
    const texByUrl = this.photoTexCache

    for (const spec of list) {
      // aiGlb：不建参数化网格，直接挂 AI 写实 GLB（异步加载，失败回退参数化）
      if (spec.aiModelUrl && !isCoatTryOnTemplate(spec) && !this.aiFailed.has(spec.aiModelUrl)) {
        const group = new THREE.Group()
        group.name = 'aiGlb'
        this.model.add(group)
        this.aiGroups.add(group)
        void this.attachAiGarment(group, spec.aiModelUrl, spec)
        continue
      }
      const outset = outsetOf.get(spec) ?? 0
      const photoTex = spec.photoTextureUrl ? texByUrl.get(spec.photoTextureUrl) ?? null : null
      const meshes = buildGarment(
        this.rig,
        spec,
        createFabricMaterial(spec, fabricDims(spec), photoTex),
        outset,
      )
      for (const mesh of meshes) {
        mesh.bind(this.rig.skeleton, new THREE.Matrix4())
        this.garments.push(mesh)
        this.garmentSpecs.push(spec)
        this.model.add(mesh)
      }
    }
    this.rebuildCloth()

    // 路径 B：后台异步加载照片贴图，加载完立即重建（不用等下一次 setGarments）。
    // aiGlb 衣物整件由 GLB 呈现，不再需要照片贴图。
    void this.ensurePhotoTextures(list).then((ready) => {
      if (ready) this.rebuildGarments()
    })
  }

  /** aiGlb：加载并缓存 GLB，返回原始 scene（调用方 clone 使用）；失败返回 null */
  private loadAiScene(url: string): Promise<THREE.Group | null> {
    let p = this.gltfCache.get(url)
    if (!p) {
      p = new Promise((resolve) => {
        new GLTFLoader().load(
          proxyGlbUrl(url),
          (gltf) => resolve(gltf.scene),
          undefined,
          () => resolve(null),
        )
      })
      this.gltfCache.set(url, p)
    }
    return p
  }

  private async attachAiGarment(group: THREE.Group, url: string, spec: GarmentSpec) {
    // 原 GLB 立体版型 + 蒙皮：保留 AI 模型本来的 3D 褶皱/材质/纹理，
    // 只把顶点绑到 19 骨骨架，袖子随胳膊、裤腿随腿动。失败才回退静态 GLB。
    const riggedUrl = RIGGED_MODELS[url]
    if (riggedUrl) {
      const riggedScene = await this.loadAiScene(riggedUrl)
      if (riggedScene && this.aiGroups.has(group) && !this.disposed && this.rig) {
        const inst = riggedScene.clone(true)
        const isBottom = spec.category === 'pants' || spec.category === 'shorts' || spec.category === 'skirt'
        // 离线已经把顶点摆到归一化人体空间；这里只补原路径那条"髋带径向兜底"，
        // 其余几何一字不动 —— 于是形状与用户认可的原始静态 GLB 逐点一致。
        inst.scale.setScalar(this.rig.lm.H)
        this.clampAiGarmentToBody(inst, isBottom)
        this.model.updateMatrixWorld(true)
        const rigged = bindRiggedAiGarment(inst, this.rig, this.model.matrixWorld)
        if (rigged) {
          group.add(rigged)
          return
        }
      }
    }
    const scene = await this.loadAiScene(url)
    if (!scene) {
      // 加载失败：记入失败名单并按参数化重建，保证身上一定有衣服
      this.aiFailed.add(url)
      if (this.aiGroups.has(group) && !this.disposed) this.rebuildGarments()
      return
    }
    if (!this.aiGroups.has(group) || this.disposed || !this.rig) return
    const inst = scene.clone(true)
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) mesh.castShadow = true
    })
    this.fitAiGarment(inst, spec)
    group.add(inst)
  }

  /**
   * aiGlb 上身对齐。
   *
   * AI 生成的衣物 GLB 是"裸衣服"：直立（Y 向上）、下摆落在 y=0、无骨骼、
   * 比例与档案尺寸无关。对齐分三步：
   *   1. 纵向按档案衣长（spec.length）缩放，顶边锚在肩线（下装锚在腰线）
   *   2. 围度在胸线/臀线对应的横截带里实测模型宽深，不够包住人体就放大——
   *      只放大不缩小，宽松是版型的一部分；AI 重建普遍偏瘦，不放大必然穿模
   *   3. 水平居中到人体中轴
   */
  private fitAiGarment(inst: THREE.Object3D, spec: GarmentSpec) {
    const rig = this.rig!
    const lm = rig.lm
    inst.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(inst)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    if (size.y < 1e-4) return

    const isBottom = spec.category === 'pants' || spec.category === 'shorts' || spec.category === 'skirt'
    const anchorY = isBottom ? lm.waistY + 0.01 * lm.H : lm.shoulderY
    const desired = Math.max(spec.length / 100, 0.15)
    const sy = desired / size.y

    // 平铺检测：上装整件的最大深宽比 < 0.17 视为"平铺照片型"重建
    // （正常 ghost-mannequin 上装在 0.3+，平铺外套只有 0.15 左右）。
    // 这类模型直接套在身上就是一块平板悬在身前——改走柱面环绕"卷"上去。
    const topLike = isTop(spec.category)
    if (topLike) {
      let maxD = 0
      for (let f = 0.15; f <= 0.9; f += 0.15) {
        const m = this.measureAiSlab(inst, box.min.y + f * size.y, Math.max(0.025 * size.y, 0.01))
        maxD = Math.max(maxD, m.d)
      }
      if (maxD < 0.17 * size.y) {
        this.wrapFlatAiGarment(inst, spec, box, center, anchorY, desired)
        return
      }
    }

    // 围度参照高度：上装取胸线，下装取臀线；换算成"距模型顶边的比例"
    const zoneY = isBottom ? lm.hipY : lm.chestY
    const fracTop = Math.min(0.75, Math.max(0, (anchorY - zoneY) / desired))
    const slabCenter = box.max.y - fracTop * size.y
    const slabHalf = Math.max(0.025 * size.y, 0.01)
    const g = this.measureAiSlab(inst, slabCenter, slabHalf)
    // 下装贴身要求更高，留更大余量；上限防止 AI 模型过扁时横纵向拉伸失真
    const margin = isBottom ? 1.08 : 1.05
    const cap = isBottom ? 1.6 : 2.0
    const targetW = rig.radiusAt(zoneY).rx * 2 * margin
    const targetD = rig.radiusAt(zoneY).rz * 2 * margin
    const sx = g.w > 1e-4 ? Math.min(cap, Math.max(1, targetW / g.w)) : 1
    const sz = g.d > 1e-4 ? Math.min(cap, Math.max(1, targetD / g.d)) : 1

    inst.scale.set(sx, sy, sz)
    inst.position.set(-center.x * sx, anchorY - box.max.y * sy, -center.z * sz)
    // 单 slab 缩放只在胸/臀线量了一次，腰线、下摆等高度的人体半径不同，
    // 倍率不足以处处包住人体 → 局部穿模。逐顶点把埋进人体的点沿径向外推；
    // 只推 r < 人体截面+4mm 的顶点，袖片/下摆天然在体外不受影响。
    this.clampAiGarmentToBody(inst, isBottom)
  }

  /**
   * 逐顶点径向 clamp：把仍走 aiGlb 静态网格的衣物（无完整参数、没被
   * 仍走静态 GLB 的衣物上埋进人体的顶点沿中轴外推到 radiusAtTheta
   * + FABRIC_CLEARANCE。与 buildGarment 同一条截面基线（MODELING_SPEC.md）。
   *
   * 只动高度带内且 r < need 的顶点；袖片/下摆天然在体外，不受影响。
   * 下装只覆盖髋到腰（含后侧 θ=π），分腿点以下不碰——那里的 radiusAtTheta
   * 是两腿凸包，按它推会把裤腿撑成一根圆筒。
   */
  private clampAiGarmentToBody(inst: THREE.Object3D, isBottom: boolean) {
    const rig = this.rig!
    const lm = rig.lm
    const yLo = isBottom ? lm.crotchY - 0.08 : lm.hipY - 0.02
    const yHi = isBottom ? lm.waistY + 0.05 : lm.shoulderY + 0.02
    inst.updateMatrixWorld(true)
    const v = new THREE.Vector3()
    const inv = new THREE.Matrix4()
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      // 缓存里的 geometry 是共享的，变形只作用于这一份实例
      const geo = mesh.geometry.clone()
      inv.copy(mesh.matrixWorld).invert()
      const pos = geo.attributes.position as THREE.BufferAttribute
      let touched = false
      for (let i = 0; i < pos.count; i++) {
        // 世界坐标（mesh.matrixWorld 已含 inst 的 scale/position）
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        const y = v.y
        if (y < yLo || y > yHi) continue
        const x = v.x
        const z = v.z
        const r = Math.hypot(x, z)
        // 中缝/裆尖的顶点贴在人体中轴上（r 只有几毫米），按方向外推会放大几十倍
        // 甩出一根尖刺。它们本来就埋在布里面，跳过。
        if (r < 0.015) continue
        const need = rig.radiusAtTheta(y, Math.atan2(x, z)) + FABRIC_CLEARANCE
        if (r >= need) continue
        const k = need / r
        v.x = x * k
        v.z = z * k
        // 反算回局部坐标（非均匀缩放下矩阵求逆依然精确）
        v.applyMatrix4(inv)
        pos.setXYZ(i, v.x, v.y, v.z)
        touched = true
      }
      if (!touched) {
        geo.dispose()
        return
      }
      pos.needsUpdate = true
      geo.computeVertexNormals()
      geo.userData.aiClone = true
      mesh.geometry = geo
    })
  }

  /**
   * "薄壳型" aiGlb 的上身贴合：沿深度方向逐顶点充气。
   *
   * AI 从商品正面照重建的衣物（外套、衬衫）是前后两片很浅的壳体：正视轮廓、
   * 袖子走向、下摆形状都是对的，但前后厚度只有几厘米（约为人体深度的三分之一），
   * 直接套上去整片埋进躯干。早先的柱面重投影虽然补上了厚度，却把袖子和下摆
   * 一起卷变形了——袖子缩进手臂内侧、下摆外扩成喇叭，穿在身上和衣橱里
   * 完全是两件衣服。
   *
   * 这里保留 x/y 几何原样（正面轮廓 = 衣橱里看到的轮廓），只放大深度：
   *
   *     z' = zc + (z − zc)·k(|x|)
   *
   * k 在躯干区取到 kMax：前片推到胸前、后片推到背后，围出能包住人体的截面；
   * 到袖片平滑回落（袖子本来就是围着胳膊的筒，按躯干倍率放大会变成蹼）。
   * k 只是顶点位置的连续函数——这类 GLB 常被拆成上千个 UV 岛，
   * 逐岛/逐 mesh 变形会在缝上裂开，位置场不会。
   */
  private wrapFlatAiGarment(
    inst: THREE.Object3D,
    spec: GarmentSpec,
    box: THREE.Box3,
    center: THREE.Vector3,
    anchorY: number,
    desired: number,
  ) {
    const rig = this.rig!
    const lm = rig.lm
    const size = box.getSize(new THREE.Vector3())

    // 衣身半宽（不含袖片）：肩部高度那一层从 x=0 往外的第一簇（衣身）的边界。
    // 裁片与袖片在这一带是分开的两簇，网格有真实缝隙。
    const panelHalf = Math.max(
      0.1,
      this.measurePanelHalf(inst, box.min.y + 0.86 * size.y, 0.04 * size.y),
    )
    const s = desired / size.y

    // 前后壳在胸线处的深度中心与半深（只量中央带，避开袖片）
    const shell = this.measureShell(inst, box.min.y + 0.45 * size.y, 0.06 * size.y, panelHalf * 0.8)
    const girth = Math.min(1.45, Math.max(0.95, girthScale(rig, spec)))

    // 逐高度带量一遍前后壳：衣身每一层的厚度比例并不一致（胸前平、下摆鼓），
    // 用同一个倍率会把某一层撑过头、另一层又不够。按带归一化到"该高度的人体厚度"
    const bands = 24
    const step = size.y / bands
    const frontArr = new Float32Array(bands).fill(-Infinity)
    const backArr = new Float32Array(bands).fill(Infinity)
    const tmp = new THREE.Vector3()
    inst.updateMatrixWorld(true)
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 2) {
        tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (Math.abs(tmp.x) > panelHalf * 0.8) continue
        const b = Math.min(bands - 1, Math.max(0, Math.floor((tmp.y - box.min.y) / step)))
        if (tmp.z > frontArr[b]) frontArr[b] = tmp.z
        if (tmp.z < backArr[b]) backArr[b] = tmp.z
      }
    })
    for (let i = 1; i < bands; i++) {
      if (!Number.isFinite(frontArr[i])) {
        frontArr[i] = frontArr[i - 1]
        backArr[i] = backArr[i - 1]
      }
    }
    for (let i = bands - 2; i >= 0; i--) {
      if (!Number.isFinite(frontArr[i])) {
        frontArr[i] = frontArr[i + 1]
        backArr[i] = backArr[i + 1]
      }
    }

    // 躯干满倍率、袖片不做躯干映射（袖子另外按臂轴径向撑开）
    const torsoEdge = panelHalf * 0.62
    const sleeveEdge = panelHalf * 1.05
    // 手臂轴（肩关节→腕），袖片要按它做径向判断
    const armAxis = (sign: 1 | -1) => {
      const o = new THREE.Vector3(sign * lm.armOriginX, lm.armOriginY, -0.033 * lm.H)
      const d = new THREE.Vector3(sign * 0.208 * lm.H, 0.526 * lm.H, -0.036 * lm.H)
        .sub(o)
        .normalize()
      return { o, d }
    }
    const axes: Record<1 | -1, { o: THREE.Vector3; d: THREE.Vector3 }> = {
      1: armAxis(1),
      [-1]: armAxis(-1),
    }
    const v = new THREE.Vector3()
    const perp = new THREE.Vector3()
    const dAxis = new THREE.Vector3()
    const inv = new THREE.Matrix4()
    const topY = isTop(spec.category) ? lm.neckY : anchorY

    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      // 缓存里的 geometry 是共享的，变形只作用于这一份实例
      const geo = mesh.geometry.clone()
      geo.userData.aiClone = true
      inv.copy(mesh.matrixWorld).invert()
      const pos = geo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        const ax = Math.abs(v.x)
        const t = ax <= torsoEdge ? 0 : Math.min(1, (ax - torsoEdge) / (sleeveEdge - torsoEdge))
        const w = t * t * (3 - 2 * t)
        // 该高度的人体前后半深（换算回照片空间）→ 这一层要撑到多厚
        const bf = Math.min(bands - 1, Math.max(0, (v.y - box.min.y) / step))
        const i0 = Math.floor(bf)
        const i1 = Math.min(bands - 1, i0 + 1)
        const fr = bf - i0
        const fz = frontArr[i0] * (1 - fr) + frontArr[i1] * fr
        const bz = backArr[i0] * (1 - fr) + backArr[i1] * fr
        const zcL = (fz + bz) / 2
        const halfL = Math.max((fz - bz) / 2, 0.006)
        const yBody = topY + (v.y - box.max.y) * s
        const bd = this.bodyDepthAt(yBody)
        const need = bd.half * girth + 0.014
        // 这一层的原始半深往往只有人体的一半（下摆/领口更薄），倍率是精确解，
        // 上限只防退化带（半深 6mm 时约 29 倍），不能压到 6——压了下摆就会埋进身体
        const kL = Math.min(40, Math.max(1, need / s / halfL))
        // 躯干：把这一层的前后壳按比例撑到人体厚度，中心对到人体中轴
        const zTorso0 = (v.z - zcL) * kL + bd.zc / s
        // 袖片：保持原样（只去掉整体平移），厚度由下面的臂轴径向撑开负责
        const zSleeve = v.z - shell.zc
        let z = zTorso0 * (1 - w) + zSleeve * w
        const ySurf = Math.min(lm.shoulderY + 0.01, Math.max(lm.hipY - 0.02, yBody))
        const rx = Math.max(0.05, rig.radiusAt(ySurf).rx)
        // 门襟/拉链槽在原始模型里是凹进去的，按同一倍率放大后会掉进人体；
        // 同一层两侧的深度是线性缩放的，也常比人体截面浅；肩部袖片混合区同理。
        // 所以对"混合后的最终深度"再给一个按人体 4 次超椭圆横截面算出的下限：
        // 只抬进人体的部分、不动其余，函数在 x/y 上连续，不会碎面。
        const cxo = Math.min(0.99, Math.abs(s * v.x) / rx)
        const zSurf = bd.half * Math.pow(1 - Math.pow(cxo, 4), 0.25)
        const wz = s * z
        if (wz >= bd.zc) {
          const lim = bd.zc + zSurf + 0.01
          if (wz < lim) z = lim / s
        } else {
          const lim = bd.zc - zSurf - 0.01
          if (wz > lim) z = lim / s
        }
        v.setZ(z)
        // 袖筒半径不足时按臂轴往外撑（只放大不缩小）：AI 的重建袖筒普遍比胳膊细，
        // 不撑开前臂/肘部就会从袖子里穿出来
        if (w > 1e-3) {
          const axis = axes[v.x >= 0 ? 1 : -1]
          const along = dAxis.copy(v).sub(axis.o).dot(axis.d)
          const tArm = Math.min(1, Math.max(0, along / Math.max(lm.armLen, 1e-3)))
          perp.copy(v).sub(axis.o).addScaledVector(axis.d, -along)
          const r = Math.max(perp.length(), 1e-3)
          const rNeed = 0.033 * lm.H * (1.05 - 0.3 * tArm) + 0.012
          const m = Math.min(1.8, Math.max(1, rNeed / r))
          v.addScaledVector(perp, (m - 1) * w)
        }
        v.applyMatrix4(inv)
        pos.setXYZ(i, v.x, v.y, v.z)
      }
      pos.needsUpdate = true
      geo.computeVertexNormals()
      mesh.geometry = geo
    })

    inst.scale.setScalar(s)
    // 领口最高点锚在颈根：外套的领圈就落在脖子上。锚在肩关节会整件往下掉
    // 半个领高，看起来像从肩膀上滑下来。各层深度已在变形里归到身体中轴
    inst.position.set(-center.x * s, topY - box.max.y * s, 0)
  }

  /** 某一高度层里从 x=0 往外第一簇的边界（世界空间），用来分开衣身与袖片 */
  private measurePanelHalf(root: THREE.Object3D, yCenter: number, half: number) {
    const xs: number[] = []
    const v = new THREE.Vector3()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (Math.abs(v.y - yCenter) > half) continue
        xs.push(Math.abs(v.x))
      }
    })
    if (!xs.length) return 0.2
    xs.sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > 0.03) return xs[i - 1]
    return xs[xs.length - 1]
  }

  /** 衣身前后壳的深度中心与半深（只在 |x| < xLimit 的中央带取点） */
  private measureShell(root: THREE.Object3D, yCenter: number, half: number, xLimit: number) {
    let front = -Infinity
    let back = Infinity
    const v = new THREE.Vector3()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (Math.abs(v.y - yCenter) > half || Math.abs(v.x) > xLimit) continue
        if (v.z > front) front = v.z
        if (v.z < back) back = v.z
      }
    })
    if (!Number.isFinite(front) || !Number.isFinite(back)) return { zc: 0, half: 0.03 }
    return { zc: (front + back) / 2, half: Math.max(0.008, (front - back) / 2) }
  }

  /**
   * 某高度人体躯干的前后表面（世界 z）与半深。
   *
   * 骨架的 radiusAt 是"该高度最宽截面"的椭圆近似，肩、髋这些收窄的高度会
   * 撑出好几厘米空气。AI 上衣每一层都按这里实测的体表撑开，才贴着身体。
   */
  private bodyDepthAt(y: number) {
    const prof = this.bodyDepth()
    const rig = this.rig
    if (!prof || !rig) return { zc: 0, half: rig ? rig.radiusAt(y).rz : 0.11 }
    const lm = rig.lm
    // 领口以上按肩线、下摆以下按髋线：衣摆是垂着的，不该跟着大腿收缩
    const yy = Math.min(lm.shoulderY + 0.01, Math.max(lm.hipY - 0.02, y))
    const f = (yy - prof.y0) / prof.dy
    const i0 = Math.min(prof.bands - 1, Math.max(0, Math.floor(f)))
    const i1 = Math.min(prof.bands - 1, i0 + 1)
    const t = Math.min(1, Math.max(0, f - i0))
    const front = prof.front[i0] * (1 - t) + prof.front[i1] * t
    const back = prof.back[i0] * (1 - t) + prof.back[i1] * t
    return { zc: (front + back) / 2, half: Math.max(0.02, (front - back) / 2) }
  }

  /** 扫描人体网格，按高度带记录正中央（|x| < 0.1）的前后表面 z */
  private bodyDepth() {
    if (this.depthCache) return this.depthCache
    const body = this.body
    const rig = this.rig
    if (!body || !rig) return null
    const bands = 32
    const y0 = rig.lm.hipY - 0.06
    const dy = (rig.lm.shoulderY + 0.02 - y0) / bands
    const front = new Float32Array(bands).fill(-Infinity)
    const back = new Float32Array(bands).fill(Infinity)
    const v = new THREE.Vector3()
    body.updateMatrixWorld(true)
    body.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      if (mesh.name === 'hair' || mesh.name === 'eyes' || mesh.name === 'underwear-bra') return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (Math.abs(v.x) > 0.1) continue
        const b = Math.floor((v.y - y0) / dy)
        if (b < 0 || b >= bands) continue
        if (v.z > front[b]) front[b] = v.z
        if (v.z < back[b]) back[b] = v.z
      }
    })
    for (let i = 0; i < bands; i++) {
      if (Number.isFinite(front[i])) continue
      let lo = i - 1
      let hi = i + 1
      while (lo >= 0 && !Number.isFinite(front[lo])) lo--
      while (hi < bands && !Number.isFinite(front[hi])) hi++
      const a = lo >= 0 ? front[lo] : hi < bands ? front[hi] : 0
      const b = lo >= 0 ? back[lo] : hi < bands ? back[hi] : 0
      front[i] = a
      back[i] = b
    }
    this.depthCache = { y0, dy, bands, front, back }
    return this.depthCache
  }

  /** 统计 slab 高度带内顶点的 x/z 范围（世界空间），用于估算模型围度 */
  private measureAiSlab(root: THREE.Object3D, yCenter: number, half: number) {
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    const v = new THREE.Vector3()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (Math.abs(v.y - yCenter) > half) continue
        if (v.x < minX) minX = v.x
        if (v.x > maxX) maxX = v.x
        if (v.z < minZ) minZ = v.z
        if (v.z > maxZ) maxZ = v.z
      }
    })
    return {
      w: maxX === -Infinity ? 0 : maxX - minX,
      d: maxZ === -Infinity ? 0 : maxZ - minZ,
    }
  }

  /**
   * 路径 B：预加载所有需要的照片 girthTexture。
   * 全部加载成功 → 返回 true（触发重建用照片贴图覆盖）；
   * 有任何一张失败 → 返回 false（保留程序化版本）。
   */
  private async ensurePhotoTextures(list: GarmentSpec[]): Promise<boolean> {
    let changed = false
    const needed = new Map<string, GarmentSpec>()
    for (const spec of list) {
      if (!spec.photoTextureUrl || (spec.aiModelUrl && !isCoatTryOnTemplate(spec))) continue
      needed.set(spec.photoTextureUrl, spec)
    }
    for (const [url, spec] of needed) {
      if (this.photoTexCache.has(url)) continue
      const template = isCoatTryOnTemplate(spec)
      const tex = await buildPhotoGirthTexture(
        template ? spec : ({ photoTextureUrl: url } as GarmentSpec),
        template,
      )
      if (tex) {
        this.photoTexCache.set(url, tex)
        changed = true
      }
    }
    return changed
  }

  /**
   * 实际要建的衣物列表。
   *
   * 两条规则：
   *   1. 基础贴身服饰的围度跟着当前体型重算——它是"量体"生成的，
   *      用户把胸围从 88 调到 96，白短袖也得跟着变，否则会绷在身上
   *   2. `autoBaseWear` 为真时，调用方一件基础服饰都没传就自动补一套默认的
   *      （橱窗缩略图、首页预览这些地方不该出现"只剩内衣"的画面）。
   *      试穿页必须关掉它——用户点"全部脱下"就是要看内衣层，
   *      自动补一套会让白 T 恤永远脱不掉。
   */
  private effectiveSpecs(): GarmentSpec[] {
    const body = this.rig!.params
    const hasBase = this.specs.some((s) => s.isBase)
    const list = !hasBase
      ? (this.autoBaseWear ? [...baseWearSpecs(body), ...this.specs] : [...this.specs])
      : this.specs.map((s) => {
          if (!s.isBase) return s
          const ref = baseWearSpecs(body).find((f) => f.category === s.category)
          return {
            ...s,
            // 只借尺寸，颜色/版型/品类以用户身上这件为准
            chest: ref ? ref.chest : s.chest,
            waist: ref ? ref.waist : s.waist,
            hip: ref ? ref.hip : s.hip,
            shoulder: ref ? ref.shoulder : s.shoulder,
            ease: ref ? ref.ease : s.ease,
          }
        })
    // aiGlb 衣物整件由 GLB 呈现，AI 重建的模型普遍比参数化层"薄"，
    // 贴在里面的基础层只会从领口/髋侧顶出来——相应地藏掉：
    //   封裆下装（长裤/短裤）→ 藏基础短裤；半裙下摆开口，仍要短裤打底
    //   上衣/连衣裙 → 藏基础白 T；领口直接露出皮肤（bra 一并藏，见 rebuildGarments）
    const hasAiClosedBottom = list.some(
      (s) => s.aiModelUrl && (s.category === 'pants' || s.category === 'shorts'),
    )
    const hasAiTopLike = list.some((s) => !!s.aiModelUrl && isTop(s.category))
    // 连衣裙自带完整上衣（含袖子），里面的白 T 会从 V 领/薄袖口顶出来——藏掉。
    // 短裤仍保留：连衣裙下摆是敞开的 A 字裙，需要贴身层打底。
    const hasDress = list.some((s) => s.category === 'dress')
    const filtered = list.filter((s) => {
      if (!s.isBase) return true
      if (hasAiClosedBottom && s.category === 'shorts') return false
      if ((hasAiTopLike || hasDress) && s.category === 'tee') return false
      return true
    })
    return this.fitBaseSleeves(filtered)
  }

  /**
   * 基础 T 恤的袖长不能超过外衣袖口。
   *
   * 基础层是"看不见的底层"，它只负责盖住身体，不参与造型。外衣袖口一短，
   * 白 T 的袖筒就从袖口下面探出来一截——试穿图里连衣裙袖口下那条白色方块
   * 就是白 T 袖口的端面。这里按外衣最短的那只袖子再留 3cm 收短，
   * 袖口以下就只剩手臂。外衣没有袖子（背心/吊带裙）时不收：
   * 那时露出基础层的短袖，本来就是正常叠穿。
   */
  private fitBaseSleeves(list: GarmentSpec[]): GarmentSpec[] {
    const outer = list.filter((s) => !s.isBase && isTop(s.category) && s.sleeve > 0)
    if (!outer.length) return list
    const cover = Math.min(...outer.map((s) => s.sleeve)) - 3
    return list.map((s) =>
      s.isBase && isTop(s.category)
        ? { ...s, sleeve: Math.max(0, Math.min(s.sleeve, cover)) }
        : s,
    )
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
      // 结构件（腰带/门襟/拉链/纽扣）是硬质小件，不挂布料模拟，
      // 否则会被横向推离衣身，腰带会"飘"出来
      if (g.userData.noCloth) continue
      // 基础层按品类单独定动态强度：黑短裤 = 0（整件不挂物理，保持生成时的
      // 贴体位形），白短袖 = 0.35（只留余量呼吸感）。外衣一律 1，
      // 面料之间的差别（摆幅/频率/阻尼/刚度）由 ClothSim 的 FABRIC_STYLE 决定。
      const flutter = spec.isBase ? (BASE_FLUTTER[spec.category] ?? 0.35) : 1
      if (flutter <= 0) continue
      this.sims.push(new ClothSim(g, this.model, this.rig, this.physics, spec.material, flutter))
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
    for (const grp of this.aiGroups) this.model.remove(grp)
    this.aiGroups.clear()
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
    // aiGlb 缓存的 geometry/material 在这里统一释放
    for (const p of this.gltfCache.values()) {
      void p.then((scene) => {
        if (!scene) return
        scene.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          mesh.geometry?.dispose()
          const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[]
          const list = Array.isArray(mat) ? mat : [mat]
          for (const m of list) {
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
              m[key]?.dispose()
            }
            m.dispose()
          }
        })
      })
    }
    this.gltfCache.clear()
    this.controls.dispose()
    this.renderer.dispose()
  }
}
