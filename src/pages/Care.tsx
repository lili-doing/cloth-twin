import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Loader2, Sparkles, Truck, WashingMachine } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Card, Field, Progress, SectionTitle, inputCls } from '../components/ui'
import { ai } from '../services/ai'
import { MATERIAL_LABEL, type CareQuote, type MaterialKind, type MaterialReading } from '../types'
import { cn, money } from '../lib/utils'

type Urgency = 'standard' | 'express' | 'urgent'

const URGENCY: { value: Urgency; label: string; hint: string }[] = [
  { value: 'standard', label: '标准', hint: '48 小时内送回' },
  { value: 'express', label: '加急', hint: '24 小时内送回' },
  { value: 'urgent', label: '特急', hint: '当日取送' },
]

export default function Care() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const createOrder = useStore((s) => s.createOrder)

  const [selectedId, setSelectedId] = useState<string | null>(params.get('g') ?? garments[0]?.id ?? null)
  const [reading, setReading] = useState<MaterialReading | null>(null)
  const [quote, setQuote] = useState<CareQuote | null>(null)
  const [urgency, setUrgency] = useState<Urgency>('standard')
  const [override, setOverride] = useState<MaterialKind | ''>('')
  const [loading, setLoading] = useState(false)
  const [address, setAddress] = useState('桃李苑 6 号楼 412')
  const [placed, setPlaced] = useState<string | null>(null)

  const garment = useMemo(() => garments.find((g) => g.id === selectedId) ?? null, [garments, selectedId])

  useEffect(() => {
    if (!garment) return
    let alive = true
    setLoading(true)
    setReading(null)
    ai.detectMaterial({
      category: garment.category,
      color: garment.spec.color,
      pattern: garment.spec.pattern,
      declared: override || undefined,
    })
      .then((r) => {
        if (alive) setReading(r)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [garment, override])

  useEffect(() => {
    if (!garment) return
    let alive = true
    ai.quoteCare({ garment, urgency }).then((q) => {
      if (alive) setQuote(q)
    })
    return () => {
      alive = false
    }
  }, [garment, urgency])

  function placeOrder() {
    if (!garment || !quote) return
    const order = createOrder({
      service: 'wash',
      garmentIds: [garment.id],
      address,
      note: `${MATERIAL_LABEL[(override || reading?.material) as MaterialKind] ?? ''}洗护 · ${URGENCY.find((u) => u.value === urgency)?.label}`,
      price: quote.total,
      pickupWindow: urgency === 'urgent' ? '今天 18:00–20:00' : '明天 18:00–20:00',
    })
    setPlaced(order.code)
    setTimeout(() => navigate('/orders'), 900)
  }

  return (
    <div className="space-y-5 px-4 pb-6">
      <div>
        <SectionTitle title="选择衣物" desc="档案里的面料、瑕疵与洗护记录会直接进入估价模型" />
        <div className="grid grid-cols-4 gap-2">
          {garments.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setSelectedId(g.id)
                setOverride('')
                setPlaced(null)
              }}
              className={cn(
                'rounded-xl border p-1.5 transition-all',
                selectedId === g.id ? 'border-ink bg-surface shadow-card' : 'border-line bg-surface hover:border-ink/25',
              )}
            >
              <div className="flex h-[76px] items-center justify-center rounded-lg bg-studio/60">
                <GarmentFlat spec={g.spec} size={48} />
              </div>
              <div className="mt-1.5 truncate text-[10.5px]">{g.name}</div>
            </button>
          ))}
        </div>
      </div>

      {garment && (
        <div className="grid gap-5">
          <div className="space-y-5">
            <Card>
              <SectionTitle
                title="面料识别"
                desc="基于图像特征与品类先验，可人工修正"
                action={<Badge tone="accent"><Sparkles size={11} /> {ai.label}</Badge>}
              />
              {loading || !reading ? (
                <div className="flex items-center gap-2 py-8 text-[12px] text-muted">
                  <Loader2 size={14} className="animate-spin" /> 正在识别…
                </div>
              ) : (
                <>
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[20px] font-medium tracking-tight">
                        {MATERIAL_LABEL[reading.material]}
                      </div>
                      <div className="mt-1 text-[11.5px] text-faint">置信度 {reading.confidence.toFixed(2)}</div>
                    </div>
                    <div className="w-28">
                      <Progress value={reading.confidence * 100} tone={reading.confidence > 0.75 ? 'accent' : 'warn'} />
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {reading.careLabels.map((l) => (
                      <div key={l} className="rounded-lg bg-paper px-2.5 py-2 text-center text-[11px] text-muted">
                        {l}
                      </div>
                    ))}
                  </div>

                  <ul className="mt-4 space-y-1.5">
                    {reading.notes.map((n, i) => (
                      <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-muted">
                        <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ink/25" />
                        {n}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-4 flex items-center gap-2">
                    <span className="text-[11.5px] text-faint">人工修正面料</span>
                    <select
                      value={override}
                      onChange={(e) => setOverride(e.target.value as MaterialKind | '')}
                      className={`${inputCls} h-8 w-32 py-0 text-[12px]`}
                    >
                      <option value="">自动识别</option>
                      {(Object.keys(MATERIAL_LABEL) as MaterialKind[]).map((m) => (
                        <option key={m} value={m}>
                          {MATERIAL_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </Card>

            <Card>
              <SectionTitle title="时效" desc="不同时效对应不同排期成本" />
              <div className="grid grid-cols-3 gap-2">
                {URGENCY.map((u) => (
                  <button
                    key={u.value}
                    onClick={() => setUrgency(u.value)}
                    className={cn(
                      'rounded-xl border px-3 py-3 text-left transition-colors',
                      urgency === u.value ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink/30',
                    )}
                  >
                    <div className="text-[12.5px] font-medium">{u.label}</div>
                    <div className={cn('mt-0.5 text-[10.5px]', urgency === u.value ? 'text-white/60' : 'text-faint')}>
                      {u.hint}
                    </div>
                  </button>
                ))}
              </div>

              <div className="mt-4">
                <Field label="上门地址">
                  <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
                </Field>
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            <Card>
              <SectionTitle title="预估费用" desc="每一分钱都能对上账" />
              {quote ? (
                <>
                  <div className="flex items-end justify-between">
                    <span className="text-[12px] text-muted">合计</span>
                    <span className="tabular text-[28px] font-medium leading-none">{money(quote.total)}</span>
                  </div>
                  <div className="mt-4 space-y-2">
                    {quote.breakdown.map((b) => (
                      <div key={b.label} className="flex items-center justify-between text-[11.5px]">
                        <span className="text-muted">{b.label}</span>
                        <span className={cn('tabular', b.value > 0 ? 'text-ink' : 'text-faint')}>
                          {b.value > 0 ? `+${money(b.value)}` : money(0)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 rounded-lg bg-paper px-3 py-2 text-[10.5px] leading-relaxed text-faint">
                    系数说明：基础价 {money(quote.base)} × 面料 {quote.materialFactor} × 污损{' '}
                    {quote.damageFactor.toFixed(2)} × 时效 {quote.urgency}
                  </div>
                </>
              ) : (
                <div className="py-8 text-center text-[12px] text-faint">计算中…</div>
              )}

              <Button
                className="mt-5 w-full"
                icon={placed ? <Check size={15} /> : <Truck size={15} />}
                disabled={!!placed || !quote}
                onClick={placeOrder}
              >
                {placed ? `已下单 ${placed}` : '确认下单'}
              </Button>
            </Card>

            <Card className="bg-paper">
              <div className="flex items-center gap-2 text-[12px] font-medium">
                <WashingMachine size={14} /> 这件衣物的洗护历史
              </div>
              <div className="mt-3 space-y-2">
                {garment.careLog.slice(0, 4).map((c) => (
                  <div key={c.id} className="flex items-start gap-2 text-[11px]">
                    <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ink/25" />
                    <span className="flex-1 text-muted">{c.note}</span>
                  </div>
                ))}
              </div>
              {garment.issues.length > 0 && (
                <div className="mt-3 border-t border-line pt-3 text-[11px] text-warn">
                  有 {garment.issues.length} 处瑕疵，已计入污损加价
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
