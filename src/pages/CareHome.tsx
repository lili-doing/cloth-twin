import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  BadgeCheck,
  Camera,
  ChevronRight,
  Package,
  Receipt,
  Scissors,
  ShieldCheck,
  Sparkles,
  Truck,
  WashingMachine,
  Wind,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { care as careApi } from '../lib/api'
import { remote, remoteEnabled } from '../lib/remote'
import { PageHeader } from '../components/Shell'
import { Card } from '../components/ui'
import {
  CARE_SERVICES,
  CARE_SERVICE_META,
  PICKUP_FEE,
  careEstimate,
  recommendedMethod,
  type CareService,
} from '../data/care'
import { STATUS_LABEL, type OrderStatus } from '../types'
import { money } from '../lib/utils'

const SERVICE_ICON = {
  wash: WashingMachine,
  care: Wind,
  repair: Scissors,
} as const

const SERVICE_TINT: Record<CareService, { bg: string; fg: string; tag: string }> = {
  wash: { bg: '#E8F4FF', fg: '#3B7DD8', tag: '最常下单' },
  care: { bg: '#FFF4E6', fg: '#FF6A00', tag: '进阶养护' },
  repair: { bg: '#F0E6FF', fg: '#7B4FDB', tag: '专业修补' },
}

/**
 * 洗护服务大厅。
 *
 * 现在按洗护平台（e 袋洗 / 泰笛一类）的真实逻辑组织：
 * 进来先看到「有哪些服务、大概多少钱」，然后一个最显眼的「立即预约」，
 * 已经在洗的单子直接在这一屏露出进度，不用再点三层菜单去找。
 *
 * 之前的版本是一个三按键菜单 + 一条自造的顶部导航（首页/集市/洗护/圈子/回收）
 * + 一个点不动的假搜索框；顶部导航和底部真正的五个一级标签互相打架，
 * 用户想下单还要先猜该点「服务介绍」还是「立即估价」。
 *
 * 服务完整说明仍在 /care/services，这里只放价目摘要并把每条都直接链到估价。
 */
export default function CareHome() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const orders = useStore((s) => s.orders)

  /** 从衣物详情带 ?g= 进来时，直接进估价流程并选中那件 */
  const focused = params.get('g')
  if (focused) return <Navigate to={`/care/quote?g=${encodeURIComponent(focused)}`} replace />

  /* M2：USE_API 时用后端洗护订单覆盖进行中计数；失败则沿用本地 orders */
  const [remoteActive, setRemoteActive] = useState<number | null>(null)
  useEffect(() => {
    if (!remoteEnabled) return
    let alive = true
    void remote(() => careApi.listOrders('anon')).then((r) => {
      if (!alive || !r) return
      const rows = Array.isArray(r.items) ? r.items : []
      setRemoteActive(
        rows.filter(
          (o: { status?: string }) => !['done', 'cancelled'].includes(o.status ?? ''),
        ).length,
      )
    })
    return () => {
      alive = false
    }
  }, [])

  const careOrders = orders.filter((o) => o.service !== 'resale')
  const running = careOrders
    .filter((o) => !['done', 'cancelled'].includes(o.status))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
  const activeCount = remoteActive ?? running.length
  const latest = running[0]

  /** 价目摘要用「T 恤 / 棉 / 九五新」作统一参照，和服务说明页口径一致 */
  const priceOf = (s: CareService) =>
    careEstimate({
      category: 'tee',
      material: 'cotton',
      service: s,
      method: recommendedMethod('cotton'),
      condition: 'p95',
      size: 'M',
      severity: 0,
    })

  return (
    <div className="pb-6">
      <PageHeader
        title="洗护服务"
        desc="按件计价 · 先估价 · 再下单"
        back
        right={
          <button
            onClick={() => navigate('/orders')}
            className="relative flex shrink-0 items-center gap-1 rounded-full bg-surface px-3 py-2 text-[10.5px] font-medium text-ink shadow-card"
          >
            <Receipt size={12} />
            我的订单
            {activeCount > 0 && (
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#FF6A00] px-1 text-[9px] text-white">
                {activeCount}
              </span>
            )}
          </button>
        }
      />

      <div className="px-4">
        {/* ---- 主行动：一个入口，不再三选一 ---- */}
        <div className="rounded-3xl bg-gradient-to-br from-[#FFE600] to-[#FFC400] p-4 text-[#17151F] shadow-float">
          <div className="flex items-center gap-1.5 text-[11px] font-medium">
            <Sparkles size={13} /> ClothTwin 洗护
          </div>
          <h2 className="mt-2 text-[19px] font-semibold leading-snug tracking-tight">
            拍照识别，先估价再洗
          </h2>
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#17151F]/75">
            AI 读出面料与瑕疵，给出价格区间；选好工艺提交订单，上门取件到送回全程可查。
          </p>
          <button
            onClick={() => navigate('/care/quote')}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-[#17151F] py-3 text-[12.5px] font-semibold text-white active:scale-[0.99]"
          >
            <Camera size={14} /> 立即预约洗护 <ArrowRight size={13} />
          </button>
          <p className="mt-2 text-center text-[9.5px] text-[#17151F]/60">
            已含上门取送与分拣消毒 {money(PICKUP_FEE)} · 3 步完成
          </p>
        </div>

        {/* ---- 进行中订单：下单后回来就能追进度 ---- */}
        {latest && (
          <button
            onClick={() => navigate('/orders')}
            className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Truck size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] font-medium">
                {activeCount > 1 ? `${activeCount} 单进行中` : '有一单正在洗护'}
              </span>
              <span className="mt-0.5 block truncate text-[10px] text-faint">
                {STATUS_LABEL[latest.status as OrderStatus] ?? '进行中'} · {latest.pickupWindow}
              </span>
            </span>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>
        )}

        {/* ---- 服务价目：明码标价，每条直接进估价 ---- */}
        <div className="mt-5 flex items-end justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">选一类服务</h3>
            <p className="mt-0.5 text-[10.5px] text-faint">
              参考价：T 恤 / 棉 / M 码 / 九五新，含取送
            </p>
          </div>
          <button
            onClick={() => navigate('/care/services')}
            className="shrink-0 text-[10.5px] text-accent"
          >
            完整说明
          </button>
        </div>

        <div className="mt-3 space-y-2.5">
          {CARE_SERVICES.map((s) => {
            const tint = SERVICE_TINT[s.key]
            const Icon = SERVICE_ICON[s.key]
            const price = priceOf(s.key)
            return (
              <button
                key={s.key}
                onClick={() => navigate(`/care/quote?service=${s.key}`)}
                className="flex w-full items-center gap-3 rounded-2xl bg-surface px-3.5 py-3 text-left shadow-card active:scale-[0.99]"
              >
                <span
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl"
                  style={{ background: tint.bg }}
                >
                  <Icon size={20} strokeWidth={1.8} style={{ color: tint.fg }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold tracking-tight text-ink">
                      {CARE_SERVICE_META[s.key].label}
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[9px] font-medium"
                      style={{ background: tint.bg, color: tint.fg }}
                    >
                      {tint.tag}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-faint">{s.desc}</span>
                  <span className="mt-1 block text-[9.5px] text-faint">
                    参考区间 {money(price.lo)}–{money(price.hi)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="tabular block text-[16px] font-semibold text-[#FF6A00]">
                    {money(price.lo)}
                  </span>
                  <span className="block text-[9px] text-faint">起</span>
                </span>
              </button>
            )
          })}
        </div>

        {/* ---- 流程 + 保障 ---- */}
        <Card className="mt-5">
          <div className="text-[12px] font-medium">下单后怎么走</div>
          <div className="mt-3 flex items-center justify-between gap-1">
            {[
              { t: '拍照识别', d: '读面料' },
              { t: 'AI 估价', d: '给区间' },
              { t: '上门取件', d: '就近接单' },
              { t: '洗后归档', d: '送回记录' },
            ].map((f, i) => (
              <div key={f.t} className="flex min-w-0 flex-1 items-center">
                <div className="text-center">
                  <span className="mx-auto grid h-6 w-6 place-items-center rounded-full bg-ink text-[9.5px] font-medium text-white">
                    {i + 1}
                  </span>
                  <div className="mt-1.5 whitespace-nowrap text-[10px] font-medium">{f.t}</div>
                  <div className="whitespace-nowrap text-[8.5px] text-faint">{f.d}</div>
                </div>
                {i < 3 && <ChevronRight size={11} className="mx-auto shrink-0 text-faint" />}
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-2 border-t border-line/70 pt-3">
            <div className="flex items-start gap-2 text-[10px] leading-relaxed text-muted">
              <ShieldCheck size={12} className="mt-0.5 shrink-0 text-mint" />
              接单后先做实物核验；面料或瑕疵与识别不符会重新报价，你确认后才开始处理。
            </div>
            <div className="flex items-start gap-2 text-[10px] leading-relaxed text-muted">
              <BadgeCheck size={12} className="mt-0.5 shrink-0 text-accent" />
              洗护结果回写衣物档案，穿过几次、洗过几次都有据可查。
            </div>
          </div>
        </Card>

        {/* ---- 没有在洗的单子时，给一个明确的订单入口 ---- */}
        {!latest && (
          <button
            onClick={() => navigate('/orders')}
            className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-paper text-muted">
              <Package size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] font-medium">我的洗护订单</span>
              <span className="mt-0.5 block text-[10px] text-faint">取件、洗护、送回全流程状态</span>
            </span>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>
        )}

        <p className="mt-5 text-center text-[9.5px] text-faint">
          已有衣物档案？到「衣橱 · 洗护」点任意一件，可直接带档案进估价
        </p>
      </div>
    </div>
  )
}
