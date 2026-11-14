import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  BadgeCheck,
  Camera,
  ChevronRight,
  Clock,
  Leaf,
  Package,
  Receipt,
  Recycle,
  ScanLine,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  TrendingDown,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CategoryBoards } from '../components/CategoryBoards'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, SectionTitle, Sheet } from '../components/ui'
import { baseWearGarments } from '../three/basewear'
import { CATEGORY_LABEL, MATERIAL_LABEL, layerOf, type Garment, type GarmentSpec } from '../types'
import { CATALOG } from '../data/catalog'
import { BOARD_LABEL, boardOf, type BoardKey } from '../data/boards'
import {
  CONDITION_LABEL,
  SECONDHAND,
  TRADES,
  conditionFromScore,
  type SecondhandItem,
} from '../data/secondhand'
import { dormantListings, myTrades, roughQuote, wardrobeInsight, type DormantListing } from '../lib/resale'
import { cn, money, uid } from '../lib/utils'

/**
 * 商城只有三件事，所以只有三个标签，一层就够了。
 *
 * 原来这里是 买/卖 两个一级标签 × 一手/二手 两个二级标签 = 四套界面，
 * 用户得先点一次"买"才知道下面还有"二手"。现在拍平成一排：
 * 一手（买新）· 二手（买旧）· 卖闲置（出手）。
 *
 * "卖"原来还分一手/二手，但那是同一件事的两个入口——
 * 衣橱里的和没穿过吊牌的。放在同一屏里反而能一眼看清自己有多少可卖。
 */
type Tab = 'new' | 'used' | 'sell'

const TAB_LABEL: Record<Tab, string> = { new: '一手', used: '二手', sell: '卖闲置' }
const TAB_HINT: Record<Tab, string> = {
  new: '品牌直供 · 全新',
  used: '平台验真 · 档案可查',
  sell: '档案直通 · 免填表',
}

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
  const garments = useStore((s) => s.garments)
  const addGarment = useStore((s) => s.addGarment)

  const [tab, setTab] = useState<Tab>('new')
  const [board, setBoard] = useState<BoardKey | null>(null)
  const [dormantOpen, setDormantOpen] = useState<DormantListing | null>(null)

  const listed = useMemo(() => garments.filter((g) => g.listedForResale), [garments])
  const insight = useMemo(() => wardrobeInsight(garments), [garments])
  const dormant = useMemo(() => dormantListings(garments), [garments])
  const sellable = useMemo(
    () =>
      garments
        .filter((g) => !g.isBase && !g.listedForResale)
        .map((g) => ({ g, est: roughQuote(g.price, g.purchasedAt, g.healthScore) }))
        .sort((a, b) => b.est - a.est),
    [garments],
  )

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

  /* ---- 二手：市集 + 自己挂的二手 ---- */
  const usedFeed = useMemo<SecondhandItem[]>(() => {
    const mine: SecondhandItem[] = garments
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
    return [...mine, ...SECONDHAND]
  }, [garments])

  const newCounts = useMemo(() => countByBoard(newFeed), [newFeed])
  const usedCounts = useMemo(() => countByBoard(usedFeed), [usedFeed])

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
  const shownUsed = board ? usedFeed.filter((i) => boardOf(i.spec.category) === board) : usedFeed

  const activeTrades = [...myTrades(garments), ...TRADES].filter(
    (t) => !['done', 'cancelled'].includes(t.stage),
  ).length
  const newListed = garments.filter((g) => g.listedForResale && g.listingKind === 'new').length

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

  function switchTab(next: Tab) {
    setTab(next)
    // 换标签时清掉板块筛选，否则"二手·外套 0 件"会让人以为没货
    setBoard(null)
  }

  return (
    <div className="pb-6">
      <PageHeader
        title="商城"
        desc={TAB_HINT[tab]}
        back={false}
        right={
          <button
            onClick={() => navigate('/trades')}
            className="relative grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
            aria-label="交易记录"
          >
            <Receipt size={16} />
            {activeTrades > 0 && (
              <span className="absolute -right-1 -top-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-danger px-0.5 text-[8px] font-medium text-white">
                {activeTrades}
              </span>
            )}
          </button>
        }
      />

      <div className="px-4">
        {/* xxxlm 交付的二手集市/发布页入口。商城三标签与重排布局保持原样 */}
        <div className="mb-2.5 flex items-center gap-2">
          <Link
            to="/market"
            className="flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[11px] text-muted shadow-card"
          >
            逛二手集市 <ChevronRight size={11} />
          </Link>
          <Link
            to="/market/publish"
            className="flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[11px] text-muted shadow-card"
          >
            发布闲置 <ChevronRight size={11} />
          </Link>
        </div>
        {/* ---- 一层三个标签，拍平了 ---- */}
        <div className="flex gap-1 rounded-[20px] bg-ink/[0.055] p-1.5">
          {(['new', 'used', 'sell'] as const).map((t) => {
            const on = tab === t
            const n = t === 'new' ? newFeed.length : t === 'used' ? usedFeed.length : listed.length
            const Icon = t === 'new' ? ShoppingBag : t === 'used' ? Recycle : Tag
            return (
              <button
                key={t}
                onClick={() => switchTab(t)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-[15px] py-2.5 transition-all',
                  on ? 'bg-surface text-ink shadow-card' : 'text-muted',
                )}
              >
                <Icon size={14} strokeWidth={on ? 2.1 : 1.7} />
                <span className={cn('text-[13px] tracking-tight', on && 'font-semibold')}>
                  {TAB_LABEL[t]}
                </span>
                {n > 0 && (
                  <span
                    className={cn(
                      'tabular text-[9.5px]',
                      on ? 'text-accent' : 'text-faint/80',
                    )}
                  >
                    {n}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* ================= 一手 ================= */}
      {tab === 'new' && (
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

          {board ? (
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
      )}

      {/* ================= 二手 ================= */}
      {tab === 'used' && (
        <div className="px-4">
          <CategoryBoards
            value={board}
            onChange={(k) => setBoard(board === k ? null : k)}
            counts={usedCounts}
            className="mt-3"
          />

          <div className="mt-2.5 flex items-center gap-2 rounded-2xl bg-mint-soft px-3 py-2">
            <Leaf size={13} className="shrink-0 text-mint" />
            <p className="text-[10px] leading-relaxed text-mint/90">
              每件都带原始档案，穿过几次、洗过几次都可查。
            </p>
          </div>

          <div className="mt-4">
            <SectionTitle
              title={board ? `${BOARD_LABEL[board]} · ${shownUsed.length} 件` : '二手市集'}
              desc={`${usedFeed.length} 件在售 · 平台质检 · 档案可追溯`}
              action={
                board ? (
                  <button onClick={() => setBoard(null)} className="text-[10.5px] text-accent">
                    看全部
                  </button>
                ) : undefined
              }
            />
            <div className="grid grid-cols-2 gap-3">
              {shownUsed.map((item) => (
                <Card key={item.id} padded={false} className="overflow-hidden">
                  <Link to={`/listing/${item.id}`} className="block">
                    <div className="relative flex h-[132px] items-center justify-center bg-studio/60">
                      <GarmentFlat spec={item.spec} size={92} />
                      <span
                        className={cn(
                          'absolute left-2 top-2 rounded-full px-2 py-0.5 text-[9px] font-medium',
                          item.condition === 'new' ? 'bg-mint text-white' : 'bg-white/85 text-ink',
                        )}
                      >
                        {CONDITION_LABEL[item.condition]}
                      </span>
                      {item.seller === '我' ? (
                        <span className="absolute right-2 top-2 rounded-full bg-ink px-1.5 py-0.5 text-[9px] text-white">
                          我的
                        </span>
                      ) : (
                        item.verified && (
                          <span className="absolute right-2 top-2 flex items-center gap-0.5 rounded-full bg-white/85 px-1.5 py-0.5 text-[9px] text-accent">
                            <BadgeCheck size={9} /> 已验真
                          </span>
                        )
                      )}
                    </div>
                    <div className="px-3 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[9.5px] text-faint">{item.brand}</span>
                        {item.fromArchive && (
                          <span className="flex items-center gap-0.5 text-[9px] text-accent">
                            <Package size={9} /> 档案直通
                          </span>
                        )}
                      </div>
                      <div className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">
                        {item.name}
                      </div>
                      <div className="mt-1 text-[10px] text-faint">
                        {item.size} 码 · 穿过 {item.wornCount} 次
                      </div>
                    </div>
                  </Link>
                  <div className="p-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="tabular text-[14px] font-semibold">{money(item.price)}</span>
                      <span className="tabular text-[10px] text-faint line-through">
                        {money(item.originalPrice)}
                      </span>
                    </div>
                    <div className="mt-2.5 flex gap-1.5">
                      <button
                        onClick={() => tryOn(item.spec, item.name, item.brand, item.price)}
                        className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft text-[11px] font-medium text-accent active:scale-[0.98]"
                      >
                        <Sparkles size={12} /> 试穿
                      </button>
                      <button
                        onClick={() => navigate(`/listing/${item.id}`)}
                        className="h-8 flex-1 rounded-full bg-ink text-[11px] font-medium text-white active:scale-[0.98]"
                      >
                        看橱窗
                      </button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <button
            onClick={() => switchTab('sell')}
            className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Recycle size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium">我也想卖 →</div>
              <div className="mt-0.5 text-[10.5px] text-faint">看看衣橱里哪些适合出手，档案直通免填表</div>
            </div>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>
        </div>
      )}

      {/* ================= 卖闲置 ================= */}
      {tab === 'sell' && (
        <div className="px-4">
          {/* ---- 衣橱分析（只陈述，不催卖） ---- */}
          <Card className="mt-3">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-accent" />
              <span className="text-[13px] font-semibold tracking-tight">衣橱分析</span>
              <span className="ml-auto text-[9.5px] text-faint">仅分析，不催你卖</span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { t: '在档', v: `${insight.total} 件` },
                { t: '成色好', v: `${insight.highCondition} 件` },
                { t: '参考残值', v: money(insight.potential) },
              ].map((x) => (
                <div key={x.t} className="rounded-xl bg-paper px-2.5 py-2">
                  <div className="truncate text-[13px] font-semibold tracking-tight">{x.v}</div>
                  <div className="text-[9px] text-faint">{x.t}</div>
                </div>
              ))}
            </div>

            <ul className="mt-3 space-y-1.5">
              {insight.notes.map((n, i) => (
                <li key={i} className="flex gap-2 text-[10.5px] leading-relaxed text-muted">
                  <span
                    className={cn(
                      'mt-1.5 h-1 w-1 shrink-0 rounded-full',
                      n.tone === 'warn' ? 'bg-warn' : n.tone === 'mint' ? 'bg-mint' : 'bg-faint',
                    )}
                  />
                  {n.text}
                </li>
              ))}
            </ul>

            <p className="mt-3 border-t border-line pt-2.5 text-[9.5px] leading-relaxed text-faint">
              残值按原价、年限折旧与成色估算，仅作参考，不代表必须出售。
            </p>
          </Card>

          {/* ---- 从衣橱直接选 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="从衣橱直接选"
              desc="点一件就开始挂牌，品牌尺码穿着记录自动带入"
            />
            {sellable.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
                <p className="text-[11.5px] text-faint">衣橱里没有可挂出的衣物</p>
                <Button variant="soft" size="sm" className="mt-3" onClick={() => navigate('/wardrobe/new')}>
                  去建档
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {sellable.slice(0, 9).map(({ g, est }) => (
                  <button
                    key={g.id}
                    onClick={() => navigate(`/resale/sell?mode=used&g=${g.id}`)}
                    className="rounded-2xl bg-surface p-2 text-left shadow-card active:scale-[0.98]"
                  >
                    <div className="relative flex h-[76px] items-center justify-center rounded-xl bg-studio/60">
                      <GarmentFlat spec={g.spec} size={46} />
                      <span className="absolute left-1 top-1 rounded-full bg-white/85 px-1.5 py-0.5 text-[8px] text-ink">
                        {CONDITION_LABEL[conditionFromScore(g.healthScore, g.wearCount)]}
                      </span>
                    </div>
                    <div className="mt-1.5 truncate text-[10px] font-medium">{g.name}</div>
                    <div className="text-[9px] text-faint">穿 {g.wearCount} 次</div>
                    <div className="mt-0.5 text-[10.5px] font-semibold text-mint">≈ {money(est)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ---- 没穿过的：另一条入口，不另开一屏 ---- */}
          <div className="mt-5">
            <SectionTitle title="没穿过的" desc="吊牌还在的衣服不在衣橱里，从零建一份档案" />
            <button
              onClick={() => navigate('/shop/sell-new')}
              className="flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Camera size={17} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium">全新转让 · 拍照上架</div>
                <div className="mt-0.5 text-[10.5px] leading-relaxed text-faint">
                  拍正面和吊牌 → AI 核验品牌品类 → 定价挂牌
                </div>
              </div>
              <ChevronRight size={15} className="shrink-0 text-faint" />
            </button>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[
                { t: '服务费', v: '5%' },
                { t: '预计成交', v: '7–14 天' },
                { t: '资金托管', v: '全额' },
              ].map((x) => (
                <div key={x.t} className="rounded-2xl bg-surface p-2.5 text-center shadow-card">
                  <div className="text-[12px] font-semibold tracking-tight">{x.v}</div>
                  <div className="mt-0.5 text-[9px] text-faint">{x.t}</div>
                </div>
              ))}
            </div>
          </div>

          {/* ---- 我的在售 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="我的在售"
              desc={listed.length ? `${listed.length} 件正在挂牌，点开可改橱窗` : '还没有挂售的衣物'}
            />
            {listed.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
                <p className="text-[11.5px] text-faint">从上面挑一件，30 秒挂出第一件</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {listed.slice(0, 6).map((g) => (
                  <Link
                    key={g.id}
                    to={`/listing/${g.id}`}
                    className="rounded-2xl bg-surface p-2 shadow-card active:scale-[0.98]"
                  >
                    <div className="flex h-[76px] items-center justify-center rounded-xl bg-studio/60">
                      <GarmentFlat spec={g.spec} size={46} />
                    </div>
                    <div className="mt-1.5 truncate text-[10px] font-medium">{g.name}</div>
                    <div className="text-[9px] text-faint">
                      {money(g.resalePrice ?? Math.round(g.price * 0.5))}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* ---- 长期未售出 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="长期未售出"
              desc={
                listed.length
                  ? '挂牌超过 30 天还没成交，AI 会诊断是图的问题还是价的问题'
                  : '下面是示例 · 你挂售超过 30 天的衣物会出现在这里'
              }
            />
            <div className="space-y-2">
              {dormant.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDormantOpen(d)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-surface p-2.5 text-left shadow-card active:scale-[0.99]"
                >
                  <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                    <GarmentFlat spec={d.spec} size={34} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium">{d.name}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10px] text-faint">
                      <Clock size={9} /> 已挂 {d.days} 天 · 浏览 {d.views} · 收藏 {d.favorites}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[10px] text-warn">
                      <TrendingDown size={9} />
                      {d.suggestions[0]?.title}
                    </div>
                  </div>
                  <span className="tabular shrink-0 text-[12px] font-semibold">{money(d.price)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* ---- 我的交易 ---- */}
          <button
            onClick={() => navigate('/trades')}
            className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink/[0.06] text-ink">
              <Receipt size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium">我的交易</div>
              <div className="mt-0.5 text-[10.5px] text-faint">
                {activeTrades} 笔进行中 · 查验、发货、打款全链路
              </div>
            </div>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>

          {newListed > 0 && (
            <button
              onClick={() => switchTab('new')}
              className="mt-2.5 flex w-full items-center justify-center gap-1 text-[10.5px] text-accent"
            >
              你已有 {newListed} 件全新转让在售 · 去一手看
              <ChevronRight size={11} />
            </button>
          )}
        </div>
      )}

      <div className="mt-5 px-4 text-center text-[9.5px] text-faint">
        <Store size={10} className="mr-1 inline" />
        演示数据 · 交易与商品均来自本地 mock
      </div>

      {/* ---- 长期未售出：诊断详情 ---- */}
      <Sheet
        open={!!dormantOpen}
        onClose={() => setDormantOpen(null)}
        title="挂牌诊断"
        desc={dormantOpen ? `${dormantOpen.name} · 已挂 ${dormantOpen.days} 天` : undefined}
      >
        {dormantOpen && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                { t: '浏览', v: String(dormantOpen.views) },
                { t: '收藏', v: String(dormantOpen.favorites) },
                {
                  t: '收藏率',
                  v: `${((dormantOpen.favorites / Math.max(1, dormantOpen.views)) * 100).toFixed(1)}%`,
                },
              ].map((x) => (
                <div key={x.t} className="rounded-xl bg-paper px-2.5 py-2">
                  <div className="tabular text-[14px] font-semibold">{x.v}</div>
                  <div className="text-[9px] text-faint">{x.t}</div>
                </div>
              ))}
            </div>

            {dormantOpen.suggestions.map((s, i) => (
              <div key={i} className="rounded-2xl border border-line bg-surface p-3.5">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'grid h-5 w-5 place-items-center rounded-lg text-[9px] font-medium',
                      s.kind === 'price'
                        ? 'bg-warn/15 text-warn'
                        : s.kind === 'display'
                          ? 'bg-accent-soft text-accent'
                          : 'bg-ink/[0.06] text-muted',
                    )}
                  >
                    {s.kind === 'price' ? '¥' : s.kind === 'display' ? '图' : '时'}
                  </span>
                  <span className="text-[11.5px] font-medium">{s.title}</span>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted">{s.detail}</p>
                {s.suggestedPrice && (
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-[9.5px] text-faint">现价</span>
                    <span className="tabular text-[10.5px] text-faint line-through">
                      {money(dormantOpen.price)}
                    </span>
                    <ChevronRight size={10} className="self-center text-faint" />
                    <span className="tabular text-[13px] font-semibold text-warn">
                      {money(s.suggestedPrice)}
                    </span>
                    <span className="text-[9px] text-faint">建议价</span>
                  </div>
                )}
              </div>
            ))}

            <div className="flex gap-2 pt-1">
              <Button
                variant="outline"
                size="lg"
                className="flex-1"
                onClick={() => {
                  if (dormantOpen.mine && dormantOpen.garmentId) {
                    setDormantOpen(null)
                    navigate(`/listing/${dormantOpen.garmentId}`)
                  }
                }}
                disabled={!dormantOpen.mine}
              >
                去改橱窗
              </Button>
              <Button size="lg" className="flex-1" disabled={!dormantOpen.mine}>
                一键改价
              </Button>
            </div>
            {!dormantOpen.mine && (
              <p className="text-center text-[9.5px] text-faint">
                这条是演示数据，改价与改橱窗只对自己挂售的衣物开放
              </p>
            )}
          </div>
        )}
      </Sheet>
    </div>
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
