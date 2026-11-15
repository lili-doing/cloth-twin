import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  ScanLine,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CategoryBoards } from '../components/CategoryBoards'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Card, SectionTitle, Sheet } from '../components/ui'
import { baseWearGarments } from '../three/basewear'
import {
  CATEGORY_LABEL,
  MATERIAL_LABEL,
  layerOf,
  type Garment,
  type GarmentSpec,
  type MaterialKind,
} from '../types'
import { CATALOG } from '../data/catalog'
import { BOARD_LABEL, boardOf, type BoardKey } from '../data/boards'
import { BANDS, SEASONS, seasonsOf, type Band, type Season } from '../lib/marketRows'
import { cn, money, uid } from '../lib/utils'

/**
 * 商城只做一件事：买新。
 *
 * 二手买卖已经整体搬到圈子的「集市」——那里才是双向市场（我能买别人的，
 * 别人也能买我的），商城留着二手只会让同一批商品出现两套浏览界面。
 * 所以这里不再有标签栏，进来就是一手的商品流，页头说清"品牌直供"就够了。
 */

/** 一手商品流里的一项：品牌目录与"我的全新转让"共用一张卡 */
interface NewItem {
  id: string
  name: string
  brand: string
  price: number
  spec: GarmentSpec
  tag: string
  blurb: string
  mine: boolean
}

function countByBoard(items: { spec: GarmentSpec }[]) {
  const c: Record<BoardKey, number> = { top: 0, bottom: 0, onepiece: 0, outer: 0 }
  items.forEach((i) => {
    c[boardOf(i.spec.category)] += 1
  })
  return c
}

export default function Shop() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const addGarment = useStore((s) => s.addGarment)
  const cart = useStore((s) => s.cart)

  const [board, setBoard] = useState<BoardKey | null>(null)

  /* ---- 搜索与筛选 ---- */
  const [q, setQ] = useState('')
  const [materials, setMaterials] = useState<MaterialKind[]>([])
  const [seasons, setSeasons] = useState<Season[]>([])
  const [band, setBand] = useState<Band | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)

  const cartCount = cart.reduce((n, c) => n + c.qty, 0)

  /*
   * 老链接兼容。商城原来有「二手 / 卖闲置」两个标签，
   * 现在二手整体搬去圈子集市，卖闲置走发布表单，
   * 所以带这两个参数的旧链接直接转走，不要停在一手页装作什么都没发生。
   */
  const legacyTab = params.get('tab')
  if (legacyTab === 'used') return <Navigate to="/circle?tab=market" replace />
  if (legacyTab === 'sell') return <Navigate to="/publish" replace />

  /* ---- 一手：品牌目录 + 自己挂的全新转让 ---- */
  const newFeed = useMemo<NewItem[]>(() => {
    const mine = garments
      .filter((g) => g.listedForResale && g.listingKind === 'new')
      .map((g) => ({
        id: g.id,
        name: g.name,
        brand: g.brand,
        price: g.resalePrice ?? g.price,
        spec: g.spec,
        tag: '全新转让',
        blurb: g.display?.headline ?? '未拆封 · 个人转让',
        mine: true,
      }))
    return [
      ...mine,
      ...CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        brand: p.brand,
        price: p.price,
        spec: p.spec,
        tag: p.tag,
        blurb: p.blurb,
        mine: false,
      })),
    ]
  }, [garments])

  const newCounts = useMemo(() => countByBoard(newFeed), [newFeed])

  /* ---- 搜索 / 筛选管道。一手的货没有「能不能试穿」这一说，所以只留三组条件 ---- */
  const activeFilters =
    materials.length + seasons.length + (band ? 1 : 0)
  const searching = q.trim() !== '' || activeFilters > 0

  const results = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const priceTest = band ? BANDS.find((b) => b.key === band)?.test : null
    return newFeed.filter((i) => {
      // 搜的时候品类卡也照样生效，不然点了「上衣」结果没变，看着像坏了
      if (board && boardOf(i.spec.category) !== board) return false
      if (materials.length && !materials.includes(i.spec.material)) return false
      if (seasons.length && !seasons.some((s) => seasonsOf(i.spec).includes(s))) return false
      if (priceTest && !priceTest(i.price)) return false
      if (!kw) return true
      const hay = `${i.name}${i.brand}${i.blurb}${i.tag}${CATEGORY_LABEL[i.spec.category]}${
        MATERIAL_LABEL[i.spec.material]
      }`.toLowerCase()
      return hay.includes(kw)
    })
  }, [newFeed, q, materials, seasons, band, board])

  function resetFilters() {
    setMaterials([])
    setSeasons([])
    setBand(null)
  }

  function clearAll() {
    setQ('')
    resetFilters()
  }

  function toggle<T>(list: T[], v: T, set: (n: T[]) => void) {
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  }

  /** 衣橱里已有的品类，用来算"同款推荐"——买之前先看一眼自己有什么 */
  const wardrobeCats = useMemo(
    () => new Set(garments.filter((g) => !g.isBase).map((g) => g.category)),
    [garments],
  )
  const sameStyle = useMemo(
    () => newFeed.filter((i) => wardrobeCats.has(i.spec.category)),
    [newFeed, wardrobeCats],
  )
  const featured = sameStyle.length ? sameStyle.slice(0, 4) : newFeed.slice(0, 4)
  const youMayLike = newFeed.filter((i) => !featured.includes(i))

  const shownNew = board ? newFeed.filter((i) => boardOf(i.spec.category) === board) : []
  const otherNew = board ? newFeed.filter((i) => boardOf(i.spec.category) !== board) : []

  const owned = (name: string) =>
    garments.find((g) => g.name.includes(name.slice(0, 4)) || name.includes(g.name.slice(0, 4)))

  /**
   * 商城试穿 = 加入档案 + 直接上身。
   *
   * 只穿这一件会把身上其它衣服全脱掉（原来就是这样，试完只剩一件，很怪），
   * 所以按穿着层级替换：同层换掉，跨层保留，基础层跟着走。
   */
  function wearOnly(id: string) {
    const state = useStore.getState()
    const pool = [...baseWearGarments(state.body), ...state.garments]
    const target = pool.find((g) => g.id === id)
    if (!target) {
      state.setTryOn([id])
      return
    }
    const layer = layerOf(target.category)
    const evict = (l: string) =>
      layer === 'onepiece'
        ? l === 'top' || l === 'bottom' || l === 'onepiece'
        : layer === 'outer'
          ? l === 'outer'
          : l === 'onepiece' || l === layer
    const keep = state.tryOnIds.filter((x) => {
      const g = pool.find((p) => p.id === x)
      return g ? !evict(layerOf(g.category)) : false
    })
    state.setTryOn([...keep, id])
  }

  function tryOn(spec: GarmentSpec, name: string, brand: string, price: number) {
    const mine = garments.find((g) => g.name === name)
    if (mine) {
      wearOnly(mine.id)
      navigate('/')
      return
    }
    const now = new Date().toISOString()
    const g: Garment = {
      id: uid(),
      name,
      category: spec.category,
      brand,
      sizeLabel: 'M',
      tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
      spec,
      price,
      purchasedAt: now,
      createdAt: now,
      photos: [],
      healthScore: 100,
      issues: [],
      careLog: [{ id: uid(), at: now, kind: 'inspect', note: '从商城试穿加入档案', by: '商城' }],
      washCount: 0,
      wearCount: 0,
      listedForResale: false,
      archived: true,
    }
    addGarment(g)
    wearOnly(g.id)
    navigate('/')
  }

  return (
    <div className="pb-6">
      <PageHeader
        title="商城"
        desc="品牌直供 · 出厂即带数字档案"
        back={false}
        right={
          <button
            onClick={() => navigate('/cart')}
            className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95"
            aria-label="购物车"
          >
            <ShoppingCart size={16} />
            {cartCount > 0 && (
              <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[9px] font-medium text-white">
                {cartCount}
              </span>
            )}
          </button>
        }
      />

      {/* ---- 搜索 ---- */}
      <div className="px-4 pt-2.5">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜品牌、品类、面料（比如「羊毛」「衬衫」）"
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
            activeFilters > 0 ? 'bg-accent text-white' : 'bg-ink/[0.055] text-muted active:scale-95',
          )}
        >
          <SlidersHorizontal size={11} />
          筛选
          {activeFilters > 0 && <span className="tabular">{activeFilters}</span>}
        </button>

        <span className="ml-auto shrink-0 text-[10.5px] text-faint">
          {searching ? `${results.length} 件` : `${newFeed.length} 件在售`}
        </span>
      </div>

      {/* ---- 已选条件 ---- */}
      {activeFilters > 0 && (
        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto px-4">
          {materials.map((m) => (
            <FilterChip key={m} onClear={() => toggle(materials, m, setMaterials)}>
              {MATERIAL_LABEL[m]}
            </FilterChip>
          ))}
          {seasons.map((s) => (
            <FilterChip key={s} onClear={() => toggle(seasons, s, setSeasons)}>
              {SEASONS.find((x) => x.key === s)?.label}
            </FilterChip>
          ))}
          {band && (
            <FilterChip onClear={() => setBand(null)}>
              {BANDS.find((b) => b.key === band)?.label}
            </FilterChip>
          )}
        </div>
      )}

      <div className="px-4">
        <CategoryBoards
          value={board}
          onChange={(k) => setBoard(board === k ? null : k)}
          counts={newCounts}
          className="mt-3"
        />

          <button className="mt-2.5 flex w-full items-center gap-2.5 rounded-2xl bg-surface px-3 py-2.5 text-left shadow-card active:scale-[0.99]">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <ScanLine size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium leading-tight">出厂即带数字档案</span>
              <span className="block truncate text-[9px] leading-tight text-faint">
                扫码可查面料、洗护方式与生命周期
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-ink px-2.5 py-1 text-[9.5px] text-white">
              申请接入
              <ChevronRight size={9} />
            </span>
          </button>

          {/*
           * 一旦开始搜或筛，就不再摆「同款推荐 / 猜你喜欢」那些编排好的版块——
           * 用户已经在明确地找一个东西了，再塞推荐只会挡路。
           */}
          {searching ? (
            <div className="mt-5">
              <SectionTitle
                title={`找到 ${results.length} 件`}
                desc={q.trim() ? `关键词「${q.trim()}」` : '按你选的条件筛出来的'}
                action={
                  <button onClick={clearAll} className="text-[10.5px] text-accent">
                    清空
                  </button>
                }
              />
              {results.length > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  {results.map((item) => (
                    <NewCard
                      key={item.id}
                      item={item}
                      ownedId={owned(item.name)?.id}
                      onTry={() => tryOn(item.spec, item.name, item.brand, item.price)}
                      onOpen={() => navigate(`/listing/${item.id}`)}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-line py-12 text-center text-[11.5px] text-faint">
                  没搜到。换个词，或者把筛选条件清掉。
                </div>
              )}
            </div>
          ) : board ? (
            <>
              <div className="mt-5">
                <SectionTitle
                  title={`${BOARD_LABEL[board]} · ${shownNew.length} 件`}
                  desc="点开看橱窗，能先试穿再决定"
                  action={
                    <button onClick={() => setBoard(null)} className="text-[10.5px] text-accent">
                      看全部
                    </button>
                  }
                />
                <div className="grid grid-cols-2 gap-3">
                  {shownNew.map((item) => (
                    <NewCard
                      key={item.id}
                      item={item}
                      ownedId={owned(item.name)?.id}
                      onTry={() => tryOn(item.spec, item.name, item.brand, item.price)}
                      onOpen={() => navigate(`/listing/${item.id}`)}
                    />
                  ))}
                </div>
              </div>

              {otherNew.length > 0 && (
                <div className="mt-5">
                  <SectionTitle title="猜你喜欢" desc="其它板块里值得看的" />
                  <div className="grid grid-cols-2 gap-3">
                    {otherNew.slice(0, 4).map((item) => (
                      <NewCard
                        key={item.id}
                        item={item}
                        ownedId={owned(item.name)?.id}
                        onTry={() => tryOn(item.spec, item.name, item.brand, item.price)}
                        onOpen={() => navigate(`/listing/${item.id}`)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mt-5">
                <SectionTitle title="同款推荐" desc="和你衣橱里同品类，换季补件不用瞎逛" />
                <div className="grid grid-cols-2 gap-3">
                  {featured.map((item) => (
                    <NewCard
                      key={item.id}
                      item={item}
                      ownedId={owned(item.name)?.id}
                      onTry={() => tryOn(item.spec, item.name, item.brand, item.price)}
                      onOpen={() => navigate(`/listing/${item.id}`)}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-5">
                <SectionTitle title="猜你喜欢" desc="按你的尺码与常买品类排的" />
                <div className="grid grid-cols-2 gap-3">
                  {youMayLike.slice(0, 6).map((item) => (
                    <NewCard
                      key={item.id}
                      item={item}
                      ownedId={owned(item.name)?.id}
                      onTry={() => tryOn(item.spec, item.name, item.brand, item.price)}
                      onOpen={() => navigate(`/listing/${item.id}`)}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="mt-5 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
            <strong className="font-medium text-ink">广告位</strong> · 服饰品牌可在此投放同款推荐，
            点击后跳转品牌官方链接。平台按点击结算，不对用户收取费用。
          </div>
      </div>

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
              看 {results.length} 件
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
              <Pick
                key={b.key}
                on={band === b.key}
                onClick={() => setBand(band === b.key ? null : b.key)}
              >
                ¥{b.label}
              </Pick>
            ))}
          </FilterGroup>
        </div>
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function FilterChip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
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

function NewCard({
  item,
  ownedId,
  onTry,
  onOpen,
}: {
  item: NewItem
  ownedId?: string
  onTry: () => void
  onOpen: () => void
}) {
  return (
    <Card padded={false} className="overflow-hidden">
      <Link to={`/listing/${item.id}`} className="block">
        <div className="relative flex h-[132px] items-center justify-center bg-studio/60">
          <GarmentFlat spec={item.spec} size={92} />
          {item.mine && (
            <span className="absolute left-2 top-2 rounded-full bg-ink px-2 py-0.5 text-[9px] text-white">
              我的转让
            </span>
          )}
        </div>
        <div className="px-3 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] text-faint">{item.brand}</span>
            <Badge>{item.tag}</Badge>
          </div>
          <div className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">
            {item.name}
          </div>
          <div className="mt-1 truncate text-[10px] text-faint">
            {CATEGORY_LABEL[item.spec.category]} · {MATERIAL_LABEL[item.spec.material]}
          </div>
        </div>
      </Link>
      <div className="p-3">
        <div className="flex items-baseline justify-between">
          <span className="tabular text-[14px] font-semibold">{money(item.price)}</span>
          {ownedId && (
            <Link to={`/wardrobe/${ownedId}`} className="flex items-center gap-0.5 text-[10px] text-accent">
              我的档案 <ArrowUpRight size={10} />
            </Link>
          )}
        </div>
        <div className="mt-2.5 flex gap-1.5">
          <button
            onClick={onTry}
            className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft text-[11px] font-medium text-accent active:scale-[0.98]"
          >
            <Sparkles size={12} /> 试穿
          </button>
          <button
            onClick={onOpen}
            className="h-8 flex-1 rounded-full bg-ink text-[11px] font-medium text-white active:scale-[0.98]"
          >
            看橱窗
          </button>
        </div>
      </div>
    </Card>
  )
}
