import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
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
import { CONDITION_LABEL, TRADES, conditionFromScore } from '../data/secondhand'
import { roughQuote } from '../lib/resale'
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

export default function Resale() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)

  const listed = useMemo(() => garments.filter((g) => g.listedForResale), [garments])
  const sellable = useMemo(
    () =>
      garments
        .filter((g) => !g.isBase && !g.listedForResale)
        .map((g) => ({ g, est: roughQuote(g.price, g.purchasedAt, g.healthScore) }))
        .sort((a, b) => b.est - a.est),
    [garments],
  )

  const potential = sellable.reduce((s, x) => s + x.est, 0)
  const activeTrades = TRADES.filter((t) => !['done', 'cancelled'].includes(t.stage))
  const settled = TRADES.filter((t) => t.stage === 'done').reduce((s, t) => s + t.net, 0)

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
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/85 px-1.5 py-0.5 text-[8.5px] text-ink">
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
            desc={listed.length ? `${listed.length} 件正在挂牌` : '还没有挂售的衣物'}
            action={
              listed.length > 0 ? (
                <button onClick={() => navigate('/trades')} className="flex items-center gap-0.5 text-[11px] text-accent">
                  看交易 <ArrowRight size={11} />
                </button>
              ) : undefined
            }
          />
          {listed.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
              <p className="text-[11.5px] text-faint">从上面「开始回收」挑一件，30 秒挂出第一件</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {listed.slice(0, 6).map((g) => (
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

        {/* ---- 环保账 ---- */}
        <Card className="mt-3 bg-mint-soft">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-mint">
            <Leaf size={13} /> 环保账
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-mint/85">
            一件棉质 T 恤多穿 9 个月，约减少 5–8 kg CO₂e。
            平台的回收与转售链路，本质是把「丢弃」变成「继续穿」——
            这也是档案存在的意义。
          </p>
        </Card>
      </div>
    </div>
  )
}
