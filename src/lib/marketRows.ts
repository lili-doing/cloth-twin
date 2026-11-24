import { SECONDHAND, TRADED_GARMENT_IDS, conditionFromScore } from '../data/secondhand'
import { marketItems, CONDITION_SHORT } from '../data/market'
import { layerOf, type Garment, type GarmentSpec, type MaterialKind } from '../types'
import type { FreeListing } from '../data/freeListings'

/**
 * 集市商品行。
 *
 * 集市里混着三种货：我自己挂出去的、别人从衣橱挂出来的、以及拍照直发的杂货。
 * 前两种带完整 spec（能试穿），第三种只有一张占位图。它们的卡片长得一样、
 * 筛选条件也共用一套，所以先在这里归一成同一种行，页面只管渲染。
 *
 * 抽到 lib 是因为「集市列表」和「试穿间」都要用：试穿间拿到用户勾选的 id，
 * 也得按同一套规则把 id 还原成可渲染的 spec，两边各写一份迟早会对不上。
 */

export type Cat6 = 'top' | 'bottom' | 'onepiece' | 'outer' | 'hat' | 'other'

export const CAT6: { key: Cat6; label: string; hint: string }[] = [
  { key: 'top', label: '上衣', hint: 'T恤 衬衫 卫衣 毛衣' },
  { key: 'bottom', label: '下装', hint: '裤子 裙子 短裤' },
  { key: 'onepiece', label: '连衣裙', hint: '一件成套' },
  { key: 'outer', label: '外套', hint: '可叠穿' },
  { key: 'hat', label: '帽子', hint: '自由发布' },
  { key: 'other', label: '其他', hint: '包 鞋 杂货' },
]

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

export const SEASONS: { key: Season; label: string }[] = [
  { key: 'spring', label: '春' },
  { key: 'summer', label: '夏' },
  { key: 'autumn', label: '秋' },
  { key: 'winter', label: '冬' },
]

export type Band = 'lt50' | 'b50' | 'b100' | 'b200'

export const BANDS: { key: Band; label: string; test: (p: number) => boolean }[] = [
  { key: 'lt50', label: '50 以下', test: (p) => p < 50 },
  { key: 'b50', label: '50–100', test: (p) => p >= 50 && p < 100 },
  { key: 'b100', label: '100–200', test: (p) => p >= 100 && p < 200 },
  { key: 'b200', label: '200 以上', test: (p) => p >= 200 },
]

/**
 * 季节靠材质和品类推，档案里没有这个字段。
 * 羊毛、皮革、外套、毛衣一律秋冬；真丝、连衣裙、短裤偏春夏；
 * 牛仔春秋；棉和混纺是四季通吃，按三季算。
 */
export function seasonsOf(spec: GarmentSpec): Season[] {
  const c = spec.category
  if (c === 'coat' || c === 'sweater' || c === 'hoodie') return ['autumn', 'winter']
  if (spec.material === 'wool' || spec.material === 'leather') return ['autumn', 'winter']
  if (c === 'dress' || spec.material === 'silk') return ['spring', 'summer']
  if (c === 'shorts') return ['summer']
  if (spec.material === 'denim') return ['spring', 'autumn']
  return ['spring', 'summer', 'autumn']
}

export interface Row {
  id: string
  name: string
  brand: string
  price: number
  originalPrice?: number
  spec?: GarmentSpec
  /** AI 写实 GLB 直链（仅"我挂售的"衣物有），试穿间用它上真模型 */
  modelUrl?: string
  displayModel?: Garment['displayModel']
  cat: Cat6
  archived: boolean
  tryable: boolean
  condition?: string
  size?: string
  wornCount?: number
  seller: string
  city: string
  wants: number
  glyph?: string
  tone?: string
  seasons: Season[]
  material?: MaterialKind
}

export function buildMarketRows(
  garments: Garment[],
  freeListings: FreeListing[],
  /** 集市里已经卖掉的商品 id：孤品，卖掉就不该再出现 */
  soldIds: string[] = [],
): Row[] {
  const mine: Row[] = garments
    // 已进交易流程（含已成交）的不再算「我的橱窗」在售，状态统一由交易页表达
    // 全新转让归商城的「我的全新转让」，不混进二手集市——和 MarketFeed 一个口径
    .filter(
      (g) =>
        g.listedForResale &&
        g.listingKind !== 'new' &&
        !TRADED_GARMENT_IDS.has(g.id),
    )
    .map((g) => ({
      id: g.id,
      name: g.name,
      brand: g.brand,
      price: g.resalePrice ?? Math.round(g.price * 0.5),
      originalPrice: g.price,
      spec: g.spec,
      modelUrl: g.modelUrl,
      displayModel: g.displayModel,
      cat: layerOf(g.category) as Cat6,
      archived: true,
      tryable: true,
      condition: CONDITION_SHORT[conditionFromScore(g.healthScore, g.wearCount)],
      size: g.sizeLabel,
      wornCount: g.wearCount,
      seller: '我',
      city: '本校',
      wants: 0,
      seasons: seasonsOf(g.spec),
      material: g.spec.material,
    }))

  const fromMarket: Row[] = marketItems(
    SECONDHAND.filter((x) => !soldIds.includes(x.id)),
  ).map((it) => ({
    id: it.id,
    name: it.name,
    brand: it.brand,
    price: it.price,
    originalPrice: it.originalPrice,
    spec: it.spec,
    cat: layerOf(it.spec.category) as Cat6,
    archived: it.fromArchive,
    tryable: it.fromArchive,
    condition: CONDITION_SHORT[it.condition],
    size: it.size,
    wornCount: it.wornCount,
    seller: it.seller,
    city: it.city,
    wants: it.wants,
    seasons: seasonsOf(it.spec),
    material: it.spec.material,
  }))

  const free: Row[] = freeListings.map((f) => ({
    id: f.id,
    name: f.title,
    brand: '',
    price: f.price,
    originalPrice: f.originalPrice,
    cat: f.kind === 'hat' ? 'hat' : 'other',
    archived: false,
    tryable: false,
    seller: f.seller,
    city: f.city,
    wants: f.wants,
    glyph: f.glyph,
    tone: f.tone,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
  }))

  return [...mine, ...fromMarket, ...free]
}

/**
 * 把集市行转成购物车条目。
 *
 * 「立即购买」和「试穿间去购买」都不经过购物车列表，直接带着 id 进结算页，
 * 到了结算页还得把 id 还原成可结算的条目——就是这里干的活。
 */
export function rowToCartItem(r: Row) {
  return {
    id: r.id,
    name: r.name,
    brand: r.brand,
    price: r.price,
    spec: r.spec,
    glyph: r.glyph,
    tone: r.tone,
    tryable: r.tryable,
  }
}

/** 试穿间的层级顺序，和首页左栏一致 */
export const LAYER_ORDER = ['top', 'bottom', 'onepiece', 'outer'] as const
export type TryLayer = (typeof LAYER_ORDER)[number]

/*
 * 试穿间左栏只有 74px 宽，原来写单字（上/下/连/外）。未选中的没有底色，
 * 三个孤零零的字悬在白色半透明底上，看不出是可点的分层开关。
 * 改成完整短名后，配上每一项的浅底色，才读得出这是一组互斥选项。
 */
export const LAYER_SHORT: Record<TryLayer, string> = {
  top: '上衣',
  bottom: '下装',
  onepiece: '连衣裙',
  outer: '外套',
}

/**
 * 把勾选的商品按穿着层级去重。
 *
 * 用户可以在集市里随手勾好几件上衣，但身上只能穿一件——同层后选的顶掉先选的，
 * 连衣裙会顶掉上下装，外套单独叠一层。这段规则和首页的 `pick()` 必须一致，
 * 否则同一个用户在两个界面看到的穿着结果会不一样。
 */
export function resolveWorn<T extends { id: string; spec?: GarmentSpec }>(picked: T[]): T[] {
  const layerOfItem = (r: T): string | null => (r.spec ? layerOf(r.spec.category) : null)

  return picked.reduce<T[]>((out, r) => {
    const l = layerOfItem(r)
    // 没档案的杂货穿不上身，直接跳过
    if (!l) return out

    const evict = (x: string) =>
      l === 'onepiece'
        ? x === 'top' || x === 'bottom' || x === 'onepiece'
        : l === 'outer'
          ? x === 'outer'
          : x === 'onepiece' || x === l

    return [
      ...out.filter((k) => {
        const kl = layerOfItem(k)
        return kl ? !evict(kl) : true
      }),
      r,
    ]
  }, [])
}
