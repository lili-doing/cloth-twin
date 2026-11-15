import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronRight,
  CircleCheck,
  MapPin,
  ShieldCheck,
  Truck,
  Wallet,
} from 'lucide-react'
import { useStore, type Address, type CartItem } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Button, Sheet, inputCls } from '../components/ui'
import { buildMarketRows, rowToCartItem } from '../lib/marketRows'
import { layerOf, type Garment } from '../types'
import { cn, money, uid } from '../lib/utils'

/**
 * 结算页。
 *
 * 两条路进来，页面上是同一套东西：
 *   /checkout            ← 购物车「去结算」，结车里勾上的
 *   /checkout?buy=a,b,c  ← 商品详情「立即购买」、试穿间「去购买」，直接结这几件
 *
 * 后者刻意不进购物车。用户点「立即购买」的意思是"我现在就要这一件"，
 * 如果顺手把它塞进购物车，下次打开购物车会看到一堆自己没打算攒的东西。
 */

type PayKind = 'wechat' | 'alipay'

const PAY_LABEL: Record<PayKind, string> = {
  wechat: '微信支付',
  alipay: '支付宝',
}

/** 商品行里标一下这是哪一层，买家一眼知道买的是上衣还是外套 */
const LAYER_LABEL: Record<string, string> = {
  top: '上装',
  bottom: '下装',
  onepiece: '连衣裙',
  outer: '外套',
}

export default function Checkout() {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  const cart = useStore((s) => s.cart)
  const garments = useStore((s) => s.garments)
  const freeListings = useStore((s) => s.freeListings)
  const address = useStore((s) => s.address)
  const setAddress = useStore((s) => s.setAddress)
  const removeFromCart = useStore((s) => s.removeFromCart)
  const addGarment = useStore((s) => s.addGarment)

  const buyIds = useMemo(
    () =>
      (params.get('buy') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [params],
  )
  /** 从购物车来的单，付完要把这几件从车里摘掉（没选的那些留着） */
  const fromCart = params.get('from') === 'cart'

  /** 直接购买 → 从集市行还原；否则走购物车 */
  const items = useMemo<CartItem[]>(() => {
    if (!buyIds.length) return cart
    const rows = buildMarketRows(garments, freeListings)
    return buyIds
      .map((id) => rows.find((r) => r.id === id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map((r) => ({ ...rowToCartItem(r), qty: 1 }))
  }, [buyIds, cart, garments, freeListings])

  const [pay, setPay] = useState<PayKind>('wechat')
  const [addrOpen, setAddrOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  const total = items.reduce((n, c) => n + c.price * c.qty, 0)
  const count = items.reduce((n, c) => n + c.qty, 0)

  /**
   * 付款成功 = 衣服真的归你了。
   *
   * 买下来的衣服要进衣橱，不然「试穿间里试过、买完却找不到」——
   * 用户会以为钱白花了。同 id 已经在衣橱里的不重复建档。
   */
  function settle() {
    setPaying(true)
    const now = new Date().toISOString()
    items.forEach((c) => {
      if (!c.spec) return
      if (useStore.getState().garments.some((g) => g.id === c.id)) return
      const g: Garment = {
        id: c.id,
        name: c.name,
        category: c.spec.category,
        brand: c.brand || '集市闲置',
        sizeLabel: 'M',
        tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
        spec: c.spec,
        price: c.price,
        purchasedAt: now,
        createdAt: now,
        photos: [],
        healthScore: 96,
        issues: [],
        careLog: [
          { id: uid(), at: now, kind: 'inspect', note: '从集市买入，档案已过户', by: '集市' },
        ],
        washCount: 0,
        wearCount: 0,
        listedForResale: false,
        archived: true,
      }
      addGarment(g)
    })

    if (fromCart || !buyIds.length) items.forEach((c) => removeFromCart(c.id))

    const code = `CT${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${Math.floor(
      Math.random() * 9000 + 1000,
    )}`
    setPaying(false)
    setPayOpen(false)
    setDone(code)
  }

  /* ---------------- 支付成功 ---------------- */
  if (done) {
    return (
      <div className="flex min-h-[calc(100dvh-150px)] flex-col justify-center pb-10">
        <div className="px-8 text-center">
          <div className="mx-auto grid h-[68px] w-[68px] place-items-center rounded-full bg-mint-soft text-mint">
            <CircleCheck size={34} strokeWidth={1.8} />
          </div>
          <h1 className="mt-4 text-[18px] font-semibold tracking-tight">支付成功</h1>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            卖家会尽快寄出，平台查验通过后你确认收货，钱才打到卖家账上。
          </p>

          <div className="mt-5 rounded-2xl bg-surface p-4 text-left shadow-card">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-faint">订单号</span>
              <span className="tabular">{done}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px]">
              <span className="text-faint">实付</span>
              <span className="tabular font-semibold text-accent">{money(total)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px]">
              <span className="text-faint">件数</span>
              <span>{count} 件</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px]">
              <span className="text-faint">收货</span>
              <span className="max-w-[62%] truncate text-right">
                {address.name} {address.phone}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-2xl bg-accent-soft px-3.5 py-3 text-left">
            <BadgeCheck size={13} className="mt-0.5 shrink-0 text-accent" />
            <p className="text-[10.5px] leading-relaxed text-accent/85">
              这几件已经进你的衣橱了，回去就能直接上身试，也能接着挂到橱窗再卖。
            </p>
          </div>

          <div className="mt-5 space-y-2">
            <Button size="lg" className="w-full" onClick={() => navigate('/wardrobe')}>
              去衣橱看看
            </Button>
            <button
              onClick={() => navigate('/circle?tab=market')}
              className="w-full py-2 text-[12px] text-muted"
            >
              继续逛集市
            </button>
          </div>
        </div>
      </div>
    )
  }

  /* ---------------- 空 ---------------- */
  if (!items.length) {
    return (
      <div className="pb-10">
        <Head onBack={() => navigate(-1)} />
        <div className="mt-20 px-8 text-center">
          <div className="text-[14px] font-medium">没有要结算的东西</div>
          <p className="mt-1.5 text-[11.5px] text-muted">回集市挑几件再来。</p>
          <button
            onClick={() => navigate('/circle?tab=market')}
            className="mt-5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-medium text-white"
          >
            去集市
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      <Head onBack={() => navigate(-1)} />

      {/* ---- 收货地址 ---- */}
      <button
        onClick={() => setAddrOpen(true)}
        className="mx-4 mt-3 flex w-[calc(100%-32px)] items-start gap-3 rounded-2xl bg-surface p-3.5 text-left shadow-card active:scale-[0.99]"
      >
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <MapPin size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[12.5px] font-medium">{address.name}</span>
            <span className="tabular text-[11px] text-muted">{address.phone}</span>
            <span className="ml-auto shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[9px] text-accent">
              默认
            </span>
          </span>
          <span className="mt-1 block text-[11px] leading-relaxed text-muted">
            {address.region} {address.detail}
          </span>
        </span>
        <ChevronRight size={14} className="mt-2 shrink-0 text-faint" />
      </button>

      {/* ---- 商品 ---- */}
      <div className="mx-4 mt-2.5 rounded-2xl bg-surface p-3.5 shadow-card">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-medium">集市闲置 · {count} 件</span>
          <span className="flex items-center gap-1 text-[9.5px] text-mint">
            <Truck size={10} /> 包邮
          </span>
        </div>

        <div className="mt-2.5 space-y-2.5">
          {items.map((c) => (
            <div key={c.id} className="flex gap-2.5">
              <div
                className="flex h-[62px] w-[50px] shrink-0 items-center justify-center overflow-hidden rounded-xl"
                style={{ background: c.tone ?? 'rgb(243 240 255 / 0.7)' }}
              >
                {c.spec ? (
                  <GarmentFlat spec={c.spec} size={38} />
                ) : (
                  <span className="text-[26px] leading-none">{c.glyph}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-[11.5px] font-medium leading-snug">{c.name}</div>
                <div className="mt-0.5 truncate text-[9.5px] text-faint">
                  {c.brand || '个人闲置'}
                  {c.spec ? ` · ${LAYER_LABEL[layerOf(c.spec.category)] ?? ''}` : ''}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="tabular text-[12.5px] font-medium">{money(c.price)}</div>
                <div className="tabular mt-0.5 text-[9.5px] text-faint">×{c.qty}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ---- 支付方式 ---- */}
      <div className="mx-4 mt-2.5 rounded-2xl bg-surface p-3.5 shadow-card">
        <div className="text-[11.5px] font-medium">支付方式</div>
        <div className="mt-2 space-y-1.5">
          {(['wechat', 'alipay'] as PayKind[]).map((k) => {
            const on = pay === k
            return (
              <button
                key={k}
                onClick={() => setPay(k)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors',
                  on ? 'bg-accent-soft' : 'bg-paper',
                )}
              >
                <Wallet size={14} className={on ? 'text-accent' : 'text-muted'} />
                <span className="flex-1 text-[11.5px]">{PAY_LABEL[k]}</span>
                <span
                  className={cn(
                    'grid h-4 w-4 place-items-center rounded-full border',
                    on ? 'border-accent bg-accent text-white' : 'border-line text-transparent',
                  )}
                >
                  <Check size={10} />
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ---- 价格明细 ---- */}
      <div className="mx-4 mt-2.5 rounded-2xl bg-surface p-3.5 shadow-card">
        <div className="space-y-1.5 text-[11.5px]">
          <Row k="商品合计" v={money(total)} />
          <Row k="运费" v="包邮" />
          <Row k="平台服务费" v="¥0（个人闲置不收）" muted />
        </div>
        <div className="mt-2.5 flex items-baseline justify-between border-t border-line/70 pt-2.5">
          <span className="text-[11.5px] font-medium">实付</span>
          <span className="tabular text-[17px] font-semibold text-accent">{money(total)}</span>
        </div>
      </div>

      <div className="mx-4 mt-2.5 flex items-start gap-2 rounded-2xl bg-mint-soft/60 px-3.5 py-3">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-mint" />
        <p className="text-[10px] leading-relaxed text-mint/90">
          钱先由平台托管：卖家寄出 → 平台查验成色与描述是否一致 → 你确认收货后才打款。
          任一环节对不上，钱原路退回。
        </p>
      </div>

      {/* ---- 底部提交 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1">
              <span className="text-[10.5px] text-faint">实付</span>
              <span className="tabular text-[17px] font-semibold text-accent">{money(total)}</span>
            </div>
            <div className="text-[9.5px] text-faint">{count} 件 · 包邮</div>
          </div>
          <button
            onClick={() => setPayOpen(true)}
            className="h-11 shrink-0 rounded-full bg-accent px-6 text-[13px] font-medium text-white active:scale-95"
          >
            提交订单
          </button>
        </div>
      </div>

      {/* ---- 确认支付 ---- */}
      <Sheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="确认支付"
        desc="确认后卖家会收到通知，尽快寄出"
      >
        <div className="space-y-3">
          <div className="rounded-2xl bg-paper p-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[11.5px] text-muted">支付金额</span>
              <span className="tabular text-[20px] font-semibold text-accent">{money(total)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px]">
              <span className="text-faint">支付方式</span>
              <span>{PAY_LABEL[pay]}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span className="text-faint">收货人</span>
              <span className="max-w-[62%] truncate text-right">
                {address.name} {address.phone}
              </span>
            </div>
            <div className="mt-1.5 flex items-start justify-between gap-3 text-[11px]">
              <span className="shrink-0 text-faint">收货地址</span>
              <span className="text-right leading-relaxed">
                {address.region} {address.detail}
              </span>
            </div>
          </div>

          <Button size="lg" className="w-full" disabled={paying} onClick={settle}>
            {paying ? '正在支付…' : `确认支付 ${money(total)}`}
          </Button>
          <button
            onClick={() => setPayOpen(false)}
            className="w-full py-1 text-[11.5px] text-faint"
          >
            再想想
          </button>
        </div>
      </Sheet>

      {/* ---- 改地址 ---- */}
      <AddressSheet
        open={addrOpen}
        onClose={() => setAddrOpen(false)}
        address={address}
        onSave={(a) => {
          setAddress(a)
          setAddrOpen(false)
        }}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Head({ onBack }: { onBack: () => void }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-4">
      <button
        onClick={onBack}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95"
        aria-label="返回"
      >
        <ArrowLeft size={17} />
      </button>
      <h1 className="min-w-0 flex-1 text-[17px] font-semibold tracking-tight">确认订单</h1>
    </header>
  )
}

function Row({ k, v, muted }: { k: string; v: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-faint">{k}</span>
      <span className={muted ? 'text-faint' : 'text-ink'}>{v}</span>
    </div>
  )
}

function AddressSheet({
  open,
  onClose,
  address,
  onSave,
}: {
  open: boolean
  onClose: () => void
  address: Address
  onSave: (a: Address) => void
}) {
  const [draft, setDraft] = useState<Address>(address)

  // 每次打开都同步一次，避免上次改了一半没保存的内容还留着
  useEffect(() => {
    if (open) setDraft(address)
  }, [open, address])

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="收货地址"
      desc="校内面交也能填，写清楼栋和门牌就行"
      footer={
        <Button
          className="w-full"
          disabled={!draft.name.trim() || !draft.detail.trim()}
          onClick={() => onSave({ ...draft, region: draft.region.trim() || '本校' })}
        >
          保存地址
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="mb-1.5 text-[11.5px] text-muted">收货人</div>
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="姓名"
              className={inputCls}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-muted">手机号</div>
            <input
              value={draft.phone}
              onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
              placeholder="11 位手机号"
              className={inputCls}
            />
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[11.5px] text-muted">所在地区</div>
          <input
            value={draft.region}
            onChange={(e) => setDraft((d) => ({ ...d, region: e.target.value }))}
            placeholder="省 市 区"
            className={inputCls}
          />
        </div>
        <div>
          <div className="mb-1.5 text-[11.5px] text-muted">详细地址</div>
          <textarea
            value={draft.detail}
            onChange={(e) => setDraft((d) => ({ ...d, detail: e.target.value }))}
            rows={2}
            placeholder="街道、楼栋、门牌号"
            className={`${inputCls} resize-none`}
          />
        </div>
      </div>
    </Sheet>
  )
}
