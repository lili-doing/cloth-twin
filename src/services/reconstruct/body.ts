/**
 * 从正面全身照拟合 BodyParams。
 *
 * 与 estimateBodyFromImage 的区别：那条路径只用包围盒长宽比，这里会
 * 找肩/胸/腰/髋的解剖行，按椭圆截面把正面宽度反解成周长。
 * 仍然不是三维重建：深度是假设出来的（depthRatio），所以每项都带置信度。
 */

import type { BodyParams } from '../../types'
import { segment, silhouette } from './analyze'
import { circumferenceFromWidth } from './geometry'
import type {
  BodyFitInput,
  BodyFitResult,
  FieldEstimate,
  RgbaImage,
  Silhouette,
} from './types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round1 = (v: number) => Math.round(v * 10) / 10

export { circumferenceFromWidth }

/**
 * 躯干正面宽。整行跨度在「手臂自然下垂」时会多算两条手臂：
 * 手臂与躯干之间通常有一条背景缝，此时 centerRun 就是干净的躯干宽；
 * 贴在一起时无法分离，只能按固定的臂厚余量扣减，并降低置信度。
 */
export const ARM_MERGE_TORSO_RATIO = 0.78

export function torsoWidthAt(
  sil: Silhouette,
  y: number,
  armsSeparate = false,
): { width: number; separated: boolean } {
  if (y < 0 || y >= sil.width.length) return { width: 0, separated: false }
  const span = sil.width[y]
  const run = sil.centerRun[y]
  if (span <= 0) return { width: 0, separated: false }
  // 中间段明显短于整行 → 两侧是手臂，取中间段
  if (run > 0 && run < span * 0.94) return { width: run, separated: true }
  // 整行连成一片：若手臂在下方某处能分开，说明这一行手臂还没进入画面（肩线以上），
  // 整行跨度就是躯干；否则是手臂贴住躯干，只能扣减臂厚
  if (armsSeparate && run >= span * 0.94) return { width: span, separated: true }
  return { width: span * ARM_MERGE_TORSO_RATIO, separated: false }
}

/** 躯干下方是否存在「手臂与躯干分开」的行；决定了整行连通时该如何理解 */
export function armsSeparateSomewhere(sil: Silhouette, fromRow: number): boolean {
  const h = sil.bottom - sil.top
  const end = Math.min(sil.width.length, fromRow + Math.round(h * 0.35))
  for (let y = Math.max(0, fromRow); y < end; y++) {
    const span = sil.width[y]
    const run = sil.centerRun[y]
    if (span > 0 && run > 0 && run < span * 0.94) return true
  }
  return false
}

const PRESETS: Record<string, Partial<BodyParams>> = {
  slim: { chest: 86, waist: 66, hip: 88, shoulder: 42, build: 0.15 },
  regular: { chest: 92, waist: 76, hip: 96, shoulder: 44, build: 0.45 },
  athletic: { chest: 98, waist: 78, hip: 98, shoulder: 46, build: 0.65 },
  strong: { chest: 104, waist: 88, hip: 102, shoulder: 48, build: 0.78 },
  curvy: { chest: 98, waist: 80, hip: 108, shoulder: 42, build: 0.72 },
  plus: { chest: 108, waist: 94, hip: 114, shoulder: 44, build: 0.88 },
}

interface Landmarks {
  headTop: number
  footBottom: number
  shoulderRow: number
  chestRow: number
  waistRow: number
  hipRow: number
}

/** 在轮廓里找肩/胸/腰/髋。找不到的行回落到解剖比例。 */
export function findLandmarks(sil: Silhouette): Landmarks | null {
  const top = sil.top
  const bottom = sil.bottom
  const h = bottom - top
  if (h < 20) return null

  const spanAt = (y: number) => (y >= 0 && y < sil.width.length ? sil.width[y] : 0)
  // 躯干宽：手臂与躯干分开时只取中间那段，否则扣减臂厚（见 torsoWidthAt）
  const rowOf = (frac: number) => top + Math.round(h * frac)
  let armsSeparate = false
  const torsoAt = (y: number) => torsoWidthAt(sil, y, armsSeparate).width

  // 颈：上 1/4 里最窄的一行（头与肩之间）。用整行跨度，因为头/颈处手臂还没出现。
  let neckRow = rowOf(0.12)
  let neckWidth = Number.POSITIVE_INFINITY
  for (let y = rowOf(0.06); y < rowOf(0.24); y++) {
    const w = spanAt(y)
    if (w > 0 && w < neckWidth) {
      neckWidth = w
      neckRow = y
    }
  }
  if (!Number.isFinite(neckWidth)) neckWidth = 0

  // 肩：颈之后宽度第一次明显超过颈宽。之后不再用「最宽行」——
  // 那通常就是肩线本身或胸线，会把肩宽和胸宽混为一谈。
  let shoulderRow = -1
  for (let y = neckRow; y < rowOf(0.3); y++) {
    if (spanAt(y) > neckWidth * 1.45) {
      shoulderRow = y
      break
    }
  }
  if (shoulderRow < 0) shoulderRow = rowOf(0.17)
  armsSeparate = armsSeparateSomewhere(sil, shoulderRow)

  // 胸：肩下 3%–22% 身高之间躯干最宽的一行（乳头线约在身高 26% 处）
  let chestRow = rowOf(0.26)
  let chestWidth = 0
  for (let y = shoulderRow + Math.round(h * 0.03); y <= shoulderRow + Math.round(h * 0.22); y++) {
    const w = torsoAt(y)
    if (w > chestWidth) {
      chestWidth = w
      chestRow = y
    }
  }

  // 裆：中线下出现持续空档的第一行。腰/髋必须在其上方测量，
  // 否则分腿处 centerRun 只剩一条腿，会把腰围量成大腿围。
  let crotchRow = bottom
  let run = 0
  for (let y = rowOf(0.45); y <= bottom; y++) {
    if (sil.centerGap[y] > 2) {
      if (++run >= 3) {
        crotchRow = y - run + 1
        break
      }
    } else {
      run = 0
    }
  }

  // 腰：解剖上在身高 33%–47% 之间（自然腰约 40%），取躯干最窄行
  const waistLo = Math.max(chestRow + Math.round(h * 0.05), rowOf(0.33))
  const waistHi = Math.min(rowOf(0.47), crotchRow - Math.round(h * 0.03))
  let waistRow = rowOf(0.4)
  let waistWidth = Number.POSITIVE_INFINITY
  for (let y = waistLo; y <= waistHi; y++) {
    const w = torsoAt(y)
    if (w > 0 && w < waistWidth) {
      waistWidth = w
      waistRow = y
    }
  }
  if (!Number.isFinite(waistWidth)) waistRow = Math.min(rowOf(0.4), waistHi)

  // 髋：腰与裆之间躯干最宽的一行（大转子约在身高 49% 处）
  let hipRow = Math.min(rowOf(0.49), crotchRow)
  let hipWidth = 0
  const hipHi = Math.max(waistRow + 1, Math.min(rowOf(0.56), crotchRow - Math.round(h * 0.01)))
  for (let y = waistRow + Math.round(h * 0.01); y <= hipHi; y++) {
    const w = torsoAt(y)
    if (w > hipWidth) {
      hipWidth = w
      hipRow = y
    }
  }
  if (hipWidth === 0) hipRow = Math.min(waistRow + Math.round(h * 0.1), crotchRow)

  // 行序必须递增：后面的测量按「上一行往下找」的语义使用它们
  return {
    headTop: top,
    footBottom: bottom,
    shoulderRow,
    chestRow: Math.max(chestRow, shoulderRow + 1),
    waistRow: Math.max(waistRow, chestRow + 1),
    hipRow: Math.max(hipRow, waistRow + 1),
  }
}

/** digits=0 用于厘米数；build 是 0–1 的比例，必须保留小数 */
const f = (
  value: number,
  confidence: number,
  basis: string,
  digits = 0,
): FieldEstimate<number> => {
  const k = Math.pow(10, digits)
  return {
    value: Math.round(value * k) / k,
    confidence: round1(clamp(confidence, 0, 1)),
    basis,
  }
}

/** 没有照片时的兜底：只靠身高/体重/预设 */
function fitWithoutPhoto(input: BodyFitInput): BodyFitResult {
  const h = clamp(input.heightCm || 172, 140, 210)
  const preset = PRESETS[input.preset ?? 'regular']
  const bmi = input.weightKg ? input.weightKg / Math.pow(h / 100, 2) : 21.5
  const k = bmi / 21.5
  const base = {
    chest: Math.round((preset.chest ?? 92) * Math.pow(k, 0.6)),
    waist: Math.round((preset.waist ?? 76) * Math.pow(k, 0.75)),
    hip: Math.round((preset.hip ?? 96) * Math.pow(k, 0.65)),
  }
  const known = input.known ?? {}
  const params: BodyParams = {
    height: h,
    chest: known.chest ?? base.chest,
    waist: known.waist ?? base.waist,
    hip: known.hip ?? base.hip,
    shoulder: known.shoulder ?? preset.shoulder ?? 44,
    arm: Math.round(clamp(0.34 * h, 50, 70)),
    leg: Math.round(clamp(0.47 * h, 68, 96)),
    build: clamp((bmi - 16.5) / 15, 0.1, 1),
  }
  const src = input.weightKg ? `按体重 ${input.weightKg}kg 与 BMI 折算` : '按预设与身高推算'
  return {
    ok: true,
    params,
    fields: {
      height: f(h, 1, '你填写的身高'),
      chest: f(params.chest, known.chest ? 1 : 0.35, known.chest ? '你填写的胸围' : src),
      waist: f(params.waist, known.waist ? 1 : 0.35, known.waist ? '你填写的腰围' : src),
      hip: f(params.hip, known.hip ? 1 : 0.3, known.hip ? '你填写的臀围' : src),
      shoulder: f(params.shoulder, known.shoulder ? 1 : 0.4, known.shoulder ? '你填写的肩宽' : '体型预设'),
      arm: f(params.arm, 0.3, '按身高 0.34 倍推算'),
      leg: f(params.leg, 0.3, '按身高 0.47 倍推算'),
      build: f(params.build, 0.3, input.weightKg ? '由 BMI 折算' : '按预设', 2),
    },
    landmarks: null,
    scale: { cmPerPx: 0, confidence: 0 },
    warnings: ['没有使用照片：尺寸来自身高/体重/预设，精度取决于你填写的数据'],
    elapsedMs: 0,
  }
}

export function fitBodyFromImage(img: RgbaImage, input: BodyFitInput): BodyFitResult {
  const t0 = performance.now()
  const warnings: string[] = []
  const seg = segment(img)
  const sil = silhouette(seg, img.width, img.height)
  const lm = findLandmarks(sil)

  const heightCm = clamp(input.heightCm, 140, 210)
  if (!lm || seg.bbox.h < 20) {
    const fallback = fitWithoutPhoto(input)
    return {
      ...fallback,
      warnings: [...seg.warnings, '没有识别到完整的人体轮廓，改用身高/体重推算'],
      elapsedMs: Math.round(performance.now() - t0),
    }
  }

  const pxHeight = lm.footBottom - lm.headTop + 1
  const cmPerPx = heightCm / Math.max(1, pxHeight)
  // 手臂在肩线以下才出现；肩线那一行整行跨度就是肩宽，不该扣臂厚
  const armsSeparate = armsSeparateSomewhere(sil, lm.shoulderRow)
  const at = (y: number) => torsoWidthAt(sil, y, armsSeparate)

  const chestT = at(lm.chestRow)
  const waistT = at(lm.waistRow)
  const hipT = at(lm.hipRow)
  const shoulderT = at(lm.shoulderRow)

  const chestW = chestT.width * cmPerPx
  const waistW = waistT.width * cmPerPx
  const hipW = hipT.width * cmPerPx
  const shoulderW = shoulderT.width * cmPerPx
  const armsMerged = !chestT.separated || !waistT.separated

  // 正面宽度 → 椭圆周长。depthRatio 无法从单张正面照得到，取 0.74 的解剖均值。
  const chest = circumferenceFromWidth(chestW, 0.76)
  const waist = circumferenceFromWidth(waistW, 0.72)
  const hip = circumferenceFromWidth(hipW, 0.74)

  const preset = PRESETS[input.preset ?? 'regular']
  const known = input.known ?? {}
  const bmi = input.weightKg ? input.weightKg / Math.pow(heightCm / 100, 2) : null

  const params: BodyParams = {
    height: Math.round(heightCm),
    chest: Math.round(known.chest ?? clamp(chest, 70, 130)),
    waist: Math.round(known.waist ?? clamp(waist, 55, 120)),
    hip: Math.round(known.hip ?? clamp(hip, 70, 135)),
    shoulder: Math.round(known.shoulder ?? clamp(shoulderW, 34, 58)),
    arm: Math.round(clamp(0.34 * heightCm, 50, 70)),
    leg: Math.round(clamp(0.47 * heightCm, 68, 96)),
    build: clamp(
      bmi !== null ? (bmi - 16.5) / 15 : ((known.chest ?? chest) - 80) / 38,
      0.1,
      1,
    ),
  }

  // 置信度：轮廓质量 + 关键行是否落在解剖位置上（偏离越大，越可能是没找到）
  const pxH = lm.footBottom - lm.headTop
  const found = (row: number, target: number) => (Math.abs(row - target) < pxH * 0.08 ? 1 : 0.6)
  const baseConf = clamp(0.42 + seg.coverage * 0.5, 0.35, 0.85)
  const armPenalty = armsMerged ? 0.72 : 1
  const chestConf = clamp(baseConf * armPenalty * found(lm.chestRow, lm.headTop + pxH * 0.26), 0, 0.85)
  const waistConf = clamp(baseConf * 0.85 * armPenalty * found(lm.waistRow, lm.headTop + pxH * 0.4), 0, 0.8)
  const hipConf = clamp(baseConf * 0.8 * armPenalty * found(lm.hipRow, lm.headTop + pxH * 0.49), 0, 0.8)

  if (seg.coverage > 0.75) warnings.push('人体几乎铺满画面，边缘可能被裁切，建议留出完整头顶与脚底')
  if (seg.coverage < 0.08) warnings.push('人体在画面中偏小，建议靠近拍摄以提高比例精度')
  if (armsMerged) {
    warnings.push('手臂与躯干贴在一起，躯干宽度按固定臂厚余量扣减；双臂自然下垂并略微离开身体可显著提高精度')
  }
  warnings.push('深度（前后径）无法从单张正面照得到，按解剖均值假设，因此三围是估计值')
  if (!input.weightKg) warnings.push('未填写体重，体型饱满度由胸围反推')

  return {
    ok: true,
    params,
    fields: {
      height: f(heightCm, 1, '你填写的身高，作为像素→厘米的比例尺'),
      chest: f(params.chest, known.chest ? 1 : chestConf, known.chest ? '你填写的胸围' : `正面胸宽 ${chestW.toFixed(1)}cm，按椭圆截面反解周长`),
      waist: f(params.waist, known.waist ? 1 : waistConf, known.waist ? '你填写的腰围' : `正面腰宽 ${waistW.toFixed(1)}cm，按椭圆截面反解周长`),
      hip: f(params.hip, known.hip ? 1 : hipConf, known.hip ? '你填写的臀围' : `正面髋宽 ${hipW.toFixed(1)}cm，按椭圆截面反解周长`),
      shoulder: f(params.shoulder, known.shoulder ? 1 : clamp(baseConf * 0.8, 0, 0.75), known.shoulder ? '你填写的肩宽' : `肩线处正面宽 ${shoulderW.toFixed(1)}cm`),
      arm: f(params.arm, 0.3, '正面站姿手臂贴身，无法测量臂长，按身高 0.34 倍推算'),
      leg: f(params.leg, 0.3, '按身高 0.47 倍推算；裤装长度仍可在版型页调整'),
      build: f(params.build, bmi !== null ? 0.7 : 0.4, bmi !== null ? `由 BMI ${bmi.toFixed(1)} 折算` : '由胸围反推', 2),
    },
    landmarks: {
      headTop: lm.headTop,
      footBottom: lm.footBottom,
      shoulderRow: lm.shoulderRow,
      chestRow: lm.chestRow,
      waistRow: lm.waistRow,
      hipRow: lm.hipRow,
    },
    scale: { cmPerPx: round1(cmPerPx * 1000) / 1000, confidence: round1(baseConf) },
    warnings: [...seg.warnings, ...warnings],
    elapsedMs: Math.round(performance.now() - t0),
  }
}

export function fitBody(input: BodyFitInput, img?: RgbaImage | null): BodyFitResult {
  if (!img) return fitWithoutPhoto(input)
  return fitBodyFromImage(img, input)
}

export function bodyPreset(id: string) {
  return PRESETS[id] ?? PRESETS.regular
}
