import { cn } from '../lib/utils'

export interface TimelineItem {
  at: string
  title: string
  note?: string
  by?: string
  tone?: 'default' | 'accent' | 'warn'
}

export function Timeline({ items, dense = false }: { items: TimelineItem[]; dense?: boolean }) {
  return (
    <ol className="relative">
      {items.map((item, i) => {
        const d = new Date(item.at)
        const pad = (n: number) => String(n).padStart(2, '0')
        const label = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
        return (
          <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
            {i < items.length - 1 && (
              <span className="absolute left-[3.5px] top-3 h-full w-px bg-line" aria-hidden />
            )}
            <span
              className={cn(
                'mt-[5px] h-[8px] w-[8px] shrink-0 rounded-full ring-4 ring-surface',
                item.tone === 'accent'
                  ? 'bg-accent'
                  : item.tone === 'warn'
                    ? 'bg-warn'
                    : 'bg-ink/25',
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className={cn('text-[12.5px]', dense ? 'font-normal' : 'font-medium')}>
                  {item.title}
                </span>
                <span className="tabular shrink-0 text-[10.5px] text-faint">{label}</span>
              </div>
              {item.note && (
                <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{item.note}</div>
              )}
              {item.by && <div className="mt-0.5 text-[10.5px] text-faint">by {item.by}</div>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
