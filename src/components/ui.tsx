import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../lib/utils'

export function Card({
  children,
  className,
  padded = true,
}: {
  children: ReactNode
  className?: string
  padded?: boolean
}) {
  return (
    <div
      className={cn(
        'rounded-3xl bg-surface shadow-card',
        padded && 'p-5',
        className,
      )}
    >
      {children}
    </div>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger' | 'soft'
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' && 'h-9 px-3.5 text-[12.5px]',
        size === 'md' && 'h-11 px-5 text-[13.5px]',
        size === 'lg' && 'h-[52px] px-6 text-[15px]',
        variant === 'primary' && 'bg-ink text-white shadow-pill hover:bg-ink/90 active:scale-[0.985]',
        variant === 'soft' && 'bg-accent-soft text-accent hover:bg-accent/15',
        variant === 'outline' && 'bg-surface text-ink shadow-card hover:shadow-float',
        variant === 'ghost' && 'text-muted hover:bg-ink/[0.05] hover:text-ink',
        variant === 'danger' && 'bg-danger text-white hover:bg-danger/90',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={cn(
        'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card transition-transform active:scale-95',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'mint' | 'warn' | 'danger' | 'ink'
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-5',
        tone === 'neutral' && 'bg-ink/[0.055] text-muted',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'mint' && 'bg-mint-soft text-mint',
        tone === 'warn' && 'bg-warn/10 text-warn',
        tone === 'danger' && 'bg-danger/10 text-danger',
        tone === 'ink' && 'bg-ink text-white',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Stat({
  label,
  value,
  unit,
  hint,
  tone = 'ink',
}: {
  label: string
  value: string | number
  unit?: string
  hint?: string
  tone?: 'ink' | 'accent' | 'mint'
}) {
  return (
    <div className="flex-1 px-1">
      <div className="text-[11px] font-medium tracking-wide text-faint">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span
          className={cn(
            'tabular text-[27px] font-semibold leading-none tracking-tight',
            tone === 'accent' && 'text-accent',
            tone === 'mint' && 'text-mint',
          )}
        >
          {value}
        </span>
        {unit && <span className="text-[11.5px] font-normal text-muted">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-[10.5px] leading-relaxed text-faint">{hint}</div>}
    </div>
  )
}

/** 横向三段式指标条，用于首页顶部 */
export function StatBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start divide-x divide-[#E6E1F2] px-1">
      {children}
    </div>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  hint,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (v: number) => void
  hint?: string
}) {
  return (
    <div>
      <div className="mb-2.5 flex items-baseline justify-between">
        <span className="text-[12.5px] text-muted">{label}</span>
        <span className="tabular text-[13px] font-semibold">
          {value}
          <span className="ml-0.5 text-[11px] font-normal text-faint">{unit}</span>
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <div className="mt-1.5 text-[11px] text-faint">{hint}</div>}
    </div>
  )
}

export function SectionTitle({
  title,
  desc,
  action,
}: {
  title: string
  desc?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-3.5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-[15.5px] font-semibold tracking-tight">{title}</h2>
        {desc && <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{desc}</p>}
      </div>
      {action}
    </div>
  )
}

export function HealthRing({ score, size = 44 }: { score: number; size?: number }) {
  const r = (size - 6) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(100, score)) / 100
  const color = score >= 85 ? '#0FB98A' : score >= 70 ? '#E8930C' : '#E5484D'
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EDEAF3" strokeWidth={3} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x="50%"
        y="50%"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={size * 0.28}
        fontWeight={600}
        fill="#17151F"
      >
        {score}
      </text>
    </svg>
  )
}

export function Progress({
  value,
  tone = 'accent',
}: {
  value: number
  tone?: 'accent' | 'warn' | 'mint'
}) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-ink/[0.06]">
      <div
        className={cn(
          'h-full rounded-full transition-all',
          tone === 'accent' && 'bg-accent',
          tone === 'warn' && 'bg-warn',
          tone === 'mint' && 'bg-mint',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

export function Empty({
  title,
  desc,
  action,
}: {
  title: string
  desc?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-line px-6 py-12 text-center">
      <div className="text-[13.5px] font-medium">{title}</div>
      {desc && <div className="mt-1.5 max-w-xs text-[12px] leading-relaxed text-muted">{desc}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Tabs<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div
      className={cn(
        'inline-flex rounded-full bg-ink/[0.055] p-1',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-full px-3.5 py-1.5 text-[12.5px] transition-all',
            value === o.value
              ? 'bg-surface font-medium text-ink shadow-card'
              : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string
  children: ReactNode
  hint?: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  )
}

export function ListRow({
  icon,
  title,
  desc,
  right,
  onClick,
  className,
}: {
  icon?: ReactNode
  title: ReactNode
  desc?: ReactNode
  right?: ReactNode
  onClick?: () => void
  className?: string
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 text-left',
        onClick && 'transition-opacity active:opacity-70',
        className,
      )}
    >
      {icon && (
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{title}</div>
        {desc && <div className="mt-0.5 truncate text-[11.5px] text-muted">{desc}</div>}
      </div>
      {right}
    </Tag>
  )
}

/** 底部弹层 */
export function Sheet({
  open,
  onClose,
  title,
  desc,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: string
  desc?: string
  children: ReactNode
  footer?: ReactNode
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center pb-0 sm:pb-[22px]">
      <div className="veil-in absolute inset-0 bg-ink/35 backdrop-blur-[2px]" onClick={onClose} />
      {/*
       * 拆成「滚动区 + 固定 footer」两段。
       *
       * 原来 footer 是接在 children 后面的，内容一长（比如洗护订单的流转记录）
       * 底部按钮就被推到看不见的地方——用户以为这一屏到底就结束了，
       * 实际上「看档案 / 挂到橱窗」都在下面。固定住之后不用滚也能看见。
       */}
      <div className="sheet-in relative flex max-h-[88vh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-[30px] bg-surface shadow-float sm:rounded-b-[34px]">
        <div className={cn('no-scrollbar flex-1 overflow-y-auto px-5 pt-3', footer ? 'pb-4' : 'pb-7')}>
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line" />
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <div className="text-[16px] font-semibold tracking-tight">{title}</div>
              {desc && <div className="mt-1 text-[11.5px] leading-relaxed text-muted">{desc}</div>}
            </div>
            <button
              onClick={onClose}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink/[0.055] text-muted"
            >
              <X size={15} />
            </button>
          </div>
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-line/70 bg-surface px-5 pb-7 pt-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export const inputCls =
  'w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[13px] outline-none transition-colors placeholder:text-faint focus:border-accent/50'
