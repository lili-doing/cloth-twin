import { X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '../lib/utils'

/**
 * 「来闲鱼 搞点钱」发布选择弹窗。
 *
 * 三个分区照闲鱼原样：
 *   自己卖 —— 发闲置（黄底主推）、一键转卖、发服务
 *   平台卖 —— 闲鱼回收
 *
 * 一键转卖与发服务在本项目里没有对应业务线，点了给出明确说明而不是静默无反应。
 */

export interface PublishChoice {
  key: 'idle' | 'recycle' | 'resell' | 'service'
  title: string
  desc: string
  /** 主推卡（黄底） */
  featured?: boolean
  /** 主推卡的底色 */
  tint?: string
  icon: React.ReactNode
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
      desc: '自己拍图卖·啥都能换钱',
      featured: true,
      tint: '#FFF8D6',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FFE600] text-[#17151F]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8Z" />
            <path d="M9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            <path d="M4 13h16" />
          </svg>
        </span>
      ),
    },
    {
      key: 'resell',
      title: '一键转卖',
      desc: '淘宝转卖',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF6A00] to-[#FF9A2E] text-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 0 1 15.5-6.2" />
            <path d="M21 12a9 9 0 0 1-15.5 6.2" />
            <path d="M18 3v3.5h-3.5" />
            <path d="M6 21v-3.5h3.5" />
          </svg>
        </span>
      ),
    },
    {
      key: 'service',
      title: '发服务',
      desc: '搞副业能赚钱',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#0FB98A] text-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="8" width="18" height="13" rx="2.5" />
            <path d="M9 8V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v2" />
            <path d="M9 13.5h.01M15 13.5h.01M12 13.5h.01" />
          </svg>
        </span>
      ),
    },
  ]

  const platform: PublishChoice[] = [
    {
      key: 'recycle',
      title: '闲鱼回收',
      desc: '省心极速卖得高',
      icon: (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FFE600] text-[#17151F]">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h11" />
            <path d="M14 10l5-3v10l-5-3" />
            <path d="M4 7v10h3" />
          </svg>
        </span>
      ),
    },
  ]

  function pick(c: PublishChoice) {
    onClose()
    if (c.key === 'idle') {
      navigate('/market/publish')
      return
    }
    if (c.key === 'recycle') {
      navigate('/resale')
      return
    }
    // 一键转卖 / 发服务：本项目暂无这两条业务线，去「我的」说明
    navigate('/me')
  }

  function renderGroup(title: string, list: PublishChoice[]) {
    return (
      <div>
        <div className="mb-2 text-[15px] font-semibold tracking-tight text-ink">{title}</div>
        <div className="space-y-2">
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
                <span className="mt-0.5 block text-[11px] text-muted">{c.desc}</span>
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
      <div className="sheet-in relative max-h-[88vh] w-full max-w-[440px] overflow-y-auto rounded-t-[30px] bg-surface px-5 pb-7 pt-8 shadow-float no-scrollbar">
        {/* ---- 头部：来闲鱼 搞点钱 ---- */}
        <div className="text-center">
          <h2 className="text-[26px] font-bold leading-tight tracking-tight text-ink">
            来 ClothTwin 搞点钱
          </h2>
          <div className="mt-2 inline-block rounded bg-[#FFE600] px-2.5 py-1 text-[11.5px] font-medium text-[#17151F]">
            3 亿人在 ClothTwin 赚钱
          </div>
        </div>

        <div className="mt-7 space-y-6">
          {renderGroup('自己卖', own)}
          {renderGroup('平台卖', platform)}
        </div>

        {/* ---- 关闭 ---- */}
        <button
          onClick={onClose}
          className="mx-auto mt-7 grid h-10 w-10 place-items-center rounded-full text-ink"
          aria-label="关闭"
        >
          <X size={20} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  )
}
