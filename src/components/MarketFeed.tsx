import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Camera,
  Heart,
  Package,
  ScanLine,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Empty } from '../components/ui'
import { SECONDHAND, TRADED_GARMENT_IDS, conditionFromScore, type SecondhandItem } from '../data/secondhand'
import {
  MARKET_CATEGORY_LABEL,
  MARKET_ICON_GRID,
  MARKET_SORT_LABEL,
  MARKET_TABS,
  filterMarket,
  marketCategoryCounts,
  marketItems,
  type MarketCategory,
  type MarketItem,
  type MarketSort,
} from '../data/market'
import { MarketPublishSheet } from './MarketPublishSheet'
import { resale } from '../lib/api'
import { parsePayload, remote, remoteEnabled } from '../lib/remote'
import { cn, money } from '../lib/utils'

/**
 * 二手商品流（闲鱼风格）——商城「二手」标签的内容区。
 *
 * 只负责「逛」：搜索 → 横向分类 → 分类图标 → 包邮/排序 → 双列瀑布流。
 * 顶部导航一律交给外壳（底部五个一级标签 + 商城三标签），这里不再自造
 * 「首页/集市/圈子/回收」，避免同时出现两套互不相认的一级导航。
 *
 * 发布统一走悬浮的「发闲置」按钮 → MarketPublishSheet，点商品则进详情页。
 * 商品数据复用 SECONDHAND + 我已挂售的衣物 + 后端挂牌，只做展示层。
 */
export default function MarketFeed({
  onTryOn,
}: {
  /** 商城传入：把这件二手衣直接上身，复用商城已有的建档 + 试穿逻辑 */
  onTryOn?: (item: MarketItem) => void
} = {}) {
  const garments = useStore((s) => s.garments)
  const soldIds = useStore((s) => s.soldIds)
  const favorites = useStore((s) => s.favorites)
  const toggleFavorite = useStore((s) => s.toggleFavorite)

  const [category, setCategory] = useState<MarketCategory>('all')
  const [q, setQ] = useState('')
  const [freeShipOnly, setFreeShipOnly] = useState(false)
  const [favOnly, setFavOnly] = useState(false)
  const [sort, setSort] = useState<MarketSort>('default')
  const [sortOpen, setSortOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)

  /* M2：USE_API 时把后端挂牌商品并入商品流；后端不可用则静默保持本地数据 */
  const [remoteBase, setRemoteBase] = useState<SecondhandItem[]>([])
  useEffect(() => {
    if (!remoteEnabled) return
    let alive = true
    void remote(() => resale.listListings()).then((r) => {
      if (!alive || !r) return
      const rows = Array.isArray(r.items) ? r.items : []
      setRemoteBase(
        rows.flatMap((row: { payload?: unknown }) => {
          const item = parsePayload<SecondhandItem>(row?.payload)
          return item ? [item] : []
        }),
      )
    })
    return () => {
      alive = false
    }
  }, [])

  /* ---- 商品流：后端挂牌 + SECONDHAND + 我衣橱里已挂售的二手 ---- */
  const items = useMemo(() => {
    const mine = garments
      // 已经进入交易流程的衣服不再算「我的在售」，否则集市和交易页会各出现一次
      .filter((g) => g.listedForResale && g.listingKind !== 'new' && !TRADED_GARMENT_IDS.has(g.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        brand: g.brand,
        price: g.resalePrice ?? Math.round(g.price * 0.5),
        originalPrice: g.price,
        condition: conditionFromScore(g.healthScore, g.wearCount),
        size: g.sizeLabel,
        wornCount: g.wearCount,
        spec: g.spec,
        verified: false,
        fromArchive: true,
        seller: '我',
        city: '本校',
        savedCarbon: 0,
      }))
    return marketItems([...mine, ...remoteBase, ...SECONDHAND.filter((x) => !soldIds.includes(x.id))])
  }, [garments, remoteBase, soldIds])

  const shown = useMemo(() => {
    const base = filterMarket(items, { category, q, freeShipOnly, sort })
    return favOnly ? base.filter((x) => favorites.includes(x.id)) : base
  }, [items, category, q, freeShipOnly, sort, favOnly, favorites])
  const counts = useMemo(() => marketCategoryCounts(items), [items])

  /** 分类图标网格用的样例图：每个品类取第一件 */
  const iconSample = useMemo(() => {
    const m = new Map<MarketCategory, MarketItem>()
    items.forEach((it) => {
      const k = it.spec.category as MarketCategory
      if (!m.has(k)) m.set(k, it)
    })
    return m
  }, [items])

  return (
    <div className="pb-24">
      {/* ---- 搜索框 ---- */}
      <div className="mt-3 px-4">
        <div className="relative">
          <ScanLine size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜品牌、品类或卖家"
            className="h-10 w-full rounded-full border border-line bg-surface pl-9 pr-20 text-[12.5px] outline-none placeholder:text-faint focus:border-ink/25"
          />
          <button
            onClick={() => setQ('')}
            className="absolute right-12 top-1/2 -translate-y-1/2 text-faint"
            aria-label="清空"
          >
            <Camera size={15} />
          </button>
          <button
            onClick={() => setSortOpen((v) => !v)}
            className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-ink text-white"
            aria-label="排序"
          >
            <Search size={14} />
          </button>
        </div>

        {/* 排序下拉 */}
        {sortOpen && (
          <div className="mt-2 flex items-center gap-1.5 rounded-2xl bg-surface p-1.5 shadow-card">
            {(Object.keys(MARKET_SORT_LABEL) as MarketSort[]).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setSort(s)
                  setSortOpen(false)
                }}
                className={cn(
                  'flex-1 rounded-full py-1.5 text-[11.5px] transition-all',
                  sort === s ? 'bg-ink font-medium text-white' : 'text-muted',
                )}
              >
                {MARKET_SORT_LABEL[s]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ---- 横向分类 ---- */}
      <div className="mt-3 flex gap-4 overflow-x-auto px-4 pb-1 no-scrollbar">
        {MARKET_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setCategory(t.key)}
            className={cn(
              'shrink-0 pb-1 text-[13px] transition-colors',
              category === t.key ? 'font-semibold text-ink' : 'text-muted',
            )}
          >
            {t.label}
            {category === t.key && <span className="absolute" />}
          </button>
        ))}
      </div>

      {/* ---- 分类图标网格 ---- */}
      <div className="mt-3 grid grid-cols-5 gap-y-2.5 px-4">
        {MARKET_ICON_GRID.map((g) => {
          const sample = iconSample.get(g.key)
          return (
            <button
              key={g.key}
              onClick={() => setCategory(category === g.key ? 'all' : g.key)}
              className="flex flex-col items-center gap-1"
            >
              <span
                className="grid h-[52px] w-[52px] place-items-center overflow-hidden rounded-xl"
                style={{ background: g.tint }}
              >
                {sample ? (
                  <GarmentFlat spec={sample.spec} size={34} />
                ) : (
                  <ShoppingBag size={18} className="text-white/70" />
                )}
              </span>
              <span className="text-[10.5px] text-ink">{g.label}</span>
            </button>
          )
        })}
        <button
          onClick={() => setCategory('all')}
          className="flex flex-col items-center gap-1"
        >
          <span className="grid h-[52px] w-[52px] place-items-center rounded-xl bg-paper">
            <Store size={18} className="text-faint" />
          </span>
          <span className="text-[10.5px] text-ink">更多分类</span>
        </button>
      </div>

      {/* ---- 包邮 / 心愿单筛选 ---- */}
      <div className="mt-3.5 flex items-center gap-2 px-4">
        <button
          onClick={() => setFreeShipOnly((v) => !v)}
          className={cn(
            'flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] transition-all',
            freeShipOnly ? 'bg-[#FF6A00] text-white' : 'bg-ink/[0.055] text-muted',
          )}
        >
          <Package size={10} /> 包邮
        </button>
        {/* 心愿单：先收着，等降价或等想清楚——和「试穿清单」不是一回事 */}
        <button
          onClick={() => setFavOnly((v) => !v)}
          className={cn(
            'flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] transition-all',
            favOnly ? 'bg-danger text-white' : 'bg-ink/[0.055] text-muted',
          )}
        >
          <Heart size={10} className={favOnly ? 'fill-white' : ''} /> 心愿单
          {favorites.length > 0 && <span className="tabular">{favorites.length}</span>}
        </button>
        <span className="min-w-0 flex-1 truncate text-[10.5px] text-faint">
          {favOnly && shown.length === 0
            ? '还没有收藏，点商品详情里的心'
            : `${shown.length} 件 · ${category === 'all' ? '全部品类' : MARKET_CATEGORY_LABEL[category]}`}
          {counts[category] > 0 && category !== 'all' && !favOnly && `（共 ${counts[category]} 件）`}
        </span>
      </div>

      {/* ---- 双列瀑布流 ---- */}
      {shown.length === 0 ? (
        <div className="mt-4 px-4">
          <Empty
            title="没有找到相关商品"
            desc="换个关键词或分类看看，也可以把自己的闲置挂上来。"
            action={
              <Button size="sm" onClick={() => setPublishOpen(true)}>
                去发闲置
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5 px-4">
          {shown.map((it) => (
            <MarketCard key={it.id} item={it} onTryOn={onTryOn} />
          ))}
        </div>
      )}

      {/* ---- 悬浮发布按钮（闲鱼的黄色圆钮） ---- */}
      <button
        onClick={() => setPublishOpen(true)}
        className="fixed bottom-[86px] z-30 grid h-[52px] w-[52px] place-items-center rounded-full bg-[#FFE600] text-[#17151F] shadow-float active:scale-95"
        style={{ right: 'calc(50vw - var(--frame-w) / 2 + 16px)' }}
        aria-label="发布闲置"
      >
        <span className="flex flex-col items-center leading-none">
          <span className="text-[17px] font-semibold">+</span>
          <span className="mt-0.5 text-[8.5px] font-medium">发闲置</span>
        </span>
      </button>

      {/* ---- 发布选择弹窗 ---- */}
      <MarketPublishSheet open={publishOpen} onClose={() => setPublishOpen(false)} />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 商品卡                                                              */
/* ------------------------------------------------------------------ */

function MarketCard({
  item,
  onTryOn,
}: {
  item: MarketItem
  onTryOn?: (item: MarketItem) => void
}) {
  const favorites = useStore((s) => s.favorites)
  const toggleFavorite = useStore((s) => s.toggleFavorite)
  const liked = favorites.includes(item.id)

  return (
    <div className="relative overflow-hidden rounded-2xl bg-surface shadow-card active:scale-[0.985]">
      {/* 封面 4:5：详情链接只占封面，试穿按钮与它平级 */}
      <div className="relative aspect-[4/5] overflow-hidden bg-studio/60">
        <Link
          to={`/listing/${item.id}`}
          className="flex h-full items-center justify-center"
          aria-label={`查看 ${item.name}`}
        >
          <GarmentFlat spec={item.spec} size={118} />
        </Link>

        {/* 左上角包邮标签 */}
        {item.freeShip && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#FFE600] px-1.5 py-0.5 text-[9.5px] font-medium text-[#17151F]">
            包邮
          </span>
        )}

        {/* 右上角位置浮层 */}
        <span className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded bg-ink/45 px-1.5 py-0.5 text-[9px] text-white backdrop-blur-sm">
          <span className="inline-block h-1.5 w-1.5 rounded-full border border-white/80" />
          {item.distance} {item.district}
        </span>

        {item.condition === 'new' && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-[#FF6A00] px-1.5 py-0.5 text-[9px] font-medium text-white">
            全新
          </span>
        )}

        {/* 试穿：ClothTwin 的差异化动作，和数字孪生档案直接联动 */}
        {onTryOn && (
          <button
            onClick={() => onTryOn(item)}
            className="absolute bottom-1.5 right-1.5 z-10 flex items-center gap-0.5 rounded-full bg-ink/80 px-2 py-1 text-[9px] font-medium text-white shadow-card backdrop-blur-sm active:scale-95"
            aria-label="试穿这件"
          >
            <Sparkles size={10} /> 试穿
          </button>
        )}
      </div>

      {/* 标题 / 价格 / 卖家：同样进详情 */}
      <Link to={`/listing/${item.id}`} className="block">
        <div className="px-2 pt-2">
          <div className="line-clamp-2 min-h-[32px] text-[12px] leading-snug text-ink">
            {item.name}
          </div>
          <div className="mt-1 truncate text-[10px] text-faint">{item.subtitle}</div>
        </div>

        <div className="mt-1.5 flex items-baseline gap-2 px-2">
          <span className="tabular text-[15px] font-semibold leading-none text-[#FF6A00]">
            {money(item.price)}
          </span>
          <span className="truncate text-[10px] text-faint">{item.wants} 人想要</span>
        </div>
      </Link>

      {/*
       * 卖家行从 Link 里挪出来了：收藏是个真按钮，
       * 塞在 a 里面点一下既收藏又跳详情。
       */}
      <div className="mt-1.5 flex items-center gap-1.5 px-2 pb-2">
        <span
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-medium text-white"
          style={{ background: `hsl(${item.seller === '我' ? 268 : (hashHue(item.id) % 360)}, 55%, 58%)` }}
        >
          {item.seller[0]}
        </span>
        <span className="truncate text-[10px] text-muted">{item.seller}</span>
        {item.sellerTag !== '个人卖家' && (
          <span className="shrink-0 rounded bg-[#EAF2FF] px-1 py-0.5 text-[8.5px] font-medium text-[#3B7DD8]">
            {item.sellerTag}
          </span>
        )}
        <button
          onClick={() => toggleFavorite(item.id)}
          aria-label={liked ? '取消收藏' : '收藏'}
          className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full active:scale-90"
        >
          <Heart
            size={13}
            className={liked ? 'fill-danger text-danger' : 'text-faint'}
          />
        </button>
      </div>
    </div>
  )
}

function hashHue(id: string) {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}
