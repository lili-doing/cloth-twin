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
  c === 'tee' || c === 'shirt' || c === 'hoodie' || c === 'dress' || c === 'coat' || c === 'vest'

/** 各品类的可见细节默认值。spec.details 里的显式设置优先 */
const DETAIL_DEFAULTS: Record<Category, Partial<GarmentDetails>> = {
  tee: {},
  shirt: { buttons: true },
  hoodie: { pockets: true, ribbedHem: true, ribbedCuffs: true },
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

/** 衣物截面半径：人体半径 + 松量 + 层间外扩，腰线以下转为盖过下装的垂坠轮廓 */
function garmentRadius(rig: BodyRig, spec: GarmentSpec, y: number, outset = 0) {
  const lm = rig.lm
  const ease = spec.ease / 100 / (2 * Math.PI)
  const body = rig.radiusAt(y)
  const baseRx = body.rx + ease + FABRIC_CLEARANCE + outset
  const baseRz = body.rz + ease + FABRIC_CLEARANCE + outset
  // 上衣要压在下装外面。松量小的上衣（真丝衬衫 4cm）单独靠 ease 盖不住宽松牛仔裤，
  // 所以腰线以下给一个与自身松量无关的最小垂坠量。
  const drapeEase = Math.max(ease, 0.02)
  const belowWaist = smooth((lm.waistY - y) / (0.16 * lm.H))
  const hangRx = lm.hipR.rx + drapeEase + 0.03 + outset
  const hangRz = lm.hipR.rz + drapeEase + 0.03 + outset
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

  // ---- 胸部隆起参数：只在 tee/shirt 等贴身款生效，外套/连衣裙跳过 ----
  const bustBand = isTee || spec.category === 'shirt' ? 0.09 * H : 0
  const bustCenterY = lm.chestY + 0.006 * H // 乳房中心略低于 chest 骨位

  // 主筒身
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    const r = garmentRadius(rig, spec, y, outset)
    const drape = smooth((lm.hipY - y) / (0.22 * H)) * 0.018

    // 胸部隆起量：在 bustCenterY 附近正面额外推出，模拟乳房撑起衣服
    const bustDy = Math.abs(y - bustCenterY)
    const bustT = bustBand > 0 ? Math.max(0, 1 - bustDy / bustBand) : 0
    const bustLift = bustT * 0.025 * H // 线性衰减，最大隆起 ~4.3cm

    const points: THREE.Vector3[] = []
    // 下摆罗纹：最后 10% 行做环向沟槽调制
    const rib =
      details.ribbedHem && t > 0.9 ? 0.045 * smooth((t - 0.9) / 0.1) : 0
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const front = Math.max(0, Math.cos(theta)) // 正面因子
      const bustF = front * front * bustT
      // 褶皱：胸部区域加入细微波纹，模拟布料被撑起的自然褶皱
      const wrinkle = bustLift > 0.0005
        ? 0.012 * Math.sin(theta * 12 + y * 60) * front * bustT
        : 0
      const m =
        (1 + drape * Math.sin(theta * 7 + 0.6)) *
        (1 - rib * (0.5 + 0.5 * Math.cos(theta * 26))) *
        (1 + wrinkle)
      // 胸部隆起：正面区域同时在 x/z 方向扩展，形成自然半球形隆起
      const rxMod = r.rx + bustLift * bustF * 0.4
      const rzMod = r.rz + bustLift * bustF
      points.push(
        new THREE.Vector3(
          Math.sin(theta) * rxMod * m,
          y,
          Math.cos(theta) * rzMod * m,
        ),
      )
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口：沿肩线自然升起，而非在 3cm 内硬收成方肩
  const capRows = 6
  const shR = garmentRadius(rig, spec, shoulderY, outset)
  // T 恤肩部贴身：像内衣一样紧贴肩膀，减少松量
  const shoulderRx = isTee
    ? lm.shoulderR.rx + FABRIC_CLEARANCE + outset
    : shR.rx
  const shoulderRz = isTee
    ? lm.shoulderR.rz + FABRIC_CLEARANCE + outset
    : shR.rz
  const neckX = lm.neckR.rx + ease * 0.55 + 0.008
  const neckZ = lm.neckR.rz + ease * 0.55 + 0.008
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  const vDepth = spec.collar === 'v' ? 0.075 * H : 0
  let last: RingResult | null = prev

  for (let k = 1; k <= capRows; k++) {
    const s = k / capRows
    // 马甲肩带窄：截面收得更快，露出肩头
    const e = isVest ? smooth(s) ** 0.72 : smooth(s)
    const y = shoulderY + rise * e
    const rx = lerp(shoulderRx, neckX, e)
    const rz = lerp(shoulderRz, neckZ, e)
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
    let ribPrev = last
    for (let k = 1; k <= ribRows; k++) {
      const s = k / ribRows
      const scale = 1 + (flare - 1) * Math.sin(s * Math.PI * 0.8)
      const dy = bandH * s
      const points = last.points.map(
        (p) => new THREE.Vector3(p.x * scale, p.y + dy, p.z * scale),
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
    addSleeves(b, rig, spec, ease, sleeveLen, details.ribbedCuffs, outset)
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
) {
  const lm = rig.lm
  const H = lm.H
  for (const side of ['L', 'R'] as const) {
    const { origin, dir, length } = rig.armAxis(side)
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
    const up = new THREE.Vector3().crossVectors(dir, right).normalize()
    const tEnd = clamp(sleeveLen / lm.armLen, 0.18, 1.04)
    const rowsS = 16
    let prevS: RingResult | null = null
    let firstS: RingResult | null = null
    for (let j = 0; j <= rowsS; j++) {
      // 起点放在肩关节稍下方：手臂轴倾斜约 21°，往负方向走会跑到肩线上方，
      // 袖山封口就会从肩部冒出来，形成腋下/肩头的破洞
      const t = lerp(0.04, tEnd, j / rowsS)
      const base = armRadius(H, lm, t)
      const r = base + ease * 0.85 + 0.006 + outset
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
    addSleeves(b, rig, spec, ease, sleeveLen, false, outset)
  }
}

function buildPants(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec, outset: number) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 40
  const ease = spec.ease / 100 / (2 * Math.PI)
  const isShorts = spec.category === 'shorts'
  const waistY = lm.waistY + 0.01 * H
  // hemFloor 是「最低能到哪」（最长），hemCeil 是「最高能到哪」（最短）。
  // 这两个边界原先都写反了：短裤的 hemFloor 被抬到胯骨以上、hemCeil 又落在膝盖，
  // 于是 clamp 出来永远等于膝盖高度，短裤渲染成一条及膝裙，裤腿长度还算成负数。
  const hemFloor = isShorts ? lm.kneeY + 0.02 * H : lm.ankleY - 0.02 * H
  const hemCeil = isShorts ? lm.crotchY + 0.02 * H : lm.kneeY
  const hemY = clamp(waistY - spec.length / 100, hemFloor, hemCeil)
  const splitY = lm.crotchY + 0.02 * H
  // 裤脚高于分腿点（超短裤 / 贴身内裤）时不该再造裤腿：从分腿点往上"倒长"
  // 会得到一个反锥体，顶点贴在髋骨外侧，被 thigh 骨一转就顶出外衣。
  // 基础黑短裤从浅色衬衫腰口翻出来，一半就是这个反锥体造成的。
  const hasLegs = hemY < splitY - 0.004 * H
  const split = hasLegs ? splitY : hemY

  // ---- 髋部：单筒，从腰到分腿点 ----
  const hipRows = 12
  const hipBottom = hasLegs ? split - 0.05 * H : hemY
  let prev: RingResult | null = null
  let hipFirst: RingResult | null = null
  for (let j = 0; j <= hipRows; j++) {
    const t = j / hipRows
    const y = lerp(waistY, hipBottom, t)
    const r = rig.radiusAt(y)
    const clear = ease + FABRIC_CLEARANCE + outset
    // 髋部不能比臀部截面还小，否则臀部会从短裤里顶出来（穿模）。
    // 但这个下限只能在髋骨以下生效——从腰线就按臀围撑开的话，短裤的腰口
    // 会比贴身的衬衫还宽，深色短裤就从衬衫里翻出来了。所以按"离腰线多远"渐入。
    const hipT = smooth((waistY - y) / (0.09 * H))
    const floorRx = lm.hipR.rx + clear * 0.85
    const floorRz = lm.hipR.rz + clear * 0.85
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const rx = lerp(r.rx + clear, Math.max(r.rx + clear, floorRx), hipT)
      const rz = lerp(r.rz + clear, Math.max(r.rz + clear, floorRz), hipT)
      points.push(new THREE.Vector3(Math.sin(theta) * rx, y, Math.cos(theta) * rz))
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
  const xLeg = lm.hipR.rx * 0.46
  const thighR = 0.052 * H * (1 + rig.params.build * 0.14)
  // 短裤下摆比大腿围略放，才有"短裤"的版型。但基础贴身短裤必须收着——
  // 它是最内层，一旦在某个高度比外面那条长裤更宽，就会从裤腿里顶出来。
  // 长裤越往下越收，短裤越往下越放，两者在同一条 y 上必然交叉。
  const cuffR = isShorts ? (spec.isBase ? thighR : 0.058 * H) : 0.036 * H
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
      // 裤管不能贴着腿收，直筒版型靠这条下限维持
      const straight = lerp(thighR, cuffR, Math.pow(st, 0.85))
      const base = Math.max(legRadius(H, rig.params.build, lm, y, t), straight)
      const cx = sign * lerp(xLeg, xLeg * 0.92, st)
      const r = base + ease + FABRIC_CLEARANCE + outset
      const kneePinch = isShorts
        ? 0
        : Math.exp(-Math.pow((y - lm.kneeY) / (0.06 * H), 2)) * 0.04
      const points: THREE.Vector3[] = []
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        const m = 1 - kneePinch
        points.push(new THREE.Vector3(cx + Math.sin(theta) * r * m, y, Math.cos(theta) * r * m))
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
