import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/Shell'
import { useStore } from '../store/useStore'
import { TRADED_GARMENT_IDS, TRADES } from '../data/secondhand'
import { myTrades } from '../lib/resale'
import { cn } from '../lib/utils'
import Orders from './Orders'
import Resale from './Resale'
import Trades from './Trades'

/**
 * 「我的交易」——把原来三个页面合成一页。
 *
 * 之前 /orders（洗护+购物）、/trades（成交流程）、/resale（挂售看板）
 * 是三个并列的二级页，都在「我的」下面、都是列表/看板，点进去还要再退出来
 * 才能看另一条线。对手机这种一屏一事的场景，三个入口就是三次导航。
 *
 * 这里用一条 tab 把它们串起来：洗护 / 购物 / 挂售 / 交易。
 * 三个原页面没有被改写，只是加了 embedded 开关（不再画自己的页头），
 * 各自的业务逻辑一行没动——合并的是外壳，不是逻辑。
 */

type Tab = 'care' | 'buy' | 'resale' | 'trades'

const TABS: { id: Tab; label: string }[] = [
  { id: 'care', label: '洗护' },
  { id: 'buy', label: '购物' },
  { id: 'resale', label: '挂售' },
  { id: 'trades', label: '交易' },
]

const DESC: Record<Tab, string> = {
  care: '取件、洗护、送回全链路可追溯',
  buy: '买回来的衣服已经进衣橱',
  resale: '待回收、在售、挂太久的都在这',
  trades: '成交后的查验、发货与打款',
}

export default function Deals() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : 'care'

  const orders = useStore((s) => s.orders)
  const purchases = useStore((s) => s.purchases)
  const garments = useStore((s) => s.garments)

  const listedCount = garments.filter(
    (g) => g.listedForResale && !TRADED_GARMENT_IDS.has(g.id),
  ).length
  const activeTrades = [
    ...TRADES,
    ...myTrades(garments).filter((t) => !t.garmentId || !TRADED_GARMENT_IDS.has(t.garmentId)),
  ].filter((t) => !['done', 'cancelled'].includes(t.stage)).length

  const count: Record<Tab, number> = {
    care: orders.length,
    buy: purchases.length,
    resale: listedCount,
    trades: activeTrades,
  }

  const go = (id: Tab) => {
    const next = new URLSearchParams(params)
    next.set('tab', id)
    setParams(next, { replace: true })
  }

  return (
    <div className="pb-6">
      <PageHeader title="我的交易" desc={DESC[tab]} backTo="/me" />

      <div className="px-4">
        <div className="flex gap-1 rounded-[18px] bg-ink/[0.055] p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => go(t.id)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1 rounded-[14px] py-2 text-[12px] transition-all',
                tab === t.id ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted',
              )}
            >
              {t.label}
              {count[t.id] > 0 && (
                <span className="tabular text-[9.5px] text-faint">{count[t.id]}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {tab === 'care' && <Orders embedded mode="care" />}
      {tab === 'buy' && <Orders embedded mode="buy" />}
      {/* 这两个页面原来自带页头，嵌进来之后需要自己补一段上间距 */}
      {tab === 'resale' && (
        <div className="mt-3">
          <Resale embedded />
        </div>
      )}
      {tab === 'trades' && (
        <div className="mt-3">
          <Trades embedded />
        </div>
      )}
    </div>
  )
}
