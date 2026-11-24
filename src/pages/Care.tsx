import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  Droplets,
  Info,
  Loader2,
  Scissors,
  Sparkles,
  WashingMachine,
  Wind,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { care as careApi } from '../lib/api'
import { remote, remoteEnabled } from '../lib/remote'
import { CategoryBoards } from '../components/CategoryBoards'
import { Choice, RecognizeRow } from '../components/RecognizeRow'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, SectionTitle, Sheet, inputCls } from '../components/ui'
import { BOARD_LABEL, boardOf, type BoardKey } from '../data/boards'
import {
  CARE_FLAWS,
  CARE_SERVICES,
  CARE_SERVICE_META,
  FLAW_LABEL,
  PICKUP_FEE,
  WASH_METHODS,
  WASH_METHOD_META,
  cannotWater,
  careEstimate,
  carePlans,
  methodAvailable,
  recommendedMethod,
  severityFromFlaws,
  type CarePlanKey,
  type CareService,
  type WashMethod,
} from '../data/care'
import { CONDITION_LABEL, conditionFromScore, type ConditionLevel } from '../data/secondhand'
import { CATEGORY_LABEL, MATERIAL_LABEL, type Garment, type MaterialKind } from '../types'
import { cn, money } from '../lib/utils'

const STEPS = ['选衣物', '识别核对', '估价下单'] as const
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const CONDITIONS: ConditionLevel[] = ['new', 'p99', 'p95', 'p90', 'p80']
const MATERIALS: MaterialKind[] = ['cotton', 'polyester', 'wool', 'denim', 'silk', 'leather', 'blend']

type Editing = 'size' | 'condition' | 'material' | 'flaw' | null

export default function Care() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const createOrder = useStore((s) => s.createOrder)

  const initialId = params.get('g')
  /** 服务大厅 / 服务说明的价目卡会带 ?service= 进来，直接预选，不让用户重选一遍 */
  const serviceParam = params.get('service')
  const initialService: CareService = CARE_SERVICES.some((s) => s.key === serviceParam)
    ? (serviceParam as CareService)
    : 'wash'

  const [step, setStep] = useState(1)
  const [garmentId, setGarmentId] = useState<string | null>(initialId)
  const [board, setBoard] = useState<BoardKey | null>(() => {
    const g = garments.find((x) => x.id === initialId)
    return g ? boardOf(g.category) : null
  })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [service, setService] = useState<CareService>(initialService)

  /* ---- AI 识别出来的四项，全部可改 ---- */
  const [size, setSize] = useState('M')
  const [condition, setCondition] = useState<ConditionLevel>('p95')
  const [material, setMaterial] = useState<MaterialKind>('cotton')
  const [flaws, setFlaws] = useState<string[]>(['无'])
  const [method, setMethod] = useState<WashMethod>('machine')
  const [editing, setEditing] = useState<Editing>(null)

  /* ---- 估价 ---- */
  const [estimating, setEstimating] = useState(false)
  /** 选中的方案档位。价格由档位决定，用户不参与定价 */
  const [planKey, setPlanKey] = useState<CarePlanKey>('standard')
  const [address, setAddress] = useState('桃李苑 6 号楼 412')

  const topRef = useRef<HTMLDivElement>(null)
  /** 从衣物详情页带 ?g= 进来时直接弹服务选择，不用再点一遍那件衣服 */
  const openedFromLink = useRef(false)

  useEffect(() => {
    if (openedFromLink.current || !initialId) return
    const g = garments.find((x) => x.id === initialId)
    if (!g) return
    openedFromLink.current = true
    setBoard(boardOf(g.category))
    openService(g)
    // openService 只读当前渲染闭包里的 state，不需要进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garments, initialId])

  const pool = useMemo(() => garments.filter((g) => !g.isBase), [garments])
  const counts = useMemo(() => {
    const c: Record<BoardKey, number> = { top: 0, bottom: 0, onepiece: 0, outer: 0 }
    pool.forEach((g) => {
      c[boardOf(g.category)] += 1
    })
    return c
  }, [pool])

  const inBoard = useMemo(
    () => (board ? pool.filter((g) => boardOf(g.category) === board) : []),
    [pool, board],
  )

  const garment = pool.find((g) => g.id === garmentId) ?? null

  /* 档案里的原始值，用来判断"用户改过哪一项" */
  const original = useMemo(() => {
    if (!garment) return null
    const cond = conditionFromScore(garment.healthScore, garment.wearCount)
    const fl = garment.issues.length
      ? [...new Set(garment.issues.map((i) => FLAW_LABEL[i.kind]))]
      : ['无']
    return { size: garment.sizeLabel, condition: cond, material: garment.spec.material, flaws: fl }
  }, [garment])

  const flawKey = flaws.join('|')

  /* 换了面料，当前工艺可能就不合规了（比如从棉改成真丝）——自动切到推荐工艺 */
  useEffect(() => {
    if (!methodAvailable(material, method).ok) setMethod(recommendedMethod(material))
  }, [material, method])

  /* 进入估价页、或改动了任何一项识别结果，都重新估一次 */
  useEffect(() => {
    if (step !== 3) return
    setEstimating(true)
    const t = setTimeout(() => setEstimating(false), 620)
    return () => clearTimeout(t)
  }, [step, service, method, material, condition, size, flawKey])

  const est = garment
    ? careEstimate({
        category: garment.category,
        material,
        service,
        method,
        condition,
        size,
        severity: severityFromFlaws(flaws),
      })
    : null

  /*
   * 三档固定价。est 一变（改了面料、成色、瑕疵），三档价格跟着重算，
   * 但用户选的那一档不重置——他从「精细护理」进来，改完信息还是「精细护理」。
   */
  const plans = useMemo(() => (est ? carePlans(est) : []), [est])
  const plan = plans.find((p) => p.key === planKey) ?? plans[1] ?? plans[0]
  const activePrice = plan?.price ?? 0

  function go(next: number) {
    setStep(next)
    setEditing(null)
    topRef.current?.scrollIntoView({ block: 'start' })
  }

  function openService(g: Garment) {
    setGarmentId(g.id)
    setSize(g.sizeLabel)
    setCondition(conditionFromScore(g.healthScore, g.wearCount))
    setMaterial(g.spec.material)
    setFlaws(g.issues.length ? [...new Set(g.issues.map((i) => FLAW_LABEL[i.kind]))] : ['无'])
    setMethod(recommendedMethod(g.spec.material))
    // 不重置 service：从价目卡带进来的 ?service= 要保留，弹窗里仍可改
    setEditing(null)
    setSheetOpen(true)
  }

  function confirmService() {
    setSheetOpen(false)
    go(2)
  }

  function placeOrder() {
    if (!garment || !est || !plan) return
    // M2：下单同步写后端；本地 useStore 仍照常更新，保证两种模式下 UI 一致
    if (remoteEnabled) {
      void remote(() =>
        careApi.createOrder({
          item: garment.name,
          service,
          price: activePrice,
          garmentIds: [garment.id],
          address,
        }),
      )
    }
    createOrder({
      service,
      garmentIds: [garment.id],
      address,
      note: `${plan.label} · ${WASH_METHOD_META[method].label} · ${size} 码 · ${CONDITION_LABEL[condition]}`,
      price: activePrice,
      pickupWindow: '明天 18:00–20:00',
      method: WASH_METHOD_META[method].label,
    })
    navigate('/deals?tab=care')
  }

  /* 服务弹窗里的起价：用推荐工艺 + 档案成色算，跟用户看到的一致 */
  const servicePreview = (s: CareService) => {
    if (!garment) return 0
    return careEstimate({
      category: garment.category,
      material: garment.spec.material,
      service: s,
      method: recommendedMethod(garment.spec.material),
      condition: conditionFromScore(garment.healthScore, garment.wearCount),
      size: garment.sizeLabel,
      severity: garment.issues.length,
    }).lo
  }

  const blocked = WASH_METHODS.map((m) => ({ ...m, ...methodAvailable(material, m.key) })).filter(
    (m) => !m.ok,
  )

  return (
    <div className="flex min-h-full flex-col pb-0" ref={topRef}>
      <PageHeader
        title="洗护估价"
        desc={`第 ${step} / ${STEPS.length} 步 · ${STEPS[step - 1]}`}
        onBack={() => (step === 1 ? navigate('/care') : go(step - 1))}
        right={
          <button
            onClick={() => navigate('/care')}
            className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
            aria-label="退出"
          >
            <X size={16} />
          </button>
        }
      />

      {/* 步骤条 */}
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

      <div className="mt-5 px-4">
        {/* ==================== 1 选衣物 ==================== */}
        {step === 1 && (
          <>
            <SectionTitle title="先选一个类别" desc="衣橱按四个板块归类，选完再挑具体哪件" />
            <CategoryBoards
              value={board}
              onChange={(k) => {
                setBoard(k)
                if (garment && boardOf(garment.category) !== k) setGarmentId(null)
              }}
              counts={counts}
            />

            {board ? (
              <div className="mt-5">
                <SectionTitle
                  title={`${BOARD_LABEL[board]} · ${inBoard.length} 件`}
                  desc="点一件，选要做的服务"
                />
                <div className="grid grid-cols-3 gap-2">
                  {inBoard.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => openService(g)}
                      className={cn(
                        'rounded-2xl p-2 text-left shadow-card transition-all active:scale-[0.98]',
                        garmentId === g.id ? 'bg-ink text-white' : 'bg-surface',
                      )}
                    >
                      <div className="relative flex h-[84px] items-center justify-center rounded-xl bg-studio/60">
                        <GarmentFlat spec={g.spec} size={50} />
                        <span className="absolute left-1 top-1 rounded-full bg-white/85 px-1.5 py-0.5 text-[8px] text-ink">
                          {CONDITION_LABEL[conditionFromScore(g.healthScore, g.wearCount)]}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-[10px] font-medium">{g.name}</div>
                      <div
                        className={cn(
                          'truncate text-[9px]',
                          garmentId === g.id ? 'text-white/55' : 'text-faint',
                        )}
                      >
                        {MATERIAL_LABEL[g.spec.material]} · {g.sizeLabel} 码
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-10 text-center">
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-ink/[0.05] text-faint">
                  <WashingMachine size={18} />
                </div>
                <p className="mt-2.5 text-[11.5px] text-muted">选一个板块</p>
                <p className="mt-1 text-[10px] text-faint">下面就会出现这个类别的衣物</p>
              </div>
            )}

            <div className="mt-5 flex items-start gap-2 rounded-2xl bg-studio/70 px-4 py-3">
              <Info size={13} className="mt-0.5 shrink-0 text-muted" />
              <p className="text-[10px] leading-relaxed text-muted">
                洗护订单按件计价。选中衣物后会先做面料识别，再给三档固定价——
                中间任何一步觉得不对，都可以退回去改。
              </p>
            </div>
          </>
        )}

        {/* ==================== 2 识别核对 ==================== */}
        {step === 2 && garment && original && (
          <>
            <div className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card">
              <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                <GarmentFlat spec={garment.spec} size={34} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{garment.name}</div>
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {CATEGORY_LABEL[garment.category]} · {garment.brand}
                </div>
              </div>
              <Badge tone="accent">{CARE_SERVICE_META[service].label}</Badge>
            </div>

            <div className="mt-3 flex items-start gap-2.5 rounded-2xl bg-accent-soft px-4 py-3">
              <Sparkles size={14} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[11px] leading-relaxed text-accent/85">
                AI 已从档案与照片里读出这四项。
                <span className="font-medium">有错就点右边的「改」</span>，改完价格会跟着变。
              </p>
            </div>

            <Card className="mt-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[12px] font-medium">识别结果</span>
                <span className="text-[9.5px] text-faint">点击任意一项可修改</span>
              </div>

              <div className="divide-y divide-line/60">
                <RecognizeRow
                  label="尺码"
                  value={`${size} 码`}
                  confidence={0.93}
                  open={editing === 'size'}
                  onToggle={() => setEditing(editing === 'size' ? null : 'size')}
                  dirty={size !== original.size}
                  note="尺码只影响工艺选择与用料，不影响成色判断。"
                >
                  {SIZES.map((s) => (
                    <Choice key={s} on={size === s} onClick={() => setSize(s)}>
                      {s}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="成色"
                  value={CONDITION_LABEL[condition]}
                  confidence={0.81}
                  open={editing === 'condition'}
                  onToggle={() => setEditing(editing === 'condition' ? null : 'condition')}
                  dirty={condition !== original.condition}
                  note="成色越旧，去渍与修复工时越多，报价会略高。"
                >
                  {CONDITIONS.map((c) => (
                    <Choice key={c} on={condition === c} onClick={() => setCondition(c)}>
                      {CONDITION_LABEL[c]}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="材质"
                  value={MATERIAL_LABEL[material]}
                  confidence={0.86}
                  open={editing === 'material'}
                  onToggle={() => setEditing(editing === 'material' ? null : 'material')}
                  dirty={material !== original.material}
                  note="材质决定能不能下水。改完下面的可选工艺会自动跟着变。"
                >
                  {MATERIALS.map((m) => (
                    <Choice key={m} on={material === m} onClick={() => setMaterial(m)}>
                      {MATERIAL_LABEL[m]}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="瑕疵"
                  value={flaws.length ? flaws.join('、') : '无'}
                  confidence={0.74}
                  open={editing === 'flaw'}
                  onToggle={() => setEditing(editing === 'flaw' ? null : 'flaw')}
                  dirty={flawKey !== original.flaws.join('|')}
                  note="漏报瑕疵会导致洗护方案出错，严重的会损伤衣物。"
                >
                  {CARE_FLAWS.map((f) => (
                    <Choice
                      key={f}
                      on={flaws.includes(f)}
                      tone={f === '无' ? 'mint' : 'ink'}
                      onClick={() =>
                        setFlaws((prev) => {
                          if (f === '无') return prev.includes('无') ? [] : ['无']
                          const next = prev.filter((x) => x !== '无')
                          return prev.includes(f) ? next.filter((x) => x !== f) : [...next, f]
                        })
                      }
                    >
                      {f}
                    </Choice>
                  ))}
                </RecognizeRow>
              </div>
            </Card>

            {/* ---- 清洗方式 ---- */}
            <Card className="mt-3">
              <div className="flex items-baseline justify-between">
                <span className="text-[12px] font-medium">清洗方式</span>
                <span className="text-[9.5px] text-faint">不同工艺价格不同</span>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                可以自己选。标「不适用」的是这件面料不能用的工艺。
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2">
                {WASH_METHODS.map((m) => {
                  const av = methodAvailable(material, m.key)
                  const on = method === m.key
                  const p = garment
                    ? careEstimate({
                        category: garment.category,
                        material,
                        service,
                        method: m.key,
                        condition,
                        size,
                        severity: severityFromFlaws(flaws),
                      }).lo
                    : 0
                  return (
                    <button
                      key={m.key}
                      disabled={!av.ok}
                      onClick={() => setMethod(m.key)}
                      className={cn(
                        'rounded-2xl border p-3 text-left transition-all',
                        !av.ok && 'cursor-not-allowed border-line bg-paper opacity-55',
                        av.ok && on && 'border-ink bg-ink text-white',
                        av.ok && !on && 'border-line bg-surface active:scale-[0.98]',
                      )}
                    >
                      <div className="flex items-baseline justify-between gap-1">
                        <span
                          className={cn(
                            'text-[12px] font-medium',
                            !av.ok && 'text-faint line-through',
                          )}
                        >
                          {m.label}
                        </span>
                        <span
                          className={cn(
                            'tabular shrink-0 text-[10.5px]',
                            on && av.ok ? 'text-white/70' : 'text-faint',
                          )}
                        >
                          {av.ok ? `${money(p)} 起` : '不适用'}
                        </span>
                      </div>
                      <div
                        className={cn(
                          'mt-0.5 text-[9.5px] leading-snug',
                          on && av.ok ? 'text-white/55' : 'text-faint',
                        )}
                      >
                        {m.desc}
                      </div>
                    </button>
                  )
                })}
              </div>

              {blocked.length > 0 && (
                <div className="mt-3 rounded-xl bg-warn/[0.08] px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-warn">
                    <Droplets size={11} />
                    {cannotWater(material)
                      ? `这件是${MATERIAL_LABEL[material]}，不能水洗`
                      : `这件是${MATERIAL_LABEL[material]}，有工艺限制`}
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {blocked.map((b) => (
                      <li key={b.key} className="text-[9.5px] leading-relaxed text-warn/85">
                        · {b.label}：{b.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-surface px-4 py-3 shadow-card">
              <BadgeCheck size={14} className="shrink-0 text-mint" />
              <p className="text-[10px] leading-relaxed text-muted">
                确认无误就往下走；有不对的，上面点「改」直接改，不用重新拍照。
              </p>
            </div>
          </>
        )}

        {/* ==================== 3 选方案 ==================== */}
        {step === 3 && garment && est && plan && (
          <>
            {/* 随时返回修改：这是估价页唯一的"后悔药"，要显眼 */}
            <button
              onClick={() => go(2)}
              className="flex w-full items-center gap-2.5 rounded-2xl bg-surface px-3.5 py-2.5 text-left shadow-card active:scale-[0.99]"
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink/[0.055] text-ink">
                <ArrowLeft size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11.5px] font-medium">改衣物信息</span>
                <span className="block truncate text-[9.5px] text-faint">
                  {garment.name} · {MATERIAL_LABEL[material]} · {CONDITION_LABEL[condition]}
                </span>
              </span>
              <span className="shrink-0 text-[9.5px] text-faint">改完自动重估</span>
            </button>

            <Card className="mt-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[11px] text-faint">
                    预估价 · {CARE_SERVICE_META[service].label} ·{' '}
                    {WASH_METHOD_META[method].label}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    {estimating ? (
                      <span className="flex items-center gap-1.5 text-[13px] text-muted">
                        <Loader2 size={14} className="animate-spin" /> 重新估价中
                      </span>
                    ) : (
                      <>
                        <span className="tabular text-[27px] font-medium leading-none tracking-tight">
                          {money(activePrice)}
                        </span>
                        <span className="text-[10px] text-faint">含上门取送</span>
                      </>
                    )}
                  </div>
                </div>
                <Badge tone="accent">
                  <Sparkles size={11} /> AI
                </Badge>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-1.5">
                {[
                  { t: '基础', v: money(est.base) },
                  { t: '面料', v: `×${est.materialFactor}` },
                  { t: '工艺', v: `×${est.methodFactor}` },
                  { t: '成色', v: `×${est.conditionFactor}` },
                ].map((x) => (
                  <div key={x.t} className="rounded-xl bg-paper px-2 py-1.5 text-center">
                    <div className="tabular truncate text-[11px] font-medium">{x.v}</div>
                    <div className="text-[9.5px] text-faint">{x.t}</div>
                  </div>
                ))}
              </div>

              <p className="mt-2.5 text-[9.5px] leading-relaxed text-faint">
                按面料、工艺、成色算出来的固定价，不是区间。已含上门取送 {money(PICKUP_FEE)}。
              </p>
            </Card>

            {/*
             * 三档方案。价格写死在卡片上，用户只在档位之间选。
             *
             * 原来的「你来定价 + 滑块 + 接单速度」已经拿掉：洗护是标准化服务，
             * 用户没有能力判断洗一件羊毛大衣该多少钱，把定价权交出去，
             * 结果一定是全滑到最低价，然后没人接单。三档固定价才是能成交的模型。
             */}
            <div className="mt-4">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[13px] font-medium">选一个方案</span>
                <span className="text-[9.5px] text-faint">价格已定，含上门取送</span>
              </div>

              <div className="space-y-2">
                {plans.map((p) => {
                  const on = p.key === planKey
                  return (
                    <button
                      key={p.key}
                      onClick={() => setPlanKey(p.key)}
                      aria-pressed={on}
                      className={cn(
                        'w-full rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.99]',
                        on
                          ? 'border-accent bg-accent-soft/60 shadow-card'
                          : 'border-line bg-surface',
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={cn(
                            'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border',
                            on ? 'border-accent bg-accent' : 'border-line bg-transparent',
                          )}
                        >
                          {on && <Check size={10} className="text-white" strokeWidth={3} />}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-medium">{p.label}</span>
                            {p.recommended && <Badge tone="accent">推荐</Badge>}
                          </div>
                          <div className="mt-0.5 text-[10px] text-muted">{p.tagline}</div>
                          <div className="mt-1.5 flex flex-wrap gap-x-1.5 gap-y-1">
                            {p.includes.map((x) => (
                              <span
                                key={x}
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 text-[9.5px]',
                                  on ? 'bg-white/70 text-accent' : 'bg-paper text-muted',
                                )}
                              >
                                {x}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <div
                            className={cn(
                              'tabular text-[17px] font-semibold leading-none',
                              on ? 'text-accent' : 'text-ink',
                            )}
                          >
                            {money(p.price)}
                          </div>
                          <div className="mt-1 text-[9.5px] text-faint">{p.eta}</div>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* ---- 明细 ---- */}
            <Card className="mt-3">
              <div className="text-[12px] font-medium">费用明细</div>
              <div className="mt-2.5 space-y-2">
                <Row
                  label={`${CARE_SERVICE_META[service].label} · ${plan.label}`}
                  value={money(Math.max(0, activePrice - PICKUP_FEE))}
                />
                <Row label="上门取送 + 分拣消毒" value={money(PICKUP_FEE)} />
                <div className="h-px bg-line" />
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium">合计</span>
                  <span className="tabular text-[18px] font-semibold">{money(activePrice)}</span>
                </div>
              </div>

              <div className="mt-3">
                <div className="mb-1.5 text-[11px] text-muted">上门地址</div>
                <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
              </div>

              <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-[9.5px] leading-relaxed text-faint">
                洗护师接单后会先做一次实物核验。若实际面料与识别结果不符，会重新报价，
                你确认后才开始洗。
              </div>
            </Card>
          </>
        )}
      </div>

      {/* ---- 底部操作栏 ---- */}
      {step > 1 && (
        <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="lg" onClick={() => go(step - 1)} className="shrink-0 px-4">
              <ArrowLeft size={15} />
            </Button>
            {step === 2 ? (
              <Button size="lg" className="flex-1" onClick={() => go(3)}>
                确认无误，选方案
                <ArrowRight size={16} />
              </Button>
            ) : (
              <Button size="lg" className="flex-1" disabled={!est || estimating} onClick={placeOrder}>
                {plan?.label ?? '确认下单'} · {money(activePrice)}
              </Button>
            )}
          </div>
          {step === 2 && (
            <p className="mt-1.5 text-center text-[9.5px] text-faint">
              以上信息不对的话，点「改」直接改，不用重新拍照
            </p>
          )}
        </div>
      )}

      {/* ---- 服务类型弹窗 ---- */}
      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="选服务"
        desc={
          garment
            ? `${CATEGORY_LABEL[garment.category]} · ${garment.brand} · ${garment.sizeLabel} 码`
            : undefined
        }
      >
        {garment && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-2xl bg-paper p-3">
              <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-white">
                <GarmentFlat spec={garment.spec} size={34} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[12.5px] font-medium">{garment.name}</div>
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {MATERIAL_LABEL[garment.spec.material]} · {garment.sizeLabel} 码 · 健康分{' '}
                  {garment.healthScore}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              {CARE_SERVICES.map((s) => {
                const Icon = s.key === 'wash' ? WashingMachine : s.key === 'care' ? Wind : Scissors
                const on = service === s.key
                return (
                  <button
                    key={s.key}
                    onClick={() => setService(s.key)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition-all',
                      on ? 'border-ink bg-ink text-white' : 'border-line bg-surface active:scale-[0.99]',
                    )}
                  >
                    <span
                      className={cn(
                        'grid h-9 w-9 shrink-0 place-items-center rounded-xl',
                        on ? 'bg-white/15 text-white' : 'bg-accent-soft text-accent',
                      )}
                    >
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium">{s.label}</span>
                      <span
                        className={cn(
                          'mt-0.5 block text-[10px] leading-snug',
                          on ? 'text-white/60' : 'text-faint',
                        )}
                      >
                        {s.desc}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="tabular block text-[13px] font-semibold">
                        {money(servicePreview(s.key))}
                      </span>
                      <span className={cn('block text-[9px]', on ? 'text-white/50' : 'text-faint')}>
                        起
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>

            <Button size="lg" className="w-full" onClick={confirmService}>
              <Camera size={15} /> 确认 · 开始识别
            </Button>
            <p className="text-center text-[9.5px] leading-relaxed text-faint">
              选完先做面料识别，识别结果你可以逐项修改
            </p>
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-[11.5px]">
      <span className="text-muted">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  )
}
