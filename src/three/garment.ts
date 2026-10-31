import * as THREE from 'three'
import { MeshBuilder } from './builder'
import { armRadius, legRadius } from './mannequin'
import type { BodyRig, SkinWeight } from './skeleton'
import type { Category, GarmentDetails, GarmentSpec } from '../types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

export const isTop = (c: GarmentSpec['category']) =>
  c === 'tee' || c === 'shirt' || c === 'hoodie' || c === 'sweater' || c === 'dress' || c === 'coat' || c === 'vest'

/** 各品类的可见细节默认值。spec.details 里的显式设置优先 */
const DETAIL_DEFAULTS: Record<Category, Partial<GarmentDetails>> = {
  tee: {},
  shirt: { buttons: true },
  hoodie: { pockets: true, ribbedHem: true, ribbedCuffs: true },
  sweater: { ribbedHem: true, ribbedCuffs: true },
  dress: {},
  coat: { buttons: true, pockets: true },
  vest: { buttons: true },
  pants: {},
  skirt: {},
  shorts: {},
}

export function resolveDetails(spec: GarmentSpec): GarmentDetails {
  const base = { buttons: false, pockets: false, ribbedHem: false, ribbedCuffs: false }
  return { ...base, ...DETAIL_DEFAULTS[spec.category], ...spec.details }
}

const TWO_PI = Math.PI * 2

/* ------------------------------------------------------------ 结构件材质 */

const trimCache = new Map<string, THREE.MeshStandardMaterial>()
let metalMat: THREE.MeshStandardMaterial | null = null

/**
 * 结构件（腰带、门襟、领尖、袖口、裤脚翻边）材质：同色相压暗一档。
 *
 * 这些件必须和主网格分开成独立网格——主网格只有一种面料材质，
 * 并进去就变成布料色，结构就"消失"了（这正是此前风衣/西装看起来是同一件的原因之一）。
 */
function trimMaterial(hex: string, tint = 0.78): THREE.MeshStandardMaterial {
  const key = `${hex}|${tint}`
  const hit = trimCache.get(key)
  if (hit) return hit
  const color = new THREE.Color(hex).multiplyScalar(tint)
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  trimCache.set(key, m)
  return m
}

/** 金属件（拉链头、带扣）共用一份材质：金属反射参数与颜色无关 */
function metalMaterial(): THREE.MeshStandardMaterial {
  if (!metalMat) {
    metalMat = new THREE.MeshStandardMaterial({
      color: '#B9B3A6',
      roughness: 0.34,
      metalness: 0.85,
      side: THREE.DoubleSide,
    })
  }
  return metalMat
}

/* -------------------------------------------------------------- 结构特征 */

interface StructureFlags {
  lapel: boolean
  belt: boolean
  placket: boolean
  zipper: boolean
  quilt: boolean
  collarPoints: boolean
  cuffs: boolean
  drawstrings: boolean
  kangaroo: boolean
  waistband: boolean
  fly: boolean
  hemCuff: boolean
}

/**
 * 按档案推断的品类结构。
 *
 * 原先同一品类共用一段筒身：风衣、西装、冲锋衣都是 coat，区别只剩颜色和衣长。
 * 档案里写着的"翻领 / 腰带 / 门襟 / 拉链 / 绗缝"没有任何几何，
 * 试穿时同类不同款看起来就是同一件。这里按品类 + 领型 + 面料决定生成哪些结构件，
 * 全部是真实几何，不是贴图。
 */
function structureOf(spec: GarmentSpec): StructureFlags {
  const coat = spec.category === 'coat'
  const hood = spec.collar === 'hood'
  const polyester = spec.material === 'polyester'
  const bottom = spec.category === 'pants' || spec.category === 'shorts'
  return {
    // 有领座的平驳领外套（风衣 / 大衣 / 西装）；连帽冲锋衣改走拉链
    lapel: coat && !hood,
    // 长外套系腰带（风衣 104cm、大衣 100cm），西装 76cm 不系
    belt: coat && !hood && spec.length >= 88,
    placket: coat && !hood,
    zipper: coat && hood,
    // 羽绒：涤纶 + 无袖马甲或连帽外套，做横向绗缝段
    quilt: polyester && (spec.category === 'vest' || (coat && hood)),
    collarPoints: spec.category === 'shirt',
    cuffs: spec.category === 'shirt',
    drawstrings: spec.category === 'hoodie',
    kangaroo: spec.category === 'hoodie',
    waistband: spec.category === 'skirt' || spec.category === 'dress' || bottom,
    fly: bottom,
    hemCuff: bottom && spec.material === 'denim',
  }
}

/** 躯干截面外扩一圈的点：结构件统一用它取面，保证和衣身同一套轮廓 */
function torsoPoint(
  rig: BodyRig,
  spec: GarmentSpec,
  y: number,
  theta: number,
  girth: number,
  outset: number,
  lift = 0,
): THREE.Vector3 {
  const r = shellRadius(rig, spec, y, theta, girth, outset) + lift
  return new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r)
}

interface RingResult {
  indices: number[]
  points: THREE.Vector3[]
}

function makeRing(
  b: MeshBuilder,
  points: THREE.Vector3[],
  weights: SkinWeight[],
  v: number,
): RingResult {
  const indices: number[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    indices.push(b.addVertex(p, i / points.length, v, weights))
  }
  return { indices, points }
}

/**
 * 面料与皮肤的最小间隙（米，半径方向）。
 * 只用来避免衣物与人体 z-fighting，不参与「松量」——spec.ease 才是成衣胸围
 * 与身体胸围的差。早先这里用 0.014（1.4cm/侧），会让椭圆周长凭空多出约
 * 8.8cm：界面报告 106cm 的胸围，网格实际是 114cm，相当于虚报了一个尺码。
 */
const FABRIC_CLEARANCE = 0.004

/**
 * 层间外扩量（米，半径方向）。
 *
 * 同一具身体上叠穿时，外层必须比内层大出这么多，否则内层会从外层里顶出来——
 * 深色内衣/基础短裤从浅色外衣里冒出来，就是用户看到的"黑色穿模"。
 *
 * 逐层加一次，由 viewer 按"身上有几层"算好传进来（见 viewer 的 layerOutsets）。
 * 不做成全局常量，是因为只有真的叠穿时才需要外扩：只穿一件的时候
 * 凭空外扩 8mm 会让衣服看起来是浮在身上的。
 */
export const LAYER_OUTSET = 0.014

/**
 * 基础层内部的分层间隙（米，半径方向）。
 *
 * 基础白短袖是穿在基础黑短裤外面的，但两件都标了 isBase，原先拿同一个
 * outset=0 去生成，于是在腰腹重叠区两个面几乎共面——光栅化时谁在前看运气，
 * 渲染出来就是腰上一圈锯齿状的黑洞（深色短裤从白 T 里透出来）。
 * 这里给基础层内部也排个序：下装 0、上装 1，逐层加这么多。
 */
export const BASE_LAYER_STEP = 0.008

/** 人体某高度的围度（椭圆周长近似 π(rx+rz)，圆截面时精确） */
function bodyGirth(rig: BodyRig, y: number) {
  const r = rig.radiusAt(y)
  return Math.PI * (r.rx + r.rz)
}

/**
 * 档案尺码相对人体的围度倍率。
 *
 * 早先几何只按「身体 + spec.ease」建，档案里的 chest / waist / hip 完全没进网格：
 * 档案写着 124cm 的 XL 卫衣，网格实际只有约 110cm，S 码和 L 码穿在同一具身体上
 * 几乎一样大。这里以胸围（下装取腰围/臀围）换算出倍率，并保留"至少留出 ease"
 * 的下限——基础贴身服饰的 chest 等于人体实测，倍率仍在 1 以上，不会切进身体。
 */
export function girthScale(rig: BodyRig, spec: GarmentSpec): number {
  const lm = rig.lm
  const ease = spec.ease / 100 / (2 * Math.PI)
  const ratioAt = (y: number, circumference: number) => {
    const body = rig.radiusAt(y)
    const mean = (body.rx + body.rz) / 2
    if (mean <= 1e-6) return 1
    // 成衣围度折算成等效圆半径，再与「人体半径 + 松量」取大：
    // 偏小的尺码（S 裙腰 66cm < 人体 76cm）贴着身体走，而不是切进去
    const target = Math.max(circumference / 100 / (2 * Math.PI), mean + ease)
    return target / mean
  }
  const isBottom = spec.category === 'pants' || spec.category === 'shorts' || spec.category === 'skirt'
  // 下装的腰围、臀围各自和人体同高度的围度比，不能拿臀围去和腰围比
  // （那样每条裤子都会被当成"比腰围大 30cm"而整体放大）
  const ratio = isBottom
    ? Math.max(ratioAt(lm.waistY, spec.waist), ratioAt(lm.hipY, spec.hip))
    : ratioAt(lm.chestY, spec.chest)
  return clamp(ratio, 1, 1.6)
}

/**
 * 版型松量权重：0 = 贴身，1 = 宽松。
 *
 * spec.ease 是成衣围度与人体围度之差（厘米）。8cm 以内按贴身处理
 * （T 恤、衬衫、针织），16cm 以上算宽松（大衣、oversize 卫衣），中间平滑过渡。
 */
function looseness(spec: GarmentSpec) {
  return smooth((spec.ease - 8) / 8)
}

/**
 * 衣身壳半径（米，沿 θ 方向从中轴量到布面）。
 *
 * 衣服是软的：它会顺着人体的起伏走，但不会把腰窝勒出来。
 * 早先每个高度都乘同一个尺码倍率、逐点照抄人体截面，腰和髋的每一处凹陷
 * 都原样出现在衣服上，一件 ease 18cm 的大衣穿起来仍然掐着腰；
 * 上一版又矫枉过正，把它拉成了上下等宽的直筒（硬邦邦的壳）。
 *
 * 现在按松量把人体截面做「低频平滑」：取上下 ±5cm 的平均半径当中轴，
 * 腰窝只收一点点、髋部仍顺着撑开，宽松款也不会变成圆柱。
 * 无论如何 `max(bodyR, ...)` 保证布面永远在真实身体外面，不会出现穿模。
 */
function shellRadius(
  rig: BodyRig,
  spec: GarmentSpec,
  y: number,
  theta: number,
  girth: number,
  outset: number,
) {
  const lm = rig.lm
  const loose = looseness(spec)
  const bodyR = rig.radiusAtTheta(y, theta)
  // 只平滑胸线以下：领口、肩线本来就该贴身
  const below = smooth((lm.chestY - y) / (0.09 * lm.H))
  // 上下 5cm 的滑动平均 = 布面在自身张力下"跨过"腰窝的走向
  const win = 0.05 * lm.H
  let softR = 0
  for (let k = -2; k <= 2; k++) {
    softR += rig.radiusAtTheta(clamp(y + k * win * 0.5, lm.crotchY, lm.neckY), theta)
  }
  softR /= 5
  // 下摆外扩：成衣下摆围比胸围大出的部分，折算成半径按高度张开
  const hemGrow = Math.max(0, spec.hem - spec.chest) / 100 / (2 * Math.PI)
  const flare = hemGrow > 0 ? hemGrow * smooth((lm.hipY - y) / (0.26 * lm.H)) : 0
  const r = lerp(bodyR, Math.max(bodyR, softR + flare), below * loose)
  return r * girth + FABRIC_CLEARANCE + outset
}

/** 衣物截面半径：与 shellRadius 同一套轮廓，供口袋、纽扣、连衣裙上身取面 */
function garmentRadius(rig: BodyRig, spec: GarmentSpec, y: number, outset = 0) {
  const lm = rig.lm
  const ease = spec.ease / 100 / (2 * Math.PI)
  const girth = girthScale(rig, spec)
  // 两个主方向各取一次壳半径，正好就是截面的半轴
  const rx0 = shellRadius(rig, spec, y, Math.PI / 2, girth, outset)
  const rz0 = shellRadius(rig, spec, y, 0, girth, outset)
  // 上衣要压在下装外面。松量小的上衣（真丝衬衫 4cm）单独靠 ease 盖不住宽松牛仔裤，
  // 所以腰线以下给一个与自身松量无关的最小垂坠量。
  const drapeEase = Math.max(ease, 0.02)
  const belowWaist = smooth((lm.waistY - y) / (0.16 * lm.H))
  // 髋部也要跟着尺码放大，否则 XL 大衣的下摆会收进身体
  const hangRx = lm.hipR.rx * girth + drapeEase + 0.03 + outset
  const hangRz = lm.hipR.rz * girth + drapeEase + 0.03 + outset
  return {
    rx: lerp(rx0, Math.max(rx0, hangRx), belowWaist),
    rz: lerp(rz0, Math.max(rz0, hangRz), belowWaist),
    ease,
  }
}

/** 衣长以肩点为基准向下量 */
function hemFromLength(rig: BodyRig, spec: GarmentSpec) {
  const lm = rig.lm
  return clamp(lm.shoulderY - spec.length / 100, lm.crotchY - 0.14 * lm.H, lm.shoulderY - 0.12 * lm.H)
}

/**
 * 裙摆（连衣裙下摆 / 半身裙）的截面半径。
 *
 * 只按"腰围 → 裙摆周长"线性展开是不够的：髋骨比腰围宽 3-4cm，线性展开出来的
 * 裙面会切进髋部，于是里面的内衣、黑短裤从裙子正面顶出来——这就是用户看到的
 * 黑色穿模。所以这里给一个身体截面下限，裙子永远在髋部外面。
 */
function hemRadius(
  rig: BodyRig,
  y: number,
  ease: number,
  outset: number,
  spreadRx: number,
  spreadRz: number,
) {
  const body = rig.radiusAt(y)
  const floor = ease + FABRIC_CLEARANCE + outset
  return {
    rx: Math.max(spreadRx + ease, body.rx + floor),
    rz: Math.max(spreadRz + ease, body.rz + floor),
  }
}

/**
 * 建造一件衣物。返回 [主网格, ...细节网格]——纽扣这类需要独立材质的细节
 * 会生成跟随同一骨架的附加网格，渲染层把它们一并加入场景。
 */
export function buildGarment(
  rig: BodyRig,
  spec: GarmentSpec,
  material: THREE.Material,
  /** 层间外扩：身上有内层时由 viewer 传入 LAYER_OUTSET，单件时为 0 */
  outset = 0,
): THREE.SkinnedMesh[] {
  // 主网格只有一种面料材质；结构件（腰带/门襟/领尖/拉链/带扣）用独立网格 +
  // 独立材质，否则并进主网格后全变成布料色，结构就看不出来了。
  const b = new MeshBuilder(rig.boneIndex)
  const trim = new MeshBuilder(rig.boneIndex)
  const metal = new MeshBuilder(rig.boneIndex)
  const details = resolveDetails(spec)
  const extraMeshes: THREE.SkinnedMesh[] = []

  if (spec.category === 'dress') buildDress(b, trim, rig, spec, outset)
  else if (spec.category === 'pants' || spec.category === 'shorts') buildPants(b, trim, rig, spec, outset)
  else if (spec.category === 'skirt') buildSkirt(b, trim, rig, spec, outset)
  else buildTop(b, trim, metal, rig, spec, details, outset)

  const geometry = b.build()
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = `garment-${spec.category}`
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton)

  // 纽扣需要自己的材质（塑料/牛角质感），并入主 mesh 会变成布料色
  if (details.buttons && isTop(spec.category) && spec.category !== 'dress') {
    const btnGeo = buildButtonStrip(rig, spec, outset)
    if (btnGeo) {
      const btnMat = new THREE.MeshStandardMaterial({
        color: spec.material === 'denim' ? '#C8A96A' : '#2E2B28',
        roughness: 0.38,
        metalness: 0.08,
      })
      const btnMesh = new THREE.SkinnedMesh(btnGeo, btnMat)
      btnMesh.name = `garment-${spec.category}-buttons`
      btnMesh.frustumCulled = false
      btnMesh.castShadow = true
      // 纽扣是硬质小件，不参与布料模拟（模拟会把它沿身体推走）
      btnMesh.userData.noCloth = true
      btnMesh.bind(rig.skeleton)
      extraMeshes.push(btnMesh)
    }
  }

  // 结构件网格：细微凸起，不投影（既省一次阴影采样，也避免自阴影噪点）
  const parts: [MeshBuilder, THREE.Material, string][] = [
    [trim, trimMaterial(spec.color), '-trim'],
    [metal, metalMaterial(), '-metal'],
  ]
  for (const [builder, mat, suffix] of parts) {
    if (builder.vertexCount === 0) continue
    const extra = new THREE.SkinnedMesh(builder.build(), mat)
    extra.name = `garment-${spec.category}${suffix}`
    extra.frustumCulled = false
    extra.castShadow = false
    extra.receiveShadow = true
    extra.userData.noCloth = true
    extra.bind(rig.skeleton)
    extraMeshes.push(extra)
  }

  return [mesh, ...extraMeshes]
}

function buildTop(
  b: MeshBuilder,
  trim: MeshBuilder,
  metal: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  details: GarmentDetails,
  outset: number,
) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 48
  const ease = spec.ease / 100 / (2 * Math.PI)
  const hemY = hemFromLength(rig, spec)
  const shoulderY = lm.shoulderY
  const rows = 26
  const isCoat = spec.category === 'coat'
  const isVest = spec.category === 'vest'
  const isTee = spec.category === 'tee'
  const st = structureOf(spec)

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 贴身款（T恤 / 衬衫 / 马甲 / 基础层）直接贴住实测截面。
  // 宽松款（外套 / 卫衣）腰线以下要压在下装外面，额外给一个垂坠量。
  const fitted = isTee || spec.category === 'shirt' || isVest || spec.isBase === true
  // 档案尺码倍率：衣身按满倍率放大，肩宽与袖子各收一档，
  // 否则一个 oversize 卫衣会把肩头撑成两个球
  const girth = girthScale(rig, spec)
  // 版型松量：大衣、oversize 卫衣在胸线以下不再跟着身体收腰
  const loose = looseness(spec)
  const shoulderGirth = 1 + (girth - 1) * 0.55
  // 宽松款的袖子也放一档，否则大衣是宽身配两条紧袖，一眼就能看出是"贴图"
  const sleeveGirth = 1 + (girth - 1) * 0.65 + 0.06 * loose

  // 主筒身
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    // 宽松款才张开。原先不分品类一律按 hipR + 5cm 张开，T恤下摆被撑成 A 字裙，
    // 66% 的面积离身体超过 1.6cm——这就是"白T像连衣裙"的直接原因。
    // 收腰部分已由 shellRadius 按松量处理，这里只留一点下摆的自然悬垂
    const hang = fitted ? 0 : smooth((lm.waistY - y) / (0.16 * H)) * (0.003 + 0.01 * loose)
    const drape = smooth((lm.hipY - y) / (0.22 * H)) * 0.006
    // 下摆罗纹：最后 10% 行做环向沟槽调制
    const rib = details.ribbedHem && t > 0.9 ? 0.045 * smooth((t - 0.9) / 0.1) : 0
    // 绗缝：羽绒服/羽绒马甲按 8.5cm 一档横向鼓起（充绒格），
    // 纯色涤纶面料没有它就是一整块"塑料壳"，看不出是羽绒
    const quilt = st.quilt ? 0.013 * (0.5 + 0.5 * Math.cos((y / (0.085 * H)) * TWO_PI)) : 0

    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 人体真实轮廓 × 档案尺码倍率 + 间隙。不再用椭圆近似，也不再额外堆一层"乳房隆起"：
      // 实测截面里本来就有乳房，再叠一个球冠就成了两块硬边贴片。
      // 胸线以上把倍率平滑收到肩部倍率，否则肩圈会和筒身差出一截台阶
      const toShoulder = smooth(clamp((y - lm.chestY) / Math.max(lm.shoulderY - lm.chestY, 1e-3), 0, 1))
      const rowGirth = lerp(girth, shoulderGirth, toShoulder)
      const r = shellRadius(rig, spec, y, theta, rowGirth, outset) + hang + quilt
      const m =
        (1 + drape * Math.sin(theta * 7 + 0.6)) *
        (1 - rib * (0.5 + 0.5 * Math.cos(theta * 26)))
      points.push(new THREE.Vector3(Math.sin(theta) * r * m, y, Math.cos(theta) * r * m))
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口：沿肩线自然升起，而非在 3cm 内硬收成方肩
  const capRows = 9
  const neckX = lm.neckR.rx + ease * 0.55 + 0.006
  const neckZ = lm.neckR.rz + ease * 0.55 + 0.006
  // 领圈圆心要落在颈根上（资产颈根比躯干中轴靠后 5.6cm）。
  // 原先按原点画椭圆：领口在脖子前面空出 6.6cm、在脖子后面又切进 5cm，
  // 渲染出来是一条横平的一字领。
  // 而且不能再用"从原点出发的射线半径"来参数化——颈根是偏心的，
  // 同一条射线在左右两侧量到的弦长只有 3.5cm（比脖子还细）。
  // 所以领圈直接按【以颈根为圆心】的椭圆生成点，肩圈到领圈按坐标逐点插值。
  const neckCz = lm.neckCz
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  const vDepth = spec.collar === 'v' ? 0.075 * H : 0
  // 圆领的前领口比后领低 2.6cm：前后同高就是"一字领/船领"，
  // 真人穿圆领 T 恤时后颈总比锁骨处高一截。
  const frontDrop = isTee || spec.collar === 'crew' || spec.collar === 'v' ? 0.015 * H : 0
  let last: RingResult | null = prev

  for (let k = 1; k <= capRows; k++) {
    const s = k / capRows
    // 马甲肩带窄：截面收得更快，露出肩头。
    // 其余品类用【线性】过渡：smooth() 在起点太慢，第一条带只升 0.4cm
    // 却要收 0.9cm 半径（67° 的陡坎），肩头就出现一道硬折；
    // 线性过渡把 12cm 的收窄摊到 9 条带上，每条都是 22° 的斜坡。
    const e = isVest ? smooth(s) ** 0.72 : s
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const front = Math.max(0, Math.cos(theta))
      const sn = Math.sin(theta)
      const cs = Math.cos(theta)
      // 肩圈：该高度的人体实测轮廓（绕 z=0 的星形）。要并上【含三角肌】的
      // 肩部截面——躯干那张表排除了手臂，肩顶会窄 6cm，收口时切进肉里。
      const shR =
        Math.max(rig.radiusAtTheta(shoulderY, theta), rig.shoulderRadiusAt(shoulderY, theta)) *
          shoulderGirth +
        FABRIC_CLEARANCE +
        outset
      // 领圈：绕颈根的椭圆
      const nx = sn * neckX
      const nz = neckCz + cs * neckZ
      const drop = (frontDrop * front ** 1.4 + (k === capRows ? vDepth * front ** 2.2 : 0)) * e
      const y = shoulderY + rise * e - drop
      let px = lerp(sn * shR, nx, e)
      let pz = lerp(cs * shR, nz, e)
      // 肩顶地板：肩线以上三角肌仍撑在外侧（实测 18.9cm），而"无手臂"的
      // 躯干轮廓只有 12.6cm，光按后者线性收口会把肩顶切掉一条肉。
      // 地板随 e 淡出，最上一圈仍是精确的领圈，不会被撑大。
      const fade = 1 - smooth(clamp((e - 0.72) / 0.28, 0, 1))
      if (fade > 0.001) {
        // 取角必须用【这个点自己的方位角】。领圈圆心在颈根（比中轴靠后 5.6cm），
        // 所以从肩圈插值到领圈时点的方位角会一路从 112° 转到 141°；
        // 拿参数 θ 去查表等于查错了 30°，地板给的半径比真实肩头小 2cm，
        // 肩顶那条肉就是这么来的。
        const ang = Math.atan2(px, pz)
        // 地板的间隙必须和筒身用同一套算法（尺码倍率 + 面料间隙），
        // 否则地板一激活，衣身就在肩头凹进去一截形成一圈台阶，
        // 台阶下沿正对镜头，看起来就是"肩上一条肉"。
        const need =
          Math.max(rig.radiusAtTheta(y, ang), rig.shoulderRadiusAt(y, ang)) * shoulderGirth +
          FABRIC_CLEARANCE +
          outset
        const pr = Math.hypot(px, pz)
        const want = pr + (need - pr) * fade
        if (pr > 1e-6 && want > pr) {
          px *= want / pr
          pz *= want / pr
        }
      }
      points.push(new THREE.Vector3(px, y, pz))
    }
    const ring = makeRing(b, points, weightAt(shoulderY), s)
    if (last) b.bridge(last.indices, ring.indices)
    last = ring
  }

  // 领口滚边 / 立体兜帽
  if (last) {
    // T 恤领口极薄（像单层包边），外套/卫衣保留原有厚度
    const bandH = isTee
      ? 0.001 * H
      : spec.collar === 'band'
        ? 0.018 * H
        : spec.collar === 'hood'
          ? 0.026 * H
          : 0.008 * H
    const flare = isTee
      ? 1.005
      : spec.collar === 'band'
        ? 1.18
        : spec.collar === 'hood'
          ? 1.1
          : 1.06
    const ribRows = isTee ? 1 : 3
    // 领圈是偏心椭圆（圆心在颈根），滚边必须绕它自己的中心放大，
    // 绕原点放大会把整个领圈往前推。
    const cx0 = last.points.reduce((a, p) => a + p.x, 0) / last.points.length
    const cz0 = last.points.reduce((a, p) => a + p.z, 0) / last.points.length
    let ribPrev = last
    for (let k = 1; k <= ribRows; k++) {
      const s = k / ribRows
      const scale = 1 + (flare - 1) * Math.sin(s * Math.PI * 0.8)
      const dy = bandH * s
      const points = last.points.map(
        (p) => new THREE.Vector3(cx0 + (p.x - cx0) * scale, p.y + dy, cz0 + (p.z - cz0) * scale),
      )
      const ring = makeRing(b, points, weightAt(shoulderY), 1 + s * 0.05)
      b.bridge(ribPrev.indices, ring.indices)
      ribPrev = ring
    }

    if (spec.collar === 'hood') {
      addHood(b, rig, ribPrev.points)
    }
  }

  // 袖子（马甲 sleeve=0 自然无袖）
  const sleeveLen = isCoat ? Math.max(spec.sleeve, 56) / 100 : spec.sleeve / 100
  if (sleeveLen > 0.02) {
    addSleeves(b, trim, rig, spec, ease, sleeveLen, details.ribbedCuffs, outset, sleeveGirth, st.cuffs)
  }

  // ---- 品类结构件：同类不同款从这里开始分化 ----
  if (st.lapel) addLapels(trim, rig, spec, outset)
  if (st.placket) addPlacket(trim, rig, spec, hemY, outset)
  if (st.zipper) addZipper(metal, rig, spec, hemY, outset)
  if (st.belt) addBelt(trim, metal, rig, spec, outset)
  // 衬衫领尖要坐落在 buildTop 已经收出来的领圈上
  if (st.collarPoints) addCollarPoints(trim, rig, spec, outset)
  if (st.drawstrings) addDrawstrings(trim, rig, spec, outset)

  // 卫衣是整片袋鼠袋（前片一大块），外套/马甲才是左右两个贴袋
  if (st.kangaroo) addKangarooPocket(b, rig, spec, hemY, outset)
  else if (details.pockets) {
    const pokTop = Math.min(shoulderY - 0.13 * H, hemY + 0.16 * H)
    addPocket(b, rig, spec, pokTop, outset)
  }
}

/** 袖筒：人体与袖子共用 armFrame 轴线，末端可做罗纹收口 */
function addSleeves(
  b: MeshBuilder,
  trim: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  ease: number,
  sleeveLen: number,
  ribbedCuffs: boolean,
  outset: number,
  /** 袖筒跟着尺码放大的倍率（比衣身小一档，避免袖山鼓包） */
  sleeveGirth = 1,
  /** 衬衫式包边袖口：袖筒末端加一圈独立的收口带 */
  cuffBand = false,
) {
  const lm = rig.lm
  const H = lm.H
  for (const side of ['L', 'R'] as const) {
    const { origin, dir, length } = rig.armAxis(side)
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
    const up = new THREE.Vector3().crossVectors(dir, right).normalize()
    const tEnd = clamp(sleeveLen / lm.armLen, 0.18, 1.04)
    const rowsS = 18
    // 袖山顶端只做【浅收口】，不能收成球冠。
    //
    // 袖筒是绕"肩关节→腕"这条 21° 斜轴的圆柱，它的最高点比轴心高 0.402r。
    // 收成球冠（顶端 r 只剩 1.7cm）时，袖子的最高点掉到 137.2cm，
    // 而白T衣身的肩线在 140.45cm —— 中间 3cm 的三角肌整条露在外面，
    // 正面看就是肩头一块肉色缺口（用户反馈的"肩膀处穿模"）。
    //
    // 起点也不能放在肩关节【下方】。tStart=0.04 时袖山圆心在 138.45cm，
    // 最高点只有 141.1cm 且位于 x≈20.7（外侧），而三角肌顶在 (x≈17.6, y≈140.9)：
    // 那一小块既在袖筒的"内侧"、又在衣身肩顶的"外侧"，两头都盖不住，
    // 于是留下一条 1cm 宽、但因为肩头几乎是水平面而被投影成一大片的缺口。
    // 把起点提到肩关节（tStart 略小于 0，即沿臂轴往回 5mm），袖山最高点
    // 抬到 141.9cm 并且横跨 x=14.5~21，三角肌被整个罩住。
    //
    // 顶端保留 78% 半径（≈5.5cm）是"够包住、又不鼓包"的折中：
    // 收得更多肩头会露肉，收得更少袖山会变成一个戳出来的尖角。
    const tStart = -0.01
    const tFull = 0.15
    const domeFloor = 0.78
    let prevS: RingResult | null = null
    let firstS: RingResult | null = null
    for (let j = 0; j <= rowsS; j++) {
      const t = lerp(tStart, tEnd, j / rowsS)
      const base = armRadius(H, lm, t)
      const raw = (base + ease * 0.85) * sleeveGirth + 0.006 + outset
      const dome = t < tFull
        ? lerp(domeFloor, 1, clamp((t - tStart) / (tFull - tStart), 0, 1))
        : 1
      const r = raw * dome
      const center = origin.clone().addScaledVector(dir, t * length)
      // 袖口罗纹：末端 15% 行做环向沟槽
      const cuffT = j / rowsS
      const rib = ribbedCuffs && cuffT > 0.85 ? 0.05 * smooth((cuffT - 0.85) / 0.15) : 0
      const points: THREE.Vector3[] = []
      for (let i = 0; i < 22; i++) {
        const theta = (i / 22) * Math.PI * 2
        const m = 1 - rib * (0.5 + 0.5 * Math.cos(theta * 24))
        points.push(
          center
            .clone()
            .addScaledVector(right, Math.cos(theta) * r * m)
            .addScaledVector(up, Math.sin(theta) * r * m),
        )
      }
      const ring = makeRing(b, points, rig.armWeights(Math.max(0, t), side), j / rowsS)
      if (prevS) b.bridge(prevS.indices, ring.indices)
      else firstS = ring
      prevS = ring
    }
    if (firstS) b.cap(firstS.indices, rig.armWeights(0, side), true)
    // T 恤袖口开口（手臂从袖筒穿出），卫衣/外套保留封口
    const shouldCap = spec.category !== 'tee'
    if (shouldCap && prevS) b.cap(prevS.indices, rig.armWeights(tEnd, side))
    // 衬衫袖口：沿袖轴往回收一圈略大的包边带，袖筒本身不封口
    if (cuffBand && prevS) {
      const center = origin.clone().addScaledVector(dir, tEnd * length)
      const weights = rig.armWeights(tEnd, side)
      let prevC: number[] | null = null
      for (let k = 0; k <= 2; k++) {
        const s = k / 2
        const scale = 1 + 0.055 * Math.sin(s * Math.PI * 0.9)
        const base = center.clone().addScaledVector(dir, -0.034 * H * s)
        const ring = prevS.points.map((p) => {
          const q = p.clone().sub(center).multiplyScalar(scale).add(base)
          return trim.addVertex(q, 0, 0, weights)
        })
        if (prevC) trim.bridge(prevC, ring)
        prevC = ring
      }
    }
  }
}

/**
 * 立体兜帽：从领圈后半段出发，绕头部中心向后上方卷起的壳。
 * 旋转扫掠保证壳面永远与头部椭球保持间隙，不穿模。
 */
function addHood(b: MeshBuilder, rig: BodyRig, edge: THREE.Vector3[]) {
  const lm = rig.lm
  const H = lm.H
  const cy = lm.headCenterY
  const cz = 0.004 * H
  const rows = 10
  const arc = 2.05

  // 后半段领圈（z 略偏后也算），保证兜帽盖到耳侧
  const back = edge.filter((p) => p.z < 0.028 * H)
  if (back.length < 4) return

  let prev: number[] | null = null
  for (let k = 0; k <= rows; k++) {
    const s = k / rows
    const rot = arc * s
    const ring: number[] = []
    for (let i = 0; i < back.length; i++) {
      const p = back[i]
      const r0 = Math.hypot(p.y - cy, p.z - cz)
      const rk = lerp(r0, lm.headR * 1.34, smooth(s))
      let a0 = Math.atan2(p.z - cz, p.y - cy)
      if (a0 < 0) a0 += Math.PI * 2
      const a = a0 + rot
      const x = p.x * lerp(1, 0.84, s)
      const pos = new THREE.Vector3(x, cy + Math.cos(a) * rk, cz + Math.sin(a) * rk)
      const w = smooth(s)
      const weights: SkinWeight[] =
        w < 0.02
          ? [{ bone: 'neck', w: 1 }]
          : [{ bone: 'neck', w: 1 - w }, { bone: 'head', w: w }]
      ring.push(b.addVertex(pos, i / back.length, s, weights))
    }
    if (prev) b.bridge(prev, ring)
    prev = ring
  }
  if (prev) b.cap(prev, [{ bone: 'head', w: 1 }])
}

/** 前片贴袋：以 θ=±0.5 为中心的小片微凸网格，贴着筒身表面 */
function addPocket(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, topY: number, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const rows = 5
  const cols = 4
  const h = 0.062 * H
  const arcW = 0.16 // 口袋覆盖的弧度宽度

  for (const thetaC of [-0.5, 0.5]) {
    let prev: number[] | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = topY - h * t
      const r = garmentRadius(rig, spec, y, outset)
      const ring: number[] = []
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const theta = thetaC + (u - 0.5) * arcW
        // 边缘贴身、中心外凸，像一块缝上去的贴袋
        const bulge = Math.sin(u * Math.PI) * Math.sin(t * Math.PI) * 0.0045
        const pos = new THREE.Vector3(
          Math.sin(theta) * (r.rx + bulge),
          y,
          Math.cos(theta) * (r.rz + bulge),
        )
        ring.push(b.addVertex(pos, 0, 0, rig.torsoWeights(y)))
      }
      if (prev) b.bridge(prev, ring, false)
      prev = ring
    }
  }
  void lm
}

/** 前中纽扣条：独立几何，返回 BufferGeometry 或 null（无纽扣位时） */
function buildButtonStrip(rig: BodyRig, spec: GarmentSpec, outset: number): THREE.BufferGeometry | null {
  const lm = rig.lm
  const H = lm.H
  const isCoat = spec.category === 'coat'
  const hemY = hemFromLength(rig, spec)
  const yStart = lm.shoulderY - 0.075 * H
  const yEnd = hemY + 0.055 * H
  if (yEnd >= yStart - 0.02) return null

  const b = new MeshBuilder(rig.boneIndex)
  const count = Math.max(3, Math.round((yStart - yEnd) / (0.068 * H)))
  const cols = isCoat ? [-0.055, 0.055] : [0]
  const segs = 10
  const rBtn = 0.0062 * H

  for (const col of cols) {
    for (let n = 0; n < count; n++) {
      const y = lerp(yStart, yEnd, count === 1 ? 0.5 : n / (count - 1))
      const r = garmentRadius(rig, spec, y, outset)
      const thetaC = col
      const weights = rig.torsoWeights(y)
      // 纽扣 = 贴着筒身的小圆盘，法线沿径向朝外
      const center = new THREE.Vector3(
        Math.sin(thetaC) * (r.rx + 0.003),
        y,
        Math.cos(thetaC) * (r.rz + 0.003),
      )
      const outward = new THREE.Vector3(Math.sin(thetaC), 0, Math.cos(thetaC)).normalize()
      const refUp = new THREE.Vector3(0, 1, 0)
      const side = new THREE.Vector3().crossVectors(outward, refUp).normalize()
      const upv = new THREE.Vector3().crossVectors(side, outward).normalize()
      const ring: number[] = []
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2
        const p = center
          .clone()
          .addScaledVector(side, Math.cos(a) * rBtn)
          .addScaledVector(upv, Math.sin(a) * rBtn)
        ring.push(b.addVertex(p, i / segs, 0, weights))
      }
      const front: number[] = []
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2
        const p = center
          .clone()
          .addScaledVector(outward, rBtn * 0.22)
          .addScaledVector(side, Math.cos(a) * rBtn)
          .addScaledVector(upv, Math.sin(a) * rBtn)
        front.push(b.addVertex(p, i / segs, 1, weights))
      }
      b.bridge(ring, front, false)
      b.cap(front, weights)
    }
  }
  return b.build()
}

/** 连衣裙：上身筒 + 腰线以下接裙摆，一体生成 */
function buildDress(b: MeshBuilder, trim: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 48
  const ease = spec.ease / 100 / (2 * Math.PI)
  const shoulderY = lm.shoulderY
  const waistY = lm.waistY
  const st = structureOf(spec)
  // 连衣裙衣长从肩点量到裙摆，最长到踝上
  const hemY = clamp(
    shoulderY - spec.length / 100,
    lm.ankleY + 0.06 * H,
    waistY - 0.1 * H,
  )
  const hemR = Math.max(spec.hem / 100 / (2 * Math.PI), lm.hipR.rx + 0.05)
  const pleats = Math.max(0, Math.round(spec.pleats))

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 主筒身：肩到腰走上衣轮廓，腰以下展开为裙摆
  const rows = 34
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    const points: THREE.Vector3[] = []
    let rx: number
    let rz: number
    if (y > waistY) {
      const r = garmentRadius(rig, spec, y, outset)
      rx = r.rx
      rz = r.rz
    } else {
      const ts = clamp((waistY - y) / (waistY - hemY || 1), 0, 1)
      const spread = Math.pow(ts, 0.9)
      const r = hemRadius(rig, y, ease, outset, lerp(lm.waistR.rx, hemR, spread), lerp(lm.waistR.rz, hemR * 0.86, spread))
      rx = r.rx
      rz = r.rz
    }
    const pleatAmp = pleats > 0 ? 0.065 * smooth(clamp((waistY - y) / (0.12 * H), 0, 1)) : 0
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 刀褶：余弦的峰谷做锐化（褶脊窄、褶谷宽），才像烫过的百褶，
      // 原先纯正弦起伏读起来只是"布料有点毛边"
      const wave = Math.cos(theta * pleats)
      const knife = wave >= 0 ? Math.pow(wave, 0.55) : -Math.pow(-wave, 0.55)
      const m = 1 + pleatAmp * knife
      points.push(new THREE.Vector3(Math.sin(theta) * rx * m, y, Math.cos(theta) * rz * m))
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口（连衣裙通常圆领/V 领，不做兜帽）
  const capRows = 9
  const shR = garmentRadius(rig, spec, shoulderY, outset)
  const neckX = lm.neckR.rx + ease * 0.55 + 0.008
  const neckZ = lm.neckR.rz + ease * 0.55 + 0.008
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  const vDepth = spec.collar === 'v' ? 0.075 * H : 0
  let last: RingResult | null = prev
  for (let k = 1; k <= capRows; k++) {
    const s = k / capRows
    const e = smooth(s)
    const y = shoulderY + rise * e
    const rx = lerp(shR.rx, neckX, e)
    const rz = lerp(shR.rz, neckZ, e)
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const front = Math.max(0, Math.cos(theta))
      const dip = k === capRows ? vDepth * front ** 2.2 : 0
      points.push(new THREE.Vector3(Math.sin(theta) * rx, y - dip, Math.cos(theta) * rz))
    }
    const ring = makeRing(b, points, weightAt(shoulderY), s)
    if (last) b.bridge(last.indices, ring.indices)
    last = ring
  }

  // 领口滚边
  if (last) {
    const bandH = 0.008 * H
    let ribPrev = last
    for (let k = 1; k <= 3; k++) {
      const s = k / 3
      const scale = 1 + 0.06 * Math.sin(s * Math.PI * 0.8)
      const points = last.points.map(
        (p) => new THREE.Vector3(p.x * scale, p.y + bandH * s, p.z * scale),
      )
      const ring = makeRing(b, points, weightAt(shoulderY), 1 + s * 0.05)
      b.bridge(ribPrev.indices, ring.indices)
      ribPrev = ring
    }
  }

  // 腰节：连衣裙的上下身接缝，一道窄带把腰线显出来（否则整件是一条直筒）
  if (st.waistband) addTorsoBand(trim, rig, spec, waistY, 0.008 * H, 0.006, outset)

  // 吊带/短袖
  const sleeveLen = spec.sleeve / 100
  if (sleeveLen > 0.02) {
    addSleeves(
      b,
      trim,
      rig,
      spec,
      ease,
      sleeveLen,
      false,
      outset,
      1 + (girthScale(rig, spec) - 1) * 0.65 + 0.06 * looseness(spec),
    )
  }
}

function buildPants(b: MeshBuilder, trim: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const st = structureOf(spec)
  const SEG = 40
  const ease = spec.ease / 100 / (2 * Math.PI)
  const isShorts = spec.category === 'shorts'
  const girth = girthScale(rig, spec)
  const waistY = lm.waistY + 0.01 * H
  // hemFloor 是「最低能到哪」（最长），hemCeil 是「最高能到哪」（最短）。
  // 这两个边界原先都写反了：短裤的 hemFloor 被抬到胯骨以上、hemCeil 又落在膝盖，
  // 于是 clamp 出来永远等于膝盖高度，短裤渲染成一条及膝裙，裤腿长度还算成负数。
  const hemFloor = isShorts ? lm.kneeY + 0.02 * H : lm.ankleY - 0.02 * H
  const hemCeil = isShorts ? lm.crotchY + 0.02 * H : lm.kneeY
  const hemY = clamp(waistY - spec.length / 100, hemFloor, hemCeil)
  // 分腿点取【真实裆点】而不是股骨关节：股骨关节在 54%H，真实裆点在 49%H，
  // 差 8cm。按股骨关节分腿，裆部那 8cm 就没有任何裤片覆盖，里面的内裤直接露出来
  // （深度图实测裆中心人体比裤面靠前 62mm）。从真实裆点往上一点点分腿，
  // 髋筒在下方多留一截把裆部盖住，裤腿从裆点开始往下长。
  const splitY = lm.perineumY + 0.002 * H
  // 裤脚高于分腿点（超短裤 / 贴身内裤）时不该再造裤腿：从分腿点往上"倒长"
  // 会得到一个反锥体，顶点贴在髋骨外侧，被 thigh 骨一转就顶出外衣。
  // 基础黑短裤从浅色衬衫腰口翻出来，一半就是这个反锥体造成的。
  const hasLegs = hemY < splitY - 0.004 * H
  const split = hasLegs ? splitY : hemY

  // ---- 髋部：单筒，从腰到分腿点 ----
  const hipRows = 12
  const hipBottom = hasLegs ? split - 0.02 * H : hemY
  let prev: RingResult | null = null
  let hipFirst: RingResult | null = null
  for (let j = 0; j <= hipRows; j++) {
    const t = j / hipRows
    const y = lerp(waistY, hipBottom, t)
    // 直接用实测轮廓。原先这里用「参数 hipR 的保底半径」防止臀部穿模，
    // 但 hipR 是用户 hip 参数（94cm）算的椭圆，比资产实测的腰/髋截面大 2.5cm，
    // 于是短裤腰口被撑到比贴身 T 恤还宽，深色短裤就从 T 恤里翻出来
    // （渲染图里腰上一圈锯齿状黑洞就是这个）。实测轮廓本身已经含臀部外凸，
    // 保底不再需要。
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 髋筒只到裆部附近，那里身体还是单一团块，用实测轮廓即可。
      // 不加"分腿点以下的椭圆过渡"——那会把髋筒前片撑成裙摆。
      const r = rig.bodyRadiusAt(y, theta) * girth + FABRIC_CLEARANCE + outset
      points.push(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r))
    }
    const ring = makeRing(b, points, rig.torsoWeights(y), t)
    if (prev) b.bridge(ring.indices, prev.indices)
    else hipFirst = ring
    prev = ring
  }
  if (hipFirst) b.cap(hipFirst.indices, rig.torsoWeights(waistY))
  if (prev) b.cap(prev.indices, rig.torsoWeights(hipBottom), true)

  // 腰头：沿腰口往上一圈略厚的独立带，把"裤子"和"筒身"分开
  if (st.waistband && hipFirst) {
    addRingBand(trim, hipFirst, 0.028 * H, 0.006, rig.torsoWeights(waistY), 1)
  }
  // 裤门襟：腰口到裆点的窄条（拉链门襟的视觉替代）
  if (st.fly) {
    const yTop = waistY - 0.004 * H
    const yBot = Math.max(split + 0.012 * H, yTop - 0.12 * H)
    addVerticalStrip(trim, rig, spec, yTop, yBot, 0.05, 0.006, outset)
  }

  // ---- 分腿：从髋部内部起筒，往下到裤脚 ----
  const rows = 26
  // 腿管中心取实测股骨位。原先写 hipR.rx*0.46 = 6.4cm，实测股骨在 8.8cm——
  // 中心偏内 2cm，两条腿管就在中间粘成一整块，同时外侧盖不住大腿（露肉）。
  const xLeg = lm.thighCx
  // hasLegs 为假时整段跳过：髋筒本身已经到裤脚，再往上长一段裤腿只会得到反锥体
  const legSides: ('L' | 'R')[] = hasLegs ? ['L', 'R'] : []
  for (const side of legSides) {
    const sign = side === 'L' ? 1 : -1
    let prevLeg: RingResult | null = null
    let legFirst: RingResult | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = lerp(split, hemY, t)
      const st = smooth(t)
      const cl = ease + FABRIC_CLEARANCE + outset
      // 腿管按实测腿型取点：每个高度直接读这条腿的中心与半轴。
      // 原先用"整身按角度轮廓"在腿区是错的（两腿之间是空的），
      // 也不再用一个固定椭圆套整条腿（顶部会比髋还宽、外侧又盖不住）。
      const leg = rig.legAt(y)
      // 腿管外侧不能超过髋部实测轮廓：髋筒和腿管在裆部附近是重叠的两层，
      // 腿管只要比髋筒宽一点点，就会在侧面翻出一片"裙边"（浅色上衣盖不住，
      // 渲染出来是白 T 下摆上的黑三角）。
      const outerBody = rig.bodyRadiusAt(y, Math.PI / 2)
      // 腿管外侧不能超过髋部实测轮廓：髋筒和腿管在裆部附近是重叠的两层，
      // 腿管只要比髋筒宽一点点，就会在侧面翻出一片"裙边"（浅色上衣盖不住，
      // 渲染出来是白 T 下摆上的黑三角）。
      // 这个限制只对裆部附近（t < 0.35）生效：再往下已经没有髋筒，
      // 继续按髋部轮廓夹住会把阔腿裤的裤脚压回直筒。
      const nearCrotch = Math.min(leg.rx, Math.max(0.02, outerBody - leg.cx))
      const baseW = lerp(nearCrotch, leg.rx, smooth(clamp(t / 0.35, 0, 1)))
      // 阔腿/工装裤：松量越大裤脚越放（spec.ease 5-6 的窄脚牛仔裤保持原样）。
      // 早先长裤一律按腿型收细，档案里的"高腰阔腿裤"渲染出来是直筒裤。
      const wide = isShorts ? 0 : smooth(clamp((spec.ease - 5) / 7, 0, 1))
      // 直筒裤：膝下不再顺着小腿继续收细。只按腿型取点，直筒西裤、工装裤也会
      // 渲染成紧身裤；这里按松量抬高膝下宽度的下限，小腿处留出裤管的空间。
      const belowKnee = isShorts ? 0 : smooth((lm.kneeY - y) / (0.16 * H))
      const kneeR = rig.legAt(lm.kneeY).rx
      const baseW2 = lerp(baseW, Math.max(baseW, kneeR * (0.92 + 0.08 * wide)), belowKnee * 0.55)
      const widthRatio = baseW2 / Math.max(baseW, 1e-6)
      const flare = isShorts ? 1 + 0.05 * st : 1 + 0.45 * wide * st
      const cx = sign * lerp(leg.cx, leg.cx * 0.94, st)
      const cz = leg.cz
      // 硬下限：布面无论如何不能窄于大腿本身（和 shellRadius 里的 max(bodyR, …) 同理）。
      // 上面的 nearCrotch 为了不翻出"裙边"会把腿管外侧夹到髋轮廓以内，
      // 尺码偏小时就夹到比大腿还窄，肉正好从裤管外侧顶出来（实测余量 0mm）。
      // 腿管中心还比大腿中心内收了 6%，这段内收也要补回来。
      const legFloor = leg.rx + cl + Math.max(0, leg.cx - Math.abs(cx))
      const rx = Math.max(baseW2 * girth * flare + cl, legFloor)
      const rz = Math.max(leg.rz * girth * flare * widthRatio + cl, leg.rz + cl)
      const kneePinch = isShorts
        ? 0
        : Math.exp(-Math.pow((y - lm.kneeY) / (0.06 * H), 2)) * 0.04
      const points: THREE.Vector3[] = []
      // 膝线微收是"裤型"的一部分，但不能收到比腿还窄，否则膝盖顶出来
      const m = 1 - kneePinch
      const rxA = Math.max(rx * m, leg.rx + cl)
      const rzA = Math.max(rz * m, leg.rz + cl)
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        points.push(
          new THREE.Vector3(cx + Math.sin(theta) * rxA, y, cz + Math.cos(theta) * rzA),
        )
      }
      const weights = pantsWeights(rig, y, side, waistY, hemY)
      const ring = makeRing(b, points, weights, t)
      if (prevLeg) b.bridge(ring.indices, prevLeg.indices)
      else legFirst = ring
      prevLeg = ring
    }
    if (legFirst) b.cap(legFirst.indices, pantsWeights(rig, split, side, waistY, hemY))
    if (prevLeg) {
      b.cap(prevLeg.indices, pantsWeights(rig, hemY, side, waistY, hemY), true)
      // 牛仔裤脚翻边：沿裤脚往上 2.5cm 的一圈，明暗分界就是"卷边"
      if (st.hemCuff) {
        addRingBand(trim, prevLeg, 0.025 * H, 0.003, pantsWeights(rig, hemY, side, waistY, hemY), 1)
      }
    }
  }
}

function pantsWeights(
  rig: BodyRig,
  y: number,
  side: 'L' | 'R',
  waistY: number,
  hemY: number,
): SkinWeight[] {
  const t = clamp((waistY - y) / (waistY - hemY || 1), 0, 1)
  const chain = ['hips', `thigh${side}`, `shin${side}`, `foot${side}`]
  const x = t * (chain.length - 1)
  const i0 = Math.min(chain.length - 2, Math.floor(x))
  const f = smooth(x - i0)
  if (f <= 0.001) return [{ bone: chain[i0], w: 1 }]
  if (f >= 0.999) return [{ bone: chain[i0 + 1], w: 1 }]
  return [
    { bone: chain[i0], w: 1 - f },
    { bone: chain[i0 + 1], w: f },
  ]
}

function buildSkirt(b: MeshBuilder, trim: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const st = structureOf(spec)
  const SEG = 64
  const ease = spec.ease / 100 / (2 * Math.PI)
  const waistY = lm.waistY + 0.012 * H
  const hemY = clamp(waistY - spec.length / 100, lm.kneeY - 0.05 * H, waistY - 0.12 * H)
  const rows = 20
  const hemR = Math.max(spec.hem / 100 / (2 * Math.PI), lm.hipR.rx + 0.04)
  const pleats = Math.max(0, Math.round(spec.pleats))
  const weights = rig.torsoWeights(waistY)

  let prev: RingResult | null = null
  let first: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(waistY, hemY, t)
    const spread = Math.pow(t, 0.9)
    const r = hemRadius(
      rig,
      y,
      ease,
      outset,
      lerp(lm.waistR.rx, hemR, spread),
      lerp(lm.waistR.rz, hemR * 0.86, spread),
    )
    const pleatAmp = pleats > 0 ? 0.075 * smooth(t) : 0
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 刀褶：峰谷锐化，褶脊窄、褶谷宽（见 buildDress 处的说明）
      const wave = Math.cos(theta * pleats)
      const knife = wave >= 0 ? Math.pow(wave, 0.55) : -Math.pow(-wave, 0.55)
      const m = 1 + pleatAmp * knife
      points.push(new THREE.Vector3(Math.sin(theta) * r.rx * m, y, Math.cos(theta) * r.rz * m))
    }
    const ring = makeRing(b, points, weights, t)
    if (prev) b.bridge(prev.indices, ring.indices)
    else first = ring
    prev = ring
  }

  // 腰头：比裙身收窄一圈的独立带，腰口与褶面有了明确分界
  if (st.waistband && first) {
    addRingBand(trim, first, 0.032 * H, 0.006, weights, 1)
  }
}

/* ------------------------------------------------------------ 结构件生成 */

/**
 * 沿一条已有的截面环再生一圈略外扩的带（腰头 / 裤脚翻边）。
 *
 * 直接复用它所在的环，而不是另算一遍半径：腰头必须和裤身严丝合缝，
 * 单独按 body/档案围度重算会差出几毫米，正面看就是腰口错位。
 */
function addRingBand(
  b: MeshBuilder,
  ring: RingResult,
  height: number,
  lift: number,
  weights: SkinWeight[],
  dir: 1 | -1 = 1,
) {
  const c = new THREE.Vector3()
  for (const p of ring.points) c.add(p)
  c.multiplyScalar(1 / ring.points.length)
  let prev = ring.indices
  for (let k = 1; k <= 2; k++) {
    const s = k / 2
    const y = ring.points[0].y + dir * height * s
    const idx: number[] = []
    for (const p of ring.points) {
      const r = Math.hypot(p.x - c.x, p.z - c.z)
      const scale = (r + lift) / (r || 1)
      idx.push(
        b.addVertex(
          new THREE.Vector3(c.x + (p.x - c.x) * scale, y, c.z + (p.z - c.z) * scale),
          0, 0, weights,
        ),
      )
    }
    b.bridge(prev, idx)
    prev = idx
  }
}

/** 绕躯干截面的一圈带（大衣腰带 / 连衣裙腰节）。按档案尺码倍率取半径 */
function addTorsoBand(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  yc: number,
  halfH: number,
  lift: number,
  outset: number,
) {
  const girth = girthScale(rig, spec)
  const SEG = 48
  let prev: number[] | null = null
  for (let j = 0; j <= 2; j++) {
    const y = yc + halfH - 2 * halfH * (j / 2)
    const ring: number[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * TWO_PI
      ring.push(b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, lift), 0, 0, rig.torsoWeights(y)))
    }
    if (prev) b.bridge(prev, ring)
    prev = ring
  }
}

/** 前中线竖直条：门襟 / 拉链 / 裤门襟。中间凸起、边缘收回，读成缝上去的一条 */
function addVerticalStrip(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  yTop: number,
  yBot: number,
  halfAngle: number,
  lift: number,
  outset: number,
) {
  const girth = girthScale(rig, spec)
  const rows = 14
  const cols = 3
  let prev: number[] | null = null
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    const y = lerp(yTop, yBot, v)
    const ring: number[] = []
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const theta = (u - 0.5) * 2 * halfAngle
      const edge = 1 - Math.pow(Math.abs(u - 0.5) * 2, 3)
      ring.push(
        b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, lift * edge), 0, 0, rig.torsoWeights(y)),
      )
    }
    if (prev) b.bridge(prev, ring, false)
    prev = ring
  }
}

/** 平驳领：左右两片从上宽下窄的翻折面，外沿离开身体形成折边 */
function addLapels(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const rows = 8
  const cols = 5
  const yTop = lm.shoulderY - 0.03 * H
  const yBot = Math.max(lm.chestY - 0.07 * H, hemFromLength(rig, spec) + 0.12 * H)
  for (const sign of [1, -1] as const) {
    let prev: number[] | null = null
    for (let j = 0; j <= rows; j++) {
      const v = j / rows
      const y = lerp(yTop, yBot, v)
      // 上宽下窄：领口附近横向铺开到肩前，到驳点收成一条线
      const span = lerp(0.62, 0.12, Math.pow(smooth(v), 0.8))
      const ring: number[] = []
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const theta = sign * (0.1 + span * u)
        // 翻折边离身体更远：内侧 4mm，外沿 1.7cm，形成一道有厚度的折面
        const lift = 0.004 + 0.013 * smooth(u) * (1 - 0.3 * v)
        ring.push(b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, lift), 0, 0, rig.torsoWeights(y)))
      }
      if (prev) b.bridge(prev, ring, false)
      prev = ring
    }
  }
}

/** 门襟：从上胸到衣摆的一条略凸竖条（风衣/大衣/西装） */
function addPlacket(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, hemY: number, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const yTop = lm.shoulderY - 0.085 * H
  const yBot = hemY + 0.02 * H
  if (yBot >= yTop - 0.04 * H) return
  // 半角 0.1 rad ≈ 前胸 3cm 宽的门襟（0.03 只有 9mm，太窄看不出是门襟）
  addVerticalStrip(b, rig, spec, yTop, yBot, 0.1, 0.006, outset)
}

/** 拉链：窄条 + 金属拉头（连帽冲锋衣） */
function addZipper(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, hemY: number, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const yTop = lm.shoulderY - 0.09 * H
  const yBot = hemY + 0.02 * H
  if (yBot >= yTop - 0.04 * H) return
  addVerticalStrip(b, rig, spec, yTop, yBot, 0.022, 0.004, outset)
  // 拉头：胸线上一小块金属板
  const z = torsoPoint(rig, spec, lm.chestY, 0, girth, outset, 0.016).z
  const w = 0.016 * H
  const h = 0.026 * H
  let prev: number[] | null = null
  for (let j = 0; j <= 2; j++) {
    const y = lm.chestY + h / 2 - h * (j / 2)
    const ring: number[] = []
    for (let i = 0; i <= 2; i++) {
      const x = -w / 2 + w * (i / 2)
      ring.push(b.addVertex(new THREE.Vector3(x, y, z), 0, 0, rig.torsoWeights(y)))
    }
    if (prev) b.bridge(prev, ring, false)
    prev = ring
  }
}

/** 腰带 + 方形带扣（长风衣/大衣）：腰线以上一个明确的束腰结构 */
function addBelt(
  b: MeshBuilder,
  metal: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  outset: number,
) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  addTorsoBand(b, rig, spec, lm.waistY, 0.024 * H, 0.008, outset)
  // 带扣：正面一块金属方板
  const z = torsoPoint(rig, spec, lm.waistY, 0, girth, outset, 0.02).z
  const w = 0.05 * H
  const h = 0.055 * H
  let prev: number[] | null = null
  for (let j = 0; j <= 2; j++) {
    const y = lm.waistY + h / 2 - h * (j / 2)
    const ring: number[] = []
    for (let i = 0; i <= 2; i++) {
      const x = -w / 2 + w * (i / 2)
      ring.push(metal.addVertex(new THREE.Vector3(x, y, z), 0, 0, rig.torsoWeights(y)))
    }
    if (prev) metal.bridge(prev, ring, false)
    prev = ring
  }
}

/** 衬衫领尖：从领圈前段向两肩斜下的两片尖领 */
function addCollarPoints(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const rows = 3
  const cols = 4
  const yTop = lm.neckY - 0.01 * H
  const yBot = lm.shoulderY - 0.05 * H
  for (const sign of [1, -1] as const) {
    let prev: number[] | null = null
    for (let j = 0; j <= rows; j++) {
      const v = j / rows
      const y = lerp(yTop, yBot, v)
      // 领尖向下逐渐张开，形成翻折的三角
      const span = lerp(0.2, 0.52, v)
      const ring: number[] = []
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const theta = sign * lerp(0.12, span, u)
        const lift = 0.007 + 0.007 * smooth(u)
        ring.push(b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, lift), 0, 0, rig.torsoWeights(y)))
      }
      if (prev) b.bridge(prev, ring, false)
      prev = ring
    }
  }
}

/** 卫衣抽绳：从帽口前缘垂下的两条细带 */
function addDrawstrings(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const y0 = lm.neckY - 0.015 * H
  const len = 0.15 * H
  const w = 0.007 * H
  for (const sign of [1, -1] as const) {
    let prev: number[] | null = null
    for (let j = 0; j <= 8; j++) {
      const v = j / 8
      const y = y0 - len * v
      const z = torsoPoint(rig, spec, y, 0, girth, outset, 0.01 + 0.004 * v).z
      const x0 = sign * 0.032 * H
      const ring: number[] = []
      for (const dx of [-w, w]) {
        ring.push(
          b.addVertex(
            new THREE.Vector3(x0 + dx, y + 0.006 * H * Math.sin(v * Math.PI), z),
            0, 0, rig.torsoWeights(y),
          ),
        )
      }
      if (prev) b.bridge(prev, ring, false)
      prev = ring
    }
  }
}

/** 卫衣袋鼠袋：前片一整块通袋（比左右两个贴袋更接近实物） */
function addKangarooPocket(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  hemY: number,
  outset: number,
) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const topY = hemY + 0.19 * H
  const h = Math.min(0.11 * H, topY - hemY - 0.015 * H)
  if (h < 0.03 * H) return
  const rows = 6
  const cols = 10
  // 半角 0.85 rad ≈ 前片 27cm 宽的通袋（0.4 只有 12cm，像个小贴袋）
  const halfArc = 0.85
  let prev: number[] | null = null
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    const y = topY - h * v
    const ring: number[] = []
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const theta = (u - 0.5) * 2 * halfArc
      // 边缘贴住衣身、中心略微鼓起，袋口下沿收进一点
      const edge = Math.sin(u * Math.PI)
      const bulge = 0.004 + 0.005 * edge * Math.sin(Math.min(1, v * 1.3) * Math.PI)
      ring.push(b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, bulge), 0, 0, rig.torsoWeights(y)))
    }
    if (prev) b.bridge(prev, ring, false)
    prev = ring
  }
}
