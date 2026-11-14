import type { GarmentSpec } from '../types'
import { SECONDHAND, type SecondhandItem } from './secondhand'

/**
 * 二手集市的数据层（闲鱼风格）。
 *
 * 复用 SECONDHAND 作为商品来源——它已经有 8 条带完整 spec 的二手商品，
 * 不需要再维护第二份商品表。这里只做两件事：
 *
 * 1. 补上闲鱼商品流需要、但原数据里没有的字段：想要数、浏览量、
 *    距距离、卖家等级、发货方式、是否包邮。
 * 2. 提供筛选 / 排序 / 分类聚合的纯函数，让页面只管渲染。
 *
 * 这些字段在真实项目里来自商品服务（浏览/想要是买家行为产生的数据，
 * 前端不该自己编）。这里用稳定伪随机从 id 派生，保证刷新页面数字不跳。
 */

/** 商品流分类。跟闲鱼一样按品类切，不按板块 */
export type MarketCategory = 'all' | 'tee' | 'shirt' | 'sweater' | 'hoodie' | 'coat' | 'dress' | 'pants' | 'skirt'

export const MARKET_CATEGORY_LABEL: Record<MarketCategory, string> = {
  all: '全部',
  tee: 'T 恤',
  shirt: '衬衫',
  sweater: '毛衣',
  hoodie: '卫衣',
  coat: '外套',
  dress: '连衣裙',
  pants: '长裤',
  skirt: '半裙',
}

/** 顶部横向分类条（闲鱼是「穿搭 / 手机 / 户外…」，这里只有衣物，做成穿搭下的细分） */
export const MARKET_TABS: { key: MarketCategory; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'tee', label: 'T 恤' },
  { key: 'shirt', label: '衬衫' },
  { key: 'sweater', label: '毛衣' },
  { key: 'hoodie', label: '卫衣' },
  { key: 'coat', label: '外套' },
  { key: 'dress', label: '连衣裙' },
  { key: 'pants', label: '长裤' },
  { key: 'skirt', label: '半裙' },
]

/** 闲鱼商品卡上的一行商品 */
export interface MarketItem extends SecondhandItem {
  /** 有多少人点了「我想要」 */
  wants: number
  /** 浏览量 */
  views: number
  /** 距离卖家多远，形如 "23.4km" */
  distance: string
  /** 所在区域 */
  district: string
  /** 卖家等级标签，如「闲鱼小铺 L7」 */
  sellerTag: string
  /** 是否包邮 */
  freeShip: boolean
  /** 发货方式 */
  ship: string
  /** 副标题：品牌 · 成色 · 尺码 */
  subtitle: string
}

/** 稳定伪随机：同一个 id 每次算出来一样，避免刷新页面数字乱跳 */
function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

/** 从 SECONDHAND 派生闲鱼风格的商品流 */
export function marketItems(base: SecondhandItem[] = SECONDHAND): MarketItem[] {
  return base.map((it) => {
    const h = hash(it.id)
    const views = 80 + (h % 900)
    const wants = 1 + (h % 40)
    // 距离在 1.2km – 24km 之间，和截图里的 "23.4km 金水区" 同一量级
    const km = ((h % 230) / 10 + 1.2).toFixed(1)
    return {
      ...it,
      wants,
      views,
      distance: `${km}km`,
      district: it.city === '上海' ? '金水区' : `${it.city}区`,
      // 大部分是普通个人卖家，少数是老卖家（闲鱼小铺）
      sellerTag: h % 4 === 0 ? `闲鱼小铺 L${4 + (h % 6)}` : '个人卖家',
      freeShip: h % 3 !== 0,
      ship: h % 3 !== 0 ? '包邮' : '运费到付',
      subtitle: `${it.brand} · ${CONDITION_SHORT[it.condition]} · ${it.size} 码`,
    }
  })
}

/** 卡片副标题里的成色短名（闲鱼写「全新」「轻微磨损」这种口语） */
export const CONDITION_SHORT: Record<SecondhandItem['condition'], string> = {
  new: '全新',
  p99: '几乎全新',
  p95: '轻微使用',
  p90: '正常使用',
  p80: '明显使用',
}

/* ------------------------------------------------------------------ */
/* 筛选与排序                                                          */
/* ------------------------------------------------------------------ */

export interface MarketFilter {
  category: MarketCategory
  /** 搜索关键词，匹配名称 / 品牌 / 标题 */
  q: string
  /** 只看包邮 */
  freeShipOnly: boolean
  /** 排序方式 */
  sort: MarketSort
}

export type MarketSort = 'default' | 'priceAsc' | 'priceDesc' | 'wants'

export const MARKET_SORT_LABEL: Record<MarketSort, string> = {
  default: '综合',
  priceAsc: '价格↑',
  priceDesc: '价格↓',
  wants: '想要多',
}

export function filterMarket(items: MarketItem[], f: MarketFilter): MarketItem[] {
  const q = f.q.trim().toLowerCase()
  let out = items.filter((it) => {
    if (f.category !== 'all' && it.spec.category !== f.category) return false
    if (f.freeShipOnly && !it.freeShip) return false
    if (!q) return true
    const key = `${it.name}${it.brand}${it.subtitle}${it.seller}${it.district}`.toLowerCase()
    return key.includes(q)
  })

  switch (f.sort) {
    case 'priceAsc':
      out = [...out].sort((a, b) => a.price - b.price)
      break
    case 'priceDesc':
      out = [...out].sort((a, b) => b.price - a.price)
      break
    case 'wants':
      out = [...out].sort((a, b) => b.wants - a.wants)
      break
    default:
      // 综合排序：想要数优先，同档按浏览量
      out = [...out].sort((a, b) => b.wants - a.wants || b.views - a.views)
  }
  return out
}

/** 每个分类下有多少件，用于分类标签旁的计数 */
export function marketCategoryCounts(items: MarketItem[]): Record<MarketCategory, number> {
  const c = {} as Record<MarketCategory, number>
  MARKET_TABS.forEach((t) => {
    c[t.key] = t.key === 'all' ? items.length : items.filter((it) => it.spec.category === t.key).length
  })
  return c
}

/* ------------------------------------------------------------------ */
/* 发布表单                                                            */
/* ------------------------------------------------------------------ */

/** 发闲置表单的三个信息行 */
export interface MarketDraft {
  /** 关联的衣橱衣物 id（可空：允许拍照现挂，不建档） */
  garmentId?: string
  /** 描述文案 */
  desc: string
  /** 价格 */
  price: number
  /** 发货方式 */
  ship: '包邮' | '运费到付' | '自提'
  /** 所在位置 */
  location: string
  /** 封面图（dataURL，本地存着） */
  photo?: string
  /** 是否包邮标记（与 ship 联动，但卡片上单独显示） */
  freeShip: boolean
}

export const DEFAULT_LOCATION = '河南工业大学(嵩山路校区)'

export const SHIP_OPTIONS = ['包邮', '运费到付', '自提'] as const

/**
 * AI 帮写：按衣橱档案生成一段描述。
 *
 * 闲鱼的「AI 帮写」是给懒得打字的人用的。这里用档案里的真实数据拼——
 * 品牌、成色、穿过几次、洗护次数都是真的，比模型编一段强。
 */
export function aiWriteDesc(input: {
  name: string
  brand: string
  size: string
  condition: string
  wornCount: number
  washCount: number
  categoryLabel: string
}): string {
  const { name, brand, size, condition, wornCount, washCount, categoryLabel } = input
  const parts = [
    `${brand} ${categoryLabel}`,
    condition,
    size ? `${size} 码` : '',
    wornCount <= 2 ? '几乎没穿过' : `穿过 ${wornCount} 次`,
  ].filter(Boolean)
  const tail =
    washCount > 0 ? `已洗护 ${washCount} 次，保存完好` : '已妥善存放，无污渍无破损'
  return `${parts.join(' · ')}。${tail}。个人闲置诚心出，${wornCount <= 2 ? '几乎全新' : '细节可看实拍图'}。`
}

/** 发布前的完整校验，返回每一条不满足的原因 */
export function validateDraft(d: MarketDraft): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (!d.photo) reasons.push('至少上传一张图片，添加优质首图更吸引人')
  if (!d.desc.trim()) reasons.push('描述一下宝贝的品牌型号、货品来源')
  if (!(d.price > 0)) reasons.push('填写价格')
  if (!d.location.trim()) reasons.push('选择所在位置')
  return { ok: reasons.length === 0, reasons }
}

/* ------------------------------------------------------------------ */
/* 分类图标网格                                                        */
/* ------------------------------------------------------------------ */

/**
 * 闲鱼首页的分类图标网格。
 *
 * 用 GarmentFlat 渲染小图（项目里没有外部图片资源，禁止外链占位图），
 * 每个品类配一个底色，视觉上接近闲鱼那张彩色小图网格。
 */
export const MARKET_ICON_GRID: { key: MarketCategory; label: string; tint: string }[] = [
  { key: 'tee', label: 'T恤', tint: '#F2EFE9' },
  { key: 'shirt', label: '衬衫', tint: '#F0EBDF' },
  { key: 'sweater', label: '针织衫', tint: '#D9CBB4' },
  { key: 'hoodie', label: '卫衣', tint: '#D9CBB4' },
  { key: 'dress', label: '连衣裙', tint: '#C9B8D8' },
  { key: 'coat', label: '外套', tint: '#C4A98A' },
  { key: 'pants', label: '休闲裤', tint: '#4A6B8A' },
  { key: 'skirt', label: '半身裙', tint: '#8C8578' },
]
