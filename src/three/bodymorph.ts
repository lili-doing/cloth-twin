/**
 * Phase 2：按身材参数对写实人体做「真实形状形变」。
 *
 * 为什么不是直接把 MakeHuman 的 morph target 塞进 GLB：
 *   avatar-f.glb 是 26591 顶点的另一套拓扑，MakeHuman base.obj 是 19158 顶点，
 *   顶点索引不通用；整套换资产又会丢掉现有照片级皮肤贴图 / 真实眼球 / 长发。
 *   scripts/build-body-morphs.mjs 已把 .target 重采样成与拓扑无关的
 *   (归一化身高 y, 角度 θ) → 径向位移 dr 的形变场，这里按顶点自身的 (y,θ) 查表施加。
 *
 * 防穿模的关键（MODELING_SPEC.md 的人体/衣服共同基线）：
 *   衣服半径来自 BodyRig.radiusAtTheta() → bodyRadiusAt() → meta.sliceProfile，
 *   并不直接读人体顶点。所以形变必须【同时】写进 positions 和 sliceProfile，
 *   否则人体鼓出来一块、衣服还按旧轮廓走，立刻穿模。
 *   shoulderProfile 同理（肩顶三角肌）。
 *
 * 故意不动的两处：
 *   1. torsoProfile：它是 landmarks() 计算 girth 的基线，改它会让围度反馈漂移；
 *      整体围度由 girth 负责，形变场只负责形状分布。
 *   2. 顶点 y：MakeHuman 的 dy 是「乳房上提」这类竖直位移，改了顶点高度却
 *      不改 sliceProfile 的行 y，两层就错位了。只用径向位移 dr。
 *
 * 形变场已做零均值（每层高度的环向均值为 0），所以不会重复改变整体围度。
 * 授权：MakeHuman 资产 CC0 1.0（LICENSE.ASSETS.md）。
 */
import type { BodyParams } from '../types'
import { loadAvatarTemplate } from './avatar'
import { loadBodyTemplate, type BodyTemplate, type SliceRow } from './body'

const BASE = (import.meta.env?.BASE_URL ?? '/') as string
const FORMAT = 'clothtwin-body-morphs/1'
const TWO_PI = Math.PI * 2

export type MorphName = 'bust' | 'waist' | 'hips'
const NAMES: MorphName[] = ['bust', 'waist', 'hips']

/** 三个通道对应的解剖锚点骨（与 templateAnchors 的 chestY/waistY/hipY 一致） */
const ANCHOR_BONE: Record<MorphName, string> = {
  bust: 'chest',
  waist: 'spine',
  hips: 'hips',
}

export interface MorphChannel {
  /** 径向位移场，binsY × binsA，单位 = 归一化身高 */
  dr: number[]
  /** 竖直位移场（保留但不使用，见文件头说明） */
  dy: number[]
  /** MakeHuman 坐标系下的形变质心（归一化身高） */
  peakY: number
  yLo: number
  yHi: number
}

export interface BodyMorphs {
  format: string
  source?: string
  note?: string
  binsY: number
  binsA: number
  channels: Record<MorphName, MorphChannel>
}

/** 加载失败时的哨兵：必须非 null，否则 upgradeBody 会反复 setBody 造成死循环 */
const EMPTY: BodyMorphs = {
  format: FORMAT,
  binsY: 1,
  binsA: 1,
  channels: {
    bust: { dr: [], dy: [], peakY: 0.5, yLo: 0, yHi: 1 },
    waist: { dr: [], dy: [], peakY: 0.5, yLo: 0, yHi: 1 },
    hips: { dr: [], dy: [], peakY: 0.5, yLo: 0, yHi: 1 },
  },
}

/**
 * 备份的新人物资产（avatar-morph.glb）的独立加载链路。
 *
 * 这是「开关隔离」的核心：原人物继续走 body.ts::loadBodyTemplate() → avatar-f.glb，
 * 完全不经过这里；只有 viewer 切到 morph 变体时才加载 avatar-morph.glb 并施加形变。
 * 两份资产内容相同，区别只在运行时是否叠加形状形变，所以可以直接对比、随时回退。
 */
let morphBase: BodyTemplate | null = null
let morphPending: Promise<BodyTemplate | null> | null = null
let morphAttempted = false

export function morphLoadAttempted(): boolean {
  return morphAttempted
}

export function getCachedMorphTemplate(): BodyTemplate | null {
  return morphBase
}

async function fetchMorphBase(): Promise<BodyTemplate | null> {
  try {
    const { template } = await loadAvatarTemplate(`${BASE}models/avatar-morph.glb`)
    return template
  } catch (err) {
    // 新人物加载失败不能让页面空白：回退到原人物模板（此时不施加形变）
    console.warn('[bodymorph] avatar-morph.glb 不可用，回退到原人物', err)
    try {
      return await loadBodyTemplate()
    } catch {
      return null
    }
  }
}

/** 幂等加载新人物模板 + 形变数据。失败时 morphBase 是原人物模板或 null */
export function loadMorphTemplate(): Promise<BodyTemplate | null> {
  if (morphPending) return morphPending
  morphPending = Promise.all([fetchMorphBase(), loadBodyMorphs()]).then(([t]) => {
    morphBase = t
    morphAttempted = true
    return t
  })
  return morphPending
}

let cached: BodyMorphs | null = null
let pending: Promise<BodyMorphs> | null = null

export function getCachedBodyMorphs(): BodyMorphs | null {
  return cached
}

/** 幂等加载。失败返回 EMPTY，页面退回「只有 girth、无形状形变」的旧行为，不报错 */
export function loadBodyMorphs(): Promise<BodyMorphs> {
  if (pending) return pending
  pending = fetch(`${BASE}models/body-morphs.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`body-morphs.json ${r.status}`)
      return r.json() as Promise<BodyMorphs>
    })
    .then((m) => {
      if (m?.format !== FORMAT || !m.channels?.bust?.dr?.length || !(m.binsY > 0) || !(m.binsA > 0)) {
        throw new Error('unexpected body-morphs format')
      }
      cached = m
      return m
    })
    .catch(() => {
      cached = EMPTY
      return EMPTY
    })
  return pending
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** 从 meta.torsoProfile 线性插值出归一化半轴 */
function profAt(rows: BodyTemplate['meta']['torsoProfile'], y: number): { rx: number; rz: number } {
  if (!rows.length) return { rx: 0.1, rz: 0.08 }
  if (y <= rows[0].y) return rows[0]
  const last = rows[rows.length - 1]
  if (y >= last.y) return last
  let lo = 0
  let hi = rows.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (rows[mid].y <= y) lo = mid
    else hi = mid
  }
  const a = rows[lo]
  const b = rows[hi]
  const f = (y - a.y) / (b.y - a.y || 1)
  return { rx: a.rx + (b.rx - a.rx) * f, rz: a.rz + (b.rz - a.rz) * f }
}

function anchorY(base: BodyTemplate, name: MorphName): number {
  const j = base.meta.jointHeads[ANCHOR_BONE[name]]
  if (j) return j[1]
  return { bust: 0.72, waist: 0.62, hips: 0.53 }[name]
}

/**
 * 通道强度 = 与 skeleton.ts::girthOf 同一个围度系数 k 的偏离量。
 *
 * 这样「形状变化」和「围度变化」永远同向：用户把胸围调大，girth 让整圈变大，
 * 形变场再让乳房前侧比后侧多凸一点；两者不会一个涨一个缩。
 * 资产实测三围由 torsoProfile 的椭圆周长算出，和 landmarks() 完全同源。
 */
function channelStrength(p: BodyParams, base: BodyTemplate, name: MorphName): number {
  const targetCm = name === 'bust' ? p.chest : name === 'waist' ? p.waist : p.hip
  const r = profAt(base.meta.torsoProfile, anchorY(base, name))
  const a = Math.max(1e-4, r.rx)
  const b = Math.max(1e-4, r.rz)
  const h = ((a - b) / (a + b)) ** 2
  // Ramanujan 椭圆周长，单位 = 归一化身高
  const perimeterN = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
  const perimeterM = perimeterN * (p.height / 100)
  const k = clamp(targetCm / 100 / (perimeterM || 1), 0.86, 1.24)
  return clamp((k - 1) * 8, -1.25, 1.25)
}

/**
 * 查形变场。角度约定与 body.ts::sliceProfile / skeleton.ts::lookupSlice 一致：
 * 分格以整数角度【为中心】，所以按 round + 偏向插值，不能用 floor/ceil。
 */
function sample(m: BodyMorphs, ch: MorphChannel, yMH: number, theta: number): number {
  if (yMH < 0 || yMH > 1) return 0
  const arr = ch.dr
  const fy = yMH * m.binsY - 0.5
  const b0 = clamp(Math.floor(fy), 0, m.binsY - 1)
  const b1 = Math.min(m.binsY - 1, b0 + 1)
  const ty = clamp(fy - b0, 0, 1)
  let a = theta % TWO_PI
  if (a < 0) a += TWO_PI
  const af = (a / TWO_PI) * m.binsA
  const k = Math.round(af)
  const d = af - k
  const a0 = ((k % m.binsA) + m.binsA) % m.binsA
  const a1 = (((k + (d >= 0 ? 1 : -1)) % m.binsA) + m.binsA) % m.binsA
  const ta = Math.abs(d)
  const at = (bi: number) => {
    const row = bi * m.binsA
    return arr[row + a0] + (arr[row + a1] - arr[row + a0]) * ta
  }
  const v0 = at(b0)
  return v0 + (at(b1) - v0) * ty
}

/**
 * 生成按身材形变后的模板副本。原始缓存模板不会被修改（可反复按不同参数生成）。
 * 返回的副本可以直接交给 templateAnchors() 与 buildRealBody()，下游一行不用改。
 */
export function applyBodyMorph(
  base: BodyTemplate,
  params: BodyParams,
  morphs: BodyMorphs,
): BodyTemplate {
  if (!morphs.channels.bust.dr.length) return base

  const offsets = {} as Record<MorphName, number>
  const targets = {} as Record<MorphName, number>
  const sigmas = {} as Record<MorphName, number>
  const strengths = {} as Record<MorphName, number>
  for (const n of NAMES) {
    const ch = morphs.channels[n]
    targets[n] = anchorY(base, n)
    // MakeHuman 与本资产的头身比/腰线不同：把形变质心平移到本资产的实测骨位
    offsets[n] = ch.peakY - targets[n]
    sigmas[n] = Math.max(0.06, (ch.yHi - ch.yLo) * 0.55)
    strengths[n] = channelStrength(params, base, n)
  }
  if (NAMES.every((n) => Math.abs(strengths[n]) < 1e-4)) return base

  /** 该 (y, θ) 上的合成径向位移（归一化身高单位） */
  const drAt = (y: number, theta: number): number => {
    let out = 0
    for (const n of NAMES) {
      const s = strengths[n]
      if (Math.abs(s) < 1e-4) continue
      // 高斯窗：把形变限制在本通道的解剖区域，头/手/脚/腿不受影响
      const dy = y - targets[n]
      const w = Math.exp(-0.5 * (dy / sigmas[n]) ** 2)
      if (w < 1e-4) continue
      out += s * w * sample(morphs, morphs.channels[n], y + offsets[n], theta)
    }
    return out
  }

  // ---- 1. 人体顶点 ----
  const positions = Float32Array.from(base.positions)
  const { joints, weights, vertexCount } = base
  for (let i = 0; i < vertexCount; i++) {
    // 只作用躯干（hips/spine/chest，骨序 0..2），与 buildRealBody 的 girth 一致
    let torsoWeight = 0
    for (let k = 0; k < 4; k++) {
      const j = joints[i * 4 + k]
      if (j <= 2) torsoWeight += weights[i * 4 + k]
    }
    if (torsoWeight < 1e-3) continue
    const ix = i * 3
    const x = positions[ix]
    const y = positions[ix + 1]
    const z = positions[ix + 2]
    const r = Math.hypot(x, z)
    if (r < 1e-5) continue
    let theta = Math.atan2(x, z)
    if (theta < 0) theta += TWO_PI
    const dr = drAt(y, theta) * torsoWeight
    if (Math.abs(dr) < 1e-7) continue
    positions[ix] = x + (dr * x) / r
    positions[ix + 2] = z + (dr * z) / r
    // 不动 y：见文件头说明
  }

  // ---- 2. 衣服读的轮廓表（必须与上面同步，否则穿模）----
  const shapeRow = (row: SliceRow): SliceRow => ({
    y: row.y,
    r: row.r.map((r0, a) =>
      Math.max(1e-4, r0 + drAt(row.y, (a / row.r.length) * TWO_PI)),
    ),
  })
  const meta = {
    ...base.meta,
    sliceProfile: base.meta.sliceProfile?.map(shapeRow),
    shoulderProfile: base.meta.shoulderProfile?.map(shapeRow),
  }

  return { ...base, positions, meta }
}
