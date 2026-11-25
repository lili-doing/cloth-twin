import * as THREE from 'three'
import type { BodyParams } from '../types'

export interface Vec2 {
  rx: number
  rz: number
}

export interface Landmarks {
  H: number
  shoulderHalf: number
  ankleY: number
  kneeY: number
  crotchY: number
  hipY: number
  waistY: number
  chestY: number
  shoulderY: number
  neckY: number
  headCenterY: number
  headR: number
  armLen: number
  /** 肩关节（肱骨头）在 x 上的位置。有模板时用模板实测值，比 shoulderHalf*0.78 准 */
  armOriginX: number
  /** 肩关节的 y。模板的 upperArm 骨位就是肱骨头，别再减 1.4cm 的经验偏移 */
  armOriginY: number
  /** 肘在「肩→腕」连线上的归一化位置。模板实测 0.51，平均人假设是 0.47 */
  elbowT: number
  /**
   * 19 骨的实测位置（相对身高归一化）。×H 就是米。
   *
   * 有它的时候，骨架的每根骨直接落在资产关节上，`buildRealBody` 的
   * `M_j = T(骨位)·S·T(-模板骨位)` 就退化成同一个纯缩放——整具身体不会被
   * 任何一处关节的平移量差异拽变形。没有它（首屏、资产未就绪）才走参数化兜底。
   */
  jointPos: Record<string, [number, number, number]> | null
  legLen: number
  chestR: Vec2
  waistR: Vec2
  hipR: Vec2
  shoulderR: Vec2
  neckR: Vec2
  /** 股骨中心 x（米，正数）。下装腿管必须落在这里，否则会同时出现"内侧粘连+外侧露肉" */
  thighCx: number
  /** 股骨中心 z（米）。腿管不居中于 z=0，偏后 2cm 左右，不带上它臀部会从裤后穿出 */
  thighCz: number
  /** 大腿横截面半轴（米）。短裤/长裤的腿管按它起筒 */
  thighR: Vec2
  /** 单腿逐高度的实测横截面（米）。有它时腿管按真实腿型取点 */
  legProfile: { y: number; cx: number; cz: number; rx: number; rz: number }[] | null
  /**
   * 真实的裆点高度（米）：两腿开始分开、中缝不再有皮肉的那一层。
   *
   * 不能拿 crotchY 当裆点——那是股骨关节高度（约 54%H），比解剖学裆点
   * （约 49%H）高出 8cm。下装照 crotchY 分腿，裆部那 8cm 就成了一个
   * 敞开的洞，里面的内裤直接露出来（深度图实测裆中心人体比裤面靠前 62mm）。
   */
  perineumY: number
  /**
   * 颈根中心的 z（米）。颈圈必须以它为圆心。
   *
   * 资产的颈根比躯干中轴靠后 5.6cm，而衣物所有截面都是绕 z=0 的射线取点。
   * 领口若还按"以原点为圆心的椭圆"收口，就会在脖子前面空出 6.6cm——
   * 渲染出来就是一个横平、偏前、像一字领的大领口。
   */
  neckCz: number
  /**
   * 肩部截面（米，含三角肌），只覆盖肩线附近几厘米。没有时退化成 sliceProfile。
   */
  shoulderProfile: { y: number; r: number[] }[] | null
  /**
   * 围度缩放曲线（y 米 → 系数）。资产给形状、用户给围度：
   * k = 用户三围 / 资产实测三围，人体截面和衣服截面都乘同一个值。
   */
  girth: { y: number; k: number }[] | null
}

export interface SkinWeight {
  bone: string
  w: number
}

/** 由周长与截面扁平比反解椭圆半轴。解 C = π(a+b)(1+3h/(10+√(4-3h)))，h=((a-b)/(a+b))² */
export function ellipseFromCircumference(circumference: number, depthRatio: number): Vec2 {
  const k = Math.min(0.95, Math.max(0.4, depthRatio))
  let rx = circumference / (2 * Math.PI) / Math.sqrt(k)
  for (let i = 0; i < 32; i++) {
    const a = rx
    const b = rx * k
    const h = ((a - b) / (a + b)) ** 2
    const est = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
    rx *= circumference / est
  }
  return { rx, rz: rx * k }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * 人物资产实测出来的身体比例（全部相对身高归一化，0-1）。
 *
 * 为什么需要它：参数化骨架原先用一组固定系数（胯 = 腿长、头 = 胯 + 0.455H），
 * 那是"平均人"的假设。真实资产的腿长、躯干长、头身比跟这组系数差 3-8%，
 * 把顶点硬映射过去就会明显拉长或压扁。既然目标是"保持原人物形象"，
 * 就该反过来——用资产的比例当骨架比例，衣服跟着骨架走。
 */
export interface LandmarksAnchor {
  crotchY: number
  kneeY: number
  ankleY: number
  hipY: number
  waistY: number
  chestY: number
  shoulderY: number
  neckY: number
  headCenterY: number
  headR: number
  armLen: number
  /** 肩关节半距（x），不是双肩峰宽 */
  armOriginX: number
  /** 肘在「肩→腕」连线上的归一化位置 */
  elbowT: number
  /** 19 骨实测位置（归一化）。有它时骨架完全跟随资产，见 Landmarks.jointPos */
  joints?: Record<string, [number, number, number]>
  /** 资产实测躯干半轴（归一化）。有它时骨架围度跟随资产，人体退化成纯缩放 */
  chestRadii?: Vec2
  waistRadii?: Vec2
  hipRadii?: Vec2
  /** 完整的躯干截面曲线（归一化 y/rx/rz）。有它时 BodyRig.radiusAt 直接用它，
   *  比 buildProfile 的 11 个控制点更精确，乳房/肩胛骨等细节不会丢失 */
  torsoProfile?: { y: number; rx: number; rz: number }[]
  /**
   * 按角度的实测轮廓（归一化）。有它时衣物用真实截面取点，不再用椭圆近似——
   * 乳房两瓣、髋骨、肩胛这些"非椭圆"的地方就不会再穿模或悬空。
   */
  sliceProfile?: { y: number; r: number[] }[]
  /** 大腿实测（归一化）：股骨中心与横截面半轴。下装的腿管按它定位 */
  thigh?: { cx: number; cz: number; rx: number; rz: number }
  /**
   * 单腿的实测横截面（归一化，逐高度）。
   *
   * 整身按角度的轮廓在分腿点以下不可用——两腿之间是空的，θ=0 方向根本量不到
   * 表面。所以腿管改成直接量左腿：每个高度给中心 (cx,cz) 与半轴 (rx,rz)。
   */
  legProfile?: { y: number; cx: number; cz: number; rx: number; rz: number }[]
  /** 真实裆点（归一化）：两腿开始分开的高度。下装从这里分腿 */
  perineumY?: number
  /** 肩部截面（归一化，含三角肌）。衣身肩部收口用它，否则肩顶露肉 */
  shoulderProfile?: { y: number; r: number[] }[]
}

export function landmarks(p: BodyParams, anchor?: LandmarksAnchor | null): Landmarks {
  const H = p.height / 100
  // 周长以厘米输入，几何一律用米——这里统一换算。
  // 有资产实测截面时，围度跟随资产（保持原资产比例优先）；
  // 否则退回到用户参数（首屏、资产未就绪时的兜底）。
  const chestR = anchor?.chestRadii
    ? { rx: anchor.chestRadii.rx * H, rz: anchor.chestRadii.rz * H }
    : ellipseFromCircumference(p.chest / 100, 0.68)
  const waistR = anchor?.waistRadii
    ? { rx: anchor.waistRadii.rx * H, rz: anchor.waistRadii.rz * H }
    : ellipseFromCircumference(p.waist / 100, 0.72)
  const hipR = anchor?.hipRadii
    ? { rx: anchor.hipRadii.rx * H, rz: anchor.hipRadii.rz * H }
    : ellipseFromCircumference(p.hip / 100, 0.76)
  const shoulderHalf = p.shoulder / 100 / 2

  if (anchor) {
    // 资产给形状，用户给围度：把三围的比值算成一条随高度变化的缩放曲线。
    // 之前这里直接沿用资产围度，所以滑杆怎么拖人都不变——等于把"换身材"关掉了。
    const perimeter = (r: Vec2) => {
      const a = Math.max(1e-4, r.rx)
      const b = Math.max(1e-4, r.rz)
      const h = ((a - b) / (a + b)) ** 2
      return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
    }
    const girthOf = (targetCm: number, r: Vec2) => clamp((targetCm / 100) / perimeter(r), 0.86, 1.24)
    const kChest = girthOf(p.chest, chestR)
    const kWaist = girthOf(p.waist, waistR)
    const kHip = girthOf(p.hip, hipR)
    chestR.rx *= kChest
    chestR.rz *= kChest
    waistR.rx *= kWaist
    waistR.rz *= kWaist
    hipR.rx *= kHip
    hipR.rz *= kHip
    // 裆与颈根各放一个 1.0 的锚点，缩放不会在腰以下/肩上突然截断
    const girth = [
      { y: anchor.crotchY * H, k: 1 },
      { y: anchor.hipY * H, k: kHip },
      { y: anchor.waistY * H, k: kWaist },
      { y: anchor.chestY * H, k: kChest },
      { y: anchor.neckY * H, k: 1 },
    ]
    // 手臂这一段必须和模板严格对齐：buildRealBody 给每根骨算一个
    // M_j = T(骨位) · S · T(-模板骨位)，同一根骨上是一个纯缩放；但相邻两根骨
    // 的平移量不同，权重过渡区就会被拉出折痕。原先 rig 把肘放在 0.47、腕放在
    // 0.92 处，而模板的腕在 1.0 —— 手部顶点被硬拽回 8% 臂长（约 4cm），
    // 手腕处就出现一道明显的褶。现在肘/腕都按模板实测，整条手臂退化成纯缩放。
    const armOriginX = anchor.armOriginX * H
    // 大腿：优先用实测（股骨中心 + 横截面），没有就用髋宽/腿长推一个近似
    const thighCx = anchor.thigh ? Math.abs(anchor.thigh.cx) * H : hipR.rx * 0.46
    const thighCz = anchor.thigh ? anchor.thigh.cz * H : 0
    const thighR = anchor.thigh
      ? { rx: anchor.thigh.rx * H, rz: anchor.thigh.rz * H }
      : { rx: hipR.rx * 0.46, rz: hipR.rx * 0.46 }
    return {
      H,
      // 双肩峰宽比肩关节半距宽约 1/0.78，肩宽参数只微调衣服的肩线
      shoulderHalf: (armOriginX / 0.78) * (p.shoulder / 44),
      ankleY: anchor.ankleY * H,
      kneeY: anchor.kneeY * H,
      crotchY: anchor.crotchY * H,
      perineumY: (anchor.perineumY ?? anchor.crotchY - 0.05) * H,
      neckCz: (anchor.joints?.neck?.[2] ?? 0) * H,
      shoulderProfile: anchor.shoulderProfile
        ? anchor.shoulderProfile.map((r) => ({ y: r.y * H, r: r.r.map((v) => v * H) }))
        : null,
      hipY: anchor.hipY * H,
      waistY: anchor.waistY * H,
      chestY: anchor.chestY * H,
      shoulderY: anchor.shoulderY * H,
      neckY: anchor.neckY * H,
      headCenterY: anchor.headCenterY * H,
      headR: anchor.headR * H,
      girth,
      armLen: anchor.armLen * H,
      armOriginX,
      armOriginY: anchor.shoulderY * H,
      elbowT: anchor.elbowT,
      jointPos: anchor.joints ?? null,
      legLen: anchor.crotchY * H,
      chestR,
      waistR,
      hipR,
      shoulderR: { rx: chestR.rx * 1.03, rz: chestR.rz * 0.9 },
      neckR: { rx: 0.034 * H, rz: 0.032 * H },
      thighCx,
      thighCz,
      thighR,
      legProfile: anchor.legProfile
        ? anchor.legProfile.map((r) => ({
            y: r.y * H,
            cx: Math.abs(r.cx) * H,
            cz: r.cz * H,
            rx: r.rx * H,
            rz: r.rz * H,
          }))
        : null,
    }
  }

  const legLen = clamp(p.leg / 100, 0.34 * H, 0.55 * H)
  const crotchY = legLen
  const kneeY = ankleKnee(legLen, H)

  return {
    H,
    shoulderHalf,
    ankleY: 0.042 * H,
    kneeY,
    crotchY,
    perineumY: crotchY - 0.05 * H,
    neckCz: 0,
    shoulderProfile: null,
    hipY: crotchY + 0.062 * H,
    waistY: crotchY + 0.145 * H,
    chestY: crotchY + 0.255 * H,
    shoulderY: crotchY + 0.345 * H,
    neckY: crotchY + 0.385 * H,
    headCenterY: crotchY + 0.455 * H,
    headR: 0.044 * H,
    girth: null,
    armLen: clamp(p.arm / 100, 0.24 * H, 0.42 * H),
    armOriginX: shoulderHalf * 0.78,
    armOriginY: crotchY + 0.345 * H - 0.014 * H,
    elbowT: 0.47,
    jointPos: null,
    legLen,
    chestR,
    waistR,
    hipR,
    // 肩线截面是胸廓截面，不是双肩峰宽——双肩宽由三角肌外沿补足
    shoulderR: { rx: chestR.rx * 1.03, rz: chestR.rz * 0.9 },
    neckR: { rx: 0.034 * H, rz: 0.032 * H },
    thighCx: hipR.rx * 0.46,
    thighCz: 0,
    thighR: { rx: hipR.rx * 0.46, rz: hipR.rx * 0.46 },
    legProfile: null,
  }
}

function ankleKnee(legLen: number, H: number) {
  return 0.042 * H + (legLen - 0.042 * H) * 0.48
}

/**
 * 手臂轴线：人体与袖子共用，保证两者永远同轴。
 *
 * 有 jointPos 时直接用「肩关节 → 腕关节」这条实测连线：资产的手臂并不完全
 * 落在 20.6° 的假设角上（左右还常有 1-2° 的不对称），袖筒跟着实测轴走，
 * 才不会出现"袖子正、胳膊歪"或者反过来。
 */
export function armFrame(lm: Landmarks, side: 'L' | 'R') {
  const sign = side === 'L' ? 1 : -1
  if (lm.jointPos) {
    const u = lm.jointPos[`upperArm${side}`]
    const h = lm.jointPos[`hand${side}`]
    if (u && h) {
      const origin = new THREE.Vector3(u[0] * lm.H, u[1] * lm.H, u[2] * lm.H)
      const dir = new THREE.Vector3(
        (h[0] - u[0]) * lm.H,
        (h[1] - u[1]) * lm.H,
        (h[2] - u[2]) * lm.H,
      )
      const length = dir.length()
      if (length > 1e-4) return { sign, dir: dir.divideScalar(length), origin, length }
    }
  }
  const angle = 0.36
  const dir = new THREE.Vector3(Math.sin(angle) * sign, -Math.cos(angle), 0.02).normalize()
  // 肱骨头并不在肩峰上：双肩峰宽的一半是外沿，骨头要往里收。
  // armOriginX 有模板实测值时直接用，没有才退回 0.78 的经验系数
  const origin = new THREE.Vector3(sign * lm.armOriginX, lm.armOriginY, 0)
  return { sign, dir, origin, length: lm.armLen }
}

const ANCHORS = ['hips', 'spine', 'chest', 'neck', 'head'] as const

const smoothstep = (t: number) => t * t * (3 - 2 * t)

/** 沿骨骼链按归一化位置 t 做平滑混合，返回最多两个影响 */
export function chainWeights(chain: string[], t: number): SkinWeight[] {
  const n = chain.length
  if (n === 1) return [{ bone: chain[0], w: 1 }]
  const x = clamp(t, 0, 1) * (n - 1)
  const i0 = Math.min(n - 2, Math.floor(x))
  const f = smoothstep(x - i0)
  if (f <= 0.0001) return [{ bone: chain[i0], w: 1 }]
  if (f >= 0.9999) return [{ bone: chain[i0 + 1], w: 1 }]
  return [
    { bone: chain[i0], w: 1 - f },
    { bone: chain[i0 + 1], w: f },
  ]
}

export class BodyRig {
  readonly params: BodyParams
  readonly lm: Landmarks
  readonly bones: THREE.Bone[] = []
  readonly boneIndex = new Map<string, number>()
  readonly skeleton: THREE.Skeleton
  readonly root = new THREE.Group()
  /** buildProfile 产出的 96 段平滑曲线（兜底/首屏用） */
  private profile: { y: number[]; rx: number[]; rz: number[] }
  /** 资产实测的 28 段截面曲线（有模板时直接用，更精确） */
  private bodyProfile: { y: number[]; rx: number[]; rz: number[] } | null = null
  /** 按角度的实测轮廓（米）。有它时衣物按真实截面取点，不再用椭圆近似 */
  private slice: { y: number[]; r: Float32Array[]; ang: number } | null = null
  /** 分腿点以下"包住两条腿"的轮廓缓存（按 y 千分位取整） */
  private hullCache = new Map<number, Float32Array>()
  /** 肩部截面（含三角肌）。衣身肩部收口要用它，见 shoulderRadiusAt */
  private shoulderSlice: { y: number[]; r: Float32Array[]; ang: number } | null = null

  constructor(params: BodyParams, anchor?: LandmarksAnchor | null) {
    this.params = params
    this.lm = landmarks(params, anchor)
    this.profile = buildProfile(this.lm, params.build)

    // 有完整 torsoProfile 时直接用，乳房/肩胛骨等细节不会丢失
    if (anchor?.torsoProfile && anchor.torsoProfile.length >= 4) {
      const H = this.lm.H
      const tp = anchor.torsoProfile
      this.bodyProfile = {
        y: tp.map((r) => r.y * H),
        rx: tp.map((r) => r.rx * H),
        rz: tp.map((r) => r.rz * H),
      }
    }

    // 按角度的实测轮廓：衣物的主截面来源
    if (anchor?.sliceProfile && anchor.sliceProfile.length >= 4) {
      const H = this.lm.H
      const sp = anchor.sliceProfile
      this.slice = {
        y: sp.map((r) => r.y * H),
        r: sp.map((r) => Float32Array.from(r.r, (v) => v * H)),
        ang: sp[0].r.length,
      }
    }

    // 肩部截面（含三角肌）：衣身收口时不能只按"无手臂"的躯干轮廓走
    if (anchor?.shoulderProfile && anchor.shoulderProfile.length >= 2) {
      const H = this.lm.H
      const sp = anchor.shoulderProfile
      this.shoulderSlice = {
        y: sp.map((r) => r.y * H),
        r: sp.map((r) => Float32Array.from(r.r, (v) => v * H)),
        ang: sp[0].r.length,
      }
    }

    const specs = boneSpecs(this.lm, params.build)
    const byName = new Map<string, THREE.Bone>()
    const worldPos = new Map<string, THREE.Vector3>()

    for (const s of specs) {
      const bone = new THREE.Bone()
      bone.name = s.name
      const pos = new THREE.Vector3(...s.pos)
      worldPos.set(s.name, pos)
      if (s.parent) {
        const parentPos = worldPos.get(s.parent)!
        bone.position.copy(pos).sub(parentPos)
        byName.get(s.parent)!.add(bone)
      } else {
        bone.position.copy(pos)
        this.root.add(bone)
      }
      byName.set(s.name, bone)
      this.boneIndex.set(s.name, this.bones.length)
      this.bones.push(bone)
    }

    this.root.updateMatrixWorld(true)
    this.skeleton = new THREE.Skeleton(this.bones)
  }

  /** 身体截面半轴（米）。优先用资产实测 torsoProfile，更精确 */
  radiusAt(y: number): Vec2 {
    const prof = this.bodyProfile ?? this.profile
    const { y: ys, rx, rz } = prof
    const k = this.girthAt(y)
    if (y <= ys[0]) return { rx: rx[0] * k, rz: rz[0] * k }
    if (y >= ys[ys.length - 1]) return { rx: rx[rx.length - 1] * k, rz: rz[rz.length - 1] * k }
    let lo = 0
    let hi = ys.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (ys[mid] <= y) lo = mid
      else hi = mid
    }
    const f = (y - ys[lo]) / (ys[hi] - ys[lo] || 1)
    return {
      rx: (rx[lo] + (rx[hi] - rx[lo]) * f) * k,
      rz: (rz[lo] + (rz[hi] - rz[lo]) * f) * k,
    }
  }

  /** 围度缩放系数（1 = 资产原样）。查询都是 O(log n)，够快 */
  girthAt(y: number): number {
    const g = this.lm.girth
    if (!g || g.length < 2) return 1
    if (y <= g[0].y) return 1
    const last = g[g.length - 1]
    if (y >= last.y) return 1
    let lo = 0
    let hi = g.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (g[mid].y <= y) lo = mid
      else hi = mid
    }
    const f = (y - g[lo].y) / (g[hi].y - g[lo].y || 1)
    return g[lo].k + (g[hi].k - g[lo].k) * f
  }

  /**
   * 某个高度、某个方向上的人体外轮廓半径（米）。
   *
   * 衣物按 (sinθ·r, y, cosθ·r) 取点，和这里同一套参数化，所以贴合是精确的。
   * 没有实测表时退化成椭圆：r = 1/√((sinθ/rx)² + (cosθ/rz)²)。
   */
  radiusAtTheta(y: number, theta: number): number {
    const radial = this.bodyRadiusAt(y, theta)
    // 分腿点以下身体是两条独立的腿，"按方向取半径"会在两腿之间切出一个 V 形缺口，
    // 衣服在那里凹进去，里面的下装就透出来。衣服实际是"包住两条腿"的，
    // 所以分腿点以下要并上两条腿椭圆的凸包。
    //
    // 用 max 而不是加权混合：那张按角度的截面表在腿区只量到"有顶点的方向"，
    // 两腿之间的缝里它给的是缝宽（正前方只有 4.6cm），凸包才给得出 6.1cm；
    // 反过来臀部在裆下还有一段下垂（实测 90cm 处后外侧 17.6cm），凸包只到 15.4cm。
    // 两个都不是"真实外轮廓"，取较大者才是"这片布必须包住的东西"。
    const crotch = this.lm.perineumY
    const band = 0.03 * this.lm.H
    const hull = y < crotch + band * 0.6 ? this.legHullAt(y, theta) : 0
    if (hull <= radial) return radial
    // 过渡带整体放在裆部【以上】，避免在裆部出现硬折
    const k = clamp((crotch + band * 0.6 - y) / band, 0, 1)
    return radial + (hull - radial) * k
  }

  /** 两条腿在方向 θ 上的外轮廓半径（米），来自两腿椭圆的凸包 */
  private legHullAt(y: number, theta: number): number {
    const N = 48
    const row = this.legHullRow(y, N)
    let a = theta % (Math.PI * 2)
    if (a < 0) a += Math.PI * 2
    const af = (a / (Math.PI * 2)) * N
    const i0 = Math.floor(af) % N
    const i1 = (i0 + 1) % N
    const f = af - Math.floor(af)
    return row[i0] + (row[i1] - row[i0]) * f
  }

  /**
   * 分腿点以下的"包住两条腿"的轮廓。
   *
   * 为什么不能直接用星形包络：原点正好落在两腿之间的空隙里，正前方那条射线
   * 从缝里穿出去，两条腿都不相交，半径就退化成 0。衣服在那里是跨过缝的
   * 一片布，几何上就是两条腿椭圆的凸包——所以先求凸包，再按方向取半径。
   */
  private legHullRow(y: number, N: number): Float32Array {
    const key = Math.round(y * 1000)
    const cached = this.hullCache.get(key)
    if (cached) return cached
    const leg = this.legAt(y)
    const M = 48
    const pts: { x: number; z: number }[] = []
    for (const sign of [1, -1]) {
      for (let i = 0; i < M; i++) {
        const a = (i / M) * Math.PI * 2
        pts.push({
          x: sign * leg.cx + Math.sin(a) * leg.rx,
          z: leg.cz + Math.cos(a) * leg.rz,
        })
      }
    }
    // Andrew 单调链
    pts.sort((p, q) => (p.x === q.x ? p.z - q.z : p.x - q.x))
    const cross = (o: any, a: any, b: any) =>
      (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
    const lower: any[] = []
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
      lower.push(p)
    }
    const upper: any[] = []
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i]
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
      upper.push(p)
    }
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1))
    const row = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2
      const dx = Math.sin(th)
      const dz = Math.cos(th)
      let best = 0
      for (let k = 0; k < hull.length; k++) {
        const p = hull[k]
        const q = hull[(k + 1) % hull.length]
        // 原点 + t·d 与线段 p→q 的交点
        const ex = q.x - p.x
        const ez = q.z - p.z
        const den = dx * ez - dz * ex
        if (Math.abs(den) < 1e-12) continue
        const t = (p.x * ez - p.z * ex) / den
        const s = (p.x * dz - p.z * dx) / den
        if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6 && t > best) best = t
      }
      row[i] = best
    }
    this.hullCache.set(key, row)
    return row
  }

  /**
   * 实测轮廓的直接查询（不做分腿点过渡）。
   *
   * 下装要按腿取点：θ=90° 是外侧、0° 是前、180° 是后，
   * 直接读这张表就能让裤管在每个高度都贴着真实大腿。
   */
  bodyRadiusAt(y: number, theta: number): number {
    if (!this.slice) return this.ellipseRadiusAt(y, theta)
    return BodyRig.lookupSlice(this.slice, y, theta) * this.girthAt(y)
  }

  /**
   * 肩部半径（含三角肌）。没有肩部表时退化成 bodyRadiusAt。
   *
   * 为什么需要单独一张表：`sliceProfile` 排除了手臂（否则垂下的手臂会把
   * 侧面半径撑成两倍），但肩线以上三角肌本来就是外轮廓的一部分——
   * 实测肩顶最外到 18.9cm，而"无手臂"的躯干轮廓只有 12.6cm。
   * 衣身肩部收口按后者走，肩顶就会露出一条肉（用户反馈的"肩膀处穿模"）。
   */
  shoulderRadiusAt(y: number, theta: number): number {
    if (!this.shoulderSlice) return this.bodyRadiusAt(y, theta)
    return BodyRig.lookupSlice(this.shoulderSlice, y, theta) * this.girthAt(y)
  }

  /** 椭圆近似（没有实测表时的兜底） */
  private ellipseRadiusAt(y: number, theta: number): number {
    const e = this.radiusAt(y)
    const s = Math.sin(theta)
    const c = Math.cos(theta)
    const rx = e.rx > 1e-5 ? e.rx : 1e-5
    const rz = e.rz > 1e-5 ? e.rz : 1e-5
    return 1 / Math.hypot(s / rx, c / rz)
  }

  /** 按角度截面表做双线性查询（角度居中分格，y 线性插值） */
  private static lookupSlice(
    slice: { y: number[]; r: Float32Array[]; ang: number },
    y: number,
    theta: number,
  ): number {
    const { y: ys, r, ang } = slice
    let a = theta % (Math.PI * 2)
    if (a < 0) a += Math.PI * 2
    const af = (a / (Math.PI * 2)) * ang
    // 分格是以整数角度【为中心】存的（见 sliceProfile 的 Math.round），
    // 所以查表必须按"离 af 最近的那个格心 + 往哪一侧偏"来插值。
    // 原先用 floor/ceil 组合：af 落在格子前半段时恰好正确，后半段却拿成了
    // 前两格——整整偏了一格。肩部表只有 24 格时这半格误差就有 1.5cm，
    // 衣身肩顶地板按错的角度取值，于是肩头那条肉一直堵不住。
    const k = Math.round(af)
    const d = af - k
    const a0 = ((k % ang) + ang) % ang
    const a1 = (((k + (d >= 0 ? 1 : -1)) % ang) + ang) % ang
    const at = Math.abs(d)
    const rowAt = (i: number) => {
      const row = r[i]
      return row[a0] + (row[a1] - row[a0]) * at
    }
    if (y <= ys[0]) return rowAt(0)
    if (y >= ys[ys.length - 1]) return rowAt(ys.length - 1)
    let lo = 0
    let hi = ys.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (ys[mid] <= y) lo = mid
      else hi = mid
    }
    const f = (y - ys[lo]) / (ys[hi] - ys[lo] || 1)
    const a2 = rowAt(lo)
    return a2 + (rowAt(hi) - a2) * f
  }

  /** 单腿横截面（米），按高度线性插值。没有实测时用大腿的固定椭圆兜底 */
  legAt(y: number): { cx: number; cz: number; rx: number; rz: number } {
    const lp = this.lm.legProfile
    if (!lp || lp.length < 2) {
      return { cx: this.lm.thighCx, cz: this.lm.thighCz, rx: this.lm.thighR.rx, rz: this.lm.thighR.rz }
    }
    // 表是自上而下还是自下而上都不假设，按 y 排序后再二分
    const rows = lp
    if (y >= rows[0].y) return rows[0]
    const last = rows[rows.length - 1]
    if (y <= last.y) return last
    let lo = 0
    let hi = rows.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (rows[mid].y >= y) lo = mid
      else hi = mid
    }
    const a = rows[lo]
    const b = rows[hi]
    const f = (a.y - y) / (a.y - b.y || 1)
    return {
      cx: a.cx + (b.cx - a.cx) * f,
      cz: a.cz + (b.cz - a.cz) * f,
      rx: a.rx + (b.rx - a.rx) * f,
      rz: a.rz + (b.rz - a.rz) * f,
    }
  }

  /** 躯干归一化位置：从胯到头顶。衣物与人体共用，保证同步形变 */
  torsoT(y: number): number {
    return clamp((y - this.lm.crotchY) / (this.lm.headCenterY - this.lm.crotchY), 0, 1)
  }

  torsoWeights(y: number): SkinWeight[] {
    return chainWeights([...ANCHORS], this.torsoT(y))
  }

  armAxis(side: 'L' | 'R') {
    return armFrame(this.lm, side)
  }

  armT(point: THREE.Vector3, side: 'L' | 'R'): number {
    const { origin, dir, length } = this.armAxis(side)
    return clamp(point.clone().sub(origin).dot(dir) / length, -0.1, 1.2)
  }

  armWeights(t: number, side: 'L' | 'R'): SkinWeight[] {
    return chainWeights(
      [`shoulder${side}`, `upperArm${side}`, `foreArm${side}`, `hand${side}`],
      t,
    )
  }

  legAxis(side: 'L' | 'R') {
    const sign = side === 'L' ? 1 : -1
    const { lm } = this
    const x = sign * lm.hipR.rx * 0.52
    const origin = new THREE.Vector3(x, lm.crotchY + 0.012 * lm.H, 0)
    const length = origin.y - lm.ankleY
    return { origin, dir: new THREE.Vector3(0, -1, 0), length, x }
  }

  legT(y: number): number {
    const { lm } = this
    return clamp((lm.crotchY + 0.012 * lm.H - y) / (lm.crotchY + 0.012 * lm.H - lm.ankleY), 0, 1)
  }

  legWeights(y: number, side: 'L' | 'R'): SkinWeight[] {
    return chainWeights([`thigh${side}`, `shin${side}`, `foot${side}`], this.legT(y))
  }
}

function buildProfile(lm: Landmarks, build: number) {
  const anchors: { y: number; r: Vec2 }[] = [
    { y: lm.ankleY, r: { rx: 0.036 * lm.H * (1 + build * 0.1), rz: 0.032 * lm.H } },
    { y: lm.kneeY, r: { rx: 0.058 * lm.H * (1 + build * 0.12), rz: 0.054 * lm.H } },
    { y: lm.crotchY - 0.04 * lm.H, r: { rx: 0.078 * lm.H * (1 + build * 0.12), rz: 0.074 * lm.H } },
    { y: lm.crotchY, r: { rx: lm.hipR.rx * 0.93, rz: lm.hipR.rz * 0.93 } },
    { y: lm.hipY, r: lm.hipR },
    { y: lm.waistY, r: lm.waistR },
    { y: lm.chestY, r: lm.chestR },
    { y: lm.shoulderY, r: lm.shoulderR },
    // 斜方肌：从肩峰到颈根要有过渡，否则躯干收得太快，整段看起来都是"脖子"
    { y: lm.shoulderY + 0.018 * lm.H, r: { rx: lm.shoulderR.rx * 0.62, rz: lm.shoulderR.rz * 0.68 } },
    { y: lm.neckY, r: { rx: lm.neckR.rx * 1.22, rz: lm.neckR.rz * 1.3 } },
    { y: lm.headCenterY, r: { rx: lm.headR * 0.94, rz: lm.headR * 0.9 } },
  ]
  anchors.sort((a, b) => a.y - b.y)

  const N = 96
  const y0 = anchors[0].y
  const y1 = anchors[anchors.length - 1].y
  const ys: number[] = []
  const rx: number[] = []
  const rz: number[] = []
  for (let i = 0; i < N; i++) {
    const y = y0 + ((y1 - y0) * i) / (N - 1)
    ys.push(y)
    rx.push(piecewise(anchors, y, 'rx'))
    rz.push(piecewise(anchors, y, 'rz'))
  }
  for (let pass = 0; pass < 3; pass++) smooth(rx)
  for (let pass = 0; pass < 3; pass++) smooth(rz)
  return { y: ys, rx, rz }
}

function piecewise(anchors: { y: number; r: Vec2 }[], y: number, key: 'rx' | 'rz') {
  if (y <= anchors[0].y) return anchors[0].r[key]
  const last = anchors[anchors.length - 1]
  if (y >= last.y) return last.r[key]
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i]
    const b = anchors[i + 1]
    if (y >= a.y && y <= b.y) {
      const f = smoothstep((y - a.y) / (b.y - a.y || 1))
      return a.r[key] + (b.r[key] - a.r[key]) * f
    }
  }
  return last.r[key]
}

function smooth(arr: number[]) {
  const copy = arr.slice()
  for (let i = 1; i < arr.length - 1; i++) {
    arr[i] = copy[i - 1] * 0.25 + copy[i] * 0.5 + copy[i + 1] * 0.25
  }
}

interface BoneSpec {
  name: string
  parent: string | null
  pos: [number, number, number]
}

function boneSpecs(lm: Landmarks, build: number): BoneSpec[] {
  const specs = parametricBoneSpecs(lm, build)
  if (!lm.jointPos) return specs
  // 资产实测骨位优先：骨架与模板完全重合，buildRealBody 的
  // M_j = T(骨位)·S·T(-模板骨位) 就退化成整具身体同一个纯缩放，
  // 肩、肘、腕、膝、踝任何一处都不会再被相邻骨的平移差拽出折痕。
  for (const s of specs) {
    const p = lm.jointPos[s.name]
    if (p) s.pos = [p[0] * lm.H, p[1] * lm.H, p[2] * lm.H]
  }
  return specs
}

/** 平均人假设下的骨位。只在资产未就绪（首屏第一帧）时用到 */
function parametricBoneSpecs(lm: Landmarks, build: number): BoneSpec[] {
  const specs: BoneSpec[] = [
    { name: 'hips', parent: null, pos: [0, lm.hipY, 0] },
    { name: 'spine', parent: 'hips', pos: [0, lm.waistY, 0] },
    { name: 'chest', parent: 'spine', pos: [0, lm.chestY, 0] },
    { name: 'neck', parent: 'chest', pos: [0, lm.neckY, 0] },
    { name: 'head', parent: 'neck', pos: [0, lm.headCenterY, 0] },
  ]

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1
    const { origin, dir, length } = armFrame(lm, side)
    const shoulder = origin
    // 腕必须落在 length 的 100% 处：模板的 hand 骨就在那，
    // 差一个百分点都会在手部顶点上留下一道折痕
    const elbow = shoulder.clone().addScaledVector(dir, length * lm.elbowT)
    const wrist = shoulder.clone().addScaledVector(dir, length)
    const handEnd = wrist.clone().addScaledVector(dir, length * 0.1)

    specs.push(
      { name: `shoulder${side}`, parent: 'chest', pos: [sign * lm.shoulderHalf * 0.28, lm.shoulderY - 0.006 * lm.H, 0] },
      { name: `upperArm${side}`, parent: `shoulder${side}`, pos: [shoulder.x, shoulder.y, shoulder.z] },
      { name: `foreArm${side}`, parent: `upperArm${side}`, pos: [elbow.x, elbow.y, elbow.z] },
      { name: `hand${side}`, parent: `foreArm${side}`, pos: [wrist.x, wrist.y, wrist.z] },
    )
    void handEnd

    const hipX = sign * lm.hipR.rx * 0.52
    const kneeY = lm.kneeY
    const kneeX = hipX * 0.94
    specs.push(
      { name: `thigh${side}`, parent: 'hips', pos: [hipX, lm.crotchY + 0.012 * lm.H, 0] },
      { name: `shin${side}`, parent: `thigh${side}`, pos: [kneeX, kneeY, 0.004 * lm.H] },
      { name: `foot${side}`, parent: `shin${side}`, pos: [kneeX * 0.96, lm.ankleY, 0] },
    )
  }

  void build
  return specs
}
