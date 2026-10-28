/**
 * 体型拟合的审计表。与 ReconstructReport 同一套原则：
 * 每个数字都给出置信度与依据，用户才知道该不该信。
 */

import { AlertTriangle, Check, Info } from 'lucide-react'
import { Badge, Progress } from './ui'
import type { BodyFitResult } from '../services/reconstruct/types'
import { cn } from '../lib/utils'

const LABEL: Record<keyof BodyFitResult['fields'], { name: string; unit: string; digits?: number }> = {
  height: { name: '身高', unit: 'cm' },
  chest: { name: '胸围', unit: 'cm' },
  waist: { name: '腰围', unit: 'cm' },
  hip: { name: '臀围', unit: 'cm' },
  shoulder: { name: '肩宽', unit: 'cm' },
  arm: { name: '臂长', unit: 'cm' },
  leg: { name: '腿长', unit: 'cm' },
  build: { name: '饱满度', unit: '', digits: 2 },
}

const ORDER: (keyof BodyFitResult['fields'])[] = [
  'height',
  'chest',
  'waist',
  'hip',
  'shoulder',
  'arm',
  'leg',
  'build',
]

function toneOf(confidence: number) {
  if (confidence >= 0.75) return 'mint' as const
  if (confidence >= 0.5) return 'accent' as const
  return 'warn' as const
}

export function BodyFitReport({
  result,
  onApply,
  applied,
  compact = false,
}: {
  result: BodyFitResult
  onApply?: () => void
  applied?: boolean
  compact?: boolean
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <span className="text-[12.5px] font-medium">体型拟合结果</span>
        <Badge tone={result.landmarks ? 'accent' : 'warn'}>
          {result.landmarks ? '已找到肩/胸/腰/髋' : '未识别到完整轮廓'}
        </Badge>
        {result.scale.cmPerPx > 0 && (
          <span className="tabular text-[10.5px] text-faint">
            {result.scale.cmPerPx.toFixed(3)} cm/px
          </span>
        )}
        <span className="ml-auto text-[10.5px] text-faint">{result.elapsedMs}ms</span>
      </div>

      <div className="divide-y divide-line/70 px-4">
        {ORDER.filter((k) => !compact || ['chest', 'waist', 'hip', 'shoulder'].includes(k)).map((k) => {
          const f = result.fields[k]
          const meta = LABEL[k]
          return (
            <div key={k} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[12px] text-muted">{meta.name}</span>
                <span className="flex items-baseline gap-1">
                  <span className="tabular text-[14px] font-semibold">
                    {meta.digits ? f.value.toFixed(meta.digits) : f.value}
                  </span>
                  {meta.unit && <span className="text-[10.5px] text-faint">{meta.unit}</span>}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="w-20 shrink-0">
                  <Progress value={f.confidence * 100} tone={toneOf(f.confidence)} />
                </div>
                <span className="shrink-0 text-[10px] text-faint">
                  置信度 {f.confidence.toFixed(2)}
                </span>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-faint">{f.basis}</p>
            </div>
          )
        })}
      </div>

      {result.warnings.length > 0 && (
        <div className="space-y-1.5 border-t border-line px-4 py-3">
          {result.warnings.map((w, i) => (
            <div key={i} className="flex gap-2 text-[10.5px] leading-relaxed text-warn">
              {i === 0 ? <AlertTriangle size={12} className="mt-0.5 shrink-0" /> : <Info size={12} className="mt-0.5 shrink-0" />}
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {onApply && (
        <div className="border-t border-line px-4 py-3">
          <button
            onClick={onApply}
            className={cn(
              'flex h-9 w-full items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors',
              applied ? 'bg-mint-soft text-mint' : 'bg-ink text-white hover:bg-ink/90',
            )}
          >
            {applied && <Check size={13} />}
            {applied ? '已应用到数字形象' : '应用到数字形象'}
          </button>
        </div>
      )}
    </div>
  )
}
