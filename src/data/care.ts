import type { Category, GarmentIssue, MaterialKind } from '../types'
import type { ConditionLevel } from './secondhand'

/* ------------------------------------------------------------------ */
/* 服务类型：洗护 / 养护 / 修补                                          */
/* ------------------------------------------------------------------ */

export type CareService = 'wash' | 'care' | 'repair'

export interface CareServiceMeta {
  key: CareService
  label: string
  desc: string
  /** 相对基础洗护的系数 */
  factor: number
}

export const CARE_SERVICES: CareServiceMeta[] = [
  { key: 'wash', label: '洗护', desc: '常规清洗、烘干整理、折叠送回', factor: 1 },
  { key: 'care', label: '养护', desc: '去球、上光、定型、防蛀处理', factor: 1.3 },
  { key: 'repair', label: '修补', desc: '开线、掉扣、破洞织补、改短', factor: 1.7 },
]

export const CARE_SERVICE_META = Object.fromEntries(
  CARE_SERVICES.map((s) => [s.key, s]),
) as Record<CareService, CareServiceMeta>

/* ------------------------------------------------------------------ */
/* 清洗工艺：价格不同，且不是每件衣服都能用                               */
/* ------------------------------------------------------------------ */

export type WashMethod = 'machine' | 'hand' | 'dry' | 'special' | 'spot'

export interface WashMethodMeta {
  key: WashMethod
  label: string
  desc: string
  factor: number
}

export const WASH_METHODS: WashMethodMeta[] = [
  { key: 'machine', label: '机洗', desc: '标准水洗 + 脱水', factor: 1 },
  { key: 'hand', label: '手洗', desc: '冷水轻柔手洗，不脱水', factor: 1.25 },
  { key: 'dry', label: '干洗', desc: '有机溶剂干洗，适合娇贵面料', factor: 1.6 },
  { key: 'special', label: '专业护理', desc: '皮革 / 特殊面料专柜工艺', factor: 2.1 },
  { key: 'spot', label: '局部去渍', desc: '只处理污渍区域，不整件下水', factor: 0.8 },
]

export const WASH_METHOD_META = Object.fromEntries(
  WASH_METHODS.map((m) => [m.key, m]),
) as Record<WashMethod, WashMethodMeta>

/**
 * 每种面料允许的工艺。
 *
 * 这张表是"识别出来"的核心：不是所有衣服都能水洗。
 * 羊毛下水会毡化、真丝会失光、皮革会变硬——这些必须在下单前拦住，
 * 让用户看到的是"不能选"，而不是洗坏了再来扯皮。
 */
const ALLOWED: Record<MaterialKind, WashMethod[]> = {
  cotton: ['machine', 'hand', 'dry', 'special', 'spot'],
  polyester: ['machine', 'hand', 'dry', 'special', 'spot'],
  denim: ['machine', 'hand', 'dry', 'special', 'spot'],
  blend: ['machine', 'hand', 'dry', 'special', 'spot'],
  wool: ['hand', 'dry', 'special', 'spot'],
  silk: ['dry', 'special', 'spot'],
  leather: ['special', 'spot'],
}

const BLOCK_REASON: Record<string, string> = {
  'wool:machine': '羊毛遇机械揉搓会毡化缩水，只能手洗或干洗',
  'silk:machine': '真丝怕碱怕晒，机洗会失去光泽',
  'silk:hand': '真丝下水容易留水痕，建议干洗',
  'leather:machine': '皮革遇水会变硬变形',
  'leather:hand': '皮革遇水会变硬变形',
  'leather:dry': '干洗溶剂会带走皮革油脂，得用皮革专用护理',
}

export function methodAvailable(material: MaterialKind, method: WashMethod) {
  const ok = ALLOWED[material].includes(method)
  return { ok, reason: ok ? undefined : BLOCK_REASON[`${material}:${method}`] ?? '这件面料不适合该工艺' }
}

/** 完全不能下水的面料（机洗、手洗都不行）——界面上要单独提示 */
export function cannotWater(material: MaterialKind) {
  return !ALLOWED[material].includes('machine') && !ALLOWED[material].includes('hand')
}

export function recommendedMethod(material: MaterialKind): WashMethod {
  if (material === 'leather') return 'special'
  if (material === 'silk' || material === 'wool') return 'dry'
  return 'machine'
}

/* ------------------------------------------------------------------ */
/* 定价                                                                */
/* ------------------------------------------------------------------ */

/** 与 services/ai/local.ts 共用同一张价目表，避免两处各写一份对不上 */
export const CATEGORY_BASE: Record<Category, number> = {
  tee: 12,
  shirt: 18,
  hoodie: 22,
  sweater: 24,
  dress: 28,
  coat: 32,
  vest: 14,
  pants: 20,
  skirt: 18,
  shorts: 12,
}

export const MATERIAL_FACTOR: Record<MaterialKind, number> = {
  cotton: 1,
  polyester: 0.9,
  wool: 1.35,
  denim: 1.1,
  silk: 1.8,
  leather: 2.2,
  blend: 1.05,
}

/** 上门取送 + 分拣消毒，每单固定 */
export const PICKUP_FEE = 8

/**
 * 成色系数：越旧越贵。
 *
 * 直觉上"旧衣服洗起来该更便宜"，但洗护的成本在工时——泛黄、领口发灰、
 * 局部污渍都要额外处理，所以成色差的单子报价更高。这个方向要写清楚，
 * 否则用户会觉得平台在乱加价。
 */
export const CONDITION_CARE_FACTOR: Record<ConditionLevel, number> = {
  new: 1,
  p99: 1.04,
  p95: 1.08,
  p90: 1.14,
  p80: 1.22,
}

/** 尺码系数：大码用料、用水、占机位都更多 */
export const SIZE_FACTOR: Record<string, number> = {
  XS: 0.95,
  S: 0.97,
  M: 1,
  L: 1.05,
  XL: 1.1,
  XXL: 1.15,
}

export interface CareEstimateInput {
  category: Category
  material: MaterialKind
  service: CareService
  method: WashMethod
  condition: ConditionLevel
  size: string
  /** 瑕疵总严重度，1 级 ≈ 加价 12% */
  severity: number
}

export interface CareEstimate {
  lo: number
  hi: number
  base: number
  materialFactor: number
  serviceFactor: number
  methodFactor: number
  conditionFactor: number
  sizeFactor: number
  damageFactor: number
  /** 未取整的中间价，用于明细里逐项验算 */
  subtotal: number
  pickup: number
  mid: number
}

export function careEstimate(input: CareEstimateInput): CareEstimate {
  const base = CATEGORY_BASE[input.category]
  const materialFactor = MATERIAL_FACTOR[input.material]
  const serviceFactor = CARE_SERVICE_META[input.service].factor
  const methodFactor = WASH_METHOD_META[input.method].factor
  const conditionFactor = CONDITION_CARE_FACTOR[input.condition]
  const sizeFactor = SIZE_FACTOR[input.size] ?? 1
  const damageFactor = 1 + input.severity * 0.12
  const subtotal = base * materialFactor * serviceFactor * methodFactor * conditionFactor * sizeFactor * damageFactor
  const mid = Math.round(subtotal + PICKUP_FEE)
  return {
    /*
     * lo / hi 仍然保留，但不再展示给用户选价。
     * 它们是 mid 的上下浮动，服务大厅和价目页用 lo 做「起价」，
     * 估价页则改用 carePlans() 的三档固定价。留着是为了不牵动那两个页面。
     */
    lo: Math.round(mid * 0.9),
    hi: Math.round(mid * 1.12),
    base,
    materialFactor,
    serviceFactor,
    methodFactor,
    conditionFactor,
    sizeFactor,
    damageFactor,
    subtotal,
    pickup: PICKUP_FEE,
    mid,
  }
}

/* ------------------------------------------------------------------ */
/* 三档方案：价格由平台给定，不给用户定价权                               */
/* ------------------------------------------------------------------ */

export type CarePlanKey = 'basic' | 'standard' | 'premium'

export interface CarePlan {
  key: CarePlanKey
  label: string
  tagline: string
  /** 这一档包含什么，逐条列出来给用户比对 */
  includes: string[]
  /** 固定价（元），已含上门取送。不是区间，用户不能改 */
  price: number
  eta: string
  recommended?: boolean
}

/** 取整到 5 元。真实价目表不会出现 ¥67 这种数字，会显得像现算的 */
const to5 = (n: number) => Math.max(5, Math.round(n / 5) * 5)

/**
 * 把估价折成三档固定价。
 *
 * 为什么不再让用户拖滑块：洗护是标准化服务，用户没有能力判断「洗一件
 * 羊毛大衣值多少钱」。把定价权交给他，结果一定是全滑到最低价，然后没人接单。
 * 平台给定三档、每档价格写死，用户只在「省钱」和「讲究」之间做选择——
 * 这是他能做的决策，也是他愿意做的决策。
 *
 * 三档的差别落在增值工艺上，不落在基础清洗上：同一件衣服，三档都洗干净，
 * 差别是去球上光、除氧护理、防蛀包装这些看得见的工序。
 */
export function carePlans(est: CareEstimate): CarePlan[] {
  const m = est.mid
  return [
    {
      key: 'basic',
      label: '基础洗护',
      tagline: '洗干净，能穿就行',
      includes: ['标准清洗工艺', '烘干整理', '折叠送回'],
      price: to5(m * 0.86),
      eta: '3 天送回',
    },
    {
      key: 'standard',
      label: '精细护理',
      tagline: '按面料选工艺，护形护色',
      includes: ['标准清洗工艺', '去球上光', '定型挂装'],
      price: to5(m),
      eta: '4 天送回',
      recommended: true,
    },
    {
      key: 'premium',
      label: '焕新养护',
      tagline: '发黄、发暗、久放的衣服',
      includes: ['标准清洗工艺', '除氧护理', '防蛀处理', '独立包装'],
      price: to5(m * 1.38),
      eta: '6 天送回',
    },
  ]
}

/* ------------------------------------------------------------------ */
/* 接单速度：像打车一样，出价决定多久有人接                               */
/* ------------------------------------------------------------------ */

export type AcceptanceTone = 'warn' | 'accent' | 'mint'

export interface Acceptance {
  label: string
  hint: string
  tone: AcceptanceTone
  /** 0–1，用来在速度条上放游标 */
  t: number
}

export function acceptanceAt(price: number, lo: number, hi: number): Acceptance {
  const span = Math.max(1, hi - lo)
  const t = Math.min(1, Math.max(0, (price - lo) / span))
  if (t < 0.35) {
    return {
      label: '预计 40–90 分钟接单',
      hint: '出价偏低，附近师傅会先比价，可能要多等一会儿',
      tone: 'warn',
      t,
    }
  }
  if (t < 0.7) {
    return {
      label: '预计 15–30 分钟接单',
      hint: '正常行情价，多数师傅愿意接',
      tone: 'accent',
      t,
    }
  }
  return {
    label: '预计 5 分钟内接单',
    hint: '出价高于行情，会优先派给评分最高的师傅',
    tone: 'mint',
    t,
  }
}

/** 附近在线洗护师数量。演示环境写死，正式版来自派单系统 */
export const ONLINE_AGENTS = 6

/* ------------------------------------------------------------------ */
/* 瑕疵                                                                */
/* ------------------------------------------------------------------ */

export const FLAW_LABEL: Record<GarmentIssue['kind'], string> = {
  stain: '污渍',
  wear: '起球磨损',
  tear: '破洞开线',
  fade: '褪色',
  loose: '线头松脱',
}

export const CARE_FLAWS = ['无', '污渍', '起球磨损', '破洞开线', '褪色', '线头松脱']

/** 瑕疵标签 → 严重度。没有选瑕疵就是 0，选一项按 1 级算 */
export function severityFromFlaws(flaws: string[]) {
  return flaws.filter((f) => f !== '无').length
}
