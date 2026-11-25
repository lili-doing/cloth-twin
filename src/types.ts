export type Category =
  | 'tee'
  | 'shirt'
  | 'hoodie'
  | 'sweater'
  | 'dress'
  | 'coat'
  | 'vest'
  | 'pants'
  | 'skirt'
  | 'shorts'

export type PatternKind = 'solid' | 'stripe' | 'check' | 'denim' | 'knit' | 'dot' | 'floral'

export type MaterialKind =
  | 'cotton'
  | 'polyester'
  | 'wool'
  | 'denim'
  | 'silk'
  | 'leather'
  | 'blend'

export type CollarKind = 'crew' | 'v' | 'band' | 'hood' | 'shirt'

/**
 * 人体参数：全部为厘米，便于直接对齐尺码表。
 *
 * 只保留女性形象：男性形象原先是在女性网格上做"参数化男性化"凑出来的，
 * 形态并不可信；找独立开源男性资产的路子也走不通（详见 README），
 * 与其留一个明显不对的形象，不如不做。`sex` 字段已移除。
 */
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
  details?: Partial<GarmentDetails>
  /**
   * 基础贴身服饰（白短袖 + 黑短裤）。
   * 它是衣橱里的普通衣物，可以穿上脱下；但尺寸跟着身材走，
   * 所以 viewer 建网格时会用当前体型重算围度，避免松量不合身。
   */
  isBase?: boolean
  /**
   * 路径 B：平铺照纹理覆盖。建档时勾了"纯代码伪 3D"的衣物，
   * 把原图 URL 存这里，viewer 会用它替换程序化 fabric canvas，
   * 让试穿时正面/背面外观 100% 还原照片，同时保留参数化版型的 BodyParams 适配能力。
   */
  photoTextureUrl?: string
  backTextureUrl?: string | null
  /**
   * 运行时字段（不入库）：试穿场景直接加载的 AI 写实 GLB。
   * TryOn 组装 spec 时从 Garment.modelUrl 注入，让试穿与衣橱详情看到同一件衣服。
   */
  aiModelUrl?: string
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
  /** 修身细腰：腰线处高斯收窄（茶歇裙等收腰款） */
  fittedWaist?: boolean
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
  /**
   * 最后一次穿着的日期。
   *
   * 只为了回答"今天穿过没有"——同一天点两次打卡不应该算两次，
   * 否则误触会把穿着次数和健康分刷得离谱。旧档案没有这个字段，
   * 按"从没穿过"处理即可。
   */
  lastWornAt?: string
  listedForResale: boolean
  /**
   * 挂售类型：全新转让走「买·一手」，穿用过的走「买·二手」。
   * 没有这个字段的老档案按二手处理——它们都是从衣橱里挂出去的。
   */
  listingKind?: 'new' | 'used'
  /** 挂售时间。用于判断"长期未售出"——只看布尔值不知道挂了多久 */
  listedAt?: string
  /** 挂牌价。橱窗要显示、长期未售出的降价建议也要基于它 */
  resalePrice?: number
  /** 橱窗展示配置。没有就用默认（平铺图 + 无卖点文案） */
  display?: GarmentDisplay
  archived: boolean
  /** 基础贴身服饰，不可删除，只能穿上/脱下 */
  isBase?: boolean
  /**
   * AI 生成的写实 3D 模型（glb 下载 URL）。
   * 腾讯云返回的是临时签名 URL（通常几小时有效），过期可让用户重新生成。
   */
  modelUrl?: string
  /**
   * 展示模型类型：决定 GarmentDetail 舞台区用哪个查看器。
   * 'parametric' — 原 TwinCanvas（骨架 + 参数化 spec）
   * 'photoMesh'  — 纯代码伪 3D（轮廓挤出 + 照片贴图）
   * 'aiGlb'      — AI 生成的写实 GLB
   * 默认优先级：aiGlb > photoMesh > parametric
   */
  displayModel?: 'parametric' | 'photoMesh' | 'aiGlb'
  /** 纯代码伪 3D 模型所需的照片 URL（正面 + 背面可选） */
  photoMeshPhotos?: { front: string; back?: string | null }
}

/**
 * 试穿场景的 spec 组装：AI 写实衣物（aiGlb）带上 modelUrl，
 * 衣橱详情仍展示原始 GLB；试穿时下装等品类可直接挂载，带正面照片的平铺外套
 * 则使用完整肩袖模板 + 照片纹理适配。参数化衣物原样返回（undefined 不进 JSON）。
 */
export function wearSpec(src: {
  spec: GarmentSpec
  displayModel?: Garment['displayModel']
  modelUrl?: string
}): GarmentSpec {
  const useAi = src.displayModel === 'aiGlb' || (!src.displayModel && !!src.modelUrl)
  return { ...src.spec, aiModelUrl: useAi ? src.modelUrl : undefined }
}

/**
 * 橱窗里可以展示的几种视图。
 *
 * flat / onbody / detail 都由档案自己生成（平铺矢量图 + 孪生模型渲染 + 参数细节），
 * photo 是卖家自己上传的实拍图——买家更信实拍，所以留了这个口子。
 */
export type DisplayView = 'flat' | 'onbody' | 'detail' | 'photo'

export const DISPLAY_VIEW_LABEL: Record<DisplayView, string> = {
  flat: '平铺图',
  onbody: '上身图',
  detail: '细节图',
  photo: '实拍图',
}

/**
 * 商品橱窗配置。
 *
 * 卖家的展示界面不该在挂牌那一刻就固定死——卖不动的时候换个封面、
 * 补一张上身图，往往比直接降价更有效。所以这份配置挂在衣物档案上，
 * 挂牌后随时可改。
 */
export interface GarmentDisplay {
  /** 一句话卖点，显示在橱窗标题下方 */
  headline?: string
  /** 封面视图 */
  cover: DisplayView
  /** 参与展示的视图（顺序即轮播顺序） */
  views: DisplayView[]
  /** 卖家上传的实拍封面（dataURL，本地存着）。有它才能选 photo 视图 */
  photo?: string
  /** 手动降过价的痕迹，橱窗上会显示"已降价" */
  priceDropAt?: string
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
  /** 具体工艺（干洗 / 手洗 / 局部去渍…）。下单时定下来的，订单详情要能查到 */
  method?: string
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
  /**
   * 'basics' 表示这是「基础款兜底」那一条，它按基础度挑出来，不按综合分，
   * 界面上用标签代替分数，避免出现「84 分排在 90 分前面」的观感矛盾。
   */
  kind?: 'basics' | 'scored'
}

export const CATEGORY_LABEL: Record<Category, string> = {
  tee: 'T 恤',
  shirt: '衬衫',
  hoodie: '卫衣',
  sweater: '毛衣',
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
  floral: '碎花',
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
