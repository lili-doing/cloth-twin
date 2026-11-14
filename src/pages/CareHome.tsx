import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { BookOpen, Camera, ChevronRight, Receipt, ScanLine } from 'lucide-react'
import { useStore } from '../store/useStore'
import { care as careApi } from '../lib/api'
import { remote, remoteEnabled } from '../lib/remote'
import { cn } from '../lib/utils'

/**
 * 洗护首页：闲鱼视觉 + 三个功能按键。
 *
 * 入口按流程图收敛成三跳：
 *   服务介绍       → /care/services
 *   立即洗护估价   → /care/quote
 *   我的洗护订单   → /care/orders
 *
 * 页面只保留闲鱼顶栏、搜索框和这三个大按键，不再把服务卡、流程说明、
 * 订单列表铺在首页；内容各自进对应下级页。
 */
export default function CareHome() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const orders = useStore((s) => s.orders)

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

  /** 从衣物详情页带 ?g= 进来时，直接进估价流程并选中那件 */
  const focused = params.get('g')
  if (focused) return <Navigate to={`/care/quote?g=${encodeURIComponent(focused)}`} replace />

  const careOrders = orders.filter((o) => o.service !== 'resale')
  const activeCount =
    remoteActive ?? careOrders.filter((o) => !['done', 'cancelled'].includes(o.status)).length

  const actions: {
    key: string
    label: string
    desc: string
    to: string
    icon: typeof BookOpen
    tint: string
    accent: string
    primary?: boolean
  }[] = [
    {
      key: 'services',
      label: '服务介绍',
      desc: '洗护 / 养护 / 修补，按件计价先看清楚',
      to: '/care/services',
      icon: BookOpen,
      tint: '#E8F4FF',
      accent: '#3B7DD8',
    },
    {
      key: 'quote',
      label: '立即洗护估价',
      desc: '拍照识别 · AI 估价 · 提交洗护订单',
      to: '/care/quote',
      icon: Camera,
      tint: '#FFF4E6',
      accent: '#FF6A00',
      primary: true,
    },
    {
      key: 'orders',
      label: '我的洗护订单',
      desc: activeCount
        ? `${activeCount} 单进行中 · 点击查看全流程状态`
        : '下单后看进度：待取件、洗护中、已完成',
      to: '/care/orders',
      icon: Receipt,
      tint: '#F0E6FF',
      accent: '#7B4FDB',
    },
  ]

  return (
    <div className="min-h-full bg-paper pb-24">
      {/* ---- 闲鱼式顶部导航：首页 / 集市 / 洗护 / 圈子 / 回收 ---- */}
      <div className="flex items-center gap-3 px-4 pt-1">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          {[
            { t: '首页', to: '/' },
            { t: '集市', to: '/shop' },
            { t: '洗护', to: '/care' },
            { t: '圈子', to: '/circle' },
            { t: '回收', to: '/resale' },
          ].map((x, i) => (
            <button
              key={x.t}
              onClick={() => navigate(x.to)}
              className={cn(
                'relative shrink-0 pb-1.5 text-[14px] transition-colors',
                i === 2 ? 'font-semibold text-ink' : 'text-muted',
              )}
            >
              {x.t}
              {i === 2 && <span className="absolute inset-x-0 -bottom-0.5 h-[2.5px] rounded-full bg-ink" />}
            </button>
          ))}
        </div>
        <button
          onClick={() => navigate('/care/orders')}
          className="relative flex shrink-0 items-center gap-1 rounded-full bg-[#FF6A00] px-2 py-1 text-[10px] font-medium text-white"
        >
          <Receipt size={10} />
          {activeCount > 0 ? `${activeCount} 进行中` : '订单'}
        </button>
      </div>

      {/* ---- 搜索框：保留闲鱼视觉，右侧相机键直接进估价 ---- */}
      <div className="mt-3 px-4">
        <div className="relative">
          <ScanLine size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <div className="flex h-10 w-full items-center rounded-full border border-line bg-surface pl-9 pr-12 text-[12.5px] text-faint">
            搜服务介绍 / 洗护估价 / 我的订单
          </div>
          <button
            onClick={() => navigate('/care/quote')}
            className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-ink text-white"
            aria-label="拍照识别"
          >
            <Camera size={14} />
          </button>
        </div>
      </div>

      {/* ---- 主体：只留三个功能按键 ---- */}
      <div className="mt-4 space-y-3 px-4">
        {actions.map((a, i) => {
          const Icon = a.icon
          return (
            <button
              key={a.key}
              onClick={() => navigate(a.to)}
              className={cn(
                'flex w-full items-center gap-3.5 rounded-3xl px-4 py-4 text-left active:scale-[0.99]',
                a.primary
                  ? 'bg-gradient-to-br from-[#FFE600] to-[#FFC400] text-[#17151F] shadow-float'
                  : 'bg-surface text-ink shadow-card',
              )}
            >
              <span
                className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
                style={{ background: a.primary ? 'rgba(23,21,31,0.10)' : a.tint }}
              >
                <Icon
                  size={22}
                  strokeWidth={1.8}
                  style={{ color: a.primary ? '#17151F' : a.accent }}
                />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[15.5px] font-semibold tracking-tight">{a.label}</span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-medium',
                      a.primary ? 'bg-[#17151F]/10 text-[#17151F]' : 'bg-paper text-faint',
                    )}
                  >
                    0{i + 1}
                  </span>
                </span>
                <span
                  className={cn(
                    'mt-1 block truncate text-[10.5px] leading-relaxed',
                    a.primary ? 'text-[#17151F]/70' : 'text-faint',
                  )}
                >
                  {a.desc}
                </span>
              </span>

              <span
                className={cn(
                  'flex shrink-0 items-center gap-0.5 rounded-full px-2.5 py-1.5 text-[10.5px] font-medium',
                  a.primary ? 'bg-[#17151F] text-white' : 'bg-paper text-muted',
                )}
              >
                进入 <ChevronRight size={11} />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
