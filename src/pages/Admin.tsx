import { useMemo } from 'react'
import { Activity, Package, Shirt, TrendingUp, Users } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Card, SectionTitle, Stat } from '../components/ui'
import { CATEGORY_LABEL, STATUS_LABEL, type Category, type OrderStatus } from '../types'
import { cn, dateTime, money } from '../lib/utils'

const FLOW: OrderStatus[] = ['pending', 'accepted', 'picked', 'processing', 'ready', 'delivering', 'done']

export default function Admin() {
  const garments = useStore((s) => s.garments)
  const orders = useStore((s) => s.orders)
  const agents = useStore((s) => s.agents)

  const gmv = orders.reduce((s, o) => s + o.price, 0)
  const active = orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length

  const statusCounts = useMemo(
    () => FLOW.map((s) => ({ s, n: orders.filter((o) => o.status === s).length })),
    [orders],
  )
  const maxCount = Math.max(1, ...statusCounts.map((x) => x.n))

  const catCounts = useMemo(() => {
    const map = new Map<Category, number>()
    for (const g of garments) map.set(g.category, (map.get(g.category) ?? 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [garments])

  const healthBuckets = useMemo(() => {
    const buckets = [
      { label: '90–100', min: 90, max: 100 },
      { label: '80–89', min: 80, max: 89 },
      { label: '70–79', min: 70, max: 79 },
      { label: '< 70', min: 0, max: 69 },
    ]
    return buckets.map((b) => ({
      ...b,
      n: garments.filter((g) => g.healthScore >= b.min && g.healthScore <= b.max).length,
    }))
  }, [garments])

  return (
    <div className="space-y-5 px-4 pb-6">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-3xl bg-surface p-5 shadow-card">
        <Stat label="注册用户" value="1,284" unit="人" hint="演示数据" />
        <Stat label="衣物档案" value={garments.length} unit="份" hint="平均 3.4 份 / 用户" />
        <Stat label="进行中订单" value={active} unit="单" hint={`累计 ${orders.length} 单`} />
        <Stat label="累计 GMV" value={money(gmv)} hint="洗护 + 修补 + 回收" />
      </div>

      <div className="grid gap-5">
        <Card>
          <SectionTitle
            title="订单流转分布"
            desc="哪一环积压，一眼能看出来"
            action={<Badge tone="accent"><Activity size={11} /> 实时</Badge>}
          />
          <div className="flex h-[200px] items-end gap-2">
            {statusCounts.map(({ s, n }) => (
              <div key={s} className="flex flex-1 flex-col items-center gap-2">
                <div className="tabular text-[11px] text-muted">{n}</div>
                <div
                  className={cn(
                    'w-full rounded-t-md transition-all',
                    n === 0 ? 'bg-ink/[0.05]' : s === 'pending' ? 'bg-warn/70' : 'bg-accent/75',
                  )}
                  style={{ height: `${Math.max(4, (n / maxCount) * 140)}px` }}
                />
                <div className="whitespace-nowrap text-[10px] text-faint">{STATUS_LABEL[s]}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <SectionTitle title="品类构成" desc="决定后续模板库的投入优先级" />
          <div className="space-y-2.5">
            {catCounts.map(([c, n]) => (
              <div key={c}>
                <div className="mb-1 flex items-center justify-between text-[11.5px]">
                  <span className="text-muted">{CATEGORY_LABEL[c]}</span>
                  <span className="tabular">{n} 件</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.07]">
                  <div
                    className="h-full rounded-full bg-ink/60"
                    style={{ width: `${(n / garments.length) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 border-t border-line pt-4">
            <div className="mb-2.5 text-[11.5px] font-medium">健康分分布</div>
            <div className="flex items-end gap-2">
              {healthBuckets.map((b) => (
                <div key={b.label} className="flex-1 text-center">
                  <div className="tabular text-[10.5px] text-muted">{b.n}</div>
                  <div
                    className={cn(
                      'mx-auto mt-1 w-full rounded-t',
                      b.min >= 90 ? 'bg-accent/70' : b.min >= 80 ? 'bg-accent/45' : b.min >= 70 ? 'bg-warn/55' : 'bg-danger/55',
                    )}
                    style={{ height: `${Math.max(3, (b.n / Math.max(1, garments.length)) * 56)}px` }}
                  />
                  <div className="mt-1 text-[9.5px] text-faint">{b.label}</div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-5">
        <Card>
          <SectionTitle title="代理绩效" desc="接单量、评分与在线状态" />
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-paper text-[10.5px] text-faint">
                <tr>
                  <th className="px-3 py-2 font-normal">代理</th>
                  <th className="px-3 py-2 font-normal">校区</th>
                  <th className="px-3 py-2 text-right font-normal">累计单量</th>
                  <th className="px-3 py-2 text-right font-normal">评分</th>
                  <th className="px-3 py-2 text-right font-normal">状态</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.id} className="border-t border-line">
                    <td className="px-3 py-2.5">{a.name}</td>
                    <td className="px-3 py-2.5 text-muted">{a.campus}</td>
                    <td className="tabular px-3 py-2.5 text-right">{a.ordersDone}</td>
                    <td className="tabular px-3 py-2.5 text-right">{a.rating}</td>
                    <td className="px-3 py-2.5 text-right">
                      <Badge tone={a.online ? 'accent' : 'neutral'}>{a.online ? '在线' : '离线'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <SectionTitle title="最近订单" desc="按创建时间倒序" />
          <div className="space-y-2">
            {orders.slice(0, 5).map((o) => (
              <div key={o.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                <Package size={13} className="text-faint" />
                <div className="min-w-0 flex-1">
                  <div className="tabular truncate text-[11.5px]">{o.code}</div>
                  <div className="text-[10px] text-faint">{dateTime(o.createdAt)}</div>
                </div>
                <Badge>{STATUS_LABEL[o.status]}</Badge>
                <span className="tabular text-[11.5px]">{money(o.price)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <SectionTitle
          title="档案完整度"
          desc="照片、尺寸、面料、洗护记录四项齐全才算完整"
          action={<Badge tone="neutral"><Shirt size={11} /> {garments.length} 份</Badge>}
        />
        <div className="grid grid-cols-4 gap-3">
          {garments.slice(0, 8).map((g) => {
            const fields = [
              g.photos.length > 0,
              g.spec.chest > 0,
              !!g.spec.material,
              g.careLog.length > 0,
            ]
            const pct = (fields.filter(Boolean).length / 4) * 100
            return (
              <div key={g.id} className="rounded-xl border border-line p-2">
                <div className="flex h-[64px] items-center justify-center rounded-lg bg-studio/60">
                  <GarmentFlat spec={g.spec} size={40} />
                </div>
                <div className="mt-1.5 truncate text-[10.5px]">{g.name}</div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-ink/[0.07]">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1 flex items-center justify-between text-[9.5px] text-faint">
                  <span>{pct}%</span>
                  {g.photos.length === 0 && <span className="text-warn">缺照片</span>}
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <div className="flex items-center gap-4 text-[10.5px] text-faint">
        <span className="flex items-center gap-1"><Users size={11} /> 用户数据为演示占位</span>
        <span className="flex items-center gap-1"><TrendingUp size={11} /> 金额单位：人民币</span>
      </div>
    </div>
  )
}
