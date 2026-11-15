import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Camera,
  ChevronRight,
  ImagePlus,
  Info,
  Loader2,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react'
import { useStore } from '../../store/useStore'
import { GarmentFlat } from '../../components/GarmentFlat'
import { Badge, Button, Sheet } from '../../components/ui'
import { CONDITION_LABEL, conditionFromScore } from '../../data/secondhand'
import {
  DEFAULT_LOCATION,
  SHIP_OPTIONS,
  aiWriteDesc,
  validateDraft,
  type MarketDraft,
} from '../../data/market'
import { CATEGORY_LABEL } from '../../types'
import { roughQuote } from '../../lib/resale'
import { resale as resaleApi } from '../../lib/api'
import { remote, remoteEnabled } from '../../lib/remote'
import { cn, money, uid } from '../../lib/utils'

/**
 * 发闲置（闲鱼风格表单）。
 *
 * 视觉照闲鱼那张截图：顶部 X + 标题 + 黄色「发布」胶囊；
 * 中间一块白卡放图片占位、描述输入框、「AI 帮写」；
 * 下面三行信息：价格 / 发货方式 / 所在位置。
 *
 * 业务上沿用原有的档案逻辑：从衣橱选一件，品牌尺码穿着记录自动带入，
 * 价格由 AI 给区间建议，发布后写回衣橱档案（listedForResale + resalePrice + display）。
 */
export default function MarketPublish() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const updateGarment = useStore((s) => s.updateGarment)
  const addCareEvent = useStore((s) => s.addCareEvent)
  const addFreeListing = useStore((s) => s.addFreeListing)

  /**
   * 两条发布路径，共用一个表单：
   *   ?g=<id>  从衣橱挂一件（带档案、能试穿）
   *   ?free=1  自由发布（帽子/包/鞋/杂货，无档案）
   * 走哪条路由集市加号决定，这里只按参数切换必填项。
   */
  const freeMode = params.get('free') === '1'
  const [freeTitle, setFreeTitle] = useState('')
  const [freeKind, setFreeKind] = useState<'hat' | 'other'>('other')

  const [garmentId, setGarmentId] = useState<string | null>(params.get('g'))
  const [draft, setDraft] = useState<MarketDraft>({
    desc: '',
    price: 0,
    ship: '包邮',
    location: DEFAULT_LOCATION,
    freeShip: true,
  })
  const [pickerOpen, setPickerOpen] = useState(false)
  /** 价格 / 所在位置的行内编辑，避免点开「从衣橱选衣」这种牛头不对马嘴的弹窗 */
  const [editing, setEditing] = useState<'price' | 'location' | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [published, setPublished] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const editRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) editRef.current?.focus()
  }, [editing])

  const garment = garments.find((g) => g.id === garmentId) ?? null
  const sellable = useMemo(
    () => garments.filter((g) => !g.isBase && !g.listedForResale),
    [garments],
  )

  /** AI 建议价：按原价、年限折旧与成色估，给区间不给单一口价 */
  const suggestion = useMemo(() => {
    if (!garment) return null
    const mid = roughQuote(garment.price, garment.purchasedAt, garment.healthScore)
    return { mid, lo: Math.round(mid * 0.85), hi: Math.round(mid * 1.15) }
  }, [garment])

  /* ---- 选好衣物：档案数据自动带入 ---- */
  useEffect(() => {
    if (!garment) return
    setDraft((d) => ({
      ...d,
      garmentId: garment.id,
      // 用档案里的原价与成色先估一个价，用户再改
      price: d.price > 0 ? d.price : roughQuote(garment.price, garment.purchasedAt, garment.healthScore),
    }))
  }, [garment])

  /* ---- AI 帮写：用档案里的真实数据拼一段描述 ---- */
  function handleAiWrite() {
    if (!garment) {
      setPickerOpen(true)
      return
    }
    setAiBusy(true)
    setTimeout(() => {
      setDraft((d) => ({
        ...d,
        desc: aiWriteDesc({
          name: garment.name,
          brand: garment.brand,
          size: garment.sizeLabel,
          condition: CONDITION_LABEL[conditionFromScore(garment.healthScore, garment.wearCount)],
          wornCount: garment.wearCount,
          washCount: garment.washCount,
          categoryLabel: CATEGORY_LABEL[garment.category],
        }),
      }))
      setAiBusy(false)
    }, 700)
  }

  /* ---- 上传首图（本地 dataURL，不外传） ---- */
  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => {
      setDraft((d) => ({ ...d, photo: String(reader.result) }))
    }
    reader.readAsDataURL(f)
  }

  /* ---- 发布 ---- */
  function publish() {
    // 自由发布：不碰衣橱档案，只往集市的「无档案」那一段塞一条
    if (freeMode) {
      addFreeListing({
        id: uid('f'),
        title: freeTitle.trim(),
        price: draft.price,
        kind: freeKind,
        glyph: freeKind === 'hat' ? '🧢' : '📦',
        tone: '#EFEDFE',
        desc: draft.desc,
        seller: '我',
        city: draft.location,
        wants: 0,
        at: '刚刚',
      })
      setPublished(true)
      return
    }
    if (!garment) return
    const now = new Date().toISOString()
    // M2：挂牌同步写后端；payload 存完整 SecondhandItem，列表页 GET 后原样还原
    if (remoteEnabled) {
      void remote(() =>
        resaleApi.createListing({
          title: garment.name,
          price: draft.price,
          payload: JSON.stringify({
            id: garment.id,
            name: garment.name,
            brand: garment.brand,
            price: draft.price,
            originalPrice: garment.price,
            condition: conditionFromScore(garment.healthScore, garment.wearCount),
            size: garment.sizeLabel,
            wornCount: garment.wearCount,
            spec: garment.spec,
            verified: false,
            fromArchive: true,
            seller: '我',
            city: draft.location,
            savedCarbon: 0,
          }),
        }),
      )
    }
    updateGarment(garment.id, {
      listedForResale: true,
      listingKind: 'used',
      listedAt: now,
      resalePrice: draft.price,
      display: {
        cover: draft.photo ? 'photo' : 'flat',
        views: draft.photo ? ['photo', 'flat', 'onbody', 'detail'] : ['flat', 'onbody', 'detail'],
        headline: garment.display?.headline,
        photo: draft.photo,
      },
    })
    addCareEvent(garment.id, {
      id: uid('c'),
      at: now,
      kind: 'transfer',
      note: `已发布到商城二手，挂牌价 ${money(draft.price)}，${draft.ship} · ${draft.location}`,
      by: '用户',
    })
    setPublished(true)
  }

  const check = validateDraft({ ...draft, garmentId: garmentId ?? undefined })
  const canPublish = freeMode
    ? freeTitle.trim().length > 0 && draft.price > 0 && draft.location.trim().length > 0
    : check.ok && !!garment

  /* ---- 发布成功 ---- */
  if (published && (garment || freeMode)) {
    return (
      <div className="pb-6">
        <div className="px-4 pt-6">
          <div className="rounded-3xl bg-accent px-5 py-8 text-center text-white shadow-float">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/20">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <div className="mt-3 text-[18px] font-bold tracking-tight">发布成功</div>
            <div className="mt-1 text-[11.5px] text-white/70">
              {freeMode ? '已经挂到圈子「集市」的无档案区' : '已经挂到圈子「集市」，带档案可试穿'}
            </div>
            <div className="mt-5 flex items-end justify-center gap-1">
              <span className="text-[13px] text-white/60">¥</span>
              <span className="tabular text-[34px] font-bold leading-none">{draft.price}</span>
            </div>
            <div className="mt-1 text-[11px] text-white/60">{draft.ship} · {draft.location}</div>
          </div>

          <div className="mt-4 space-y-2">
            <Button className="w-full" size="lg" onClick={() => navigate('/circle?tab=market')}>
              回集市看看
            </Button>
            {garment && (
              <Button
                variant="outline"
                className="w-full"
                size="lg"
                onClick={() => navigate(`/listing/${garment.id}`)}
              >
                查看我的橱窗
              </Button>
            )}
            <button
              onClick={() => navigate('/circle?tab=market')}
              className="mt-1 w-full py-2 text-center text-[11.5px] text-muted"
            >
              继续逛集市
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col pb-0">
      {/* ---- 顶部：X + 发闲置 + 发布 ---- */}
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-paper/90 px-4 pb-3 pt-3 backdrop-blur-xl">
        <button
          onClick={() => navigate(-1)}
          className="grid h-9 w-9 shrink-0 place-items-center text-ink"
          aria-label="关闭"
        >
          <X size={21} strokeWidth={2} />
        </button>
        <h1 className="flex-1 text-[17px] font-semibold tracking-tight text-ink">
          {freeMode ? '发闲置' : '挂到橱窗'}
        </h1>
        <button
          onClick={publish}
          disabled={!canPublish}
          className={cn(
            'shrink-0 rounded-full px-5 py-2 text-[13px] font-semibold transition-all',
            canPublish ? 'bg-accent text-white active:scale-95' : 'bg-ink/10 text-faint',
          )}
        >
          发布
        </button>
      </header>

      <div className="space-y-3 px-4">
        {/* ---- 图片 + 描述 主卡 ---- */}
        <div className="rounded-3xl bg-surface p-4 shadow-card">
          {/* 图片上传区 */}
          <div className="flex gap-2.5">
            {draft.photo ? (
              <button
                onClick={() => fileRef.current?.click()}
                className="relative h-[104px] w-[104px] shrink-0 overflow-hidden rounded-xl"
              >
                <img src={draft.photo} alt="首图" className="h-full w-full object-cover" />
                <span className="absolute bottom-1 right-1 rounded bg-ink/55 px-1.5 py-0.5 text-[8.5px] text-white backdrop-blur-sm">
                  更换
                </span>
              </button>
            ) : (
              <button
                onClick={() => fileRef.current?.click()}
                className="flex h-[104px] w-[104px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-paper px-2 text-center"
              >
                <ImagePlus size={20} className="text-faint" />
                <span className="text-[10px] leading-tight text-faint">
                  添加优质
                  <br />
                  首图更吸引人~
                </span>
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleFile}
              className="hidden"
            />

            {/* 从衣橱挂：显示已选衣物；自由发布：显示品类占位 */}
            {freeMode ? (
              <div className="flex h-[104px] w-[104px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-accent-soft p-2">
                <span className="text-[26px]">{freeKind === 'hat' ? '🧢' : '📦'}</span>
                <span className="text-[9px] text-accent">无档案 · 不可试穿</span>
              </div>
            ) : garment ? (
              <button
                onClick={() => setPickerOpen(true)}
                className="flex h-[104px] w-[104px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-studio/70 p-2"
              >
                <GarmentFlat spec={garment.spec} size={52} />
                <span className="w-full truncate text-center text-[9px] text-muted">
                  {garment.name}
                </span>
              </button>
            ) : (
              <button
                onClick={() => setPickerOpen(true)}
                className="flex h-[104px] w-[104px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-studio/70 px-2 text-center"
              >
                <Camera size={18} className="text-faint" />
                <span className="text-[9.5px] leading-tight text-faint">
                  从衣橱
                  <br />
                  选一件
                </span>
              </button>
            )}
          </div>

          {/* 自由发布：标题和归类要自己填，没有档案可以带入 */}
          {freeMode && (
            <div className="mt-3 space-y-2">
              <input
                value={freeTitle}
                onChange={(e) => setFreeTitle(e.target.value)}
                placeholder="标题：写清是什么，比如 Nike 棒球帽 藏青"
                className="h-11 w-full rounded-xl bg-paper px-3 text-[13px] outline-none placeholder:text-faint"
              />
              <div className="flex gap-1.5">
                {([['hat', '帽子'], ['other', '其他']] as const).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setFreeKind(k)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-[11.5px] transition-all',
                      freeKind === k ? 'bg-accent text-white' : 'bg-ink/[0.055] text-muted',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 描述输入框 */}
          <textarea
            value={draft.desc}
            onChange={(e) => setDraft((d) => ({ ...d, desc: e.target.value }))}
            rows={7}
            placeholder="描述一下宝贝的品牌型号、货品来源..."
            className="mt-3 w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none placeholder:text-faint"
          />

          {/* 须知 + AI 帮写 */}
          <div className="flex items-end justify-between gap-3">
            <div className="flex items-center gap-1 text-[10px] text-faint">
              <Info size={11} /> AI 生成仅供参考，查看须知 &gt;
            </div>
            <button
              onClick={handleAiWrite}
              disabled={aiBusy}
              className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-accent"
            >
              {aiBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              AI 帮写 &gt;
            </button>
          </div>
        </div>

        {/* ---- 三行信息：价格 / 发货方式 / 所在位置 ---- */}
        <div className="overflow-hidden rounded-3xl bg-surface shadow-card">
          {/* 价格：点这一行就地改价 */}
          {editing === 'price' ? (
            <div className="flex w-full items-center gap-3 px-4 py-3.5">
              <span className="w-16 shrink-0 text-[13.5px] font-medium text-ink">价格</span>
              <span className="flex flex-1 items-center justify-end gap-1">
                <span className="text-[14px] font-semibold text-accent">¥</span>
                <input
                  ref={editRef}
                  type="number"
                  min={0}
                  step={1}
                  value={draft.price || ''}
                  placeholder="0.00"
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, price: Math.max(0, Number(e.target.value)) }))
                  }
                  onKeyDown={(e) => e.key === 'Enter' && setEditing(null)}
                  className="tabular w-24 bg-transparent text-right text-[15px] font-semibold text-accent outline-none placeholder:text-faint"
                />
              </span>
              <button
                onClick={() => setEditing(null)}
                className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-[11px] font-medium text-white"
              >
                好
              </button>
            </div>
          ) : (
            <button
              onClick={() => setEditing('price')}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
            >
              <span className="w-16 shrink-0 text-[13.5px] font-medium text-ink">价格</span>
              <span className="flex-1 text-right">
                {draft.price > 0 ? (
                  <span className="tabular text-[15px] font-semibold text-accent">
                    ¥{draft.price.toFixed(2)}
                  </span>
                ) : (
                  <span className="text-[13px] text-faint">¥0.00</span>
                )}
              </span>
              <ChevronRight size={14} className="shrink-0 text-faint" />
            </button>
          )}

          {suggestion && (
            <div className="flex items-center gap-1.5 border-t border-line/60 px-4 py-2.5">
              <Sparkles size={11} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted">
                AI 建议价{' '}
                <span className="tabular font-medium text-ink">
                  ¥{suggestion.lo}–¥{suggestion.hi}
                </span>
                <span className="text-faint">（按原价、年限与成色）</span>
              </span>
              <button
                onClick={() => setDraft((d) => ({ ...d, price: suggestion.mid }))}
                className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-medium text-accent"
              >
                用这个价
              </button>
            </div>
          )}

          <div className="h-px bg-line" />

          {/* 发货方式 */}
          <div className="flex items-center gap-3 px-4 py-3.5">
            <span className="w-16 shrink-0 text-[13.5px] font-medium text-ink">发货方式</span>
            <div className="flex flex-1 flex-wrap justify-end gap-1.5">
              {SHIP_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() =>
                    setDraft((d) => ({ ...d, ship: s, freeShip: s === '包邮' }))
                  }
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11.5px] transition-all',
                    draft.ship === s ? 'bg-ink font-medium text-white' : 'bg-paper text-muted',
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="h-px bg-line" />

          {/* 所在位置：就地编辑，另给几个常用地点快选 */}
          {editing === 'location' ? (
            <div className="px-4 py-3">
              <div className="flex w-full items-center gap-3">
                <span className="w-16 shrink-0 text-[13.5px] font-medium text-ink">所在位置</span>
                <input
                  ref={editRef}
                  value={draft.location}
                  placeholder="填写所在位置"
                  onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
                  onKeyDown={(e) => e.key === 'Enter' && setEditing(null)}
                  className="min-w-0 flex-1 bg-transparent text-right text-[13px] text-muted outline-none placeholder:text-faint"
                />
                <button
                  onClick={() => setEditing(null)}
                  className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  好
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
                {[DEFAULT_LOCATION, '同城自提', '本校宿舍区'].map((loc) => (
                  <button
                    key={loc}
                    onClick={() => {
                      setDraft((d) => ({ ...d, location: loc }))
                      setEditing(null)
                    }}
                    className="rounded-full bg-paper px-2.5 py-1 text-[10.5px] text-muted"
                  >
                    {loc}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              onClick={() => setEditing('location')}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
            >
              <span className="w-16 shrink-0 text-[13.5px] font-medium text-ink">所在位置</span>
              <span className="flex-1 truncate text-right text-[13px] text-muted">
                {draft.location || '选择所在位置'}
              </span>
              <MapPin size={13} className="shrink-0 text-faint" />
              <ChevronRight size={14} className="shrink-0 text-faint" />
            </button>
          )}
        </div>

        {/* ---- 校验提示 ---- */}
        {!canPublish && (freeMode ? (
          <div className="rounded-2xl bg-warn/[0.07] px-4 py-3">
            <div className="text-[11px] font-medium text-warn">还差这几步</div>
            <ul className="mt-1.5 space-y-1">
              {!freeTitle.trim() && (
                <li className="text-[10.5px] leading-relaxed text-warn/85">· 写个标题</li>
              )}
              {!(draft.price > 0) && (
                <li className="text-[10.5px] leading-relaxed text-warn/85">· 填写价格</li>
              )}
              {!draft.location.trim() && (
                <li className="text-[10.5px] leading-relaxed text-warn/85">· 选择所在位置</li>
              )}
            </ul>
          </div>
        ) : check.reasons.length > 0 && (
          <div className="rounded-2xl bg-warn/[0.07] px-4 py-3">
            <div className="text-[11px] font-medium text-warn">还差这几步</div>
            <ul className="mt-1.5 space-y-1">
              {!garment && (
                <li className="text-[10.5px] leading-relaxed text-warn/85">
                  · 从衣橱选一件要发布的衣物
                </li>
              )}
              {check.reasons.map((r) => (
                <li key={r} className="text-[10.5px] leading-relaxed text-warn/85">
                  · {r}
                </li>
              ))}
            </ul>
          </div>
        ))}

        {/* ---- 费用说明 ---- */}
        <div className="rounded-2xl bg-paper px-4 py-3 text-[10.5px] leading-relaxed text-muted">
          平台不收取刊登费。成交后扣 5% 服务费与预估运费 12 元，
          买家确认收货后 24 小时内打款。
        </div>
      </div>

      {/* ---- 底部操作栏 ---- */}
      <div className="sticky bottom-0 z-30 mt-auto border-t border-line/70 bg-surface/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl">
        <Button size="lg" className="w-full" disabled={!canPublish} onClick={publish}>
          {canPublish ? `发布 · ${money(draft.price)}` : '填写完整后即可发布'}
        </Button>
      </div>

      {/* ---- 从衣橱选衣 ---- */}
      <Sheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="从衣橱选一件"
        desc="品牌、尺码、穿着次数自动带入，不用重新填表"
      >
        {sellable.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-[12px] text-muted">衣橱里没有可发布的衣物</p>
            <Button variant="soft" size="sm" className="mt-3" onClick={() => navigate('/wardrobe/new')}>
              去建档
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {sellable.map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  setGarmentId(g.id)
                  setPickerOpen(false)
                }}
                className={cn(
                  'flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-all',
                  garmentId === g.id ? 'border-ink bg-paper' : 'border-line bg-surface',
                )}
              >
                <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                  <GarmentFlat spec={g.spec} size={38} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium">{g.name}</div>
                  <div className="mt-0.5 truncate text-[10.5px] text-faint">
                    {g.brand} · {g.sizeLabel} 码 · 穿过 {g.wearCount} 次
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge>{CONDITION_LABEL[conditionFromScore(g.healthScore, g.wearCount)]}</Badge>
                    {g.issues.length > 0 && <Badge tone="warn">{g.issues.length} 处瑕疵</Badge>}
                  </div>
                </div>
                <span className="tabular shrink-0 text-[12px] font-semibold text-accent">
                  {money(Math.round(g.price * 0.5))}
                </span>
              </button>
            ))}
          </div>
        )}
      </Sheet>
    </div>
  )
}
