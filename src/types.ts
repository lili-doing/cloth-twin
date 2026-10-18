export type Category = 'tee' | 'shirt' | 'hoodie' | 'pants' | 'skirt'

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
  pants: '长裤',
  skirt: '半裙',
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
