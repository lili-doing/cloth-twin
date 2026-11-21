import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  Info,
  Leaf,
  LayoutGrid,
  Loader2,
  Receipt,
  Recycle,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CoverPicker } from '../components/CoverPicker'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, HealthRing, Sheet, inputCls } from '../components/ui'
import { ai } from '../services/ai'
import {
  CATEGORY_LABEL,
  DISPLAY_VIEW_LABEL,
  MATERIAL_LABEL,
  type DisplayView,
  type Garment,
  type ResaleQuote,
} from '../types'
import { CONDITION_FACTOR, CONDITION_LABEL, conditionFromScore, type ConditionLevel } from '../data/secondhand'
import { cn, daysAgo, money, uid } from '../lib/utils'

/* ------------------------------------------------------------------ */
/* 常量                                                                */
/* ------------------------------------------------------------------ */

const STEPS = ['选衣物', '拍照核验', '成色瑕疵', '定价', '确认上架'] as const

const PHOTO_SLOTS = [
  { key: 'front', label: '正面', hint: '整件平铺', required: true },
  { key: 'flaw', label: '瑕疵', hint: '污渍/破损必拍', required: true },
  { key: 'back', label: '背面', hint: '选拍', required: false },
  { key: 'side', label: '侧面', hint: '选拍', required: false },
  { key: 'detail', label: '细节', hint: '标签/走线', required: false },
] as const

/** 必拍的两张：正面看整体，瑕疵看风险 */
const REQUIRED_PHOTOS = PHOTO_SLOTS.filter((s) => s.required).map((s) => s.key)

const FLAW_OPTIONS = ['无瑕疵', '轻微起球', '勾丝', '褪色', '污渍', '开线/脱线', '改动过', '缺配件']

const AGE_OPTIONS = ['3 个月内', '半年内', '1 年内', '1–2 年', '2 年以上']

/** 服务费 5%，运费按平台协议由卖家承担 12 元 */
const FEE_RATE = 0.05
const SHIP_FEE = 12

/* ------------------------------------------------------------------ */
/* 主组件                                                              */
/* ------------------------------------------------------------------ */

export default function SellWizard() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const updateGarment = useStore((s) => s.updateGarment)
  const addCareEvent = useStore((s) => s.addCareEvent)

  /** 卖之前先过知情同意：不同意就不进流程 */
  const [consented, setConsented] = useState(false)
  const [checked, setChecked] = useState(false)

  const [step, setStep] = useState(1)
  const [garmentId, setGarmentId] = useState<string | null>(params.get('g'))
  const [photos, setPhotos] = useState<Record<string, boolean>>({})
  const [verifying, setVerifying] = useState(false)
  const [verified, setVerified] = useState(false)
  const [condition, setCondition] = useState<ConditionLevel>('p95')
  const [age, setAge] = useState(AGE_OPTIONS[2])
  const [flaws, setFlaws] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [quote, setQuote] = useState<ResaleQuote | null>(null)
  const [loadingQuote, setLoadingQuote] = useState(false)
  const [price, setPrice] = useState(0)
  const [agreed, setAgreed] = useState(false)
  /** 橱窗配置：封面 + 一句话卖点。上架后还能在橱窗页继续改 */
  const [cover, setCover] = useState<DisplayView>('flat')
  const [photo, setPhoto] = useState<string | undefined>(undefined)
  const [headline, setHeadline] = useState('')
  const [result, setResult] = useState<{ code: string; price: number; net: number } | null>(null)
  const topRef = useRef<HTMLDivElement>(null)

  const sellable = useMemo(
    () => garments.filter((g) => !g.isBase && !g.listedForResale),
    [garments],
  )
  const garment = garments.find((g) => g.id === garmentId) ?? null

  const photoCount = Object.values(photos).filter(Boolean).length
  const requiredDone = REQUIRED_PHOTOS.every((k) => photos[k])
  const net = Math.round(price * (1 - FEE_RATE) - SHIP_FEE)

  /* 选中衣物后，用档案里的健康分 + 穿着次数预填成色与瑕疵 */
  useEffect(() => {
    if (!garment) return
    setCondition(conditionFromScore(garment.healthScore, garment.wearCount))
    if (garment.issues.length === 0) setFlaws([])
  }, [garment])

  /* 照片够了就跑核验。
     注意 deps 里不能放 verifying：setVerifying(true) 会触发重渲染，
     effect 重跑时 cleanup 会把定时器清掉，于是永远停在"识别中"。 */
  useEffect(() => {
    if (!requiredDone || verified) return
    setVerifying(true)
    const t = setTimeout(() => {
      setVerifying(false)
      setVerified(true)
    }, 1500)
    return () => clearTimeout(t)
  }, [requiredDone, verified])

  /* 进入定价步时取 AI 报价 */
  useEffect(() => {
    if (step !== 4 || !garment || quote) return
    let alive = true
    setLoadingQuote(true)
    ai.quoteResale(garment)
      .then((q) => {
        if (!alive) return
        setQuote(q)
      })
      .finally(() => alive && setLoadingQuote(false))
    return () => {
      alive = false
    }
  }, [step, garment, quote])

  /**
   * 建议挂牌价 = AI 基准价 × 成色调整。
   *
   * AI 的基准价是按档案健康分算的；用户在第 3 步改了成色，价格必须跟着动，
   * 否则会出现"成色写 95 新、系数写 0.76、价格却是按 0.92 算的"这种自相矛盾，
   * 一个号称"可解释定价"的页面最不能出的就是这种账。
   */
  const baseCondition = garment ? conditionFromScore(garment.healthScore, garment.wearCount) : 'p95'
  const suggested = useMemo(() => {
    if (!quote) return 0
    return Math.round(quote.estimate * (CONDITION_FACTOR[condition] / CONDITION_FACTOR[baseCondition]))
  }, [quote, condition, baseCondition])

  /** 实际生效的成色系数，用于明细里展示 */
  const effConditionFactor = quote
    ? quote.conditionFactor * (CONDITION_FACTOR[condition] / CONDITION_FACTOR[baseCondition])
    : 0

  /* 基准价或成色变了就重置挂牌价；用户拖过滑块之后不再覆盖，除非成色又变 */
  useEffect(() => {
    if (suggested > 0) setPrice(suggested)
  }, [suggested])

  /* 定价页的几何量：滑块行程、建议区间、以及明细里逐级算下来的中间值 */
  const rangeLo = Math.round(suggested * 0.88)
  const rangeHi = Math.round(suggested * 1.14)
  const sliderLo = Math.max(1, Math.round(suggested * 0.7))
  const sliderHi = Math.round(suggested * 1.3)
  const pct = (v: number) =>
    sliderHi === sliderLo ? 50 : Math.min(100, Math.max(0, ((v - sliderLo) / (sliderHi - sliderLo)) * 100))
  const afterDep = quote ? Math.round(quote.original * quote.depreciation) : 0
  const afterCond = quote ? Math.round(afterDep * effConditionFactor) : 0

  function go(next: number) {
    setStep(next)
    topRef.current?.scrollIntoView({ block: 'start' })
  }

  function submit() {
    if (!garment) return
    const code = `CT-S-${Math.floor(88000 + Math.random() * 900)}`
    updateGarment(garment.id, {
      listedForResale: true,
      // 走这个向导的衣物都来自衣橱，属于二手
      listingKind: 'used',
      // 记下挂牌时间与挂牌价：长期未售出的天数、橱窗显示的价格都要用
      listedAt: new Date().toISOString(),
      resalePrice: price,
      display: {
        cover,
        // 封面排第一，其余按固定顺序，实拍图排在最后（它是补充，不是主视图）
        views: [
          cover,
          ...(['flat', 'onbody', 'detail'] as DisplayView[]).filter((v) => v !== cover),
          ...(photo ? (['photo'] as DisplayView[]) : []),
        ],
        headline: headline.trim() || undefined,
        photo,
      },
    })
    addCareEvent(garment.id, {
      id: uid('c'),
      at: new Date().toISOString(),
      kind: 'transfer',
      note: `已在二手回收平台挂牌，挂牌价 ${money(price)}，成色 ${CONDITION_LABEL[condition]}`,
      by: '用户',
    })
    setResult({ code, price, net })
  }

  const canNext =
    step === 1 ? !!garment
      : step === 2 ? requiredDone
        : step === 3 ? flaws.length > 0 || note.trim().length > 0
          : step === 4 ? price > 0
            : agreed

  /* ---- 结果页 ---- */
  if (result) {
    return (
      <div className="pb-6">
        <PageHeader title="挂牌成功" desc="接下来等买家，平台会替你走完查验与打款" back={false} />
        <div className="px-4">
          <div className="mt-2 overflow-hidden rounded-3xl bg-gradient-to-br from-[#1E3A34] via-[#255046] to-[#0FB98A] px-5 py-7 text-center text-white shadow-float">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/15">
              <CheckCircle2 size={30} />
            </div>
            <div className="mt-3 text-[17px] font-semibold tracking-tight">已成功挂牌</div>
            <div className="mt-1 text-[11px] text-white/60">
              单号 <span className="tabular">{result.code}</span>
            </div>
            <div className="mt-5 flex items-end justify-center gap-1">
              <span className="text-[13px] text-white/60">¥</span>
              <span className="tabular text-[34px] font-semibold leading-none">{result.price}</span>
            </div>
            <div className="mt-1 text-[10.5px] text-white/55">挂牌价 · 成交后到手约 {money(result.net)}</div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { t: '预计减碳', v: '6.4 kg', icon: Leaf },
              { t: '预计成交', v: '7–14 天', icon: CircleDollarSign },
              { t: '服务费', v: '5%', icon: Receipt },
            ].map((x) => (
              <div key={x.t} className="rounded-2xl bg-surface p-3 text-center shadow-card">
                <x.icon size={14} className="mx-auto text-faint" />
                <div className="mt-1.5 text-[11.5px] font-medium">{x.v}</div>
                <div className="text-[9.5px] text-faint">{x.t}</div>
              </div>
            ))}
          </div>

          <Card className="mt-4">
            <div className="text-[11.5px] font-medium">接下来会发生什么</div>
            <div className="mt-3 space-y-3">
              {[
                { t: '买家下单', d: '平台会通知你，并给出寄件单号' },
                { t: '寄出 → 平台查验', d: '查验成色与瑕疵描述是否一致' },
                { t: '买家确认收货', d: '24 小时内打款到微信零钱' },
              ].map((x, i) => (
                <div key={x.t} className="flex gap-3">
                  <div className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[9.5px] font-medium text-accent">
                    {i + 1}
                  </div>
                  <div>
                    <div className="text-[11.5px] font-medium">{x.t}</div>
                    <div className="text-[10.5px] leading-relaxed text-faint">{x.d}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="mt-4 space-y-2">
            <Button className="w-full" size="lg" icon={<Truck size={15} />} onClick={() => navigate('/deals?tab=trades')}>
              查看交易进度
            </Button>
            <Button
              variant="outline"
              className="w-full"
              size="lg"
              icon={<LayoutGrid size={15} />}
              onClick={() => garment && navigate(`/listing/${garment.id}`)}
            >
              查看我的橱窗
            </Button>
            <Button
              variant="outline"
              className="w-full"
              size="lg"
              onClick={() => {
                setResult(null)
                setStep(1)
                setGarmentId(null)
                setPhotos({})
                setVerified(false)
                setQuote(null)
                setPrice(0)
                setAgreed(false)
                setNote('')
                setFlaws([])
                setCover('flat')
                setHeadline('')
              }}
            >
              继续卖下一件
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col pb-0" ref={topRef}>
      <PageHeader
        title="二手回收"
        desc={`第 ${step} / ${STEPS.length} 步 · ${STEPS[step - 1]}`}
        back={false}
        right={
          <button
            onClick={() => navigate('/deals?tab=resale')}
            className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
            aria-label="退出"
          >
            <X size={16} />
          </button>
        }
      />

      {/* ---- 步骤条 ---- */}
      <div className="px-4">
        <div className="flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div
                className={cn(
                  'h-1 rounded-full transition-colors',
                  i + 1 < step ? 'bg-ink' : i + 1 === step ? 'bg-accent' : 'bg-ink/10',
                )}
              />
              <div
                className={cn(
                  'mt-1.5 text-center text-[9px]',
                  i + 1 === step ? 'font-medium text-ink' : 'text-faint',
                )}
              >
                {s}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5 space-y-4 px-4">
        {/* ============ 1 选衣物 ============ */}
        {step === 1 && (
          <>
            <div className="flex items-start gap-2.5 rounded-2xl bg-accent-soft px-4 py-3">
              <Sparkles size={15} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[11px] leading-relaxed text-accent/85">
                从衣橱里挑一件。品牌、尺码、购入价、穿着次数、洗护记录都已经在档案里，
                <span className="font-medium">不用重新填表</span>。
              </p>
            </div>

            {sellable.length === 0 ? (
              <Card className="py-10 text-center">
                <p className="text-[12px] text-muted">衣橱里没有可回收的衣物</p>
                <Button variant="soft" className="mt-3" onClick={() => navigate('/wardrobe/new')}>
                  去建档
                </Button>
              </Card>
            ) : (
              <div className="space-y-2">
                {sellable.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setGarmentId(g.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-all',
                      garmentId === g.id
                        ? 'border-ink bg-surface shadow-card'
                        : 'border-line bg-surface',
                    )}
                  >
                    <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                      <GarmentFlat spec={g.spec} size={38} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium">{g.name}</div>
                      <div className="mt-0.5 truncate text-[10.5px] text-faint">
                        {g.brand} · 购入 {daysAgo(g.purchasedAt)} 天 · 穿过 {g.wearCount} 次
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge>{CONDITION_LABEL[conditionFromScore(g.healthScore)]}</Badge>
                        {g.issues.length > 0 && <Badge tone="warn">{g.issues.length} 处瑕疵</Badge>}
                        {g.washCount > 0 && <Badge tone="neutral">洗过 {g.washCount} 次</Badge>}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-center gap-1">
                      <HealthRing score={g.healthScore} size={36} />
                      {garmentId === g.id && <Check size={13} className="text-accent" />}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* ============ 2 拍照核验 ============ */}
        {step === 2 && garment && (
          <>
            <Card>
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                  <GarmentFlat spec={garment.spec} size={34} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium">{garment.name}</div>
                  <div className="text-[10.5px] text-faint">
                    {CATEGORY_LABEL[garment.spec.category]} · {MATERIAL_LABEL[garment.spec.material]} ·{' '}
                    {garment.sizeLabel} 码
                  </div>
                </div>
              </div>
            </Card>

            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[12px] font-medium">拍照</span>
                <span className="tabular text-[10.5px] text-faint">
                  必拍 2 张 · 已拍 {photoCount}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PHOTO_SLOTS.map((slot) => {
                  const done = photos[slot.key]
                  return (
                    <button
                      key={slot.key}
                      onClick={() => setPhotos((p) => ({ ...p, [slot.key]: !p[slot.key] }))}
                      className={cn(
                        'relative flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-2xl border transition-all',
                        done
                          ? 'border-mint/40 bg-mint-soft'
                          : slot.required
                            ? 'border-dashed border-warn/40 bg-warn/[0.04]'
                            : 'border-dashed border-line bg-surface',
                      )}
                    >
                      {done ? (
                        <>
                          <Check size={16} className="text-mint" />
                          <span className="text-[10px] font-medium text-mint">{slot.label}</span>
                          <span className="text-[8.5px] text-mint/70">已拍</span>
                        </>
                      ) : (
                        <>
                          <Camera size={16} className={slot.required ? 'text-warn' : 'text-faint'} />
                          <span className={cn('text-[10px]', slot.required ? 'text-warn' : 'text-muted')}>
                            {slot.label}
                          </span>
                          <span className="text-[8.5px] text-faint">{slot.hint}</span>
                        </>
                      )}
                      <span
                        className={cn(
                          'absolute left-1 top-1 rounded px-1 py-0.5 text-[7.5px]',
                          slot.required ? 'bg-warn/15 text-warn' : 'bg-ink/[0.05] text-faint',
                        )}
                      >
                        {slot.required ? '必拍' : '选拍'}
                      </span>
                    </button>
                  )
                })}
                <div className="flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-2xl bg-studio/50 text-center">
                  <ScanLine size={15} className="text-faint" />
                  <span className="px-1 text-[9px] leading-tight text-faint">
                    档案照片
                    <br />
                    可直接复用
                  </span>
                </div>
              </div>
              <div className="mt-2 rounded-xl bg-warn/[0.07] px-3 py-2">
                <p className="text-[10px] leading-relaxed text-warn">
                  <strong className="font-medium">瑕疵那张一定要拍清楚。</strong>
                  污渍、破损、起球、勾丝、开线、褪色，拍得越实，后面查验越顺，
                  也越不容易被买家以"描述不符"退货。
                </p>
              </div>
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-faint">
                演示环境点格子即视为已拍。真实场景调用相机，用网图或 AI 生成图会被核验驳回。
              </p>
            </div>

            {(verifying || verified) && (
              <Card className={cn(verified && 'border-mint/30')}>
                <div className="flex items-center gap-2">
                  <ShieldCheck size={15} className={verified ? 'text-mint' : 'text-accent'} />
                  <span className="text-[12px] font-medium">AI 照片核验</span>
                  <span className="ml-auto">
                    {verifying ? (
                      <span className="flex items-center gap-1 text-[10px] text-accent">
                        <Loader2 size={11} className="animate-spin" /> 识别中
                      </span>
                    ) : (
                      <Badge tone="mint">全部通过</Badge>
                    )}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  {['实拍照片检测（非网图 / 非 AI 生成）', '衣物品类识别', '品牌标识识别', '瑕疵区域标注'].map(
                    (t, i) => {
                      const ok = verified || (verifying && i === 0)
                      return (
                        <div key={t} className="flex items-center gap-2">
                          <div
                            className={cn(
                              'grid h-4 w-4 shrink-0 place-items-center rounded-full',
                              ok ? 'bg-mint text-white' : 'bg-ink/10 text-transparent',
                            )}
                          >
                            {ok ? <Check size={10} /> : <span className="h-1 w-1 rounded-full bg-faint" />}
                          </div>
                          <span className={cn('text-[11px]', ok ? 'text-ink' : 'text-faint')}>{t}</span>
                        </div>
                      )
                    },
                  )}
                </div>
              </Card>
            )}

            {/* ---- 橱窗展示 ---- */}
            <Card>
              <div className="flex items-center gap-2">
                <LayoutGrid size={14} className="text-accent" />
                <span className="text-[12px] font-medium">橱窗展示</span>
                <span className="ml-auto text-[9.5px] text-faint">上架后还能改</span>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                买家点进商品看到的就是这个界面。封面决定他会不会点进来。
              </p>

              {/* 封面候选：三张自动生成 + 可上传实拍 */}
              <div className="mt-3">
                <CoverPicker
                  spec={garment.spec}
                  cover={cover}
                  onChange={setCover}
                  photo={photo}
                  onPhoto={setPhoto}
                />
              </div>

              {/* 卖点文案 */}
              <div className="mt-3">
                <div className="mb-1.5 flex items-baseline justify-between">
                  <span className="text-[11.5px] font-medium">一句话卖点</span>
                  <span className="text-[9px] text-faint">选填</span>
                </div>
                <input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={30}
                  placeholder="例如：只穿过两次，袖口无起球"
                  className={cn(inputCls, 'text-[12.5px]')}
                />
              </div>

              {/* 小预览 */}
              <div className="mt-3 rounded-2xl bg-paper p-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-studio/70">
                    {cover === 'flat' ? (
                      <GarmentFlat spec={garment.spec} size={34} />
                    ) : cover === 'photo' && photo ? (
                      <img src={photo} alt="实拍封面" className="h-full w-full object-cover" />
                    ) : cover === 'detail' ? (
                      <ScanLine size={15} className="text-faint" />
                    ) : (
                      <Sparkles size={15} className="text-faint" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11.5px] font-medium">{garment.name}</div>
                    <div className="truncate text-[10px] text-faint">
                      {garment.brand} · {garment.sizeLabel} 码
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-accent">
                      {headline.trim() || '（还没写卖点）'}
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </>
        )}

        {/* ============ 3 成色与瑕疵 ============ */}
        {step === 3 && garment && (
          <>
            <div className="flex items-start gap-2.5 rounded-2xl bg-warn/10 px-4 py-3">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" />
              <p className="text-[11px] leading-relaxed text-warn">
                这一步最容易出纠纷。瑕疵写得越清楚，后面查验越顺，也越不容易被退回。
              </p>
            </div>

            <Card>
              <div className="text-[12px] font-medium">成色</div>
              <p className="mt-0.5 text-[10.5px] text-faint">
                根据健康分 {garment.healthScore} 自动建议，可自行调整
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(Object.keys(CONDITION_LABEL) as ConditionLevel[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCondition(c)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-[11.5px] transition-all',
                      condition === c ? 'bg-ink text-white' : 'bg-ink/[0.05] text-muted',
                    )}
                  >
                    {CONDITION_LABEL[c]}
                  </button>
                ))}
              </div>

              <div className="mt-4 text-[12px] font-medium">使用时长</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {AGE_OPTIONS.map((a) => (
                  <button
                    key={a}
                    onClick={() => setAge(a)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-[11.5px] transition-all',
                      age === a ? 'bg-ink text-white' : 'bg-ink/[0.05] text-muted',
                    )}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </Card>

            <Card>
              <div className="flex items-baseline justify-between">
                <span className="text-[12px] font-medium">瑕疵如实告知</span>
                <span className="text-[10px] text-danger">必选</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {FLAW_OPTIONS.map((f) => {
                  const on = flaws.includes(f)
                  return (
                    <button
                      key={f}
                      onClick={() =>
                        setFlaws((prev) => {
                          if (f === '无瑕疵') return on ? [] : ['无瑕疵']
                          const next = prev.filter((x) => x !== '无瑕疵')
                          return on ? next.filter((x) => x !== f) : [...next, f]
                        })
                      }
                      className={cn(
                        'rounded-full px-3 py-1.5 text-[11.5px] transition-all',
                        on
                          ? f === '无瑕疵'
                            ? 'bg-mint text-white'
                            : 'bg-warn text-white'
                          : 'bg-ink/[0.05] text-muted',
                      )}
                    >
                      {f}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4 text-[12px] font-medium">补充说明</div>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="例如：袖口轻微起球，右袖内侧有一处 1cm 勾丝，已拍在第 5 张照片里"
                className={cn(inputCls, 'mt-2 resize-none leading-relaxed')}
              />
              <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
                写清楚具体位置和尺寸，比写"有点旧"有用得多。
              </p>
            </Card>
          </>
        )}

        {/* ============ 4 定价 ============ */}
        {step === 4 && garment && (
          <>
            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[11px] text-faint">AI 建议挂牌区间</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    {loadingQuote || !quote ? (
                      <Loader2 size={18} className="animate-spin text-muted" />
                    ) : (
                      <>
                        <span className="tabular text-[26px] font-medium leading-none tracking-tight">
                          {money(rangeLo)}
                        </span>
                        <span className="text-[13px] text-faint">–</span>
                        <span className="tabular text-[26px] font-medium leading-none tracking-tight">
                          {money(rangeHi)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <Badge tone="accent">
                  <Sparkles size={11} /> {ai.label}
                </Badge>
              </div>

              {/* 区间条：浅色带 = 建议区间，竖线 = 你定的价。轨道与滑块同一行程，位置才不说谎 */}
              {quote && (
                <div className="mt-4">
                  <div className="relative h-2 rounded-full bg-ink/[0.07]">
                    <div
                      className="absolute inset-y-0 rounded-full bg-accent/25"
                      style={{
                        left: `${pct(rangeLo)}%`,
                        width: `${Math.max(2, pct(rangeHi) - pct(rangeLo))}%`,
                      }}
                    />
                    <div
                      className="absolute -top-1 h-4 w-[3px] rounded-full bg-ink"
                      style={{ left: `calc(${pct(price)}% - 1.5px)` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[9.5px]">
                    <span className="text-faint">
                      建议区间 {money(rangeLo)} – {money(rangeHi)}
                    </span>
                    <span
                      className={cn(
                        'font-medium',
                        price > rangeHi ? 'text-warn' : price < rangeLo ? 'text-accent' : 'text-mint',
                      )}
                    >
                      {price > rangeHi
                        ? '高于建议，可能等更久'
                        : price < rangeLo
                          ? '低于建议，卖得快但到手少'
                          : '在建议区间内'}
                    </span>
                  </div>
                </div>
              )}

              <div className="mt-5">
                <div className="flex items-baseline justify-between">
                  <span className="text-[12px] font-medium">挂牌价</span>
                  <span className="tabular text-[20px] font-semibold">{money(price)}</span>
                </div>
                <input
                  type="range"
                  min={sliderLo}
                  max={sliderHi}
                  step={5}
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="mt-2 w-full accent-[#6C5CE7]"
                />
                <div className="mt-1 flex justify-between text-[9.5px] text-faint">
                  <span>定低了卖得快</span>
                  <span>定高了等得久</span>
                </div>
              </div>
            </Card>

            {quote && (
              <Card>
                <div className="text-[12px] font-medium">价格是怎么算出来的</div>
                <div className="mt-3 space-y-2">
                  <Row label="购入原价" value={money(quote.original)} />
                  <Row label={`年限折旧 × ${quote.depreciation.toFixed(2)}`} value={money(afterDep)} />
                  <Row
                    label={`成色系数 × ${effConditionFactor.toFixed(2)}`}
                    value={money(afterCond)}
                  />
                  <div className="h-px bg-line" />
                  <Row label="你的挂牌价" value={money(price)} />
                  <Row label="平台服务费 5%" value={`− ${money(Math.round(price * FEE_RATE))}`} negative />
                  <Row label="预估运费" value={`− ${money(SHIP_FEE)}`} negative />
                  <div className="h-px bg-line" />
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium">预计到手</span>
                    <span className="tabular text-[18px] font-semibold text-mint">{money(net)}</span>
                  </div>
                </div>

                <div className="mt-4 rounded-xl bg-paper p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-medium text-muted">
                    <Info size={11} /> 估价依据
                  </div>
                  <ul className="space-y-1">
                    {quote.reasons.map((r, i) => (
                      <li key={i} className="text-[10.5px] leading-relaxed text-faint">
                        · {r}
                      </li>
                    ))}
                    <li className="text-[10.5px] leading-relaxed text-faint">
                      · 当前成色 {CONDITION_LABEL[condition]}
                      {condition !== baseCondition && `（档案推断为 ${CONDITION_LABEL[baseCondition]}）`}
                      ，使用时长 {age}
                    </li>
                  </ul>
                </div>
              </Card>
            )}
          </>
        )}

        {/* ============ 5 确认上架 ============ */}
        {step === 5 && garment && (
          <>
            <Card>
              <div className="flex items-center gap-3">
                <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                  <GarmentFlat spec={garment.spec} size={40} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{garment.name}</div>
                  <div className="text-[10.5px] text-faint">
                    {garment.brand} · {garment.sizeLabel} 码
                  </div>
                  <div className="mt-1 flex gap-1">
                    <Badge tone="accent">{CONDITION_LABEL[condition]}</Badge>
                    <Badge tone="mint">
                      <BadgeCheck size={9} /> 已验真
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                <Row label="挂牌价" value={money(price)} />
                <Row label="服务费 + 运费" value={`− ${money(Math.round(price * FEE_RATE) + SHIP_FEE)}`} negative />
                <div className="h-px bg-line" />
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium">成交后到手</span>
                  <span className="tabular text-[18px] font-semibold text-mint">{money(net)}</span>
                </div>
              </div>

              <div className="mt-4 rounded-xl bg-paper p-3">
                <div className="text-[10.5px] font-medium text-muted">瑕疵描述</div>
                <div className="mt-1 text-[11px] leading-relaxed">
                  {flaws.length ? flaws.join(' · ') : '未填写'}
                  {note.trim() && <div className="mt-1 text-faint">{note.trim()}</div>}
                </div>
              </div>
            </Card>

            <Card className="border-warn/30 bg-warn/[0.06]">
              <div className="flex items-start gap-2.5">
                <ClipboardCheck size={16} className="mt-0.5 shrink-0 text-warn" />
                <div>
                  <div className="text-[12px] font-medium">上架前最后确认</div>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                    若买家收货后发现实际瑕疵与描述不符，平台将支持退货，
                    来回运费由卖家承担；情节严重的会下架并影响信用分。
                  </p>
                </div>
              </div>

              <button
                onClick={() => setAgreed((v) => !v)}
                className="mt-3 flex w-full items-start gap-2.5 rounded-xl bg-surface p-3 text-left"
              >
                <div
                  className={cn(
                    'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border transition-colors',
                    agreed ? 'border-mint bg-mint text-white' : 'border-line bg-paper',
                  )}
                >
                  {agreed && <Check size={10} />}
                </div>
                <span className="text-[11px] leading-relaxed">
                  我确认以上瑕疵描述<span className="font-medium">真实、完整</span>，
                  未隐瞒任何影响穿着的缺陷，并同意《二手衣物寄售服务协议》。
                </span>
              </button>
            </Card>
          </>
        )}
      </div>

      {/* ---- 底部操作栏 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          {step > 1 ? (
            <Button variant="outline" size="lg" onClick={() => go(step - 1)} className="shrink-0 px-4">
              <ArrowLeft size={15} />
            </Button>
          ) : (
            <Button
              variant="outline"
              size="lg"
              onClick={() => navigate('/shop')}
              className="shrink-0 px-4"
            >
              <X size={15} />
            </Button>
          )}
          <Button
            size="lg"
            className="flex-1"
            disabled={!canNext}
            onClick={() => (step === 5 ? submit() : go(step + 1))}
          >
            {step === 5 ? '确认上架' : '下一步'}
            {step < 5 && <ChevronRight size={16} />}
          </Button>
        </div>
        {!canNext && (
          <p className="mt-1.5 text-center text-[9.5px] text-faint">
            {step === 1 && '先选一件衣物'}
            {step === 2 && '正面和瑕疵两张必拍'}
            {step === 3 && '至少选一项瑕疵，或填写补充说明'}
            {step === 4 && '先确定挂牌价'}
            {step === 5 && '请勾选上方确认项'}
          </p>
        )}
      </div>

      {/* ---- 知情同意弹窗 ---- */}
      <Sheet
        open={!consented}
        onClose={() => navigate(-1)}
        title="卖之前，先确认几件事"
        desc="平台对买卖双方的保护，都建立在这几条约定上。"
      >
        <div className="space-y-3">
          <ConsentBlock
            tone="warn"
            icon={<AlertTriangle size={14} />}
            title="你要承担的责任"
            items={[
              '如实告知瑕疵：磨损、起球、勾丝、褪色、改动痕迹都要写清楚',
              '买家付款后 48 小时内寄出，配合平台查验',
              '衣物须属于你本人，无产权纠纷、无借用代卖',
            ]}
          />
          <ConsentBlock
            tone="accent"
            icon={<ShieldCheck size={14} />}
            title="我们会怎么帮你"
            items={[
              '档案直通：品牌、尺码、穿着次数自动带入，不用重新填表',
              'AI 定价：给出可解释的区间与到手金额，不压价',
              '担保交易：买家确认收货后 24 小时内打款',
            ]}
          />
          <ConsentBlock
            tone="danger"
            icon={<X size={14} />}
            title="这几件事不能做"
            items={[
              '不得售假、仿品，或未经授权的品牌仿款',
              '不得用网图、AI 生成图代替实拍',
              '不得隐瞒重大瑕疵诱导下单，不得引导站外交易',
            ]}
          />

          <button
            onClick={() => setChecked((v) => !v)}
            className="flex w-full items-start gap-2.5 rounded-xl bg-paper p-3 text-left"
          >
            <div
              className={cn(
                'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border transition-colors',
                checked ? 'border-mint bg-mint text-white' : 'border-line bg-surface',
              )}
            >
              {checked && <Check size={10} />}
            </div>
            <span className="text-[11px] leading-relaxed">
              我已阅读并同意《二手衣物寄售服务协议》与《瑕疵告知规则》，
              理解隐瞒瑕疵可能导致退货、扣运费与信用降级。
            </span>
          </button>

          <Button
            size="lg"
            className="w-full"
            disabled={!checked}
            onClick={() => setConsented(true)}
          >
            <Recycle size={15} /> 同意并开始
          </Button>
          <button
            onClick={() => navigate(-1)}
            className="w-full py-2 text-[11.5px] text-faint"
          >
            我再想想
          </button>
        </div>
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 小组件                                                              */
/* ------------------------------------------------------------------ */

function Row({ label, value, negative }: { label: string; value: string; negative?: boolean }) {
  return (
    <div className="flex items-center justify-between text-[11.5px]">
      <span className="text-muted">{label}</span>
      <span className={cn('tabular', negative ? 'text-warn' : 'text-ink')}>{value}</span>
    </div>
  )
}

function ConsentBlock({
  tone,
  icon,
  title,
  items,
}: {
  tone: 'warn' | 'accent' | 'danger'
  icon: React.ReactNode
  title: string
  items: string[]
}) {
  const styles = {
    warn: 'bg-warn/[0.08] text-warn',
    accent: 'bg-accent-soft text-accent',
    danger: 'bg-danger/[0.08] text-danger',
  }[tone]
  return (
    <div className="rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <span className={cn('grid h-6 w-6 place-items-center rounded-lg', styles)}>{icon}</span>
        <span className="text-[12px] font-medium">{title}</span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {items.map((t) => (
          <li key={t} className="flex gap-2 text-[10.5px] leading-relaxed text-muted">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-faint" />
            {t}
          </li>
        ))}
      </ul>
    </div>
  )
}
