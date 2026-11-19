import { useNavigate } from 'react-router-dom'
import { Clock, MapPin, Package, Shirt } from 'lucide-react'
import { PageHeader } from '../../components/Shell'
import { CHARITY_ORGS, type CharityOrg } from '../../data/charity'
import { cn } from '../../lib/utils'

/**
 * 合作机构。
 *
 * 静态名录：真实机构对接要接公益平台，这里给一份可用的本地清单，
 * 让用户知道"捐出去的东西会去哪、什么时间收、收什么样的"。
 */
const KIND_STYLE: Record<CharityOrg['kind'], string> = {
  山区: 'bg-mint-soft text-mint',
  灾区: 'bg-[#FDEDEE] text-danger',
  社区: 'bg-line/70 text-muted',
}

export default function CharityOrgs() {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-full flex-col pb-0">
      <PageHeader title="合作机构" desc={`${CHARITY_ORGS.length} 个接收点`} backTo="/me" />

      <div className="flex-1 space-y-2.5 px-4 pt-2 pb-6">
        {CHARITY_ORGS.map((o) => (
          <div key={o.id} className="rounded-2xl bg-surface p-3.5 shadow-card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 text-[12.5px] font-medium leading-snug">{o.name}</div>
              <span
                className={cn(
                  'shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-medium',
                  KIND_STYLE[o.kind],
                )}
              >
                {o.kind}
              </span>
            </div>

            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted">
                <MapPin size={11} className="mt-[3px] shrink-0 text-faint" />
                <span className="min-w-0">
                  {o.city} · {o.address}
                </span>
              </div>
              <div className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted">
                <Clock size={11} className="mt-[3px] shrink-0 text-faint" />
                <span className="min-w-0">{o.hours}</span>
              </div>
              <div className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted">
                <Package size={11} className="mt-[3px] shrink-0 text-faint" />
                <span className="min-w-0">{o.accepts}</span>
              </div>
            </div>
          </div>
        ))}

        <div className="rounded-2xl bg-paper px-3.5 py-3 text-[10.5px] leading-relaxed text-faint">
          名录为演示数据。实际捐赠前请先电话确认接收时间与品类要求，
          避免白跑一趟。
        </div>
      </div>

      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <button
          onClick={() => navigate('/charity/items')}
          className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-medium text-white shadow-pill active:scale-[0.985]"
        >
          <Shirt size={15} /> 挑几件去捐
        </button>
      </div>
    </div>
  )
}
