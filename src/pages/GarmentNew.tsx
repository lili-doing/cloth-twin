import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Camera, Check, ImagePlus, Loader2, Sparkles, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { ReconstructReport, specFromReconstruction } from '../components/ReconstructReport'
import { Badge, Button, Card, Field, SectionTitle, Slider, inputCls } from '../components/ui'
import { fileToCompressedDataUrl } from '../lib/image'
import { reconstructGarmentFromPhoto } from '../services/reconstruct'
import type { GarmentReconstruction, PhotoKind } from '../services/reconstruct'
import { uid } from '../lib/utils'
import {
  CATEGORY_LABEL,
  LAYER_LABEL,
  MATERIAL_LABEL,
  PATTERN_LABEL,
  layerOf,
  type Category,
  type CollarKind,
  type Garment,
  type GarmentDetails,
  type GarmentSpec,
  type MaterialKind,
  type PatternKind,
} from '../types'
import { resolveDetails } from '../three/garment'
import { cn } from '../lib/utils'

const CATEGORY_DEFAULTS: Record<Category, Partial<GarmentSpec>> = {
  tee: { length: 68, chest: 106, shoulder: 46, sleeve: 22, ease: 8, collar: 'crew' },
  shirt: { length: 74, chest: 108, shoulder: 47, sleeve: 58, ease: 9, collar: 'band' },
  hoodie: { length: 72, chest: 118, shoulder: 50, sleeve: 62, ease: 16, collar: 'hood' },
  sweater: { length: 66, chest: 110, shoulder: 48, sleeve: 58, ease: 12, collar: 'crew' },
  dress: { length: 95, chest: 100, shoulder: 42, sleeve: 12, hem: 150, pleats: 10, ease: 7, collar: 'crew' },
  coat: { length: 88, chest: 120, shoulder: 50, sleeve: 60, ease: 18, collar: 'band' },
  vest: { length: 62, chest: 104, shoulder: 44, sleeve: 0, ease: 8, collar: 'v' },
  pants: { length: 98, waist: 80, hip: 100, ease: 6 },
  skirt: { length: 58, waist: 70, hem: 168, pleats: 14, ease: 4 },
  shorts: { length: 40, waist: 80, hip: 100, ease: 8 },
}

const DETAIL_ITEMS: { key: keyof GarmentDetails; label: string }[] = [
  { key: 'buttons', label: '纽扣' },
  { key: 'pockets', label: '贴袋' },
  { key: 'ribbedHem', label: '下摆罗纹' },
  { key: 'ribbedCuffs', label: '袖口罗纹' },
]

const SWATCHES = [
  '#F2EFE9', '#D9CBB4', '#8C8578', '#3B5A7A', '#2F5D46',
  '#4A6B8A', '#23211F', '#EDE6D8', '#7A3B2E', '#B8A88A',
]

const COLLARS: { value: CollarKind; label: string }[] = [
  { value: 'crew', label: '圆领' },
  { value: 'v', label: 'V 领' },
  { value: 'band', label: '衬衫领' },
  { value: 'hood', label: '连帽' },
]

const PATTERNS: PatternKind[] = ['solid', 'stripe', 'check', 'denim', 'knit', 'dot']
const MATERIALS: MaterialKind[] = ['cotton', 'polyester', 'wool', 'denim', 'silk', 'blend']

const baseSpec: GarmentSpec = {
  category: 'tee',
  length: 68,
  chest: 106,
  shoulder: 46,
  sleeve: 22,
  hem: 106,
  waist: 80,
  hip: 100,
  ease: 8,
  collar: 'crew',
  color: '#F2EFE9',
  pattern: 'solid',
  patternScale: 1,
  material: 'cotton',
  pleats: 0,
}

export default function GarmentNew() {
  const navigate = useNavigate()
  const body = useStore((s) => s.body)
  const addGarment = useStore((s) => s.addGarment)

  const [step, setStep] = useState(1)
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [spec, setSpec] = useState<GarmentSpec>(baseSpec)
  const [photoKind, setPhotoKind] = useState<PhotoKind>('flat')
  const [knownLength, setKnownLength] = useState('')
  const [result, setResult] = useState<GarmentReconstruction | null>(null)
  const [applied, setApplied] = useState(false)
  const [reconError, setReconError] = useState<string | null>(null)
  const [meta, setMeta] = useState({
    name: '',
    brand: '',
    sizeLabel: 'M',
    price: 199,
    tagCode: `CT-${Math.random().toString(16).slice(2, 6).toUpperCase()}-${String(Math.floor(Math.random() * 90) + 10)}`,
  })
  const fileRef = useRef<HTMLInputElement>(null)

  const layer = layerOf(spec.category)
  const isTop = layer === 'top' || layer === 'outer'
  const isDress = layer === 'onepiece'
  const hasDetails = isTop || isDress
  const details = resolveDetails(spec)

  const patch = (p: Partial<GarmentSpec>) => setSpec((s) => ({ ...s, ...p }))

  const patchDetail = (key: keyof GarmentDetails) =>
    setSpec((s) => ({
      ...s,
      details: { ...resolveDetails(s), [key]: !resolveDetails(s)[key] },
    }))

  function pickCategory(c: Category) {
    setSpec((s) => ({ ...s, ...CATEGORY_DEFAULTS[c], category: c }))
    if (!meta.name) setMeta((m) => ({ ...m, name: `新建${CATEGORY_LABEL[c]}` }))
  }

  /** 重新分析当前照片；改尺码/衣长/照片类型后都会走这里 */
  async function analyze(dataUrl: string, kind: PhotoKind, lengthCm: string, sizeLabel: string) {
    setBusy(true)
    setReconError(null)
    setApplied(false)
    try {
      const next = await reconstructGarmentFromPhoto(dataUrl, {
        photoKind: kind,
        body,
        sizeLabel,
        categoryHint: spec.category === 'tee' ? undefined : spec.category,
        knownLengthCm: Number(lengthCm) > 10 ? Number(lengthCm) : undefined,
        personHeightCm: kind === 'worn' ? body.height : undefined,
        workWidth: 180,
      })
      setResult(next)
    } catch (err) {
      setResult(null)
      setReconError(err instanceof Error ? err.message : '分析失败，请换一张照片')
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file: File) {
    setBusy(true)
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 900)
      setPhoto(dataUrl)
      await analyze(dataUrl, photoKind, knownLength, meta.sizeLabel)
    } finally {
      setBusy(false)
    }
  }

  function applyResult() {
    if (!result) return
    setSpec((s) => specFromReconstruction(s, result))
    if (!meta.name) setMeta((m) => ({ ...m, name: `新建${CATEGORY_LABEL[result.category.value]}` }))
    setApplied(true)
  }

  const canNext = step === 1 ? true : step === 2 ? true : meta.name.trim().length > 0

  function save() {
    const garment: Garment = {
      id: uid('g'),
      name: meta.name.trim() || `新建${CATEGORY_LABEL[spec.category]}`,
      category: spec.category,
      brand: meta.brand.trim() || '未标注',
      sizeLabel: meta.sizeLabel,
      tagCode: meta.tagCode,
      spec,
      price: meta.price,
      purchasedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      photos: photo ? [photo] : [],
      healthScore: 100,
      issues: [],
      careLog: [
        {
          id: uid('c'),
          at: new Date().toISOString(),
          kind: 'inspect',
          note: `数字孪生建档完成，参数化定义已生成（${CATEGORY_LABEL[spec.category]}）`,
          by: '用户',
        },
      ],
      washCount: 0,
      wearCount: 0,
      listedForResale: false,
      archived: true,
    }
    addGarment(garment)
    navigate(`/wardrobe/${garment.id}`)
  }

  const fitLabel = useMemo(() => {
    const bodyChest = body.chest
    const diff = spec.chest - bodyChest
    if (diff < 2) return { text: '贴身', tone: 'warn' as const }
    if (diff < 10) return { text: '合身', tone: 'accent' as const }
    if (diff < 18) return { text: '微宽松', tone: 'accent' as const }
    return { text: '宽松', tone: 'neutral' as const }
  }, [spec.chest, body.chest])

  return (
    <div className="flex flex-col pb-6">
      <div className="order-2 px-4 pt-4">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex flex-1 items-center gap-2">
            {[1, 2, 3].map((s) => (
              <div key={s} className="flex items-center gap-2">
                <div
                  className={cn(
                    'grid h-6 w-6 place-items-center rounded-full text-[11px] font-medium transition-colors',
                    step === s
                      ? 'bg-ink text-white'
                      : step > s
                        ? 'bg-accent text-white'
                        : 'bg-ink/[0.07] text-faint',
                  )}
                >
                  {step > s ? <Check size={12} /> : s}
                </div>
                <span className={cn('text-[12px]', step === s ? 'text-ink' : 'text-faint')}>
                  {s === 1 ? '拍照' : s === 2 ? '版型面料' : '建档'}
                </span>
                {s < 3 && <div className="mx-1 h-px w-6 bg-line" />}
              </div>
            ))}
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-5">
            <SectionTitle
              title="拍一张衣服的照片"
              desc="平铺正面图最准；上身照也能用，但会被身体遮挡一部分版型"
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onFile(f)
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'flat' as PhotoKind, title: '平铺 / 挂拍', hint: '能读出袖型、下摆、分腿' },
                  { id: 'worn' as PhotoKind, title: '真人上身', hint: '按你的身高换算尺寸' },
                ]
              ).map((k) => (
                <button
                  key={k.id}
                  onClick={() => {
                    setPhotoKind(k.id)
                    if (photo) analyze(photo, k.id, knownLength, meta.sizeLabel)
                  }}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-left transition-colors',
                    photoKind === k.id ? 'border-ink bg-ink text-white' : 'border-line bg-surface hover:border-ink/30',
                  )}
                >
                  <div className="text-[12.5px] font-medium">{k.title}</div>
                  <div className={cn('mt-0.5 text-[10px]', photoKind === k.id ? 'text-white/60' : 'text-faint')}>
                    {k.hint}
                  </div>
                </button>
              ))}
            </div>

            {photo ? (
              <div className="relative overflow-hidden rounded-2xl border border-line bg-surface">
                <img src={photo} alt="衣物" className="max-h-[420px] w-full object-contain" />
                <button
                  onClick={() => {
                    setPhoto(null)
                    setResult(null)
                  }}
                  className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-ink/70 text-white backdrop-blur"
                >
                  <X size={13} />
                </button>
                <div className="flex items-center justify-between border-t border-line px-4 py-3">
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    {busy ? (
                      <>
                        <Loader2 size={13} className="animate-spin text-accent" />
                        正在分析轮廓…
                      </>
                    ) : (
                      <>
                        <Sparkles size={13} className="text-accent" />
                        已提取主色
                        <span
                          className="inline-block h-4 w-4 rounded border border-line"
                          style={{ background: spec.color }}
                        />
                        <span className="tabular text-[11px] text-faint">{spec.color}</span>
                      </>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>
                    重拍
                  </Button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => fileRef.current?.click()}
                className="flex h-[320px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-surface/50 text-muted transition-colors hover:border-ink/30 hover:text-ink"
              >
                {busy ? <Loader2 size={22} className="animate-spin" /> : <Camera size={22} />}
                <div className="text-[13px]">点击上传或拖入照片</div>
                <div className="text-[11px] text-faint">JPG / PNG，建议 1000px 以上</div>
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="尺码" hint="作为绝对尺寸的锚点">
                <select
                  value={meta.sizeLabel}
                  onChange={(e) => {
                    const v = e.target.value
                    setMeta((m) => ({ ...m, sizeLabel: v }))
                    if (photo) analyze(photo, photoKind, knownLength, v)
                  }}
                  className={inputCls}
                >
                  {['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="衣长（可选）" hint="填了就优先用它定比例尺">
                <input
                  type="number"
                  inputMode="decimal"
                  value={knownLength}
                  placeholder="例如 68"
                  onChange={(e) => setKnownLength(e.target.value)}
                  onBlur={() => {
                    if (photo) analyze(photo, photoKind, knownLength, meta.sizeLabel)
                  }}
                  className={inputCls}
                />
              </Field>
            </div>

            {reconError && (
              <div className="rounded-xl bg-danger/10 px-4 py-3 text-[11.5px] leading-relaxed text-danger">
                {reconError}
              </div>
            )}

            {result && (
              <ReconstructReport result={result} onApply={applyResult} applied={applied} />
            )}

            <div className="rounded-xl bg-paper p-4 text-[11.5px] leading-relaxed text-muted">
              照片被用来<strong className="font-medium text-ink">量轮廓</strong>：平铺宽高比、袖展、分腿空档、
              主色与图案。绝对尺寸来自你填的衣长或尺码表——单张照片没有比例尺，我们不假装有。
              每个数字旁边都标了依据与置信度，低置信度的项请对照尺码表核对。
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <SectionTitle title="品类" desc="不同品类走不同的版型生成器" />
              <div className="grid grid-cols-5 gap-2">
                {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => pickCategory(c)}
                    className={cn(
                      'rounded-xl border py-3 text-[12px] transition-colors',
                      spec.category === c
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface hover:border-ink/30',
                    )}
                  >
                    {CATEGORY_LABEL[c]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <SectionTitle title="尺寸" desc="按尺码表填写，3D 模型按这些值实时生成" />
              <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                <Slider
                  label={isTop || isDress ? '衣长' : '裤长'}
                  value={spec.length}
                  min={spec.category === 'shorts' ? 28 : 40}
                  max={110}
                  unit="cm"
                  onChange={(v) => patch({ length: v })}
                />
                {isTop || isDress ? (
                  <>
                    <Slider label="胸围" value={spec.chest} min={80} max={140} unit="cm" onChange={(v) => patch({ chest: v })} />
                    <Slider label="肩宽" value={spec.shoulder} min={36} max={60} unit="cm" onChange={(v) => patch({ shoulder: v })} />
                    <Slider label="袖长" value={spec.sleeve} min={0} max={68} unit="cm" onChange={(v) => patch({ sleeve: v })} />
                  </>
                ) : (
                  <>
                    <Slider label="腰围" value={spec.waist} min={56} max={120} unit="cm" onChange={(v) => patch({ waist: v })} />
                    <Slider label="臀围" value={spec.hip} min={70} max={140} unit="cm" onChange={(v) => patch({ hip: v })} />
                  </>
                )}
                {(isDress || spec.category === 'skirt') && (
                  <Slider label="下摆围" value={spec.hem} min={100} max={260} unit="cm" onChange={(v) => patch({ hem: v })} />
                )}
                <Slider label="松量" value={spec.ease} min={0} max={24} unit="cm" onChange={(v) => patch({ ease: v })} />
                {(isDress || spec.category === 'skirt') && (
                  <Slider label="褶数" value={spec.pleats} min={0} max={24} unit="道" onChange={(v) => patch({ pleats: v })} />
                )}
              </div>
            </div>

            {(isTop || isDress) && (
              <div>
                <SectionTitle title="领型" />
                <div className="grid grid-cols-4 gap-2">
                  {COLLARS.map((c) => (
                    <button
                      key={c.value}
                      onClick={() => patch({ collar: c.value })}
                      className={cn(
                        'rounded-xl border py-2.5 text-[12px] transition-colors',
                        spec.collar === c.value
                          ? 'border-ink bg-ink text-white'
                          : 'border-line bg-surface hover:border-ink/30',
                      )}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hasDetails && (
              <div>
                <SectionTitle title="细节" desc="纽扣、贴袋与罗纹收口会直接生成几何，不是贴图" />
                <div className="grid grid-cols-4 gap-2">
                  {DETAIL_ITEMS.map((d) => (
                    <button
                      key={d.key}
                      onClick={() => patchDetail(d.key)}
                      className={cn(
                        'rounded-xl border py-2.5 text-[12px] transition-colors',
                        details[d.key]
                          ? 'border-ink bg-ink text-white'
                          : 'border-line bg-surface hover:border-ink/30',
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 text-[11px] text-faint">
                  当前层级：{LAYER_LABEL[layer]} · 默认细节已按品类预置，可手动开关
                </div>
              </div>
            )}

            <div>
              <SectionTitle title="颜色与图案" desc="图案在缝合处自动对齐，因为 UV 是连续的筒面参数" />
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    onClick={() => patch({ color: c })}
                    className={cn(
                      'h-8 w-8 rounded-lg border transition-transform',
                      spec.color.toUpperCase() === c ? 'scale-110 border-ink' : 'border-line',
                    )}
                    style={{ background: c }}
                  />
                ))}
                <label className="ml-1 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2 text-[11.5px] text-muted">
                  <ImagePlus size={12} /> 自定义
                  <input
                    type="color"
                    value={spec.color}
                    onChange={(e) => patch({ color: e.target.value.toUpperCase() })}
                    className="h-0 w-0 opacity-0"
                  />
                </label>
              </div>
              <div className="grid grid-cols-6 gap-2">
                {PATTERNS.map((p) => (
                  <button
                    key={p}
                    onClick={() => patch({ pattern: p })}
                    className={cn(
                      'rounded-lg border py-2 text-[11.5px] transition-colors',
                      spec.pattern === p
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface hover:border-ink/30',
                    )}
                  >
                    {PATTERN_LABEL[p]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <SectionTitle title="面料" desc="决定 3D 材质的粗糙度、光泽与垂坠观感" />
              <div className="grid grid-cols-6 gap-2">
                {MATERIALS.map((m) => (
                  <button
                    key={m}
                    onClick={() => patch({ material: m })}
                    className={cn(
                      'rounded-lg border py-2 text-[11.5px] transition-colors',
                      spec.material === m
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface hover:border-ink/30',
                    )}
                  >
                    {MATERIAL_LABEL[m]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <SectionTitle title="建立档案" desc="标签码用于绑定实物，扫码即可打开这份档案" />
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <Field label="衣物名称">
                  <input
                    value={meta.name}
                    onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))}
                    placeholder="例如：重磅纯棉圆领 T 恤"
                    className={inputCls}
                  />
                </Field>
              </div>
              <Field label="品牌">
                <input
                  value={meta.brand}
                  onChange={(e) => setMeta((m) => ({ ...m, brand: e.target.value }))}
                  placeholder="未标注"
                  className={inputCls}
                />
              </Field>
              <Field label="尺码">
                <select
                  value={meta.sizeLabel}
                  onChange={(e) => setMeta((m) => ({ ...m, sizeLabel: e.target.value }))}
                  className={inputCls}
                >
                  {['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="购入价（元）">
                <input
                  type="number"
                  value={meta.price}
                  onChange={(e) => setMeta((m) => ({ ...m, price: Number(e.target.value) }))}
                  className={inputCls}
                />
              </Field>
              <Field label="标签码">
                <input
                  value={meta.tagCode}
                  onChange={(e) => setMeta((m) => ({ ...m, tagCode: e.target.value }))}
                  className={`${inputCls} tabular`}
                />
              </Field>
            </div>

            <Card className="bg-paper">
              <div className="mb-3 text-[12px] font-medium">参数摘要</div>
              <div className="grid grid-cols-2 gap-y-2 text-[11.5px]">
                {[
                  ['品类', CATEGORY_LABEL[spec.category]],
                  ['颜色', spec.color],
                  ['图案', PATTERN_LABEL[spec.pattern]],
                  ['面料', MATERIAL_LABEL[spec.material]],
                  ['松量', `${spec.ease} cm`],
                  ['与身体差值', `${spec.chest - body.chest >= 0 ? '+' : ''}${spec.chest - body.chest} cm`],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between pr-4">
                    <span className="text-faint">{k}</span>
                    <span className="tabular">{v}</span>
                  </div>
                ))}
              </div>
            </Card>

            <div className="rounded-xl bg-accent-soft p-4 text-[11.5px] leading-relaxed text-accent">
              建档后，这件衣服会进入数字橱窗、可参与智能搭配、可发起洗护订单，也会出现在二手估价里。
              所有数据保存在本地。
            </div>
          </div>
        )}

        <div className="mt-8 flex items-center justify-between">
          <Button
            variant="ghost"
            onClick={() => (step === 1 ? navigate(-1) : setStep(step - 1))}
          >
            {step === 1 ? '取消' : '上一步'}
          </Button>
          {step < 3 ? (
            <Button onClick={() => setStep(step + 1)} icon={<ArrowRight size={15} />}>
              下一步
            </Button>
          ) : (
            <Button onClick={save} disabled={!canNext} icon={<Check size={15} />}>
              生成孪生档案
            </Button>
          )}
        </div>
      </div>

      <div className="stage order-1 relative h-[300px] overflow-hidden">
        <div className="stage-watermark">NEW</div>
        <TwinCanvas body={body} garments={[spec]} pose="a" zoom={1.2} className="canvas-host relative z-10" />
        <div className="pointer-events-none absolute left-4 top-5 z-20 flex items-center gap-2">
          <button
            onClick={() => navigate(-1)}
            className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-white/80 text-ink backdrop-blur-md"
          >
            <ArrowLeft size={16} />
          </button>
          <Badge tone="ink">实时预览</Badge>
          <Badge tone={fitLabel.tone}>松量 {fitLabel.text}</Badge>
        </div>
        <div className="pointer-events-none absolute inset-x-4 bottom-3 z-20 rounded-2xl bg-white/80 px-4 py-2.5 backdrop-blur-md">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-faint">衣长</span>
            <span className="tabular">{spec.length} cm</span>
            <span className="text-faint">胸围</span>
            <span className="tabular">{spec.chest} cm</span>
            <span className="text-faint">松量</span>
            <span className="tabular">{spec.ease} cm</span>
          </div>
        </div>
      </div>
    </div>
  )
}
