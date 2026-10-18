import { useRef, useState } from 'react'
import { Camera, Check, Loader2, RotateCcw, Sparkles, Upload } from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Progress, SectionTitle, Slider } from '../components/ui'
import { BODY_PRESETS } from '../data/seed'
import { estimateBodyFromImage, fileToCompressedDataUrl, type BodyEstimate } from '../lib/image'
import type { PoseName } from '../three/viewer'
import { cn } from '../lib/utils'

const POSES: { id: PoseName; label: string }[] = [
  { id: 'a', label: '自然站姿' },
  { id: 't', label: 'T 型' },
  { id: 'walk', label: '行走' },
  { id: 'reach', label: '抬手' },
]

function sizeFromChest(chest: number) {
  if (chest < 86) return 'XS'
  if (chest < 92) return 'S'
  if (chest < 98) return 'M'
  if (chest < 104) return 'L'
  return 'XL'
}

export default function BodyPage() {
  const body = useStore((s) => s.body)
  const updateBody = useStore((s) => s.updateBody)
  const resetBody = useStore((s) => s.resetBody)

  const [pose, setPose] = useState<PoseName>('a')
  const [spin, setSpin] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [estimate, setEstimate] = useState<BodyEstimate | null>(null)
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function onFile(file: File) {
    setBusy(true)
    setApplied(false)
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 720)
      setPhoto(dataUrl)
      const est = await estimateBodyFromImage(dataUrl)
      setEstimate(est)
    } finally {
      setBusy(false)
    }
  }

  function applyEstimate() {
    if (!estimate) return
    updateBody({
      height: estimate.height,
      chest: estimate.chest,
      waist: estimate.waist,
      hip: estimate.hip,
      shoulder: estimate.shoulder,
      build: estimate.build,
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
        <SectionTitle title="体型预设" desc="先用预设接近真实体型，再用滑杆微调" />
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

        <div className="my-6 h-px bg-line" />

        <SectionTitle
          title="从照片估计"
          desc="单张照片只能给出几何估算，结果会标明置信度，请以尺码表为准"
        />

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

        {!photo && (
          <button
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line py-8 text-muted transition-colors hover:border-ink/30 hover:text-ink"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
            <span className="text-[12px]">上传一张全身照</span>
            <span className="text-[10.5px] text-faint">建议纯色背景、正面站立、光线均匀</span>
          </button>
        )}

        {photo && (
          <div className="space-y-3">
            <div className="flex gap-3">
              <img src={photo} alt="参考照" className="h-24 w-20 rounded-lg object-cover" />
              <div className="min-w-0 flex-1">
                {busy && (
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    <Loader2 size={13} className="animate-spin" /> 正在估计体型…
                  </div>
                )}
                {estimate && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-medium">估计完成</span>
                      <Badge tone={estimate.confidence > 0.7 ? 'accent' : 'warn'}>
                        置信度 {estimate.confidence.toFixed(2)}
                      </Badge>
                    </div>
                    <div className="mt-2">
                      <Progress value={estimate.confidence * 100} />
                    </div>
                    <div className="mt-2 text-[10.5px] leading-relaxed text-faint">
                      前景包围盒长宽比 {estimate.subjectRatio}，据此推断身高与体型。单张照片无法测深度，结果仅作起点。
                    </div>
                  </>
                )}
              </div>
            </div>

            {estimate && (
              <div className="rounded-xl bg-paper p-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ['身高', estimate.height, 'cm'],
                    ['胸围', estimate.chest, 'cm'],
                    ['肩宽', estimate.shoulder, 'cm'],
                  ].map(([l, v, u]) => (
                    <div key={l as string}>
                      <div className="text-[10px] text-faint">{l}</div>
                      <div className="tabular text-[14px] font-medium">
                        {v}
                        <span className="ml-0.5 text-[10px] font-normal text-faint">{u}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <Button
                  className="mt-3 w-full"
                  size="sm"
                  variant={applied ? 'outline' : 'primary'}
                  icon={applied ? <Check size={13} /> : <Sparkles size={13} />}
                  onClick={applyEstimate}
                >
                  {applied ? '已应用到模型' : '应用到模型'}
                </Button>
              </div>
            )}

            <Button variant="ghost" size="sm" className="w-full" onClick={() => inputRef.current?.click()}>
              <Upload size={13} /> 换一张
            </Button>
          </div>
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
