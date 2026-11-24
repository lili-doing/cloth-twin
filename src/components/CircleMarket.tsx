import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Heart,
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
 * 分类展示五个：上衣 / 下装 / 连衣裙 / 外套 对应衣橱的四层，
 * 帽子并进「配饰」，和包、鞋、杂货同一类——一行五个加心愿单正好排开，
 * 不用横滑。数据层仍是 Cat6 的六种，只在展示层归并。
 */
export default function CircleMarket() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const freeListings = useStore((s) => s.freeListings)
  const soldIds = useStore((s) => s.soldIds)
  const cart = useStore((s) => s.cart)
  const marketPick = useStore((s) => s.marketPick)
  const toggleMarketPick = useStore((s) => s.toggleMarketPick)
  const favorites = useStore((s) => s.favorites)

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
  /**
   * 只看心愿单里的——和「可试穿」并列，都是逛的时候才用得上的筛选。
   *
   * 也写进 URL（?fav=1）：从这儿点进商品详情再退回来，筛选不会丢；
   * 集市分类行末尾的「♡ 心愿单」胶囊是唯一入口（「我的」里那个重复入口已删）。
   */
  const favOnly = params.get('fav') === '1'
  const setFavOnly = (v: boolean) => {
    const next = new URLSearchParams(params)
    if (v) next.set('fav', '1')
    else next.delete('fav')
    setParams(next, { replace: true })
  }
  const [filterOpen, setFilterOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)

  /**
   * 集市默认只摆「别人在卖的东西」。
   *
   * 自己挂出去的衣服不混在里面——点开集市应该像走进一个市场，
   * 看到的全是没见过的货。自己的那几件收进「我的橱窗」，
   * 用筛选栏左边的胶囊切过去看。
   */
  const allRows = useMemo(
    () => buildMarketRows(garments, freeListings, soldIds),
    [garments, freeListings, soldIds],
  )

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

  /*
   * 展示层五个胶囊，不是六个：帽子并入「配饰」，和包、鞋、杂货同一类。
   *
   * 六个品类加心愿单是七个胶囊，440px 一行装不下，心愿单被挤到横滑区最右边。
   * 那一行没有可见的滚动提示，用户不知道右边还有东西，等于点不到。
   * 帽子本来就和包鞋同属配件，合并零信息损失，一行六个正好排开。
   *
   * 数据层的 Cat6 保持不动（'hat' 仍然存在），只在渲染和过滤时归并，
   * 避免动到 buildMarketRows 与 store。
   */
  const CAT_ROW = [
    { key: 'top' as const, label: '上衣', n: counts.top },
    { key: 'bottom' as const, label: '下装', n: counts.bottom },
    { key: 'onepiece' as const, label: '连衣裙', n: counts.onepiece },
    { key: 'outer' as const, label: '外套', n: counts.outer },
    { key: 'other' as const, label: '配饰', n: counts.other + counts.hat },
  ]

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const priceTest = band ? BANDS.find((b) => b.key === band)?.test : null
    return rows.filter((r) => {
      /*
       * 「配饰」这个胶囊要同时收下 'other' 和 'hat' 两种数据。
       * 上面合并了展示，这里补上过滤口径，否则帽子挂出来点「配饰」看不到。
       */
      if (cat && r.cat !== cat && !(cat === 'other' && r.cat === 'hat')) return false
      if (tryableOnly && !r.tryable) return false
      if (favOnly && !favorites.includes(r.id)) return false
      if (materials.length && (!r.material || !materials.includes(r.material))) return false
      if (seasons.length && !seasons.some((s) => r.seasons.includes(s))) return false
      if (priceTest && !priceTest(r.price)) return false
      if (!kw) return true
      return `${r.name}${r.brand}${r.seller}${r.city}`.toLowerCase().includes(kw)
    })
  }, [rows, q, cat, tryableOnly, favOnly, favorites, materials, seasons, band])

  const myCount = allRows.filter((r) => r.seller === '我').length
  const cartCount = cart.reduce((n, c) => n + c.qty, 0)

  const activeFilters =
    materials.length + seasons.length + (band ? 1 : 0) + (tryableOnly ? 1 : 0) + (favOnly ? 1 : 0)

  function resetFilters() {
    setMaterials([])
    setSeasons([])
    setBand(null)
    setTryableOnly(false)
    setFavOnly(false)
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

        {myCount > 0 && (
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
        )}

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
          {favOnly && <Chip onClear={() => setFavOnly(false)}>心愿单</Chip>}
        </div>
      )}

      {/* ---- 五个分类 + 心愿单：一行排开，不靠横滑 ----
          原来是 3×2 的大卡片，占掉近 140px。分类是"过滤条件"，不是"内容"，
          不该比商品本身还占地方。压成一行胶囊，省下的高度直接还给商品流。
          六个品类时这一行溢出，心愿单落在滑不到的位置；合并帽子后不再溢出，
          所以渐隐遮罩一并去掉——内容不溢出时留着遮罩，反而会把末位胶囊的
          右边缘淡化，看起来像渲染坏了。 */}
      <div className="no-scrollbar mt-3 flex gap-1 overflow-x-auto px-4">
        {CAT_ROW.map((c) => {
          const on = cat === c.key
          return (
            <button
              key={c.key}
              onClick={() => setCat(on ? null : c.key)}
              className={cn(
                'flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1.5 transition-all active:scale-[0.97]',
                on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink',
              )}
            >
              <span className="text-[11.5px] font-medium leading-none">{c.label}</span>
              <span className={cn('tabular text-[9.5px] leading-none', on ? 'text-accent/70' : 'text-faint')}>
                {c.n}
              </span>
            </button>
          )
        })}

        {/* 心愿单和五个品类并排：逛集市时最常用的两种收窄方式，不值得藏进筛选面板 */}
        <button
          onClick={() => setFavOnly(!favOnly)}
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1.5 transition-all active:scale-[0.97]',
            favOnly ? 'border-danger bg-danger/10 text-danger' : 'border-line bg-surface text-ink',
          )}
        >
          <Heart size={11} className={favOnly ? 'fill-danger' : 'text-faint'} />
          <span className="text-[11.5px] font-medium leading-none">心愿单</span>
          {favorites.length > 0 && (
            <span className={cn('tabular text-[9.5px] leading-none', favOnly ? 'text-danger/70' : 'text-faint')}>
              {favorites.length}
            </span>
          )}
        </button>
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

          <FilterGroup label="收藏">
            <Pick on={favOnly} onClick={() => setFavOnly(!favOnly)}>
              只看心愿单{favorites.length > 0 ? `（${favorites.length}）` : ''}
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
  /*
   * 卡片上原来有 8 个信息点：可试穿角标、暂无实拍角标、标题、品牌·新旧·尺码、
   * 穿过几次、价格、原价、卖家·N 人想要、试穿+/看图。
   * 190px 宽的卡塞 8 个点，用户扫一眼什么都记不住。
   *
   * 现在只留 5 个：图、名、品牌·新旧·尺码、价、一个动作。
   * - 「可试穿」角标删掉：右下角已经有「试穿+」按钮，同一件事说两遍
   * - 「看图」删掉：整张卡本来就能点进详情，再挂个按钮是多余入口
   * - 「N 人想要」删掉：社交证明对决策帮助小，详情页再看
   * - 「穿过 N 次」并入副行：新旧和穿过次数本来就是同一维度
   */
  const meta = [row.brand, row.condition, row.size].filter(Boolean).join(' · ')
  const favorites = useStore((s) => s.favorites)
  const toggleFavorite = useStore((s) => s.toggleFavorite)
  const liked = favorites.includes(row.id)

  return (
    <div className="overflow-hidden rounded-2xl bg-surface shadow-card">
      <Link to={`/listing/${row.id}`} className="block">
        <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-studio/50">
          {row.spec ? (
            <GarmentFlat spec={row.spec} size={104} />
          ) : (
            <span className="text-[58px] leading-none" style={{ filter: 'saturate(0.9)' }}>
              {row.glyph}
            </span>
          )}
        </div>

        <div className="px-2.5 pt-2.5">
          <div className="truncate text-[12px] font-medium leading-snug">{row.name}</div>
          <div className="mt-1 truncate text-[9.5px] text-faint">{meta}</div>
        </div>
      </Link>

      <div className="flex items-center justify-between gap-1 px-2.5 pb-2.5 pt-1.5">
        <div className="flex min-w-0 items-baseline gap-1">
          <span className="tabular text-[13.5px] font-semibold text-ink">{money(row.price)}</span>
          {row.originalPrice && row.originalPrice > row.price && (
            <span className="tabular truncate text-[9px] text-faint line-through">
              {money(row.originalPrice)}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {/* 收藏是「先记着」，试穿是「想上身」，两件事分开放 */}
          <button
            onClick={() => toggleFavorite(row.id)}
            aria-label={liked ? '取消收藏' : '收藏'}
            className="grid h-6 w-6 place-items-center rounded-full active:scale-90"
          >
            <Heart size={13} className={liked ? 'fill-danger text-danger' : 'text-faint'} />
          </button>

          {row.tryable && (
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
          )}
        </div>
      </div>
    </div>
  )
}
