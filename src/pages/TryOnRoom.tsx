import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  RotateCw,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { GarmentFlat } from '../components/GarmentFlat'
import {
  LAYER_ORDER,
  LAYER_SHORT,
  buildMarketRows,
  resolveWorn,
  type TryLayer,
} from '../lib/marketRows'
import { layerOf, wearSpec, type BodyParams, type Garment, type GarmentSpec } from '../types'
import { CATALOG } from '../data/catalog'
import { TRADED_GARMENT_IDS } from '../data/secondhand'
import { cn, money } from '../lib/utils'
import type { PoseName } from '../three/viewer'

/**
 * 集市 · 试穿间。
 *
 * 集市里点「试穿+」是攒货，不是立刻跳走——一次挑好几件，再一起进这个页面
 * 慢慢换着看，比一件一件跳进跳出顺手得多。所以这一页不改首页、也不依赖首页：
 * 布局照着首页的三段式（左栏挑衣服、中间 3D、右栏清单）重新做了一份。
 *
 * 左栏同时摆两拨货：**你自己衣橱里的** + **集市里刚勾的**。
 * 只给集市的货，用户没法拿「我那条牛仔裤」去配「他这件外套」，
 * 而搭配本来就是拿自己有的去试别人的——所以两拨货必须放在一起挑。
 *
 * 关键差别：集市里的衣服不是用户的，不能往衣橱里塞。
 * 直接把 spec 丢给 TwinCanvas 渲染，买完才算真的拥有——不然试一件就多一条档案。
 */

/** 试穿用的衣物，比 Garment 轻：只需要渲染要的东西 */
interface TryItem {
  id: string
  name: string
  price: number
  spec: GarmentSpec
  /** AI 写实 GLB 直链，进 3D 场景用真模型 */
  modelUrl?: string
  displayModel?: Garment['displayModel']
  /** 集市勾的 / 自己衣橱里的。决定要不要算钱、能不能买 */
  source: 'market' | 'wardrobe'
  photo?: string
}

function fitOf(spec: GarmentSpec, body: BodyParams) {
  const isBottom = layerOf(spec.category) === 'bottom'
  const diff = isBottom ? spec.waist - body.waist : spec.chest - body.chest
  if (diff < 1) return { label: '偏紧', tone: 'danger' as const }
  if (diff < 7) return { label: '贴身', tone: 'warn' as const }
  if (diff < 14) return { label: '合身', tone: 'mint' as const }
  if (diff < 22) return { label: '微宽松', tone: 'mint' as const }
  return { label: '宽松', tone: 'neutral' as const }
}

/** 同层替换、跨层保留、连衣裙顶掉上下装、外套叠穿——和首页 `pick()` 同一套规则 */
function evictSameLayer(layer: string, x: string) {
  if (layer === 'onepiece') return x === 'top' || x === 'bottom' || x === 'onepiece'
  if (layer === 'outer') return x === 'outer'
  return x === 'onepiece' || x === layer
}

export default function TryOnRoom() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const freeListings = useStore((s) => s.freeListings)
  const soldIds = useStore((s) => s.soldIds)
  const body = useStore((s) => s.body)
  const marketPick = useStore((s) => s.marketPick)
  const setMarketPick = useStore((s) => s.setMarketPick)
  const tryOnIds = useStore((s) => s.tryOnIds)

  const [spin, setSpin] = useState(false)
  const [layer, setLayer] = useState<TryLayer>('top')

  const rows = useMemo(
    () => buildMarketRows(garments, freeListings, soldIds),
    [garments, freeListings, soldIds],
  )

  /** 集市 / 商城勾的，按勾选顺序 */
  const picked = useMemo<TryItem[]>(() => {
    const out: TryItem[] = []
    for (const id of marketPick) {
      const r = rows.find((x) => x.id === id)
      if (r && r.spec) {
        out.push({
          id: r.id,
          name: r.name,
          price: r.price,
          spec: r.spec,
          modelUrl: r.modelUrl,
          displayModel: r.displayModel,
          source: 'market',
        })
        continue
      }
      /*
       * 商城的一手货不在 marketRows 里——那张表只装二手和自由发布的闲置。
       * 商城勾选也写进同一个 marketPick，所以这里回落到品牌目录。
       * 两边的 id 前缀不同（p… / m… / g_…），不会撞。
       */
      const p = CATALOG.find((c) => c.id === id)
      if (p) {
        out.push({ id: p.id, name: p.name, price: p.price, spec: p.spec, source: 'market' })
      }
    }
    return out
  }, [marketPick, rows])

  /** 自己衣橱里的（基础贴身层不算，身上本来就穿着；已经卖掉的也拿不到了） */
  const wardrobe = useMemo<TryItem[]>(
    () =>
      garments
        .filter((g) => !g.isBase && !TRADED_GARMENT_IDS.has(g.id))
        .map((g) => ({
          id: g.id,
          name: g.name,
          price: g.price,
          spec: g.spec,
          modelUrl: g.modelUrl,
          displayModel: g.displayModel,
          source: 'wardrobe' as const,
          photo: g.photos[0],
        })),
    [garments],
  )

  const byId = useMemo(() => {
    const m = new Map<string, TryItem>()
    ;[...picked, ...wardrobe].forEach((i) => m.set(i.id, i))
    return m
  }, [picked, wardrobe])

  /**
   * 身上穿的。
   *
   * 进来时先把「首页现在穿的这套」接过来，再把集市勾的叠上去——
   * 用户从家里出门穿的那身进来，接着换一件外套看效果，这才是搭配。
   * 同层冲突时集市勾的赢（那是他正在考虑的东西）。
   */
  const [wornIds, setWornIds] = useState<string[]>(() => {
    const mine = tryOnIds
      .filter((id) => wardrobe.some((w) => w.id === id))
      .map((id) => wardrobe.find((w) => w.id === id)!)
    return resolveWorn([...mine, ...picked]).map((x) => x.id)
  })

  const worn = useMemo(
    () => wornIds.map((id) => byId.get(id)).filter((x): x is TryItem => !!x),
    [wornIds, byId],
  )

  const grouped = useMemo(() => {
    const m = {} as Record<TryLayer, { market: TryItem[]; mine: TryItem[] }>
    LAYER_ORDER.forEach((l) => (m[l] = { market: [], mine: [] }))
    picked.forEach((p) => {
      const l = layerOf(p.spec.category) as TryLayer
      if (m[l]) m[l].market.push(p)
    })
    wardrobe.forEach((p) => {
      const l = layerOf(p.spec.category) as TryLayer
      if (m[l]) m[l].mine.push(p)
    })
    return m
  }, [picked, wardrobe])

  /** 要付钱的只有集市那几件，自己衣橱里的写「已有」 */
  const toBuy = worn.filter((w) => w.source === 'market')
  const total = toBuy.reduce((n, p) => n + p.price, 0)
  const fit = worn.length ? fitOf(worn[worn.length - 1].spec, body) : null

  /** 点一下穿上，再点一下脱下；同层的自动换掉 */
  function toggleWear(item: TryItem) {
    if (wornIds.includes(item.id)) {
      setWornIds((prev) => prev.filter((x) => x !== item.id))
      return
    }
    const l = layerOf(item.spec.category)
    setWornIds((prev) => [
      ...prev.filter((id) => {
        const p = byId.get(id)
        return p ? !evictSameLayer(l, layerOf(p.spec.category)) : true
      }),
      item.id,
    ])
  }

  function buy() {
    if (!toBuy.length) return
    // 直接购买不走购物车：身上这几件就结这几件，买完才进衣橱
    navigate(`/checkout?buy=${toBuy.map((p) => p.id).join(',')}`)
  }

  function clearPicks() {
    setMarketPick([])
    const marketIds = picked.map((p) => p.id)
    setWornIds((prev) => prev.filter((id) => !marketIds.includes(id)))
  }

  const rail = grouped[layer]
  const railEmpty = rail.market.length === 0 && rail.mine.length === 0

  /* 两边都空：既没勾商城/集市的，衣橱里也没有可试的 */
  if (!picked.length && !wardrobe.length) {
    return (
      <div className="pb-10">
        <RoomHeader onBack={() => navigate(-1)} count={0} hasWardrobe={false} />
        <div className="mt-16 px-8 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-accent-soft text-accent">
            <Sparkles size={26} />
          </div>
          <div className="mt-4 text-[14px] font-medium">还没有可试的衣服</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            先去衣橱建一件，或者到商城、集市点卡片上的「试穿+」挑几件。
          </p>
          <div className="mt-5 flex gap-2">
            <button
              onClick={() => navigate('/wardrobe')}
              className="flex-1 rounded-full bg-ink px-4 py-2.5 text-[12.5px] font-medium text-white active:scale-95"
            >
              去衣橱
            </button>
            <button
              onClick={() => navigate('/shop')}
              className="flex-1 rounded-full bg-accent px-4 py-2.5 text-[12.5px] font-medium text-white active:scale-95"
            >
              去商城
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="pb-6">
      <RoomHeader
        onBack={() => navigate(-1)}
        count={picked.length}
        hasWardrobe={wardrobe.length > 0}
      />

      <div className="stage relative mt-1 h-[540px] overflow-hidden">
        <div className="stage-watermark">TWIN</div>

        <div className="pointer-events-none absolute inset-x-0 bottom-[70px] z-[5] flex justify-center">
          <div className="h-[18px] w-[158px] rounded-[50%] bg-white/90 shadow-[0_14px_28px_-10px_rgba(108,92,231,0.38)]" />
        </div>

        <TwinCanvas
          body={body}
          garments={worn.map((w) => wearSpec(w))}
          pose={'a' as PoseName}
          autoRotate={spin}
          zoom={1.3}
          className="canvas-host relative z-10"
        />

        {/* ---- 左栏：衣橱 + 集市，按层混着挑 ---- */}
        <div className="absolute bottom-[58px] left-2.5 top-[36px] z-20 flex w-[82px] flex-col">
          <div className="mb-1.5 flex flex-col gap-1 rounded-2xl bg-white/72 p-1 backdrop-blur-md">
            {LAYER_ORDER.map((l) => {
              const n = grouped[l].market.length + grouped[l].mine.length
              return (
                <button
                  key={l}
                  onClick={() => setLayer(l)}
                  className={cn(
                    'relative h-[24px] rounded-xl text-[9.5px] leading-none transition-colors',
                    layer === l
                      ? 'bg-ink font-medium text-white'
                      : 'bg-ink/[0.045] text-muted active:bg-ink/10',
                  )}
                >
                  {LAYER_SHORT[l]}
                  {n > 0 && (
                    <span
                      className={cn(
                        'absolute right-1.5 top-1/2 h-1 w-1 -translate-y-1/2 rounded-full',
                        layer === l ? 'bg-white' : 'bg-accent',
                      )}
                    />
                  )}
                </button>
              )
            })}
          </div>

          <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,#000_90%,transparent)]">
            {railEmpty && (
              <div className="rounded-xl bg-white/62 px-1.5 py-2.5 text-center text-[9.5px] leading-tight text-faint">
                这一层还没有
                <br />
                可试的衣服
              </div>
            )}

            {rail.market.length > 0 && (
              <>
                <RailLabel icon={<Store size={7} />}>勾选</RailLabel>
                {rail.market.map((p) => (
                  <RailCard
                    key={p.id}
                    item={p}
                    on={wornIds.includes(p.id)}
                    onClick={() => toggleWear(p)}
                  />
                ))}
              </>
            )}

            {rail.mine.length > 0 && (
              <>
                <RailLabel>我的</RailLabel>
                {rail.mine.map((p) => (
                  <RailCard
                    key={p.id}
                    item={p}
                    on={wornIds.includes(p.id)}
                    onClick={() => toggleWear(p)}
                  />
                ))}
              </>
            )}
          </div>

          <button
            onClick={() => navigate('/circle?tab=market')}
            className="mt-1.5 flex h-8 w-full shrink-0 items-center justify-center gap-0.5 rounded-xl border border-dashed border-line bg-white/60 text-[9px] text-faint"
          >
            再挑几件
          </button>
        </div>

        {/* ---- 右栏：你选的（= 现在穿在身上的） ---- */}
        <div className="absolute right-2.5 top-[36px] z-20 w-[126px]">
          <div className="rounded-2xl bg-white/88 p-2 shadow-card backdrop-blur-xl">
            <div className="flex items-baseline justify-between">
              <span className="text-[9px] text-faint">身上</span>
              <span className="tabular text-[9px] text-faint">{worn.length} 件</span>
            </div>

            <div className="no-scrollbar mt-1 max-h-[232px] space-y-1 overflow-y-auto">
              {worn.length === 0 && (
                <div className="rounded-lg bg-studio/50 py-3 text-center text-[9.5px] leading-tight text-faint">
                  左边点一件穿上
                </div>
              )}
              {worn.map((p) => (
                <button
                  key={p.id}
                  onClick={() => toggleWear(p)}
                  className="flex w-full items-center gap-1.5 rounded-lg bg-accent-soft p-1 text-left transition-colors"
                >
                  <span className="relative flex h-9 w-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-studio/70">
                    {p.photo ? (
                      <img src={p.photo} alt={p.name} className="h-full w-full object-cover" />
                    ) : (
                      <GarmentFlat spec={p.spec} size={24} />
                    )}
                    <span className="absolute right-0 top-0 grid h-3 w-3 place-items-center rounded-bl-md rounded-tr-md bg-accent text-white">
                      <Check size={7} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[9px] leading-[1.15] text-ink/85">
                      {p.name}
                    </span>
                    <span
                      className={cn(
                        'tabular mt-0.5 block text-[9px] leading-tight',
                        p.source === 'wardrobe' ? 'text-mint' : 'text-faint',
                      )}
                    >
                      {p.source === 'wardrobe' ? '已有' : money(p.price)}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-1.5 flex items-center justify-between border-t border-line/70 pt-1.5">
              <span className="text-[9px] text-faint">要买的</span>
              <span className="tabular text-[12px] font-semibold text-accent">{money(total)}</span>
            </div>
          </div>

          {picked.length > 0 && (
            <button
              onClick={clearPicks}
              className="mt-1.5 flex h-7 w-full items-center justify-center gap-1 rounded-full bg-white/84 text-[9.5px] font-medium text-muted shadow-card backdrop-blur-xl active:scale-95"
            >
              <Trash2 size={10} /> 清空重选
            </button>
          )}
        </div>

        {/* ---- 右上角旋转 ---- */}
        <button
          onClick={() => setSpin((v) => !v)}
          aria-label="自动旋转"
          className={cn(
            'absolute right-2.5 top-1.5 z-30 grid h-8 w-8 place-items-center rounded-full shadow-card transition-colors',
            spin ? 'bg-ink text-white' : 'bg-white/90 text-ink',
          )}
        >
          <RotateCw size={14} className={spin ? 'animate-[spin_6s_linear_infinite]' : ''} />
        </button>

        {/* ---- 合身角标 ---- */}
        <div className="absolute bottom-2.5 left-2.5 z-30">
          <div className="rounded-full bg-white/90 px-2.5 py-1 text-[9.5px] shadow-card backdrop-blur-md">
            <span className="text-faint">上身 </span>
            <span className="font-medium text-ink">{worn.length} 件</span>
            {fit && (
              <>
                <span className="mx-1 text-line">·</span>
                <span
                  className={cn(
                    'font-medium',
                    fit.tone === 'danger'
                      ? 'text-danger'
                      : fit.tone === 'warn'
                        ? 'text-warn'
                        : fit.tone === 'mint'
                          ? 'text-mint'
                          : 'text-muted',
                  )}
                >
                  {fit.label}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ---- 底部：去购买 ---- */}
      <div className="mt-3 px-4">
        <button
          onClick={buy}
          disabled={!toBuy.length}
          className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-medium text-white shadow-pill active:scale-[0.985] disabled:bg-ink/15 disabled:text-faint disabled:shadow-none"
        >
          <ShoppingBag size={15} />
          {toBuy.length ? `去购买 · ${toBuy.length} 件 ${money(total)}` : '身上没有要买的'}
        </button>
        <p className="mt-2 text-center text-[10px] leading-relaxed text-faint">
          试穿效果由孪生模型实时渲染，不是实拍。只有勾选的、还没买的要付钱，自己衣橱里的直接穿。
        </p>
      </div>

      {/* ---- 三句话说明这个板块怎么用 ---- */}
      <section className="mt-5 px-4">
        <div className="rounded-2xl bg-surface p-3.5 shadow-card">
          <div className="text-[11.5px] font-medium">试穿间怎么用</div>
          <ul className="mt-2 space-y-2">
            {[
              ['挑', '左栏是你衣橱和集市里勾的，上面四个标签按穿着层次分开'],
              ['换', '点一下穿上，再点一下脱下；同层的会自动换掉，不用先脱'],
              ['买', '满意了直接去购买。自己衣橱里的不用付钱，只结还没买的那几件'],
            ].map(([k, v]) => (
              <li key={k} className="flex gap-2.5">
                <span className="mt-px grid h-4 w-4 shrink-0 place-items-center rounded-md bg-accent-soft text-[9px] font-medium text-accent">
                  {k}
                </span>
                <span className="text-[10.5px] leading-relaxed text-muted">{v}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function RoomHeader({
  onBack,
  count,
  hasWardrobe,
}: {
  onBack: () => void
  count: number
  hasWardrobe: boolean
}) {
  const sub = count
    ? `试穿清单 ${count} 件${hasWardrobe ? ' · 也能混搭自己的衣服' : ''}`
    : hasWardrobe
      ? '左边是你衣橱里的，点一件就能上身'
      : '先去商城或集市挑几件，或者回衣橱看看'
  return (
    <header className="flex items-center gap-3 px-4 pt-4">
      <button
        onClick={onBack}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95"
        aria-label="返回"
      >
        <ArrowLeft size={17} />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="text-[17px] font-semibold tracking-tight">试穿间</h1>
        <p className="mt-0.5 truncate text-[10.5px] text-faint">{sub}</p>
      </div>
    </header>
  )
}

function RailLabel({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 px-1 pt-0.5 text-[9px] text-faint">
      {icon}
      {children}
    </div>
  )
}

function RailCard({
  item,
  on,
  onClick,
}: {
  item: TryItem
  on: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'relative w-full shrink-0 rounded-xl p-1 text-left transition-all',
        on ? 'bg-white ring-2 ring-accent' : 'bg-white/62',
      )}
    >
      <div className="flex h-[52px] items-center justify-center overflow-hidden rounded-lg bg-studio/60">
        {item.photo ? (
          <img src={item.photo} alt={item.name} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <GarmentFlat spec={item.spec} size={38} />
        )}
      </div>
      <div className="mt-0.5 truncate px-0.5 text-[9px] leading-tight text-ink/80">{item.name}</div>
      {item.source === 'market' && (
        <div className="tabular px-0.5 text-[9px] leading-tight text-faint">{money(item.price)}</div>
      )}
      {on && (
        <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-accent text-white">
          <Check size={8} />
        </span>
      )}
    </button>
  )
}
