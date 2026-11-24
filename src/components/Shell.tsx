import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, Home, Shirt, Store, User, Users } from 'lucide-react'
import { cn } from '../lib/utils'
import { useStore } from '../store/useStore'

/**
 * 五个一级入口，一格一件事。
 *
 * 试穿不再是独立 tab：它并进了首页——首页就是那个 3D 工作台，
 * 左右两栏挑衣服，勾选浮层补全「还没买的也能试」。
 * 所以这里没有中间凸起，五格平权。
 */
const TABS = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/wardrobe', label: '衣橱', icon: Shirt },
  { to: '/shop', label: '商城', icon: Store },
  { to: '/circle', label: '圈子', icon: Users },
  { to: '/me', label: '我的', icon: User },
]

/** 运营类页面用更宽的画框，表格才放得下 */
const WIDE = ['/admin', '/agent']

/**
 * 二级页面归哪个一级入口。
 *
 * NavLink 只按路径前缀匹配，`/listing/p1`、`/cart`、`/resale` 这些都不在
 * 五个 tab 的前缀下，结果底部五个图标全灰——用户在商品页、回收页会不知道自己站在哪。
 */
const BELONGS: Record<string, string> = {
  '/listing': '/shop',
  '/cart': '/shop',
  '/checkout': '/shop',
  // 订单 / 交易 / 回收 已经合并成「我的交易」一页
  '/deals': '/me',
  '/carbon': '/me',
  '/resale': '/me',
  '/trades': '/me',
  '/orders': '/me',
  '/charity': '/me',
  '/care': '/wardrobe',
  '/fitting': '/shop',
}

/** 这几个页面自己没有头部，由外壳统一提供。洗护估价自带分步头部，不在这里 */
const HEADERS: Record<string, { title: string; desc: string }> = {
  '/outfits': { title: '智能搭配', desc: '色相、图案、成色与上身还原度共同决定' },
  '/resale': { title: '平台回收', desc: '验真寄售 · 透明估价 · 资金托管' },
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
  /** 当前所在的二级页属于哪个 tab（没有就是 undefined） */
  const owner = Object.entries(BELONGS).find(([prefix]) =>
    location.pathname.startsWith(prefix),
  )?.[1]

  /**
   * 切页面时把内容区滚回顶部。
   *
   * 滚动容器是 <main>，不是 window，所以浏览器不会自动帮我们复位——
   * 结果就是从「估价页滑到底部 → 提交」之后，订单详情停在中段，
   * 用户看不到页头和状态。
   */
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [location.pathname])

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

        <main ref={mainRef} className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>

        <nav className="relative z-20 shrink-0 border-t border-line/70 bg-surface/90 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-xl">
          <div className="flex items-end justify-between">
            {TABS.map((tab) => {
              const Icon = tab.icon
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end={tab.end}
                  className="relative flex flex-1 flex-col items-center gap-1 py-1.5"
                >
                  {({ isActive }) => {
                    const on = isActive || owner === tab.to
                    return (
                    <>
                      <Icon
                        size={21}
                        strokeWidth={on ? 2.1 : 1.7}
                        className={on ? 'text-ink' : 'text-faint'}
                      />
                      <span
                        className={cn(
                          'text-[10.5px]',
                          on ? 'font-medium text-ink' : 'text-faint',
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
                    )
                  }}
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
  const location = useLocation()
  /**
   * 直接粘链接进来时 history 里没有上一页，navigate(-1) 会把用户甩出应用。
   * react-router 给首个条目的 key 固定是 'default'，用它判断有没有内部历史。
   */
  const goBack = () => {
    if (onBack) onBack()
    else if (backTo) navigate(backTo)
    else if (location.key !== 'default') navigate(-1)
    else navigate('/')
  }
  return (
    <header
      className={cn(
        'sticky top-0 z-20 flex items-center gap-3 px-4 pb-3 pt-3',
        !transparent && 'bg-paper/85 backdrop-blur-xl',
      )}
    >
      {back && (
        <button
          onClick={goBack}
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
