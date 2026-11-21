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
  onResell,
}: {
  garment: Garment
  compact?: boolean
  active?: boolean
  onClick?: () => void
  /**
   * 卡片底部的操作区。
   *
   * 它必须渲染在跳转区之外——底部经常放「今天穿了」「预约」这类真按钮，
   * 塞进 <a> 里就成了 a 套 button，点一下既触发动作又跳走详情。
   */
  footer?: React.ReactNode
  /**
   * 一键挂橱窗。放在卡片外层而不是卡片内部，是为了避免
   * button 嵌在 a 里——那样点「挂」会连带触发跳详情。
   */
  onResell?: () => void
}) {
  const inner = (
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
      </div>
    </>
  )

  const cardCls = cn(
    'w-full rounded-2xl border bg-surface p-3 text-left transition-all',
    active ? 'border-ink shadow-card' : 'border-line hover:border-ink/25 hover:shadow-card',
  )

  return (
    <div className={cn('relative', cardCls)}>
      {onClick ? (
        <button onClick={onClick} className="block w-full text-left">
          {inner}
        </button>
      ) : (
        <Link to={`/wardrobe/${garment.id}`} className="block">
          {inner}
        </Link>
      )}
      {footer && <div className="mt-2.5">{footer}</div>}
      {onResell && <ResellButton onClick={onResell} />}
    </div>
  )
}

/** 衣橱卡片左上角的一键挂售，跟右上角的健康环分开，不打架 */
function ResellButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
      className="absolute left-2 top-2 z-10 rounded-full bg-accent px-2 py-[3px] text-[9px] font-medium text-white backdrop-blur active:scale-95"
      aria-label="挂到橱窗"
    >
      挂
    </button>
  )
}
