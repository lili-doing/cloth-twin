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

/** AI 平铺外套在试穿时用完整程序化肩袖作为中间适配模板。 */
export const isCoatTryOnTemplate = (spec: GarmentSpec) =>
  !!spec.aiModelUrl && spec.category === 'coat' && !!spec.photoTextureUrl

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
  const base = { buttons: false, pockets: false, ribbedHem: false, ribbedCuffs: false, fittedWaist: false }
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

/** 棕色皮革腰带材质：深咖啡色、半哑光，比布料更硬朗 */
let leatherMat: THREE.MeshStandardMaterial | null = null
function beltLeatherMaterial(): THREE.MeshStandardMaterial {
  if (!leatherMat) {
    leatherMat = new THREE.MeshStandardMaterial({
      color: '#5B3522',
      roughness: 0.58,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  }
  return leatherMat
}

/** 茶歇裙皮带扣：金色比通用银灰五金更醒目，只用于连衣裙，不影响大衣带扣 */
let dressBuckleMat: THREE.MeshStandardMaterial | null = null
function dressBuckleMaterial(): THREE.MeshStandardMaterial {
  if (!dressBuckleMat) {
    dressBuckleMat = new THREE.MeshStandardMaterial({
      color: '#D9AE45',
      roughness: 0.32,
      metalness: 0.72,
      side: THREE.DoubleSide,
    })
  }
  return dressBuckleMat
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
  fittedWaist: boolean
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
    // 只有衬衫需要一条压襟布。外套正面交给驳领 + 纽扣 + 腰带：
    // 大衣再叠一条 6cm 宽的深色压襟布，和驳领连起来就是正面那个"箭头"。
    placket: spec.category === 'shirt',
    zipper: coat && hood,
    // 羽绒：涤纶 + 无袖马甲或连帽外套，做横向绗缝段
    quilt: polyester && (spec.category === 'vest' || (coat && hood)),
    collarPoints: spec.collar === 'shirt' || spec.category === 'shirt',
    cuffs: spec.category === 'shirt',
    drawstrings: spec.category === 'hoodie',
    kangaroo: spec.category === 'hoodie',
    waistband: spec.category === 'skirt' || spec.category === 'dress' || bottom,
    fly: bottom,
    hemCuff: bottom && spec.material === 'denim',
    // 修身细腰：优先读 details.fittedWaist。但用户浏览器里的旧存档是加这个
    // 标记之前建档的，spec.details 没有 fittedWaist → 会走 waistband 分支生成
    // 同色布腰带（看着就是"白色一圈"，看不到棕色皮带）。茶歇裙的身份由
    // 品类+碎花图案唯一确定，用它兜底，老存档不改数据也能拿到皮带和收腰。
    fittedWaist:
      spec.category === 'dress' &&
      (!!resolveDetails(spec).fittedWaist || spec.pattern === 'floral'),
  }
}

/**
 * 上衣主筒在 (y, θ) 处的布面半径。
 *
 * buildTop 的筒身并不是单纯的 shellRadius：宽松款在腰线以下还有一层下摆悬垂
 * （hang），并沿 θ 做 7 波调制（drape）；羽绒款还有充绒格（quilt）。
 * 门襟、驳领、腰带、口袋这些结构件必须和衣身用同一个函数取面——
 * 早先它们只按 shellRadius 取点，在衣摆附近和衣身差出 1~2cm：
 * 门襟陷进布料里、口袋浮在衣服外面 5cm，光照下就是用户看到的
 * "浅色贴片"和那两条竖着的悬空布条。
 */
function topBodyRadius(
  rig: BodyRig,
  spec: GarmentSpec,
  y: number,
  theta: number,
  girth: number,
  outset: number,
): number {
  const lm = rig.lm
  const H = lm.H
  const fit = fitOf(spec)
  // 悬垂量按品类给：T 恤几乎不离身，衬衫留褶量，卫衣/大衣从胸线往下逐渐离身。
  // 起点必须落在【胸线】，不能落在腰线：从腰线起垂，腰窝那一圈还是被身体带着
  // 收进去，大衣/卫衣穿起来仍然是收腰的连衣裙。早先只有"非 T 恤/衬衫/马甲"
  // 才下垂，衬衫的悬垂恒为 0——这正是衬衫穿起来和 T 恤一模一样的一半原因。
  const hang = fit.hang * smooth((lm.chestY + 0.02 * H - y) / (0.20 * H))
  const drape = smooth((lm.hipY - y) / (0.22 * H)) * 0.006
  // 胸线以上把倍率平滑收到肩部倍率（与 buildTop 的肩圈一致）
  const toShoulder = smooth(clamp((y - lm.chestY) / Math.max(lm.shoulderY - lm.chestY, 1e-3), 0, 1))
  const rowGirth = lerp(girth, 1 + (girth - 1) * 0.55, toShoulder)
  const quilt = structureOf(spec).quilt
    ? 0.013 * (0.5 + 0.5 * Math.cos((y / (0.085 * H)) * TWO_PI))
    : 0
  let r =
    (shellRadius(rig, spec, y, theta, rowGirth, outset) + hang + quilt) *
    (1 + drape * Math.sin(theta * 7 + 0.6))

  // 三角肌露肉：主筒身一路只用 radiusAtTheta（躯干截面），它排除了手臂，
  // 而三角肌的实测尖峰在 θ≈113°/248° 能到 20cm（躯干侧面只有 13.5cm）。
  // 肩线下方这几厘米里，光靠筒身截面就会在肩头外侧留一块布盖不到的肉，
  // 渲染出来就是肩缝下方一颗米色三角尖（正面/背面都能看到）。
  // 在肩线附近平滑并上【含三角肌】的肩部截面；淡出到胸线，避免出现一圈
  // 突兀的"肩章台面"。softMax 让切换连续，不会在布面上留硬折。
  const deltoid = smooth(clamp((y - (lm.shoulderY - 0.075 * H)) / (0.075 * H), 0, 1))
  if (deltoid > 1e-3) {
    const shoulderNeed = rig.shoulderRadiusAt(y, theta) * rowGirth + FABRIC_CLEARANCE + outset
    const diff = shoulderNeed - r
    if (diff > 0) {
      const soft = 0.006
      r += 0.5 * (diff * deltoid + Math.sqrt(diff * diff * deltoid * deltoid + soft * soft)) - 0.5 * soft
    }
  }
  return r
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
  const r = topBodyRadius(rig, spec, y, theta, girth, outset) + lift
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
export const FABRIC_CLEARANCE = 0.004

/**
 * 层间外扩量（米，半径方向）。
 *
 * 同一具身体上叠穿时，外层必须比内层大出这么多，否则内层会从外层里顶出来——
 * 深色内衣/基础短裤从浅色外衣里冒出来，就是用户看到的"黑色穿模"。
 *
 * 注意不能只用一个固定常量：每件衣服的围度倍率不同，白 T 比西裤大 4 个百分点，
 * 在人体最宽处是 6mm，到了腰腹只剩 1-2mm。两件围度接近时会几乎共面，
 * 光栅化时谁在前看运气，渲染成腰上一圈白色锯齿。
 * 所以 viewer 按【外层布面 ≥ 内层布面 + LAYER_GAP】逐层累加，
 * 用叠穿重叠区里人体最薄截面的半径折算成每层的 outset（见 viewer 的 rebuildGarments）。
 *
 * 取 12mm 而不是贴身间隙的量级：下装的松量是"整段加常量"（cl 里换算成半径），
 * 上衣的松量是"按人体半径成比例放大"，在裆前这种只有 4~5cm 半径的薄截面上，
 * 成比例放大只能多出 2mm，常量松量却有 9.5mm——外层会反过来落进内层里面。
 * 12mm 保证这一处也稳稳盖住，同时厚度在腰腹只有 1.8cm，肉眼仍是合体。
 */
export const LAYER_GAP = 0.012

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
  const p = rig.params
  // 对照基准是【人体参数围度】而不是网格实测半径。
  // 人体网格是同一件资产做的统一缩放，胸围折算只有约 81cm，而参数写着 92cm；
  // 早先拿成衣围度和实测半径比，每件衣服都被当成"比人体大 11cm"，
  // 整体放大 10~15%——白 T 下摆凸成一条白色翻边、大衣肩下撑成罩袍，都源于此。
  // 人体参数才是档案尺码的对照基准，网格半径只负责形状。
  const ratioCm = (bodyCm: number, garmentCm: number, withEase: boolean) => {
    const body = Math.max(bodyCm, 1)
    const target = Math.max(garmentCm, body + (withEase ? spec.ease : 0))
    return target / body
  }
  const isBottom = spec.category === 'pants' || spec.category === 'shorts' || spec.category === 'skirt'
  // 下装的腰围、臀围各自和人体同部位比，取大值：
  // 只取腰围，臀围大的裤型会被髋部顶住；只取臀围，腰头又会松出一圈。
  // 下装不带 ease——髋筒/腿管的 cl 里已经单独加了 ease，再算一次就是双重松量。
  const ratio = isBottom
    ? Math.max(ratioCm(p.waist, spec.waist, false), ratioCm(p.hip, spec.hip, false))
    : ratioCm(p.chest, spec.chest, true)
  return clamp(ratio, 1, 1.6)
}

/**
 * 品类的版型档案。
 *
 * 早先所有上衣共用"spec.ease → 松量权重"这唯一一条曲线：衬衫 ease 9~10 只比
 * 贴身阈值高 1~2cm，权重几乎为 0；卫衣/大衣的权重也只到 0.6。于是不同品类
 * 穿在同一具身体上都是同一条贴着胸腰的筒，下摆都落在同一处、领口都是同一圈
 * 紧箍，远看就是同一件——用户说的"所有类型的衣服穿身上都一样"。
 *
 * 所以每个品类给一份版型下限：松量权重、下摆悬垂、下摆外扩、领口放宽、
 * 前领下降、袖肥。spec.ease 只在这个下限之上继续加松，不能把衬衫再压回贴身。
 */
interface FitProfile {
  /** 松量权重下限：0 = 贴身，1 = 完全不跟身体收腰 */
  loose: number
  /** 腰线以下的悬垂外扩（米，半径方向） */
  hang: number
  /** 下摆最小外扩（米，半径方向）：档案没给更大的 hem 时的品类基础廓形 */
  flare: number
  /** 领口在脖子外再放宽多少（米） */
  neckPad: number
  /** 圆领/领口前沿比后领低多少（H 的比例） */
  neckDrop: number
  /** 袖肥增量（半径比例） */
  sleevePad: number
}

const FIT: Record<Category, FitProfile> = {
  // T 恤是真的贴身：不下垂、领口开大、前领压低，一眼是"圆领短袖"
  tee: { loose: 0.3, hang: 0.010, flare: 0.003, neckPad: 0.018, neckDrop: 0.026, sleevePad: 0 },
  // 衬衫是"合体"不是"紧身"：腰上要留褶量，前门襟压一条布
  shirt: { loose: 0.5, hang: 0.024, flare: 0.008, neckPad: 0.016, neckDrop: 0.018, sleevePad: 0.008 },
  // 针织衫比衬衫再松一档，下摆自然垂坠
  sweater: { loose: 0.6, hang: 0.030, flare: 0.010, neckPad: 0.022, neckDrop: 0.026, sleevePad: 0.016 },
  // 卫衣是整件箱型：不跟身体收腰，袖子也肥一圈
  hoodie: { loose: 0.85, hang: 0.040, flare: 0.014, neckPad: 0.026, neckDrop: 0.012, sleevePad: 0.026 },
  // 连衣裙上身合体、下摆交给裙摆（buildDress 另算）
  dress: { loose: 0.35, hang: 0.010, flare: 0.004, neckPad: 0.020, neckDrop: 0.024, sleevePad: 0.01 },
  // 大衣/风衣：最松，胸线以下基本直身，下摆外扩；驳领外套开一个 V 形领口
  coat: { loose: 0.9, hang: 0.045, flare: 0.022, neckPad: 0.018, neckDrop: 0.038, sleevePad: 0.040 },
  // 马甲：箱型、无袖，领口开大
  vest: { loose: 0.65, hang: 0.030, flare: 0.010, neckPad: 0.024, neckDrop: 0.026, sleevePad: 0 },
  pants: { loose: 0, hang: 0, flare: 0, neckPad: 0, neckDrop: 0, sleevePad: 0 },
  skirt: { loose: 0, hang: 0, flare: 0, neckPad: 0, neckDrop: 0, sleevePad: 0 },
  shorts: { loose: 0, hang: 0, flare: 0, neckPad: 0, neckDrop: 0, sleevePad: 0 },
}

function fitOf(spec: GarmentSpec): FitProfile {
  const base = FIT[spec.category] ?? FIT.tee
  // 平铺运动外套不是长风衣：收掉箱型松量、长外套悬垂和厚袖肥，
  // 保留直身夹克轮廓；领圈也改成较低、较贴颈的运动领。
  if (isCoatTryOnTemplate(spec)) {
    return { ...base, loose: 0.55, hang: 0.015, flare: 0.002, neckPad: 0.01, neckDrop: 0.012, sleevePad: 0.018 }
  }
  return base
}

/**
 * 版型松量权重：0 = 贴身，1 = 宽松。
 *
 * spec.ease 是成衣围度与人体围度之差（厘米）。8cm 以内按贴身处理，
 * 16cm 以上算宽松，中间平滑过渡；再与品类下限取大。
 */
function looseness(spec: GarmentSpec) {
  return Math.max(fitOf(spec).loose, smooth((spec.ease - 8) / 8))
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
  // 裆点以下的人体是两条腿，既不能直接照抄两腿凸包（正前方只有 3~4cm，
  // 衣摆会顺着凹口扎进两腿之间，黑短裤从下摆正面翻出来），
  // 也不能只照抄髋线轮廓（大腿外侧比骨盆宽 1.5cm，下摆会切进大腿）。
  // 两者取大：跨过两腿之间的凹口，同时始终比大腿宽。
  // 分界用【真实裆点】而不是髋关节：髋关节在 92.8cm、真实裆点在 84.6cm，
  // 中间这 8cm 人体仍是一整块，正侧向轮廓是连续收窄的。
  // 原先按髋关节分界，白 T 的下摆（88cm 上下）也被算进腿区，
  // 取到的是"大腿椭圆外缘 + 髋线"，侧向半径被撑到 17.6cm，
  // 比外面 A 字裙的同高度（17.2cm）还宽，裙侧就露出一块白色。
  let bodyR = rig.radiusAtTheta(y, theta)
  if (y < lm.crotchY) {
    const hipR = rig.radiusAtTheta(lm.crotchY, theta)
    const leg = rig.legAt(y)
    // 两条腿都要算：原先只量了右腿，theta 落在左前侧时取到的是"右腿的内缘"
    // （上表 -0.8 rad 处只有 5.3cm，而左腿外缘是 14.8cm），衣摆在那两个方向
    // 比真实身体窄一半，里面的黑短裤就从胯侧透出来——正面看的"两道黑色月牙"。
    const thighA = Math.hypot(
      leg.cx + Math.sin(theta) * leg.rx,
      leg.cz + Math.cos(theta) * leg.rz,
    )
    const thighB = Math.hypot(
      -leg.cx + Math.sin(theta) * leg.rx,
      leg.cz + Math.cos(theta) * leg.rz,
    )
    const hull = Math.max(hipR, thighA, thighB)
    // 凸包要一直管到股骨线，不能只到裆点：裆点上方 3~8cm 这一段（实测 87cm 上下）
    // 是髋筒下沿与短裤腿管重叠的位置，腿管外侧最宽（大腿中心 8.8cm + 半轴 7.8cm）。
    // 原先凸包在裆点（84.6cm）就收光了，布面在这 8cm 里退回实测截面，
    // 大衣在胯侧只有 17cm 左右、比里面短裤的腿管还窄 2mm，
    // 短裤就从大衣前面顶出来——这就是胯部那两道黑色月牙。
    // 用 5cm 的 smooth 淡出（正好接上 radiusAtTheta 里裆部过渡带的起点），
    // 不产生硬折，也不会把胸口/腰窝撑宽。
    const cover = smooth((lm.crotchY - y) / (0.03 * lm.H))
    bodyR = Math.max(bodyR, lerp(bodyR, Math.max(bodyR, hull), cover))
  }
  // 上衣在臀线以下是"从最宽处直着垂下来"，不再跟着大腿往里收。
  // 布面一旦把腿型描出来，长 T 恤 / 衬衫 / 毛衣 / 大衣就全变成包臀连体裙，
  // 正面看每一件都一样，侧面连臀沟的起伏都印在布上。
  // 取臀线截面做柱形底线：往下只允许不变宽、不允许变窄。
  // max 里仍然包含 bodyR，所以永远在身体和大腿外面，不会穿模。
  if (isTop(spec.category) && y < lm.hipY) {
    const fall = smooth((lm.hipY - y) / (0.06 * lm.H))
    const hipR = rig.radiusAtTheta(lm.hipY, theta)
    bodyR = Math.max(bodyR, lerp(bodyR, Math.max(bodyR, hipR), fall))
  }
  // 只平滑胸线以下：领口、肩线本来就该贴身
  const below = smooth((lm.chestY - y) / (0.09 * lm.H))
  // 上下 5cm 的滑动平均 = 布面在自身张力下"跨过"腰窝的走向
  const win = 0.05 * lm.H
  let softR = 0
  for (let k = -2; k <= 2; k++) {
    softR += rig.radiusAtTheta(clamp(y + k * win * 0.5, lm.crotchY, lm.neckY), theta)
  }
  softR /= 5
  // 宽松款不只是"填平腰窝"，还要把胸型整段跨过去。
  // 平均值只能补凹处（腰窝），胸是凸的，取平均反而会切进去，所以胸型永远原样
  // 印在布面上——大衣即使 ease 18 也还是收腰的连衣裙。这里再取上下 ±9.5cm 的
  // 【最大】截面：布面挂在最宽处直着往下垂，才是外套/卫衣的箱型轮廓。
  // max 里包含 bodyR 本身，所以仍然永远在身体外面，不会穿模。
  // ±9.5cm 的窗口够不到胸线（胸线到腰线差 23cm），腰窝处取到的还是腰的宽度，
  // 所以箱型永远只剩"填凹"那一点点。布面要能整段跨过胸围，必须把胸线截面并进来。
  let wideR = Math.max(bodyR, rig.radiusAtTheta(lm.chestY, theta))
  const wide = 0.055 * lm.H
  for (let k = -3; k <= 3; k++) {
    wideR = Math.max(
      wideR,
      rig.radiusAtTheta(clamp(y + (k / 3) * wide, lm.crotchY, lm.neckY), theta),
    )
  }
  // 下摆外扩：成衣下摆围比胸围大出的部分，折算成半径按高度张开。
  // 档案没给更大的下摆时，用该品类的基础廓形——大衣/卫衣要一点 A 字，
  // T 恤/衬衫不需要，否则所有上衣的下摆都是同一条竖直筒。
  // 照片运动外套采用直身罗纹下摆，不能沿用长外套的大 A 字摆围。
  const hemGrow = isCoatTryOnTemplate(spec)
    ? 0
    : Math.max(0, spec.hem - spec.chest) / 100 / (2 * Math.PI)
  const flare = Math.max(hemGrow, fitOf(spec).flare) * smooth((lm.hipY - y) / (0.26 * lm.H))
  // loose 越高越接近"箱型"：0 = 跟着胸腰走，1 = 从最宽处直垂
  const target = Math.max(bodyR, lerp(softR, wideR, loose) + flare)
  // 混合强度放大一档：loose 0.55 只走一半的话，腰还是收进去的，
  // 毛衣/马甲/大衣穿起来依旧是收腰筒。0.5 以上基本就是箱型。
  const r = lerp(bodyR, target, below * smooth(Math.min(1, loose * 1.5)))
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
  // 外套的下摆要能到膝下/小腿：原先所有上衣共用 crotchY - 0.14H 这条下限，
  // 92cm 的大衣和 100cm 的风衣都被截在同一处大腿中段，衣长差 8cm 也看不出区别。
  // 大衣单独放宽到膝下一档，短款西装（76cm）仍然落在胯上，长款风衣才真正变长。
  const floor =
    spec.category === 'coat' ? lm.kneeY - 0.07 * lm.H : lm.crotchY - 0.14 * lm.H
  return clamp(lm.shoulderY - spec.length / 100, floor, lm.shoulderY - 0.12 * lm.H)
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
 * 裙面在某个方向上的实际半径：椭圆展开 + 逐角度人体下限。
 *
 * 只按 rx/rz 两个半轴拼椭圆是不够的：裆点以下身体是两条大腿，
 * 侧向 16.6cm、正前向只有 3cm 左右，椭圆在 ±45° 这些斜向只有约 13.9cm，
 * 比人体（约 16cm）还窄——里面的黑短裤就从裙腰两侧的斜向顶出来，
 * 渲染成两条对称的黑色月牙。下限必须逐角度取，布面才始终在身体外面。
 */
function hemSurfaceR(
  rig: BodyRig,
  y: number,
  theta: number,
  ease: number,
  outset: number,
  rx: number,
  rz: number,
  mul = 1,
) {
  const s = Math.sin(theta)
  const c = Math.cos(theta)
  const ell = 1 / Math.hypot(s / (rx || 1e-5), c / (rz || 1e-5))
  return Math.max(ell * mul, rig.radiusAtTheta(y, theta) + ease + FABRIC_CLEARANCE + outset)
}

/**
 * 建造一件衣物。返回 [主网格, ...细节网格]——纽扣这类需要独立材质的细节
 * 会生成跟随同一骨架的附加网格，渲染层把它们一并加入场景。
 */
export function buildGarment(
  rig: BodyRig,
  spec: GarmentSpec,
  material: THREE.Material,
  /** 层间外扩：由 viewer 按叠穿顺序算出，保证外层布面裹住内层，单件时为 0 */
  outset = 0,
): THREE.SkinnedMesh[] {
  // 主网格只有一种面料材质；结构件（腰带/门襟/领尖/拉链/带扣）用独立网格 +
  // 独立材质，否则并进主网格后全变成布料色，结构就看不出来了。
  const b = new MeshBuilder(rig.boneIndex)
  const trim = new MeshBuilder(rig.boneIndex)
  const metal = new MeshBuilder(rig.boneIndex)
  const leather = new MeshBuilder(rig.boneIndex)
  const details = resolveDetails(spec)
  if (isCoatTryOnTemplate(spec)) {
    // 运动拉链外套不使用大衣的纽扣和贴袋；罗纹下摆/袖口交给模板保留。
    details.buttons = false
    details.pockets = false
    details.ribbedHem = true
    details.ribbedCuffs = true
  }
  const extraMeshes: THREE.SkinnedMesh[] = []

  if (spec.category === 'dress') buildDress(b, trim, metal, leather, rig, spec, outset)
  else if (spec.category === 'pants' || spec.category === 'shorts') buildPants(b, trim, rig, spec, outset)
  else if (spec.category === 'skirt') buildSkirt(b, trim, rig, spec, outset)
  else buildTop(b, trim, metal, rig, spec, details, outset)

  const geometry = b.build()
  if (isCoatTryOnTemplate(spec)) remapCoatTryOnUV(geometry, rig)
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
    // 大衣的结构件再压暗一档：同样的 tint 下，结构件是平面、衣身是有绒面光泽的
    // 羊毛，正面看驳领/门襟反而比衣身亮，像贴上去的浅色胶带。
    // 0.68 压得太暗：驳领、袋盖、腰带在正面都变成一块块深色贴片。
    // 真实的大衣结构件和衣身是同一种布，差别只有折痕处的阴影，
    // 所以只压暗 16%，立体感交给几何的抬升。
    [trim, trimMaterial(spec.color, spec.category === 'coat' ? 0.84 : 0.78), '-trim'],
    [metal, spec.category === 'dress' ? dressBuckleMaterial() : metalMaterial(), '-metal'],
    [leather, beltLeatherMaterial(), '-belt'],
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

/**
 * 外套试穿模板使用一张 UV 图集：70% 衣身、22% 双袖共用袖片，
 * 最右侧是领圈纯色取样区。右袖在几何环上旋转半圈校正 UV 相位。
 * 肩盖固定到已去掉原衣领的照片顶边，领圈不再重复贴整张照片。
 */
function remapCoatTryOnUV(geometry: THREE.BufferGeometry, rig: BodyRig) {
  const uv = geometry.getAttribute('uv')
  const pos = geometry.getAttribute('position')
  const skinIndex = geometry.getAttribute('skinIndex')
  const skinWeight = geometry.getAttribute('skinWeight')
  for (let i = 0; i < uv.count; i++) {
    let sleeve = false
    for (let k = 0; k < 4; k++) {
      if (skinWeight.array[i * 4 + k] <= 0) continue
      const bone = rig.bones[skinIndex.array[i * 4 + k]]?.name ?? ''
      if (/^(shoulder|upperArm|foreArm|hand)[LR]$/.test(bone)) sleeve = true
    }
    const u = uv.getX(i)
    const v = uv.getY(i)
    if (sleeve) uv.setX(i, 0.7 + u * 0.22)
    else if (v > 1.0001) {
      // 滚边行的 v 大于 1，使用图集里的衣领纯色，避免照片碎片绕颈拼接。
      uv.setX(i, 0.97)
      uv.setY(i, 0.5)
    } else {
      uv.setX(i, u * 0.7)
      // 顶边仍可能沾到原衣领最下沿，向衣身内移动少量取样距离。
      if (pos.getY(i) > rig.lm.shoulderY + 1e-4) uv.setY(i, 0.94)
    }
  }
  uv.needsUpdate = true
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
  if (isCoatTryOnTemplate(spec)) {
    // 该类 AI 外套以运动服照片为准，不走风衣/大衣的驳领结构。
    st.lapel = false
    st.belt = false
    // 原照片已经包含白色拉链，不再叠加默认的深灰金属拉链。
    st.zipper = false
    st.quilt = false
  }
  const fit = fitOf(spec)

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 档案尺码倍率：衣身按满倍率放大，肩宽与袖子各收一档，
  // 否则一个 oversize 卫衣会把肩头撑成两个球
  const girth = girthScale(rig, spec)
  // 版型松量：大衣、oversize 卫衣在胸线以下不再跟着身体收腰
  const loose = looseness(spec)
  const shoulderGirth = 1 + (girth - 1) * 0.55
  // 宽松款的袖子也放一档，否则大衣是宽身配两条紧袖，一眼就能看出是"贴图"
  const sleeveGirth = 1 + (girth - 1) * 0.65 + 0.06 * loose + fit.sleevePad

  // 主筒身
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    // 下摆罗纹：最后 10% 行做环向沟槽调制
    const rib = details.ribbedHem && t > 0.9 ? 0.045 * smooth((t - 0.9) / 0.1) : 0

    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 人体真实轮廓 × 档案尺码倍率 + 间隙 + 宽松款的下摆悬垂/垂坠调制，
      // 全部收在 topBodyRadius 里——结构件也调用同一个函数，才能严丝合缝地贴在衣身上。
      const r = topBodyRadius(rig, spec, y, theta, girth, outset)
      const m = 1 - rib * (0.5 + 0.5 * Math.cos(theta * 26))
      points.push(new THREE.Vector3(Math.sin(theta) * r * m, y, Math.cos(theta) * r * m))
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口：沿肩线自然升起，而非在 3cm 内硬收成方肩
  const capRows = 9
  // 领口按品类放宽。原先所有上衣的领圈都只比脖子大 1~2cm，圆领 T 恤看起来
  // 就是一圈贴着脖子的高领带；立领（band）本来就贴颈，不跟着放宽。
  const isBand = spec.collar === 'band' && !st.lapel
  const neckPad = isBand ? Math.min(fit.neckPad, 0.01) : fit.neckPad
  const neckX = lm.neckR.rx + ease * 0.55 + 0.006 + neckPad
  const neckZ = lm.neckR.rz + ease * 0.55 + 0.006 + neckPad * 0.92
  // 领圈圆心要落在颈根上（资产颈根比躯干中轴靠后 5.6cm）。
  // 原先按原点画椭圆：领口在脖子前面空出 6.6cm、在脖子后面又切进 5cm，
  // 渲染出来是一条横平的一字领。
  // 而且不能再用"从原点出发的射线半径"来参数化——颈根是偏心的，
  // 同一条射线在左右两侧量到的弦长只有 3.5cm（比脖子还细）。
  // 所以领圈直接按【以颈根为圆心】的椭圆生成点，肩圈到领圈按坐标逐点插值。
  const neckCz = lm.neckCz
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  const vDepth = spec.collar === 'v' ? 0.075 * H : 0
  // 圆领的前领口比后领低：前后同高就是"一字领/船领"。
  // 下降量按品类给——T 恤/针织是真正的圆领，要露出锁骨；立领只低一点点。
  const openCollar = isTee || spec.collar === 'crew' || spec.collar === 'v' || spec.collar === 'shirt'
  const frontDrop = openCollar
    ? fit.neckDrop * H
    : Math.max(0.006 * H, fit.neckDrop * H)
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
      // 但底下最后一圈衣身只有躯干轮廓，直接接上去等于在一行 5mm 里向外
      // 撑出 2~3cm（θ≈105° 处实测 17.2 → 19.8），变成一圈近乎水平的
      // "肩章台面"：外沿正对斜上方，是那片亮面平板连同硬边的根。
      // 把这段差量摊进收口的前六成高度，肩顶才是斜面而不是台面。
      const bodyR = shellRadius(rig, spec, shoulderY, theta, girth, outset)
      const rampedR =
        Math.max(rig.radiusAtTheta(shoulderY, theta), rig.shoulderRadiusAt(shoulderY, theta)) *
          shoulderGirth +
        FABRIC_CLEARANCE +
        outset
      // 收口从躯干轮廓(bodyR)过渡到含三角肌的实测肩线(rampedR)。原先 0.6 的
      // 慢 ramp 让下沿几圈停在 bodyR，三角肌尖峰（θ≈113/248° 达 20cm，躯干
      // 只有 13.5cm）从衣身肩线上钻出来，正面/背面各露一颗米色尖。加快到
      // 0.25 后布面在第二圈就贴住肩线，缺口消失；再快会出现放射状折线。
      const ramp = smooth(clamp(e / 0.25, 0, 1))
      const shR = lerp(bodyR, rampedR, ramp)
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
      // 地板也按同一 ramp 淡入：低处衣身仍贴着躯干，若此时就按地板推到
      // 三角肌外沿，前面摊开的差量又会被一次性补回去，台面照样出现。
      const fade = (1 - smooth(clamp((e - 0.72) / 0.28, 0, 1))) * ramp
      if (fade > 0.001) {
        // 取角必须用【这个点自己的方位角】。领圈圆心在颈根（比中轴靠后 5.6cm），
        // 所以从肩圈插值到领圈时点的方位角会一路从 112° 转到 141°；
        // 拿参数 θ 去查表等于查错了 30°，地板给的半径比真实肩头小 2cm，
        // 肩顶那条肉就是这么来的。
        const ang = Math.atan2(px, pz)
        // 地板的间隙必须和筒身用同一套算法（尺码倍率 + 面料间隙），
        // 否则地板一激活，衣身就在肩头凹进去一截形成一圈台阶，
        // 台阶下沿正对镜头，看起来就是"肩上一条肉"。
        // 只补 4mm 而不是 12mm：多出来这 8mm 会让肩顶整圈布面高过人体 1cm 多，
        // 在肩头撑成一块又平又宽的"肩章"台面——比它遮住的那条细缝显眼得多。
        const need =
          Math.max(rig.radiusAtTheta(y, ang), rig.shoulderRadiusAt(y, ang)) * shoulderGirth +
          FABRIC_CLEARANCE +
          outset +
          0.004
        const pr = Math.hypot(px, pz)
        // 软过渡：直接取 max 在 need≈pr 处导数突变，布面会留下一道折线；
        // 用 softMax 把切换摊开 6mm，肩斜的曲率才是连续的。
        const push = (need - pr) * fade
        const want = pr + 0.5 * (push + Math.sqrt(push * push + 6e-3 * 6e-3))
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
    // 驳领外套同样要一圈领座：领座一去掉，那两片驳领就悬在颈侧，
    // 正面看是两个尖角，读不出"领子"。领座压矮（2.2cm）以后再叠驳领才成套。
    const withRoll = true
    // T 恤领口极薄（像单层包边），外套/卫衣保留原有厚度
    // 立领 3.1cm 太高：衬衫穿上去领口直抵下巴，看着像高领针织衫。
    // 降到 2.2cm 才是衬衫的领座高度；同时把领圈放宽，不再箍着脖子。
    const bandH = isCoatTryOnTemplate(spec)
      ? 0.018 * H
      : isTee
        ? 0.001 * H
        : spec.collar === 'band'
          ? 0.013 * H
          : spec.collar === 'hood'
            ? 0.014 * H
            : 0.008 * H
    const flare = isCoatTryOnTemplate(spec) ? 1.12 : isTee ? 1.005 : spec.collar === 'band' ? 1.24 : 1.06
    const ribRows = isTee ? 1 : 3
    // 领圈是偏心椭圆（圆心在颈根），滚边必须绕它自己的中心放大，
    // 绕原点放大会把整个领圈往前推。
    const cx0 = last.points.reduce((a, p) => a + p.x, 0) / last.points.length
    const cz0 = last.points.reduce((a, p) => a + p.z, 0) / last.points.length
    let ribPrev = last
    for (let k = 1; withRoll && k <= ribRows; k++) {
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
  // 衬衫的门襟是 3cm 宽的纽扣搭门，外套是 6cm 的压襟布：不能共用同一条宽板
  if (st.placket) {
    addPlacket(
      trim,
      rig,
      spec,
      hemY,
      outset,
      spec.category === 'shirt' ? 0.09 : 0.14,
      spec.category === 'shirt' ? 0.6 : 0.5,
    )
  }
  if (st.zipper) addZipper(metal, rig, spec, hemY, outset)
  if (st.belt) addBelt(trim, metal, rig, spec, outset)
  // 衬衫领尖要坐落在 buildTop 已经收出来的领圈上
  if (st.collarPoints) addCollarPoints(trim, rig, spec, outset)
  if (st.drawstrings) addDrawstrings(trim, rig, spec, outset)

  // 卫衣是整片袋鼠袋（前片一大块），外套/马甲才是左右两个翻盖袋
  if (st.kangaroo) addKangarooPocket(b, rig, spec, hemY, outset)
  else if (details.pockets) {
    const pokTop = Math.min(shoulderY - 0.13 * H, hemY + 0.16 * H)
    addPocket(trim, rig, spec, pokTop, outset)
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
  /** 薄袖：袖山与袖口都不封盖，袖子只是一层空布筒（茶歇裙短袖） */
  openSleeve = false,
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
    // 肩关节就是袖山的正确起点：再往上退只会把袖山抬到衣身领圈外面。
    //
    // 顶端保留 78% 半径（≈5.5cm）是"够包住、又不鼓包"的折中：
    // 收得更多肩头会露肉，收得更少袖山会变成一个戳出来的尖角。
    //
    // 起点必须正好落在肩关节：袖山的封口是一个【垂直于臂轴的平圆盘】，
    // 它比轴心高 0.4r。早先为了让袖山盖住三角肌把起点往回退了 5mm，
    // 平盘被抬到肩线以上 2.5cm——那里衣身已经收成领圈，圆盘整片露在肩外，
    // 正面看就是肩头一块斜着的蓝布片。三角肌现在由衣身肩顶地板负责盖住，
    // 袖山不需要再往上顶，平盘压回肩线以下就藏进衣身里了。
    const tStart = 0
    const tFull = 0.15
    // 薄空袖不封盖，袖山入口要收得更小、更贴肩，否则那圈开口边缘会悬在肩上成一条横边
    const domeFloor = openSleeve ? 0.68 : 0.82
    let prevS: RingResult | null = null
    let firstS: RingResult | null = null
    for (let j = 0; j <= rowsS; j++) {
      const t = lerp(tStart, tEnd, j / rowsS)
      const base = armRadius(H, lm, t)
      // 袖山这一小段再外扩 1cm：衣身肩线以下到大臂之间本来就有一道窄缝
      //（躯干截面表不含手臂，肩头外侧那一条没有任何衣身布面），
      // 袖筒严格贴着骨骼走时正好从这道缝里露出肤色。
      const shoulderPad = 0.010 * smooth(clamp((tFull - t) / tFull, 0, 1))
      const raw = (base + ease * 0.85) * sleeveGirth + 0.006 + outset + shoulderPad
      const dome = t < tFull
        ? lerp(domeFloor, 1, clamp((t - tStart) / (tFull - tStart), 0, 1))
        : 1
      const r = raw * dome
      // 袖山顶把截面【压扁】：袖筒沿 21° 斜轴，圆截面在肩头会比衣身肩线高出
      // 0.4r（约 3cm），正好在肩线上戳出一个尖角。压扁后顶边落在衣身肩线上，
      // 封口圆盘收进衣身里，肩头就是一个平顺的肩缝而不是小凸台。
      const upScale = t < tFull
        ? lerp(0.68, 1, clamp((t - tStart) / (tFull - tStart), 0, 1))
        : 1
      const center = origin.clone().addScaledVector(dir, t * length)
      // 袖口罗纹：末端 15% 行做环向沟槽
      const cuffT = j / rowsS
      const rib = ribbedCuffs && cuffT > 0.85 ? 0.05 * smooth((cuffT - 0.85) / 0.15) : 0
      const points: THREE.Vector3[] = []
      for (let i = 0; i < 22; i++) {
        // 左右臂轴的 UV 朝向相差半圈。模板右袖把几何起点旋转 π，
        // 让照片条纹与左袖一样落在前外侧，同时把接缝藏到袖筒内侧。
        const phase = isCoatTryOnTemplate(spec) && side === 'R' ? Math.PI : 0
        const theta = (i / 22) * Math.PI * 2 + phase
        const m = 1 - rib * (0.5 + 0.5 * Math.cos(theta * 24))
        points.push(
          center
            .clone()
            .addScaledVector(right, Math.cos(theta) * r * m)
            .addScaledVector(up, Math.sin(theta) * r * m * upScale),
        )
      }
      const ring = makeRing(b, points, rig.armWeights(Math.max(0, t), side), j / rowsS)
      if (prevS) b.bridge(prevS.indices, ring.indices)
      else firstS = ring
      prevS = ring
    }
    // 袖山顶封口：薄袖款不封，袖子只是一层空布筒（从肩膀处看进去是空的）
    if (firstS && !openSleeve) b.cap(firstS.indices, rig.armWeights(0, side), true)
    // T 恤袖口开口（手臂从袖筒穿出），卫衣/外套保留封口；薄袖款一律开口
    const shouldCap = spec.category !== 'tee' && !openSleeve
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

/**
 * 前片翻盖袋（大衣 / 风衣 / 西装）：袋盖 + 折边。
 *
 * 原先是一块同色面片直接并进面料网格，半径取的是"髋部最宽 + 3cm"的
 * garmentRadius——在衣摆附近比衣身凸出 5~6cm，而且只有 3cm 宽、10cm 高：
 * 渲染出来就是两条悬在身前的浅色竖条。现在改成结构件网格（同色相压暗一档），
 * 按衣身真实曲面包裹，上沿贴住衣身、下沿外翘几毫米，折边形成阴影缝。
 */
function addPocket(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, topY: number, outset: number) {
  const H = rig.lm.H
  const rows = 4
  const cols = 6
  // 袋盖高 4.6cm。原先 5.5cm，正面看是两块贴在大胯上的方板
  const h = 0.027 * H
  // 半角 0.24 rad ≈ 前片 9cm 宽：3cm 宽的是"贴纸"，不是袋盖
  const halfArc = 0.22
  // 袋位要落在侧前方（0.66 rad ≈ 38°），不能再贴近前中线：
  // 0.52 时袋盖出现在小腹两侧，正面看就是两块浮帖上去的深色方块。
  for (const thetaC of [-0.66, 0.66]) {
    addRaisedPanel(
      b, rig, spec, outset, rows, cols,
      (v, u) => ({
        y: topY - h * v,
        theta: thetaC + (u - 0.5) * 2 * halfArc,
        // 上沿贴住衣身、下沿向外翘 6mm：袋盖下面有阴影缝，不是一块贴纸。
        // 原先翘 1.1cm，等于在胯上架了一块斜板，袋盖下方翻出两片"翅膀"。
        lift: 0.0015 + 0.006 * smooth(v),
      }),
      // 不封任何折边：袋盖是缝在衣身上的薄片，四边封起来就是四块竖直断面，
      // 在胯上会翻出两片"翅膀"。袋盖的立体感交给 lift 的外翘和光照即可。
      {},
    )
  }
}

/** 前中纽扣条：独立几何，返回 BufferGeometry 或 null（无纽扣位时） */
function buildButtonStrip(rig: BodyRig, spec: GarmentSpec, outset: number): THREE.BufferGeometry | null {
  const lm = rig.lm
  const H = lm.H
  const isCoat = spec.category === 'coat'
  const hemY = hemFromLength(rig, spec)
  // 大衣的扣位从驳点下方开始、到腰胯为止；原先一路排到衣摆下 5cm，
  // 正面看是一串钉到大腿的扣子。T恤/卫衣/衬衫保持原来的通身扣位。
  const yStart = isCoat ? lm.chestY - 0.02 * H : lm.shoulderY - 0.075 * H
  const yEnd = isCoat ? Math.max(hemY + 0.055 * H, lm.waistY - 0.06 * H) : hemY + 0.055 * H
  if (yEnd >= yStart - 0.02) return null

  const b = new MeshBuilder(rig.boneIndex)
  const count = Math.max(3, Math.round((yStart - yEnd) / (0.068 * H)))
  const girth = girthScale(rig, spec)
  // 双排扣的两列扣位落在门襟（半角 0.16）之内
  const cols = isCoat ? [-0.11, 0.11] : [0]
  // 扣子背面要贴住门襟外表面，不能沉进那层 4mm 厚的压襟布里
  // 衬衫的扣子要压在窄搭门上（搭门抬 2.4mm），所以比 T 恤/针织高 4.5mm
  const lift = isCoat ? 0.0065 : spec.category === 'shirt' ? 0.006 : 0.0015
  const segs = 10
  const rBtn = 0.0062 * H

  for (const col of cols) {
    for (let n = 0; n < count; n++) {
      const y = lerp(yStart, yEnd, count === 1 ? 0.5 : n / (count - 1))
      const thetaC = col
      const weights = rig.torsoWeights(y)
      const rr = topBodyRadius(rig, spec, y, thetaC, girth, outset) + lift
      // 纽扣 = 贴着筒身的小圆盘，法线沿径向朝外
      const center = new THREE.Vector3(Math.sin(thetaC) * rr, y, Math.cos(thetaC) * rr)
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
function buildDress(
  b: MeshBuilder,
  trim: MeshBuilder,
  metal: MeshBuilder,
  leather: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  outset: number,
) {
  const lm = rig.lm
  const H = lm.H
  // V 领斜襟在 48 段下折点明显（θ 采样跨过 |sinθ|=0.45 时跳一格），加密到 64
  const SEG = spec.collar === 'v' ? 96 : 48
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
  // V 领不能只把领圈往前下方拉：主筒本身一直封到肩线，下沉的领圈只会
  // 在胸前压出一道弧线折痕，开口依然被布盖住。主筒顶部必须按角度一起下挖。
  // 参考图的 V 领：起点在【脖子与肩膀的交界点】＝领口侧面（θ=±π/2），
  // 终点在胸口前中（θ=0），左右各一条直线。用 u=|sinθ| 作线性参数：
  // 领口 x = sinθ·neckX 对 u 线性、y 也对 u 线性 → 正面投影是两条笔直斜边。
  // 注意 x 绝不能推到胸壳半径（那会让开口变成宽 U），只把 z 推到胸表面
  // 让尖口透出皮肤即可。
  const isVNeck = spec.collar === 'v'
  const vDepth = isVNeck ? 0.055 * H : 0
  const vShape = (theta: number) =>
    Math.cos(theta) > 0 ? Math.max(0, 1 - Math.abs(Math.sin(theta))) : 0

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 主筒身：肩到腰走上衣轮廓，腰以下展开为裙摆
  const rows = spec.collar === 'v' ? 48 : 34
  let prev: RingResult | null = null
  // 上身要按【逐角度】壳半径取点，不能只取左右/前后两个半轴拼一个椭圆：
  // 乳房在 40° 方位比"胸宽 + 胸厚"围出的椭圆凸出 1~2cm，
  // 贴身的白 T 就从连衣裙胸前顶出两块白斑（试穿图上像贴了两块圆贴片）。
  const girth = girthScale(rig, spec)
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    const points: THREE.Vector3[] = []
    let skirt: { rx: number; rz: number } | null = null
    if (y <= waistY) {
      const ts = clamp((waistY - y) / (waistY - hemY || 1), 0, 1)
      const spread = Math.pow(ts, 0.9)
      skirt = hemRadius(rig, y, ease, outset, lerp(lm.waistR.rx, hemR, spread), lerp(lm.waistR.rz, hemR * 0.86, spread))
    }
    const pleatAmp = pleats > 0 ? 0.065 * smooth(clamp((waistY - y) / (0.12 * H), 0, 1)) : 0
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 刀褶：余弦的峰谷做锐化（褶脊窄、褶谷宽），才像烫过的百褶，
      // 原先纯正弦起伏读起来只是"布料有点毛边"
      const wave = Math.cos(theta * pleats)
      const knife = wave >= 0 ? Math.pow(wave, 0.55) : -Math.pow(-wave, 0.55)
      const m = 1 + pleatAmp * knife
      // 主筒顶部随 V 领下挖：前中下到胸口 V 尖，两侧/背后保持肩线。
      // 关键：下挖用多行平滑 (t-0.82)/0.18，不能只挖最后一行——vDepth≈0.09
      // 远大于行距≈0.02，只挖一行会让最后一行 plunge 到倒数第二行下面，
      // 行序倒转、胸口拖出两道细裂缝。 spread 到约 9 行后相邻行仍递增。
      const vCut = isVNeck
        ? vDepth * vShape(theta) * smooth(clamp((t - 0.82) / 0.18, 0, 1))
        : 0
      // 半径必须按【下挖后的实际高度】yDraw 算，不能用原始 y：
      // 原始 y 在肩线附近、壳半径偏小，画到低处胸口（人体更宽）就会陷进身体，
      // 皮肤从 V 口两侧穿出成两块椭圆缺布。yDraw 处取壳半径，布才贴住身体。
      const yDraw = y - vCut
      let rad: number
      if (skirt) {
        rad = hemSurfaceR(rig, yDraw, theta, ease, outset, skirt.rx, skirt.rz, m)
      } else {
        rad = shellRadius(rig, spec, yDraw, theta, girth, outset)
      }
      if (st.fittedWaist) {
        // 修身细腰：以腰线为中心的高斯窗内收窄布面（茶歇裙的收腰版型）。
        // 下限取人体表面 + 4mm，收到贴身为止，绝不让布料切进身体穿模。
        const tuck = 0.012 * Math.exp(-Math.pow((yDraw - waistY) / (0.085 * H), 2))
        const floor = rig.radiusAtTheta(yDraw, theta) + FABRIC_CLEARANCE + outset
        rad = Math.max(floor, rad - tuck)
      }
      // 不再把主筒顶横向收向领口锚半径：那会把 V 斜边外侧的胸口布一起收掉
      // （θ≈45° x 从 0.078 猛收到 0.042），中间露皮肤。侧视尖片真因是
      // shoulder floor，已由 capRows 的 vShoulderFade 解决，主筒无需横向收窄。
      points.push(new THREE.Vector3(Math.sin(theta) * rad, yDraw, Math.cos(theta) * rad))
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口（连衣裙通常圆领/V 领，不做兜帽）
  //
  // 肩圈必须和 buildTop 用同一套轮廓：躯干截面表不含手臂，肩顶只有 12.6cm，
  // 而三角肌实测 18.9cm。早先这里直接取 garmentRadius（纯躯干椭圆）做肩圈，
  // 收口时那 6cm 三角肌整段露到衣外——肩头两侧各一条米色三角缝隙。
  const capRows = 9
  const shoulderGirth = 1 + (girth - 1) * 0.55
  const fit = fitOf(spec)
  const neckPad = spec.collar === 'band' ? Math.min(fit.neckPad, 0.01) : fit.neckPad
  // 修身茶歇裙领口贴肤：收掉大部分松量余量，留 5mm 间隙（比普通裙的 ~2cm 紧很多）。
  // 不能收到 2mm：肩顶 shR 到领圈的落差太陡，收口会翻出一圈领座、两侧起锯齿。
  const neckEaseX = st.fittedWaist ? 0.005 : ease * 0.55 + 0.008 + neckPad
  const neckEaseZ = st.fittedWaist ? 0.005 : ease * 0.55 + 0.008 + neckPad * 0.92
  // 领圈圆心落在颈根（比躯干中轴靠后约 5.6cm），否则领口前面空一圈、后面切进脖子
  const neckCz = lm.neckCz
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  // 衬衫裙 / V 领 / 圆领：前领口下降，露出锁骨；立领只低一点点
  const openCollar = isVNeck || spec.collar === 'crew' || spec.collar === 'shirt'
  const frontDrop = openCollar ? fit.neckDrop * H : 0.006 * H
  // V 领收口的起点必须贴着主筒顶行（已下挖的 V 边界），不能从肩宽 shR 起：
  // shR≈0.14 比主筒顶在 V 区的 x≈0.02~0.08 宽一大截，中间那道折面会盖住
  // V 斜边（看着像浅领）并在胸口拖出细缝。非 V 领仍用 shR 撑住三角肌。
  const mainTop = prev
  let last: RingResult | null = prev
  for (let k = 1; k <= capRows; k++) {
    const s = k / capRows
    // 线性过渡：smooth() 起步几乎不动，第一条带只升 0.4cm 却要收 6cm 半径，
    // 肩头会出现一道 70° 的硬折
    const e = s
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const front = Math.max(0, Math.cos(theta))
      const sn = Math.sin(theta)
      const cs = Math.cos(theta)
      // 与 buildTop 同一个根：肩圈是"含三角肌"的实测轮廓，而底下最后一圈
      // 衣身只有躯干轮廓，一行 5mm 里向外撑出 2~3cm，就成了肩上那圈
      // 近乎水平的台面（外沿正对斜上方，是整片亮面平板的来源）。
      // 差量摊进收口前六成高度，肩顶才是斜面。
      const bodyR = shellRadius(rig, spec, shoulderY, theta, girth, outset)
      const ramp = smooth(clamp(e / 0.45, 0, 1))
      const shR = lerp(
        bodyR,
        Math.max(rig.radiusAtTheta(shoulderY, theta), rig.shoulderRadiusAt(shoulderY, theta)) *
          shoulderGirth +
          FABRIC_CLEARANCE +
          outset,
        ramp,
      )
      // 后领更贴身：后半圈（cs<0）把 5mm 余量收窄到 1.5mm，前领 V 区
      // 仍保留原余量，避免在尖角两侧翻出领座。
      const backness = Math.max(0, -cs)
      // 收口的起点就是主筒的 V 形顶部：前中已经下挖 vDepth，领圈也贴着
      // 胸表面收口，二者之间几乎没有布，V 口才真的透出皮肤而不是一道折痕。
      const vs = isVNeck ? vShape(theta) : 0
      // V 领：斜边起点落在【肩颈点】=肩圈外侧，不是颈根。领圈目标半径
      // 直接用 shR：x=sn·shR 与 y 的 vShape(1-|sinθ|) 同为 |sinθ| 的线性
      // 函数，正面投影就是"肩颈点→胸口"的笔直斜边。若用颈圈半径，
      // 开口窄得像钥匙孔；若按 vs 插值，侧面 vs=0 又会退回颈根。
      const vNeckRX = lm.neckR.rx + neckEaseX
      // V 领斜边：y 用 vShape=1-|sinθ| 从 V 尖升到肩线，是 |sinθ| 的线性函数。
      // 正面投影要成直线，x 也必须严格线性于 |sinθ|——所以等效半径必须是
      // 【常数 R】(肩颈点横向位置)，x=R·|sinθ|。绝不能用随角度变化的 shR：
      // 那会让 x 变成二次量、斜边弯成弧。cs>=0 含 θ=±π/2 边界，避免折点。
      const vAnchorR = lm.shoulderHalf * 0.62
      const targetRX = isVNeck && cs >= -0.001 ? vAnchorR : vNeckRX
      const nx = sn * targetRX
      const nz = neckCz + cs * (lm.neckR.rz + neckEaseZ * (1 - 0.7 * backness))
      // V 领的斜边已经在 y 里用 vShape 做了线性下降；再叠 frontDrop（按
      // front^1.4 只压前中）会让斜边中段额外下凹、变成 S 形而非直线。
      const drop = isVNeck ? 0 : frontDrop * front ** 1.4 * e
      // 非 V 领：原本的肩顶→颈圈收口。
      // V 领：参考图的两条斜边是从【肩颈点】（肩圈外侧，x≈±0.11、y≈shoulderY）
      // 到【胸口前中 V 尖】(x=0、y=shoulderY-vDepth) 的直线。领口一圈只到
      // 颈根(x≈0.063)，所以不能直接拿它当 V 边——那样开口窄得像贴脖子的
      // 钥匙孔。改成显式直线：V 边的 x/y 由 sn 线性插值两锚点，z 贴胸表面。
      const y = shoulderY - vDepth * vs + (rise * e - drop) * (1 - vs)
      // V 区起点取主筒顶行的实际点（下挖后的 V 边界），斜边才连续；
      // 非 V 区（侧/后）仍用 shR，肩顶靠 shoulder floor 撑住三角肌。
      const startX = isVNeck && mainTop && vs > 0.001 ? mainTop.points[i].x : sn * shR
      const startZ = isVNeck && mainTop && vs > 0.001 ? mainTop.points[i].z : cs * shR
      let px = lerp(startX, nx, e)
      let pz = lerp(startZ, nz, e)
      if (isVNeck && front > 0.02 && vs > 0.001) {
        // V 尖 z 推到胸表面外 1cm（否则被乳房挡住，尖口变 U 形）。
        // x 保持 sn·neckX 与 y 的 vShape 一起，正面投影是两条笔直斜边。
        // 不能再用 vOpen 随 e 淡入：靠近 V 尖的前几圈若退回颈圈 z，主筒
        // 下挖后露出的胸口就会被这几圈布从里侧盖住，正面看成胸口两块方布片。
        // V 区每一圈都贴胸表面，领口圈和主筒顶才真正贴合成一张连续的斜边。
        const surfR = shellRadius(rig, spec, y, theta, girth, outset) + 0.013
        pz = lerp(pz, cs * surfR, vs)
      }
      // 肩顶地板：肩线以上三角肌仍撑在外侧，纯躯干轮廓会把肩头切掉一条肉。
      // 淡出太晚时肩顶那一圈布面停在袖筒上方，边缘正对镜头，看起来像肩线上一道折痕。
      // 地板一直管到领圈前 45% 为止：肩斜靠领口的那一段（θ≈40~80°）
      // 是斜方肌最厚的地方，收得太早会从领侧漏出一小块肤色。
      // V 领肩颈处：shoulder floor 若在 e≈0.4~0.6 把 x 撑出去（cap4/cap5 约
      // 0.155，比主筒顶 0.142 还外），随后又收回领圈，侧视就是胸口上方一枚
      // 三角尖片。斜边主体(vs 大)仍保留地板防漏肩，只在 |sinθ|→1 的侧方
      // （肩颈点）让它提前淡出，避免布面先凸后收。
      const vShoulderFade =
        isVNeck && cs >= -0.001
          ? 1 - (1 - smooth(clamp(vs / 0.25, 0, 1))) * smooth(clamp((e - 0.2) / 0.3, 0, 1))
          : 1
      const fade =
        (1 - smooth(clamp((e - 0.55) / 0.45, 0, 1))) * (isVNeck ? 1 - vs : 1) * vShoulderFade
      if (fade > 0.001) {
        // 取角用点自己的方位角：领圈圆心在颈根，插值时方位角会一路偏转
        const ang = Math.atan2(px, pz)
        // 地板不能整段照抄"三角肌"轮廓。那张表在 θ≈105°~125° 量到的是【手臂】，
        // 比躯干宽 2~3cm；照它把肩顶撑满，就会在袖山上方留出一圈向外挑出的
        // 平板（外沿正对斜上方，是整片亮面台面的来源）。手臂那一段本来就由
        // 袖筒包住，地板只需要盖住"躯干与袖筒之间"那条窄缝，
        // 所以补偿量从躯干轮廓往上封顶，并随 ramp 放开——这样它只在肩斜
        // 低处补几毫米，不会在高处撑出台面。
        const cover =
          Math.max(rig.radiusAtTheta(y, ang), rig.shoulderRadiusAt(y, ang)) * shoulderGirth +
          FABRIC_CLEARANCE +
          outset
        const need = Math.min(cover, bodyR + 0.006 + 0.012 * ramp) + 0.004
        const pr = Math.hypot(px, pz)
        // 与 buildTop 同一套软过渡，否则肩斜上还会留一道折线
        const push = (need - pr) * fade
        const want = pr + 0.5 * (push + Math.sqrt(push * push + 6e-3 * 6e-3))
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

  // 领口滚边
  if (last) {
    // 贴肤款的领口滚边压薄：滚边太高会在贴颈的领圈上再加一道立边
    // V 领的尖角处滚边一放大就自交，拖出一条细白线；V 口改压到极薄。
    const bandH = (isVNeck ? 0.0015 : st.fittedWaist ? 0.004 : 0.008) * H
    // 领圈是偏心椭圆（圆心在颈根），滚边必须绕它自己的中心放大
    const cx0 = last.points.reduce((a, p) => a + p.x, 0) / last.points.length
    const cz0 = last.points.reduce((a, p) => a + p.z, 0) / last.points.length
    let ribPrev = last
    for (let k = 1; k <= 3; k++) {
      const s = k / 3
      const scale = 1 + (isVNeck ? 0.025 : 0.06) * Math.sin(s * Math.PI * 0.8)
      const points = last.points.map((p, idx) => {
        const theta = (idx / last.points.length) * Math.PI * 2
        // V 口区域的滚边退化：尖角处放大滚边会和主筒/V 尖自交，拖出一条细白线。
        if (isVNeck && vShape(theta) > 0.02) return p.clone()
        // 后领滚边压得更低：领圈本身已经收窄到 1.5mm，高滚边会重新撑起一道领座。
        const bh = bandH * (1 - 0.5 * Math.max(0, -Math.cos(theta)))
        return new THREE.Vector3(
          cx0 + (p.x - cx0) * scale,
          p.y + bh * s,
          cz0 + (p.z - cz0) * scale,
        )
      })
      const ring = makeRing(b, points, weightAt(shoulderY), 1 + s * 0.05)
      b.bridge(ribPrev.indices, ring.indices)
      ribPrev = ring
    }
  }

  // 腰节：连衣裙的上下身接缝。
  // 修身茶歇裙用一条棕色皮质细腰带（带金色扣环），替代原来的同色布腰带带；
  // 腰带带用的是未收腰轮廓，收腰款会凸出硬边，故不再生成布带。
  if (st.fittedWaist) {
    addLeatherBelt(leather, metal, rig, spec, waistY, outset)
  } else if (st.waistband) {
    addTorsoBand(trim, rig, spec, waistY, 0.008 * H, 0.006, outset)
  }

  // 衬衫裙的领尖
  if (st.collarPoints) addCollarPoints(trim, rig, spec, outset)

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
      false,
      true, // 茶歇裙短袖是薄布空筒：袖山/袖口都不封盖
    )
  }
}

function buildPants(b: MeshBuilder, trim: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  // 基础黑短裤（最内层贴身件）走专用简洁版型：直接取实测轮廓 + 间隙，
  // 不叠加外衣/宽松下装那套 hipSurface / legFloor / rzCrotch 兜底。
  // 那些兜底会在最内层布面上留下一圈圈横向台阶和翻边（"面料不平整"）。
  if (spec.isBase && spec.category === 'shorts') {
    buildBaseShorts(b, rig, spec, outset)
    return
  }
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
  // 髋筒必须正好收在分腿点，不能提前 2cm 结束：
  // 提前结束会在髋筒与裤腿之间留下一条 3.5cm 的环向空隙（正面看就是
  // 腰胯一圈皮肤带），而且那一圈还落在"两腿已经分开"的高度上，
  // 用单团块的人体轮廓取点会折出一片尖刺翻边。
  const hipBottom = hasLegs ? split : hemY
  const cl = ease + FABRIC_CLEARANCE + outset
  // 裤腿顶端的外缘（裆点高度）。髋筒下沿要张到这个宽度，否则两条裤腿
  // 会从髋筒两侧探出去，形成一圈台阶（看着像短裤外面又套了一条长裤）。
  // 只取裆点这一个值、全程不变：legAt 在裆点以上没有意义（那里返回的是
  // 整段骨盆截面，rx 能到 19cm），若按高度逐个取，髋筒会被撑成 60cm 宽的裙摆。
  const legW0 = rig.legAt(split - 0.02 * H)
  const outerBody0 = rig.bodyRadiusAt(split, Math.PI / 2)
  const nearCrotch0 = Math.min(legW0.rx, Math.max(0.02, outerBody0 - legW0.cx))
  const legTopOuter = legW0.cx + Math.max(nearCrotch0 * girth + cl, legW0.rx + cl)
  // 髋筒的截面半径。髋筒本体和腰头带都按这一个函数取点：
  // 腰头若沿用「腰口那一圈」的固定半径往下长，腰线以下身体收窄时它会
  // 悬在衣服外面 1cm（白 T 恤上那条黑带就是这么来的）。
  const hipSurface = (y: number, theta: number) => {
    const t = clamp((waistY - y) / (waistY - hipBottom || 1), 0, 1)
    const body = rig.bodyRadiusAt(y, theta)
    // 直接用实测轮廓。原先这里用「参数 hipR 的保底半径」防止臀部穿模，
    // 但 hipR 是用户 hip 参数（94cm）算的椭圆，比资产实测的腰/髋截面大 2.5cm，
    // 于是短裤腰口被撑到比贴身 T 恤还宽，深色短裤就从 T 恤里翻出来
    // （渲染图里腰上一圈锯齿状黑洞就是这个）。实测轮廓本身已经含臀部外凸，
    // 保底不再需要。
    //
    // 最下面几圈要收回到「贴身 + 间隙」：裤腿在裆点的前后缘就是这个位置，
    // 髋筒若还按尺码倍率停在 12% 外，它的下沿会在臀部后面探出 3cm，
    // 侧视能看见一片尖角（像裤腰外面翻出来一圈裙边）。
    const nearCrotchHip = smooth((t - 0.72) / 0.28)
    const tight = body + FABRIC_CLEARANCE + outset
    const loose = body * girth + FABRIC_CLEARANCE + outset
    const base = lerp(loose, tight, nearCrotchHip)
    // 髋筒下沿要和裤腿对齐。裤腿最细处也是「大腿半径 + 间隙」，
    // 它比同一高度的人体单团块截面还要宽出 2cm 左右；髋筒若只按单团块取点，
    // 裆部就会形成一圈台阶——渲染出来像一条短裤外面又套了一条长裤。
    // 这里只在下半段把两侧按裤腿外缘补齐。
    //
    // 补齐只收紧到分腿点上方的最后 2~3cm。原先从 t=0.6（腰下约 9cm）就开始张开，
    // 到 86cm 处两侧已经比人体宽出 4cm，比外面大衣的同一高度（约 20cm）还宽，
    // 深色短裤就在大衣胯侧顶出两道黑色月牙——衣服包不住里面那层。
    const side = Math.sin(theta) ** 2 * smooth(clamp((t - 0.86) / 0.14, 0, 1)) ** 2
    return base + Math.max(0, legTopOuter - base) * side
  }
  let prev: RingResult | null = null
  let hipFirst: RingResult | null = null
  for (let j = 0; j <= hipRows; j++) {
    const t = j / hipRows
    const y = lerp(waistY, hipBottom, t)
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const r = hipSurface(y, theta)
      points.push(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r))
    }
    const ring = makeRing(b, points, rig.torsoWeights(y), t)
    if (prev) b.bridge(ring.indices, prev.indices)
    else hipFirst = ring
    prev = ring
  }
  if (hipFirst) b.cap(hipFirst.indices, rig.torsoWeights(waistY))
  // 裤腰以下不封底：髋筒下端是裤脚/裤腿的开口，封成一片圆盘后
  // 大腿会直接从盘面上穿出来，短裤下摆渲染成一圈锯齿。

  // 腰头：沿腰口往下一圈略厚的独立带，把"裤子"和"筒身"分开。
  // 必须向下长在裤身上：向上长会盖到肚子（腰口以上是裸皮肤），
  // 渲染出来就像腰上悬了一条黑带。
  if (st.waistband && hipFirst) {
    addRingBand(trim, hipFirst, 0.028 * H, 0.002, rig.torsoWeights(waistY), -1, hipSurface)
  }
  // 裤门襟：腰口到裆点的窄条（拉链门襟的视觉替代）
  if (st.fly) {
    const yTop = waistY - 0.004 * H
    const yBot = Math.max(split + 0.012 * H, yTop - 0.12 * H)
    addVerticalStrip(trim, rig, spec, yTop, yBot, 0.05, 0.002, outset, hipSurface)
  }

  // ---- 分腿：从髋部内部起筒，往下到裤脚 ----
  const rows = 26
  // 腿管顶端插进髋筒里 3cm：两个壳重叠而不是对着接缝，
  // 否则接缝处那条水平边会露出一圈深色内壁。
  const legTopY = split + 0.018 * H
  // 腿管中心取实测股骨位。原先写 hipR.rx*0.46 = 6.4cm，实测股骨在 8.8cm——
  // 中心偏内 2cm，两条腿管就在中间粘成一整块，同时外侧盖不住大腿（露肉）。
  const xLeg = lm.thighCx
  // hasLegs 为假时整段跳过：髋筒本身已经到裤脚，再往上长一段裤腿只会得到反锥体
  const legSides: ('L' | 'R')[] = hasLegs ? ['L', 'R'] : []
  for (const side of legSides) {
    const sign = side === 'L' ? 1 : -1
    let prevLeg: RingResult | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = lerp(legTopY, hemY, t)
      const st = smooth(t)
      // 腿管按实测腿型取点：每个高度直接读这条腿的中心与半轴。
      // 原先用"整身按角度轮廓"在腿区是错的（两腿之间是空的），
      // 也不再用一个固定椭圆套整条腿（顶部会比髋还宽、外侧又盖不住）。
      // 腿型截面在裆点附近会被骨盆撑到 14cm（那是整段髋部截面，不是大腿），
      // 直接拿它建裤腿，两条腿会在裆部粘成一整块、像一条裙子。
      // 裆点以下 2cm 的截面才是真实大腿：从那里往上取同一个值。
      const leg = rig.legAt(Math.min(y, split - 0.02 * H))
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
      // 裆点附近人体还是一片团块，前裆比大腿前缘靠前 5cm 左右。
      // 裤管只按腿型取 z 向半径，前裆那块皮肤就从裤管前面露出来——
      // 正面看是髋筒下沿与裤腿上沿之间的一条大腿肉带。
      // 这里在裆点上下 10cm 内把 z 向下限抬到人体前后缘，往下快速衰减。
      const nearCrotchY = smooth((y - (split - 0.1 * H)) / (0.1 * H))
      const bodyZ = Math.max(rig.bodyRadiusAt(y, 0), rig.bodyRadiusAt(y, Math.PI))
      const rzCrotch = Math.max(0, bodyZ + cl - cz) * nearCrotchY
      const rzA = Math.max(rz * m, leg.rz + cl, rzCrotch)
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        points.push(
          new THREE.Vector3(cx + Math.sin(theta) * rxA, y, cz + Math.cos(theta) * rzA),
        )
      }
      const weights = pantsWeights(rig, y, side, waistY, hemY)
      const ring = makeRing(b, points, weights, t)
      if (prevLeg) b.bridge(ring.indices, prevLeg.indices)
      prevLeg = ring
    }
    if (prevLeg) {
      b.cap(prevLeg.indices, pantsWeights(rig, hemY, side, waistY, hemY), true)
      // 牛仔裤脚翻边：沿裤脚往上 2.5cm 的一圈，明暗分界就是"卷边"
      if (st.hemCuff) {
        addRingBand(trim, prevLeg, 0.025 * H, 0.003, pantsWeights(rig, hemY, side, waistY, hemY), 1)
      }
    }
  }
}

/**
 * 基础黑短裤版型（恢复自 31cecec 的简洁版本）。
 *
 * 它是最内层贴身件，没有外衣要盖，也没有"从外衣腰口翻出来"的问题，
 * 所以不需要 hipSurface 的 legTopOuter 侧补、不需要 legFloor/rzCrotch 兜底。
 * 曲面 = 实测轮廓 + 松量，一条光滑曲面从腰口接到裤脚，布面不会起台阶。
 */
function buildBaseShorts(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 40
  const ease = spec.ease / 100 / (2 * Math.PI)
  const clear = ease + FABRIC_CLEARANCE + outset
  const waistY = lm.waistY + 0.01 * H
  const hemFloor = lm.kneeY + 0.02 * H
  const hemCeil = lm.crotchY + 0.02 * H
  const hemY = clamp(waistY - spec.length / 100, hemFloor, hemCeil)
  const splitY = lm.perineumY + 0.002 * H
  const hasLegs = hemY < splitY - 0.004 * H
  const split = hasLegs ? splitY : hemY

  // 髋筒：实测轮廓 + 松量，一条到底，不叠加任何保底半径
  const hipRows = 12
  const hipBottom = hasLegs ? split - 0.02 * H : hemY
  let prev: RingResult | null = null
  let hipFirst: RingResult | null = null
  for (let j = 0; j <= hipRows; j++) {
    const t = j / hipRows
    const y = lerp(waistY, hipBottom, t)
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const r = rig.bodyRadiusAt(y, theta) + clear
      points.push(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r))
    }
    const ring = makeRing(b, points, rig.torsoWeights(y), t)
    if (prev) b.bridge(ring.indices, prev.indices)
    else hipFirst = ring
    prev = ring
  }
  if (hipFirst) b.cap(hipFirst.indices, rig.torsoWeights(waistY))
  if (prev) b.cap(prev.indices, rig.torsoWeights(hipBottom), true)

  // 裤腿：实测腿型 + 松量，短裤下摆略放 5% 出廓形
  const rows = 26
  const legSides: ('L' | 'R')[] = hasLegs ? ['L', 'R'] : []
  for (const side of legSides) {
    const sign = side === 'L' ? 1 : -1
    let prevLeg: RingResult | null = null
    let legFirst: RingResult | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = lerp(split, hemY, t)
      const st = smooth(t)
      const leg = rig.legAt(y)
      // 用实测腿型本身做裤管半径，不再用 outerBody-leg.cx 把外侧夹窄——
      // 那会把裤腿收得比大腿还窄，正面/侧面露出一条绿色大腿。
      // legAt 的 rx 是平滑采样的，布面依然平整，没有台阶。
      const flare = 1 + 0.05 * st
      const rx = leg.rx * flare + clear
      const rz = leg.rz * flare + clear
      const cx = sign * lerp(leg.cx, leg.cx * 0.94, st)
      const cz = leg.cz
      const points: THREE.Vector3[] = []
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        points.push(new THREE.Vector3(cx + Math.sin(theta) * rx, y, cz + Math.cos(theta) * rz))
      }
      const weights = pantsWeights(rig, y, side, waistY, hemY)
      const ring = makeRing(b, points, weights, t)
      if (prevLeg) b.bridge(ring.indices, prevLeg.indices)
      else legFirst = ring
      prevLeg = ring
    }
    if (legFirst) b.cap(legFirst.indices, pantsWeights(rig, split, side, waistY, hemY))
    if (prevLeg) b.cap(prevLeg.indices, pantsWeights(rig, hemY, side, waistY, hemY), true)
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
      const rad = hemSurfaceR(rig, y, theta, ease, outset, r.rx, r.rz, m)
      points.push(new THREE.Vector3(Math.sin(theta) * rad, y, Math.cos(theta) * rad))
    }
    const ring = makeRing(b, points, weights, t)
    if (prev) b.bridge(prev.indices, ring.indices)
    else first = ring
    prev = ring
  }

  // 腰头：比裙身收窄一圈的独立带，腰口与褶面有了明确分界（向下长在裙身上）
  if (st.waistband && first) {
    addRingBand(trim, first, 0.032 * H, 0.006, weights, -1)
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
  /** 衣身在该高度的实际半径；给了就按它重新取点，不给就沿用底圈缩放 */
  surface?: (y: number, theta: number) => number,
) {
  const c = new THREE.Vector3()
  for (const p of ring.points) c.add(p)
  c.multiplyScalar(1 / ring.points.length)
  /** 按环的轮廓生成一圈顶点（lift 为沿半径方向的额外外扩） */
  const ringAt = (y: number, extra: number) => {
    const idx: number[] = []
    for (let i = 0; i < ring.points.length; i++) {
      if (surface) {
        // 有衣身轮廓时逐点取半径：腰线以下身体会收窄，
        // 固定半径的带子会悬在衣面外（贴身上衣上那条黑腰带就是这样透出来的）
        const theta = (i / ring.points.length) * TWO_PI
        const r = surface(y, theta) + extra
        idx.push(b.addVertex(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r), 0, 0, weights))
        continue
      }
      const p = ring.points[i]
      const r = Math.hypot(p.x - c.x, p.z - c.z)
      const scale = (r + extra) / (r || 1)
      idx.push(
        b.addVertex(
          new THREE.Vector3(c.x + (p.x - c.x) * scale, y, c.z + (p.z - c.z) * scale),
          0, 0, weights,
        ),
      )
    }
    return idx
  }
  // 底圈必须在【目标 builder】里重新生成。
  // 原先直接复用 ring.indices——那是衣身在另一个 MeshBuilder 里的索引，
  // 拿它去 bridge 等于把腰头连到布料网格里任意几条不相干的边上：
  // 渲染出来是一圈悬空的黑色横条（基础短裤腰头就是这么飘在肚子上的）。
  let prev = ringAt(ring.points[0].y, 0)
  for (let k = 1; k <= 2; k++) {
    const s = k / 2
    const y = ring.points[0].y + dir * height * s
    const idx = ringAt(y, lift)
    // dir=-1（腰头向下长）时是从上往下建面，bridge(prev, idx) 的绕向朝内，
    // 双面材质只会取到背面法线，腰头整体比裤身亮一截；倒过来连即朝外。
    if (dir < 0) b.bridge(idx, prev)
    else b.bridge(prev, idx)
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
  /** 带身上下折边的内沿浮出量；默认 1mm，皮带传 0 让它更贴衣身 */
  innerLift = 0.001,
) {
  const girth = girthScale(rig, spec)
  const SEG = 48
  // 一圈有厚度的带：内沿先落在衣身上，再抬到外表面，上沿对称折回。
  // 原先只有三圈等外扩的点，上下两条边是敞开的——从侧面看像一个悬空的圆箍。
  // 行序必须自下而上：bridge(下面的环, 上面的环) 才是朝外的法线。
  // 自上而下建时腰带整个背面朝外，双面材质在光下只会取到背面法线，
  // 涂成纯红时整条腰带只剩两侧细线，正常渲染时也比衣身亮一截。
  const rows: { y: number; lift: number }[] = [
    { y: yc - halfH, lift: innerLift },
    { y: yc - halfH, lift },
    { y: yc + halfH, lift },
    { y: yc + halfH, lift: innerLift },
  ]
  let prev: number[] | null = null
  for (const r of rows) {
    const ring: number[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * TWO_PI
      ring.push(
        b.addVertex(torsoPoint(rig, spec, r.y, theta, girth, outset, r.lift), 0, 0, rig.torsoWeights(r.y)),
      )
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
  /** 衣身实际半径（裤门襟要贴着髋筒走，不能按上衣的壳半径取点） */
  surface?: (y: number, theta: number) => number,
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
      const liftR = lift * edge
      if (surface) {
        const r = surface(y, theta) + liftR
        ring.push(
          b.addVertex(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r), 0, 0, rig.torsoWeights(y)),
        )
        continue
      }
      ring.push(
        b.addVertex(torsoPoint(rig, spec, y, theta, girth, outset, liftR), 0, 0, rig.torsoWeights(y)),
      )
    }
    if (prev) b.bridge(prev, ring, false)
    prev = ring
  }
}

/**
 * 贴在衣身上的实布片（门襟 / 驳领 / 袋盖）。
 *
 * 结构件早先只有一张零厚度的曲面：边缘和衣身共面，光栅化时谁在前看运气，
 * 渲染出来就是一块"贴纸"。这里把每片做成有厚度的布片——外表面按 lift 抬起，
 * 需要的边折回衣身（底面留 1mm，不和布料共面），折边在光下形成一道真实阴影线。
 */
function addRaisedPanel(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  outset: number,
  rows: number,
  cols: number,
  map: (v: number, u: number) => { y: number; theta: number; lift: number },
  walls: { top?: boolean; bottom?: boolean; left?: boolean; right?: boolean } = {},
) {
  const girth = girthScale(rig, spec)
  const outer: number[][] = []
  const base: number[][] = []
  const outerP: THREE.Vector3[][] = []
  const baseP: THREE.Vector3[][] = []

  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    const oi: number[] = []
    const bi: number[] = []
    const op: THREE.Vector3[] = []
    const bp: THREE.Vector3[] = []
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const m = map(v, u)
      const weights = rig.torsoWeights(m.y)
      // 底面离衣身 1mm：和布面重合会 z-fighting，留 1mm 又看不出来
      const rb = topBodyRadius(rig, spec, m.y, m.theta, girth, outset) + 0.001
      const ro = rb + m.lift
      const po = new THREE.Vector3(Math.sin(m.theta) * ro, m.y, Math.cos(m.theta) * ro)
      const pb = new THREE.Vector3(Math.sin(m.theta) * rb, m.y, Math.cos(m.theta) * rb)
      oi.push(b.addVertex(po, u, v, weights))
      bi.push(b.addVertex(pb, u, v, weights))
      op.push(po)
      bp.push(pb)
    }
    outer.push(oi)
    base.push(bi)
    outerP.push(op)
    baseP.push(bp)
  }

  /**
   * 按「法线要朝 given 方向」铺一个四边形。
   *
   * 这些贴片的四个面是围绕同一块布的：外表面朝外、四条折边朝上下/左右。
   * 绕向必须逐个判断——参数化里 theta 可能随 u 增大，也可能减小
   * （驳领左右两片正好相反），一律按同一个顺序铺就会有一半的面被背面剔除。
   * 把结构件涂成纯红时，门襟、腰带、口袋都只剩四条细线，面本身是空的，
   * 就是这么来的；双面材质平时把它盖住了，但法线取的是背面那一套，
   * 光照下比衣身亮一大截——用户说的"驳领偏亮"。
   */
  const addFacing = (
    ia: number,
    ib: number,
    ic: number,
    id: number,
    pa: THREE.Vector3,
    pb: THREE.Vector3,
    pc: THREE.Vector3,
    want: THREE.Vector3,
  ) => {
    const n = new THREE.Vector3().subVectors(pb, pa).cross(new THREE.Vector3().subVectors(pc, pa))
    if (n.dot(want) >= 0) b.addQuad(ia, ib, ic, id)
    else b.addQuad(ia, id, ic, ib)
  }

  // 外表面：朝径向外侧
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = new THREE.Vector3()
        .add(outerP[j][i])
        .add(outerP[j][i + 1])
        .add(outerP[j + 1][i + 1])
        .add(outerP[j + 1][i])
        .multiplyScalar(0.25)
      addFacing(
        outer[j][i], outer[j][i + 1], outer[j + 1][i + 1], outer[j + 1][i],
        outerP[j][i], outerP[j][i + 1], outerP[j + 1][i + 1],
        new THREE.Vector3(c.x, 0, c.z),
      )
    }
  }
  // 上下沿折回衣身：上沿朝上、下沿朝下
  for (let i = 0; i < cols; i++) {
    if (walls.top) {
      addFacing(
        outer[0][i], outer[0][i + 1], base[0][i + 1], base[0][i],
        outerP[0][i], outerP[0][i + 1], baseP[0][i + 1],
        new THREE.Vector3(0, 1, 0),
      )
    }
    if (walls.bottom) {
      addFacing(
        outer[rows][i], outer[rows][i + 1], base[rows][i + 1], base[rows][i],
        outerP[rows][i], outerP[rows][i + 1], baseP[rows][i + 1],
        new THREE.Vector3(0, -1, 0),
      )
    }
  }
  // 左右折边：背对贴片中心
  for (let j = 0; j < rows; j++) {
    if (walls.left) {
      const t = new THREE.Vector3().subVectors(outerP[j][1], outerP[j][0])
      addFacing(
        base[j][0], outer[j][0], outer[j + 1][0], base[j + 1][0],
        baseP[j][0], outerP[j][0], outerP[j + 1][0],
        t.negate(),
      )
    }
    if (walls.right) {
      const c = cols
      const t = new THREE.Vector3().subVectors(outerP[j][c], outerP[j][c - 1])
      addFacing(
        base[j][c], outer[j][c], outer[j + 1][c], base[j + 1][c],
        baseP[j][c], outerP[j][c], outerP[j + 1][c],
        t,
      )
    }
  }
}

/** 平驳领：左右两片从颈点向下张开的翻折面，外沿离开身体形成折边 */
function addLapels(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const yTop = lm.shoulderY - 0.014 * H
  // 驳点落在胸线略上：原先一路垂到胸下 7cm，两片连成一块 17cm 高的"围兜"，
  // 正面看就是两块大浅色方板。真正的驳领只到驳点为止，下面交给门襟。
  const yBot = lm.chestY - 0.025 * H
  const rows = 7
  const cols = 4
  for (const sign of [1, -1] as const) {
    addRaisedPanel(
      b, rig, spec, outset, rows, cols,
      (v, u) => {
        // 领口一侧高、外沿一侧低：上沿是一条从颈点斜向肩头的斜边。
        // 斜度保持很小：顶端从颈点下移到肩线以下后，外上角若继续按 5cm 下压
        // 会越过驳点，整片翻成一条歪斜的窄条；3.4cm 时左右两片连起来
        // 又像一个尖顶的"心形叶片"，正是用户说的那两片叶子。
        const y = lerp(yTop, yBot, v) - 0.012 * H * u * (1 - v)
        // 平驳领是一块【下尖上宽】的三角翻折面：
        //  · 内沿（胸口 V 的边）在颈根离中线最远，向下收拢到驳点几乎并拢；
        //  · 领面本身在颈根/驳头处最宽，到驳点收成一个尖。
        // 原先两者都反了（inner 0.06→0.12、span 0.10→0.24），
        // 两片在颈口并拢、往下张开，正面就是胸口的"向上箭头"图案。
        // 颈根处两片内沿相距约 10cm（一个领口的宽度），到驳点并拢；
        // 领面本身的宽度在驳头处约 4.5cm，到驳点收成尖。
        const inner = lerp(0.26, 0.02, smooth(v))
        const span = lerp(0.26, 0.06, smooth(v))
        const theta = sign * (inner + span * u)
        // 翻折面要真的"抬起来"：只抬 4~6mm 时和衣身几乎共面，
        // 光照下看不出是翻折，只像贴在胸口的深色贴片。
        // 只在驳点（下端尖端）收掉抬升；颈根那一端必须抬满——
        // 原先两端都收，最宽的那条上沿被压回衣身里，剩下的中段就成了一片"叶子"。
        const endTaper = smooth(clamp((1 - v) / 0.12, 0, 1))
        const lift = (0.0015 + 0.0075 * smooth(u)) * endTaper
        return { y, theta, lift }
      },
      { left: true, right: true },
    )
  }
}

/** 门襟：从上胸到衣摆的一条压襟布层（风衣/大衣/西装；衬衫是窄的纽扣搭门） */
function addPlacket(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  hemY: number,
  outset: number,
  halfAngle = 0.16,
  liftScale = 1,
) {
  const lm = rig.lm
  const H = lm.H
  const yTop = lm.shoulderY - 0.085 * H
  const yBot = hemY + 0.02 * H
  if (yBot >= yTop - 0.04 * H) return
  // 半角 0.16 rad ≈ 前胸 6cm 宽的门襟：双排扣的扣位要落在门襟上，
  // 太窄的门襟（0.1）只能塞下一排扣子，正面看是一条细缝
  addRaisedPanel(
    b, rig, spec, outset, 16, 2,
    (v, u) => ({
      y: lerp(yTop, yBot, v),
      theta: (u - 0.5) * 2 * halfAngle,
      // 上下两端收到 1.2mm：门襟是一层压在上面的布，末端应该"没入"衣身，
      // 而不是留一个 4mm 厚的水平断面——那个端面就是衣摆上方那块外翻的方块。
      lift: (0.0012 + 0.0028 * Math.pow(Math.sin(Math.PI * v), 0.7)) * liftScale,
    }),
    { left: true, right: true },
  )
}

/** 拉链：窄条 + 金属拉头（连帽冲锋衣） */
function addZipper(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, hemY: number, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const yTop = lm.shoulderY - 0.075 * H
  const yBot = hemY + 0.02 * H
  if (yBot >= yTop - 0.04 * H) return
  addRaisedPanel(
    b, rig, spec, outset, 16, 1,
    (v, u) => ({
      y: lerp(yTop, yBot, v),
      theta: (u - 0.5) * 2 * 0.028,
      lift: 0.0035,
    }),
    { top: true, bottom: true, left: true, right: true },
  )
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

/** 一个有厚度的长方体（带扣框条）：结构件要立得住，不能是一张纸 */
function addBox(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  weights: SkinWeight[],
) {
  const v = (x: number, y: number, z: number) => b.addVertex(new THREE.Vector3(x, y, z), 0, 0, weights)
  const a = v(x0, y0, z0)
  const bb = v(x1, y0, z0)
  const c = v(x1, y1, z0)
  const d = v(x0, y1, z0)
  const e = v(x0, y0, z1)
  const f = v(x1, y0, z1)
  const g = v(x1, y1, z1)
  const h = v(x0, y1, z1)
  b.addQuad(a, bb, c, d) // 背面
  b.addQuad(f, e, h, g) // 正面
  b.addQuad(a, e, f, bb) // 底
  b.addQuad(d, c, g, h) // 顶
  b.addQuad(bb, f, g, c) // 右
  b.addQuad(e, a, d, h) // 左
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
  // 3cm 半高（总高 5.5cm）才是腰带，原先 4.1cm 半高更像一条腰封
  addTorsoBand(b, rig, spec, lm.waistY, 0.016 * H, 0.009, outset)
  // 带扣：方形金属框 + 中针。原先是一块实心方板，正面看就是贴在腰上的一张铁片。
  const zc = torsoPoint(rig, spec, lm.waistY, 0, girth, outset, 0.016).z
  const w = 0.034 * H
  const h = 0.04 * H
  const bar = 0.0035 * H
  const depth = 0.008 * H
  const z0 = zc - depth / 2
  const z1 = zc + depth / 2
  const yc = lm.waistY
  const weights = rig.torsoWeights(lm.waistY)
  addBox(metal, -w / 2, w / 2, yc + h / 2 - bar, yc + h / 2, z0, z1, weights)
  addBox(metal, -w / 2, w / 2, yc - h / 2, yc - h / 2 + bar, z0, z1, weights)
  addBox(metal, -w / 2, -w / 2 + bar, yc - h / 2 + bar, yc + h / 2 - bar, z0, z1, weights)
  addBox(metal, w / 2 - bar, w / 2, yc - h / 2 + bar, yc + h / 2 - bar, z0, z1, weights)
  // 中针：从下框条往上伸到框心
  addBox(metal, -bar * 0.5, bar * 0.5, yc - h / 2 + bar, yc + 0.004 * H, z0, z1, weights)
}

/**
 * 茶歇裙的棕色皮质细腰带：细带身 + 金色扣环 + 孔眼 + 车线。
 * 带身走 leather builder（棕色皮革材质），扣环与孔眼走 metal builder，
 * 与主布身分开网格，颜色不会被布料材质吞掉。
 */
function addLeatherBelt(
  leather: MeshBuilder,
  metal: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  yc: number,
  outset: number,
) {
  const lm = rig.lm
  const H = lm.H
  const girth = girthScale(rig, spec)
  const weights = rig.torsoWeights(yc)
  // 细带身：半高 0.9cm（全宽约 3cm）。用户要更紧身：外沿浮出从 3mm 收到
  // 1mm，上下折边内沿从 1mm 收到贴衣身（0）。内沿不再往外翻，带身整个
  // 厚度压进衣身表面，正面/侧面都不再像悬空的箍。
  const halfH = 0.009 * H
  const lift = 0.001
  addTorsoBand(leather, rig, spec, yc, halfH, lift, outset, 0)

  // 金色扣环：正前方(θ=0)，方框 + 中针。上下长度只比带身略长一点
  // （h=0.022H ≈ 3.7cm，带身全宽 0.018H ≈ 3.1cm），不再是大挂扣。
  // 深度随带身收紧，扣环贴着带身，不再外凸。
  const zc = torsoPoint(rig, spec, yc, 0, girth, outset, lift + 0.0015).z
  const w = 0.022 * H
  const h = halfH * 2 + 0.004 * H
  const bar = 0.0028 * H
  const depth = 0.006 * H
  const z0 = zc - depth / 2
  const z1 = zc + depth / 2
  addBox(metal, -w / 2, w / 2, yc + h / 2 - bar, yc + h / 2, z0, z1, weights)
  addBox(metal, -w / 2, w / 2, yc - h / 2, yc - h / 2 + bar, z0, z1, weights)
  addBox(metal, -w / 2, -w / 2 + bar, yc - h / 2 + bar, yc + h / 2 - bar, z0, z1, weights)
  addBox(metal, w / 2 - bar, w / 2, yc - h / 2 + bar, yc + h / 2 - bar, z0, z1, weights)
  addBox(metal, -bar * 0.5, bar * 0.5, yc - h / 2 + bar, yc + 0.003 * H, z0, z1, weights)

  // 孔眼：扣环两侧各排几个小金点，模拟皮带孔
  const holeR = 0.0016 * H
  for (const sign of [-1, 1]) {
    for (let k = 1; k <= 3; k++) {
      const theta = sign * k * 0.16
      const p = torsoPoint(rig, spec, yc, theta, girth, outset, lift + 0.0008)
      // 小方片近似圆孔（避免引入曲线网格）
      addBox(metal, p.x - holeR, p.x + holeR, yc - holeR, yc + holeR, p.z - 0.002, p.z + 0.002, weights)
    }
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
      // 领尖向下逐渐张开，形成翻折的三角。
      // 角度收到 0.05~0.34：原先张到 0.52 rad，两片尖领跑到肩头外，
      // 正面看是肩缝上两块三角形，而不是领子。
      const span = lerp(0.16, 0.34, v)
      const ring: number[] = []
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const theta = sign * lerp(0.05, span, u)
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
