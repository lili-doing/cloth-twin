import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Sparkles, Wand2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Card, Empty, SectionTitle } from '../components/ui'
import { ai } from '../services/ai'
import type { OutfitSuggestion } from '../types'
import { cn } from '../lib/utils'

export default function Outfits() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const setTryOn = useStore((s) => s.setTryOn)
  const saved = useStore((s) => s.outfits)

  const [items, setItems] = useState<OutfitSuggestion[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    ai.suggestOutfits({ garments, limit: 6 })
      .then((res) => {
        if (alive) setItems(res)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [garments])

  function wear(ids: string[]) {
    setTryOn(ids)
    /*
     * 必须是 /fitting。原来写的是 /try-on，那是早期路由留下的历史重定向
     * （App.tsx 里 Navigate to="/"），所以「试穿这套」点下去会直接掉回首页，
     * 用户看到的是首页而不是试衣间。这里带的是 store 里的 tryOnIds，
     * TryOnRoom 自己会读，不需要走 URL 参数。
     */
    navigate('/fitting')
  }

  return (
    <div className="space-y-5 px-4 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium tracking-tight">推荐组合</h2>
          <p className="mt-1 text-[12.5px] text-muted">
            由 {ai.label} 计算，评分依据色相关系、图案密度、成色与上身还原度。第一条是基础款兜底，其余按综合分排序
          </p>
        </div>
        <Badge tone="accent">
          <Sparkles size={11} /> {garments.length} 件衣物参与计算
        </Badge>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-[12.5px] text-muted">
          <Loader2 size={15} className="animate-spin" /> 正在计算搭配…
        </div>
      ) : items.length === 0 ? (
        <Empty
          title="需要至少一件上衣和一件下装"
          desc="先到数字橱窗建档，搭配引擎会自动给出组合。"
          action={<Button size="sm" onClick={() => navigate('/wardrobe/new')}>去建档</Button>}
        />
      ) : (
        <div className="grid gap-4">
          {items.map((s, idx) => {
            const gs = s.garmentIds.map((id) => garments.find((g) => g.id === id)).filter(Boolean)
            /*
             * 评分里带了「写实网格加权」，两件都是真模型时会 +24，
             * 原始加权分本身就能到 90 左右，加起来会超过 100。
             * 界面上「综合分」是一百分制，超出去会显得像个 bug，这里夹住。
             */
            const top = Math.min(100, Math.round(s.score))
            return (
              <Card key={idx} className="fade-up flex flex-col" padded={false}>
                <div className="flex items-center gap-1 rounded-t-2xl bg-studio/60 px-4 py-4">
                  {gs.map((g) => (
                    <div key={g!.id} className="flex-1 text-center">
                      {/*
                       * 用衣物自己的实拍封面，而不是矢量轮廓。
                       * 矢量图只是按品类画个形状，白 T 和任何一件白 T 都长一样，
                       * 用户会觉得「这根本不是我那件衣服」。
                       */}
                      <GarmentFlat spec={g!.spec} photo={g!.photos[0]} size={96} className="mx-auto" />
                      <div className="mt-1 truncate text-[10.5px] text-muted">{g!.name}</div>
                    </div>
                  ))}
                  {gs.length === 1 && <div className="flex-1" />}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium">
                        {s.kind === 'basics' ? '最稳的一套' : `组合 ${idx + 1}`}
                      </div>
                      <div className="mt-0.5 text-[11px] text-faint">{s.occasion}</div>
                    </div>
                    {s.kind === 'basics' ? (
                      <div className="shrink-0 rounded-full bg-accent/10 px-2.5 py-1 text-[10.5px] font-medium text-accent">
                        基础款兜底
                      </div>
                    ) : (
                      <div className="text-right">
                        <div
                          className={cn(
                            'tabular text-[22px] font-medium leading-none',
                            top >= 85 ? 'text-accent' : top >= 70 ? 'text-ink' : 'text-warn',
                          )}
                        >
                          {top}
                        </div>
                        <div className="text-[10px] text-faint">综合分</div>
                      </div>
                    )}
                  </div>

                  <ul className="mt-3 space-y-1.5">
                    {s.reasons.map((r, i) => (
                      <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-muted">
                        <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ink/25" />
                        {r}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-4 flex gap-2">
                    <Button size="sm" className="flex-1" onClick={() => wear(s.garmentIds)}>
                      试穿这套
                    </Button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <div>
        <SectionTitle title="已收藏的搭配" desc="手动整理的固定组合" />
        <div className="grid gap-3">
          {saved.map((o) => (
            <Card key={o.id} className="flex items-center gap-3">
              <div className="flex gap-1">
                {o.garmentIds.map((id) => {
                  const g = garments.find((x) => x.id === id)
                  return g ? <GarmentFlat key={id} spec={g.spec} size={48} /> : null
                })}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{o.name}</div>
                <div className="text-[10.5px] text-faint">{o.occasion}</div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => wear(o.garmentIds)}>
                试穿
              </Button>
            </Card>
          ))}
          {saved.length === 0 && (
            <Card className="col-span-full flex items-center gap-2 text-[11.5px] text-faint">
              <Wand2 size={14} /> 还没有收藏的搭配
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
