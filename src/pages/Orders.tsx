import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, MapPin, Package, Star, User } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, Empty, Sheet } from '../components/ui'
import { SERVICE_LABEL, STATUS_LABEL, type OrderStatus } from '../types'
import { cn, dateTime, money } from '../lib/utils'

const FLOW: OrderStatus[] = ['pending', 'accepted', 'picked', 'processing', 'ready', 'delivering', 'done']

const STATUS_TONE: Record<OrderStatus, 'neutral' | 'accent' | 'warn' | 'danger' | 'ink'> = {
  pending: 'warn',
  accepted: 'accent',
  picked: 'accent',
  processing: 'ink',
  ready: 'accent',
  delivering: 'accent',
  done: 'neutral',
  cancelled: 'danger',
}

export default function Orders({
  embedded = false,
  mode,
}: {
  /** 嵌进「我的交易」时不再画自己的页头 */
  embedded?: boolean
  /** 指定了就看单一分区，不再显示洗护/购物切换 */
  mode?: 'care' | 'buy'
} = {}) {
  const navigate = useNavigate()
  const orders = useStore((s) => s.orders)
  const purchases = useStore((s) => s.purchases)
  const garments = useStore((s) => s.garments)
  const agents = useStore((s) => s.agents)
  const advanceOrder = useStore((s) => s.advanceOrder)
  const assignAgent = useStore((s) => s.assignAgent)

  const [openId, setOpenId] = useState<string | null>(null)
  /** 洗护和购物分开看，默认洗护 */
  const [tab, setTab] = useState<'care' | 'buy'>('care')
  const active = mode ?? tab
  const order = orders.find((o) => o.id === openId) ?? null
  const agent = agents.find((a) => a.id === order?.agentId)
  const items = order ? garments.filter((g) => order.garmentIds.includes(g.id)) : []
  const idx = order ? FLOW.indexOf(order.status) : -1

  return (
    <div className="pb-6">
      {!embedded && (
        <PageHeader
          title="我的订单"
          desc={
            active === 'care'
              ? `${orders.length} 单 · 取件、洗护、送回全链路可追溯`
              : `${purchases.length} 单 · 买回来的衣服已经进衣橱`
          }
          backTo="/me"
        />
      )}

      {/* 洗护和购物是两条线，混在一串里会分不清哪笔在洗、哪笔在寄 */}
      {!mode && (
        <div className="px-4">
          <div className="flex gap-1 rounded-[18px] bg-ink/[0.055] p-1">
            {(['care', 'buy'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={cn(
                  'flex-1 rounded-[14px] py-2 text-[12px] transition-all',
                  tab === k ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted',
                )}
              >
                {k === 'care' ? '洗护' : '购物'}
                <span className="ml-1 tabular text-[10px] text-faint">
                  {k === 'care' ? orders.length : purchases.length}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {active === 'buy' && (
        <div className="mt-3 space-y-3 px-4">
          {purchases.length === 0 ? (
            <Card className="py-10 text-center">
              <p className="text-[11.5px] text-muted">还没有买过东西</p>
              <Button variant="soft" className="mt-3" size="sm" onClick={() => navigate('/shop')}>
                去商城逛逛
              </Button>
            </Card>
          ) : (
            purchases.map((p) => (
              <div key={p.id} className="rounded-3xl bg-surface p-4 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="tabular text-[11px] text-faint">{p.code}</span>
                  <Badge tone={p.status === 'done' ? 'neutral' : 'mint'}>
                    {p.status === 'paid' ? '已付款' : p.status === 'shipping' ? '待收货' : '已完成'}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <div className="flex -space-x-2">
                    {p.items.slice(0, 3).map((it) => (
                      <div
                        key={it.id}
                        className="grid h-11 w-11 place-items-center rounded-2xl bg-studio/80 ring-2 ring-white"
                      >
                        {it.spec ? (
                          <GarmentFlat spec={it.spec} size={30} />
                        ) : (
                          <Package size={16} className="text-faint" />
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">
                      {p.items[0]?.name}
                      {p.items.length > 1 && ` 等 ${p.items.length} 件`}
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-faint">
                      {dateTime(p.createdAt)} · 已进衣橱
                    </div>
                  </div>
                  <span className="tabular shrink-0 text-[14px] font-semibold">{money(p.total)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {active === 'care' && (
      <div className="mt-3 space-y-3 px-4">
        {orders.map((o) => (
          <button
            key={o.id}
            onClick={() => setOpenId(o.id)}
            className="block w-full rounded-3xl bg-surface p-4 text-left shadow-card active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="tabular text-[11px] text-faint">{o.code}</span>
              <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="flex -space-x-2">
                {garments
                  .filter((g) => o.garmentIds.includes(g.id))
                  .slice(0, 3)
                  .map((g) => (
                    <div
                      key={g.id}
                      className="grid h-11 w-11 place-items-center rounded-2xl bg-studio/80 ring-2 ring-white"
                    >
                      <GarmentFlat spec={g.spec} size={30} />
                    </div>
                  ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">
                  {SERVICE_LABEL[o.service]} · {o.garmentIds.length} 件
                </div>
                <div className="mt-0.5 truncate text-[10.5px] text-faint">
                  {o.pickupWindow} · {dateTime(o.createdAt)}
                </div>
              </div>
              <span className="tabular shrink-0 text-[14px] font-semibold">{money(o.price)}</span>
            </div>
          </button>
        ))}
        {orders.length === 0 && <Empty title="暂无订单" desc="到洗护估价页发起第一单。" />}
      </div>
      )}

      <Sheet
        open={!!order}
        onClose={() => setOpenId(null)}
        title={order ? `${SERVICE_LABEL[order.service]} · ${items.length} 件` : ''}
        desc={order ? `${order.code} · ${money(order.price)}` : ''}
        footer={
          order ? (
            order.status === 'done' ? (
              /*
               * 洗完不是终点。档案已经回写了（健康分 +4、洗护次数 +1），
               * 用户此刻最可能想做两件事：看看这件现在什么状态、趁状态好挂出去卖。
               * 原来这一屏到底就断了，只有一句"已完成"。
               */
              <div className="flex gap-2">
                <Button
                  variant="soft"
                  className="flex-1"
                  onClick={() => {
                    const g = items[0]
                    setOpenId(null)
                    navigate(g ? `/wardrobe/${g.id}` : '/wardrobe')
                  }}
                >
                  看档案
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    setOpenId(null)
                    navigate('/resale/sell')
                  }}
                >
                  挂到橱窗卖
                </Button>
              </div>
            ) : order.status === 'cancelled' ? undefined : (
              <Button
                className="w-full"
                icon={<ArrowRight size={15} />}
                onClick={() => advanceOrder(order.id)}
              >
                推进到下一步
              </Button>
            )
          ) : undefined
        }
      >
        {order && (
          <div className="space-y-4">
            {/* 竖排进度 */}
            <div className="rounded-3xl bg-paper p-4">
              {FLOW.map((s, i) => {
                const done = i <= idx
                const current = i === idx
                return (
                  <div key={s} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className={cn(
                          'grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-medium',
                          current
                            ? 'bg-accent text-white'
                            : done
                              ? 'bg-ink text-white'
                              : 'bg-ink/[0.07] text-faint',
                        )}
                      >
                        {i + 1}
                      </div>
                      {i < FLOW.length - 1 && (
                        <div className={cn('my-0.5 w-px flex-1', done ? 'bg-ink/30' : 'bg-line')} />
                      )}
                    </div>
                    <div className={cn('pb-3 text-[12px]', done ? 'text-ink' : 'text-faint')}>
                      {STATUS_LABEL[s]}
                      {current && <span className="ml-1.5 text-[10px] text-accent">当前</span>}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* 洗完才评得上：评价说的是这一次的取送和工艺，不是这件衣服 */}
            {order.status === 'done' && <CareRatingBlock orderId={order.id} />}

            <div className="rounded-3xl bg-paper p-4">
              <div className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium">
                <Package size={13} /> 衣物
              </div>
              <div className="space-y-2">
                {items.map((g) => (
                  <div key={g.id} className="flex items-center gap-3">
                    <div className="flex h-11 w-9 items-center justify-center rounded-xl bg-white">
                      <GarmentFlat spec={g.spec} size={26} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px]">{g.name}</div>
                      <div className="text-[10px] text-faint">{g.brand}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-3xl bg-paper p-4">
              <div className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium">
                <User size={13} /> 服务信息
              </div>
              <div className="space-y-2 text-[11.5px]">
                <div className="flex justify-between">
                  <span className="text-faint">代理</span>
                  <span>{agent ? `${agent.name} · ${agent.campus}` : '待分配'}</span>
                </div>
                {order.method && (
                  <div className="flex justify-between">
                    <span className="text-faint">清洗方式</span>
                    <span>{order.method}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-faint">取件时段</span>
                  <span>{order.pickupWindow}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="shrink-0 text-faint">地址</span>
                  <span className="text-right">{order.address}</span>
                </div>
                {order.note && (
                  <div className="flex items-start justify-between gap-4">
                    <span className="shrink-0 text-faint">备注</span>
                    <span className="text-right">{order.note}</span>
                  </div>
                )}
              </div>

              {!order.agentId && order.status === 'pending' && (
                <div className="mt-3 border-t border-line pt-3">
                  <div className="mb-2 text-[10.5px] text-faint">指派代理</div>
                  <div className="flex flex-wrap gap-1.5">
                    {agents.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => assignAgent(order.id, a.id)}
                        className="rounded-full bg-white px-3 py-1.5 text-[11px] text-muted shadow-card"
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-paper p-4">
              <div className="mb-2.5 text-[12px] font-medium">流转记录</div>
              <div className="space-y-2.5">
                {order.stops.map((s, i) => (
                  <div key={i} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-medium">{STATUS_LABEL[s.status]}</div>
                      <div className="text-[10.5px] leading-relaxed text-faint">
                        {s.note} · {s.by}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-faint">{dateTime(s.at)}</span>
                  </div>
                ))}
              </div>
            </div>

            {order.status === 'done' && (
              <div className="rounded-2xl bg-mint-soft px-3.5 py-3 text-[10.5px] leading-relaxed text-mint">
                洗完了，已经归位回衣橱，可以再穿。健康分已补回（至少 96）、洗护次数 +1，
                这件不会再挂在「该洗了」下面；状态不错的话也可以直接挂到橱窗。
              </div>
            )}

            <div className="flex items-start gap-1.5 px-1 text-[10px] leading-relaxed text-faint">
              <MapPin size={11} className="mt-0.5 shrink-0" />
              演示环境：推进按钮模拟代理端与洗护中心的实际流转，正式版由各角色分别触发。
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}

/**
 * 洗护完成后的服务评价。
 *
 * 洗完这一单就算结束了，用户没有任何反馈出口——评的是「这次取送与工艺」，
 * 不是衣服本身，所以挂在订单上，和衣物档案分开。
 */
function CareRatingBlock({ orderId }: { orderId: string }) {
  const rating = useStore((s) => s.careRatings[orderId])
  const rateCare = useStore((s) => s.rateCare)
  const [editing, setEditing] = useState(false)
  const [stars, setStars] = useState(5)
  const [note, setNote] = useState('')

  if (rating && !editing) {
    return (
      <div className="rounded-3xl bg-paper p-4">
        <div className="flex items-center gap-1.5 text-[12px] font-medium">
          <Star size={13} className="fill-warn text-warn" /> 你的评价
        </div>
        <div className="mt-2 flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star
              key={n}
              size={14}
              className={n <= rating.stars ? 'fill-warn text-warn' : 'text-line'}
            />
          ))}
          <span className="ml-1 text-[10.5px] text-faint">{dateTime(rating.at)}</span>
        </div>
        {rating.text && (
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{rating.text}</p>
        )}
        <button
          onClick={() => {
            setStars(rating.stars)
            setNote(rating.text)
            setEditing(true)
          }}
          className="mt-2 text-[10.5px] text-accent"
        >
          修改评价
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-3xl bg-paper p-4">
      <div className="flex items-center gap-1.5 text-[12px] font-medium">
        <Star size={13} className="text-warn" /> 这次服务怎么样？
      </div>
      <p className="mt-1 text-[10.5px] text-faint">评的是取送和工艺，跟衣服本身无关</p>

      <div className="mt-2 flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            onClick={() => setStars(n)}
            aria-label={`${n} 星`}
            className="active:scale-90"
          >
            <Star size={22} className={n <= stars ? 'fill-warn text-warn' : 'text-line'} />
          </button>
        ))}
      </div>

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="取件准时吗？衣服洗得怎么样？（选填）"
        className="mt-2.5 w-full resize-none rounded-xl bg-white px-3 py-2 text-[11.5px] leading-relaxed outline-none placeholder:text-faint"
      />

      <button
        onClick={() => {
          rateCare(orderId, stars, note)
          setEditing(false)
        }}
        className="mt-2 flex h-9 w-full items-center justify-center rounded-full bg-ink text-[12px] font-medium text-white active:scale-[0.98]"
      >
        提交评价
      </button>
    </div>
  )
}
