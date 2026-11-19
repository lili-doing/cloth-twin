import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, HeartHandshake, MapPin } from 'lucide-react'
import { PageHeader } from '../../components/Shell'
import { Sheet } from '../../components/ui'
import { useStore } from '../../store/useStore'
import { CHARITY_ORGS, donatable } from '../../data/charity'
import { cn } from '../../lib/utils'

/**
 * 可捐赠衣物。
 *
 * 只列"够格捐"的那几件：不在售、穿过 2 次以上、成色良好。
 * 选中 → 选接收点 → 写一条待取件记录，然后跳去记录页看结果。
 * 真上门取件是线下的事，这里负责把"我捐了什么、送去哪"记清楚。
 */
export default function CharityItems() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const addDonation = useStore((s) => s.addDonation)

  const items = useMemo(() => donatable(garments), [garments])
  const [picked, setPicked] = useState<string[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [orgId, setOrgId] = useState(CHARITY_ORGS[0].id)

  const chosen = items.filter((g) => picked.includes(g.id))
  const org = CHARITY_ORGS.find((o) => o.id === orgId) ?? CHARITY_ORGS[0]

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }

  function submit() {
    if (!chosen.length) return
    addDonation({
      orgId: org.id,
      orgName: org.name,
      garmentIds: chosen.map((g) => g.id),
      garmentNames: chosen.map((g) => g.name),
    })
    navigate('/charity/records', { replace: true })
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      <PageHeader title="可捐赠衣物" desc="挑几件不穿的，我们上门取走" backTo="/me" />

      <div className="flex-1 px-4 pt-2">
        <div className="rounded-2xl bg-accent-soft/60 px-3.5 py-3 text-[11px] leading-relaxed text-accent">
          只列出够格捐的：不在售、穿过 2 次以上、成色良好。
          <span className="ml-1 font-medium">当前 {items.length} 件</span>
        </div>

        {items.length === 0 ? (
          <div className="mt-14 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent">
              <HeartHandshake size={22} />
            </div>
            <div className="mt-3.5 text-[13px] font-medium">暂时没有可捐的衣物</div>
            <p className="mx-auto mt-1.5 max-w-[240px] text-[11px] leading-relaxed text-faint">
              穿得还不够久的衣服先留着穿。等有闲置了再回来。
            </p>
            <button
              onClick={() => navigate('/wardrobe')}
              className="mt-5 rounded-full bg-ink px-5 py-2.5 text-[12px] font-medium text-white active:scale-95"
            >
              去衣橱看看
            </button>
          </div>
        ) : (
          <div className="mt-3 space-y-2 pb-4">
            {items.map((g) => {
              const on = picked.includes(g.id)
              return (
                <button
                  key={g.id}
                  onClick={() => toggle(g.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.99]',
                    on ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface',
                  )}
                >
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-studio/60">
                    {g.photos[0] && (
                      <img src={g.photos[0]} alt={g.name} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium">{g.name}</div>
                    <div className="mt-0.5 truncate text-[10px] text-faint">
                      {g.brand} · 穿过 {g.wearCount} 次 · 成色 {g.healthScore}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors',
                      on ? 'border-accent bg-accent text-white' : 'border-line text-transparent',
                    )}
                  >
                    <Check size={11} />
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <button
          onClick={() => setSheetOpen(true)}
          disabled={!chosen.length}
          className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-medium text-white shadow-pill active:scale-[0.985] disabled:bg-ink/15 disabled:text-faint disabled:shadow-none"
        >
          <HeartHandshake size={15} />
          {chosen.length ? `预约取件 · ${chosen.length} 件` : '先选几件'}
        </button>
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="送到哪里"
        desc={`${chosen.length} 件衣物，选一个接收点`}
      >
        <div className="space-y-2">
          {CHARITY_ORGS.map((o) => {
            const on = o.id === orgId
            return (
              <button
                key={o.id}
                onClick={() => setOrgId(o.id)}
                className={cn(
                  'w-full rounded-2xl border p-3 text-left transition-all active:scale-[0.99]',
                  on ? 'border-accent bg-accent-soft/50' : 'border-line bg-surface',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 flex-1 text-[12.5px] font-medium leading-snug">
                    {o.name}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[9.5px]',
                      o.kind === '山区'
                        ? 'bg-mint-soft text-mint'
                        : o.kind === '灾区'
                          ? 'bg-[#FDEDEE] text-danger'
                          : 'bg-line/70 text-muted',
                    )}
                  >
                    {o.kind}
                  </span>
                </div>
                <div className="mt-1 flex items-start gap-1 text-[10px] leading-relaxed text-faint">
                  <MapPin size={10} className="mt-[3px] shrink-0" />
                  <span className="min-w-0">{o.address}</span>
                </div>
                <div className="mt-0.5 pl-[14px] text-[10px] text-faint">{o.hours}</div>
              </button>
            )
          })}
        </div>

        <button
          onClick={submit}
          className="mt-4 flex h-[48px] w-full items-center justify-center gap-1.5 rounded-full bg-accent text-[13px] font-medium text-white active:scale-[0.985]"
        >
          确认预约 · {chosen.length} 件
        </button>
      </Sheet>
    </div>
  )
}
