import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, Clock, Droplets, Plus, Search, Shirt, WashingMachine } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentCard } from '../components/GarmentCard'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Empty, inputCls } from '../components/ui'
import { layerOf, type Garment, type GarmentLayer } from '../types'
import { cn, daysAgo, isSameDay, money } from '../lib/utils'
import { byRenderThenNewest } from '../lib/render'

type Tab = 'clothes' | 'care'
type Filter = 'all' | GarmentLayer

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'top', label: '上衣' },
  { id: 'bottom', label: '下装' },
  { id: 'onepiece', label: '连衣裙' },
  { id: 'outer', label: '外套' },
]

/** 健康分低于 80 才算"该洗了"，只当提示用，不拦着洗任何一件 */
const NEED_WASH = 80

export default function Wardrobe() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const orders = useStore((s) => s.orders)

  const [tab, setTab] = useState<Tab>('clothes')
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  const totalValue = garments.reduce((s, g) => s + g.price, 0)
  const needCare = garments.filter((g) => g.healthScore < NEED_WASH).length
  const washing = orders.filter(
    (o) => o.service === 'wash' && o.status !== 'done' && o.status !== 'cancelled',
  )

  const list = useMemo(() => {
    return garments
      .filter((g) => (filter === 'all' ? true : layerOf(g.category) === filter))
      .filter((g) => {
        if (!q.trim()) return true
        const key = `${g.name}${g.brand}${g.tagCode}`.toLowerCase()
        return key.includes(q.trim().toLowerCase())
      })
      .sort(byRenderThenNewest)
  }, [garments, filter, q])

  /* 洗护里健康分低的排前面——排序不是筛选，每一件都能点 */
  const careList = useMemo(
    () =>
      [...list].sort((a, b) => a.healthScore - b.healthScore),
    [list],
  )

  return (
    <div className="pb-6">
      <PageHeader
        title="我的衣橱"
        desc={`${garments.length} 件 · 资产 ${money(totalValue)} · ${needCare} 件待护理`}
        back={false}
        right={
          <Link to="/wardrobe/new">
            <Button size="sm" icon={<Plus size={14} />}>
              拍照建档
            </Button>
          </Link>
        }
      />

      <div className="px-4">
        {/* ---- 二级标签：衣物 / 洗护 ---- */}
        <div className="flex rounded-full bg-ink/[0.055] p-1">
          {(
            [
              { id: 'clothes' as const, label: '衣物', count: garments.length },
              { id: 'care' as const, label: '洗护', count: needCare },
            ]
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[12.5px] transition-all',
                tab === t.id ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted',
              )}
            >
              {t.label}
              <span className={cn('text-[10px]', tab === t.id ? 'text-faint' : 'text-faint/70')}>
                {t.count}
              </span>
            </button>
          ))}
        </div>

        {tab === 'clothes' ? (
          <>
            <div className="relative mt-3">
              <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索名称、品牌或标签码"
                className={`${inputCls} h-11 rounded-full border-0 pl-10 shadow-card`}
              />
            </div>

            <FilterRow value={filter} onChange={setFilter} counts={garments} />

            {/* 只在「全部 + 没搜索」时出现：一旦在筛某类或搜索，这条提示就是干扰 */}
            {filter === 'all' && !q.trim() && <IdleNudge garments={garments} />}

            {list.length === 0 ? (
              <div className="mt-4">
                <Empty
                  title="没有匹配的衣物"
                  desc="换一个筛选条件，或者拍一张照片建立第一件衣物的数字孪生档案。"
                  action={
                    <Link to="/wardrobe/new">
                      <Button size="sm">去建档</Button>
                    </Link>
                  }
                />
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-3">
                {list.map((g) => (
                  <GarmentCard
                    key={g.id}
                    garment={g}
                    footer={<WearButton garment={g} />}
                    onResell={
                      g.listedForResale || g.isBase
                        ? undefined
                        : () => navigate(`/publish?g=${g.id}`)
                    }
                  />
                ))}
              </div>
            )}

            <div className="mt-4 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
              每件衣物存的是<strong className="font-medium text-ink">参数化定义</strong>（约 1KB），
              不是网格文件；3D 模型在打开时按当前体型实时生成。标签码可用于实物绑定，扫码即达档案。
            </div>
          </>
        ) : (
          <>
            {/* ---- 洗护总览：点任意一件带档案进估价；服务价目与订单各有明确去处 ---- */}
            <div className="mt-3 rounded-2xl bg-surface px-4 py-3.5 shadow-card">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-warn/10 text-warn">
                  <Droplets size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">
                    {needCare > 0 ? `${needCare} 件建议洗护` : '暂时没有要洗的'}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-faint">
                    点下面任意一件，带档案直接估价 · {washing.length} 单在洗
                  </div>
                </div>
              </div>
              <div className="mt-3 flex gap-2 border-t border-line/60 pt-3">
                <Link
                  to="/care"
                  className="flex flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft py-2 text-[10.5px] font-medium text-accent"
                >
                  <WashingMachine size={12} /> 服务价目
                </Link>
                <Link
                  to="/deals?tab=care"
                  className="flex flex-1 items-center justify-center gap-1 rounded-full bg-studio py-2 text-[10.5px] font-medium text-muted"
                >
                  我的洗护订单
                </Link>
              </div>
            </div>

            <FilterRow value={filter} onChange={setFilter} counts={garments} />

            <div className="mt-3 grid grid-cols-2 gap-3">
              {careList.map((g) => (
                <GarmentCard
                  key={g.id}
                  garment={g}
                  onClick={() => navigate(`/care/quote?g=${g.id}`)}
                  footer={
                    <div className="mt-2.5 flex items-center justify-between">
                      <Badge tone={g.healthScore < NEED_WASH ? 'warn' : 'mint'}>
                        {g.healthScore < NEED_WASH ? '该洗了' : '还干净'}
                      </Badge>
                      <span className="flex items-center gap-1 text-[10.5px] font-medium text-accent">
                        <WashingMachine size={11} /> 预约
                      </span>
                    </div>
                  }
                />
              ))}
            </div>

            {careList.length === 0 && (
              <div className="mt-3 rounded-2xl border border-dashed border-line py-12 text-center text-[11.5px] text-faint">
                这个品类还没有衣物
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * 单件「今天穿了」打卡。
 *
 * 这是整个数据闭环的入口：穿着次数 +1、健康分 -2、护理日志多一条 wear，
 * 于是「该洗了」的排序、闲置预警、二手成色反推全都有了真实依据。
 * 之前只有试穿间的「今天穿这套」能加次数，单件衣服永远停在建档时的 0。
 */
/**
 * 「压箱底」提示。
 *
 * 衣橱里最久没穿的那一件，往往就是要不要留的分水岭：再穿一次能续上，
 * 一直不穿就该挂出去。原来这些判断全靠用户自己翻 35 张卡。
 * 只在「全部 + 没搜索」时出现，且必须超过 30 天才提，避免变成噪音。
 */
function IdleNudge({ garments }: { garments: Garment[] }) {
  const navigate = useNavigate()
  const wearGarment = useStore((s) => s.wearGarment)
  const tryOnIds = useStore((s) => s.tryOnIds)

  const top = useMemo(() => {
    /*
     * 排除正在身上试的那几件：首页模型穿着它，这里却说「一直没穿过」，
     * 两句话对不上。等它被脱下来再提示。
     */
    const pool = garments.filter(
      (g) => !g.isBase && !g.listedForResale && !tryOnIds.includes(g.id),
    )
    if (!pool.length) return null
    let best: { g: Garment; days: number; never: boolean } | null = null
    for (const g of pool) {
      // 从没穿过的，用「建档 / 购入」起算——它闲置的时间比最后一次穿更久
      const ref = g.lastWornAt ?? g.purchasedAt ?? g.createdAt
      const days = daysAgo(ref)
      if (!best || days > best.days) best = { g, days, never: !g.lastWornAt }
    }
    return best && best.days >= 30 ? best : null
  }, [garments, tryOnIds])

  if (!top) return null
  const { g, days, never } = top

  return (
    <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-card">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-warn/10 text-warn">
        <Clock size={14} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[11.5px] font-medium">{g.name}</div>
        <div className="mt-0.5 truncate text-[10px] text-faint">
          {never ? '建档之后一直没穿过' : `已经 ${days} 天没穿了`}
        </div>
      </div>
      <button
        onClick={() => wearGarment(g.id)}
        className="shrink-0 rounded-full bg-ink/[0.055] px-2.5 py-1 text-[10px] font-medium text-muted active:scale-95"
      >
        今天穿了
      </button>
      <button
        onClick={() => navigate(`/publish?g=${g.id}`)}
        className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-medium text-accent active:scale-95"
      >
        挂出去
      </button>
    </div>
  )
}

function WearButton({ garment }: { garment: Garment }) {
  const wearGarment = useStore((s) => s.wearGarment)
  const wornToday =
    !!garment.lastWornAt && isSameDay(new Date(garment.lastWornAt), new Date())

  return (
    <button
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        wearGarment(garment.id)
      }}
      disabled={wornToday}
      className={cn(
        'flex w-full items-center justify-center gap-1 rounded-full py-1.5 text-[10.5px] font-medium transition-all',
        wornToday
          ? 'bg-mint-soft text-mint'
          : 'bg-ink/[0.055] text-muted active:scale-95',
      )}
    >
      {wornToday ? (
        <>
          <Check size={11} /> 今天已穿
        </>
      ) : (
        <>
          <Shirt size={11} /> 今天穿了
        </>
      )}
    </button>
  )
}

function FilterRow({
  value,
  onChange,
  counts,
}: {
  value: Filter
  onChange: (v: Filter) => void
  counts: Garment[]
}) {
  const countOf = (id: Filter) =>
    id === 'all' ? counts.length : counts.filter((g) => layerOf(g.category) === id).length

  return (
    <div className="no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4">
      {FILTERS.map((f) => (
        <button
          key={f.id}
          onClick={() => onChange(f.id)}
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] transition-colors',
            value === f.id ? 'bg-ink font-medium text-white' : 'bg-surface text-muted shadow-card',
          )}
        >
          {f.label}
          <span className={cn('text-[10px]', value === f.id ? 'text-white/55' : 'text-faint')}>
            {countOf(f.id)}
          </span>
        </button>
      ))}
    </div>
  )
}
