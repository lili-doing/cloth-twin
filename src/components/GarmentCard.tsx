import { Link } from 'react-router-dom'
import { CATEGORY_LABEL, MATERIAL_LABEL, type Garment } from '../types'
import { GarmentFlat } from './GarmentFlat'
import { Badge, HealthRing } from './ui'
import { cn } from '../lib/utils'

export function GarmentCard({
  garment,
  compact = false,
  active = false,
  onClick,
  footer,
}: {
  garment: Garment
  compact?: boolean
  active?: boolean
  onClick?: () => void
  footer?: React.ReactNode
}) {
  const body = (
    <>
      <div
        className={cn(
          'relative flex items-center justify-center overflow-hidden rounded-xl bg-studio/70',
          compact ? 'h-[132px]' : 'h-[172px]',
        )}
      >
        {garment.photos.length > 0 ? (
          <img
            src={garment.photos[0]}
            alt={garment.name}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <GarmentFlat spec={garment.spec} size={compact ? 92 : 118} />
        )}
        <div className="absolute right-2 top-2">
          <HealthRing score={garment.healthScore} size={compact ? 34 : 40} />
        </div>
      </div>
      <div className="mt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium">{garment.name}</div>
            <div className="mt-0.5 truncate text-[11px] text-faint">
              {garment.brand} · {garment.sizeLabel} · {CATEGORY_LABEL[garment.category]}
            </div>
          </div>
        </div>
        {!compact && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Badge>{MATERIAL_LABEL[garment.spec.material]}</Badge>
            <Badge>{garment.washCount} 次洗护</Badge>
            {garment.issues.length > 0 && <Badge tone="warn">{garment.issues.length} 处瑕疵</Badge>}
            {garment.listedForResale && <Badge tone="accent">挂售中</Badge>}
          </div>
        )}
        {footer}
      </div>
    </>
  )

  const cls = cn(
    'block w-full rounded-2xl border bg-surface p-3 text-left transition-all',
    active ? 'border-ink shadow-card' : 'border-line hover:border-ink/25 hover:shadow-card',
  )

  if (onClick) {
    return (
      <button onClick={onClick} className={cls}>
        {body}
      </button>
    )
  }
  return (
    <Link to={`/wardrobe/${garment.id}`} className={cls}>
      {body}
    </Link>
  )
}
