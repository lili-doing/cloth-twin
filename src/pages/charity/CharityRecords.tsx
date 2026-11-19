import { useNavigate } from 'react-router-dom'
import { HeartHandshake, Package } from 'lucide-react'
import { PageHeader } from '../../components/Shell'
import { useStore } from '../../store/useStore'
import { DONATION_STATUS } from '../../data/charity'
import { cn } from '../../lib/utils'

/**
 * 捐赠记录。
 *
 * 记录是用户在「可捐赠衣物」页自己产生的，存在本地。
 * 状态三档：待取件 → 已取件 → 已送达。演示版不自动推进，
 * 所以这里只展示当前状态，不假装会实时更新。
 */
export default function CharityRecords() {
  const navigate = useNavigate()
  const donations = useStore((s) => s.donations)

  const total = donations.reduce((n, d) => n + d.garmentIds.length, 0)

  return (
    <div className="flex min-h-full flex-col pb-0">
      <PageHeader
        title="捐赠记录"
        desc={donations.length ? `${donations.length} 次 · 共 ${total} 件` : '还没有捐过'}
        backTo="/me"
      />

      <div className="flex-1 px-4 pt-2">
        {donations.length === 0 ? (
          <div className="mt-14 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint-soft text-mint">
              <HeartHandshake size={22} />
            </div>
            <div className="mt-3.5 text-[13px] font-medium">还没有捐赠记录</div>
            <p className="mx-auto mt-1.5 max-w-[250px] text-[11px] leading-relaxed text-faint">
              挑几件不穿的衣物送出去，它们会被送到山区、灾区或社区回收点。
            </p>
            <button
              onClick={() => navigate('/charity/items')}
              className="mt-5 rounded-full bg-ink px-5 py-2.5 text-[12px] font-medium text-white active:scale-95"
            >
              去挑几件
            </button>
          </div>
        ) : (
          <div className="space-y-2.5 pb-6">
            {donations.map((d) => {
              const at = new Date(d.at)
              const when = `${at.getMonth() + 1} 月 ${at.getDate()} 日 ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
              return (
                <div key={d.id} className="rounded-2xl bg-surface p-3.5 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium">{d.orgName}</div>
                      <div className="mt-0.5 text-[10px] text-faint">{when}</div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-medium',
                        d.status === 'pending'
                          ? 'bg-[#FDF3E3] text-warn'
                          : d.status === 'picked'
                            ? 'bg-accent-soft text-accent'
                            : 'bg-mint-soft text-mint',
                      )}
                    >
                      {DONATION_STATUS[d.status]}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-paper px-2.5 py-2">
                    <Package size={11} className="mt-[3px] shrink-0 text-faint" />
                    <div className="min-w-0 text-[10.5px] leading-relaxed text-muted">
                      {d.garmentNames.length} 件 · {d.garmentNames.join('、')}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <button
          onClick={() => navigate('/charity/items')}
          className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-medium text-white shadow-pill active:scale-[0.985]"
        >
          <HeartHandshake size={15} /> 再捐几件
        </button>
      </div>
    </div>
  )
}
