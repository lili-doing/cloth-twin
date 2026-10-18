import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bell,
  Camera,
  ChevronDown,
  ChevronRight,
  Layers,
  Recycle,
  RotateCw,
  ScanFace,
  Shirt,
  Sparkles,
  WashingMachine,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { BodySheet } from '../components/BodySheet'
import { Badge, Card, IconButton, SectionTitle, Stat, StatBar } from '../components/ui'
import { cn, money, shortDate } from '../lib/utils'
import type { PoseName } from '../three/viewer'

const POSES: { id: PoseName; label: string }[] = [
  { id: 'a', label: '自然' },
  { id: 'walk', label: '行走' },
  { id: 'reach', label: '抬手' },
]

const QUICK = [
  { to: '/wardrobe/new', label: '拍照建档', icon: Camera, tone: 'bg-accent-soft text-accent' },
  { to: '/wardrobe', label: '我的衣橱', icon: Shirt, tone: 'bg-mint-soft text-mint' },
  { to: '/care', label: '洗护估价', icon: WashingMachine, tone: 'bg-warn/10 text-warn' },
  { to: '/resale', label: '二手回收', icon: Recycle, tone: 'bg-[#EAF2FF] text-[#3B7DD8]' },
]

export default function Dashboard() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const orders = useStore((s) => s.orders)
  const outfits = useStore((s) => s.outfits)
  const body = useStore((s) => s.body)

  const [pose, setPose] = useState<PoseName>('a')
  const [spin, setSpin] = useState(true)
  const [sheet, setSheet] = useState(false)

  const avgHealth = garments.length
    ? Math.round(garments.reduce((s, g) => s + g.healthScore, 0) / garments.length)
    : 0
  const carbon = garments.reduce((s, g) => s + g.wearCount * 0.21, 0)
  const activeOrders = orders.filter((o) => !['done', 'cancelled'].includes(o.status))
  const showcase = [...garments].sort(
    (a, b) => +new Date(b.createdAt) - +new Date(a.createdAt),
  )[0]
  const topOutfit = outfits[0]

  const events = garments
    .flatMap((g) => g.careLog.map((c) => ({ ...c, garment: g })))
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .slice(0, 3)

  return (
    <div className="pb-6">
      {/* ---- 顶部 ---- */}
      <header className="flex items-start justify-between px-5 pb-1 pt-5">
        <div>
          <button className="flex items-center gap-1.5">
            <span className="text-[21px] font-semibold tracking-tight">林一</span>
            <ChevronDown size={17} className="mt-0.5 text-muted" />
          </button>
          <div className="mt-1 text-[11.5px] text-faint">ClothTwin · 衣物全周期数字孪生</div>
        </div>
        <div className="flex gap-2">
          <IconButton aria-label="通知">
            <Bell size={17} strokeWidth={1.8} />
          </IconButton>
          <IconButton aria-label="身体参数" onClick={() => navigate('/body')}>
            <ScanFace size={17} strokeWidth={1.8} />
          </IconButton>
        </div>
      </header>

      {/* ---- 三项指标 ---- */}
      <div className="mt-4 px-4">
        <StatBar>
          <Stat label="在档衣物" value={garments.length} unit="件" />
          <Stat label="平均健康" value={avgHealth} unit="/ 100" tone="mint" />
          <Stat label="延长减碳" value={carbon.toFixed(1)} unit="kg" tone="accent" />
        </StatBar>
      </div>

      {/* ---- 3D 数字人舞台 ---- */}
      <div className="stage relative mt-2 h-[356px] overflow-hidden">
        <div className="stage-watermark">TWIN</div>
        <TwinCanvas
          body={body}
          garments={showcase ? [showcase.spec] : []}
          pose={pose}
          autoRotate={spin}
          zoom={1.15}
          className="canvas-host relative z-10"
        />

        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between p-4">
          <div className="rounded-full bg-white/70 px-3 py-1.5 text-[11px] font-medium text-ink backdrop-blur-md">
            {showcase ? `正在穿 · ${showcase.name}` : '尚未选择衣物'}
          </div>
          <button
            onClick={() => setSpin((v) => !v)}
            className={cn(
              'pointer-events-auto grid h-9 w-9 place-items-center rounded-full backdrop-blur-md transition-colors',
              spin ? 'bg-ink text-white' : 'bg-white/70 text-muted',
            )}
            aria-label="自动旋转"
          >
            <RotateCw size={15} className={spin ? 'animate-[spin_6s_linear_infinite]' : ''} />
          </button>
        </div>

        <div className="absolute inset-x-0 bottom-0 z-20 flex justify-center gap-1.5 pb-3">
          {POSES.map((p) => (
            <button
              key={p.id}
              onClick={() => setPose(p.id)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11.5px] backdrop-blur-md transition-colors',
                pose === p.id
                  ? 'bg-ink font-medium text-white'
                  : 'bg-white/70 text-muted',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* ---- 主操作 ---- */}
      <div className="relative z-20 mt-3 flex gap-2.5 px-4">
        <button
          onClick={() => setSheet(true)}
          className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-ink text-[14px] font-medium text-white shadow-pill active:scale-[0.985]"
        >
          <ScanFace size={16} /> 调整形象
        </button>
        <button
          onClick={() => {
            useStore.getState().setTryOn(showcase ? [showcase.id] : [])
            navigate('/try-on')
          }}
          className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-surface text-[14px] font-medium text-ink shadow-card active:scale-[0.985]"
        >
          <Sparkles size={16} className="text-accent" /> 去试穿
        </button>
      </div>

      {/* ---- 快捷入口 ---- */}
      <div className="mt-4 grid grid-cols-4 gap-2 px-4">
        {QUICK.map((q) => {
          const Icon = q.icon
          return (
            <Link
              key={q.to}
              to={q.to}
              className="flex flex-col items-center gap-2 rounded-3xl bg-surface py-3.5 shadow-card active:scale-[0.98]"
            >
              <span className={cn('grid h-9 w-9 place-items-center rounded-2xl', q.tone)}>
                <Icon size={17} strokeWidth={1.8} />
              </span>
              <span className="text-[10.5px] text-muted">{q.label}</span>
            </Link>
          )
        })}
      </div>

      {/* ---- 智能搭配 ---- */}
      {topOutfit && (
        <div className="mt-5 px-4">
          <SectionTitle
            title="今日搭配"
            action={
              <Link to="/outfits" className="flex items-center gap-0.5 text-[11.5px] text-muted">
                全部 <ChevronRight size={13} />
              </Link>
            }
          />
          <Link to="/outfits" className="block">
            <Card className="flex items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
                <Layers size={20} strokeWidth={1.8} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{topOutfit.name}</span>
                  <Badge tone="mint">{topOutfit.score} 分</Badge>
                </div>
                <div className="mt-1 truncate text-[11.5px] text-muted">
                  {topOutfit.reasons[0] ?? topOutfit.occasion}
                </div>
              </div>
              <ChevronRight size={16} className="shrink-0 text-faint" />
            </Card>
          </Link>
        </div>
      )}

      {/* ---- 待处理订单 ---- */}
      <div className="mt-5 px-4">
        <SectionTitle
          title="进行中"
          action={
            <Link to="/orders" className="flex items-center gap-0.5 text-[11.5px] text-muted">
              全部 <ChevronRight size={13} />
            </Link>
          }
        />
        <Card padded={false} className="divide-y divide-line/70 px-4">
          {activeOrders.slice(0, 3).map((o) => (
            <Link key={o.id} to="/orders" className="flex items-center gap-3 py-3.5">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-warn/10 text-warn">
                <WashingMachine size={16} strokeWidth={1.8} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{o.code}</div>
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {o.garmentIds.length} 件 · {o.pickupWindow}
                </div>
              </div>
              <span className="tabular text-[12.5px] text-muted">{money(o.price)}</span>
            </Link>
          ))}
          {activeOrders.length === 0 && (
            <div className="py-6 text-center text-[12px] text-faint">暂无进行中的订单</div>
          )}
        </Card>
      </div>

      {/* ---- 档案动态 ---- */}
      <div className="mt-5 px-4">
        <SectionTitle title="档案动态" desc="实物状态与孪生档案保持同步" />
        <Card padded={false} className="px-4">
          <div className="divide-y divide-line/70">
            {events.map((e, i) => (
              <div key={i} className="flex items-start gap-3 py-3.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium">{e.garment.name}</div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">
                    {e.note}
                  </div>
                </div>
                <span className="shrink-0 text-[10.5px] text-faint">{shortDate(e.at)}</span>
              </div>
            ))}
            {events.length === 0 && (
              <div className="py-6 text-center text-[12px] text-faint">暂无档案动态</div>
            )}
          </div>
        </Card>
      </div>

      <BodySheet open={sheet} onClose={() => setSheet(false)} />
    </div>
  )
}
