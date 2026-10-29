export type Category =
  | 'tee'
  | 'shirt'
  | 'hoodie'
  | 'dress'
  | 'coat'
  | 'vest'
  | 'pants'
  | 'skirt'
  | 'shorts'

export type PatternKind = 'solid' | 'stripe' | 'check' | 'denim' | 'knit' | 'dot'

export type MaterialKind =
  | 'cotton'
  | 'polyester'
  | 'wool'
  | 'denim'
  | 'silk'
  | 'leather'
  | 'blend'

export type CollarKind = 'crew' | 'v' | 'band' | 'hood'

export type Sex = 'female' | 'male'

/** 人体参数：全部为厘米，便于直接对齐尺码表 */
export interface BodyParams {
  height: number
  chest: number
  waist: number
  hip: number
  shoulder: number
  arm: number
  leg: number
  build: number
  /** 缺省按女性处理：旧档案里没有这个字段 */
  sex?: Sex
}

export const DEFAULT_SEX: Sex = 'female'

/**
 * 换性别时的默认体型。用户仍然可以继续微调各项围度，
 * 这里只是给一组"典型值"，避免只换了标签而身形没变。
 */
export const SEX_PRESET: Record<Sex, Partial<BodyParams>> = {
  female: { chest: 88, waist: 70, hip: 94, shoulder: 40, build: 0.35 },
  male: { chest: 100, waist: 82, hip: 94, shoulder: 47, build: 0.58 },
}

/**
 * 衣物参数化描述。这是数字孪生的"可执行定义"——
 * 3D 网格由它生成，而不是存储网格本身。
 */
export interface GarmentSpec {
  category: Category
  length: number
  chest: number
  shoulder: number
  sleeve: number
  hem: number
  waist: number
  hip: number
  ease: number
  collar: CollarKind
  color: string
  pattern: PatternKind
  patternScale: number
  material: MaterialKind
  pleats: number
  details?: Partial<GarmentDetails>
  /**
   * 基础贴身服饰（女：白短袖 + 黑短裤；男：白背心 + 黑短裤）。
   * 它是衣橱里的普通衣物，可以穿上脱下；但尺寸跟着身材走，
   * 所以 viewer 建网格时会用当前体型重算围度，避免松量不合身。
   */
  isBase?: boolean
}

/**
 * 可见细节开关。全部可选：旧档案（IndexedDB 里已持久化的 spec）没有这个字段，
 * 运行时按品类默认值兜底，不破坏向后兼容。
 */
export interface GarmentDetails {
  /** 前中一排纽扣（衬衫/外套/马甲） */
  buttons: boolean
  /** 前片贴袋 */
  pockets: boolean
  /** 下摆罗纹收口 */
  ribbedHem: boolean
  /** 袖口罗纹收口 */
  ribbedCuffs: boolean
}

/** 穿着层级：一体装与外套有独立的叠穿规则 */
export type GarmentLayer = 'top' | 'bottom' | 'outer' | 'onepiece'

export function layerOf(c: Category): GarmentLayer {
  if (c === 'dress') return 'onepiece'
  if (c === 'coat') return 'outer'
  if (c === 'pants' || c === 'skirt' || c === 'shorts') return 'bottom'
  return 'top'
}

export type IssueKind = 'stain' | 'wear' | 'tear' | 'fade' | 'loose'

export interface GarmentIssue {
  id: string
  kind: IssueKind
  region: string
  severity: 1 | 2 | 3
  note: string
  at: string
}

export interface CareEvent {
  id: string
  at: string
  kind: 'wash' | 'repair' | 'wear' | 'inspect' | 'transfer'
  note: string
  by: string
}

export interface Garment {
  id: string
  name: string
  category: Category
  brand: string
  sizeLabel: string
  tagCode: string
  spec: GarmentSpec
  price: number
  purchasedAt: string
  createdAt: string
  photos: string[]
  healthScore: number
  issues: GarmentIssue[]
  careLog: CareEvent[]
  washCount: number
  wearCount: number
  listedForResale: boolean
  archived: boolean
  /** 基础贴身服饰，不可删除，只能穿上/脱下 */
  isBase?: boolean
}

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'picked'
  | 'processing'
  | 'ready'
  | 'delivering'
  | 'done'
  | 'cancelled'

export type ServiceKind = 'wash' | 'care' | 'repair' | 'resale'

export interface OrderStop {
  at: string
  status: OrderStatus
  note: string
  by: string
}

export interface Order {
  id: string
  code: string
  service: ServiceKind
  garmentIds: string[]
  agentId: string | null
  status: OrderStatus
  price: number
  address: string
  note: string
  createdAt: string
  pickupWindow: string
  stops: OrderStop[]
}

export interface Agent {
  id: string
  name: string
  campus: string
  zoneCenter: [number, number]
  zoneRadiusKm: number
  rating: number
  ordersDone: number
  online: boolean
  avatarHue: number
}

export interface Outfit {
  id: string
  name: string
  garmentIds: string[]
  occasion: string
  score: number
  reasons: string[]
}

export interface MaterialReading {
  material: MaterialKind
  confidence: number
  careLabels: string[]
  washTemp: number
  notes: string[]
  provider: string
}

export interface CareQuote {
  base: number
  materialFactor: number
  damageFactor: number
  urgency: number
  total: number
  breakdown: { label: string; value: number }[]
  provider: string
}

export interface ResaleQuote {
  original: number
  depreciation: number
  conditionFactor: number
  estimate: number
  low: number
  high: number
  reasons: string[]
  provider: string
}

export interface OutfitSuggestion {
  garmentIds: string[]
  score: number
  reasons: string[]
  occasion: string
}

export const CATEGORY_LABEL: Record<Category, string> = {
  tee: 'T 恤',
  shirt: '衬衫',
  hoodie: '卫衣',
  dress: '连衣裙',
  coat: '外套',
  vest: '马甲',
  pants: '长裤',
  skirt: '半裙',
  shorts: '短裤',
}

export const LAYER_LABEL: Record<GarmentLayer, string> = {
  top: '上衣',
  bottom: '下装',
  outer: '外套',
  onepiece: '连衣裙',
}

export const MATERIAL_LABEL: Record<MaterialKind, string> = {
  cotton: '棉',
  polyester: '聚酯纤维',
  wool: '羊毛',
  denim: '牛仔',
  silk: '真丝',
  leather: '皮革',
  blend: '混纺',
}

export const PATTERN_LABEL: Record<PatternKind, string> = {
  solid: '纯色',
  stripe: '条纹',
  check: '格纹',
  denim: '斜纹',
  knit: '针织罗纹',
  dot: '圆点',
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: '待接单',
  accepted: '已接单',
  picked: '已取件',
  processing: '洗护中',
  ready: '待送回',
  delivering: '配送中',
  done: '已完成',
  cancelled: '已取消',
}

export const SERVICE_LABEL: Record<ServiceKind, string> = {
  wash: '洗护',
  care: '养护',
  repair: '修补',
  resale: '回收',
}
