import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Info,
  Leaf,
  Package,
  Receipt,
  Recycle,
  Truck,
} from 'lucide-react'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, Empty, Sheet, Tabs } from '../components/ui'
import { useStore } from '../store/useStore'
import {
  CONDITION_LABEL,
  TRADED_GARMENT_IDS,
  TRADE_FLOW,
  TRADE_STAGE_LABEL,
  TRADES,
  type Trade,
  type TradeStage,
} from '../data/secondhand'
import { myTrades } from '../lib/resale'
import { buildCarbonLedger } from '../lib/carbon'
import { resale } from '../lib/api'
import { remote, remoteEnabled } from '../lib/remote'
import { cn, dateTime, money } from '../lib/utils'

type Filter = 'active' | 'done' | 'all'

/** 后端 /api/resale/trades 的原始记录；下单流程（M4）接入后会逐渐变多 */
interface ServerTrade {
  id: string
  buyerId?: string
  listingId?: string
  status?: string
  createdAt?: number
}

const TONE: Record<TradeStage, 'neutral' | 'accent' | 'warn' | 'danger' | 'ink'> = {
  listed: 'neutral',
  ordered: 'warn',
  shipped: 'accent',
  inspecting: 'ink',
  settling: 'accent',
  done: 'neutral',
  cancelled: 'danger',
}

/** 每个阶段给卖家一句"现在该干嘛"，比只显示状态有用 */
const ACTION: Partial<Record<TradeStage, { label: string; hint: string }>> = {
  ordered: { label: '去寄件', hint: '超时会自动取消订单' },
  shipped: { label: '查看物流', hint: '包裹在途' },
  inspecting: { label: '查看查验', hint: '核验成色与瑕疵' },
  settling: { label: '催促打款', hint: '买家已确认收货' },
  done: { label: '再卖一件', hint: '这笔已结算' },
}

export default function Trades({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate()
  const location = useLocation()
  /** 从商品详情「我想要」跳过来时带的一句反馈，只读一次 */
  const wanted = (location.state as { wanted?: string; remote?: boolean } | null)?.wanted
  const garments = useStore((s) => s.garments)
  const donations = useStore((s) => s.donations)
  /*
   * 原来这里写死 '23.4 kg'——一个永远不动的数字。
   * 现在和「碳足迹账单」共用同一份计算：成交一笔、捐一件、多穿一次都会变。
   */
  const ledger = useMemo(() => buildCarbonLedger(garments, donations), [garments, donations])
  const [filter, setFilter] = useState<Filter>('active')
  const [openId, setOpenId] = useState<string | null>(null)
  /** 服务端交易台账：VITE_USE_API=false 时保持空数组，完全不发起请求 */
  const [serverTrades, setServerTrades] = useState<ServerTrade[]>([])

  useEffect(() => {
    if (!remoteEnabled) return
    void remote(() => resale.listTrades()).then((r) => {
      const rows = (r as { items?: ServerTrade[] } | null)?.items
      setServerTrades(Array.isArray(rows) ? rows : [])
    })
  }, [])

  /** 真实挂牌的衣物排在最前面，演示数据补在后面 */
  const all = useMemo(() => {
    // 同一件衣服只留一条：交易台账里的真实阶段（待寄出/核验中/结算中）比
    // 衣橱派生的「已挂牌」更靠后，所以以 TRADES 为准，剔掉 mine 里重复的那条。
    const mine = myTrades(garments).filter((t) => !t.garmentId || !TRADED_GARMENT_IDS.has(t.garmentId))
    return [...TRADES, ...mine]
  }, [garments])

  const list = useMemo(() => {
    const sorted = [...all].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    if (filter === 'active') return sorted.filter((t) => !['done', 'cancelled'].includes(t.stage))
    if (filter === 'done') return sorted.filter((t) => t.stage === 'done')
    return sorted
  }, [filter, all])

  const activeCount = all.filter((t) => !['done', 'cancelled'].includes(t.stage)).length
  const settled = all.filter((t) => t.stage === 'done').reduce((s, t) => s + t.net, 0)
  const trade = all.find((t) => t.id === openId) ?? null

  return (
    <div className="pb-6">
      {!embedded && (
        <PageHeader
          title="二手交易"
          desc={`${activeCount} 笔进行中 · 累计到手 ${money(settled)}`}
          back
        />
      )}

      <div className="px-4">
        {/* 从「我想要」过来的即时反馈 */}
        {wanted && (
          <div className="mb-3 flex items-start gap-2 rounded-2xl bg-mint-soft px-3.5 py-3">
            <Info size={13} className="mt-0.5 shrink-0 text-mint" />
            <p className="text-[10.5px] leading-relaxed text-mint/90">
              已收到你对「<span className="font-medium">{wanted}</span>」的购买意向。
              {remoteEnabled
                ? '后端交易台账见下方，卖家确认后会推进查验与发货。'
                : '当前为本地演示，未写入后端；开启 VITE_USE_API=true 后会自动出现在下方服务端台账。'}
            </p>
          </div>
        )}

        {/* 汇总 */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { t: '进行中', v: String(activeCount), icon: Clock },
            { t: '累计到手', v: money(settled), icon: Receipt },
            { t: '累计减碳', v: `${ledger.total.toFixed(1)} kg`, icon: Leaf },
          ].map((x) => (
            <div key={x.t} className="rounded-2xl bg-surface p-3 shadow-card">
              <x.icon size={13} className="text-faint" />
              <div className="mt-1.5 truncate text-[14px] font-semibold tracking-tight">{x.v}</div>
              <div className="text-[9.5px] text-faint">{x.t}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between">
          <Tabs
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'active', label: `进行中 ${activeCount}` },
              { value: 'done', label: '已完成' },
              { value: 'all', label: '全部' },
            ]}
          />
          <button
            onClick={() => navigate('/publish')}
            className="flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1.5 text-[11px] font-medium text-accent"
          >
            <Recycle size={12} /> 再发一件
          </button>
        </div>

        <div className="mt-3 space-y-3">
          {list.length === 0 ? (
            <Empty
              title="这里还没有交易"
              desc="在商城发一件闲置，成交后会在这里跟进查验、发货与打款。"
              action={
                <Button size="sm" onClick={() => navigate('/publish')}>
                  去发闲置
                </Button>
              }
            />
          ) : (
            list.map((t) => <TradeCard key={t.id} trade={t} onOpen={() => setOpenId(t.id)} />)
          )}
        </div>

        <div className="mt-4 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
          <strong className="font-medium text-ink">资金怎么走</strong>
          <br />
          买家付款后钱先托管在平台，你寄出 → 平台查验 → 买家确认收货，
          24 小时内打款到微信零钱。任一环节不通过，钱原路退回买家。
        </div>

        {/* 灰度接线：开启 VITE_USE_API 后展示后端真实交易台账，失败则整块不出现 */}
        {serverTrades.length > 0 && (
          <div className="mt-4 rounded-3xl bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium">服务端交易台账</span>
              <Badge tone="mint">/api</Badge>
            </div>
            <div className="mt-2.5 space-y-2">
              {serverTrades.slice(0, 8).map((t) => {
                const ts = Number(t.createdAt)
                return (
                  <div key={t.id} className="flex items-center gap-2 text-[10.5px]">
                    <span className="tabular min-w-0 flex-1 truncate text-faint">
                      CT-{t.id.slice(0, 8).toUpperCase()}
                    </span>
                    <span className="text-muted">{t.status ?? 'created'}</span>
                    <span className="tabular text-faint">
                      {Number.isFinite(ts) && ts > 0 ? dateTime(new Date(ts).toISOString()) : '—'}
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="mt-2.5 text-[9.5px] leading-relaxed text-faint">
              来自后端 /api/resale/trades 的原始记录，与上方本地演示交易分开统计；
              下单流程接入后新记录会自动出现在这里。
            </div>
          </div>
        )}
      </div>

      {/* 详情 */}
      <Sheet open={!!trade} onClose={() => setOpenId(null)} title="交易详情" desc={trade?.code}>
        {trade && <TradeDetail trade={trade} />}
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function TradeCard({ trade, onOpen }: { trade: Trade; onOpen: () => void }) {
  const idx = TRADE_FLOW.findIndex((f) => f.key === trade.stage)
  const finished = trade.stage === 'done'
  const action = ACTION[trade.stage]

  return (
    <div className="overflow-hidden rounded-3xl bg-surface shadow-card">
      <button onClick={onOpen} className="block w-full p-4 text-left active:opacity-90">
        <div className="flex items-center justify-between gap-2">
          <span className="tabular text-[10.5px] text-faint">{trade.code}</span>
          <Badge tone={TONE[trade.stage]}>{TRADE_STAGE_LABEL[trade.stage]}</Badge>
        </div>

        <div className="mt-2.5 flex items-center gap-3">
          <div className="flex h-[62px] w-[52px] shrink-0 items-center justify-center rounded-xl bg-studio/60">
            <GarmentFlat spec={trade.spec} size={36} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium">
              {/* 自己建的全新档案常常没填品牌，写"未标注"只是噪音 */}
              {trade.brand && trade.brand !== '未标注' ? `${trade.name} · ${trade.brand}` : trade.name}
            </div>
            <div className="mt-0.5 text-[10.5px] text-faint">
              {trade.size} 码 · {CONDITION_LABEL[trade.condition]}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="tabular text-[14px] font-semibold">{money(trade.price)}</span>
              <span className="text-[9.5px] text-faint">到手 {money(trade.net)}</span>
            </div>
          </div>
        </div>

        {/* 进度轨 */}
        {!finished && (
          <div className="mt-4">
            <div className="flex items-center">
              {TRADE_FLOW.map((f, i) => {
                const done = i < idx
                const now = i === idx
                return (
                  <div key={f.key} className="flex flex-1 items-center last:flex-none">
                    <div className="flex flex-col items-center gap-1">
                      <div
                        className={cn(
                          'grid h-[18px] w-[18px] place-items-center rounded-full border text-[8px]',
                          done && 'border-ink bg-ink text-white',
                          now && 'border-accent bg-accent text-white',
                          !done && !now && 'border-line bg-paper text-transparent',
                        )}
                      >
                        {done ? <Check size={9} /> : <span className="h-1 w-1 rounded-full bg-current" />}
                      </div>
                      <span
                        className={cn(
                          'text-[8.5px]',
                          now ? 'font-medium text-ink' : done ? 'text-muted' : 'text-faint',
                        )}
                      >
                        {f.label}
                      </span>
                    </div>
                    {i < TRADE_FLOW.length - 1 && (
                      <div
                        className={cn('mx-1 mb-3 h-px flex-1', i < idx ? 'bg-ink' : 'bg-line')}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {trade.note && (
          <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-[10.5px] leading-relaxed text-muted">
            {trade.note}
          </div>
        )}
      </button>

      {action && (
        <div className="flex items-center gap-2 border-t border-line/70 px-4 py-2.5">
          <span className="min-w-0 flex-1 truncate text-[9.5px] text-faint">{action.hint}</span>
          <button
            onClick={trade.stage === 'done' ? () => undefined : onOpen}
            className="flex shrink-0 items-center gap-0.5 rounded-full bg-ink px-3 py-1.5 text-[11px] font-medium text-white active:scale-[0.98]"
          >
            {action.label} <ChevronRight size={11} />
          </button>
        </div>
      )}
    </div>
  )
}

function TradeDetail({ trade }: { trade: Trade }) {
  const idx = TRADE_FLOW.findIndex((f) => f.key === trade.stage)
  const fee = Math.round(trade.price * 0.05)
  const ship = trade.price - fee - trade.net

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-paper p-3">
        <div className="flex h-[68px] w-[56px] shrink-0 items-center justify-center rounded-xl bg-studio/70">
          <GarmentFlat spec={trade.spec} size={40} />
        </div>
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-medium">{trade.name}</div>
          <div className="text-[10.5px] text-faint">
            {trade.brand && trade.brand !== '未标注' ? `${trade.brand} · ` : ''}
            {trade.size} 码 · {CONDITION_LABEL[trade.condition]}
          </div>
          <div className="mt-1 flex gap-1">
            <Badge tone={TONE[trade.stage]}>{TRADE_STAGE_LABEL[trade.stage]}</Badge>
            {idx >= 3 && (
              <Badge tone="mint">
                <BadgeCheck size={9} /> 已验真
              </Badge>
            )}
          </div>
        </div>
      </div>

      <Card>
        <div className="text-[11.5px] font-medium">结算明细</div>
        <div className="mt-2.5 space-y-2">
          <DetailRow label="挂牌价" value={money(trade.price)} />
          <DetailRow label="平台服务费 5%" value={`− ${money(fee)}`} />
          <DetailRow label="运费" value={`− ${money(ship)}`} />
          <div className="h-px bg-line" />
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-medium">到手</span>
            <span className="tabular text-[16px] font-semibold text-mint">{money(trade.net)}</span>
          </div>
        </div>
      </Card>

      <Card>
        <div className="text-[11.5px] font-medium">流程</div>
        <div className="mt-3 space-y-3">
          {TRADE_FLOW.map((f, i) => {
            const done = i <= idx || trade.stage === 'done'
            const now = i === idx && trade.stage !== 'done'
            return (
              <div key={f.key} className="flex items-start gap-3">
                <div
                  className={cn(
                    'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full',
                    done ? 'bg-ink text-white' : 'bg-ink/[0.07] text-faint',
                  )}
                >
                  {done ? <Check size={10} /> : <span className="h-1 w-1 rounded-full bg-current" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cn('text-[11.5px]', now && 'font-medium')}>{f.label}</span>
                    {now && <Badge tone="accent">进行中</Badge>}
                  </div>
                  {now && trade.note && (
                    <div className="mt-0.5 text-[10.5px] leading-relaxed text-faint">{trade.note}</div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted">挂牌时间</span>
          <span className="tabular">{dateTime(trade.createdAt)}</span>
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px]">
          <span className="text-muted">交易单号</span>
          <button
            onClick={() => navigator.clipboard?.writeText(trade.code)}
            className="flex items-center gap-1 text-[11px] text-accent"
          >
            <span className="tabular">{trade.code}</span>
            <Copy size={10} />
          </button>
        </div>
        {trade.buyer && (
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className="text-muted">买家</span>
            <span>{trade.buyer}</span>
          </div>
        )}
      </Card>

      {trade.stage === 'ordered' && (
        <Button size="lg" className="w-full" icon={<Truck size={15} />}>
          去寄件
        </Button>
      )}
      {trade.stage === 'done' && (
        <Button size="lg" variant="outline" className="w-full" icon={<Package size={15} />}>
          再卖一件
        </Button>
      )}
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-muted">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  )
}
