import type { GarmentSpec } from '../types'

/**
 * 二手市集与交易的演示数据。
 *
 * 放在 data 层而不是塞进 store，是因为这两块目前只有"读"的需求：
 * 真实项目里它们来自后端（商品服务 / 交易服务），前端不该把它们写进
 * 本地持久化——否则用户清缓存后本地还会残留一份假的成交记录。
 *
 * 唯一会被写回本地的是"某件衣物已挂售"这个标记，它挂在 Garment.listedForResale
 * 上（见 store），因为那本来就是衣物档案的一部分。
 */

export type ConditionLevel = 'new' | 'p99' | 'p95' | 'p90' | 'p80'

export const CONDITION_LABEL: Record<ConditionLevel, string> = {
  new: '全新未拆',
  p99: '99 新',
  p95: '95 新',
  p90: '9 成新',
  p80: '8 成新',
}

/** 成色对残值的系数，和 ai/local.ts 的 conditionFactor 同源，便于解释 */
export const CONDITION_FACTOR: Record<ConditionLevel, number> = {
  new: 1,
  p99: 0.88,
  p95: 0.76,
  p90: 0.64,
  p80: 0.5,
}

/**
 * 由健康分与穿着次数推断成色。
 *
 * 只看健康分会出笑话：档案里健康分 100、但穿着 3 次的衣服会被标成"全新未拆"。
 * 穿过就一定不是全新——这是卖家最容易糊弄、也最容易被查验驳回的地方。
 */
export function conditionFromScore(score: number, wearCount = 0): ConditionLevel {
  if (score >= 98 && wearCount === 0) return 'new'
  if (score >= 92) return 'p99'
  if (score >= 85) return 'p95'
  if (score >= 75) return 'p90'
  return 'p80'
}

export interface SecondhandItem {
  id: string
  name: string
  brand: string
  price: number
  originalPrice: number
  condition: ConditionLevel
  size: string
  /** 穿过次数，比"几成新"更能让人判断真实使用强度 */
  wornCount: number
  spec: GarmentSpec
  /** 平台质检通过 */
  verified: boolean
  /** 卖家是否也在这台设备上建档（数字档案直通） */
  fromArchive: boolean
  seller: string
  city: string
  /** 这件衣服上一手已经减掉的碳排放，kg */
  savedCarbon: number
}

const s = (p: Partial<GarmentSpec> & Pick<GarmentSpec, 'category'>): GarmentSpec => ({
  length: 70,
  chest: 100,
  shoulder: 44,
  sleeve: 22,
  hem: 104,
  waist: 78,
  hip: 98,
  ease: 8,
  collar: 'crew',
  color: '#EFEAE1',
  pattern: 'solid',
  patternScale: 1,
  material: 'cotton',
  pleats: 0,
  ...p,
})

export const SECONDHAND: SecondhandItem[] = [
  {
    id: 'sh1',
    name: '米白亚麻衬衫',
    brand: 'COS',
    price: 320,
    originalPrice: 890,
    condition: 'p99',
    size: 'S',
    wornCount: 2,
    spec: s({ category: 'shirt', color: '#F0EBDF', material: 'silk', length: 72, sleeve: 58, collar: 'band' }),
    verified: true,
    fromArchive: true,
    seller: '林一',
    city: '上海',
    savedCarbon: 6.4,
  },
  {
    id: 'sh2',
    name: '秋冬针织开衫',
    brand: 'UNIQLO U',
    price: 180,
    originalPrice: 399,
    condition: 'p95',
    size: 'M',
    wornCount: 5,
    spec: s({ category: 'sweater', color: '#D9CBB4', pattern: 'knit', material: 'wool', length: 64, sleeve: 56, ease: 10 }),
    verified: true,
    fromArchive: false,
    seller: '阿岚',
    city: '杭州',
    savedCarbon: 4.1,
  },
  {
    id: 'sh3',
    name: '驼色长款风衣',
    brand: 'ZARA',
    price: 450,
    originalPrice: 799,
    condition: 'p99',
    size: 'M',
    wornCount: 0,
    spec: s({ category: 'coat', color: '#C4A98A', material: 'blend', length: 96, sleeve: 60, ease: 14, collar: 'v' }),
    verified: true,
    fromArchive: true,
    seller: '林一',
    city: '上海',
    savedCarbon: 9.2,
  },
  {
    id: 'sh4',
    name: '碎花连衣裙',
    brand: 'MANGO',
    price: 128,
    originalPrice: 359,
    condition: 'p90',
    size: 'S',
    wornCount: 10,
    spec: s({ category: 'dress', color: '#C9B8D8', pattern: 'dot', length: 108, waist: 70, hem: 168, sleeve: 20 }),
    verified: false,
    fromArchive: false,
    seller: '小满',
    city: '成都',
    savedCarbon: 3.8,
  },
  {
    id: 'sh5',
    name: '501 直筒牛仔裤',
    brand: "Levi's",
    price: 199,
    originalPrice: 699,
    condition: 'p90',
    size: '30',
    wornCount: 12,
    spec: s({ category: 'pants', color: '#4A6B8A', pattern: 'denim', material: 'denim', length: 102, waist: 80, hip: 102 }),
    verified: true,
    fromArchive: false,
    seller: '周野',
    city: '北京',
    savedCarbon: 11.5,
  },
  {
    id: 'sh6',
    name: '灰调格纹羊毛半裙',
    brand: 'Massimo Dutti',
    price: 260,
    originalPrice: 590,
    condition: 'p95',
    size: 'M',
    wornCount: 4,
    spec: s({ category: 'skirt', color: '#8C8578', pattern: 'check', material: 'wool', length: 58, waist: 70, hem: 168, pleats: 14 }),
    verified: true,
    fromArchive: true,
    seller: '林一',
    city: '上海',
    savedCarbon: 5.2,
  },
  {
    id: 'sh7',
    name: '燕麦色落肩卫衣',
    brand: 'Champion',
    price: 220,
    originalPrice: 399,
    condition: 'p95',
    size: 'L',
    wornCount: 7,
    spec: s({ category: 'hoodie', color: '#D9CBB4', material: 'blend', length: 72, sleeve: 62, ease: 16, collar: 'hood' }),
    verified: false,
    fromArchive: false,
    seller: '阿岚',
    city: '杭州',
    savedCarbon: 4.6,
  },
  {
    id: 'sh8',
    name: '重磅纯棉圆领 T 恤',
    brand: 'Uniqlo U',
    price: 59,
    originalPrice: 99,
    condition: 'p80',
    size: 'M',
    wornCount: 21,
    spec: s({ category: 'tee', color: '#F2EFE9', length: 68, sleeve: 22 }),
    verified: false,
    fromArchive: true,
    seller: '林一',
    city: '上海',
    savedCarbon: 2.4,
  },
  /*
   * 下面这批是为了让六个分类「点进去都有货」补的。
   *
   * 原来连衣裙和外套各只有 1 件，筛选一切过去就是一格商品，看着像没做完。
   * 每个分类至少 3 件，演示时随手点哪个都有东西可看。
   */
  {
    id: 'sh9',
    name: '黑色缎面吊带裙',
    brand: 'ZARA',
    price: 149,
    originalPrice: 399,
    condition: 'p95',
    size: 'S',
    wornCount: 3,
    spec: s({ category: 'dress', color: '#232228', material: 'silk', length: 96, waist: 66, hem: 148, sleeve: 4, collar: 'v' }),
    verified: true,
    fromArchive: true,
    seller: '苏禾',
    city: '上海',
    savedCarbon: 4.2,
  },
  {
    id: 'sh10',
    name: '法式方领碎花长裙',
    brand: 'ONLY',
    price: 168,
    originalPrice: 459,
    condition: 'p90',
    size: 'M',
    wornCount: 6,
    spec: s({ category: 'dress', color: '#E8DDE8', pattern: 'floral', length: 116, waist: 72, hem: 182, sleeve: 18, collar: 'v' }),
    verified: false,
    fromArchive: false,
    seller: '周周',
    city: '成都',
    savedCarbon: 3.6,
  },
  {
    id: 'sh11',
    name: '黑色廓形西装外套',
    brand: 'MO&Co.',
    price: 380,
    originalPrice: 1290,
    condition: 'p99',
    size: 'M',
    wornCount: 1,
    spec: s({ category: 'coat', color: '#2B2A30', material: 'blend', length: 74, sleeve: 58, ease: 16, collar: 'v' }),
    verified: true,
    fromArchive: true,
    seller: '林一',
    city: '上海',
    savedCarbon: 8.4,
  },
  {
    id: 'sh12',
    name: '卡其工装夹克',
    brand: 'Carhartt WIP',
    price: 420,
    originalPrice: 899,
    condition: 'p90',
    size: 'L',
    wornCount: 9,
    spec: s({ category: 'coat', color: '#B9A583', material: 'cotton', length: 70, sleeve: 61, ease: 18, collar: 'v' }),
    verified: true,
    fromArchive: true,
    seller: '老陈',
    city: '北京',
    savedCarbon: 7.1,
  },
  {
    id: 'sh13',
    name: '米白高腰阔腿裤',
    brand: 'COS',
    price: 210,
    originalPrice: 690,
    condition: 'p95',
    size: 'M',
    wornCount: 4,
    spec: s({ category: 'pants', color: '#EDE8DF', material: 'blend', length: 104, waist: 72, hip: 104 }),
    verified: true,
    fromArchive: true,
    seller: '苏禾',
    city: '上海',
    savedCarbon: 5.8,
  },
]

/* ------------------------------------------------------------------ */
/* 长期未售出（演示数据）                                                */
/* ------------------------------------------------------------------ */

/**
 * 这几条是"挂了很久还没卖出去"的示例，用来演示 AI 诊断。
 *
 * 真实场景里它们来自后端挂牌表；放本地是为了让这个板块在演示时不是空的。
 * 用户自己挂售超过 30 天的衣物也会被合并进来（见 lib/resale.ts）。
 */
export interface DormantSeedItem {
  id: string
  name: string
  brand: string
  price: number
  originalPrice: number
  condition: ConditionLevel
  /** 已挂牌天数 */
  days: number
  spec: GarmentSpec
  /** 橱窗里有没有上身图 */
  hasOnBody: boolean
  /** 展示图张数 */
  viewCount: number
}

export const DORMANT_SEED: DormantSeedItem[] = [
  {
    id: 'd1',
    name: '燕麦色落肩卫衣',
    brand: 'Champion',
    price: 220,
    originalPrice: 399,
    condition: 'p95',
    days: 68,
    spec: s({ category: 'hoodie', color: '#D9CBB4', material: 'blend', length: 72, sleeve: 62, ease: 16, collar: 'hood' }),
    hasOnBody: false,
    viewCount: 2,
  },
  {
    id: 'd2',
    name: '灰调格纹羊毛半裙',
    brand: 'Massimo Dutti',
    price: 260,
    originalPrice: 590,
    condition: 'p95',
    days: 45,
    spec: s({ category: 'skirt', color: '#8C8578', pattern: 'check', material: 'wool', length: 58, waist: 70, hem: 168, pleats: 14 }),
    hasOnBody: true,
    viewCount: 4,
  },
  {
    id: 'd3',
    name: '501 直筒牛仔裤',
    brand: "Levi's",
    price: 199,
    originalPrice: 699,
    condition: 'p90',
    days: 92,
    spec: s({ category: 'pants', color: '#4A6B8A', pattern: 'denim', material: 'denim', length: 102, waist: 80, hip: 102 }),
    hasOnBody: false,
    viewCount: 3,
  },
]

/* ------------------------------------------------------------------ */
/* 交易                                                                */
/* ------------------------------------------------------------------ */

export type TradeStage =
  | 'listed'
  | 'ordered'
  | 'shipped'
  | 'inspecting'
  | 'settling'
  | 'done'
  | 'cancelled'

export const TRADE_STAGE_LABEL: Record<TradeStage, string> = {
  listed: '已上架',
  ordered: '待寄件',
  shipped: '运输中',
  inspecting: '查验中',
  settling: '待打款',
  done: '已完成',
  cancelled: '已取消',
}

/** 交易进度轨，比"一个状态"更能让卖家知道钱到哪一步了 */
export const TRADE_FLOW: { key: TradeStage; label: string }[] = [
  { key: 'listed', label: '上架' },
  { key: 'ordered', label: '下单' },
  { key: 'shipped', label: '寄出' },
  { key: 'inspecting', label: '查验' },
  { key: 'settling', label: '打款' },
]

export interface Trade {
  id: string
  code: string
  /** 关联的衣物 id，可能为空（示例数据没有对应档案） */
  garmentId?: string
  name: string
  brand: string
  size: string
  condition: ConditionLevel
  spec: GarmentSpec
  /** 挂牌价 */
  price: number
  /** 实际到手（扣服务费与运费） */
  net: number
  stage: TradeStage
  createdAt: string
  /** 下一节点还剩多少小时，用于催促卖家 */
  dueInHours?: number
  buyer?: string
  note?: string
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

export const TRADES: Trade[] = [
  {
    id: 't1',
    code: 'CT-S-88214',
    garmentId: 'g_silk_shirt',
    name: '米白真丝衬衫',
    brand: 'ICICLE',
    size: 'S',
    condition: 'p99',
    spec: s({ category: 'shirt', color: '#EDE6D8', material: 'silk', length: 70, sleeve: 57, collar: 'band' }),
    price: 780,
    net: 726,
    stage: 'inspecting',
    createdAt: hoursAgo(6),
    dueInHours: 32,
    buyer: '已付款',
    note: '平台已收货，正在核验成色与瑕疵描述',
  },
  {
    id: 't2',
    code: 'CT-S-88190',
    garmentId: 'g_trench',
    name: '驼色长款风衣',
    brand: 'ZARA',
    size: 'M',
    condition: 'new',
    spec: s({ category: 'coat', color: '#C4A98A', material: 'blend', length: 96, sleeve: 60, ease: 14 }),
    price: 450,
    net: 419,
    stage: 'ordered',
    createdAt: hoursAgo(30),
    dueInHours: 18,
    buyer: '已付款',
    note: '买家已付款，请在 18 小时内寄出',
  },
  {
    id: 't3',
    code: 'CT-S-88102',
    name: '灰调格纹羊毛半裙',
    brand: 'Massimo Dutti',
    size: 'M',
    condition: 'p95',
    spec: s({ category: 'skirt', color: '#8C8578', pattern: 'check', material: 'wool', length: 58, waist: 70, hem: 168, pleats: 14 }),
    price: 260,
    net: 241,
    stage: 'settling',
    createdAt: hoursAgo(96),
    note: '买家已确认收货，平台将在 24 小时内打款',
  },
  {
    id: 't4',
    code: 'CT-S-87940',
    name: '重磅纯棉圆领 T 恤',
    brand: 'Uniqlo U',
    size: 'M',
    condition: 'p80',
    spec: s({ category: 'tee', color: '#F2EFE9', length: 68, sleeve: 22 }),
    price: 59,
    net: 52,
    stage: 'done',
    createdAt: hoursAgo(240),
    note: '已打款至微信零钱',
  },
]
