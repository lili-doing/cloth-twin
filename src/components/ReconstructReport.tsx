/**
 * 重建结果的「审计表」：每个字段都显示数值、置信度与依据。
 *
 * 这个组件存在的理由：照片重建只能给估计值。把 basis 原样摊开，
 * 用户才知道哪个数字可以信、哪个必须自己核对尺码表。
 */

import { AlertTriangle, Check, Info } from 'lucide-react'
import { Badge, Progress } from './ui'
import { CATEGORY_LABEL, MATERIAL_LABEL, PATTERN_LABEL, type GarmentSpec } from '../types'
import type { FieldEstimate, GarmentReconstruction } from '../services/reconstruct/types'
import { cn } from '../lib/utils'

const FIELD_LABEL: Record<keyof GarmentReconstruction['fields'], string> = {
  length: '衣长 / 裤长',
  chest: '胸围',
  shoulder: '肩宽',
  sleeve: '袖长',
  waist: '腰围',
  hip: '臀围',
  hem: '下摆围',
  ease: '松量',
}

const TOP_FIELDS: (keyof GarmentReconstruction['fields'])[] = [
  'length',
  'chest',
  'shoulder',
  'sleeve',
  'hem',
  'ease',
]
const BOTTOM_FIELDS: (keyof GarmentReconstruction['fields'])[] = [
  'length',
  'waist',
  'hip',
  'hem',
  'ease',
]

function toneOf(confidence: number) {
  if (confidence >= 0.75) return 'mint' as const
  if (confidence >= 0.5) return 'accent' as const
  return 'warn' as const
}

function confidenceText(confidence: number) {
  if (confidence >= 0.75) return '高'
  if (confidence >= 0.5) return '中'
  if (confidence > 0) return '低'
  return '无'
}

function FieldRow({ name, field }: { name: keyof GarmentReconstruction['fields']; field: FieldEstimate<number> }) {
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] text-muted">{FIELD_LABEL[name]}</span>
        <span className="flex items-baseline gap-1">
          <span className="tabular text-[14px] font-semibold">{field.value}</span>
          <span className="text-[10.5px] text-faint">cm</span>
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="w-20 shrink-0">
          <Progress value={field.confidence * 100} tone={toneOf(field.confidence)} />
        </div>
        <span className="shrink-0 text-[10px] text-faint">
          置信度 {field.confidence.toFixed(2)} · {confidenceText(field.confidence)}
        </span>
      </div>
      <p className="mt-1 text-[10.5px] leading-relaxed text-faint">{field.basis}</p>
    </div>
  )
}

export function ReconstructReport({
  result,
  onApply,
  applied,
  compact = false,
}: {
  result: GarmentReconstruction
  onApply?: () => void
  applied?: boolean
  compact?: boolean
}) {
  const isTop = ['tee', 'shirt', 'hoodie', 'sweater'].includes(result.category.value)
  const fields = isTop ? TOP_FIELDS : BOTTOM_FIELDS

  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <Badge tone={result.category.confidence >= 0.7 ? 'ink' : 'neutral'}>
          {CATEGORY_LABEL[result.category.value]}
        </Badge>
        <span className="flex items-center gap-1.5 text-[11px] text-muted">
          <span
            className="inline-block h-3.5 w-3.5 rounded border border-line"
            style={{ background: result.color.value }}
          />
          <span className="tabular">{result.color.value}</span>
        </span>
        <span className="text-[11px] text-muted">{PATTERN_LABEL[result.pattern.value]}</span>
        <span className="text-[11px] text-muted">{MATERIAL_LABEL[result.material.value]}</span>
        <span className="ml-auto text-[10.5px] text-faint">{result.elapsedMs}ms</span>
      </div>

      <div className="px-4 py-2">
        <p className="border-b border-line pb-2 text-[10.5px] leading-relaxed text-faint">
          品类依据：{result.category.basis} · 比例尺：{result.scale.source}
        </p>
        <div className="divide-y divide-line/70">
          {fields.map((name) => (
            <FieldRow key={name} name={name} field={result.fields[name]} />
          ))}
        </div>
        {!compact && (
          <p className="pt-2 text-[10.5px] leading-relaxed text-faint">
            其余参数（{isTop ? '腰围/臀围' : '胸围/肩宽'}）不参与该品类的建模，按默认值生成。
          </p>
        )}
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
            {applied ? <Check size={13} /> : null}
            {applied ? '已应用到版型，可在下一步微调' : '应用到版型'}
          </button>
        </div>
      )}
    </div>
  )
}

/** 把重建结果写进 GarmentSpec；只覆盖可信的字段 */
export function specFromReconstruction(
  base: GarmentSpec,
  result: GarmentReconstruction,
): GarmentSpec {
  const next: GarmentSpec = {
    ...base,
    category: result.category.value,
    color: result.color.value,
    pattern: result.pattern.value,
    patternScale: result.patternScale.value,
    material: result.material.value,
  }
  const s = result.spec
  next.length = s.length
  next.chest = s.chest
  next.shoulder = s.shoulder
  next.sleeve = s.sleeve
  next.waist = s.waist
  next.hip = s.hip
  next.hem = s.hem
  next.ease = s.ease
  next.pleats = s.pleats
  return next
}
