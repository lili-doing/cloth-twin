import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Check,
  Heart,
  ScanLine,
  Search,
  Shirt,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CategoryBoards } from '../components/CategoryBoards'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Card, Sheet } from '../components/ui'
import {
  CATEGORY_LABEL,
  MATERIAL_LABEL,
  type GarmentSpec,
  type MaterialKind,
} from '../types'
import { CATALOG } from '../data/catalog'
import { BOARD_LABEL, boardOf, type BoardKey } from '../data/boards'
import { BANDS, SEASONS, seasonsOf, type Band, type Season } from '../lib/marketRows'
import { cn, money } from '../lib/utils'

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
  /** 商品图。目录货是白底平铺图，自己的转让用建档时拍的那张 */
  photo?: string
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
  const [params, setParams] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const cart = useStore((s) => s.cart)
  const shopFavorites = useStore((s) => s.shopFavorites)

  /** 右上角「数字档案」说明弹层 */
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)

  /*
   * 浏览状态全部写进 URL。
   *
   * 商城最高频的一个动作是「试穿」——点完跳到首页看 3D，看完再回来。
   * 如果分类、关键词、筛选只活在组件 state 里，这一跳回来就全丢了，
   * 用户得从头再点一遍。写进 URL 之后浏览器后退能原样恢复，
   * 顺带让「把筛好的结果发给室友」这种操作成立。
   */
  const board = (params.get('board') as BoardKey) || null
  const materials = (params.get('mat') ?? '').split(',').filter(Boolean) as MaterialKind[]
  const seasons = (params.get('sea') ?? '').split(',').filter(Boolean) as Season[]
  const band = (params.get('price') as Band) || null
  /** 只看心愿单：和集市同一个参数名，两个页面的「心愿单」行为一致 */
  const favOnly = params.get('fav') === '1'

  /** 关键词单独留一份本地态：受控输入框直接读 URL 会打断中文输入法的组合态 */
  const [q, setQ] = useState(() => params.get('q') ?? '')

  /** 改一个条件就写回 URL。replace 是必须的，否则每敲一个字都堆一条历史 */
  function patch(next: Record<string, string | null>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (!v) p.delete(k)
      else p.set(k, v)
    }
    setParams(p, { replace: true })
  }

  const setBoard = (k: BoardKey | null) => patch({ board: k })
  const setFavOnly = (v: boolean) => patch({ fav: v ? '1' : null })

  function toggled<T>(list: T[], v: T) {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
  }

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
        photo: g.photos[0],
      }))

    /*
     * 排序只做一件事：衣橱里已经有的品类排前面。
     *
     * 买衣服最高频的场景是"换季补件"——我有一柜子上衣，缺的是件外套。
     * 原来按目录原始顺序排，等于让用户自己从头翻。sort 在 V8 里是稳定的，
     * 所以同品类内部仍然保持目录顺序，不会每次刷新都换位置。
     */
    const owned = new Set(garments.filter((g) => !g.isBase).map((g) => g.category))
    const brand = CATALOG.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      price: p.price,
      spec: p.spec,
      tag: p.tag,
      blurb: p.blurb,
      mine: false,
      photo: p.photo,
    })).sort(
      (a, b) => Number(owned.has(b.spec.category)) - Number(owned.has(a.spec.category)),
    )

    // 自己挂的「全新转让」放最后：逛商城的人不是来看自己橱窗的
    return [...brand, ...mine]
  }, [garments])

  /* ---- 搜索 / 筛选管道。一手的货没有「能不能试穿」这一说，所以只留三组条件 ---- */
  const activeFilters =
    materials.length + seasons.length + (band ? 1 : 0) + (favOnly ? 1 : 0)
  const searching = q.trim() !== '' || activeFilters > 0

  /**
   * 除品类以外的条件全部生效后剩下的货。
   *
   * 分成两步是因为品类胶囊上的数字得跟着筛选走：加了「羊毛」之后，
   * 上衣实际只剩 1 件，胶囊上却还写着 5——点进去只有一件，用户会以为坏了。
   * 所以先算一份不含品类过滤的集合给胶囊报数，再按品类切出结果。
   */
  const scoped = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const priceTest = band ? BANDS.find((b) => b.key === band)?.test : null
    return newFeed.filter((i) => {
      if (favOnly && !shopFavorites.includes(i.id)) return false
      if (materials.length && !materials.includes(i.spec.material)) return false
      if (seasons.length && !seasons.some((s) => seasonsOf(i.spec).includes(s))) return false
      if (priceTest && !priceTest(i.price)) return false
      if (!kw) return true
      const hay = `${i.name}${i.brand}${i.blurb}${i.tag}${CATEGORY_LABEL[i.spec.category]}${
        MATERIAL_LABEL[i.spec.material]
      }`.toLowerCase()
      return hay.includes(kw)
    })
  }, [newFeed, q, materials, seasons, band, favOnly, shopFavorites])

  const newCounts = useMemo(() => countByBoard(scoped), [scoped])

  const results = useMemo(
    () => (board ? scoped.filter((i) => boardOf(i.spec.category) === board) : scoped),
    [scoped, board],
  )

  function resetFilters() {
    patch({ mat: null, sea: null, price: null })
  }

  function clearAll() {
    setQ('')
    patch({ q: null, mat: null, sea: null, price: null, board: null, fav: null })
  }

  /*
   * 试穿不再「点一件就跳走」。
   *
   * 原来的做法是：点试穿 → 把商品写进衣橱（当成已拥有）→ 跳到首页 3D。
   * 两个毛病：一是试一件就多一条档案，试五件衣橱里凭空多五件；
   * 二是用户想「这件配那件」时根本做不到，一次只能看一件。
   *
   * 现在改成和集市一致的「攒着看」：点一下只是勾进试穿清单，攒够了再一起进试穿间。
   * 试穿间直接把 spec 丢给 3D 渲染、不入档——买完才算真的拥有。
   */
  const marketPick = useStore((s) => s.marketPick)
  const toggleMarketPick = useStore((s) => s.toggleMarketPick)

  return (
    <div className="pb-6">
      <PageHeader
        title="商城"
        desc="品牌直供 · 出厂即带数字档案"
        back={false}
        right={
          <div className="flex items-center gap-2">
            {/*
             * 「出厂即带数字档案」原来是一条横在商品流中间的整宽卡片，
             * 还带一个「申请接入」按钮——但那个按钮没有 onClick，点了没反应。
             * 它本质是"给品牌方看的说明"，不是用户的操作，所以缩成一颗图标，
             * 挪到右上角，点开才展开解释。
             */}
            <button
              onClick={() => setArchiveOpen(true)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-muted shadow-card active:scale-95"
              aria-label="什么是数字档案"
            >
              <ScanLine size={15} />
            </button>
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
          </div>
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
            onChange={(e) => {
              setQ(e.target.value)
              patch({ q: e.target.value || null })
            }}
            placeholder="搜品牌、品类、面料（比如「羊毛」「衬衫」）"
            className="h-10 w-full rounded-full border border-line bg-surface pl-9 pr-9 text-[12.5px] outline-none placeholder:text-faint focus:border-accent/40"
          />
          {q && (
            <button
              onClick={() => {
                setQ('')
                patch({ q: null })
              }}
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

        {(searching || board) && (
          <button
            onClick={clearAll}
            className="shrink-0 rounded-full px-2 py-1 text-[10.5px] text-accent"
          >
            清空
          </button>
        )}

        {/* 件数就报在这一行。网格上方不再单起一个标题——那行标题除了说"有几件"没有别的信息，
            却要吃掉 50px，正好是半排商品的高度 */}
        <span className="ml-auto shrink-0 text-[10.5px] text-faint">
          {board ? `${BOARD_LABEL[board]} · ${results.length} 件` : `${results.length} 件`}
        </span>
      </div>

      {/* ---- 已选条件 ---- */}
      {activeFilters > 0 && (
        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto px-4">
          {materials.map((m) => (
            <FilterChip
              key={m}
              onClear={() => patch({ mat: toggled(materials, m).join(',') || null })}
            >
              {MATERIAL_LABEL[m]}
            </FilterChip>
          ))}
          {seasons.map((s) => (
            <FilterChip key={s} onClear={() => patch({ sea: toggled(seasons, s).join(',') || null })}>
              {SEASONS.find((x) => x.key === s)?.label}
            </FilterChip>
          ))}
          {band && (
            <FilterChip onClear={() => patch({ price: null })}>
              {BANDS.find((b) => b.key === band)?.label}
            </FilterChip>
          )}
          {favOnly && (
            <FilterChip onClear={() => setFavOnly(false)}>
              心愿单（{shopFavorites.length}）
            </FilterChip>
          )}
        </div>
      )}

      {/*
       * 品类条 + 心愿单。
       *
       * 心愿单不放进 CategoryBoards 里面跟着横滑，而是固定在行尾：
       * 品类有四个，横滑时它会被推到屏幕外，用户找不到。固定之后
       * 无论品类条滚到哪儿，心愿单始终在右手边，一眼看得见。
       */}
      <div className="mt-3 flex items-center gap-2 px-4">
        <CategoryBoards
          value={board}
          onChange={(k) => setBoard(board === k ? null : k)}
          counts={newCounts}
          variant="strip"
          className="min-w-0 flex-1"
        />
        {/*
         * 心愿单只放图标不放文字。
         *
         * 品类有四个、每个都带图标和件数，这一行本来就满；加上「心愿单」
         * 三个字之后，最后一个品类会被挤出可视区，只剩「外」一个字。
         * 收成心形图标后让出的宽度，刚好够四个品类完整显示。
         * 文字说明留在筛选面板里（那里写着「只看心愿单」）。
         */}
        <button
          onClick={() => setFavOnly(!favOnly)}
          aria-pressed={favOnly}
          aria-label="只看心愿单"
          title="只看心愿单"
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1.5 transition-all active:scale-[0.97]',
            favOnly ? 'border-danger bg-danger/10 text-danger' : 'border-line bg-surface text-ink',
          )}
        >
          <Heart size={13} className={favOnly ? 'fill-danger' : 'text-faint'} />
          {shopFavorites.length > 0 && (
            <span
              className={cn(
                'tabular text-[10px] leading-none',
                favOnly ? 'text-danger/70' : 'text-faint',
              )}
            >
              {shopFavorites.length}
            </span>
          )}
        </button>
      </div>

      <div className="px-4">
          {/* 原来这里横着一条「出厂即带数字档案 · 申请接入」，已挪到页头右上角图标 */}

          {/*
           * 一套网格走到底。
           *
           * 原来这里按「搜索 / 选了品类 / 默认」分成三段，默认段又切成
           * 「同款推荐」+「猜你喜欢」两块——同一件事说两遍，用户还得先判断
           * 这两块到底差在哪。现在只有一段：筛什么显示什么，什么都没选就是全部。
           */}
          {results.length > 0 ? (
            <div className="mt-3.5 grid grid-cols-2 gap-3">
              {results.map((item) => (
                <NewCard key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-line px-6 py-12 text-center text-[11.5px] text-faint">
              {favOnly && shopFavorites.length === 0
                ? '心愿单还是空的。逛到喜欢的，点卡片右下角的心收起来。'
                : '没找到。换个词，或者把条件清掉。'}
            </div>
          )}

          {/* 广告位只在默认视图露一行。筛选结果页出现它没有意义，还会挡在商品正下方 */}
          {!searching && !board && (
            <div className="mt-5 text-center text-[9.5px] text-faint">
              广告位 · 服饰品牌可投放入驻，按点击结算
            </div>
          )}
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
                onClick={() => patch({ mat: toggled(materials, m).join(',') || null })}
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
                onClick={() => patch({ sea: toggled(seasons, s.key).join(',') || null })}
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
                onClick={() => patch({ price: band === b.key ? null : b.key })}
              >
                ¥{b.label}
              </Pick>
            ))}
          </FilterGroup>
        </div>
      </Sheet>

      {/* ---- 数字档案说明：右上角图标点开，说清楚它是什么、谁能用 ---- */}
      <Sheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="出厂即带数字档案"
        desc="品牌方在出厂时为每件衣物生成的唯一记录"
        footer={
          <button
            onClick={() => setArchiveOpen(false)}
            className="h-11 w-full rounded-full bg-ink text-[13px] font-medium text-white active:scale-[0.99]"
          >
            知道了
          </button>
        }
      >
        <div className="space-y-3 pb-1">
          <p className="text-[12px] leading-relaxed text-muted">
            每件衣服出厂时对应一个档案码，扫码能看到面料成分、洗护方式、生产批次，
            以及它之后每一次转手和洗护的记录。
          </p>
          <div className="rounded-2xl bg-paper px-3.5 py-3">
            <div className="text-[11.5px] font-medium">这个商城里的档案</div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              当前是演示数据，档案来自本地种子库，不是品牌方真实上传的。
            </p>
          </div>
          <div className="rounded-2xl bg-paper px-3.5 py-3">
            <div className="text-[11.5px] font-medium">品牌方怎么接入</div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              这是面向品牌的 B 端能力，演示版没有开放申请通道。个人用户不需要操作。
            </p>
          </div>
        </div>
      </Sheet>

      {/*
       * 勾了才浮出来。
       *
       * 试穿是「攒着看」的动作——挑好几件一起上身，比一件一件跳走顺得多。
       * 和集市共用同一个清单（marketPick），所以集市勾的二手和商城勾的一手
       * 能混在一起搭：拿自己有的配他这件，本来就是搭配的常态。
       */}
      {marketPick.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[100px] z-30 flex justify-center">
          <button
            onClick={() => navigate('/fitting')}
            className="pointer-events-auto flex h-[46px] items-center gap-1.5 rounded-full bg-ink px-4 text-white shadow-float active:scale-95"
          >
            <Shirt size={15} />
            <span className="text-[12.5px] font-medium">去试穿间</span>
            <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-medium">
              {marketPick.length}
            </span>
          </button>
        </div>
      )}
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

/*
 * 卡片原来 8 个信息点、两个等宽按钮，高约 290px。
 * 现在 5 个：图、名、品牌·品类·材质、价、一个动作。
 * - 「看橱窗」删掉：整张卡就是链接，再挂个按钮是同一件事说两遍
 * - 「我的档案↗」删掉：用户有没有同款，该在衣橱里说，不该混进商城的价签
 * - 运营标签从文字行挪到图上角标：它是装饰，不该占正文的位置
 * - 标题收成一行：两行标题会把同一排卡片的图片顶得高低不齐
 */
function NewCard({ item }: { item: NewItem }) {
  const addToCart = useStore((s) => s.addToCart)
  const picked = useStore((s) => s.marketPick.includes(item.id))
  const toggleMarketPick = useStore((s) => s.toggleMarketPick)
  const fav = useStore((s) => s.shopFavorites.includes(item.id))
  const toggleShopFavorite = useStore((s) => s.toggleShopFavorite)
  const [added, setAdded] = useState(false)

  /** 卡片上直接加购：想买的人不该被迫先点进详情页 */
  function add() {
    addToCart({
      id: item.id,
      name: item.name,
      brand: item.brand,
      price: item.price,
      spec: item.spec,
      tryable: true,
    })
    setAdded(true)
    window.setTimeout(() => setAdded(false), 1400)
  }

  return (
    <Card padded={false} className="overflow-hidden">
      <Link to={`/listing/${item.id}`} className="block">
        <div className="relative flex h-[132px] items-center justify-center overflow-hidden bg-studio">
          {/*
           * 有商品图就用图。白底平铺图本身留了充足白边，
           * object-cover 裁掉的是白边，不会切到衣服主体。
           * 没有图才回退到矢量轮廓——那种只能算占位，不能算商品图。
           */}
          {item.photo ? (
            <img
              src={item.photo}
              alt={item.name}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <GarmentFlat
              spec={item.spec}
              size={92}
              className="drop-shadow-[0_2px_7px_rgba(23,21,31,0.13)]"
            />
          )}
          {item.tag && (
            <span className="absolute left-2 top-2 rounded-full bg-white/85 px-2 py-0.5 text-[9px] font-medium text-ink backdrop-blur">
              {item.tag}
            </span>
          )}
          {item.mine && (
            <span className="absolute right-2 top-2 rounded-full bg-ink px-2 py-0.5 text-[9px] text-white">
              我的转让
            </span>
          )}
          {/*
           * 收藏放图片右下角，不放价格行：那一行已经有价格、加购、试穿+
           * 三个元素，198px 宽的卡片塞第四个会挤成一团。
           *
           * 按钮在 Link 内部，所以必须拦掉默认行为和冒泡，否则点收藏
           * 会顺带跳进商品详情。
           */}
          <button
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              toggleShopFavorite(item.id)
            }}
            aria-pressed={fav}
            aria-label={fav ? '移出心愿单' : '加入心愿单'}
            className={cn(
              'absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full backdrop-blur transition-all active:scale-90',
              fav ? 'bg-white text-danger' : 'bg-white/80 text-ink/45',
            )}
          >
            <Heart size={13} className={fav ? 'fill-danger' : ''} />
          </button>
        </div>
        <div className="px-3 pt-2.5">
          <div className="truncate text-[12px] font-medium leading-snug">{item.name}</div>
          <div className="mt-0.5 truncate text-[9.5px] text-faint">
            {item.brand} · {CATEGORY_LABEL[item.spec.category]} ·{' '}
            {MATERIAL_LABEL[item.spec.material]}
          </div>
        </div>
      </Link>
      <div className="flex items-center gap-1.5 px-3 pb-3 pt-2">
        <span className="tabular text-[14px] font-semibold">{money(item.price)}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={add}
            aria-label={added ? '已加入购物车' : '加入购物车'}
            className={cn(
              'grid h-7 w-7 shrink-0 place-items-center rounded-full transition-colors active:scale-95',
              added ? 'bg-mint text-white' : 'bg-ink/[0.06] text-ink',
            )}
          >
            {added ? <Check size={12} /> : <ShoppingCart size={12} />}
          </button>
          <button
            onClick={() => toggleMarketPick(item.id)}
            aria-pressed={picked}
            aria-label={picked ? '从试穿清单移除' : '加入试穿清单'}
            className={cn(
              'flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-medium transition-colors active:scale-[0.98]',
              picked ? 'bg-accent text-white' : 'bg-accent-soft text-accent',
            )}
          >
            {picked ? <Check size={11} /> : <Sparkles size={11} />}
            {picked ? '已选' : '试穿+'}
          </button>
        </div>
      </div>
    </Card>
  )
}
