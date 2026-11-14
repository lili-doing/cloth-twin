import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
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
  Share2,
  ShieldCheck,
  Sparkles,
  Truck,
  Undo2,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CoverPicker } from '../components/CoverPicker'
import { GarmentFlat } from '../components/GarmentFlat'
import { TwinCanvas } from '../components/TwinCanvas'
import { Badge, Button, Card, Empty, Sheet } from '../components/ui'
import { resale } from '../lib/api'
import { remote, remoteEnabled } from '../lib/remote'
import { CATALOG } from '../data/catalog'
import { CONDITION_LABEL, SECONDHAND, conditionFromScore } from '../data/secondhand'
import {
  CATEGORY_LABEL,
  DISPLAY_VIEW_LABEL,
  MATERIAL_LABEL,
  PATTERN_LABEL,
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

function resolveShowcase(id: string | undefined, garments: Garment[]): Showcase | null {
  if (!id) return null

  // 1) 我自己挂售的
  const mine = garments.find((g) => g.id === id)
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
  const market = SECONDHAND.find((x) => x.id === id)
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
      cover: 'flat',
      views: DEFAULT_VIEWS,
    }
  }

  return null
}

/* ------------------------------------------------------------------ */

export default function Listing() {
  const { id } = useParams()
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const body = useStore((s) => s.body)
  const updateGarment = useStore((s) => s.updateGarment)

  const item = useMemo(() => resolveShowcase(id, garments), [id, garments])
  const [view, setView] = useState<DisplayView | null>(null)
  const [editing, setEditing] = useState(false)
  const [liked, setLiked] = useState(false)
  const [wantOpen, setWantOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  /** 闲鱼的「我想要」：发起购买意向 → 生成交易单 → 去我的交易跟进。
   *  后端已提供 /api/resale/trades，Trades 页也有服务端台账；
   *  本地演示（VITE_USE_API=false）时不发请求，但仍给出明确反馈。 */
  async function submitWant() {
    if (!item || submitting) return
    setSubmitting(true)
    if (remoteEnabled) {
      await remote(() =>
        resale.createTrade({ listingId: item.id, title: item.name, price: item.price }),
      )
    }
    setSubmitting(false)
    setWantOpen(false)
    navigate('/trades', { state: { wanted: item.name, remote: remoteEnabled } })
  }

  if (!item) {
    return (
      <div className="px-4 pt-10">
        <Empty
          title="这件商品不存在"
          desc="可能已经下架，或者链接失效了。"
          action={<Button size="sm" onClick={() => navigate('/shop')}>回商城</Button>}
        />
      </div>
    )
  }

  const active = view ?? item.cover
  const isOwner = item.kind === 'mine'

  return (
    <div className="pb-24">
      {/* ---- 顶部悬浮操作 ---- */}
      <div className="pointer-events-none sticky top-0 z-20 flex items-center justify-between px-4 pt-4">
        <button
          onClick={() => navigate(-1)}
          className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-white/85 text-ink shadow-card backdrop-blur-md"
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
              <GarmentFlat spec={item.spec} size={210} />
            </div>
          )}

          {active === 'onbody' && (
            <div className="stage relative h-full">
              <div className="stage-watermark">TWIN</div>
              <TwinCanvas
                body={body}
                garments={[item.spec]}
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
              {DISPLAY_VIEW_LABEL[v]}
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
      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[440px] border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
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
              onClick={() => navigate('/trades')}
            >
              看交易
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLiked((v) => !v)}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink/[0.055]"
            >
              <Heart size={18} className={liked ? 'fill-danger text-danger' : 'text-muted'} />
            </button>
            <button
              onClick={() => setWantOpen(true)}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink/[0.055] active:scale-95"
              aria-label="联系卖家"
            >
              <MessageCircle size={18} className="text-muted" />
            </button>
            <Button size="lg" className="flex-1" onClick={() => setWantOpen(true)}>
              我想要
            </Button>
          </div>
        )}
      </div>

      {/* ---- 「我想要」确认 ---- */}
      <Sheet
        open={wantOpen}
        onClose={() => setWantOpen(false)}
        title="确认想要这件"
        desc="发给卖家，成交进度在「我的交易」里跟进"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-paper p-3">
            <div className="grid h-14 w-12 shrink-0 place-items-center rounded-xl bg-surface">
              <GarmentFlat spec={item.spec} size={34} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium">{item.name}</div>
              <div className="mt-0.5 truncate text-[10.5px] text-faint">
                {item.brand} · {item.size} 码 · {item.seller ?? '个人卖家'}
              </div>
              <div className="tabular mt-1 text-[14px] font-semibold text-[#FF6A00]">
                {money(item.price)}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-2xl bg-mint-soft/70 px-3.5 py-3">
            <ShieldCheck size={13} className="mt-0.5 shrink-0 text-mint" />
            <p className="text-[10.5px] leading-relaxed text-mint/90">
              和闲鱼一样：先确认意向，付款由平台托管；卖家发货、平台查验、
              你确认收货后才打款。任一环节不通过，钱原路退回。
            </p>
          </div>

          <Button size="lg" className="w-full" disabled={submitting} onClick={submitWant}>
            {submitting ? '正在提交…' : '确认想要 · 去我的交易'}
          </Button>
          <p className="text-center text-[9.5px] leading-relaxed text-faint">
            {remoteEnabled
              ? '意向会写入后端交易台账，可在「我的交易」查看'
              : '当前为本地演示，不会上传数据；开启后端后交易台账自动可用'}
          </p>
        </div>
      </Sheet>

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
