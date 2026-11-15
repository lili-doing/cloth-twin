import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Plus,
  Search,
  ShoppingCart,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from './GarmentFlat'
import { Empty, Sheet } from './ui'
import { MATERIAL_LABEL, type MaterialKind } from '../types'
import {
  BANDS,
  CAT6,
  SEASONS,
  buildMarketRows,
  type Band,
  type Cat6,
  type Row,
  type Season,
} from '../lib/marketRows'
import { cn, money } from '../lib/utils'

/**
 * 圈子 · 集市。
 *
 * 这是一个双向市场：能刷别人的东西买，也能把自己的东西挂出来卖。
 * 跟闲鱼最大的不同是「衣服必须从衣橱出」——只有建档过的衣物才带版型参数、
 * 穿着次数和健康分，买家才能点「试穿+」把衣服送进试穿间上身。
 *
 * 分类只做六个：上衣 / 下装 / 连衣裙 / 外套 对应衣橱的四层，
 * 帽子和「其他」留给自由发布的杂货。六个正好排成 3×2，不用横滑。
 */
export default function CircleMarket() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const freeListings = useStore((s) => s.freeListings)
  const cart = useStore((s) => s.cart)
  const marketPick = useStore((s) => s.marketPick)
  const toggleMarketPick = useStore((s) => s.toggleMarketPick)

  const [q, setQ] = useState('')
  /**
   * all = 别人在卖的（默认），mine = 我挂出去的。
   *
   * 也写在 URL 上（?scope=mine），跟 tab 一个道理：从「我的橱窗」点进商品详情，
   * 退回来还得站在我的橱窗里，不能掉回别人的集市。
   */
  const scope: 'all' | 'mine' = params.get('scope') === 'mine' ? 'mine' : 'all'
  const setScope = (s: 'all' | 'mine') => {
    const next = new URLSearchParams(params)
    if (s === 'mine') next.set('scope', 'mine')
    else next.delete('scope')
    setParams(next, { replace: true })
  }

  const [cat, setCat] = useState<Cat6 | null>(null)
  const [materials, setMaterials] = useState<MaterialKind[]>([])
  const [seasons, setSeasons] = useState<Season[]>([])
  const [band, setBand] = useState<Band | null>(null)
  const [tryableOnly, setTryableOnly] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)

  /**
   * 集市默认只摆「别人在卖的东西」。
   *
   * 自己挂出去的衣服不混在里面——点开集市应该像走进一个市场，
   * 看到的全是没见过的货。自己的那几件收进「我的橱窗」，
   * 用筛选栏左边的胶囊切过去看。
   */
  const allRows = useMemo(() => buildMarketRows(garments, freeListings), [garments, freeListings])

  /** 别人的 / 我的，两个视图共用一套筛选管道 */
  const rows = useMemo(
    () =>
      scope === 'mine'
        ? allRows.filter((r) => r.seller === '我')
        : allRows.filter((r) => r.seller !== '我'),
    [allRows, scope],
  )

  const counts = useMemo(() => {
    const c = {} as Record<Cat6, number>
    CAT6.forEach((x) => (c[x.key] = 0))
    rows.forEach((r) => (c[r.cat] += 1))
    return c
  }, [rows])

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const priceTest = band ? BANDS.find((b) => b.key === band)?.test : null
    return rows.filter((r) => {
      if (cat && r.cat !== cat) return false
      if (tryableOnly && !r.tryable) return false
      if (materials.length && (!r.material || !materials.includes(r.material))) return false
      if (seasons.length && !seasons.some((s) => r.seasons.includes(s))) return false
      if (priceTest && !priceTest(r.price)) return false
      if (!kw) return true
      return `${r.name}${r.brand}${r.seller}${r.city}`.toLowerCase().includes(kw)
    })
  }, [rows, q, cat, tryableOnly, materials, seasons, band])

  const myCount = allRows.filter((r) => r.seller === '我').length
  const cartCount = cart.reduce((n, c) => n + c.qty, 0)

  const activeFilters =
    materials.length + seasons.length + (band ? 1 : 0) + (tryableOnly ? 1 : 0)

  function resetFilters() {
    setMaterials([])
    setSeasons([])
    setBand(null)
    setTryableOnly(false)
  }

  function toggle<T>(list: T[], v: T, set: (n: T[]) => void) {
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  }

  return (
    <div className="pb-32">
      {/* ---- 搜索 ---- */}
      <div className="mt-3 px-4">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜品牌、品类、卖家"
            className="h-10 w-full rounded-full border border-line bg-surface pl-9 pr-9 text-[12.5px] outline-none placeholder:text-faint focus:border-accent/40"
          />
          {q && (
            <button
              onClick={() => setQ('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-faint"
              aria-label="清空搜索"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* ---- 筛选栏 ---- */}
      <div className="mt-2.5 flex items-center gap-1.5 px-4">
        <button
          onClick={() => setFilterOpen(true)}
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] transition-all',
            activeFilters > 0
              ? 'bg-accent text-white'
              : 'bg-ink/[0.055] text-muted active:scale-95',
          )}
        >
          <SlidersHorizontal size={11} />
          筛选
          {activeFilters > 0 && <span className="tabular">{activeFilters}</span>}
        </button>

        <button
          onClick={() => setScope(scope === 'mine' ? 'all' : 'mine')}
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] transition-all',
            scope === 'mine' ? 'bg-ink text-white' : 'bg-ink/[0.055] text-muted active:scale-95',
          )}
        >
          我的橱窗
          <span className="tabular opacity-70">{myCount}</span>
        </button>

        <span className="ml-auto shrink-0 text-[10.5px] text-faint">{shown.length} 件</span>

        <button
          onClick={() => navigate('/cart')}
          className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95"
          aria-label="购物车"
        >
          <ShoppingCart size={15} />
          {cartCount > 0 && (
            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[9px] font-medium text-white">
              {cartCount}
            </span>
          )}
        </button>
      </div>

      {/*
       * 「我的橱窗」是一条支路，得有一条明确的路回去。
       *
       * 只靠左边那颗胶囊再点一次也能切回集市，但胶囊高亮成黑色之后，
       * 没人会想到它还是个开关——所以这里再给一行带箭头的返回条。
       */}
      {scope === 'mine' && (
        <button
          onClick={() => setScope('all')}
          className="mx-4 mt-2.5 flex w-[calc(100%-32px)] items-center gap-2.5 rounded-2xl border border-dashed border-line bg-surface/70 px-3.5 py-2.5 text-left active:scale-[0.99]"
        >
          <ArrowLeft size={14} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11.5px] font-medium leading-tight">
              我的橱窗 · {myCount} 件
            </span>
            <span className="mt-0.5 block text-[9.5px] leading-tight text-faint">
              这里只有你自己挂出去的
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-[9.5px] font-medium text-white">
            回集市
          </span>
        </button>
      )}

      {/* ---- 已选条件（选了才出现，不占地方） ---- */}
      {activeFilters > 0 && (
        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto px-4">
          {materials.map((m) => (
            <Chip key={m} onClear={() => toggle(materials, m, setMaterials)}>
              {MATERIAL_LABEL[m]}
            </Chip>
          ))}
          {seasons.map((s) => (
            <Chip key={s} onClear={() => toggle(seasons, s, setSeasons)}>
              {SEASONS.find((x) => x.key === s)?.label}
            </Chip>
          ))}
          {band && (
            <Chip onClear={() => setBand(null)}>{BANDS.find((b) => b.key === band)?.label}</Chip>
          )}
          {tryableOnly && <Chip onClear={() => setTryableOnly(false)}>可试穿</Chip>}
        </div>
      )}

      {/* ---- 六个分类，3×2 ---- */}
      <div className="mt-3 grid grid-cols-3 gap-2 px-4">
        {CAT6.map((c) => {
          const on = cat === c.key
          return (
            <button
              key={c.key}
              onClick={() => setCat(on ? null : c.key)}
              className={cn(
                'flex flex-col items-start rounded-2xl border px-3 py-2.5 text-left transition-all active:scale-[0.98]',
                on ? 'border-accent bg-accent-soft' : 'border-line bg-surface',
              )}
            >
              <span className="flex w-full items-baseline justify-between">
                <span
                  className={cn(
                    'text-[13px] font-medium tracking-tight',
                    on ? 'text-accent' : 'text-ink',
                  )}
                >
                  {c.label}
                </span>
                <span className={cn('tabular text-[10px]', on ? 'text-accent/70' : 'text-faint')}>
                  {counts[c.key]}
                </span>
              </span>
              <span className="mt-0.5 truncate text-[9.5px] text-faint">{c.hint}</span>
            </button>
          )
        })}
      </div>

      {/*
       * 一条流，不分段。
       *
       * 原来分「有档案·可试穿」和「无档案·只能看图」两段，标题行纯属解释
       * 产品逻辑，对用户没用——能试穿的卡片左上角本来就有「可试穿」角标，
       * 一看就知道。所以拍平，按想要数排。
       */}
      {shown.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 px-4">
          {shown.map((r) => (
            <MarketCard
              key={r.id}
              row={r}
              picked={marketPick.includes(r.id)}
              onPick={() => toggleMarketPick(r.id)}
            />
          ))}
        </div>
      )}

      {shown.length === 0 && (
        <div className="mt-6 px-4">
          <Empty
            title="这个条件下没有东西"
            desc="换个分类或价格区间看看，也可以自己发一件。"
            action={
              <button
                onClick={() => setPublishOpen(true)}
                className="rounded-full bg-accent px-4 py-2 text-[12px] font-medium text-white"
              >
                去发一件
              </button>
            }
          />
        </div>
      )}

      {/*
       * 左下角「去试穿」：勾了衣服才浮出来。
       *
       * 放在左下是因为右下已经是发布加号了，两个主操作挤在同一边会互相遮挡。
       * 试穿是个「攒着看」的动作——挑好几件再一起上身，比一件一件跳走顺得多。
       */}
      {marketPick.length > 0 && (
        <button
          onClick={() => navigate('/fitting')}
          className="fixed bottom-[100px] z-30 flex h-[46px] items-center gap-1.5 rounded-full bg-ink px-4 text-white shadow-float active:scale-95"
          style={{ left: 'calc(50vw - var(--frame-w) / 2 + 16px)' }}
        >
          <Shirt size={15} />
          <span className="text-[12.5px] font-medium">去试穿</span>
          <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-medium">
            {marketPick.length}
          </span>
        </button>
      )}

      {/* ---- 右下角加号 ---- */}
      <button
        onClick={() => setPublishOpen(true)}
        className="fixed bottom-[100px] z-30 grid h-[50px] w-[50px] place-items-center rounded-full bg-accent text-white shadow-float active:scale-95"
        style={{ right: 'calc(50vw - var(--frame-w) / 2 + 16px)' }}
        aria-label="发布闲置"
      >
        <Plus size={22} strokeWidth={2.2} />
      </button>

      {/* ---- 筛选面板 ---- */}
      <Sheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="筛选"
        desc="可以多选，选完立刻生效"
        footer={
          <div className="flex gap-2">
            <button
              onClick={resetFilters}
              className="h-11 flex-1 rounded-full bg-ink/[0.055] text-[13px] font-medium text-muted"
            >
              重置
            </button>
            <button
              onClick={() => setFilterOpen(false)}
              className="h-11 flex-[1.6] rounded-full bg-accent text-[13px] font-medium text-white"
            >
              看 {shown.length} 件
            </button>
          </div>
        }
      >
        <div className="space-y-5 pb-2">
          <FilterGroup label="材质">
            {(Object.keys(MATERIAL_LABEL) as MaterialKind[]).map((m) => (
              <Pick
                key={m}
                on={materials.includes(m)}
                onClick={() => toggle(materials, m, setMaterials)}
              >
                {MATERIAL_LABEL[m]}
              </Pick>
            ))}
          </FilterGroup>

          <FilterGroup label="适合季节">
            {SEASONS.map((s) => (
              <Pick
                key={s.key}
                on={seasons.includes(s.key)}
                onClick={() => toggle(seasons, s.key, setSeasons)}
              >
                {s.label}
              </Pick>
            ))}
          </FilterGroup>

          <FilterGroup label="价格">
            {BANDS.map((b) => (
              <Pick key={b.key} on={band === b.key} onClick={() => setBand(band === b.key ? null : b.key)}>
                ¥{b.label}
              </Pick>
            ))}
          </FilterGroup>

          <FilterGroup label="能不能试穿">
            <Pick on={tryableOnly} onClick={() => setTryableOnly(!tryableOnly)}>
              只看可试穿
            </Pick>
          </FilterGroup>
        </div>
      </Sheet>

      {/* ---- 发布：两条路 ---- */}
      <Sheet
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="发点什么"
        desc="衣服走衣橱，别的直接发"
      >
        <div className="space-y-2.5 pb-2">
          <button
            onClick={() => {
              setPublishOpen(false)
              navigate('/publish')
            }}
            className="flex w-full items-start gap-3 rounded-2xl border border-accent/30 bg-accent-soft px-4 py-3.5 text-left active:scale-[0.99]"
          >
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent text-white">
              <Sparkles size={15} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-accent">从衣橱挂一件</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-accent/75">
                带档案、能试穿，买家能看到穿过几次、洗过几次
              </span>
            </span>
          </button>

          <button
            onClick={() => {
              setPublishOpen(false)
              navigate('/publish?free=1')
            }}
            className="flex w-full items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 text-left active:scale-[0.99]"
          >
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink/[0.055] text-muted">
              <Plus size={15} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">直接发别的</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-faint">
                帽子、包、鞋、杂货，拍照就挂，不能试穿
              </span>
            </span>
          </button>

          <p className="px-1 pt-1 text-[10px] leading-relaxed text-faint">
            想卖衣柜里的衣服，先去衣橱建档再挂——只有建档过的衣服才能让人试穿。
          </p>
        </div>
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1.5 text-[11.5px] text-accent">
      {children}
      <button onClick={onClear} aria-label={`取消 ${children}`}>
        <X size={10} />
      </button>
    </span>
  )
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11.5px] font-medium text-muted">{label}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function Pick({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11.5px] transition-all',
        on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted',
      )}
    >
      {on && <Check size={10} />}
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ */

function MarketCard({
  row,
  picked,
  onPick,
}: {
  row: Row
  picked: boolean
  onPick: () => void
}) {
  return (
    <div className="overflow-hidden rounded-2xl bg-surface shadow-card">
      <Link to={`/listing/${row.id}`} className="block">
        <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-studio/50">
          {row.spec ? (
            <GarmentFlat spec={row.spec} size={104} />
          ) : (
            <div className="flex flex-col items-center gap-2">
              <span className="text-[58px] leading-none" style={{ filter: 'saturate(0.9)' }}>
                {row.glyph}
              </span>
              <span className="rounded-full bg-white/70 px-2 py-0.5 text-[8.5px] text-faint">
                暂无实拍
              </span>
            </div>
          )}

          {row.tryable && (
            <span className="absolute left-2 top-2 rounded-full bg-accent px-1.5 py-0.5 text-[8.5px] font-medium text-white">
              可试穿
            </span>
          )}
        </div>

        <div className="px-2.5 pt-2.5">
          <div className="line-clamp-2 min-h-[30px] text-[12px] font-medium leading-snug">
            {row.name}
          </div>
          <div className="mt-1 flex items-center gap-1 text-[9.5px] text-faint">
            {row.brand && <span className="truncate">{row.brand}</span>}
            {row.condition && <span className="shrink-0">· {row.condition}</span>}
            {row.size && <span className="shrink-0">· {row.size}</span>}
          </div>
          {row.wornCount !== undefined && (
            <div className="mt-0.5 text-[9.5px] text-faint">穿过 {row.wornCount} 次</div>
          )}
        </div>
      </Link>

      <div className="px-2.5 pb-2.5 pt-1.5">
        <div className="flex items-baseline gap-1.5">
          <span className="tabular text-[13.5px] font-semibold text-ink">{money(row.price)}</span>
          {row.originalPrice && row.originalPrice > row.price && (
            <span className="tabular text-[9.5px] text-faint line-through">
              {money(row.originalPrice)}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-1">
          <span className="truncate text-[9.5px] text-faint">
            {row.seller} · {row.wants} 人想要
          </span>
          {row.tryable ? (
            <button
              onClick={onPick}
              className={cn(
                'flex shrink-0 items-center gap-0.5 rounded-full px-2 py-1 text-[9.5px] font-medium transition-colors active:scale-95',
                picked ? 'bg-accent text-white' : 'bg-accent-soft text-accent',
              )}
            >
              {picked ? (
                <>
                  <Check size={9} /> 已选
                </>
              ) : (
                '试穿+'
              )}
            </button>
          ) : (
            <span className="shrink-0 rounded-full bg-ink/[0.055] px-2 py-1 text-[9.5px] text-faint">
              看图
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
