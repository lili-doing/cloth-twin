import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { CATALOG } from '../data/catalog'
import { SECONDHAND } from '../data/secondhand'
import { cn, money } from '../lib/utils'

/**
 * 购物车。
 *
 * 跟闲鱼不一样：闲鱼的「我想要」是一对一聊天议价，二手衣服一件一个卖家，
 * 拼单没意义；但这里卖的是带档案的衣服，平台托管、统一发货，
 * 所以能像普通电商一样攒一车再结——这也是「集市」和「聊天」分开的原因。
 */
export default function Cart() {
  const navigate = useNavigate()
  const cart = useStore((s) => s.cart)
  const garments = useStore((s) => s.garments)
  const setCartQty = useStore((s) => s.setCartQty)
  const removeFromCart = useStore((s) => s.removeFromCart)
  const clearCart = useStore((s) => s.clearCart)

  /**
   * 记「取消勾选的」而不是「勾选的」。
   *
   * 购物车是从 IndexedDB 异步读回来的：如果默认值是空数组，
   * 刷新后打开购物车会看到一车东西但一件都没选、结算按钮是灰的，
   * 很像坏了。反过来记取消项，新读进来的商品天然就是选中的。
   */
  const [off, setOff] = useState<string[]>([])

  /**
   * 购物车存的是「加购那一刻」的快照，商品改名或改价之后，老条目会一直显示旧值。
   * 这里按 id 回查一次当前数据（商城 / 二手 / 衣橱三处同源），查得到就用当前的。
   */
  const liveCart = useMemo(
    () =>
      cart.map((c) => {
        const p = CATALOG.find((x) => x.id === c.id)
        const s = SECONDHAND.find((x) => x.id === c.id)
        const g = garments.find((x) => x.id === c.id)
        const name = p?.name ?? s?.name ?? g?.name
        const price =
          p?.price ?? s?.price ?? (g ? g.resalePrice ?? Math.round(g.price * 0.5) : undefined)
        if (name === undefined && price === undefined) return c
        return { ...c, name: name ?? c.name, price: price ?? c.price }
      }),
    [cart, garments],
  )

  const picked = useMemo(() => liveCart.filter((c) => !off.includes(c.id)), [liveCart, off])
  const total = picked.reduce((n, c) => n + c.price * c.qty, 0)
  const count = picked.reduce((n, c) => n + c.qty, 0)
  const allOn = cart.length > 0 && off.length === 0

  function toggle(id: string) {
    setOff((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  if (!cart.length) {
    return (
      <div className="pb-10">
        <CartHeader onBack={() => navigate(-1)} />
        <div className="mt-20 px-8 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-accent-soft text-accent">
            <ShoppingCart size={26} />
          </div>
          <div className="mt-4 text-[14px] font-medium">购物车是空的</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            去圈子「集市」逛逛，看到喜欢的就加进来，攒够了一起结。
          </p>
          <button
            onClick={() => navigate('/circle?tab=market')}
            className="mt-5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-medium text-white active:scale-95"
          >
            去集市看看
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      <CartHeader
        onBack={() => navigate(-1)}
        right={
          <button
            onClick={() => {
              clearCart()
              setOff([])
            }}
            className="flex items-center gap-1 rounded-full bg-surface px-3 py-2 text-[11.5px] text-muted shadow-card active:scale-95"
          >
            <Trash2 size={12} /> 清空
          </button>
        }
      />

      <div className="mt-3 space-y-2.5 px-4">
        {liveCart.map((c) => {
          const on = !off.includes(c.id)
          return (
            <div key={c.id} className="flex gap-2.5 rounded-2xl bg-surface p-2.5 shadow-card">
              <button
                onClick={() => toggle(c.id)}
                aria-label={on ? '取消选择' : '选择'}
                className={cn(
                  'mt-8 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors',
                  on ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-transparent',
                )}
              >
                <Check size={11} />
              </button>

              <div
                className="flex h-[76px] w-[62px] shrink-0 items-center justify-center overflow-hidden rounded-xl"
                style={{ background: c.tone ?? 'rgb(243 240 255 / 0.7)' }}
              >
                {c.spec ? (
                  <GarmentFlat spec={c.spec} size={46} />
                ) : (
                  <span className="text-[30px] leading-none">{c.glyph}</span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-[12px] font-medium leading-snug">{c.name}</div>
                <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-faint">
                  {c.brand && <span className="truncate">{c.brand}</span>}
                  {c.tryable && (
                    <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-accent">
                      可试穿
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex items-end justify-between">
                  <span className="tabular text-[13.5px] font-semibold">{money(c.price)}</span>

                  {c.unique ? (
                    // 集市二手是孤品，数量只能是 1，给个加号等于骗人
                    <span className="rounded-full bg-ink/[0.055] px-2 py-0.5 text-[9.5px] text-muted">
                      仅此一件
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setCartQty(c.id, c.qty - 1)}
                        aria-label="减一件"
                        className="grid h-6 w-6 place-items-center rounded-full bg-ink/[0.055] text-muted active:scale-95"
                      >
                        <Minus size={11} />
                      </button>
                      <span className="tabular w-4 text-center text-[12px]">{c.qty}</span>
                      <button
                        onClick={() => setCartQty(c.id, c.qty + 1)}
                        aria-label="加一件"
                        className="grid h-6 w-6 place-items-center rounded-full bg-ink/[0.055] text-muted active:scale-95"
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => {
                  removeFromCart(c.id)
                  setOff((prev) => prev.filter((x) => x !== c.id))
                }}
                aria-label="删除"
                className="mt-8 h-fit shrink-0 text-faint active:scale-95"
              >
                <Trash2 size={13} />
              </button>
            </div>
          )
        })}
      </div>

      <p className="mt-3 px-4 text-[10px] leading-relaxed text-faint">
        集市里的衣服一件只有一件，付款后卖家那边会立刻下架，不会出现同款被买两次。
      </p>

      {/* ---- 底部结算栏 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <button
            onClick={() =>
              setOff(allOn ? cart.map((c) => c.id) : [])
            }
            className="flex shrink-0 items-center gap-1.5"
          >
            <span
              className={cn(
                'grid h-[18px] w-[18px] place-items-center rounded-full border transition-colors',
                allOn ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-transparent',
              )}
            >
              <Check size={11} />
            </span>
            <span className="text-[11.5px] text-muted">全选</span>
          </button>

          <div className="ml-auto text-right">
            <div className="flex items-baseline gap-1">
              <span className="text-[10.5px] text-faint">合计</span>
              <span className="tabular text-[17px] font-semibold text-accent">{money(total)}</span>
            </div>
            <div className="text-[9.5px] text-faint">已选 {count} 件 · 包邮</div>
          </div>

          <button
            disabled={!picked.length}
            onClick={() => navigate(`/checkout?buy=${picked.map((c) => c.id).join(',')}&from=cart`)}
            className="h-11 shrink-0 rounded-full bg-accent px-5 text-[13px] font-medium text-white active:scale-95 disabled:bg-ink/15 disabled:text-faint"
          >
            去结算
          </button>
        </div>
      </div>
    </div>
  )
}

function CartHeader({ onBack, right }: { onBack: () => void; right?: React.ReactNode }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-4">
      <button
        onClick={onBack}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95"
        aria-label="返回"
      >
        <ArrowLeft size={17} />
      </button>
      <h1 className="min-w-0 flex-1 text-[17px] font-semibold tracking-tight">购物车</h1>
      {right}
    </header>
  )
}
