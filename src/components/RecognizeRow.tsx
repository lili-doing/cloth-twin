import type { ReactNode } from 'react'
import { Check, ChevronDown, Sparkles } from 'lucide-react'
import { cn } from '../lib/utils'

/**
 * AI 识别结果的一行。
 *
 * 交互刻意做成"先给结论，再允许改"：默认收起，只显示 AI 判断的值和置信度；
 * 点「改」才展开选项。这样用户第一眼看到的是识别结果，而不是一张空白表单——
 * 表单会让人以为自己要填，收起才是"AI 已经看过了，你核对一下"。
 */
export function RecognizeRow({
  label,
  value,
  confidence,
  note,
  open,
  onToggle,
  children,
  dirty,
}: {
  label: string
  value: ReactNode
  confidence?: number
  note?: string
  open: boolean
  onToggle: () => void
  children: ReactNode
  /** 用户改过这一项：标记出来，让"改了什么"可见 */
  dirty?: boolean
}) {
  return (
    <div className={cn('rounded-2xl transition-colors', open ? 'bg-paper' : 'bg-transparent')}>
      <button
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-1 py-2.5 text-left"
      >
        <span className="w-11 shrink-0 text-[11px] text-faint">{label}</span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{value}</span>
        {dirty && (
          <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[8.5px] text-accent">
            已改
          </span>
        )}
        {confidence !== undefined && !dirty && (
          <span className="tabular shrink-0 text-[9px] text-faint">
            <Sparkles size={8} className="mr-0.5 inline" />
            {confidence.toFixed(2)}
          </span>
        )}
        <span
          className={cn(
            'flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[9.5px] transition-colors',
            open ? 'bg-ink text-white' : 'bg-ink/[0.055] text-muted',
          )}
        >
          {open ? <Check size={9} /> : null}
          {open ? '收起' : '改'}
          {!open && <ChevronDown size={9} />}
        </span>
      </button>

      {open && (
        <div className="px-1 pb-3">
          <div className="flex flex-wrap gap-1.5">{children}</div>
          {note && <p className="mt-2 text-[9.5px] leading-relaxed text-faint">{note}</p>}
        </div>
      )}
    </div>
  )
}

/** 识别结果里可选的胶囊按钮 */
export function Choice({
  on,
  onClick,
  children,
  disabled,
  title,
  tone = 'ink',
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
  title?: string
  tone?: 'ink' | 'mint'
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'rounded-full px-3 py-1.5 text-[11.5px] transition-all',
        disabled && 'cursor-not-allowed opacity-40',
        on
          ? tone === 'mint'
            ? 'bg-mint text-white'
            : 'bg-ink text-white'
          : 'bg-ink/[0.05] text-muted',
      )}
    >
      {children}
    </button>
  )
}
