import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Leaf, Recycle, Shirt, Sprout } from 'lucide-react'
import { PageHeader } from '../components/Shell'
import { Card, Empty, SectionTitle } from '../components/ui'
import { useStore } from '../store/useStore'
import { KIND_LABEL, buildCarbonLedger, type CarbonKind } from '../lib/carbon'
import { shortDate } from '../lib/utils'
import { cn } from '../lib/utils'

/**
 * 碳足迹账单。
 *
 * 单独成页而不是塞进「我的」：它需要解释口径、列明细，
 * 塞进个人页会变成又一张没人看的统计卡。
 * 入口在「我的」顶部那张绿色卡上，点进去才是完整账单。
 */

const KIND_ICON: Record<CarbonKind, typeof Leaf> = {
  resale: Recycle,
  donate: Sprout,
  wear: Shirt,
}

export default function Carbon() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const donations = useStore((s) => s.donations)

  const ledger = useMemo(() => buildCarbonLedger(garments, donations), [garments, donations])

  return (
    <div className="pb-6">
      <PageHeader title="碳足迹账单" desc="每一公斤都算得出来" backTo="/me" />

      <div className="px-4">
        {/* ---- 总计 ---- */}
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#0FB98A] via-[#12A87F] to-[#1E3A34] px-5 py-5 text-white shadow-float">
          <div className="flex items-center gap-1.5 text-[10px] tracking-[0.16em] text-white/55">
            <Leaf size={11} /> CARBON LEDGER
          </div>
          <div className="mt-2.5 flex items-end gap-1">
            <span className="tabular text-[34px] font-semibold leading-none">
              {ledger.total.toFixed(1)}
            </span>
            <span className="mb-1 text-[11px] text-white/60">kg CO₂e</span>
          </div>
          <div className="mt-1 text-[10.5px] text-white/55">累计少排放</div>

          <div className="mt-4 flex gap-2">
            <div className="flex-1 rounded-2xl bg-white/10 px-3 py-2.5 backdrop-blur">
              <div className="tabular text-[15px] font-semibold leading-none">
                {ledger.carKm}
                <span className="ml-0.5 text-[10px] font-normal text-white/60">km</span>
              </div>
              <div className="mt-1 text-[9.5px] text-white/55">相当于少开车</div>
            </div>
            <div className="flex-1 rounded-2xl bg-white/10 px-3 py-2.5 backdrop-blur">
              <div className="tabular text-[15px] font-semibold leading-none">
                {ledger.trees}
                <span className="ml-0.5 text-[10px] font-normal text-white/60">棵</span>
              </div>
              <div className="mt-1 text-[9.5px] text-white/55">相当于种树一年</div>
            </div>
          </div>
        </div>

        {/* ---- 三类来源 ---- */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(Object.keys(KIND_LABEL) as CarbonKind[]).map((k) => {
            const Icon = KIND_ICON[k]
            return (
              <div key={k} className="rounded-2xl bg-surface p-3 shadow-card">
                <Icon size={13} className="text-faint" />
                <div className="tabular mt-1.5 truncate text-[14px] font-semibold tracking-tight">
                  {ledger.byKind[k].toFixed(1)}
                  <span className="ml-0.5 text-[9.5px] font-normal text-faint">kg</span>
                </div>
                <div className="text-[9.5px] text-faint">{KIND_LABEL[k]}</div>
              </div>
            )
          })}
        </div>

        {/* ---- 明细 ---- */}
        <div className="mt-5">
          <SectionTitle title="明细" desc={`${ledger.lines.length} 条 · 按时间倒序`} />
          {ledger.lines.length === 0 ? (
            <Empty
              title="还没有减碳记录"
              desc="卖掉一件闲置、捐出一件旧衣，或者只是把衣服多穿几次，都会记在这里。"
              action={
                <button
                  onClick={() => navigate('/deals?tab=resale')}
                  className="mt-1 rounded-full bg-ink px-4 py-2 text-[12px] font-medium text-white"
                >
                  去挂一件
                </button>
              }
            />
          ) : (
            <div className="space-y-2">
              {ledger.lines.slice(0, 30).map((l) => {
                const Icon = KIND_ICON[l.kind]
                return (
                  <div
                    key={l.id}
                    className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card"
                  >
                    <span
                      className={cn(
                        'grid h-9 w-9 shrink-0 place-items-center rounded-full',
                        l.kind === 'resale' && 'bg-accent-soft text-accent',
                        l.kind === 'donate' && 'bg-mint-soft text-mint',
                        l.kind === 'wear' && 'bg-ink/[0.055] text-muted',
                      )}
                    >
                      <Icon size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium">{l.title}</div>
                      <div className="mt-0.5 truncate text-[10px] text-faint">
                        {shortDate(l.at)} · {l.detail}
                      </div>
                    </div>
                    <div className="tabular shrink-0 text-[13px] font-semibold text-mint">
                      −{l.kg.toFixed(1)}
                      <span className="ml-0.5 text-[9px] font-normal text-faint">kg</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* ---- 口径 ---- */}
        <Card className="mt-5">
          <div className="flex items-center gap-2">
            <Leaf size={14} className="text-mint" />
            <span className="text-[12px] font-medium">这些数字怎么来的</span>
          </div>
          <div className="mt-2.5 space-y-2 text-[10.5px] leading-relaxed text-muted">
            <p>
              <strong className="font-medium text-ink">转售 / 捐赠</strong>：
              一件新衣的制造碳排按主材质取基准值（棉 8 kg、牛仔 11 kg、羊毛 12.5 kg、真丝 14 kg、皮革 18 kg），
              乘 0.85 的净减系数——剩下 15% 是洗护、打包和物流真实产生的排放，不抹掉。
            </p>
            <p>
              <strong className="font-medium text-ink">延长穿着</strong>：
              每多穿一次按 0.05 kg 计——一件 8 kg 的棉 T 多穿 9 个月（约 50 次）省下约 2.5 kg，
              和「延长寿命 9 个月减碳 20~30%」的行业口径一致。
            </p>
            <p className="text-faint">
              等效换算：汽油车 0.21 kg/km，一棵树每年吸收 18.3 kg。均为行业常用估算值，不是精确计量。
            </p>
          </div>
        </Card>

        <button
          onClick={() => navigate('/deals?tab=resale')}
          className="mt-3 flex w-full items-center justify-center gap-1 rounded-full bg-accent-soft py-2.5 text-[11.5px] font-medium text-accent"
        >
          继续让衣服多穿一阵 <ArrowRight size={12} />
        </button>
      </div>
    </div>
  )
}
