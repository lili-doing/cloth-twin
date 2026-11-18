import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Camera, Check, ImagePlus, Loader2, Shirt, Sparkles, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { ReconstructReport, specFromReconstruction } from '../components/ReconstructReport'
import { Badge, Button, Card, Field, SectionTitle, Slider, inputCls } from '../components/ui'
import { fileToCompressedDataUrl } from '../lib/image'
import { isGarmentPersisted } from '../lib/db'
import { reconstructGarmentFromPhotos } from '../services/reconstruct'
import type { GarmentReconstruction, PhotoKind } from '../services/reconstruct'
import { glbUrlOf, submitHunyuanTo3D, waitHunyuanJob, type HunyuanStatus } from '../services/hunyuan3d'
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
import { BASE_SPEC, CATEGORY_DEFAULTS, SWATCHES, colorName } from '../data/specDefaults'
import { cn } from '../lib/utils'

const DETAIL_ITEMS: { key: keyof GarmentDetails; label: string }[] = [
  { key: 'buttons', label: '纽扣' },
  { key: 'pockets', label: '贴袋' },
  { key: 'ribbedHem', label: '下摆罗纹' },
  { key: 'ribbedCuffs', label: '袖口罗纹' },
]

const COLLARS: { value: CollarKind; label: string }[] = [
  { value: 'crew', label: '圆领' },
  { value: 'v', label: 'V 领' },
  { value: 'band', label: '衬衫领' },
  { value: 'hood', label: '连帽' },
]

const PATTERNS: PatternKind[] = ['solid', 'stripe', 'check', 'denim', 'knit', 'dot']
const MATERIALS: MaterialKind[] = ['cotton', 'polyester', 'wool', 'denim', 'silk', 'blend']

export default function GarmentNew() {
  const navigate = useNavigate()
  const body = useStore((s) => s.body)
  const addGarment = useStore((s) => s.addGarment)

  const [step, setStep] = useState(1)
  const [photo, setPhoto] = useState<string | null>(null)
  const [backPhoto, setBackPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [spec, setSpec] = useState<GarmentSpec>(BASE_SPEC)
  const [photoKind, setPhotoKind] = useState<PhotoKind>('flat')
  const [knownLength, setKnownLength] = useState('')
  const [result, setResult] = useState<GarmentReconstruction | null>(null)
  const [applied, setApplied] = useState(false)
  const [reconError, setReconError] = useState<string | null>(null)
  const [aiJobId, setAiJobId] = useState<string | null>(null)
  const [aiStatus, setAiStatus] = useState<HunyuanStatus | null>(null)
  const [aiPollCount, setAiPollCount] = useState(0)
  const [aiGlbUrl, setAiGlbUrl] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiPanelOpen, setAiPanelOpen] = useState(false)
  const [photoMeshEnabled, setPhotoMeshEnabled] = useState(true)
  const [photoMeshThickness] = useState(3)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [meta, setMeta] = useState({
    name: '',
    brand: '',
    sizeLabel: 'M',
    price: 199,
    tagCode: `CT-${Math.random().toString(16).slice(2, 6).toUpperCase()}-${String(Math.floor(Math.random() * 90) + 10)}`,
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const backRef = useRef<HTMLInputElement>(null)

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

  /** 重新分析当前照片；改尺码/衣长/照片类型后都会走这里。背面有图就两视合并 */
  async function analyze(
    frontUrl: string,
    backUrl: string | null,
    kind: PhotoKind,
    lengthCm: string,
    sizeLabel: string,
  ) {
    setBusy(true)
    setReconError(null)
    setApplied(false)
    try {
      const next = await reconstructGarmentFromPhotos(frontUrl, backUrl, {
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

  async function onFile(file: File, view: 'front' | 'back') {
    setBusy(true)
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 900)
      if (view === 'front') {
        setPhoto(dataUrl)
        await analyze(dataUrl, backPhoto, photoKind, knownLength, meta.sizeLabel)
      } else {
        setBackPhoto(dataUrl)
        if (photo) await analyze(photo, dataUrl, photoKind, knownLength, meta.sizeLabel)
      }
    } finally {
      setBusy(false)
    }
  }

  function removeBack() {
    setBackPhoto(null)
    if (photo) analyze(photo, null, photoKind, knownLength, meta.sizeLabel)
  }

  async function runAiGenerate() {
    if (!photo) return
    setAiError(null)
    setAiGlbUrl(null)
    setAiStatus(null)
    setAiPollCount(0)
    setAiBusy(true)
    try {
      const { JobId } = await submitHunyuanTo3D(photo, backPhoto)
      setAiJobId(JobId)
      setAiStatus('WAIT')
      const result = await waitHunyuanJob(JobId, (s, n) => {
        setAiStatus(s)
        setAiPollCount(n)
      })
      if (result.Status === 'FAIL') {
        setAiError(result.ErrorMessage ?? 'AI 生成失败，请重试或换一张照片')
      } else {
        const glb = glbUrlOf(result)
        if (glb) setAiGlbUrl(glb)
        else setAiError('生成成功但未返回 GLB 模型地址')
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 生成异常')
    } finally {
      setAiBusy(false)
    }
  }

  function applyResult() {
    if (!result) return
    setSpec((s) => specFromReconstruction(s, result))
    if (!meta.name) setMeta((m) => ({ ...m, name: `新建${CATEGORY_LABEL[result.category.value]}` }))
    setApplied(true)
  }

  const canNext = step === 1 ? true : step === 2 ? true : meta.name.trim().length > 0

  async function save() {
    if (saving) return
    setSaveError(null)
    setSaving(true)
    // 路径 B：把平铺照 URL 写进 spec，试穿管线会用它替换程序化贴图
    const enrichedSpec: typeof spec = {
      ...spec,
      photoTextureUrl: photo ?? undefined,
      backTextureUrl: backPhoto ?? null,
    }
    const garment: Garment = {
      id: uid('g'),
      name: meta.name.trim() || `新建${CATEGORY_LABEL[spec.category]}`,
      category: spec.category,
      brand: meta.brand.trim() || '未标注',
      sizeLabel: meta.sizeLabel,
      tagCode: meta.tagCode,
      spec: enrichedSpec,
      price: meta.price,
      purchasedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      photos: photo ? (backPhoto ? [photo, backPhoto] : [photo]) : [],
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
      modelUrl: aiGlbUrl ?? undefined,
      // 展示模型优先级：AI GLB > 纯代码伪 3D > 参数化
      // 没有照片就不能标 photoMesh，否则详情页会一直卡在"正在抠图"
      displayModel: aiGlbUrl ? 'aiGlb' : photoMeshEnabled && photo ? 'photoMesh' : 'parametric',
      photoMeshPhotos:
        photoMeshEnabled && photo ? { front: photo, back: backPhoto ?? null } : undefined,
    }
    addGarment(garment)

    // 等 IndexedDB 真正写进去再跳转，写失败就回滚并提示，避免"建完一刷新就没了"
    try {
      const persisted = await isGarmentPersisted(garment.id)
      if (!persisted) {
        useStore.getState().removeGarment(garment.id)
        setSaveError('档案没能写入本地存储（可能空间不足或被浏览器拦截），请重试')
        return
      }
      navigate(`/wardrobe/${garment.id}`)
    } finally {
      setSaving(false)
    }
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
              title="拍衣服的正面照"
              desc="平铺正面图最准；补一张背面照会让衣长、褶数与颜色判断更可靠"
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onFile(f, 'front')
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
                    if (photo) analyze(photo, backPhoto, k.id, knownLength, meta.sizeLabel)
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
                    setBackPhoto(null)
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

            {photo && photoKind === 'flat' && (
              <div>
                <input
                  ref={backRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) onFile(f, 'back')
                  }}
                />
                {backPhoto ? (
                  <div className="relative overflow-hidden rounded-xl border border-line bg-surface">
                    <img src={backPhoto} alt="背面" className="max-h-[220px] w-full object-contain" />
                    <button
                      onClick={removeBack}
                      className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-ink/70 text-white backdrop-blur"
                    >
                      <X size={13} />
                    </button>
                    <div
                      className={`border-t border-line px-4 py-2.5 text-[11px] ${
                        result?.merged === false ? 'text-warn' : 'text-accent'
                      }`}
                    >
                      {result?.merged === false
                        ? '背面照与正面差异过大，未合并（本结果只用正面）'
                        : '背面照已加入：正背两视合并，围度取加权、褶数取较多者'}
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => backRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-surface/50 py-3.5 text-[12px] text-muted transition-colors hover:border-ink/30 hover:text-ink"
                  >
                    <ImagePlus size={15} />
                    上传背面平铺照（可选）
                  </button>
                )}
                <div className="mt-1.5 text-[10.5px] leading-relaxed text-faint">
                  补上背面的衣长、后领口与后中缝。两张平铺照都拿不到厚度，前后径仍是假设值。
                </div>
              </div>
            )}

            {/* ---- 纯代码伪 3D（默认启用，零成本） ---- */}
            {photo && (
              <div className="rounded-xl border border-line/70 bg-surface/50 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Shirt size={14} className="text-ink" />
                  <span className="text-[12px] font-medium text-ink">纯代码伪 3D（零成本，即时）</span>
                  <span className="text-[10.5px] text-faint">抠图 → 轮廓挤出 → 原照片贴图</span>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-ink">
                  <input
                    type="checkbox"
                    checked={photoMeshEnabled}
                    onChange={(e) => setPhotoMeshEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-line"
                  />
                  保存时同时生成纯代码 3D 展示模型（正面/背面外观 100% 还原照片，厚度为估算值）
                </label>
                {photoMeshEnabled && photo && (
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-surface/80 px-4 py-2.5 text-[11.5px] text-ink">
                    <span>✓ 已启用，保存后衣物详情页会优先显示此模型</span>
                    <span className="text-faint">厚度 {photoMeshThickness} cm</span>
                  </div>
                )}
              </div>
            )}

            {/* ---- AI 生成写实 3D（可选，开关折叠） ---- */}
            {photo && (
              <div className="rounded-xl border border-line/70 bg-surface/50 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles size={14} className="text-accent" />
                    <span className="text-[12px] font-medium text-ink">用 AI 生成写实 3D 模型</span>
                    <span className="text-[10.5px] text-faint">（可选，腾讯混元3D，约 3-8 分钟，消耗 API 额度）</span>
                  </div>
                  <button
                    onClick={() => setAiPanelOpen((v) => !v)}
                    className="rounded px-2 py-0.5 text-[11px] text-accent hover:bg-accent/10"
                  >
                    {aiPanelOpen ? '收起' : '展开'}
                  </button>
                </div>
                {aiPanelOpen && (
                  <>
                    {!aiGlbUrl && !aiError && (
                      <button
                        onClick={runAiGenerate}
                        disabled={aiBusy}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {aiBusy ? (
                          <>
                            <Loader2 size={14} className="animate-spin" />
                            {aiStatus === 'WAIT' && `排队中…（${aiPollCount}次轮询）`}
                            {aiStatus === 'RUN' && `生成中…（${aiPollCount}次轮询）`}
                            {aiStatus === null && '提交任务中…'}
                          </>
                        ) : (
                          <>
                            <Sparkles size={14} />
                            开始生成
                          </>
                        )}
                      </button>
                    )}
                    {aiBusy && aiStatus && (
                      <div className="mt-3 text-[11px] text-faint">
                        任务 {aiJobId} · {aiStatus === 'WAIT' ? '排队等待中' : aiStatus === 'RUN' ? '正在生成网格与纹理' : aiStatus}
                      </div>
                    )}
                    {aiGlbUrl && (
                      <div className="flex items-center justify-between rounded-lg bg-accent-soft px-4 py-2.5 text-[11.5px] text-accent">
                        <span>✓ 已生成写实 3D 模型，保存后随衣物一起进衣橱</span>
                        <button
                          onClick={() => {
                            setAiGlbUrl(null)
                            setAiJobId(null)
                            setAiStatus(null)
                          }}
                          className="rounded px-2 py-0.5 text-[10.5px] text-accent hover:bg-accent/10"
                        >
                          重新生成
                        </button>
                      </div>
                    )}
                    {aiError && (
                      <div className="rounded-lg bg-danger/10 px-4 py-2.5 text-[11.5px] text-danger">
                        {aiError}
                        <button
                          onClick={() => {
                            setAiError(null)
                            runAiGenerate()
                          }}
                          className="ml-3 underline underline-offset-2"
                        >
                          重试
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="尺码" hint="作为绝对尺寸的锚点">
                <select
                  value={meta.sizeLabel}
                  onChange={(e) => {
                    const v = e.target.value
                    setMeta((m) => ({ ...m, sizeLabel: v }))
                    if (photo) analyze(photo, backPhoto, photoKind, knownLength, v)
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
                    if (photo) analyze(photo, backPhoto, photoKind, knownLength, meta.sizeLabel)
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

            {result?.merged && (
              <div className="rounded-xl bg-accent-soft px-4 py-2.5 text-[11px] leading-relaxed text-accent">
                已合并正背双图：围度按两视置信度加权，褶数取较多者，颜色与图案先做一致性校验。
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
                  ['颜色', colorName(spec.color)],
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

        {saveError && (
          <div className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-[11.5px] leading-relaxed text-danger">
            {saveError}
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
            <Button
              onClick={save}
              disabled={!canNext || saving}
              icon={saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            >
              {saving ? '正在写入本地存储…' : '生成孪生档案'}
            </Button>
          )}
        </div>
      </div>

      <div className="stage order-1 relative h-[300px] overflow-hidden">
        <div className="stage-watermark">NEW</div>
        <TwinCanvas
          body={body}
          garments={[{
            ...spec,
            /** 路径 B：建档预览时如果已有照片，实时替换程序化贴图 */
            photoTextureUrl: photo ?? undefined,
            backTextureUrl: backPhoto ?? null,
          }]}
          pose="a"
          zoom={1.2}
          className="canvas-host relative z-10"
        />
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
