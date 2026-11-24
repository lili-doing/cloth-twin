import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Leaf,
  Package,
  Receipt,
  Recycle,
  Sparkles,
  Tag,
  TrendingDown,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Card, SectionTitle } from '../components/ui'
import { CONDITION_LABEL, TRADED_GARMENT_IDS, TRADES, conditionFromScore } from '../data/secondhand'
import { DORMANT_DAYS, dormantListings, myTrades, roughQuote } from '../lib/resale'
import { buildCarbonLedger } from '../lib/carbon'
import { cn, money } from '../lib/utils'

/**
 * 平台回收工作台（和「自己发闲置」是两条不同的业务线）。
 *
 * 自己卖：商城「二手/卖闲置」→ /publish，一张表 30 秒挂出去。
 * 交给平台：这里 → /resale/sell 五步向导，拍照核验、成色瑕疵、
 *            平台验真寄售与资金托管，省心但流程更长。
 *
 * 这一页只做看板：还剩多少能回收、在售几件、钱到哪一步了。
 * 挂牌流程拆到分步向导里，避免把拍照、填表、定价、上架全塞进一个长页面。
 */

export default function Resale({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const donations = useStore((s) => s.donations)
  const updateGarment = useStore((s) => s.updateGarment)
  /**
   * 刚降过价的：记下「实际应用的那个价」。
   *
   * 不能存个 id 就完事——降价之后建议价会按新价再算一遍（150 → 135），
   * 确认文案如果读 suggestions，就会显示一个从没被应用过的数字。
   */
  const [dropped, setDropped] = useState<Record<string, number>>({})
  // 和「碳足迹账单」同一份计算，这一页只做摘要
  const ledger = useMemo(() => buildCarbonLedger(garments, donations), [garments, donations])

  // 已在交易流程里的衣服不算「在售」，否则同一件会在回收页和交易页各出现一次
  const listed = useMemo(
    () => garments.filter((g) => g.listedForResale && !TRADED_GARMENT_IDS.has(g.id)),
    [garments],
  )
  const sellable = useMemo(
    () =>
      garments
        // 已经在交易流程里（含已成交）的衣服不再进「待回收」，避免同一件被卖两次
        .filter((g) => !g.isBase && !g.listedForResale && !TRADED_GARMENT_IDS.has(g.id))
        .map((g) => ({ g, est: roughQuote(g.price, g.purchasedAt, g.healthScore) }))
        .sort((a, b) => b.est - a.est),
    [garments],
  )

  const potential = sellable.reduce((s, x) => s + x.est, 0)
  // 和「二手交易」页用同一份台账：交易记录 + 衣橱里真实挂牌的那几件，
  // 否则这一页说「3 笔进行中」、点进去却看到 4 笔。
  const allTrades = useMemo(
    () => [...TRADES, ...myTrades(garments).filter((t) => !t.garmentId || !TRADED_GARMENT_IDS.has(t.garmentId))],
    [garments],
  )
  const activeTrades = allTrades.filter((t) => !['done', 'cancelled'].includes(t.stage))
  const settled = allTrades.filter((t) => t.stage === 'done').reduce((s, t) => s + t.net, 0)

  /** 挂了很久还没成交的：演示数据 + 真实挂牌超过 30 天的，已在交易里的剔掉 */
  const dormant = useMemo(
    () =>
      dormantListings(garments)
        .filter((d) => !d.garmentId || !TRADED_GARMENT_IDS.has(d.garmentId))
        /*
         * 自己挂的排前面：演示数据没有档案、点不动，只有真实挂牌的能一键降价。
         * 原来按 seed 顺序排，自己的那件永远排在演示数据后面，被 slice(0,3) 截掉，
         * 于是「挂太久了」里全是没法操作的三张卡。
         */
        .sort((a, b) => Number(!!b.garmentId) - Number(!!a.garmentId) || b.days - a.days),
    [garments],
  )

  /*
   * 「挂太久了」里已经单独立卡说明的那几件，不再回到「我的在售」里重复一次。
   * 一页上同一件衣服出现两次，用户会以为挂了两遍。
   */
  const dormantGarmentIds = useMemo(() => {
    const out = new Set<string>()
    for (const d of dormant) if (d.garmentId) out.add(d.garmentId)
    return out
  }, [dormant])
  const freshListed = listed.filter((g) => !dormantGarmentIds.has(g.id))

  return (
    <div className="pb-6">
      <div className="px-4">
        {/* ---- 概览 ---- */}
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#1E3A34] via-[#255046] to-[#0FB98A] px-5 py-5 text-white shadow-float">
          <div className="flex items-center gap-1.5 text-[10px] tracking-[0.16em] text-white/50">
            <Recycle size={11} /> RECYCLE PLATFORM
          </div>
          <div className="mt-2 text-[15px] font-semibold tracking-tight">衣橱里还有 {sellable.length} 件能换钱</div>
          <div className="mt-3 flex items-end gap-1">
            <span className="text-[13px] text-white/60">¥</span>
            <span className="tabular text-[30px] font-semibold leading-none">{potential.toLocaleString()}</span>
            <span className="mb-0.5 text-[10.5px] text-white/55">预计可回收</span>
          </div>
          <button
            onClick={() => navigate('/resale/sell?mode=used')}
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-full bg-white py-3 text-[13px] font-semibold text-[#1E3A34] active:scale-[0.99]"
          >
            <Recycle size={15} /> 开始回收
          </button>
          <div className="mt-2 text-center text-[9.5px] text-white/45">
            5 步 · 约 2 分钟 · 档案直通免填表
          </div>
        </div>

        {/* ---- 三个小指标 ---- */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { t: '在售', v: `${listed.length} 件`, icon: Tag },
            { t: '进行中', v: `${activeTrades.length} 笔`, icon: Package },
            { t: '累计到手', v: money(settled), icon: Receipt },
          ].map((x) => (
            <button
              key={x.t}
              onClick={() => navigate(x.t === '在售' ? '/wardrobe' : '/trades')}
              className="rounded-2xl bg-surface p-3 text-left shadow-card active:scale-[0.98]"
            >
              <x.icon size={13} className="text-faint" />
              <div className="mt-1.5 truncate text-[14px] font-semibold tracking-tight">{x.v}</div>
              <div className="text-[9.5px] text-faint">{x.t}</div>
            </button>
          ))}
        </div>

        {/* ---- 待回收 ---- */}
        <div className="mt-5">
          <SectionTitle
            title="待回收"
            desc="按预估残值排序，点进去直接开始挂牌"
          />
          {sellable.length === 0 ? (
            <Card className="py-8 text-center">
              <p className="text-[11.5px] text-muted">衣橱里的衣物都已经挂出去了</p>
              <Button variant="soft" className="mt-3" size="sm" onClick={() => navigate('/wardrobe/new')}>
                去建档
              </Button>
            </Card>
          ) : (
            <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 no-scrollbar">
              {sellable.slice(0, 8).map(({ g, est }) => (
                <button
                  key={g.id}
                  onClick={() => navigate(`/resale/sell?mode=used&g=${g.id}`)}
                  className="w-[128px] shrink-0 rounded-2xl bg-surface p-2 text-left shadow-card active:scale-[0.98]"
                >
                  <div className="relative flex h-[104px] items-center justify-center rounded-xl bg-studio/60">
                    <GarmentFlat spec={g.spec} size={56} />
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/85 px-1.5 py-0.5 text-[9.5px] text-ink">
                      {CONDITION_LABEL[conditionFromScore(g.healthScore, g.wearCount)]}
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[10.5px] font-medium">{g.name}</div>
                  <div className="text-[9px] text-faint">
                    {g.brand} · 穿过 {g.wearCount} 次
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="tabular text-[12px] font-semibold text-mint">≈ {money(est)}</span>
                    <ChevronRight size={11} className="text-faint" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ---- 我的在售 ---- */}
        <div className="mt-5">
          <SectionTitle
            title="我的在售"
            desc={
              freshListed.length
                ? `${freshListed.length} 件正在挂牌`
                : dormantGarmentIds.size
                  ? '挂出去的都在上面「挂太久了」里'
                  : activeTrades.length
                    ? '挂出去的都进交易流程了'
                    : '还没有挂售的衣物'
            }
            action={
              listed.length > 0 ? (
                <button onClick={() => navigate('/deals?tab=trades')} className="flex items-center gap-0.5 text-[11px] text-accent">
                  看交易 <ArrowRight size={11} />
                </button>
              ) : activeTrades.length > 0 ? (
                <button onClick={() => navigate('/deals?tab=trades')} className="flex items-center gap-0.5 text-[11px] text-accent">
                  看交易 <ArrowRight size={11} />
                </button>
              ) : undefined
            }
          />
          {freshListed.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
              <p className="text-[11.5px] text-faint">
                {dormantGarmentIds.size
                  ? '没有新挂出的；挂久了的都在上面，先调价或换主图'
                  : activeTrades.length
                    ? '没有新挂出的衣物；已卖出的都在「二手交易」里跟进度'
                    : '从上面「开始回收」挑一件，30 秒挂出第一件'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {freshListed.slice(0, 6).map((g) => (
                <Link
                  key={g.id}
                  to={`/listing/${g.id}`}
                  className="rounded-2xl bg-surface p-2 shadow-card active:scale-[0.98]"
                >
                  <div className="flex h-[74px] items-center justify-center rounded-xl bg-studio/60">
                    <GarmentFlat spec={g.spec} size={44} />
                  </div>
                  <div className="mt-1.5 truncate text-[10.5px] font-medium">{g.name}</div>
                  <div className="text-[9.5px] text-faint">成色 {g.healthScore}</div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* ---- 挂太久了 ---- */}
        {dormant.length > 0 && (
          <div className="mt-5">
            <SectionTitle
              title="挂太久了"
              desc={`超过 ${DORMANT_DAYS} 天没成交，先看是图的问题还是价的问题`}
            />
            <div className="space-y-2">
              {dormant.slice(0, 3).map((d) => {
                const tip = d.suggestions[0]
                /*
                 * 建议有好几条（换主图 / 降价 / 换个时间上架），第一条不一定是降价。
                 * 一键降价要的是「带价格的建议」，不能只看第一条。
                 */
                const priceTip = d.suggestions.find((s) => s.suggestedPrice)
                return (
                  <div key={d.id} className="rounded-2xl bg-surface p-3 shadow-card">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-[54px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-studio/60">
                        <GarmentFlat spec={d.spec} size={32} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium">{d.name}</div>
                        <div className="mt-0.5 text-[9.5px] text-faint">
                          挂了 {d.days} 天 · 浏览 {d.views} · 收藏 {d.favorites}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="tabular text-[12.5px] font-semibold">{money(d.price)}</div>
                        <div className="text-[9px] text-faint line-through">
                          {money(d.originalPrice)}
                        </div>
                      </div>
                    </div>

                    {tip && (
                      <div className="mt-2 rounded-xl bg-studio/70 px-3 py-2">
                        <div className="flex items-center gap-1 text-[10.5px] font-medium text-ink/80">
                          {tip.kind === 'price' ? (
                            <TrendingDown size={10} className="text-warn" />
                          ) : (
                            <Sparkles size={10} className="text-accent" />
                          )}
                          {tip.title}
                        </div>
                        <p className="mt-0.5 text-[9.5px] leading-relaxed text-muted">{tip.detail}</p>
                        {/*
                         * 第一条建议未必是降价（先图后价）。当降价是「并列建议」时，
                         * 也要把这句话写出来，否则卡片上写着「先换封面」、按钮却是「降到 ¥150」，
                         * 用户不知道这个价是怎么来的。
                         */}
                        {priceTip && priceTip !== tip && (
                          <p className="mt-1 text-[9.5px] leading-relaxed text-muted">
                            同时价格也偏高，建议降到{' '}
                            <span className="text-accent">{money(priceTip.suggestedPrice!)}</span>
                          </p>
                        )}
                        {tip.suggestedPrice && (
                          <div className="mt-1 text-[9.5px] text-accent">
                            建议降到 {money(tip.suggestedPrice)}
                          </div>
                        )}
                      </div>
                    )}

                    {/*
                     * 建议价原来只是「写着看看」——用户还得点进去、自己再输一遍数字。
                     * 有真实档案的（garmentId 存在）就直接给一键降价；
                     * 演示数据没有可写的档案，只留跳转。
                     */}
                    {d.garmentId && priceTip?.suggestedPrice ? (
                      <div className="mt-2 flex gap-2">
                        <button
                          onClick={() => {
                            updateGarment(d.garmentId!, { resalePrice: priceTip.suggestedPrice! })
                            setDropped((prev) => ({ ...prev, [d.id]: priceTip.suggestedPrice! }))
                          }}
                          disabled={d.id in dropped}
                          className={cn(
                            'flex flex-1 items-center justify-center gap-1 rounded-full py-1.5 text-[10.5px] font-medium active:scale-[0.98]',
                            d.id in dropped ? 'bg-mint-soft text-mint' : 'bg-accent text-white',
                          )}
                        >
                          {d.id in dropped ? (
                            <>
                              <Check size={10} /> 已降到 {money(dropped[d.id])}
                            </>
                          ) : (
                            <>
                              <TrendingDown size={10} /> 降到 {money(priceTip.suggestedPrice)}
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => navigate(`/listing/${d.garmentId}`)}
                          className="flex shrink-0 items-center justify-center gap-1 rounded-full bg-ink/[0.055] px-3 py-1.5 text-[10.5px] font-medium text-muted active:scale-[0.98]"
                        >
                          改挂牌 <ArrowRight size={10} />
                        </button>
                      </div>
                    ) : d.garmentId ? (
                      <button
                        onClick={() => navigate(`/listing/${d.garmentId}`)}
                        className="mt-2 flex w-full items-center justify-center gap-1 rounded-full bg-accent-soft py-1.5 text-[10.5px] font-medium text-accent active:scale-[0.98]"
                      >
                        去改挂牌 <ArrowRight size={10} />
                      </button>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ---- 估价口径说明 ---- */}
        <Card className="mt-5">
          <div className="flex items-center gap-2">
            <Sparkles size={14} className="text-accent" />
            <span className="text-[12px] font-medium">残值是怎么算的</span>
            <Badge tone="accent" className="ml-auto">
              <TrendingDown size={9} /> 可解释
            </Badge>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            原价 × 年限折旧 × 成色系数，再按平台同款成交价校正。
            每一步都在定价页拆开给你看，不给一个黑箱数字。
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {['原价', '年限折旧', '成色系数', '同款成交价', '服务费 5%', '运费'].map((t) => (
              <span
                key={t}
                className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[9.5px] text-muted"
              >
                {t}
              </span>
            ))}
          </div>
        </Card>

        {/* ---- 环保账：数字接真实账单，不再是一句口号 ---- */}
        <Card className="mt-3 bg-mint-soft">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-mint">
            <Leaf size={13} /> 环保账
          </div>
          <div className="mt-1.5 flex items-end gap-1">
            <span className="tabular text-[22px] font-semibold leading-none text-mint">
              {ledger.total.toFixed(1)}
            </span>
            <span className="mb-0.5 text-[10px] text-mint/70">kg CO₂e 累计少排</span>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-mint/85">
            相当于少开车 {ledger.carKm} km，或让 {ledger.trees.toFixed(1)} 棵树吸收一年。
            一件棉质 T 恤多穿 9 个月约减少 2–3 kg CO₂e——把「丢弃」变成「继续穿」，
            这也是档案存在的意义。
          </p>
          <button
            onClick={() => navigate('/carbon')}
            className="mt-2 flex items-center gap-0.5 text-[10.5px] font-medium text-mint"
          >
            看碳足迹账单 <ArrowRight size={10} />
          </button>
        </Card>
      </div>
    </div>
  )
}
