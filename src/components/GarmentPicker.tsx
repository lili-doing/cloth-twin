import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, Store, Shirt } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from './GarmentFlat'
import { CATALOG } from '../data/catalog'
import { SECONDHAND, TRADED_GARMENT_IDS } from '../data/secondhand'
import { baseWearGarments } from '../three/basewear'
import { layerOf, type Garment, type GarmentLayer, type GarmentSpec } from '../types'
import { cn, money, uid } from '../lib/utils'

type Pick = { key: string; layer: GarmentLayer }
type Source = 'mine' | 'shop'

const LAYERS: GarmentLayer[] = ['top', 'bottom', 'onepiece', 'outer']
const LAYER_SHORT: Record<GarmentLayer, string> = {
  top: '上衣',
  bottom: '下装',
  onepiece: '连衣裙',
  outer: '外套',
}

/** 商城商品 → 一件可试穿的候选档案（确认后才真正落进衣橱） */
function candidate(name: string, brand: string, price: number, spec: GarmentSpec): Garment {
  const now = new Date().toISOString()
  return {
    id: uid('cand'),
    name,
    category: spec.category,
    brand,
    sizeLabel: 'M',
    tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
    spec,
    price,
    purchasedAt: now,
    createdAt: now,
    photos: [],
    healthScore: 100,
    issues: [],
    careLog: [{ id: uid(), at: now, kind: 'inspect', note: '从商城试穿加入档案', by: '商城' }],
    washCount: 0,
    wearCount: 0,
    listedForResale: false,
    archived: true,
  }
}

/**
 * 挑衣服浮层。
 *
 * 关键约束：**它是浮层，不是路由**。
 * 勾完按「确认上身」原地回到 3D，地址栏全程不动——因为用户是在试，
 * 不是去买；一旦跳去商城，回来时搭配就丢了。
 *
 * 两个来源：
 *   我的衣橱 —— 已经建档的衣物（含基础贴身层）
 *   商城同款 —— 一手目录 + 二手市集，衣服和商城完全一致，但这里只试不买
 */
export function GarmentPicker({
  open,
  onClose,
  initial,
  onConfirm,
  initialSource = 'mine',
}: {
  open: boolean
  onClose: () => void
  initial: string[]
  onConfirm: (ids: string[]) => void
  initialSource?: Source
}) {
  const garments = useStore((s) => s.garments)
  const body = useStore((s) => s.body)
  const addGarment = useStore((s) => s.addGarment)
  const soldIds = useStore((s) => s.soldIds)

  const [host, setHost] = useState<HTMLElement | null>(null)
  const [source, setSource] = useState<Source>(initialSource)
  const [layer, setLayer] = useState<GarmentLayer>('top')
  const [draft, setDraft] = useState<Pick[]>([])

  const wardrobe = useMemo(() => [...baseWearGarments(body), ...garments], [body, garments])

  /* 每次打开都从当前上身状态重新开始，避免带着上次的残留 */
  useEffect(() => {
    if (!open) return
    setHost(document.querySelector('.app-frame') as HTMLElement | null)
    const mine = initial
      .map((id) => wardrobe.find((g) => g.id === id))
      .filter((g): g is Garment => !!g)
      .map((g) => ({ key: g.id, layer: layerOf(g.category) }))
    setDraft(mine)
    setSource(initialSource)
    setLayer('top')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const mineList = useMemo(
    () => wardrobe.filter((g) => layerOf(g.category) === layer),
    [wardrobe, layer],
  )

  /*
   * 已卖掉的和已经进了交易流程的二手，不能再出现在「挑一件上身」里。
   * 这个选择器是照同款建档用的，如果还能选到别人已经买走的孤品，
   * 用户点完会得到一件根本不存在的衣服——和集市列表的口径也对不上。
   */
  const shopAll = useMemo(
    () => [
      ...CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        brand: p.brand,
        price: p.price,
        spec: p.spec,
        kind: '一手' as const,
      })),
      ...SECONDHAND.filter((p) => !soldIds.includes(p.id) && !TRADED_GARMENT_IDS.has(p.id)).map(
        (p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          price: p.price,
          spec: p.spec,
          kind: '二手' as const,
        }),
      ),
    ],
    [soldIds],
  )
  const shopList = useMemo(
    () => shopAll.filter((p) => layerOf(p.spec.category) === layer),
    [shopAll, layer],
  )

  const picked = useMemo(() => new Set(draft.map((p) => p.key)), [draft])

  function toggle(key: string, l: GarmentLayer) {
    setDraft((prev) => {
      if (prev.some((p) => p.key === key)) return prev.filter((p) => p.key !== key)
      let next = prev
      if (l === 'onepiece') {
        next = next.filter((p) => p.layer !== 'top' && p.layer !== 'bottom' && p.layer !== 'onepiece')
      } else if (l === 'top' || l === 'bottom') {
        next = next.filter((p) => p.layer !== l && p.layer !== 'onepiece')
      } else {
        next = next.filter((p) => p.layer !== 'outer')
      }
      return [...next, { key, layer: l }]
    })
  }

  function confirm() {
    const ids: string[] = []
    for (const p of draft) {
      if (!p.key.startsWith('shop:')) {
        ids.push(p.key)
        continue
      }
      const item = shopAll.find((x) => x.id === p.key.slice(5))
      if (!item) continue
      /* 同名衣物已经建过档就复用，别重复建档 */
      const exist = garments.find((g) => g.name === item.name)
      if (exist) {
        ids.push(exist.id)
        continue
      }
      const g = candidate(item.name, item.brand, item.price, item.spec)
      addGarment(g)
      ids.push(g.id)
    }
    onConfirm(ids)
  }

  if (!open || !host) return null

  return createPortal(
    <div className="absolute inset-0 z-50 flex flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-4">
        <button
          onClick={onClose}
          className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
          aria-label="关闭"
        >
          <ChevronLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[15.5px] font-semibold tracking-tight">挑衣服</div>
          <div className="text-[10.5px] text-faint">选好按确认，直接回 3D 试，不跳页</div>
        </div>
      </header>

      {/* 来源：我的衣橱 / 商城同款 */}
      <div className="flex shrink-0 gap-2 px-4 pb-2">
        {(
          [
            { id: 'mine' as const, label: '我的衣橱', icon: Shirt, count: wardrobe.length },
            { id: 'shop' as const, label: '商城同款', icon: Store, count: shopAll.length },
          ]
        ).map((s) => {
          const Icon = s.icon
          return (
            <button
              key={s.id}
              onClick={() => setSource(s.id)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[11.5px] transition-colors',
                source === s.id ? 'bg-ink font-medium text-white' : 'bg-surface text-muted shadow-card',
              )}
            >
              <Icon size={13} />
              {s.label}
              <span className={cn('text-[10px]', source === s.id ? 'text-white/60' : 'text-faint')}>
                {s.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* 层 */}
      <div className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2">
        {LAYERS.map((l) => (
          <button
            key={l}
            onClick={() => setLayer(l)}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-[11px] transition-colors',
              layer === l ? 'bg-accent-soft font-medium text-accent' : 'bg-surface text-muted shadow-card',
            )}
          >
            {LAYER_SHORT[l]}
          </button>
        ))}
      </div>

      {source === 'shop' && (
        <div className="mx-4 mb-2 shrink-0 rounded-xl bg-accent-soft/70 px-3 py-2 text-[10px] leading-relaxed text-accent">
          这里的衣服和商城完全一样，但只拿来试穿。确认后会先落进候选衣橱，不会下单。
        </div>
      )}

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="grid grid-cols-3 gap-2">
          {source === 'mine'
            ? mineList.map((g) => (
                <PickCard
                  key={g.id}
                  name={g.name}
                  sub={g.brand}
                  checked={picked.has(g.id)}
                  onClick={() => toggle(g.id, layerOf(g.category))}
                >
                  {g.photos.length > 0 ? (
                    <img src={g.photos[0]} alt={g.name} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <GarmentFlat
                      spec={g.spec}
                      size={44}
                      className="drop-shadow-[0_3px_5px_rgba(23,21,31,0.16)]"
                    />
                  )}
                </PickCard>
              ))
            : shopList.map((p) => (
                <PickCard
                  key={p.id}
                  name={p.name}
                  sub={`${money(p.price)} · ${p.kind}`}
                  checked={picked.has(`shop:${p.id}`)}
                  onClick={() => toggle(`shop:${p.id}`, layerOf(p.spec.category))}
                >
                  <GarmentFlat
                  spec={p.spec}
                  size={44}
                  className="drop-shadow-[0_3px_5px_rgba(23,21,31,0.16)]"
                />
                </PickCard>
              ))}
        </div>

        {(source === 'mine' ? mineList : shopList).length === 0 && (
          <div className="rounded-2xl border border-dashed border-line py-12 text-center text-[11.5px] text-faint">
            {source === 'mine' ? '这个品类还没有建档衣物' : '这个品类暂时没有商品'}
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t border-line bg-surface px-4 pb-4 pt-3">
        <div className="flex items-center justify-between">
          <div className="text-[11.5px] text-muted">
            已选 <span className="font-semibold text-ink">{draft.length}</span> 件
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded-full bg-studio px-4 py-2.5 text-[12px] text-muted"
            >
              取消
            </button>
            <button
              onClick={confirm}
              className="rounded-full bg-ink px-5 py-2.5 text-[12.5px] font-medium text-white shadow-pill active:scale-[0.98]"
            >
              确认上身
            </button>
          </div>
        </div>
      </footer>
    </div>,
    host,
  )
}

function PickCard({
  name,
  sub,
  checked,
  onClick,
  children,
}: {
  name: string
  sub: string
  checked: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'relative overflow-hidden rounded-xl border bg-surface p-1 text-left transition-all',
        checked ? 'border-accent ring-2 ring-accent/35' : 'border-line',
      )}
    >
      <div className="flex h-[74px] items-center justify-center overflow-hidden rounded-lg bg-studio/70">
        {children}
      </div>
      <div className="mt-1 truncate px-0.5 text-[10px] leading-tight text-ink">{name}</div>
      <div className="truncate px-0.5 pb-0.5 text-[9px] leading-tight text-faint">{sub}</div>
      <span
        className={cn(
          'absolute right-1.5 top-1.5 grid h-[17px] w-[17px] place-items-center rounded-full transition-colors',
          checked ? 'bg-accent text-white' : 'bg-white/90 text-ink/25 ring-1 ring-ink/20',
        )}
      >
        <Check size={10} />
      </span>
    </button>
  )
}
