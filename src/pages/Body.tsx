import { useRef, useState } from 'react'
import { Camera, Loader2, RotateCcw } from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { BodyFitReport } from '../components/BodyFitReport'
import { PageHeader } from '../components/Shell'
import { Button, SectionTitle, Slider, inputCls } from '../components/ui'
import { BODY_PRESETS } from '../data/seed'
import { fileToCompressedDataUrl } from '../lib/image'
import { fitBodyFromMeasurements, fitBodyFromPhoto } from '../services/reconstruct'
import type { BodyFitResult } from '../services/reconstruct'
import type { PoseName } from '../three/viewer'
import { cn } from '../lib/utils'

const POSES: { id: PoseName; label: string }[] = [
  { id: 'a', label: '自然站姿' },
  { id: 't', label: 'T 型' },
  { id: 'walk', label: '行走' },
  { id: 'reach', label: '抬手' },
]

const PRESETS = [
  { id: 'slim' as const, label: '偏瘦' },
  { id: 'regular' as const, label: '标准' },
  { id: 'athletic' as const, label: '运动型' },
  { id: 'strong' as const, label: '偏壮' },
  { id: 'curvy' as const, label: '丰满' },
  { id: 'plus' as const, label: '微胖' },
]

function sizeFromChest(chest: number) {
  if (chest < 86) return 'XS'
  if (chest < 92) return 'S'
  if (chest < 98) return 'M'
  if (chest < 104) return 'L'
  return 'XL'
}

/** 常穿尺码可选项。和上面的胸围反推是两条路：一个按数据算，一个按你实际买惯的码 */
const SIZES = ['XS', 'S', 'M', 'L', 'XL']

export default function BodyPage() {
  const body = useStore((s) => s.body)
  const updateBody = useStore((s) => s.updateBody)
  const resetBody = useStore((s) => s.resetBody)
  const sizeProfile = useStore((s) => s.sizeProfile)
  const setSizeProfile = useStore((s) => s.setSizeProfile)

  const [pose, setPose] = useState<PoseName>('a')
  const [spin, setSpin] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [estimate, setEstimate] = useState<BodyFitResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  const [weight, setWeight] = useState('')
  const [preset, setPreset] = useState<'slim' | 'regular' | 'athletic' | 'strong' | 'curvy' | 'plus'>('regular')
  const [known, setKnown] = useState({ chest: '', waist: '', hip: '' })
  const inputRef = useRef<HTMLInputElement>(null)

  function knownPatch() {
    const out: { chest?: number; waist?: number; hip?: number } = {}
    const c = Number(known.chest)
    const w = Number(known.waist)
    const h = Number(known.hip)
    if (c > 40) out.chest = c
    if (w > 30) out.waist = w
    if (h > 40) out.hip = h
    return out
  }

  async function runFit(dataUrl: string | null) {
    setBusy(true)
    setApplied(false)
    try {
      const input = {
        heightCm: body.height,
        weightKg: Number(weight) > 20 ? Number(weight) : undefined,
        preset,
        known: knownPatch(),
      }
      setEstimate(dataUrl ? await fitBodyFromPhoto(dataUrl, input) : fitBodyFromMeasurements(input))
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file: File) {
    setBusy(true)
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 720)
      setPhoto(dataUrl)
      await runFit(dataUrl)
    } finally {
      setBusy(false)
    }
  }

  function applyEstimate() {
    if (!estimate) return
    const p = estimate.params
    updateBody({
      height: p.height,
      chest: p.chest,
      waist: p.waist,
      hip: p.hip,
      shoulder: p.shoulder,
      arm: p.arm,
      leg: p.leg,
      build: p.build,
    })
    setApplied(true)
  }

  return (
    <div className="pb-6">
      <PageHeader
        title="我的数字形象"
        desc={`${body.height}cm · 胸围 ${body.chest} · 建议尺码 ${sizeFromChest(body.chest)}`}
      />

      <div className="stage relative h-[340px] overflow-hidden">
        <div className="stage-watermark">BODY</div>
        <TwinCanvas
          body={body}
          garments={[]}
          pose={pose}
          autoRotate={spin}
          zoom={1.2}
          className="canvas-host relative z-10"
        />

        <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center gap-1.5">
          {POSES.map((p) => (
            <button
              key={p.id}
              onClick={() => setPose(p.id)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11.5px] backdrop-blur-md transition-colors',
                pose === p.id ? 'bg-ink font-medium text-white' : 'bg-white/70 text-muted',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setSpin((v) => !v)}
          className={cn(
            'absolute right-4 top-4 z-20 rounded-full px-3 py-2 text-[11px] backdrop-blur-md transition-colors',
            spin ? 'bg-ink text-white' : 'bg-white/75 text-muted',
          )}
        >
          自动旋转
        </button>
      </div>

      <div className="px-4 pt-4">
        <SectionTitle title="身材类型" desc="选择最接近的体型，再用下方滑杆微调" />
        <div className="mb-6 grid grid-cols-3 gap-2">
          {BODY_PRESETS.map((p) => {
            const active = Math.abs(body.height - (p.patch.height ?? 0)) < 0.6
            return (
              <button
                key={p.id}
                onClick={() => updateBody(p.patch)}
                className={cn(
                  'rounded-xl border px-2 py-3 text-center transition-colors',
                  active ? 'border-ink bg-ink text-white' : 'border-line bg-surface hover:border-ink/30',
                )}
              >
                <div className="text-[12.5px] font-medium">{p.label}</div>
                <div className={cn('mt-1 text-[10px]', active ? 'text-white/60' : 'text-faint')}>
                  {p.hint}
                </div>
              </button>
            )
          })}
        </div>

        <SectionTitle title="精调参数" desc="所有尺寸以厘米为单位，直接对应尺码表" />
        <div className="space-y-4">
          <Slider label="身高" value={body.height} min={150} max={196} unit="cm" onChange={(v) => updateBody({ height: v })} />
          <Slider label="胸围" value={body.chest} min={76} max={118} unit="cm" onChange={(v) => updateBody({ chest: v })} />
          <Slider label="腰围" value={body.waist} min={58} max={110} unit="cm" onChange={(v) => updateBody({ waist: v })} />
          <Slider label="臀围" value={body.hip} min={80} max={124} unit="cm" onChange={(v) => updateBody({ hip: v })} />
          <Slider label="肩宽" value={body.shoulder} min={36} max={54} unit="cm" onChange={(v) => updateBody({ shoulder: v })} />
          <Slider label="臂长" value={body.arm} min={50} max={70} unit="cm" onChange={(v) => updateBody({ arm: v })} />
          <Slider label="腿长" value={body.leg} min={68} max={96} unit="cm" onChange={(v) => updateBody({ leg: v })} />
          <Slider
            label="体型饱满度"
            value={Math.round(body.build * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => updateBody({ build: v / 100 })}
          />
        </div>

        {/* ---- 常穿尺码：填一次，试穿/集市/结算/发布全部自动带出 ---- */}
        <SectionTitle title="常穿尺码" desc="填一次就够了，买衣服和发布闲置都自动带出" />
        <div className="space-y-1.5">
          {(
            [
              { k: 'top' as const, label: '上衣' },
              { k: 'bottom' as const, label: '下装' },
              { k: 'onepiece' as const, label: '连衣裙' },
              { k: 'outer' as const, label: '外套' },
            ]
          ).map((row) => (
            <div key={row.k} className="flex items-center gap-2">
              <span className="w-[42px] shrink-0 text-[11px] text-muted">{row.label}</span>
              <div className="flex flex-1 gap-1">
                {SIZES.map((s) => {
                  const on = sizeProfile[row.k] === s
                  return (
                    <button
                      key={s}
                      onClick={() => setSizeProfile({ [row.k]: s })}
                      className={cn(
                        'flex-1 rounded-full py-1.5 text-[11px] transition-colors',
                        on ? 'bg-ink font-medium text-white' : 'bg-ink/[0.055] text-muted',
                      )}
                    >
                      {s}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="my-6 h-px bg-line" />

        <SectionTitle
          title="从照片估计"
          desc="紧身照 + 身高体重最准；每个数字都会标出依据与置信度"
        />

        <div className="mb-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1.5 block text-[12px] text-muted">体重（kg）</span>
            <input
              type="number"
              inputMode="decimal"
              value={weight}
              placeholder="例如 62"
              onChange={(e) => setWeight(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12px] text-muted">身材类型</span>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as typeof preset)}
              className={inputCls}
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mb-3 grid grid-cols-3 gap-2">
          {(
            [
              ['chest', '胸围'],
              ['waist', '腰围'],
              ['hip', '臀围'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block">
              <span className="mb-1.5 block text-[11.5px] text-muted">{label}</span>
              <input
                type="number"
                inputMode="decimal"
                value={known[key]}
                placeholder="已知则填"
                onChange={(e) => setKnown((k) => ({ ...k, [key]: e.target.value }))}
                className={inputCls}
              />
            </label>
          ))}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
          }}
        />

        <div className="mb-3 flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => inputRef.current?.click()}
            icon={<Camera size={13} />}
          >
            {photo ? '换一张照片' : '上传全身照'}
          </Button>
          <Button
            variant="soft"
            size="sm"
            className="flex-1"
            onClick={() => runFit(photo)}
            disabled={busy}
            icon={busy ? <Loader2 size={13} className="animate-spin" /> : undefined}
          >
            {busy ? '正在拟合…' : '按当前数据估算'}
          </Button>
        </div>

        {!photo && (
          <div className="mb-3 rounded-xl border border-dashed border-line px-4 py-4 text-[11px] leading-relaxed text-faint">
            不上传照片也能估：只靠身高、体重、身材类型与已填三围。照片的作用是量肩/胸/腰/髋的正面宽度，
            再按椭圆截面反解周长——深度仍然是假设值。
          </div>
        )}

        {photo && (
          <div className="mb-3 flex gap-3 rounded-xl bg-paper p-3">
            <img src={photo} alt="参考照" className="h-24 w-20 rounded-lg object-cover" />
            <div className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-faint">
              <div className="mb-1 text-[12px] font-medium text-ink">参考照</div>
              建议：紧身衣、正面站立、双臂自然下垂并略微离开身体、纯色背景、头顶到脚底完整入画。
              手臂贴住躯干时，躯干宽只能按固定臂厚扣减，精度会下降。
            </div>
          </div>
        )}

        {estimate && (
          <BodyFitReport result={estimate} onApply={applyEstimate} applied={applied} compact />
        )}

        <div className="mt-6 flex gap-2">
          <Button variant="outline" size="sm" className="flex-1" icon={<RotateCcw size={13} />} onClick={resetBody}>
            重置
          </Button>
        </div>

        <p className="mt-4 text-[10.5px] leading-relaxed text-faint">
          体型参数保存在本地 IndexedDB，不会上传。所有衣物与试穿都基于这一套骨骼与截面，改参数后全部同步。
        </p>
      </div>
    </div>
  )
}
