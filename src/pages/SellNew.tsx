import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  ChevronRight,
  Info,
  Loader2,
  Package,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { CategoryBoards } from '../components/CategoryBoards'
import { Choice, RecognizeRow } from '../components/RecognizeRow'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, SectionTitle, Slider, inputCls } from '../components/ui'
import { BOARD_LABEL, boardCategories, type BoardKey } from '../data/boards'
import { BASE_SPEC, CATEGORY_DEFAULTS, SWATCHES, colorName } from '../data/specDefaults'
import {
  CATEGORY_LABEL,
  MATERIAL_LABEL,
  PATTERN_LABEL,
  type Category,
  type Garment,
  type GarmentSpec,
  type MaterialKind,
} from '../types'
import { cn, money, uid } from '../lib/utils'

const STEPS = ['品类命名', '拍照审核', '核对修改', '定价上架'] as const
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const MATERIALS: MaterialKind[] = ['cotton', 'polyester', 'wool', 'denim', 'silk', 'blend']

/** 全新转让的必拍项：正面看整体，吊牌证明"没穿过"。6 格正好铺满两行 */
const PHOTO_SLOTS = [
  { key: 'front', label: '正面', hint: '整件平铺', required: true },
  { key: 'tag', label: '吊牌', hint: '品牌 / 尺码', required: true },
  { key: 'back', label: '背面', hint: '选拍', required: false },
  { key: 'detail', label: '细节', hint: '面料 / 走线', required: false },
  { key: 'pack', label: '包装', hint: '袋 / 盒', required: false },
  { key: 'flaw', label: '瑕疵', hint: '存放痕迹', required: false },
] as const

const REQUIRED_PHOTOS = PHOTO_SLOTS.filter((s) => s.required).map((s) => s.key)

const FLAW_OPTIONS = ['无瑕疵', '包装轻微压痕', '存放轻微泛黄', '吊牌有折痕']

const FEE_RATE = 0.05
const SHIP_FEE = 12

export default function SellNew() {
  const navigate = useNavigate()
  const addGarment = useStore((s) => s.addGarment)
  const sizeProfile = useStore((s) => s.sizeProfile)

  const [step, setStep] = useState(1)
  const [board, setBoard] = useState<BoardKey | null>(null)
  const [category, setCategory] = useState<Category>('tee')
  const [spec, setSpec] = useState<GarmentSpec>(BASE_SPEC)
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [size, setSize] = useState(sizeProfile.top)
  const [originalPrice, setOriginalPrice] = useState(299)

  const [photos, setPhotos] = useState<Record<string, boolean>>({})
  const [verifying, setVerifying] = useState(false)
  const [verified, setVerified] = useState(false)

  const [flaws, setFlaws] = useState<string[]>(['无瑕疵'])
  const [editing, setEditing] = useState<'category' | 'color' | 'material' | 'size' | 'flaw' | null>(null)

  const [price, setPrice] = useState(0)
  const [headline, setHeadline] = useState('')
  const [agree, setAgree] = useState(false)

  const topRef = useRef<HTMLDivElement>(null)

  const photoDone = REQUIRED_PHOTOS.every((k) => photos[k])

  /* 两张必拍齐了就自动跑审核。deps 里不能放 verifying，
     否则 setVerifying(true) 会重跑 effect 并清掉定时器 */
  useEffect(() => {
    if (!photoDone || verified) return
    setVerifying(true)
    const t = setTimeout(() => {
      setVerifying(false)
      setVerified(true)
    }, 1500)
    return () => clearTimeout(t)
  }, [photoDone, verified])

  /* ---- 定价：全新转让按吊牌价的 78% 作为基准，区间上下浮动 ---- */
  const baseEst = Math.max(1, Math.round(originalPrice * 0.78))
  const lo = Math.round(baseEst * 0.85)
  const hi = Math.round(baseEst * 1.12)
  useEffect(() => {
    setPrice(Math.round((lo + hi) / 2))
  }, [lo, hi])

  const activePrice = price > 0 ? price : Math.round((lo + hi) / 2)
  const fee = Math.round(activePrice * FEE_RATE)
  const net = activePrice - fee - SHIP_FEE

  const layerTop = board === 'top' || board === 'outer' || board === 'onepiece'

  function go(next: number) {
    setStep(next)
    setEditing(null)
    topRef.current?.scrollIntoView({ block: 'start' })
  }

  function pickBoard(k: BoardKey) {
    setBoard(k)
    const first = boardCategories(k)[0]
    setCategory(first)
    setSpec((s) => ({ ...s, ...CATEGORY_DEFAULTS[first], category: first }))
    /*
     * 尺码默认值跟着「常穿尺码」档案走：上衣/下装/连衣裙/外套各有一档，
     * 原来是写死的 M，用户每次转让都要手动改一遍。
     */
    setSize(sizeProfile[k])
    if (!name.trim()) setName(`全新 ${CATEGORY_LABEL[first]}`)
  }

  function pickCategory(c: Category) {
    setCategory(c)
    setSpec((s) => ({ ...s, ...CATEGORY_DEFAULTS[c], category: c }))
  }

  function submit() {
    const now = new Date().toISOString()
    const garment: Garment = {
      id: uid('g'),
      name: name.trim() || `全新 ${CATEGORY_LABEL[category]}`,
      category,
      brand: brand.trim() || '未标注',
      sizeLabel: size,
      tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
      spec,
      price: originalPrice,
      purchasedAt: now,
      createdAt: now,
      photos: [],
      healthScore: 100,
      issues: [],
      careLog: [
        {
          id: uid('c'),
          at: now,
          kind: 'inspect',
          note: `全新转让建档，AI 核对通过（${CATEGORY_LABEL[category]} · ${MATERIAL_LABEL[spec.material]}）`,
          by: '用户',
        },
      ],
      washCount: 0,
      wearCount: 0,
      listedForResale: true,
      listingKind: 'new',
      listedAt: now,
      resalePrice: activePrice,
      display: {
        cover: 'flat',
        views: ['flat', 'onbody', 'detail'],
        headline: headline.trim() || undefined,
      },
      archived: true,
    }
    addGarment(garment)
    // 上架即进交易：卖家关心的不是"挂出去了"，而是"什么时候成交、钱什么时候到"
    navigate('/deals?tab=trades')
  }

  const canNext =
    step === 1 ? !!board : step === 2 ? photoDone : step === 3 ? true : agree

  return (
    <div className="flex min-h-full flex-col pb-0" ref={topRef}>
      <PageHeader
        title="转让全新衣物"
        desc={`第 ${step} / ${STEPS.length} 步 · ${STEPS[step - 1]}`}
        onBack={() => (step === 1 ? navigate('/shop') : go(step - 1))}
        right={
          <button
            onClick={() => navigate('/shop')}
            className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
            aria-label="退出"
          >
            <X size={16} />
          </button>
        }
      />

      <div className="px-4">
        <div className="flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div
                className={cn(
                  'h-1 rounded-full transition-colors',
                  i + 1 < step ? 'bg-ink' : i + 1 === step ? 'bg-accent' : 'bg-ink/10',
                )}
              />
              <div
                className={cn(
                  'mt-1.5 text-center text-[9px]',
                  i + 1 === step ? 'font-medium text-ink' : 'text-faint',
                )}
              >
                {s}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5 space-y-4 px-4">
        {/* ==================== 1 品类 + 命名 ==================== */}
        {step === 1 && (
          <>
            <div className="flex items-start gap-2.5 rounded-2xl bg-accent-soft px-4 py-3">
              <Sparkles size={14} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[11px] leading-relaxed text-accent/85">
                全新转让<span className="font-medium">不经过衣橱</span>——这件衣服还没有档案，
                我们从零建一份，建完直接挂到对应板块。
              </p>
            </div>

            <div>
              <SectionTitle title="这件是什么" desc="先选板块，再选具体品类" />
              <CategoryBoards value={board} onChange={pickBoard} />
            </div>

            {!board && (
              <div className="rounded-2xl bg-studio/70 px-4 py-3.5">
                <div className="text-[11px] font-medium">吊牌已经剪了？</div>
                <p className="mt-1 text-[10px] leading-relaxed text-muted">
                  没有吊牌就不能按「全新」挂牌，买家也不会认。这种情况发普通闲置更合适——
                  衣橱里已建档的衣物可以直接挂，不用重新拍照填表。
                </p>
                <button
                  onClick={() => navigate('/publish')}
                  className="mt-2 flex items-center gap-0.5 text-[10.5px] font-medium text-accent"
                >
                  去发闲置 <ChevronRight size={11} />
                </button>
              </div>
            )}

            {board && (
              <>
                {boardCategories(board).length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {boardCategories(board).map((c) => (
                      <Choice key={c} on={category === c} onClick={() => pickCategory(c)}>
                        {CATEGORY_LABEL[c]}
                      </Choice>
                    ))}
                  </div>
                )}

                <Card>
                  <div className="mb-3 flex items-center gap-2">
                    <Tag size={13} className="text-accent" />
                    <span className="text-[12px] font-medium">给它起个名字</span>
                    <span className="ml-auto text-[9.5px] text-faint">后面还能改</span>
                  </div>

                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：Uniqlo U 重磅圆领 T 恤 全新未拆"
                    className={cn(inputCls, 'text-[12.5px]')}
                  />

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1.5 text-[11px] text-muted">品牌</div>
                      <input
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        placeholder="未标注"
                        className={cn(inputCls, 'text-[12px]')}
                      />
                    </div>
                    <div>
                      <div className="mb-1.5 text-[11px] text-muted">吊牌价（元）</div>
                      <input
                        type="number"
                        value={originalPrice}
                        onChange={(e) => setOriginalPrice(Math.max(1, Number(e.target.value)))}
                        className={cn(inputCls, 'tabular text-[12px]')}
                      />
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="mb-1.5 text-[11px] text-muted">尺码</div>
                    <div className="flex flex-wrap gap-1.5">
                      {SIZES.map((s) => (
                        <Choice key={s} on={size === s} onClick={() => setSize(s)}>
                          {s}
                        </Choice>
                      ))}
                    </div>
                  </div>

                  <p className="mt-3 text-[9.5px] leading-relaxed text-faint">
                    吊牌价是估价的基准。转让价通常按吊牌价的 7–8 折挂出，平台不收刊登费。
                  </p>
                </Card>
              </>
            )}
          </>
        )}

        {/* ==================== 2 拍照 + AI 审核 ==================== */}
        {step === 2 && (
          <>
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[12px] font-medium">拍照</span>
                <span className="tabular text-[10.5px] text-faint">
                  必拍 2 张 · 已拍 {Object.values(photos).filter(Boolean).length}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PHOTO_SLOTS.map((slot) => {
                  const done = photos[slot.key]
                  return (
                    <button
                      key={slot.key}
                      onClick={() => setPhotos((p) => ({ ...p, [slot.key]: !p[slot.key] }))}
                      className={cn(
                        'relative flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-2xl border transition-all',
                        done
                          ? 'border-mint/40 bg-mint-soft'
                          : slot.required
                            ? 'border-dashed border-warn/40 bg-warn/[0.04]'
                            : 'border-dashed border-line bg-surface',
                      )}
                    >
                      {done ? (
                        <>
                          <Check size={16} className="text-mint" />
                          <span className="text-[10px] font-medium text-mint">{slot.label}</span>
                          <span className="text-[8.5px] text-mint/70">已拍</span>
                        </>
                      ) : (
                        <>
                          <Camera size={16} className={slot.required ? 'text-warn' : 'text-faint'} />
                          <span className={cn('text-[10px]', slot.required ? 'text-warn' : 'text-muted')}>
                            {slot.label}
                          </span>
                          <span className="text-[8.5px] text-faint">{slot.hint}</span>
                        </>
                      )}
                      <span
                        className={cn(
                          'absolute left-1 top-1 rounded px-1 py-0.5 text-[7.5px]',
                          slot.required ? 'bg-warn/15 text-warn' : 'bg-ink/[0.05] text-faint',
                        )}
                      >
                        {slot.required ? '必拍' : '选拍'}
                      </span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-2 text-[9.5px] leading-relaxed text-faint">
                演示环境点格子即视为已拍。吊牌那张一定要拍全——它用于核验品牌与尺码，
                缺吊牌不能按「全新」挂牌。
              </p>
            </div>

            {(verifying || verified) && (
              <Card className={cn(verified && 'border-mint/30')}>
                <div className="flex items-center gap-2">
                  <ShieldCheck size={15} className={verified ? 'text-mint' : 'text-accent'} />
                  <span className="text-[12px] font-medium">AI 审核</span>
                  <span className="ml-auto">
                    {verifying ? (
                      <span className="flex items-center gap-1 text-[10px] text-accent">
                        <Loader2 size={11} className="animate-spin" /> 识别中
                      </span>
                    ) : (
                      <Badge tone="mint">全部通过</Badge>
                    )}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  {['实拍照片检测（非网图 / 非 AI 生成）', '吊牌与品牌一致性', '品类与版型识别', '未拆封判定'].map(
                    (t, i) => {
                      const ok = verified || (verifying && i === 0)
                      return (
                        <div key={t} className="flex items-center gap-2">
                          <div
                            className={cn(
                              'grid h-4 w-4 shrink-0 place-items-center rounded-full',
                              ok ? 'bg-mint text-white' : 'bg-ink/10 text-transparent',
                            )}
                          >
                            {ok ? <Check size={10} /> : <span className="h-1 w-1 rounded-full bg-faint" />}
                          </div>
                          <span className={cn('text-[11px]', ok ? 'text-ink' : 'text-faint')}>{t}</span>
                        </div>
                      )
                    },
                  )}
                </div>
                {verified && (
                  <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-[10px] leading-relaxed text-muted">
                    识别为 <span className="font-medium text-ink">{CATEGORY_LABEL[category]}</span> ·{' '}
                    {MATERIAL_LABEL[spec.material]} · {PATTERN_LABEL[spec.pattern]}。
                    有不对的，下一步可以直接改。
                  </div>
                )}
              </Card>
            )}
          </>
        )}

        {/* ==================== 3 核对修改 ==================== */}
        {step === 3 && (
          <>
            <div className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card">
              <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                <GarmentFlat spec={spec} size={34} />
              </div>
              <div className="min-w-0 flex-1">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full truncate bg-transparent text-[12.5px] font-medium outline-none"
                />
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {BOARD_LABEL[board ?? 'top']} · {CATEGORY_LABEL[category]} · {size} 码
                </div>
              </div>
              <Badge tone="mint">
                <BadgeCheck size={9} /> 已审核
              </Badge>
            </div>

            <Card>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[12px] font-medium">AI 识别结果</span>
                <span className="text-[9.5px] text-faint">点击任意一项可修改</span>
              </div>

              <div className="divide-y divide-line/60">
                <RecognizeRow
                  label="品类"
                  value={CATEGORY_LABEL[category]}
                  confidence={0.91}
                  open={editing === 'category'}
                  onToggle={() => setEditing(editing === 'category' ? null : 'category')}
                >
                  {boardCategories(board ?? 'top').map((c) => (
                    <Choice key={c} on={category === c} onClick={() => pickCategory(c)}>
                      {CATEGORY_LABEL[c]}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="颜色"
                  value={
                    <span className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-3 w-3 rounded border border-line"
                        style={{ background: spec.color }}
                      />
                      {colorName(spec.color)}
                    </span>
                  }
                  confidence={0.88}
                  open={editing === 'color'}
                  onToggle={() => setEditing(editing === 'color' ? null : 'color')}
                >
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      onClick={() => setSpec((s) => ({ ...s, color: c }))}
                      className={cn(
                        'h-7 w-7 rounded-lg border transition-transform',
                        spec.color.toUpperCase() === c ? 'scale-110 border-ink' : 'border-line',
                      )}
                      style={{ background: c }}
                      aria-label={c}
                    />
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="面料"
                  value={MATERIAL_LABEL[spec.material]}
                  confidence={0.84}
                  open={editing === 'material'}
                  onToggle={() => setEditing(editing === 'material' ? null : 'material')}
                >
                  {MATERIALS.map((m) => (
                    <Choice
                      key={m}
                      on={spec.material === m}
                      onClick={() => setSpec((s) => ({ ...s, material: m }))}
                    >
                      {MATERIAL_LABEL[m]}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="尺码"
                  value={`${size} 码`}
                  confidence={0.95}
                  open={editing === 'size'}
                  onToggle={() => setEditing(editing === 'size' ? null : 'size')}
                  note="以吊牌为准。尺码错了买家收到会直接退。"
                >
                  {SIZES.map((s) => (
                    <Choice key={s} on={size === s} onClick={() => setSize(s)}>
                      {s}
                    </Choice>
                  ))}
                </RecognizeRow>

                <RecognizeRow
                  label="瑕疵"
                  value={flaws.join('、')}
                  confidence={0.79}
                  open={editing === 'flaw'}
                  onToggle={() => setEditing(editing === 'flaw' ? null : 'flaw')}
                  note="全新也可能有存放痕迹，写了比不写安全。"
                >
                  {FLAW_OPTIONS.map((f) => (
                    <Choice
                      key={f}
                      tone={f === '无瑕疵' ? 'mint' : 'ink'}
                      on={flaws.includes(f)}
                      onClick={() =>
                        setFlaws((prev) => {
                          if (f === '无瑕疵') return prev.includes('无瑕疵') ? [] : ['无瑕疵']
                          const next = prev.filter((x) => x !== '无瑕疵')
                          return prev.includes(f) ? next.filter((x) => x !== f) : [...next, f]
                        })
                      }
                    >
                      {f}
                    </Choice>
                  ))}
                </RecognizeRow>
              </div>
            </Card>

            <Card>
              <div className="text-[12px] font-medium">版型尺寸</div>
              <p className="mt-0.5 text-[10.5px] text-faint">
                买家会按这组数字判断合不合身，也决定上身图长什么样
              </p>
              <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-4">
                <Slider
                  label={layerTop ? '衣长' : '裤长'}
                  value={spec.length}
                  min={spec.category === 'shorts' ? 28 : 40}
                  max={110}
                  unit="cm"
                  onChange={(v) => setSpec((s) => ({ ...s, length: v }))}
                />
                {layerTop ? (
                  <Slider
                    label="胸围"
                    value={spec.chest}
                    min={80}
                    max={140}
                    unit="cm"
                    onChange={(v) => setSpec((s) => ({ ...s, chest: v }))}
                  />
                ) : (
                  <Slider
                    label="腰围"
                    value={spec.waist}
                    min={56}
                    max={120}
                    unit="cm"
                    onChange={(v) => setSpec((s) => ({ ...s, waist: v }))}
                  />
                )}
                {layerTop ? (
                  <Slider
                    label="肩宽"
                    value={spec.shoulder}
                    min={36}
                    max={60}
                    unit="cm"
                    onChange={(v) => setSpec((s) => ({ ...s, shoulder: v }))}
                  />
                ) : (
                  <Slider
                    label="臀围"
                    value={spec.hip}
                    min={70}
                    max={140}
                    unit="cm"
                    onChange={(v) => setSpec((s) => ({ ...s, hip: v }))}
                  />
                )}
                <Slider
                  label="松量"
                  value={spec.ease}
                  min={0}
                  max={24}
                  unit="cm"
                  onChange={(v) => setSpec((s) => ({ ...s, ease: v }))}
                />
              </div>
            </Card>
          </>
        )}

        {/* ==================== 4 定价上架 ==================== */}
        {step === 4 && (
          <>
            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[11px] text-faint">AI 建议挂牌区间</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="tabular text-[26px] font-medium leading-none tracking-tight">
                      {money(lo)}
                    </span>
                    <span className="text-[13px] text-faint">–</span>
                    <span className="tabular text-[26px] font-medium leading-none tracking-tight">
                      {money(hi)}
                    </span>
                  </div>
                </div>
                <Badge tone="accent">
                  <Sparkles size={11} /> 全新
                </Badge>
              </div>

              <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-[10px] leading-relaxed text-muted">
                按吊牌价 {money(originalPrice)} × 0.78 作为基准，再上下浮动。
                全新未拆的转让价通常落在 7–8 折，挂太高没人点，挂太低亏自己。
              </div>

              <div className="mt-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-[12px] font-medium">挂牌价</span>
                  <span className="tabular text-[20px] font-semibold">{money(activePrice)}</span>
                </div>
                <input
                  type="range"
                  min={lo}
                  max={hi}
                  step={1}
                  value={activePrice}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="mt-2 w-full accent-[#6C5CE7]"
                />
                <div className="mt-1 flex justify-between text-[9.5px] text-faint">
                  <span>{money(lo)} · 卖得快</span>
                  <span>{money(hi)} · 等得久</span>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                <Row label="挂牌价" value={money(activePrice)} />
                <Row label="平台服务费 5%" value={`− ${money(fee)}`} />
                <Row label="预估运费" value={`− ${money(SHIP_FEE)}`} />
                <div className="h-px bg-line" />
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium">成交后到手</span>
                  <span className="tabular text-[17px] font-semibold text-mint">{money(net)}</span>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-2">
                <Package size={13} className="text-accent" />
                <span className="text-[12px] font-medium">橱窗卖点</span>
                <span className="ml-auto text-[9.5px] text-faint">选填 · 30 字以内</span>
              </div>
              <input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                maxLength={30}
                placeholder="例如：专柜购入，吊牌未拆，尺码不合转"
                className={cn(inputCls, 'mt-2.5 text-[12.5px]')}
              />
              <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-paper px-3 py-2">
                <div className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg bg-white">
                  <GarmentFlat spec={spec} size={26} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium">{name || '未命名'}</div>
                  <div className="truncate text-[9.5px] text-faint">
                    {headline.trim() || '（还没写卖点）'}
                  </div>
                </div>
                <span className="ml-auto shrink-0 rounded-full bg-ink px-2 py-1 text-[10px] text-white">
                  {money(activePrice)}
                </span>
              </div>
            </Card>

            <div className="flex items-start gap-2 rounded-2xl bg-accent-soft px-4 py-3">
              <Info size={13} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[10px] leading-relaxed text-accent/85">
                上架后会出现在「买 · 一手 · {BOARD_LABEL[board ?? 'top']}」，同时在
                「我的交易」里生成一条记录。
              </p>
            </div>

            <Card className="border-warn/30 bg-warn/[0.06]">
              <button onClick={() => setAgree((v) => !v)} className="flex w-full items-start gap-2.5 text-left">
                <div
                  className={cn(
                    'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border transition-colors',
                    agree ? 'border-mint bg-mint text-white' : 'border-line bg-surface',
                  )}
                >
                  {agree && <Check size={10} />}
                </div>
                <span className="text-[11px] leading-relaxed">
                  我确认这件衣物<span className="font-medium">未穿过、吊牌完整</span>，
                  照片为本人实拍，并同意《全新衣物转让服务协议》。
                </span>
              </button>
            </Card>
          </>
        )}
      </div>

      {/* ---- 底部操作栏 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          {step > 1 ? (
            <Button variant="outline" size="lg" onClick={() => go(step - 1)} className="shrink-0 px-4">
              <ArrowLeft size={15} />
            </Button>
          ) : (
            <Button variant="outline" size="lg" onClick={() => navigate('/shop')} className="shrink-0 px-4">
              <X size={15} />
            </Button>
          )}
          <Button
            size="lg"
            className="flex-1"
            disabled={!canNext}
            onClick={() => (step === 4 ? submit() : go(step + 1))}
          >
            {step === 4 ? '确认上架' : '下一步'}
            {step < 4 && <ChevronRight size={16} />}
          </Button>
        </div>
        {!canNext && (
          <p className="mt-1.5 text-center text-[9.5px] text-faint">
            {step === 1 && '先选一个板块'}
            {step === 2 && '正面和吊牌两张必拍'}
            {step === 4 && '请勾选上方确认项'}
          </p>
        )}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-[11.5px]">
      <span className="text-muted">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  )
}
