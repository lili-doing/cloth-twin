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

/** 衣物截面半径：人体半径 × 尺码倍率 + 层间外扩，腰线以下转为盖过下装的垂坠轮廓 */
function garmentRadius(rig: BodyRig, spec: GarmentSpec, y: number, outset = 0) {
  const lm = rig.lm
  const ease = spec.ease / 100 / (2 * Math.PI)
  const girth = girthScale(rig, spec)
  const body = rig.radiusAt(y)
  const baseRx = body.rx * girth + FABRIC_CLEARANCE + outset
  const baseRz = body.rz * girth + FABRIC_CLEARANCE + outset
  // 上衣要压在下装外面。松量小的上衣（真丝衬衫 4cm）单独靠 ease 盖不住宽松牛仔裤，
  // 所以腰线以下给一个与自身松量无关的最小垂坠量。
  const drapeEase = Math.max(ease, 0.02)
  const belowWaist = smooth((lm.waistY - y) / (0.16 * lm.H))
  // 髋部也要跟着尺码放大，否则 XL 大衣的下摆会收进身体
  const hangRx = lm.hipR.rx * girth + drapeEase + 0.03 + outset
  const hangRz = lm.hipR.rz * girth + drapeEase + 0.03 + outset
  return {
    rx: lerp(baseRx, Math.max(baseRx, hangRx), belowWaist),
    rz: lerp(baseRz, Math.max(baseRz, hangRz), belowWaist),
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
  const b = new MeshBuilder(rig.boneIndex)
  const details = resolveDetails(spec)
  const extraMeshes: THREE.SkinnedMesh[] = []

  if (spec.category === 'dress') buildDress(b, rig, spec, outset)
  else if (spec.category === 'pants' || spec.category === 'shorts') buildPants(b, rig, spec, outset)
  else if (spec.category === 'skirt') buildSkirt(b, rig, spec, outset)
  else buildTop(b, rig, spec, details, outset)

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
      btnMesh.bind(rig.skeleton)
      extraMeshes.push(btnMesh)
    }
  }

  return [mesh, ...extraMeshes]
}

function buildTop(
  b: MeshBuilder,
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

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 贴身款（T恤 / 衬衫 / 马甲 / 基础层）直接贴住实测截面。
  // 宽松款（外套 / 卫衣）腰线以下要压在下装外面，额外给一个垂坠量。
  const fitted = isTee || spec.category === 'shirt' || isVest || spec.isBase === true
  // 档案尺码倍率：衣身按满倍率放大，肩宽与袖子各收一档，
  // 否则一个 oversize 卫衣会把肩头撑成两个球
  const girth = girthScale(rig, spec)
  const shoulderGirth = 1 + (girth - 1) * 0.55
  const sleeveGirth = 1 + (girth - 1) * 0.65

  // 主筒身
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    // 宽松款才张开。原先不分品类一律按 hipR + 5cm 张开，T恤下摆被撑成 A 字裙，
    // 66% 的面积离身体超过 1.6cm——这就是"白T像连衣裙"的直接原因。
    const hang = fitted ? 0 : smooth((lm.waistY - y) / (0.16 * H)) * (0.02 + ease)
    const drape = smooth((lm.hipY - y) / (0.22 * H)) * 0.006
    // 下摆罗纹：最后 10% 行做环向沟槽调制
    const rib = details.ribbedHem && t > 0.9 ? 0.045 * smooth((t - 0.9) / 0.1) : 0

    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      // 人体真实轮廓 × 档案尺码倍率 + 间隙。不再用椭圆近似，也不再额外堆一层"乳房隆起"：
      // 实测截面里本来就有乳房，再叠一个球冠就成了两块硬边贴片。
      // 胸线以上把倍率平滑收到肩部倍率，否则肩圈会和筒身差出一截台阶
      const toShoulder = smooth(clamp((y - lm.chestY) / Math.max(lm.shoulderY - lm.chestY, 1e-3), 0, 1))
      const rowGirth = lerp(girth, shoulderGirth, toShoulder)
      const r = rig.radiusAtTheta(y, theta) * rowGirth + FABRIC_CLEARANCE + outset + hang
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
    addSleeves(b, rig, spec, ease, sleeveLen, details.ribbedCuffs, outset, sleeveGirth)
  }

  // 前片贴袋
  if (details.pockets) {
    const pokTop = Math.min(shoulderY - 0.13 * H, hemY + 0.16 * H)
    addPocket(b, rig, spec, pokTop, outset)
  }
}

/** 袖筒：人体与袖子共用 armFrame 轴线，末端可做罗纹收口 */
function addSleeves(
  b: MeshBuilder,
  rig: BodyRig,
  spec: GarmentSpec,
  ease: number,
  sleeveLen: number,
  ribbedCuffs: boolean,
  outset: number,
  /** 袖筒跟着尺码放大的倍率（比衣身小一档，避免袖山鼓包） */
  sleeveGirth = 1,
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
function buildDress(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 48
  const ease = spec.ease / 100 / (2 * Math.PI)
  const shoulderY = lm.shoulderY
  const waistY = lm.waistY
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
    const pleatAmp = pleats > 0 ? 0.05 * smooth(clamp((waistY - y) / (0.12 * H), 0, 1)) : 0
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const m = 1 + pleatAmp * Math.cos(theta * pleats)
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

  // 吊带/短袖
  const sleeveLen = spec.sleeve / 100
  if (sleeveLen > 0.02) {
    addSleeves(b, rig, spec, ease, sleeveLen, false, outset, 1 + (girthScale(rig, spec) - 1) * 0.65)
  }
}

function buildPants(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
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
      const flare = isShorts ? 1 + 0.05 * st : 1 + 0.45 * wide * st
      const rx = baseW * girth * flare + cl
      const rz = leg.rz * girth * flare + cl
      const cx = sign * lerp(leg.cx, leg.cx * 0.94, st)
      const cz = leg.cz
      const kneePinch = isShorts
        ? 0
        : Math.exp(-Math.pow((y - lm.kneeY) / (0.06 * H), 2)) * 0.04
      const points: THREE.Vector3[] = []
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        const m = 1 - kneePinch
        points.push(
          new THREE.Vector3(cx + Math.sin(theta) * rx * m, y, cz + Math.cos(theta) * rz * m),
        )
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

function buildSkirt(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 64
  const ease = spec.ease / 100 / (2 * Math.PI)
  const waistY = lm.waistY + 0.012 * H
  const hemY = clamp(waistY - spec.length / 100, lm.kneeY - 0.05 * H, waistY - 0.12 * H)
  const rows = 20
  const hemR = Math.max(spec.hem / 100 / (2 * Math.PI), lm.hipR.rx + 0.04)
  const pleats = Math.max(0, Math.round(spec.pleats))
  const weights = rig.torsoWeights(waistY)

  let prev: RingResult | null = null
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
    const pleatAmp = pleats > 0 ? 0.055 * smooth(t) : 0
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const m = 1 + pleatAmp * Math.cos(theta * pleats)
      points.push(new THREE.Vector3(Math.sin(theta) * r.rx * m, y, Math.cos(theta) * r.rz * m))
    }
    const ring = makeRing(b, points, weights, t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }
}
