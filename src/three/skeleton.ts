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
    // 位置一律取资产实测比例；围度也跟随资产，人体顶点退化成纯缩放。
    //
    // 手臂这一段必须和模板严格对齐：buildRealBody 给每根骨算一个
    // M_j = T(骨位) · S · T(-模板骨位)，同一根骨上是一个纯缩放；但相邻两根骨
    // 的平移量不同，权重过渡区就会被拉出折痕。原先 rig 把肘放在 0.47、腕放在
    // 0.92 处，而模板的腕在 1.0 —— 手部顶点被硬拽回 8% 臂长（约 4cm），
    // 手腕处就出现一道明显的褶。现在肘/腕都按模板实测，整条手臂退化成纯缩放。
    const armOriginX = anchor.armOriginX * H
    return {
      H,
      // 双肩峰宽比肩关节半距宽约 1/0.78，肩宽参数只微调衣服的肩线
      shoulderHalf: (armOriginX / 0.78) * (p.shoulder / 44),
      ankleY: anchor.ankleY * H,
      kneeY: anchor.kneeY * H,
      crotchY: anchor.crotchY * H,
      hipY: anchor.hipY * H,
      waistY: anchor.waistY * H,
      chestY: anchor.chestY * H,
      shoulderY: anchor.shoulderY * H,
      neckY: anchor.neckY * H,
      headCenterY: anchor.headCenterY * H,
      headR: anchor.headR * H,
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
    hipY: crotchY + 0.062 * H,
    waistY: crotchY + 0.145 * H,
    chestY: crotchY + 0.255 * H,
    shoulderY: crotchY + 0.345 * H,
    neckY: crotchY + 0.385 * H,
    headCenterY: crotchY + 0.455 * H,
    headR: 0.044 * H,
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
    if (y <= ys[0]) return { rx: rx[0], rz: rz[0] }
    if (y >= ys[ys.length - 1]) return { rx: rx[rx.length - 1], rz: rz[rz.length - 1] }
    let lo = 0
    let hi = ys.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (ys[mid] <= y) lo = mid
      else hi = mid
    }
    const f = (y - ys[lo]) / (ys[hi] - ys[lo] || 1)
    return { rx: rx[lo] + (rx[hi] - rx[lo]) * f, rz: rz[lo] + (rz[hi] - rz[lo]) * f }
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
