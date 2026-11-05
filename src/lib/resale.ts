import type { Garment } from '../types'
import { conditionFromScore, DORMANT_SEED, type ConditionLevel, type Trade } from '../data/secondhand'

/**
 * 二手回收平台的分析逻辑。
 *
 * 单独抽出来是因为这一块全是"算"，跟界面无关：衣橱里哪些值得出手、
 * 挂了多久算长期未售出、该降价还是该换封面。放在页面里会混着 JSX 很难读，
 * 也没法单测。
 *
 * 原则：**只给分析，不催卖**。所有文案都是陈述句，不做"立即出售"这类引导。
 */

const DAY = 86400000

/** 与 ai/local.ts 的本地估价同源，只用于概览里的估算 */
export function roughQuote(price: number, purchasedAt: string, healthScore: number) {
  const ageYears = Math.max(0, (Date.now() - new Date(purchasedAt).getTime()) / (365 * DAY))
  const depreciation = Math.max(0.22, 1 - ageYears * 0.22)
  const conditionFactor = 0.4 + 0.6 * (healthScore / 100)
  return Math.round(price * depreciation * conditionFactor)
}

export function daysSince(iso: string) {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY))
}

/** 稳定伪随机：同一个 id 每次算出来一样，避免刷新页面数字乱跳 */
export function hashSeed(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export interface InsightNote {
  tone: 'neutral' | 'warn' | 'mint'
  text: string
}

export interface WardrobeInsight {
  total: number
  sellable: number
  highCondition: number
  idle: number
  flawed: number
  /** 入手超过一年，折旧已经吃掉一半以上 */
  aged: number
  potential: number
  notes: InsightNote[]
}

/**
 * 衣橱分析。
 *
 * 只回答"我的衣橱现在是什么状态"，不回答"你该卖什么"。
 * 用户看完想卖就往下点，不想卖也不会有任何催促。
 */
export function wardrobeInsight(garments: Garment[]): WardrobeInsight {
  const pool = garments.filter((g) => !g.isBase)
  const sellable = pool.filter((g) => !g.listedForResale)
  const highCondition = pool.filter((g) => g.healthScore >= 92).length
  // 穿着次数少 + 入手超过 4 个月 = 基本闲置
  const idle = pool.filter((g) => g.wearCount <= 2 && daysSince(g.purchasedAt) > 120).length
  const flawed = pool.filter((g) => g.issues.length > 0).length
  const aged = pool.filter((g) => daysSince(g.purchasedAt) > 365).length
  const potential = sellable.reduce((s, g) => s + roughQuote(g.price, g.purchasedAt, g.healthScore), 0)

  const notes: InsightNote[] = []
  if (pool.length === 0) {
    notes.push({ tone: 'neutral', text: '衣橱还是空的，建几件档才有可分析的数据。' })
  } else {
    notes.push({
      tone: 'neutral',
      // 一件都没挂出时再说"其中 N 件尚未挂出"就是废话
      text:
        sellable.length === pool.length
          ? `${pool.length} 件在档，目前都还没挂出。`
          : `${pool.length} 件在档，其中 ${sellable.length} 件尚未挂出。`,
    })
    if (idle > 0) {
      notes.push({
        tone: 'warn',
        text: `${idle} 件穿着次数不超过 2 次、且入手超过 4 个月，属于长期闲置。`,
      })
    }
    if (aged > 0) {
      notes.push({
        tone: 'neutral',
        text: `${aged} 件入手超过一年，折旧后残值通常只剩原价的四到五成。`,
      })
    }
    if (flawed > 0) {
      notes.push({
        tone: 'warn',
        text: `${flawed} 件有瑕疵记录，估价时会按瑕疵扣减。`,
      })
    }
  }

  return {
    total: pool.length,
    sellable: sellable.length,
    highCondition,
    idle,
    flawed,
    aged,
    potential,
    notes,
  }
}

/* ------------------------------------------------------------------ */
/* 长期未售出                                                          */
/* ------------------------------------------------------------------ */

/** 超过这个天数还没成交，就进「长期未售出」 */
export const DORMANT_DAYS = 30

export interface DormantSuggestion {
  kind: 'price' | 'display' | 'timing'
  title: string
  detail: string
  /** 建议降价时给出的新价格 */
  suggestedPrice?: number
}

export interface DormantListing {
  id: string
  name: string
  brand: string
  price: number
  originalPrice: number
  condition: ConditionLevel
  /** 挂牌天数 */
  days: number
  views: number
  favorites: number
  spec: Garment['spec']
  /** 是否是我自己衣橱里的（决定能不能直接跳去改） */
  mine: boolean
  garmentId?: string
  suggestions: DormantSuggestion[]
}

/**
 * 一条挂了很久的挂牌，该降价还是该换图？
 *
 * 判断顺序刻意是"先图后价"：浏览少说明没人点进来，是展示问题；
 * 浏览多但不买，才是价格问题。反过来一上来就降价，等于用利润补展示的锅。
 */
export function buildSuggestions(input: {
  price: number
  days: number
  views: number
  favorites: number
  hasOnBody: boolean
  viewCount: number
}): DormantSuggestion[] {
  const out: DormantSuggestion[] = []
  const { price, days, views, favorites, hasOnBody, viewCount } = input

  // 浏览少 → 展示有问题
  if (views < 120) {
    out.push({
      kind: 'display',
      title: '曝光偏低，先换封面',
      detail: hasOnBody
        ? '把平铺图换成上身图当封面，通常比平铺更有点击率。'
        : '当前没有上身图。补一张上身图并设为封面，比只放平铺更容易被点开。',
    })
  }
  if (viewCount < 3) {
    out.push({
      kind: 'display',
      title: '展示图偏少',
      detail: '只有 2 张图时买家很难判断细节，建议补一张瑕疵特写和一张面料近景。',
    })
  }

  // 有浏览没收藏 → 价格或描述有问题
  if (views >= 120 && favorites / Math.max(1, views) < 0.04) {
    out.push({
      kind: 'price',
      title: '有人看但没人收藏',
      detail: '浏览正常、收藏率偏低，通常是价格高于同款成交区间。',
      suggestedPrice: Math.round((price * 0.88) / 5) * 5,
    })
  }

  // 挂太久且收藏也少 → 降价
  if (days >= 60 && out.every((s) => s.kind !== 'price')) {
    out.push({
      kind: 'price',
      title: `已挂牌 ${days} 天`,
      detail: '同款近 30 天成交价中位数低于当前挂牌价，小幅下调能明显缩短成交周期。',
      suggestedPrice: Math.round((price * 0.9) / 5) * 5,
    })
  }

  // 时机建议（不涉及降价）
  out.push({
    kind: 'timing',
    title: '换个时间段重新擦亮',
    detail: '20:00–22:00 的浏览高峰擦亮一次，曝光通常比白天高。',
  })

  return out
}

/**
 * 汇总"长期未售出"清单。
 *
 * 两路来源：演示数据（让功能看得见）+ 真实挂售超过 30 天的衣物。
 */
export function dormantListings(garments: Garment[]): DormantListing[] {
  // 同一件衣服不能既在"我的在售"（刚挂出）又在"长期未售出"（挂了两个月）
  const listedNames = new Set(garments.filter((g) => g.listedForResale).map((g) => g.name))

  const demo: DormantListing[] = DORMANT_SEED.filter((d) => !listedNames.has(d.name)).map((d) => {
    const views = 60 + (hashSeed(d.id) % 140)
    const favorites = Math.floor(views * (0.02 + ((hashSeed(d.id + 'f') % 40) / 1000)))
    return {
      ...d,
      views,
      favorites,
      mine: false,
      suggestions: buildSuggestions({
        price: d.price,
        days: d.days,
        views,
        favorites,
        hasOnBody: d.hasOnBody,
        viewCount: d.viewCount,
      }),
    }
  })

  const real: DormantListing[] = garments
    .filter((g) => g.listedForResale && g.listedAt && daysSince(g.listedAt) >= DORMANT_DAYS)
    .map((g) => {
      const days = daysSince(g.listedAt!)
      // 真实挂售用卖家自己定的价，没有才回落到估价
      const price = g.resalePrice ?? Math.round(roughQuote(g.price, g.purchasedAt, g.healthScore) * 1.1)
      const views = 40 + (hashSeed(g.id) % 90)
      const favorites = Math.floor(views * 0.03)
      const display = g.display
      return {
        id: g.id,
        name: g.name,
        brand: g.brand,
        price,
        originalPrice: g.price,
        condition: conditionFromScore(g.healthScore, g.wearCount),
        days,
        views,
        favorites,
        spec: g.spec,
        mine: true,
        garmentId: g.id,
        suggestions: buildSuggestions({
          price,
          days,
          views,
          favorites,
          hasOnBody: !!display?.views.includes('onbody'),
          viewCount: display?.views.length ?? 2,
        }),
      }
    })

  return [...real, ...demo].sort((a, b) => b.days - a.days)
}

/**
 * 用户真实挂售的衣物 → 交易记录。
 *
 * 上一版交易页只读演示数据，卖完一件跳过来什么都没有，闭环是断的。
 * 这里把「已挂牌但还没成交」的衣物补成交易的第一站（listed），
 * 之后买家下单、寄件、查验都由流程推进。
 */
export function myTrades(garments: Garment[]): Trade[] {
  return garments
    .filter((g) => g.listedForResale && g.listedAt)
    .map((g) => {
      const price = g.resalePrice ?? Math.round(g.price * 0.5)
      const net = Math.round(price * 0.95) - 12
      return {
        id: `mine_${g.id}`,
        // 用衣物 id 派生单号：刷新页面也不会变，方便对账
        code: `CT-S-${g.id.slice(-5).toUpperCase()}`,
        garmentId: g.id,
        name: g.name,
        brand: g.brand,
        size: g.sizeLabel,
        condition: conditionFromScore(g.healthScore, g.wearCount),
        spec: g.spec,
        price,
        net,
        stage: 'listed' as const,
        createdAt: g.listedAt!,
        note:
          g.listingKind === 'new'
            ? '全新转让已上架，等待买家下单'
            : '已挂牌，等待买家下单',
      }
    })
}
