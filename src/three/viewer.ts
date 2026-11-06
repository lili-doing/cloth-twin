import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BodyRig } from './skeleton'
import { buildMannequin } from './mannequin'
import { buildRealBody, getCachedBodyTemplate, loadBodyTemplate, type BodyTemplate } from './body'
import { templateAnchors } from './avatar'
import {
  applyBodyMorph,
  getCachedBodyMorphs,
  getCachedMorphTemplate,
  loadMorphTemplate,
  morphLoadAttempted,
} from './bodymorph'
import { buildGarment, FABRIC_CLEARANCE, girthScale, isTop, LAYER_GAP } from './garment'
import { buildPhotoGirthTexture, createFabricMaterial, mannequinMaterial } from './fabric'
import { buildCap, disposeCap, measureHeadFit, wearCap, type HeadFit } from './accessories'
import { baseWearSpecs } from './basewear'
import { BASE_FLUTTER, ClothSim, type PhysicsMode } from './cloth'
import type { BodyParams, GarmentSpec } from '../types'

export type PoseName = 'a' | 't' | 'walk' | 'reach'

/**
 * 人物变体：
 *   original —— 原人物 avatar-f.glb，零形变（默认，保持现有渲染结果不变）
 *   morph    —— 备份的新人物 avatar-morph.glb，按身材参数叠加 MakeHuman 形状形变
 * 两份资产文件相同，只是走不同的模板加载链路，便于对比和随时回退。
 */
export type BodyVariant = 'original' | 'morph'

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
  /** 当前人物变体。默认 original，现有人物路径完全不变 */
  private bodyVariant: BodyVariant = 'original'
  /** 本次 setBody 实际使用的人体模板（morph 变体下是形变后的副本） */
  private activeTemplate: BodyTemplate | null = null
  /** 当前显示的人体：优先写实网格，加载失败/未就绪时退回程序化人台 */
  private body: THREE.SkinnedMesh | null = null
  private bodyToken = 0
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

  getBodyVariant(): BodyVariant {
    return this.bodyVariant
  }

  /**
   * 切换人物变体。默认 original = 现有人物，一行形变都不加；
   * 切到 morph 才启用备份的新人物 + 按身材的形状形变。可随时切回来对比。
   */
  setBodyVariant(v: BodyVariant) {
    if (this.bodyVariant === v) return
    this.bodyVariant = v
    if (this.rig) this.setBody(this.rig.params)
  }

  /**
   * 当前变体该用哪份人体模板。
   * original 直接返回原缓存模板（与改动前完全一致）；
   * morph 返回 avatar-morph.glb 的模板按当前身材形变后的副本。
   */
  private currentTemplate(params: BodyParams): BodyTemplate | null {
    if (this.bodyVariant === 'morph' && morphLoadAttempted()) {
      const t = getCachedMorphTemplate()
      if (t) {
        const m = getCachedBodyMorphs()
        return m ? applyBodyMorph(t, params, m) : t
      }
    }
    return getCachedBodyTemplate()
  }

  setBody(params: BodyParams) {
    this.clearModel()
    // 有模板就按实测比例建骨架：人物的腿长、腰线、头身比都以资产为准，
    // 衣服跟着骨架走。没有模板（首屏第一次）才退回平均人假设。
    this.activeTemplate = this.currentTemplate(params)
    this.rig = new BodyRig(params, this.activeTemplate ? templateAnchors(this.activeTemplate) : null)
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

  /** 按当前变体加载所需资产。返回 false 表示彻底失败，保持人台不空白 */
  private async loadCurrentAssets(): Promise<boolean> {
    if (this.bodyVariant === 'morph') {
      await loadMorphTemplate()
      // fetchMorphBase 失败时会回退到原人物模板，所以这里两个缓存都要看
      return !!getCachedMorphTemplate() || !!getCachedBodyTemplate()
    }
    return !!(await loadBodyTemplate())
  }

  /** 写实人体就绪后替换人台；失败则保持人台，页面不会空白 */
  private upgradeBody() {
    const rig = this.rig
    if (!rig) return
    const token = ++this.bodyToken
    // 首次切到 morph 时，currentTemplate() 会先用原人物模板占位（morph 资产还没拉过）。
    // 这时不能因为有模板就直接 return，否则 loadMorphTemplate() 永远不会被调用，
    // 「新人物 β」按钮点了看不出任何变化。
    const needMorphAssets = this.bodyVariant === 'morph' && !morphLoadAttempted()
    if (this.activeTemplate && !needMorphAssets) {
      this.useRealBody(this.activeTemplate)
      return
    }
    // 有模板先占位，保证首屏/切换瞬间不空白；缺的资产补齐后再按同一 params 重建
    if (this.activeTemplate) this.useRealBody(this.activeTemplate)
    void this.loadCurrentAssets().then((ok) => {
      if (!ok || token !== this.bodyToken || this.rig !== rig) return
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
    if (!this.rig) return

    const list = this.effectiveSpecs()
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

    // 路径 B：后台异步加载照片贴图，加载完立即重建（不用等下一次 setGarments）
    void this.ensurePhotoTextures(list).then((ready) => {
      if (ready) this.rebuildGarments()
    })
  }

  /**
   * 路径 B：预加载所有需要的照片 girthTexture。
   * 全部加载成功 → 返回 true（触发重建用照片贴图覆盖）；
   * 有任何一张失败 → 返回 false（保留程序化版本）。
   */
  private async ensurePhotoTextures(list: GarmentSpec[]): Promise<boolean> {
    let changed = false
    const needed = new Set(list.map((s) => s.photoTextureUrl).filter(Boolean) as string[])
    for (const url of needed) {
      if (this.photoTexCache.has(url)) continue
      const tex = await buildPhotoGirthTexture({ photoTextureUrl: url } as GarmentSpec)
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
    return this.fitBaseSleeves(list)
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
    this.removeCapMesh()
    this.hairMesh = null
    this.activeTemplate = null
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
