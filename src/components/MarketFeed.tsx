import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Package,
  RotateCcw,
  ScanLine,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingDown,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Empty } from '../components/ui'
import { SECONDHAND, conditionFromScore, type SecondhandItem } from '../data/secondhand'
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
 * 二手集市（闲鱼风格）。
 *
 * 和「买·一手」共用商城外壳，但这一屏完全按闲鱼商品流的排布来：
 * 搜索框 → 横向分类 → 分类图标网格 → 双列瀑布流 → 悬浮发布按钮。
 *
 * `embedded` 为真时省掉自带的顶部导航（首页/集市/圈子/回收）：
 * 嵌进商城页时外面已经有一级/二级切换，再来一条顶栏就是两层导航。
 *
 * 商品数据复用 SECONDHAND，只做展示层改造，不动原有的估、挂售、交易逻辑。
 */
export default function MarketFeed({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)

  const [category, setCategory] = useState<MarketCategory>('all')
  const [q, setQ] = useState('')
  const [freeShipOnly, setFreeShipOnly] = useState(false)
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
      .filter((g) => g.listedForResale && g.listingKind !== 'new')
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
    return marketItems([...mine, ...remoteBase, ...SECONDHAND])
  }, [garments, remoteBase])

  const shown = useMemo(
    () => filterMarket(items, { category, q, freeShipOnly, sort }),
    [items, category, q, freeShipOnly, sort],
  )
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
      {/* ---- 顶部导航：首页 / 集市 / 圈子 / 回收（嵌进商城时隐藏） ---- */}
      {!embedded && (
        <div className="flex items-center gap-4 px-4 pt-1">
          {[
            { t: '首页', to: '/' },
            { t: '集市', to: '/shop' },
            { t: '圈子', to: '/circle' },
            { t: '回收', to: '/resale' },
          ].map((x, i) => (
            <button
              key={x.t}
              onClick={() => navigate(x.to)}
              className={cn(
                'relative pb-1.5 text-[15px] transition-colors',
                i === 1 ? 'font-semibold text-ink' : 'text-muted',
              )}
            >
              {x.t}
              {i === 1 && <span className="absolute inset-x-0 -bottom-0.5 h-[2.5px] rounded-full bg-ink" />}
            </button>
          ))}
          <button className="ml-auto flex items-center gap-1 rounded-full bg-[#FF6A00] px-2.5 py-1 text-[11px] font-medium text-white">
            <Sparkles size={11} /> 签到
          </button>
        </div>
      )}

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

      {/* ---- 包邮筛选 ---- */}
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
        <span className="text-[10.5px] text-faint">
          {shown.length} 件 · {category === 'all' ? '全部品类' : MARKET_CATEGORY_LABEL[category]}
          {counts[category] > 0 && category !== 'all' && `（共 ${counts[category]} 件）`}
        </span>
      </div>

      {/* ---- 双列瀑布流 ---- */}
      {shown.length === 0 ? (
        <div className="mt-4 px-4">
          <Empty
            title="没有找到相关商品"
            desc="换个关键词或分类看看，也可以把自己的闲置挂上来。"
            action={
              <Button size="sm" onClick={() => navigate('/market/publish')}>
                去发布闲置
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5 px-4">
          {shown.map((it) => (
            <MarketCard key={it.id} item={it} />
          ))}
        </div>
      )}

      {/* ---- 悬浮发布按钮（闲鱼的黄色圆钮） ---- */}
      <button
        onClick={() => setPublishOpen(true)}
        className="fixed bottom-[86px] z-30 grid h-[52px] w-[52px] place-items-center rounded-full bg-[#FFE600] text-[#17151F] shadow-float active:scale-95"
        style={{ right: 'max(16px, calc((100vw - 440px) / 2 + 16px))' }}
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

function MarketCard({ item }: { item: MarketItem }) {
  return (
    <Link
      to={`/listing/${item.id}`}
      className="block overflow-hidden rounded-2xl bg-surface shadow-card active:scale-[0.985]"
    >
      {/* 封面 4:5 */}
      <div className="relative aspect-[4/5] overflow-hidden bg-studio/60">
        <div className="flex h-full items-center justify-center">
          <GarmentFlat spec={item.spec} size={118} />
        </div>

        {/* 左上角包邮标签 */}
        {item.freeShip && (
          <span className="absolute left-1.5 top-1.5 rounded bg-[#FFE600] px-1.5 py-0.5 text-[9.5px] font-medium text-[#17151F]">
            包邮
          </span>
        )}

        {/* 右上角位置浮层 */}
        <span className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded bg-ink/45 px-1.5 py-0.5 text-[9px] text-white backdrop-blur-sm">
          <span className="inline-block h-1.5 w-1.5 rounded-full border border-white/80" />
          {item.distance} {item.district}
        </span>

        {item.condition === 'new' && (
          <span className="absolute bottom-1.5 left-1.5 rounded bg-[#FF6A00] px-1.5 py-0.5 text-[9px] font-medium text-white">
            全新
          </span>
        )}
      </div>

      <div className="px-2 pt-2">
        {/* 标题 */}
        <div className="line-clamp-2 min-h-[32px] text-[12px] leading-snug text-ink">
          {item.name}
        </div>
        {/* 副标题：品牌 · 成色 · 尺码 */}
        <div className="mt-1 truncate text-[10px] text-faint">{item.subtitle}</div>
      </div>

      {/* 价格 + 想要数 */}
      <div className="mt-1.5 flex items-baseline gap-2 px-2">
        <span className="tabular text-[15px] font-semibold leading-none text-[#FF6A00]">
          {money(item.price)}
        </span>
        <span className="truncate text-[10px] text-faint">{item.wants} 人想要</span>
      </div>

      {/* 卖家 */}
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
      </div>
    </Link>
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
