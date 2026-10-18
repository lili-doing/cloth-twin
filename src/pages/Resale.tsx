import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BadgeCheck, Loader2, Recycle, TrendingDown } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Card, HealthRing, SectionTitle } from '../components/ui'
import { ai } from '../services/ai'
import type { ResaleQuote } from '../types'
import { cn, daysAgo, money, uid } from '../lib/utils'

export default function Resale() {
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const updateGarment = useStore((s) => s.updateGarment)
  const addCareEvent = useStore((s) => s.addCareEvent)

  const [selectedId, setSelectedId] = useState<string | null>(params.get('g') ?? garments[0]?.id ?? null)
  const [quote, setQuote] = useState<ResaleQuote | null>(null)
  const [loading, setLoading] = useState(false)

  const garment = garments.find((g) => g.id === selectedId) ?? null
  const listed = garments.filter((g) => g.listedForResale)

  useEffect(() => {
    if (!garment) return
    let alive = true
    setLoading(true)
    setQuote(null)
    ai.quoteResale(garment)
      .then((q) => {
        if (alive) setQuote(q)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [garment])

  function list() {
    if (!garment) return
    updateGarment(garment.id, { listedForResale: true })
    addCareEvent(garment.id, {
      id: uid('c'),
      at: new Date().toISOString(),
      kind: 'transfer',
      note: `已提交二手挂售，平台估价 ${money(quote?.estimate ?? 0)}`,
      by: '用户',
    })
  }

  return (
    <div className="space-y-5 px-4 pb-6">
      <div>
        <SectionTitle title="选择要估价的衣物" desc="成色、折旧与瑕疵共同决定残值" />
        <div className="space-y-2">
          {garments.map((g) => (
            <button
              key={g.id}
              onClick={() => setSelectedId(g.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-all',
                selectedId === g.id ? 'border-ink bg-surface shadow-card' : 'border-line bg-surface hover:border-ink/25',
              )}
            >
              <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg bg-studio/60">
                <GarmentFlat spec={g.spec} size={38} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{g.name}</div>
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {g.brand} · 购入 {daysAgo(g.purchasedAt)} 天 · 原价 {money(g.price)}
                </div>
                <div className="mt-1 flex gap-1.5">
                  {g.issues.length > 0 && <Badge tone="warn">{g.issues.length} 处瑕疵</Badge>}
                  {g.listedForResale && <Badge tone="accent">挂售中</Badge>}
                </div>
              </div>
              <HealthRing score={g.healthScore} size={38} />
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-5">
        {garment && (
          <Card>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[12px] text-faint">AI 残值估价</div>
                <div className="mt-1 flex items-baseline gap-2">
                  {loading || !quote ? (
                    <Loader2 size={18} className="animate-spin text-muted" />
                  ) : (
                    <>
                      <span className="tabular text-[32px] font-medium leading-none tracking-tight">
                        {money(quote.estimate)}
                      </span>
                      <span className="text-[11.5px] text-faint">
                        区间 {money(quote.low)} – {money(quote.high)}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <Badge tone="accent">
                <BadgeCheck size={11} /> {ai.label}
              </Badge>
            </div>

            {quote && (
              <>
                <div className="mt-5 space-y-2.5">
                  <Row label="原价" value={money(quote.original)} />
                  <Row label="年限折旧" value={`× ${quote.depreciation.toFixed(2)}`} negative />
                  <Row label="成色系数" value={`× ${quote.conditionFactor.toFixed(2)}`} />
                  <div className="flex items-center justify-between border-t border-line pt-2.5 text-[12.5px]">
                    <span className="text-muted">综合残值率</span>
                    <span className="tabular font-medium">
                      {((quote.estimate / quote.original) * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="mt-4 rounded-xl bg-paper p-3.5">
                  <div className="mb-2 text-[11.5px] font-medium">估价依据</div>
                  <ul className="space-y-1.5">
                    {quote.reasons.map((r, i) => (
                      <li key={i} className="flex gap-2 text-[11px] leading-relaxed text-muted">
                        <TrendingDown size={11} className="mt-0.5 shrink-0 text-faint" />
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex gap-2">
                  <Button
                    className="flex-1"
                    icon={<Recycle size={14} />}
                    disabled={garment.listedForResale}
                    onClick={list}
                  >
                    {garment.listedForResale ? '已挂售' : '一键挂售'}
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => window.print()}>
                    导出估价单
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}

        <Card>
          <SectionTitle title="平台在售" desc="回收后经质检重新上架，延长衣物生命周期" />
          {listed.length === 0 ? (
            <div className="py-6 text-center text-[11.5px] text-faint">还没有挂售的衣物</div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {listed.map((g) => (
                <div key={g.id} className="rounded-xl border border-line p-2">
                  <div className="flex h-[72px] items-center justify-center rounded-lg bg-studio/60">
                    <GarmentFlat spec={g.spec} size={44} />
                  </div>
                  <div className="mt-1.5 truncate text-[10.5px]">{g.name}</div>
                  <div className="text-[10px] text-faint">成色 {g.healthScore}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="bg-accent-soft">
          <div className="text-[12px] font-medium text-accent">环保账</div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-accent/85">
            一件棉质 T 恤多穿 9 个月，约减少 5–8 kg CO₂e。平台的回收与转售链路，
            本质是把「丢弃」变成「继续穿」——这也是档案存在的意义。
          </p>
        </Card>
      </div>
    </div>
  )
}

function Row({ label, value, negative }: { label: string; value: string; negative?: boolean }) {
  return (
    <div className="flex items-center justify-between text-[11.5px]">
      <span className="text-muted">{label}</span>
      <span className={cn('tabular', negative ? 'text-warn' : 'text-ink')}>{value}</span>
    </div>
  )
}
