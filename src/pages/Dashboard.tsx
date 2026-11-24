import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronRight,
  CloudSun,
  Plus,
  RefreshCw,
  RotateCw,
  ScanFace,
  Sparkles,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { GarmentFlat } from '../components/GarmentFlat'
import { GarmentPicker } from '../components/GarmentPicker'
import { AiBuddy } from '../components/AiBuddy'
import { SectionTitle } from '../components/ui'
import { baseWearGarments } from '../three/basewear'
import { layerOf, wearSpec, type BodyParams, type Garment, type GarmentLayer, type Outfit } from '../types'
import { cn, hexToHsl, hueDistance, isNeutral, uid } from '../lib/utils'
import type { PoseName } from '../three/viewer'

const LAYERS: GarmentLayer[] = ['top', 'bottom', 'onepiece', 'outer']
/*
 * 这一列只有 66px 宽，原来写单字（上/下/连/外），未选中的那三个没有底色，
 * 视觉上就是三个孤零零的字挂在半空，看不出是能点的筛选。
 * 改成两三个字的短名 + 每项都有浅底色，才读得出「这是一组分层的开关」。
 */
const LAYER_SHORT: Record<GarmentLayer, string> = {
  top: '上衣',
  bottom: '下装',
  onepiece: '连衣裙',
  outer: '外套',
}

/**
 * 首次进入时，如果身上只有基础贴身层（白短袖 + 黑短裤），
 * 自动套上一套默认搭配——否则"今天穿这套"打开就是个只穿内搭的人，
 * 第一印象很差。只在本次页面加载里做一次，用户自己脱掉后不会被反复穿上。
 *
 * 默认这套刻意选了短袖 + 直筒裤：长袖上衣和外套目前的网格会把宽松款
 * 撑得比人体大一圈（`src/three/garment.ts` 的成衣围度问题），
 * 短袖和裤装是现在唯一稳定好看的组合。等 3D 那边修好，这里可以改回 outfits[0]。
 */
const DEFAULT_LOOK = ['g_tee_white', 'g_denim_blue']
let bootstrapped = false

/** 两件之间的配色 + 图案协调度，只做"看起来是否打架"的判断 */
function pairScore(a: Garment | null, b: Garment | null) {
  if (!a || !b) return null
  const ca = a.spec.color
  const cb = b.spec.color
  let color = 70
  if (isNeutral(ca) || isNeutral(cb)) color = 84
  else {
    const d = hueDistance(hexToHsl(ca)[0], hexToHsl(cb)[0])
    color = d < 22 ? 90 : d < 48 ? 79 : d > 150 ? 71 : 55
  }
  const pa = a.spec.pattern !== 'solid'
  const pb = b.spec.pattern !== 'solid'
  const pattern = pa && pb ? 46 : pa || pb ? 88 : 82
  return Math.round(color * 0.55 + pattern * 0.45)
}

function fitOf(g: Garment, body: BodyParams) {
  const isBottom = layerOf(g.category) === 'bottom'
  const diff = isBottom ? g.spec.waist - body.waist : g.spec.chest - body.chest
  if (diff < 1) return { label: '偏紧', tone: 'danger' as const }
  if (diff < 7) return { label: '贴身', tone: 'warn' as const }
  if (diff < 14) return { label: '合身', tone: 'mint' as const }
  if (diff < 22) return { label: '微宽松', tone: 'mint' as const }
  return { label: '宽松', tone: 'neutral' as const }
}

export default function Dashboard() {
  const garments = useStore((s) => s.garments)
  const body = useStore((s) => s.body)
  const tryOnIds = useStore((s) => s.tryOnIds)
  const setTryOn = useStore((s) => s.setTryOn)
  const outfits = useStore((s) => s.outfits)
  const addOutfit = useStore((s) => s.addOutfit)
  const wearGarment = useStore((s) => s.wearGarment)

  const [pose] = useState<PoseName>('a')
  const [spin, setSpin] = useState(false)
  const [layer, setLayer] = useState<GarmentLayer>('top')
  const [recIdx, setRecIdx] = useState(0)
  const [scoreOpen, setScoreOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [wornToday, setWornToday] = useState(false)

  const wardrobe = useMemo(() => [...baseWearGarments(body), ...garments], [body, garments])
  const worn = wardrobe.filter((g) => tryOnIds.includes(g.id))
  const top = worn.find((g) => layerOf(g.category) === 'top') ?? null
  const bottom = worn.find((g) => layerOf(g.category) === 'bottom') ?? null
  const score = pairScore(top, bottom)

  const railList = useMemo(
    () => wardrobe.filter((g) => layerOf(g.category) === layer),
    [wardrobe, layer],
  )

  const rec: Outfit | undefined = outfits.length ? outfits[recIdx % outfits.length] : undefined
  const recItems = useMemo(
    () =>
      (rec?.garmentIds ?? [])
        .map((id) => garments.find((g) => g.id === id))
        .filter((g): g is Garment => !!g),
    [rec, garments],
  )

  const fitGarment = worn.find((g) => !g.isBase) ?? null
  const fit = fitGarment ? fitOf(fitGarment, body) : null

  /* 换了衣服就把「今天已记下」复位，否则换完再点一下像是没反应 */
  useEffect(() => {
    setWornToday(false)
  }, [tryOnIds])

  /* 只在本次加载里补一次默认搭配，用户自己脱光后不会被强行穿上 */
  useEffect(() => {
    if (bootstrapped) return
    bootstrapped = true
    const hasReal = tryOnIds.some((id) => !id.startsWith('base-'))
    if (hasReal) return
    const look = DEFAULT_LOOK.filter((id) => garments.some((g) => g.id === id))
    const fallback = outfits[0]?.garmentIds ?? []
    const ids = look.length ? look : fallback
    if (ids.length) setTryOn([...tryOnIds, ...ids])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const now = new Date()
  const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日 周${
    '日一二三四五六'[now.getDay()]
  } · 18° 多云`

  /** 同层互斥；连衣裙顶掉上下装；外套可以叠穿 */
  function pick(g: Garment) {
    if (tryOnIds.includes(g.id)) {
      setTryOn(tryOnIds.filter((id) => id !== g.id))
      return
    }
    const l = layerOf(g.category)
    const layerOfId = (id: string) => {
      const item = wardrobe.find((x) => x.id === id)
      return item ? layerOf(item.category) : null
    }
    let keep = tryOnIds
    if (l === 'onepiece') {
      keep = keep.filter((id) => {
        const x = layerOfId(id)
        return x !== 'top' && x !== 'bottom' && x !== 'onepiece'
      })
    } else if (l === 'top' || l === 'bottom') {
      keep = keep.filter((id) => {
        const x = layerOfId(id)
        return x !== l && x !== 'onepiece'
      })
    } else {
      keep = keep.filter((id) => layerOfId(id) !== 'outer')
    }
    setTryOn([...keep, g.id])
  }

  function applyOutfit(o: Outfit) {
    setTryOn(o.garmentIds)
    // 滚动容器是 <main> 不是 window，直接 window.scrollTo 没有效果
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /**
   * 就穿这套 = 记一次穿着 + 存进「我的搭配」。
   *
   * 这两件事本来就是同一个动作：用户说"今天穿这套"，意思是"我认可这一身"，
   * 那它就该出现在下面的搭配列表里，明天能一键再穿。
   * 所以不再单独放一个收藏按钮——顶栏那个书签图标已经删掉了。
   *
   * 同一套不重复存：衣服 id 排序后比对，顺序不同也算同一套。
   */
  function wearToday() {
    const ids = tryOnIds.filter((id) => !id.startsWith('base-'))
    if (!ids.length) return

    /*
     * 整套穿着和单件打卡走同一条路径：次数 +1、健康分 -2、写 wear 日志。
     * 之前这里直接 updateGarment 加次数，不记 lastWornAt，
     * 结果刚穿过的衣服在衣橱里还显示「今天穿了」，两处口径对不上。
     */
    ids.forEach((id) => wearGarment(id))

    const key = [...ids].sort().join('|')
    const exists = outfits.some((o) => [...o.garmentIds].sort().join('|') === key)
    if (!exists) {
      const name =
        worn
          .filter((g) => !g.isBase)
          .map((g) => g.name)
          .slice(0, 2)
          .join(' + ') || '我的搭配'
      addOutfit({
        id: uid('of'),
        name,
        garmentIds: ids,
        occasion: '日常',
        score: score ?? 0,
        reasons: ['今天穿的这套'],
      })
    }

    setWornToday(true)
  }

  return (
    <div className="pb-6">
      {/* ---- 第一屏：今天穿这套 ---- */}
      <header className="flex items-start justify-between px-5 pb-1 pt-4">
        <div>
          <div className="flex items-center gap-1">
            <span className="grid h-[16px] w-[16px] shrink-0 place-items-center rounded-full bg-warn/12 text-warn">
              <CloudSun size={10} strokeWidth={2.2} />
            </span>
            <span className="tabular text-[11px] text-faint">{todayLabel}</span>
          </div>
          <h1 className="mt-0.5 text-[19px] font-semibold tracking-tight">今天穿这套</h1>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setSpin((v) => !v)}
            aria-label="自动旋转"
            className={cn(
              'grid h-9 w-9 place-items-center rounded-full shadow-card transition-colors',
              spin ? 'bg-ink text-white' : 'bg-surface text-ink',
            )}
          >
            <RotateCw size={16} className={spin ? 'animate-[spin_6s_linear_infinite]' : ''} />
          </button>
          <Link
            to="/body"
            aria-label="身体参数"
            className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
          >
            <ScanFace size={16} />
          </Link>
        </div>
      </header>

      <div className="stage relative mt-1 h-[520px] overflow-hidden">
        <div className="stage-watermark">TWIN</div>

        {/* 展台：把人物脚下那一截空补上，顺便给"站在这儿"一个落点。
            位置是按当前 zoom=1.3 的取景实测对齐的；改 zoom 就要跟着调 bottom。 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-[70px] z-[5] flex justify-center">
          <div className="h-[18px] w-[158px] rounded-[50%] bg-white/90 shadow-[0_14px_28px_-10px_rgba(108,92,231,0.38)]" />
        </div>

        <TwinCanvas
          body={body}
          garments={worn.map(wearSpec)}
          pose={pose}
          autoRotate={spin}
          zoom={1.3}
          className="canvas-host relative z-10"
        />

        {/* ---- 左栏：我的衣橱 ---- */}
        <div className="absolute bottom-[64px] left-3 top-[48px] z-20 flex w-[74px] flex-col">
          <div className="mb-1.5 flex flex-col gap-1 rounded-2xl bg-white/72 p-1 backdrop-blur-md">
            {LAYERS.map((l) => (
              <button
                key={l}
                onClick={() => setLayer(l)}
                className={cn(
                  'h-[24px] rounded-xl text-[9.5px] leading-none transition-colors',
                  layer === l
                    ? 'bg-ink font-medium text-white'
                    : 'bg-ink/[0.045] text-muted active:bg-ink/10',
                )}
              >
                {LAYER_SHORT[l]}
              </button>
            ))}
          </div>

          <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto [mask-image:linear-gradient(to_bottom,#000_88%,transparent)]">
            {railList.map((g) => {
              const on = tryOnIds.includes(g.id)
              return (
                <button
                  key={g.id}
                  onClick={() => pick(g)}
                  className={cn(
                    'relative w-full shrink-0 rounded-xl p-1 text-left transition-all',
                    on ? 'bg-white ring-2 ring-accent' : 'bg-white/62',
                  )}
                >
                  <div className="flex h-[54px] items-center justify-center overflow-hidden rounded-lg bg-studio/60">
                    {g.photos.length > 0 ? (
                      <img
                        src={g.photos[0]}
                        alt={g.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <GarmentFlat spec={g.spec} size={40} />
                    )}
                  </div>
                  <div className="mt-0.5 truncate px-0.5 text-[9px] leading-tight text-ink/80">
                    {g.name}
                  </div>
                  {on && (
                    <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-accent text-white">
                      <Check size={8} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <button
            onClick={() => setPickerOpen(true)}
            className="mt-1.5 flex h-8 w-full shrink-0 items-center justify-center gap-0.5 rounded-xl border border-dashed border-line bg-white/60 text-[9px] text-faint"
          >
            <Plus size={10} /> 更多
          </button>
        </div>

        {/* ---- 右栏：系统配好的一套 ---- */}
        <div className="absolute right-3 top-[48px] z-20 w-[102px]">
          <div className="rounded-2xl bg-white/84 p-2 shadow-card backdrop-blur-xl">
            <div className="text-[9px] text-faint">为你配的一套</div>
            <div className="mt-1 space-y-1">
              {recItems.slice(0, 3).map((g) => (
                <div
                  key={g.id}
                  className="flex h-[52px] items-center justify-center overflow-hidden rounded-lg bg-studio/60"
                >
                  {g.photos.length > 0 ? (
                    <img
                      src={g.photos[0]}
                      alt={g.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <GarmentFlat spec={g.spec} size={34} />
                  )}
                </div>
              ))}
              {recItems.length === 0 && (
                <div className="grid h-[52px] place-items-center rounded-lg bg-studio/60 text-[9px] text-faint">
                  暂无推荐
                </div>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-accent">{rec?.score ?? '—'}</span>
              {/*
               * 这个按钮只负责「把推荐换上身」，不记账；底下那个「就穿这套」才是
               * 记账并存的。原来两个都叫「穿」，用户分不清点哪个才会被记录下来。
               */}
              <button
                onClick={() => rec && setTryOn(rec.garmentIds)}
                className="rounded-full bg-ink px-2.5 py-1 text-[10px] font-medium text-white active:scale-95"
              >
                上身
              </button>
            </div>
          </div>

          {/* 换一套跟在推荐卡下面：它换的就是上面这张卡，
              放到屏幕最底下一排反而跟对象脱开了。 */}
          <button
            onClick={() => setRecIdx((i) => i + 1)}
            className="mt-1.5 flex h-7 w-full items-center justify-center gap-1 rounded-full bg-white/84 text-[9.5px] font-medium text-ink shadow-card backdrop-blur-xl active:scale-95"
          >
            <RefreshCw size={10} /> 换一套
          </button>
        </div>

        {/* ---- 角标：点开看搭配分 / 合身 / 件数，再点收起 ---- */}
        <div className="absolute bottom-3 right-3 z-30 flex flex-col items-end">
          {scoreOpen && (
            <div className="mb-2 w-[168px] rounded-2xl bg-white/94 p-3 shadow-float backdrop-blur-xl">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-muted">搭配分</span>
                <span className="font-semibold text-accent">{score ?? '—'}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
                <span className="text-muted">合身</span>
                <span
                  className={cn(
                    'font-medium',
                    fit?.tone === 'danger'
                      ? 'text-danger'
                      : fit?.tone === 'warn'
                        ? 'text-warn'
                        : fit?.tone === 'mint'
                          ? 'text-mint'
                          : 'text-muted',
                  )}
                >
                  {fit?.label ?? '—'}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
                <span className="text-muted">上身</span>
                <span className="font-medium text-ink">{worn.length} 件</span>
              </div>
            </div>
          )}
          <button
            onClick={() => setScoreOpen((v) => !v)}
            aria-label="搭配信息"
            className="grid h-9 w-9 place-items-center rounded-full bg-white/90 shadow-card backdrop-blur-md active:scale-95"
          >
            <span className="text-[11px] font-semibold text-accent">{score ?? worn.length}</span>
          </button>
        </div>

        {/* ---- 右下角的 AI 小人：那块空场放一个能说话的角色 ---- */}
        <AiBuddy
          context={{
            score,
            fitLabel: fit?.label ?? null,
            wornCount: worn.length,
            wornNames: worn.map((g) => g.name),
            needCare: garments.filter((g) => g.healthScore < 80).length,
            recScore: rec?.score ?? null,
          }}
        />
      </div>

      {/* ---- 底部主操作：只留「就穿这套」，换一套已经挪到推荐卡下面 ---- */}
      <div className="mt-3 px-4">
        <button
          onClick={wearToday}
          className={cn(
            'flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-medium transition-colors active:scale-[0.985]',
            wornToday ? 'bg-mint-soft text-mint' : 'bg-ink text-white shadow-pill',
          )}
        >
          {wornToday ? (
            <>
              <Check size={14} /> 已存进「我的搭配」
            </>
          ) : (
            <>
              <Sparkles size={14} /> 就穿这套
            </>
          )}
        </button>
      </div>

      {/* ---- 第二屏：存下来的搭配 ---- */}
      <section className="mt-7 px-4">
        <SectionTitle
          title="我的搭配"
          desc="点「就穿这套」会自动存到这里，明天直接穿"
          action={
            <Link to="/outfits" className="flex shrink-0 items-center gap-0.5 text-[11.5px] text-muted">
              全部 <ChevronRight size={13} />
            </Link>
          }
        />
        <div className="grid grid-cols-2 gap-3">
          {outfits.map((o) => {
            const items = o.garmentIds
              .map((id) => garments.find((g) => g.id === id))
              .filter((g): g is Garment => !!g)
            return (
              <button
                key={o.id}
                onClick={() => applyOutfit(o)}
                className="rounded-2xl bg-surface p-2.5 text-left shadow-card active:scale-[0.985]"
              >
                <div className="flex gap-1">
                  {items.slice(0, 3).map((g) => (
                    <div
                      key={g.id}
                      className="flex h-[64px] flex-1 items-center justify-center overflow-hidden rounded-lg bg-studio/70"
                    >
                      {g.photos.length > 0 ? (
                        <img
                          src={g.photos[0]}
                          alt={g.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <GarmentFlat spec={g.spec} size={40} />
                      )}
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="grid h-[64px] w-full place-items-center rounded-lg bg-studio/70 text-[10px] text-faint">
                      衣物已删除
                    </div>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-medium">{o.name}</span>
                  <span className="shrink-0 text-[11px] font-semibold text-accent">{o.score}</span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <GarmentPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        initial={tryOnIds}
        onConfirm={(ids) => {
          setTryOn(ids)
          setPickerOpen(false)
        }}
      />
    </div>
  )
}
