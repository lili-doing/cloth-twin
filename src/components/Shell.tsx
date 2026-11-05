import type { ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, Home, Shirt, Sparkles, Store, User } from 'lucide-react'
import { cn } from '../lib/utils'
import { useStore } from '../store/useStore'

const TABS = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/wardrobe', label: '衣橱', icon: Shirt },
  { to: '/try-on', label: '试穿', icon: Sparkles, center: true },
  { to: '/shop', label: '商城', icon: Store },
  { to: '/me', label: '我的', icon: User },
]

/** 运营类页面用更宽的画框，表格才放得下 */
const WIDE = ['/admin', '/agent']

/** 这几个页面自己没有头部，由外壳统一提供。洗护估价自带分步头部，不在这里 */
const HEADERS: Record<string, { title: string; desc: string }> = {
  '/outfits': { title: '智能搭配', desc: '色相、图案与成色共同决定的组合' },
  '/resale': { title: '二手回收', desc: '档案直通 · 透明估价 · 全链路可追溯' },
  '/agent': { title: '代理端', desc: '接单、核验与档案同步' },
  '/admin': { title: '后台管理', desc: '运营数据、代理与订单治理' },
}

export function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const orders = useStore((s) => s.orders)
  const pending = orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length
  const wide = WIDE.includes(location.pathname)
  const shellHeader = HEADERS[location.pathname]

  return (
    <div className="app-bg flex min-h-full justify-center">
      <div className={cn('app-frame flex flex-col', wide && 'sm:max-w-[860px]')}>
        {shellHeader && (
          <div className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-4">
            <button
              onClick={() => navigate(-1)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[16.5px] font-semibold tracking-tight">
                {shellHeader.title}
              </h1>
              <p className="truncate text-[11px] text-faint">{shellHeader.desc}</p>
            </div>
          </div>
        )}

        <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>

        <nav className="relative z-20 shrink-0 border-t border-line/70 bg-surface/90 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-xl">
          <div className="flex items-end justify-between">
            {TABS.map((tab) => {
              const Icon = tab.icon
              if (tab.center) {
                return (
                  <NavLink
                    key={tab.to}
                    to={tab.to}
                    className="flex flex-1 flex-col items-center gap-1 pb-0.5"
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={cn(
                            '-mt-6 grid h-[52px] w-[52px] place-items-center rounded-full text-white shadow-pill transition-transform active:scale-95',
                            isActive
                              ? 'bg-gradient-to-br from-accent to-[#8B7BFF]'
                              : 'bg-gradient-to-br from-ink to-[#3B3548]',
                          )}
                        >
                          <Icon size={21} strokeWidth={1.9} />
                        </span>
                        <span
                          className={cn(
                            'text-[10.5px]',
                            isActive ? 'font-medium text-ink' : 'text-faint',
                          )}
                        >
                          {tab.label}
                        </span>
                      </>
                    )}
                  </NavLink>
                )
              }
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end={tab.end}
                  className="relative flex flex-1 flex-col items-center gap-1 py-1.5"
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        size={21}
                        strokeWidth={isActive ? 2.1 : 1.7}
                        className={isActive ? 'text-ink' : 'text-faint'}
                      />
                      <span
                        className={cn(
                          'text-[10.5px]',
                          isActive ? 'font-medium text-ink' : 'text-faint',
                        )}
                      >
                        {tab.label}
                      </span>
                      {tab.to === '/me' && pending > 0 && (
                        <span className="absolute right-[22%] top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[9.5px] font-medium text-white">
                          {pending}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              )
            })}
          </div>
        </nav>
      </div>
    </div>
  )
}

export function PageHeader({
  title,
  desc,
  back = true,
  right,
  transparent,
  onBack,
  backTo,
}: {
  title: string
  desc?: string
  back?: boolean
  right?: ReactNode
  transparent?: boolean
  /** 自定义返回行为（比如分步流程里退到上一步，而不是离开页面） */
  onBack?: () => void
  /** 返回到指定页面。不传就走浏览器历史 */
  backTo?: string
}) {
  const navigate = useNavigate()
  return (
    <header
      className={cn(
        'sticky top-0 z-20 flex items-center gap-3 px-4 pb-3 pt-3',
        !transparent && 'bg-paper/85 backdrop-blur-xl',
      )}
    >
      {back && (
        <button
          onClick={() => {
            if (onBack) onBack()
            else if (backTo) navigate(backTo)
            else navigate(-1)
          }}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card"
          aria-label="返回"
        >
          <ChevronLeft size={18} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[16.5px] font-semibold tracking-tight">{title}</h1>
        {desc && <p className="truncate text-[11px] text-faint">{desc}</p>}
      </div>
      {right}
    </header>
  )
}
