import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronLeft, RotateCcw, RotateCw, Sparkles, Waves, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button } from '../components/ui'
import type { PoseName } from '../three/viewer'
import type { PhysicsMode } from '../three/cloth'
import { baseWearGarments } from '../three/basewear'
import {
  CATEGORY_LABEL,
  LAYER_LABEL,
  layerOf,
  SEX_PRESET,
  type Garment,
  type GarmentLayer,
  type Sex,
} from '../types'
import { cn, hemLandmark, hexToHsl, hueDistance, isNeutral } from '../lib/utils'

const POSES: { id: PoseName; label: string }[] = [
  { id: 'a', label: '站姿' },
  { id: 't', label: 'T 型' },
  { id: 'walk', label: '行走' },
  { id: 'reach', label: '抬手' },
]

const TABS: GarmentLayer[] = ['top', 'bottom', 'onepiece', 'outer']

const PHYS_MODES: { id: PhysicsMode; label: string }[] = [
  { id: 'off', label: '静态' },
  { id: 'hem', label: '下摆' },
  { id: 'full', label: '全物理' },
]

function fitOf(g: Garment, bodyChest: number, bodyWaist: number) {
  const isBottom = layerOf(g.category) === 'bottom'
  const diff = isBottom ? g.spec.waist - bodyWaist : g.spec.chest - bodyChest
  if (diff < 1) return { label: '偏紧', pct: 18, tone: 'danger' as const, note: '抬手时可能穿模，建议放大松量' }
  if (diff < 7) return { label: '贴身', pct: 42, tone: 'warn' as const, note: '贴合身体，活动范围有限' }
  if (diff < 14) return { label: '合身', pct: 68, tone: 'mint' as const, note: '标准松量，日常活动无压力' }
  if (diff < 22) return { label: '微宽松', pct: 86, tone: 'mint' as const, note: '有余量，适合叠穿' }
  return { label: '宽松', pct: 100, tone: 'neutral' as const, note: 'oversize 版型' }
}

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

export default function TryOn() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const body = useStore((s) => s.body)
  const tryOnIds = useStore((s) => s.tryOnIds)
  const setTryOn = useStore((s) => s.setTryOn)
  const updateBody = useStore((s) => s.updateBody)
  const sex: Sex = body.sex ?? 'female'

  // 换性别同时套一组典型体型，否则只换了标签、身形没变
  function pickSex(next: Sex) {
    if (next === sex) return
    updateBody({ sex: next, ...SEX_PRESET[next] })
  }

  const [pose, setPose] = useState<PoseName>('a')
  const [spin, setSpin] = useState(false)
  const [tab, setTab] = useState<GarmentLayer>('top')
  const [poseOpen, setPoseOpen] = useState(false)
  const [capOn, setCapOn] = useState(false)
  const [physics, setPhysics] = useState<PhysicsMode>('hem')

  const selected = garments.filter((g) => tryOnIds.includes(g.id))
  const top = selected.find((g) => layerOf(g.category) === 'top') ?? null
  const bottom = selected.find((g) => layerOf(g.category) === 'bottom') ?? null
  const score = pairScore(top, bottom)

  /**
   * 基础贴身服饰是衣橱里的普通衣物，只是尺寸跟着身材走。
   * 合并进来之后，试穿页的分层就是：
   *   内衣（不可脱下，长在人体上）→ 基础服饰 → 用户穿搭外衣
   * "全部脱下"之后只剩内衣，不会露出裸身。
   */
  const wardrobe = useMemo(
    () => [...baseWearGarments(body, sex), ...garments],
    [body, sex, garments],
  )
  const worn = wardrobe.filter((g) => tryOnIds.includes(g.id))

  const options = useMemo(
    () => wardrobe.filter((g) => layerOf(g.category) === tab),
    [wardrobe, tab],
  )

  function pick(g: Garment) {
    const layer = layerOf(g.category)
    if (tryOnIds.includes(g.id)) {
      setTryOn(tryOnIds.filter((id) => id !== g.id))
      return
    }
    const layerOfId = (id: string) => {
      const item = wardrobe.find((x) => x.id === id)
      return item ? layerOf(item.category) : null
    }
    let keep = tryOnIds
    if (layer === 'onepiece') {
      // 连衣裙替换上装与下装，外套可叠穿
      keep = keep.filter((id) => {
        const l = layerOfId(id)
        return l !== 'top' && l !== 'bottom' && l !== 'onepiece'
      })
    } else if (layer === 'top' || layer === 'bottom') {
      // 同层替换，并与连衣裙互斥
      keep = keep.filter((id) => {
        const l = layerOfId(id)
        return l !== layer && l !== 'onepiece'
      })
    } else if (layer === 'outer') {
      keep = keep.filter((id) => layerOfId(id) !== 'outer')
    }
    setTryOn([...keep, g.id])
  }

  return (
    <div className="flex h-full flex-col">
      {/* ---- 3D 空间 ---- */}
      <div className="stage relative min-h-0 flex-1 overflow-hidden">
        <div className="stage-watermark">3D</div>
        <TwinCanvas
          body={body}
          garments={worn.map((g) => g.spec)}
          pose={pose}
          autoRotate={spin}
          zoom={1.2}
          cap={capOn ? { color: '#8a4a56', distressed: true } : null}
          physics={physics}
          className="canvas-host relative z-10"
        />

        <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between p-4">
          <button
            onClick={() => navigate(-1)}
            className="grid h-10 w-10 place-items-center rounded-full bg-white/75 text-ink backdrop-blur-md"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setPhysics((p) => (p === 'off' ? 'hem' : p === 'hem' ? 'full' : 'off'))
              }
              className={cn(
                'flex h-10 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium backdrop-blur-md transition-colors',
                physics === 'off' ? 'bg-white/75 text-faint' : 'bg-white/75 text-ink',
              )}
            >
              <Waves size={14} className={physics === 'full' ? 'text-accent' : ''} />
              {PHYS_MODES.find((m) => m.id === physics)?.label}
            </button>
            <div className="rounded-full bg-white/75 px-3.5 py-2 text-[12px] font-medium backdrop-blur-md">
              3D 空间
            </div>
            <button
              onClick={() => setSpin((v) => !v)}
              className={cn(
                'grid h-10 w-10 place-items-center rounded-full backdrop-blur-md transition-colors',
                spin ? 'bg-ink text-white' : 'bg-white/75 text-ink',
              )}
            >
              <RotateCw size={16} className={spin ? 'animate-[spin_6s_linear_infinite]' : ''} />
            </button>
          </div>
        </div>

        {/* 右侧竖排：性别 / 姿态 / 得分 */}
        <div className="absolute right-4 top-20 z-20 flex flex-col items-center gap-2">
          <div className="flex w-10 flex-col overflow-hidden rounded-full bg-white/75 backdrop-blur-md">
            {(['female', 'male'] as const).map((s) => (
              <button
                key={s}
                onClick={() => pickSex(s)}
                className={cn(
                  'py-1.5 text-[10px] transition-colors',
                  sex === s ? 'bg-ink font-medium text-white' : 'text-muted',
                )}
              >
                {s === 'female' ? '女' : '男'}
              </button>
            ))}
          </div>
          <button
            onClick={() => setPoseOpen((v) => !v)}
            className="grid h-10 w-10 place-items-center rounded-full bg-white/75 text-[10px] font-semibold text-ink backdrop-blur-md"
          >
            {POSES.find((p) => p.id === pose)?.label}
          </button>
          {poseOpen && (
            <div className="flex flex-col gap-1 rounded-2xl bg-white/85 p-1 backdrop-blur-md">
              {POSES.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setPose(p.id)
                    setPoseOpen(false)
                  }}
                  className={cn(
                    'rounded-xl px-2 py-1.5 text-[10.5px]',
                    pose === p.id ? 'bg-ink text-white' : 'text-muted',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {score !== null && (
            <div className="flex w-10 flex-col items-center rounded-full bg-white/75 py-2 backdrop-blur-md">
              <span className="tabular text-[13px] font-semibold text-accent">{score}</span>
              <span className="text-[8.5px] text-faint">搭配分</span>
            </div>
          )}
        </div>

        <div className="absolute inset-x-0 bottom-3 z-20 text-center text-[10px] text-faint">
          拖动旋转 · 滚轮缩放
        </div>
      </div>

      {/* ---- 底部选择面板 ---- */}
      <div className="relative z-20 shrink-0 rounded-t-[28px] bg-surface px-4 pb-3 pt-3 shadow-nav">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="inline-flex rounded-full bg-ink/[0.055] p-1">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[12px] transition-all',
                  tab === t ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted',
                )}
              >
                {LAYER_LABEL[t]}
              </button>
            ))}
          </div>
          <button
            onClick={() => setCapOn((v) => !v)}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-[12px] transition-all',
              capOn ? 'bg-accent-soft font-medium text-accent ring-1 ring-accent' : 'bg-ink/[0.055] text-muted',
            )}
          >
            帽子
          </button>
          <button
            onClick={() => setTryOn([])}
            className="flex items-center gap-1 rounded-full bg-ink/[0.055] px-3 py-1.5 text-[11.5px] text-muted"
          >
            <RotateCcw size={12} /> 全部脱下
          </button>
        </div>

        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {options.map((g) => {
            const active = tryOnIds.includes(g.id)
            return (
              <button
                key={g.id}
                onClick={() => pick(g)}
                className={cn(
                  'relative w-[74px] shrink-0 rounded-2xl p-1 transition-all',
                  active ? 'bg-accent-soft ring-2 ring-accent' : 'bg-studio/70',
                )}
              >
                <div className="flex h-[62px] items-center justify-center">
                  <GarmentFlat spec={g.spec} size={46} />
                </div>
                <div className="truncate px-0.5 pb-0.5 text-[9.5px] leading-tight">{g.name}</div>
                {active && (
                  <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-white">
                    <Check size={9} />
                  </span>
                )}
              </button>
            )
          })}
          {options.length === 0 && (
            <div className="py-6 text-[11.5px] text-faint">
              这一类还没有建档衣物
              <button onClick={() => navigate('/wardrobe/new')} className="ml-1 text-accent">
                去建档
              </button>
            </div>
          )}
        </div>

        {/* 合身分析 */}
        {worn.length > 0 ? (
          <div className="mt-2.5 space-y-2">
            {worn.map((g) => {
              const f = fitOf(g, body.chest, body.waist)
              return (
                <div key={g.id} className="rounded-2xl bg-paper px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[11.5px] font-medium">{g.name}</span>
                      {g.isBase && <Badge tone="neutral">基础</Badge>}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge tone={f.tone}>{f.label}</Badge>
                      <button
                        onClick={() => setTryOn(tryOnIds.filter((id) => id !== g.id))}
                        className="text-faint"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/[0.06]">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        f.tone === 'danger' ? 'bg-danger' : f.tone === 'warn' ? 'bg-warn' : 'bg-mint',
                      )}
                      style={{ width: `${f.pct}%` }}
                    />
                  </div>
                  <div className="mt-1 text-[10px] text-faint">
                    {f.note} · 下摆约{hemLandmark(g.spec, body)}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="mt-2.5 rounded-2xl border border-dashed border-line py-4 text-center text-[11px] text-faint">
            只剩内衣层 · 选一件衣服立刻上身
          </div>
        )}

        {score !== null && (
          <Button
            className="mt-2.5 w-full"
            size="sm"
            variant="soft"
            icon={<Sparkles size={13} />}
            onClick={() => navigate('/outfits')}
          >
            这套搭配 {score} 分 · 查看全部推荐
          </Button>
        )}
      </div>
    </div>
  )
}
