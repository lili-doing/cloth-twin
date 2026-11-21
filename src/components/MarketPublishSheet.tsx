import { Camera, Recycle, Shirt, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '../lib/utils'

/**
 * 「发闲置」选择弹窗 —— 二手转卖的统一发布入口。
 *
 * 之前这层直接照抄闲鱼的「来闲鱼搞点钱」：一键转卖（淘宝转卖）、
 * 发服务（搞副业）、闲鱼回收，都是本项目没有的业务线，点下去只能跳
 * 「我的」，属于明显的假动作。现在只列 ClothTwin 真实存在的三条：
 *
 *   发闲置   —— 衣橱里穿过的，档案直通、免填表  → /publish
 *   全新转让 —— 没穿过、吊牌还在，从零建档    → /shop/sell-new
 *   平台回收 —— 省心寄售，平台验真 + 资金托管  → /resale
 *
 * 三条都对应真实页面与真实挂牌逻辑，不再有任何「暂无此业务」的死按钮。
 */

export interface PublishChoice {
  key: 'idle' | 'brandNew' | 'recycle'
  title: string
  desc: string
  /** 主推卡（黄底） */
  featured?: boolean
  tint?: string
  icon: React.ReactNode
  to: string
}

export function MarketPublishSheet({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  if (!open) return null

  const own: PublishChoice[] = [
    {
      key: 'idle',
      title: '发闲置',
      desc: '衣橱里穿过的 · 档案直通，30 秒挂出去',
      featured: true,
      tint: '#FFF8D6',
      to: '/publish',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FFE600] text-[#17151F]">
          <Camera size={19} strokeWidth={1.9} />
        </span>
      ),
    },
    {
      key: 'brandNew',
      title: '全新转让',
      desc: '吊牌没拆、没穿过 · 从零建一份档案',
      to: '/shop/sell-new',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF6A00] to-[#FF9A2E] text-white">
          <Shirt size={18} strokeWidth={1.9} />
        </span>
      ),
    },
  ]

  const platform: PublishChoice[] = [
    {
      key: 'recycle',
      title: '平台回收',
      desc: '不想自己聊价 · 平台验真、寄售、资金托管',
      to: '/deals?tab=resale',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#E6F7F1] text-[#0FB98A]">
          <Recycle size={19} strokeWidth={1.9} />
        </span>
      ),
    },
  ]

  function pick(c: PublishChoice) {
    onClose()
    navigate(c.to)
  }

  function renderGroup(title: string, desc: string, list: PublishChoice[]) {
    return (
      <div>
        <div className="flex items-baseline gap-2">
          <span className="text-[15px] font-semibold tracking-tight text-ink">{title}</span>
          <span className="text-[10px] text-faint">{desc}</span>
        </div>
        <div className="mt-2 space-y-2">
          {list.map((c) => (
            <button
              key={c.key}
              onClick={() => pick(c)}
              className={cn(
                'flex w-full items-center gap-3 rounded-2xl p-3.5 text-left transition-all active:scale-[0.99]',
                c.featured ? '' : 'bg-paper',
              )}
              style={c.featured ? { background: c.tint } : undefined}
            >
              {c.icon}
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold tracking-tight text-ink">
                  {c.title}
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{c.desc}</span>
              </span>
              {c.featured && (
                <span className="shrink-0 rounded-full bg-[#17151F] px-2.5 py-1 text-[10px] font-medium text-white">
                  最常用
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="veil-in absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="sheet-in relative max-h-[88vh] w-full max-w-[440px] overflow-y-auto rounded-t-[30px] bg-surface px-5 pb-7 pt-7 shadow-float no-scrollbar">
        {/* ---- 头部 ---- */}
        <div>
          <h2 className="text-[22px] font-bold leading-tight tracking-tight text-ink">
            把闲置挂出去
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            选一种方式，衣物档案会带着品牌、尺码和穿着记录一起过去。
          </p>
        </div>

        <div className="mt-6 space-y-6">
          {renderGroup('自己卖', '自己定价、自己沟通', own)}
          {renderGroup('交给平台', '平台验真后寄售', platform)}
        </div>

        <div className="mt-6 rounded-2xl bg-paper px-3.5 py-3 text-[10px] leading-relaxed text-faint">
          三种方式都会写回衣橱档案，挂牌后可在「商城 · 卖闲置」里改价或下架；
          成交进度统一在「我的交易」查看。
        </div>

        {/* ---- 关闭 ---- */}
        <button
          onClick={onClose}
          className="mx-auto mt-5 grid h-10 w-10 place-items-center rounded-full text-ink"
          aria-label="关闭"
        >
          <X size={20} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  )
}
