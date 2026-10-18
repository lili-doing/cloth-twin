import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Check, Loader2, Sparkles } from 'lucide-react'
import { Badge, Button, Progress, Sheet, Slider } from './ui'
import { BODY_PRESETS } from '../data/seed'
import { estimateBodyFromImage, fileToCompressedDataUrl, type BodyEstimate } from '../lib/image'
import { useStore } from '../store/useStore'
import { clamp, cn } from '../lib/utils'

/** BMI 21.5 时的参考三围，用于把「体重」映射回可驱动的周长参数 */
const BASE = { chest: 88, waist: 74, hip: 94 }

function patchFromWeight(weight: number, height: number) {
  const bmi = weight / Math.pow(height / 100, 2)
  const k = bmi / 21.5
  return {
    chest: Math.round(BASE.chest * Math.pow(k, 0.6)),
    waist: Math.round(BASE.waist * Math.pow(k, 0.75)),
    hip: Math.round(BASE.hip * Math.pow(k, 0.65)),
    build: clamp((bmi - 16.5) / 15, 0, 1),
  }
}

export function BodySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const body = useStore((s) => s.body)
  const updateBody = useStore((s) => s.updateBody)

  const [weight, setWeight] = useState(() => Math.round(21.5 * Math.pow(body.height / 100, 2)))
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
      setEstimate(await estimateBodyFromImage(dataUrl))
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
    setWeight(Math.round(21.5 * Math.pow(estimate.height / 100, 2)))
    setApplied(true)
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="调整我的数字形象"
      desc="照片只用来估算比例，最终以你手动确认的尺寸为准"
      footer={
        <Button
          className="w-full"
          size="lg"
          onClick={onClose}
          icon={<Check size={16} />}
        >
          完成，回到首页
        </Button>
      }
    >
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

      {!photo ? (
        <button
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-3xl border border-dashed border-line bg-paper py-7 text-muted transition-colors hover:border-accent/40 hover:text-accent"
        >
          {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
          <span className="text-[13px] font-medium">上传一张全身照</span>
          <span className="text-[10.5px] text-faint">纯色背景 · 正面站立 · 光线均匀</span>
        </button>
      ) : (
        <div className="flex gap-3 rounded-3xl bg-paper p-3">
          <img src={photo} alt="参考照" className="h-[86px] w-[66px] rounded-2xl object-cover" />
          <div className="min-w-0 flex-1">
            {busy && (
              <div className="flex items-center gap-2 text-[12px] text-muted">
                <Loader2 size={13} className="animate-spin" /> 正在估计体型…
              </div>
            )}
            {estimate && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-medium">估计完成</span>
                  <Badge tone={estimate.confidence > 0.7 ? 'mint' : 'warn'}>
                    置信度 {estimate.confidence.toFixed(2)}
                  </Badge>
                </div>
                <div className="mt-2">
                  <Progress value={estimate.confidence * 100} tone="mint" />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[10.5px] text-faint">
                    身高 {estimate.height} · 胸围 {estimate.chest}
                  </span>
                  <button
                    onClick={() => inputRef.current?.click()}
                    className="text-[10.5px] text-accent"
                  >
                    换一张
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {estimate && (
        <Button
          className="mt-3 w-full"
          variant={applied ? 'outline' : 'soft'}
          icon={applied ? <Check size={14} /> : <Sparkles size={14} />}
          onClick={applyEstimate}
        >
          {applied ? '已应用到模型' : '把估算结果应用到模型'}
        </Button>
      )}

      <div className="mt-5">
        <div className="mb-2 text-[12px] text-muted">身材类型</div>
        <div className="grid grid-cols-3 gap-2">
          {BODY_PRESETS.map((p) => {
            const active = Math.abs(body.height - (p.patch.height ?? 0)) < 0.6
            return (
              <button
                key={p.id}
                onClick={() => {
                  updateBody(p.patch)
                  setWeight(Math.round(21.5 * Math.pow((p.patch.height ?? 172) / 100, 2)))
                }}
                className={cn(
                  'rounded-2xl py-3 text-center transition-all',
                  active
                    ? 'bg-ink text-white shadow-pill'
                    : 'bg-paper text-ink hover:bg-studio',
                )}
              >
                <div className="text-[13px] font-medium">{p.label}</div>
                <div className={cn('mt-0.5 text-[10px]', active ? 'text-white/60' : 'text-faint')}>
                  {p.hint}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <Slider
          label="身高"
          value={body.height}
          min={150}
          max={196}
          unit="cm"
          onChange={(v) => updateBody({ height: v })}
        />
        <Slider
          label="体重"
          value={weight}
          min={40}
          max={110}
          unit="kg"
          hint="按 BMI 折算到胸围 / 腰围 / 臀围，不会覆盖你手动调过的数值"
          onChange={(v) => {
            setWeight(v)
            updateBody(patchFromWeight(v, body.height))
          }}
        />
        <Slider
          label="肩宽"
          value={body.shoulder}
          min={36}
          max={54}
          unit="cm"
          onChange={(v) => updateBody({ shoulder: v })}
        />
      </div>

      <button
        onClick={() => {
          onClose()
          navigate('/body')
        }}
        className="mt-5 w-full rounded-2xl bg-paper py-3 text-[12.5px] text-muted"
      >
        胸围 / 腰围 / 臀围 / 臂长 / 腿长 → 更多参数
      </button>
    </Sheet>
  )
}
