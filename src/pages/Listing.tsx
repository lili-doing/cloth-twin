import { useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronRight,
  Heart,
  Leaf,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Truck,
  Undo2,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CoverPicker } from '../components/CoverPicker'
import { GarmentFlat } from '../components/GarmentFlat'
import { TwinCanvas } from '../components/TwinCanvas'
import { Badge, Button, Card, Empty, Sheet } from '../components/ui'
import { CATALOG } from '../data/catalog'
import { CATEGORY_BASE, WASH_METHOD_META, methodAvailable, recommendedMethod } from '../data/care'
import { CONDITION_LABEL, SECONDHAND, conditionFromScore } from '../data/secondhand'
import type { FreeListing } from '../data/freeListings'
import {
  CATEGORY_LABEL,
  DISPLAY_VIEW_LABEL,
  MATERIAL_LABEL,
  PATTERN_LABEL,
  layerOf,
  wearSpec,
  type DisplayView,
  type Garment,
  type GarmentDisplay,
  type GarmentSpec,
} from '../types'
import { cn, money } from '../lib/utils'

/* ------------------------------------------------------------------ */
/* 把三种来源（我的挂售 / 市集二手 / 品牌一手）统一成一份橱窗数据        */
/* ------------------------------------------------------------------ */

interface Showcase {
  kind: 'mine' | 'market' | 'brand'
  id: string
  name: string
  brand: string
  spec: GarmentSpec
  price: number
  originalPrice?: number
  size: string
  condition?: string
  wornCount?: number
  verified?: boolean
  seller?: string
  city?: string
  headline?: string
  blurb?: string
  savedCarbon?: number
  cover: DisplayView
  views: DisplayView[]
  /** 卖家上传的实拍封面 */
  photo?: string
  garment?: Garment
}

const DEFAULT_VIEWS: DisplayView[] = ['flat', 'onbody', 'detail']

function resolveShowcase(
  id: string | undefined,
  garments: Garment[],
  /** 集市里已售出的孤品：卖掉之后详情页就不该再卖一遍 */
  soldIds: string[] = [],
): Showcase | null {
  if (!id) return null

  // 1) 我自己挂售的。
  //    必须同时满足「在衣橱里」和「正在挂售」——买回来的衣服 id 会进衣橱，
  //    但它不是我的橱窗，点进来还得看到集市那一套买卖界面。
  const mine = garments.find((g) => g.id === id && g.listedForResale)
  if (mine) {
    return {
      kind: 'mine',
      id: mine.id,
      name: mine.name,
      brand: mine.brand,
      spec: mine.spec,
      price: mine.resalePrice ?? Math.round(mine.price * 0.5),
      originalPrice: mine.price,
      size: mine.sizeLabel,
      condition: CONDITION_LABEL[conditionFromScore(mine.healthScore, mine.wearCount)],
      wornCount: mine.wearCount,
      verified: true,
      seller: '我',
      city: '上海',
      headline: mine.display?.headline,
      cover: mine.display?.cover ?? 'flat',
      views: mine.display?.views ?? DEFAULT_VIEWS,
      photo: mine.display?.photo,
      garment: mine,
    }
  }

  // 2) 市集里的二手
  const market = SECONDHAND.find((x) => x.id === id && !soldIds.includes(x.id))
  if (market) {
    return {
      kind: 'market',
      id: market.id,
      name: market.name,
      brand: market.brand,
      spec: market.spec,
      price: market.price,
      originalPrice: market.originalPrice,
      size: market.size,
      condition: CONDITION_LABEL[market.condition],
      wornCount: market.wornCount,
      verified: market.verified,
      seller: market.seller,
      city: market.city,
      savedCarbon: market.savedCarbon,
      cover: 'flat',
      views: DEFAULT_VIEWS,
    }
  }

  // 3) 品牌一手
  const product = CATALOG.find((p) => p.id === id)
  if (product) {
    return {
      kind: 'brand',
      id: product.id,
      name: product.name,
      brand: product.brand,
      spec: product.spec,
      price: product.price,
      size: 'M',
      blurb: product.blurb,
      photo: product.photo,
      cover: 'flat',
      views: DEFAULT_VIEWS,
    }
  }

  return null
}

/* ------------------------------------------------------------------ */

/**
 * 自由发布的闲置详情。
 *
 * 这类商品没有 spec，走不了 3D 橱窗那套展示，所以单独一页：
 * 一张占位大图 + 标题价格描述 + 一句「没有档案、不能试穿」的实话。
 * 不做假 3D，也不假装能试穿——那才是骗人。
 */
function FreeListingDetail({ item }: { item: FreeListing }) {
  const navigate = useNavigate()
  const [chatOpen, setChatOpen] = useState(false)

  const target: BuyTarget = {
    id: item.id,
    name: item.title,
    brand: '',
    price: item.price,
    glyph: item.glyph,
    tone: item.tone,
    tryable: false,
    seller: item.seller,
    city: item.city,
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      <div className="flex items-center gap-3 px-4 pt-3">
        <button
          onClick={() => navigate('/circle?tab=market')}
          className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
          aria-label="返回集市"
        >
          <ArrowLeft size={18} />
        </button>
        <span className="text-[13px] font-medium">闲置详情</span>
      </div>

      <div
        className="mx-4 mt-3 flex aspect-[4/3] items-center justify-center rounded-3xl"
        style={{ background: item.tone }}
      >
        <span className="text-[84px]" style={{ filter: 'saturate(0.9)' }}>
          {item.glyph}
        </span>
      </div>

      <div className="px-4 pt-4">
        <div className="flex items-baseline gap-2">
          <span className="tabular text-[24px] font-semibold text-accent">{money(item.price)}</span>
          {item.originalPrice && (
            <span className="tabular text-[12px] text-faint line-through">
              {money(item.originalPrice)}
            </span>
          )}
        </div>
        <h1 className="mt-1.5 text-[16px] font-semibold leading-snug">{item.title}</h1>
        <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-faint">
          <span>{item.seller}</span>
          <span>·</span>
          <span>{item.city}</span>
          <span>·</span>
          <span>{item.wants} 人想要</span>
        </div>

        <div className="mt-4 rounded-2xl bg-surface p-4 shadow-card">
          <p className="text-[12px] leading-relaxed text-muted">{item.desc}</p>
        </div>

        <div className="mt-3 rounded-2xl bg-ink/[0.04] px-3.5 py-2.5">
          <p className="text-[10.5px] leading-relaxed text-faint">
            这件是自由发布的闲置，没有数字档案，也不能试穿。买之前想确认细节，点左下角跟卖家聊两句。
          </p>
        </div>
      </div>

      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <MarketActionBar target={target} onChat={() => setChatOpen(true)} />
      </div>

      <SellerChatSheet open={chatOpen} onClose={() => setChatOpen(false)} target={target} />
    </div>
  )
}

/* ------------------------------------------------------------------ */

export default function Listing() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const garments = useStore((s) => s.garments)
  const freeListings = useStore((s) => s.freeListings)
  const soldIds = useStore((s) => s.soldIds)
  const body = useStore((s) => s.body)
  const updateGarment = useStore((s) => s.updateGarment)
  const sizeProfile = useStore((s) => s.sizeProfile)

  const item = useMemo(
    () => resolveShowcase(id, garments, soldIds),
    [id, garments, soldIds],
  )
  /** 自由发布的闲置没有档案，走单独一页 */
  const freeItem = freeListings.find((f) => f.id === id) ?? null
  const [view, setView] = useState<DisplayView | null>(null)
  const [editing, setEditing] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)

  if (freeItem) return <FreeListingDetail item={freeItem} />

  if (!item) {
    // 集市里确实存在、只是被买走了 → 说「卖掉了」；压根没这个 id → 说「不存在」
    const sold = SECONDHAND.some((x) => x.id === id)
    return (
      <div className="px-4 pt-10">
        <Empty
          title={sold ? '这件商品已经卖掉了' : '这件商品不存在'}
          desc={
            sold
              ? '集市里的衣服一件只有一件，卖掉就下架了。去看看别的。'
              : '可能链接失效了，或者卖家已经撤下。'
          }
          action={<Button size="sm" onClick={() => navigate('/shop')}>回商城</Button>}
        />
      </div>
    )
  }

  const active = view ?? item.cover
  const isOwner = item.kind === 'mine'

  /**
   * 这件以后怎么洗。
   *
   * 普通电商到「加入购物车」就结束了，衣服买回家怎么养全靠用户自己猜。
   * 这里的面料是结构化的，洗护工艺表也是现成的——顺手把结论告诉用户，
   * 羊毛不能机洗、真丝只能干洗，这种事在付款前说比洗坏了再扯皮有用。
   */
  const washMethod = recommendedMethod(item.spec.material)
  const washMeta = WASH_METHOD_META[washMethod]
  const washPrice = Math.round(CATEGORY_BASE[item.spec.category] * washMeta.factor)
  const washWarning = methodAvailable(item.spec.material, 'machine').reason

  /** 集市/商城的商品都走同一套底栏，只是「我的橱窗」不卖给自己 */
  const buyTarget: BuyTarget = {
    id: item.id,
    name: item.name,
    brand: item.brand,
    price: item.price,
    spec: item.spec,
    /*
     * 品牌一手货也能试穿。
     *
     * 原来这里写的是 `item.kind !== 'brand'`——但商城卡片上就有试穿按钮，
     * 详情页的「上身」视图也在用孪生模型实时渲染，说它不能试穿是自相矛盾的。
     * 只有自由发布的杂货（没有 spec、走不到 3D）才真的不能试。
     */
    tryable: true,
    seller: item.seller ?? '品牌官方旗舰店',
    city: item.city,
  }

  /**
   * 返回上一级。
   *
   * 正常情况下走浏览器历史——集市那一栏已经写进 URL 了，退回去还是集市。
   * 但直接粘链接进来时 history 里没有上一页，navigate(-1) 会把人甩出应用，
   * 所以按商品来源给一个确定的上一级：一手回商城，二手回集市。
   */
  const parentPath = item.kind === 'brand' ? '/shop' : '/circle?tab=market'
  const goBack = () => {
    if (location.key !== 'default') navigate(-1)
    else navigate(parentPath)
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      {/* ---- 顶部悬浮操作 ---- */}
      <div className="pointer-events-none sticky top-0 z-20 flex items-center justify-between px-4 pt-4">
        <button
          onClick={goBack}
          className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-white/85 text-ink shadow-card backdrop-blur-md"
          aria-label="返回"
        >
          <ArrowLeft size={17} />
        </button>
        <div className="pointer-events-auto flex gap-2">
          {isOwner && (
            <button
              onClick={() => setEditing(true)}
              className="flex items-center gap-1 rounded-full bg-white/85 px-3 py-2 text-[11.5px] font-medium text-ink shadow-card backdrop-blur-md"
            >
              <Pencil size={12} /> 编辑展示
            </button>
          )}
          <button className="grid h-9 w-9 place-items-center rounded-full bg-white/85 text-ink shadow-card backdrop-blur-md">
            <Share2 size={15} />
          </button>
        </div>
      </div>

      {/* ---- 展示区 ---- */}
      <div className="relative -mt-14">
        <div className="relative h-[390px] overflow-hidden bg-gradient-to-b from-studio to-paper">
          {active === 'photo' && item.photo && (
            <div className="h-full w-full">
              <img src={item.photo} alt={item.name} className="h-full w-full object-cover" />
            </div>
          )}

          {active === 'flat' && (
            <div className="flex h-full items-center justify-center">
              {item.photo ? (
                <img
                  src={item.photo}
                  alt={item.name}
                  className="h-full w-full object-contain"
                />
              ) : (
                <GarmentFlat spec={item.spec} size={210} />
              )}
            </div>
          )}

          {active === 'onbody' && (
            <div className="stage relative h-full">
              <div className="stage-watermark">TWIN</div>
              <TwinCanvas
                body={body}
                garments={[item.garment ? wearSpec(item.garment) : item.spec]}
                pose="a"
                autoRotate
                zoom={1.15}
                className="canvas-host relative z-10"
              />
              <div className="pointer-events-none absolute inset-x-4 bottom-3 z-20 flex justify-center">
                <span className="rounded-full bg-white/70 px-2.5 py-1 text-[9.5px] text-ink backdrop-blur-md">
                  孪生模型实时上身 · 非实拍
                </span>
              </div>
            </div>
          )}

          {active === 'detail' && (
            <div className="relative h-full overflow-hidden">
              {/* 放大并裁到领口/门襟，和平铺图区分开——不然三个视图长得一样 */}
              <div className="absolute inset-x-0 -top-10 flex justify-center">
                <GarmentFlat spec={item.spec} size={560} />
              </div>
              <div className="pointer-events-none absolute inset-x-4 top-20 flex flex-col items-start gap-1.5">
                {[
                  ['面料', MATERIAL_LABEL[item.spec.material]],
                  ['图案', PATTERN_LABEL[item.spec.pattern]],
                  ['衣长', `${item.spec.length} cm`],
                  ['胸围', `${item.spec.chest} cm`],
                ].map(([k, v]) => (
                  <span
                    key={k}
                    className="w-fit rounded-full bg-white/80 px-2.5 py-1 text-[9.5px] text-ink backdrop-blur-md"
                  >
                    {k} · {v}
                  </span>
                ))}
              </div>
            </div>
          )}

          {item.condition && (
            <span className="absolute left-4 bottom-4 rounded-full bg-ink px-2.5 py-1 text-[10px] font-medium text-white">
              {item.condition}
            </span>
          )}
          {item.verified && (
            <span className="absolute right-4 bottom-4 flex items-center gap-0.5 rounded-full bg-white/85 px-2 py-1 text-[9.5px] text-accent backdrop-blur-md">
              <BadgeCheck size={10} /> 平台已验真
            </span>
          )}
        </div>

        {/* 视图切换 */}
        <div className="flex justify-center gap-1.5 pt-3">
          {item.views.map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11px] transition-all',
                active === v ? 'bg-ink text-white' : 'bg-ink/[0.055] text-muted',
              )}
            >
              {/*
               * 这一页的「上身图」就是试穿：孪生模型按你的体型把这件衣服渲染出来。
               * 叫「试穿」用户才点得下去——「上身图」听着只是又一张商品图。
               */}
              {v === 'onbody' ? '试穿' : DISPLAY_VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3 px-4 pt-4">
        {/* ---- 价格与标题 ---- */}
        <div>
          <div className="flex items-end gap-2">
            <span className="tabular text-[28px] font-semibold leading-none tracking-tight">
              {money(item.price)}
            </span>
            {item.originalPrice && (
              <span className="tabular mb-1 text-[11.5px] text-faint line-through">
                {money(item.originalPrice)}
              </span>
            )}
            {item.originalPrice && (
              <span className="mb-1 rounded-full bg-danger/10 px-1.5 py-0.5 text-[9.5px] text-danger">
                省 {money(item.originalPrice - item.price)}
              </span>
            )}
          </div>
          <h1 className="mt-2 text-[16px] font-semibold leading-snug tracking-tight">{item.name}</h1>
          <p className="mt-1 text-[11.5px] text-muted">
            {item.brand} · {item.size} 码
            {/* 尺码档案对上就直接标出来，省得每次自己去比 */}
            {sizeProfile[layerOf(item.spec.category)] === item.size && (
              <span className="ml-1.5 rounded bg-mint-soft px-1 py-0.5 text-[9px] text-mint">
                你的码
              </span>
            )}
            {item.wornCount !== undefined && ` · 穿过 ${item.wornCount} 次`}
            {item.kind === 'brand' && ` · ${CATEGORY_LABEL[item.spec.category]}`}
          </p>
          {(item.headline || item.blurb) && (
            <div className="mt-2 rounded-xl bg-accent-soft px-3 py-2 text-[11.5px] leading-relaxed text-accent">
              {item.headline ?? item.blurb}
            </div>
          )}
        </div>

        {/* ---- 保障 ---- */}
        <Card>
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-mint" />
            <span className="text-[11.5px] font-medium">交易保障</span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {[
              { icon: BadgeCheck, t: '平台验真' },
              { icon: Undo2, t: '7 天可退' },
              { icon: Truck, t: '包邮寄出' },
            ].map((x) => (
              <div key={x.t} className="flex flex-col items-center gap-1 rounded-xl bg-paper py-2">
                <x.icon size={13} className="text-muted" />
                <span className="text-[9.5px] text-muted">{x.t}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* ---- 参数 ---- */}
        <Card>
          <div className="text-[11.5px] font-medium">衣物参数</div>
          <div className="mt-2.5 grid grid-cols-2 gap-y-2">
            {[
              ['品类', CATEGORY_LABEL[item.spec.category]],
              ['面料', MATERIAL_LABEL[item.spec.material]],
              ['图案', PATTERN_LABEL[item.spec.pattern]],
              ['衣长', `${item.spec.length} cm`],
              ['胸围', `${item.spec.chest} cm`],
              ['肩宽', `${item.spec.shoulder} cm`],
              ['袖长', `${item.spec.sleeve} cm`],
              ['松量', `${item.spec.ease} cm`],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between pr-2">
                <span className="text-[10.5px] text-faint">{k}</span>
                <span className="text-[10.5px]">{v}</span>
              </div>
            ))}
          </div>

          {/* 参数下面接一行洗护。买之前先知道这件难不难养，比买回去洗坏了再问强 */}
          <div className="mt-3 border-t border-line pt-2.5">
            <button
              onClick={() =>
                navigate(
                  `/care?from=listing&n=${encodeURIComponent(item.name)}&m=${item.spec.material}&c=${item.spec.category}`,
                )
              }
              className="flex w-full items-center gap-1.5 text-left"
            >
              <span className="text-[10.5px] text-faint">以后怎么洗</span>
              <span className="ml-auto text-[10.5px] text-accent">
                {washMeta.label} · 约 {money(washPrice)}
              </span>
              <ChevronRight size={11} className="shrink-0 text-accent/60" />
            </button>
            {washWarning && (
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-warn">{washWarning}</p>
            )}
          </div>
        </Card>

        {/* ---- 瑕疵 / 减碳 ---- */}
        {item.garment && item.garment.issues.length > 0 && (
          <Card>
            <div className="text-[11.5px] font-medium">瑕疵说明</div>
            <ul className="mt-2 space-y-1">
              {item.garment.issues.map((i) => (
                <li key={i.id} className="flex gap-2 text-[10.5px] leading-relaxed text-muted">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-warn" />
                  {i.note}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {item.savedCarbon !== undefined && (
          <Card className="bg-mint-soft">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-mint">
              <Leaf size={12} /> 这件衣服已经少排 {item.savedCarbon} kg 碳
            </div>
            <p className="mt-1 text-[10.5px] leading-relaxed text-mint/85">
              买二手不是将就，是让一件好衣服多穿几年。
            </p>
          </Card>
        )}

        {/* ---- 卖家 ---- */}
        <Card>
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-studio text-[13px] font-medium text-muted">
              {(item.seller ?? '品')[0]}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium">
                {item.seller ?? '品牌官方旗舰店'}
              </div>
              <div className="flex items-center gap-1 text-[10px] text-faint">
                <MapPin size={9} /> {item.city ?? '官方直发'}
              </div>
            </div>
            <ChevronRight size={14} className="text-faint" />
          </div>
        </Card>

        {isOwner && (
          <div className="rounded-2xl bg-studio/70 px-4 py-3 text-[10.5px] leading-relaxed text-muted">
            <strong className="font-medium text-ink">这是你的橱窗。</strong>
            卖不动的时候，先试着换封面或补一张上身图，往往比直接降价有效。
          </div>
        )}
      </div>

      {/* ---- 底部操作栏 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        {isOwner ? (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="lg"
              className="flex-1"
              icon={<Pencil size={14} />}
              onClick={() => setEditing(true)}
            >
              编辑展示
            </Button>
            <Button
              size="lg"
              className="flex-1"
              icon={<Package size={14} />}
              onClick={() => navigate('/deals?tab=trades')}
            >
              看交易
            </Button>
          </div>
        ) : (
          <MarketActionBar target={buyTarget} onChat={() => setChatOpen(true)} />
        )}
      </div>

      <SellerChatSheet open={chatOpen} onClose={() => setChatOpen(false)} target={buyTarget} />

      {/* ---- 编辑展示 ---- */}
      {item.garment && (
        <EditDisplaySheet
          open={editing}
          onClose={() => setEditing(false)}
          garment={item.garment}
          onSave={(d) => {
            updateGarment(item.garment!.id, { display: d })
            setEditing(false)
            setView(null)
          }}
        />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 集市商品的通用操作栏：左下收藏 / 聊天，右下加购 / 购买                */
/* ------------------------------------------------------------------ */

/** 一件能买的东西。有档案的带 spec，杂货只有占位图 */
interface BuyTarget {
  id: string
  name: string
  brand: string
  price: number
  spec?: GarmentSpec
  glyph?: string
  tone?: string
  tryable: boolean
  seller: string
  city?: string
}

/**
 * 电商式底栏。
 *
 * 和闲鱼不一样：闲鱼只有「我想要」，谈价、改价、约面交全靠聊天；
 * 这里衣服带档案、平台托管，所以能直接加购和下单——聊天退到左下角，
 * 只用来问细节（尺码偏不偏、有没有瑕疵），不再承担交易。
 */
function MarketActionBar({ target, onChat }: { target: BuyTarget; onChat: () => void }) {
  const navigate = useNavigate()
  const addToCart = useStore((s) => s.addToCart)
  /*
   * 收藏原来是个本地 useState——刷新就没了，换个商品再回来也没了。
   * 现在进 store 持久化，列表页的「心愿单」筛选读的是同一份。
   *
   * 分两本账：商城的一手货（CATALOG 里的 p1/p2…）记 shopFavorites，
   * 集市的二手记 favorites。合成一本的话，商城收藏会算进集市的
   * 「心愿单（N）」，但集市列表筛不出那件商品，数字和列表对不上。
   * 判断口径和下面 add() 里的 unique 一致，都用 CATALOG 认一手货。
   */
  const isCatalogItem = CATALOG.some((p) => p.id === target.id)
  const favorites = useStore((s) => (isCatalogItem ? s.shopFavorites : s.favorites))
  const toggleFavorite = useStore((s) =>
    isCatalogItem ? s.toggleShopFavorite : s.toggleFavorite,
  )
  const liked = favorites.includes(target.id)
  const [added, setAdded] = useState(false)

  function add() {
    addToCart({
      id: target.id,
      name: target.name,
      brand: target.brand,
      price: target.price,
      spec: target.spec,
      glyph: target.glyph,
      tone: target.tone,
      tryable: target.tryable,
      // 集市里的二手一件只有一件，只有品牌一手货（CATALOG 里有的）才谈得上买多件
      unique: !CATALOG.some((p) => p.id === target.id),
    })
    setAdded(true)
    window.setTimeout(() => setAdded(false), 1500)
  }

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => toggleFavorite(target.id)}
        aria-label={liked ? '取消收藏' : '收藏'}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink/[0.055] active:scale-95"
      >
        <Heart size={17} className={liked ? 'fill-danger text-danger' : 'text-muted'} />
      </button>
      <button
        onClick={onChat}
        aria-label="和卖家聊天"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink/[0.055] active:scale-95"
      >
        <MessageCircle size={17} className="text-muted" />
      </button>

      <button
        onClick={add}
        className={cn(
          'flex h-11 flex-1 items-center justify-center gap-1 rounded-full border text-[12.5px] font-medium transition-colors active:scale-[0.98]',
          added
            ? 'border-mint bg-mint-soft text-mint'
            : 'border-accent/40 bg-accent-soft text-accent',
        )}
      >
        {added ? (
          <>
            <Check size={13} /> 已加入
          </>
        ) : (
          <>
            <ShoppingCart size={13} /> 加购物车
          </>
        )}
      </button>

      <button
        onClick={() => navigate(`/checkout?buy=${target.id}`)}
        className="flex h-11 flex-1 items-center justify-center gap-1 rounded-full bg-accent text-[12.5px] font-medium text-white active:scale-[0.98]"
      >
        <ShoppingBag size={13} /> 立即购买
      </button>
    </div>
  )
}

/** 和卖家聊两句。真实项目里接 IM，这里只做最小闭环：能发、有回 */
function SellerChatSheet({
  open,
  onClose,
  target,
}: {
  open: boolean
  onClose: () => void
  target: BuyTarget
}) {
  const [msgs, setMsgs] = useState<{ me: boolean; text: string }[]>([
    { me: false, text: `你好，${target.name} 还在的，有什么想问的直接说。` },
  ])
  const [typed, setTyped] = useState('')

  function send() {
    const t = typed.trim()
    if (!t) return
    setTyped('')
    setMsgs((prev) => [...prev, { me: true, text: t }])
    window.setTimeout(() => {
      setMsgs((prev) => [
        ...prev,
        {
          me: false,
          text: target.tryable
            ? '尺码表在商品页里，拿不准的话你先点「试穿+」上身看看，比问我准。'
            : '这件没有数字档案，我拍几张细节图发你吧。',
        },
      ])
    }, 700)
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={target.seller}
      desc={`${target.city ?? '本校'} · 正在聊「${target.name}」`}
    >
      <div>
        <div className="no-scrollbar max-h-[44vh] space-y-2.5 overflow-y-auto pb-1">
          {msgs.map((m, i) => (
            <div key={i} className={cn('flex', m.me ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[76%] rounded-2xl px-3.5 py-2 text-[12px] leading-relaxed',
                  m.me ? 'rounded-br-md bg-ink text-white' : 'rounded-bl-md bg-studio text-ink/88',
                )}
              >
                {m.text}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="问问尺码、瑕疵、能不能面交…"
            className="h-11 flex-1 rounded-full border border-line bg-paper px-4 text-[12.5px] outline-none placeholder:text-faint focus:border-accent/50"
          />
          <button
            onClick={send}
            aria-label="发送"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-white active:scale-95"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </Sheet>
  )
}

/* ------------------------------------------------------------------ */
/* 编辑展示                                                            */
/* ------------------------------------------------------------------ */

const ALL_VIEWS: DisplayView[] = ['flat', 'onbody', 'detail']

function EditDisplaySheet({
  open,
  onClose,
  garment,
  onSave,
}: {
  open: boolean
  onClose: () => void
  garment: Garment
  onSave: (d: GarmentDisplay) => void
}) {
  const init: GarmentDisplay = garment.display ?? { cover: 'flat', views: DEFAULT_VIEWS, headline: '' }
  const [headline, setHeadline] = useState(init.headline ?? '')
  const [cover, setCover] = useState<DisplayView>(init.cover)
  const [views, setViews] = useState<DisplayView[]>(init.views)
  const [photo, setPhoto] = useState<string | undefined>(init.photo)

  /** 上传了实拍图就多一个可开关的视图 */
  const viewsPool: DisplayView[] = photo ? [...ALL_VIEWS, 'photo'] : ALL_VIEWS

  const toggle = (v: DisplayView) => {
    if (v === 'flat') return // 平铺图是底图，不能关
    setViews((prev) => {
      const has = prev.includes(v)
      if (has && prev.length <= 1) return prev
      const next = has ? prev.filter((x) => x !== v) : [...prev, v]
      // 关掉的视图不能还当封面
      if (has && cover === v) setCover('flat')
      return next
    })
  }

  /** 删掉实拍图时，视图与封面都要一起收拾干净 */
  const setPhotoSafe = (dataUrl: string | undefined) => {
    setPhoto(dataUrl)
    if (!dataUrl) {
      setViews((prev) => prev.filter((v) => v !== 'photo'))
      if (cover === 'photo') setCover('flat')
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="编辑橱窗"
      desc="改完立即生效。卖不动的时候，先换封面比先降价有用。"
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-[12px] font-medium">一句话卖点</div>
          <input
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            maxLength={30}
            placeholder="例如：只穿过两次，袖口无起球"
            className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[12.5px] outline-none placeholder:text-faint focus:border-accent/50"
          />
          <div className="mt-1 text-right text-[9.5px] text-faint">{headline.length} / 30</div>
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-medium">封面</div>
          <CoverPicker
            compact
            spec={garment.spec}
            cover={cover}
            onChange={(v) => {
              setCover(v)
              // 选了封面就顺带把它打开，不然会出现"封面在展示列表里找不到"
              setViews((prev) => (prev.includes(v) ? prev : [...prev, v]))
            }}
            photo={photo}
            onPhoto={setPhotoSafe}
          />
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-medium">展示哪些视图</div>
          <div className="space-y-2">
            {viewsPool.map((v) => {
              const on = views.includes(v)
              const locked = v === 'flat'
              return (
                <button
                  key={v}
                  onClick={() => toggle(v)}
                  disabled={locked}
                  className="flex w-full items-center gap-3 rounded-xl bg-paper px-3 py-2.5 text-left disabled:opacity-60"
                >
                  <div
                    className={cn(
                      'grid h-4 w-4 place-items-center rounded-[5px] border',
                      on ? 'border-mint bg-mint text-white' : 'border-line bg-surface',
                    )}
                  >
                    {on && <Check size={10} />}
                  </div>
                  <span className="flex-1 text-[11.5px]">{DISPLAY_VIEW_LABEL[v]}</span>
                  <span className="text-[9.5px] text-faint">
                    {locked
                      ? '必选'
                      : v === 'onbody'
                        ? '更有代入感'
                        : v === 'photo'
                          ? '买家最信'
                          : '看面料与走线'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl bg-warn/[0.08] px-3 py-2.5 text-[10px] leading-relaxed text-warn">
          上身图由孪生模型实时渲染，会标注「非实拍」，不会让买家误以为是真人试穿。
        </div>

        <Button
          size="lg"
          className="w-full"
          onClick={() =>
            onSave({
              cover,
              views: views.length ? views : DEFAULT_VIEWS,
              headline: headline.trim() || undefined,
              photo,
            })
          }
        >
          保存展示
        </Button>
        <button
          onClick={() => {
            setCover('flat')
            setViews(DEFAULT_VIEWS)
            setHeadline('')
            setPhoto(undefined)
          }}
          className="flex w-full items-center justify-center gap-1 py-1 text-[11px] text-faint"
        >
          <RotateCcw size={11} /> 恢复默认
        </button>
      </div>
    </Sheet>
  )
}
