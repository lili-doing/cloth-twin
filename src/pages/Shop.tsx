import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  BadgeCheck,
  Camera,
  ChevronRight,
  Clock,
  Leaf,
  Package,
  Receipt,
  Recycle,
  ScanLine,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  TrendingDown,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, SectionTitle, Sheet } from '../components/ui'
import { CATEGORY_LABEL, MATERIAL_LABEL, type Garment, type GarmentSpec } from '../types'
import { CATALOG } from '../data/catalog'
import { CONDITION_LABEL, SECONDHAND, TRADES, conditionFromScore } from '../data/secondhand'
import { dormantListings, roughQuote, wardrobeInsight, type DormantListing } from '../lib/resale'
import { cn, money, uid } from '../lib/utils'

/** 买 / 卖 是一级，同级别互斥；一手 / 二手 是二级 */
type Mode = 'buy' | 'sell'
type Source = 'new' | 'used'

const SOURCE_LABEL: Record<Mode, Record<Source, string>> = {
  buy: { new: '一手', used: '二手' },
  sell: { new: '一手', used: '二手' },
}

/** 右侧那句小字负责解释"一手/二手"到底指什么，避免只靠标签猜 */
const SOURCE_HINT: Record<Mode, Record<Source, string>> = {
  buy: { new: '品牌直供 · 全新', used: '平台验真 · 穿过' },
  sell: { new: '未拆封 · 转让', used: '已穿用 · 回收' },
}

export default function Shop() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const addGarment = useStore((s) => s.addGarment)

  const [mode, setMode] = useState<Mode>('buy')
  const [source, setSource] = useState<Source>('new')
  const [dormantOpen, setDormantOpen] = useState<DormantListing | null>(null)

  const listed = useMemo(() => garments.filter((g) => g.listedForResale), [garments])
  const insight = useMemo(() => wardrobeInsight(garments), [garments])
  const dormant = useMemo(() => dormantListings(garments), [garments])
  const sellable = useMemo(
    () =>
      garments
        .filter((g) => !g.isBase && !g.listedForResale)
        .map((g) => ({ g, est: roughQuote(g.price, g.purchasedAt, g.healthScore) }))
        .sort((a, b) => b.est - a.est),
    [garments],
  )

  const activeTrades = TRADES.filter((t) => !['done', 'cancelled'].includes(t.stage)).length

  const owned = (name: string) =>
    garments.find((g) => g.name.includes(name.slice(0, 4)) || name.includes(g.name.slice(0, 4)))

  /** 商城试穿 = 加入档案 + 直接上身，形成"看见即试、试完即建档"的闭环 */
  function tryOn(spec: GarmentSpec, name: string, brand: string, price: number) {
    const mine = garments.find((g) => g.name === name)
    if (mine) {
      useStore.getState().setTryOn([mine.id])
      navigate('/try-on')
      return
    }
    const now = new Date().toISOString()
    const g: Garment = {
      id: uid(),
      name,
      category: spec.category,
      brand,
      sizeLabel: 'M',
      tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
      spec,
      price,
      purchasedAt: now,
      createdAt: now,
      photos: [],
      healthScore: 100,
      issues: [],
      careLog: [{ id: uid(), at: now, kind: 'inspect', note: '从商城试穿加入档案', by: '商城' }],
      washCount: 0,
      wearCount: 0,
      listedForResale: false,
      archived: true,
    }
    addGarment(g)
    useStore.getState().setTryOn([g.id])
    navigate('/try-on')
  }

  function switchMode(next: Mode) {
    setMode(next)
    // 换一级时二级回到"一手"，避免"卖·二手"停在界面上让人误以为已进入流程
    setSource('new')
  }

  return (
    <div className="pb-6">
      <PageHeader
        title="衣物商城"
        desc={mode === 'buy' ? '一手品牌 · 二手循环，都在这里' : '把不穿的衣服交出去，让档案继续流动'}
        back={false}
        right={
          <button
            onClick={() => navigate('/trades')}
            className="relative grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
            aria-label="交易记录"
          >
            <Receipt size={16} />
            {activeTrades > 0 && (
              <span className="absolute -right-1 -top-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-danger px-0.5 text-[8px] font-medium text-white">
                {activeTrades}
              </span>
            )}
          </button>
        }
      />

      <div className="px-4">
        {/* ---- 一级：买 / 卖（同级别，各占一半） ---- */}
        <div className="flex gap-1.5 rounded-[20px] bg-ink/[0.055] p-1.5">
          {(['buy', 'sell'] as const).map((m) => {
            const on = mode === m
            const Icon = m === 'buy' ? ShoppingBag : Tag
            return (
              <button
                key={m}
                onClick={() => switchMode(m)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-2 rounded-[15px] py-2.5 transition-all',
                  on ? 'bg-surface text-ink shadow-card' : 'text-muted',
                )}
              >
                <Icon size={16} strokeWidth={on ? 2 : 1.7} />
                <span className={cn('text-[14px] tracking-tight', on && 'font-semibold')}>
                  {m === 'buy' ? '买' : '卖'}
                </span>
                <span className={cn('text-[9.5px] tracking-[0.1em]', on ? 'text-faint' : 'text-faint/70')}>
                  {m === 'buy' ? 'BUY' : 'SELL'}
                </span>
              </button>
            )
          })}
        </div>

        {/* ---- 二级：一手 / 二手（跟随一级） ---- */}
        <div className="mt-2.5 flex items-center gap-2">
          <div className="flex flex-1 gap-1.5">
            {(['new', 'used'] as const).map((sc) => {
              const on = source === sc
              return (
                <button
                  key={sc}
                  onClick={() => setSource(sc)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-[12px] transition-all',
                    on ? 'bg-ink text-white' : 'bg-ink/[0.045] text-muted',
                  )}
                >
                  {SOURCE_LABEL[mode][sc]}
                </button>
              )
            })}
          </div>
          <span className="text-[10px] text-faint">{SOURCE_HINT[mode][source]}</span>
        </div>
      </div>

      {/* ================= 买 · 一手 ================= */}
      {mode === 'buy' && source === 'new' && (
        <div className="px-4">
          <div className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-to-br from-[#2A2438] via-[#3B3355] to-[#6C5CE7] px-5 py-5 text-white shadow-float">
            <div className="text-[10px] tracking-[0.16em] text-white/45">BRAND PROGRAM</div>
            <h2 className="mt-2 text-[18px] font-semibold leading-snug tracking-tight">
              让每件衣服出厂时
              <br />
              就带上数字档案
            </h2>
            <p className="mt-2 text-[11px] leading-relaxed text-white/60">
              品牌接入后，标签码即档案入口。扫码可见面料、洗护方式与生命周期。
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button className="rounded-full bg-white px-4 py-2 text-[12px] font-medium text-ink">
                申请品牌接入
              </button>
              <div className="ml-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.08] px-3 py-2">
                <ScanLine size={18} className="text-white/80" />
                <div className="tabular text-[9.5px] leading-tight text-white/60">
                  CT-8F2A-01
                  <br />
                  clothtwin.id/8F2A
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5">
            <SectionTitle title="同款推荐" desc="档案里的衣物，可以在这里找到同款与替代款" />
            <div className="grid grid-cols-2 gap-3">
              {CATALOG.map((p) => {
                const mine = owned(p.name)
                return (
                  <Card key={p.id} padded={false} className="overflow-hidden">
                    <Link to={`/listing/${p.id}`} className="block">
                      <div className="flex h-[132px] items-center justify-center bg-studio/60">
                        <GarmentFlat spec={p.spec} size={92} />
                      </div>
                      <div className="px-3 pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[9.5px] text-faint">{p.brand}</span>
                          <Badge>{p.tag}</Badge>
                        </div>
                        <div className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">
                          {p.name}
                        </div>
                        <div className="mt-1 text-[10px] text-faint">
                          {CATEGORY_LABEL[p.spec.category]} · {MATERIAL_LABEL[p.spec.material]}
                        </div>
                      </div>
                    </Link>
                    <div className="p-3">
                      <div className="flex items-baseline justify-between">
                        <span className="tabular text-[14px] font-semibold">{money(p.price)}</span>
                        {mine && (
                          <Link to={`/wardrobe/${mine.id}`} className="flex items-center gap-0.5 text-[10px] text-accent">
                            我的档案 <ArrowUpRight size={10} />
                          </Link>
                        )}
                      </div>
                      <div className="mt-2.5 flex gap-1.5">
                        <button
                          onClick={() => tryOn(p.spec, p.name, p.brand, p.price)}
                          className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft text-[11px] font-medium text-accent active:scale-[0.98]"
                        >
                          <Sparkles size={12} /> 试穿
                        </button>
                        <button
                          onClick={() => navigate(`/listing/${p.id}`)}
                          className="h-8 flex-1 rounded-full bg-ink text-[11px] font-medium text-white active:scale-[0.98]"
                        >
                          看橱窗
                        </button>
                      </div>
                    </div>
                  </Card>
                )
              })}
            </div>
          </div>

          <div className="mt-5 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
            <strong className="font-medium text-ink">广告位</strong> · 服饰品牌可在此投放同款推荐，
            点击后跳转品牌官方链接。平台按点击结算，不对用户收取费用。
          </div>
        </div>
      )}

      {/* ================= 买 · 二手 ================= */}
      {mode === 'buy' && source === 'used' && (
        <div className="px-4">
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-mint-soft px-4 py-3">
            <Leaf size={16} className="shrink-0 text-mint" />
            <p className="text-[11px] leading-relaxed text-mint/90">
              这些衣物已经在上一任主人手里走完一段生命周期。
              <span className="font-medium">每件都带原始档案</span>，穿过几次、洗过几次都可查。
            </p>
          </div>

          <div className="mt-4">
            <SectionTitle title="二手市集" desc={`${SECONDHAND.length} 件在售 · 平台质检 · 档案可追溯`} />
            <div className="grid grid-cols-2 gap-3">
              {SECONDHAND.map((item) => (
                <Card key={item.id} padded={false} className="overflow-hidden">
                  <Link to={`/listing/${item.id}`} className="block">
                    <div className="relative flex h-[132px] items-center justify-center bg-studio/60">
                      <GarmentFlat spec={item.spec} size={92} />
                      <span
                        className={cn(
                          'absolute left-2 top-2 rounded-full px-2 py-0.5 text-[9px] font-medium',
                          item.condition === 'new' ? 'bg-mint text-white' : 'bg-white/85 text-ink',
                        )}
                      >
                        {CONDITION_LABEL[item.condition]}
                      </span>
                      {item.verified && (
                        <span className="absolute right-2 top-2 flex items-center gap-0.5 rounded-full bg-white/85 px-1.5 py-0.5 text-[9px] text-accent">
                          <BadgeCheck size={9} /> 已验真
                        </span>
                      )}
                    </div>
                    <div className="px-3 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[9.5px] text-faint">{item.brand}</span>
                        {item.fromArchive && (
                          <span className="flex items-center gap-0.5 text-[9px] text-accent">
                            <Package size={9} /> 档案直通
                          </span>
                        )}
                      </div>
                      <div className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">
                        {item.name}
                      </div>
                      <div className="mt-1 text-[10px] text-faint">
                        {item.size} 码 · 穿过 {item.wornCount} 次
                      </div>
                    </div>
                  </Link>
                  <div className="p-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="tabular text-[14px] font-semibold">{money(item.price)}</span>
                      <span className="tabular text-[10px] text-faint line-through">
                        {money(item.originalPrice)}
                      </span>
                    </div>
                    <div className="mt-2.5 flex gap-1.5">
                      <button
                        onClick={() => tryOn(item.spec, item.name, item.brand, item.price)}
                        className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft text-[11px] font-medium text-accent active:scale-[0.98]"
                      >
                        <Sparkles size={12} /> 试穿
                      </button>
                      <button
                        onClick={() => navigate(`/listing/${item.id}`)}
                        className="h-8 flex-1 rounded-full bg-ink text-[11px] font-medium text-white active:scale-[0.98]"
                      >
                        看橱窗
                      </button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <button
            onClick={() => switchMode('sell')}
            className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Recycle size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium">我也想卖 →</div>
              <div className="mt-0.5 text-[10.5px] text-faint">看看衣橱里哪些适合出手，档案直通免填表</div>
            </div>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>
        </div>
      )}

      {/* ================= 卖 · 一手 ================= */}
      {mode === 'sell' && source === 'new' && (
        <div className="px-4">
          <Card className="mt-4">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Tag size={18} />
              </div>
              <div>
                <div className="text-[14px] font-semibold tracking-tight">全新转让</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                  没穿过、吊牌还在的衣物。适合买重了、尺码不合、礼物转手。
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {[
                { icon: Camera, t: '拍吊牌与实物', d: '2 张必拍，其余可选' },
                { icon: BadgeCheck, t: '平台验真', d: '品牌标识与吊牌一致性核验' },
                { icon: Receipt, t: '按全新价挂牌', d: '不按成色折损，只按市场行情定价' },
              ].map((row) => (
                <div key={row.t} className="flex items-start gap-2.5">
                  <row.icon size={13} className="mt-0.5 shrink-0 text-faint" />
                  <div>
                    <div className="text-[11.5px] font-medium">{row.t}</div>
                    <div className="text-[10.5px] text-faint">{row.d}</div>
                  </div>
                </div>
              ))}
            </div>

            <Button
              className="mt-4 w-full"
              size="lg"
              icon={<Camera size={15} />}
              onClick={() => navigate('/resale/sell?mode=new')}
            >
              开始转让
            </Button>
            <p className="mt-2 text-center text-[10px] text-faint">
              提交前需阅读并同意《寄售服务协议》
            </p>
          </Card>
        </div>
      )}

      {/* ================= 卖 · 二手 ================= */}
      {mode === 'sell' && source === 'used' && (
        <div className="px-4">
          {/* ---- 衣橱分析（只陈述，不催卖） ---- */}
          <Card className="mt-4">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-accent" />
              <span className="text-[13px] font-semibold tracking-tight">衣橱分析</span>
              <span className="ml-auto text-[9.5px] text-faint">仅分析，不催你卖</span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { t: '在档', v: `${insight.total} 件` },
                { t: '成色好', v: `${insight.highCondition} 件` },
                { t: '参考残值', v: money(insight.potential) },
              ].map((x) => (
                <div key={x.t} className="rounded-xl bg-paper px-2.5 py-2">
                  <div className="truncate text-[13px] font-semibold tracking-tight">{x.v}</div>
                  <div className="text-[9px] text-faint">{x.t}</div>
                </div>
              ))}
            </div>

            <ul className="mt-3 space-y-1.5">
              {insight.notes.map((n, i) => (
                <li key={i} className="flex gap-2 text-[10.5px] leading-relaxed text-muted">
                  <span
                    className={cn(
                      'mt-1.5 h-1 w-1 shrink-0 rounded-full',
                      n.tone === 'warn' ? 'bg-warn' : n.tone === 'mint' ? 'bg-mint' : 'bg-faint',
                    )}
                  />
                  {n.text}
                </li>
              ))}
            </ul>

            <p className="mt-3 border-t border-line pt-2.5 text-[9.5px] leading-relaxed text-faint">
              残值按原价、年限折旧与成色估算，仅作参考，不代表必须出售。
            </p>
          </Card>

          {/* ---- 从衣橱直接选 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="从衣橱直接选"
              desc="点一件就开始挂牌，品牌尺码穿着记录自动带入"
            />
            {sellable.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
                <p className="text-[11.5px] text-faint">衣橱里没有可挂出的衣物</p>
                <Button variant="soft" size="sm" className="mt-3" onClick={() => navigate('/wardrobe/new')}>
                  去建档
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {sellable.slice(0, 9).map(({ g, est }) => (
                  <button
                    key={g.id}
                    onClick={() => navigate(`/resale/sell?mode=used&g=${g.id}`)}
                    className="rounded-2xl bg-surface p-2 text-left shadow-card active:scale-[0.98]"
                  >
                    <div className="relative flex h-[76px] items-center justify-center rounded-xl bg-studio/60">
                      <GarmentFlat spec={g.spec} size={46} />
                      <span className="absolute left-1 top-1 rounded-full bg-white/85 px-1.5 py-0.5 text-[8px] text-ink">
                        {CONDITION_LABEL[conditionFromScore(g.healthScore, g.wearCount)]}
                      </span>
                    </div>
                    <div className="mt-1.5 truncate text-[10px] font-medium">{g.name}</div>
                    <div className="text-[9px] text-faint">穿 {g.wearCount} 次</div>
                    <div className="mt-0.5 text-[10.5px] font-semibold text-mint">≈ {money(est)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ---- 我的在售 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="我的在售"
              desc={listed.length ? `${listed.length} 件正在挂牌，点开可改橱窗` : '还没有挂售的衣物'}
            />
            {listed.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-6 text-center">
                <p className="text-[11.5px] text-faint">从上面挑一件，30 秒挂出第一件</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {listed.slice(0, 6).map((g) => (
                  <Link
                    key={g.id}
                    to={`/listing/${g.id}`}
                    className="rounded-2xl bg-surface p-2 shadow-card active:scale-[0.98]"
                  >
                    <div className="flex h-[76px] items-center justify-center rounded-xl bg-studio/60">
                      <GarmentFlat spec={g.spec} size={46} />
                    </div>
                    <div className="mt-1.5 truncate text-[10px] font-medium">{g.name}</div>
                    <div className="text-[9px] text-faint">
                      {money(g.resalePrice ?? Math.round(g.price * 0.5))}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* ---- 长期未售出 ---- */}
          <div className="mt-5">
            <SectionTitle
              title="长期未售出"
              desc={
                listed.length
                  ? '挂牌超过 30 天还没成交，AI 会诊断是图的问题还是价的问题'
                  : '下面是示例 · 你挂售超过 30 天的衣物会出现在这里'
              }
            />
            <div className="space-y-2">
              {dormant.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDormantOpen(d)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-surface p-2.5 text-left shadow-card active:scale-[0.99]"
                >
                  <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-studio/60">
                    <GarmentFlat spec={d.spec} size={34} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium">{d.name}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10px] text-faint">
                      <Clock size={9} /> 已挂 {d.days} 天 · 浏览 {d.views} · 收藏 {d.favorites}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[10px] text-warn">
                      <TrendingDown size={9} />
                      {d.suggestions[0]?.title}
                    </div>
                  </div>
                  <span className="tabular shrink-0 text-[12px] font-semibold">{money(d.price)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* ---- 我的交易 ---- */}
          <button
            onClick={() => navigate('/trades')}
            className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink/[0.06] text-ink">
              <Receipt size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium">我的交易</div>
              <div className="mt-0.5 text-[10.5px] text-faint">
                {activeTrades} 笔进行中 · 查验、发货、打款全链路
              </div>
            </div>
            <ChevronRight size={15} className="shrink-0 text-faint" />
          </button>
        </div>
      )}

      <div className="mt-5 px-4 text-center text-[9.5px] text-faint">
        <Store size={10} className="mr-1 inline" />
        演示数据 · 交易与商品均来自本地 mock
      </div>

      {/* ---- 长期未售出：诊断详情 ---- */}
      <Sheet
        open={!!dormantOpen}
        onClose={() => setDormantOpen(null)}
        title="挂牌诊断"
        desc={dormantOpen ? `${dormantOpen.name} · 已挂 ${dormantOpen.days} 天` : undefined}
      >
        {dormantOpen && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                { t: '浏览', v: String(dormantOpen.views) },
                { t: '收藏', v: String(dormantOpen.favorites) },
                { t: '收藏率', v: `${((dormantOpen.favorites / Math.max(1, dormantOpen.views)) * 100).toFixed(1)}%` },
              ].map((x) => (
                <div key={x.t} className="rounded-xl bg-paper px-2.5 py-2">
                  <div className="tabular text-[14px] font-semibold">{x.v}</div>
                  <div className="text-[9px] text-faint">{x.t}</div>
                </div>
              ))}
            </div>

            {dormantOpen.suggestions.map((s, i) => (
              <div key={i} className="rounded-2xl border border-line bg-surface p-3.5">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'grid h-5 w-5 place-items-center rounded-lg text-[9px] font-medium',
                      s.kind === 'price'
                        ? 'bg-warn/15 text-warn'
                        : s.kind === 'display'
                          ? 'bg-accent-soft text-accent'
                          : 'bg-ink/[0.06] text-muted',
                    )}
                  >
                    {s.kind === 'price' ? '¥' : s.kind === 'display' ? '图' : '时'}
                  </span>
                  <span className="text-[11.5px] font-medium">{s.title}</span>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted">{s.detail}</p>
                {s.suggestedPrice && (
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-[9.5px] text-faint">现价</span>
                    <span className="tabular text-[10.5px] text-faint line-through">
                      {money(dormantOpen.price)}
                    </span>
                    <ChevronRight size={10} className="self-center text-faint" />
                    <span className="tabular text-[13px] font-semibold text-warn">
                      {money(s.suggestedPrice)}
                    </span>
                    <span className="text-[9px] text-faint">建议价</span>
                  </div>
                )}
              </div>
            ))}

            <div className="flex gap-2 pt-1">
              <Button
                variant="outline"
                size="lg"
                className="flex-1"
                onClick={() => {
                  if (dormantOpen.mine && dormantOpen.garmentId) {
                    setDormantOpen(null)
                    navigate(`/listing/${dormantOpen.garmentId}`)
                  }
                }}
                disabled={!dormantOpen.mine}
              >
                去改橱窗
              </Button>
              <Button size="lg" className="flex-1" disabled={!dormantOpen.mine}>
                一键改价
              </Button>
            </div>
            {!dormantOpen.mine && (
              <p className="text-center text-[9.5px] text-faint">
                这条是演示数据，改价与改橱窗只对自己挂售的衣物开放
              </p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  )
}
