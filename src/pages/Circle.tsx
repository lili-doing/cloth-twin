import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Check,
  Heart,
  MessageCircle,
  Plus,
  Search,
  Send,
  Sparkles,
  Store,
  Users,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { TwinCanvas } from '../components/TwinCanvas'
import CircleMarket from '../components/CircleMarket'
import { Badge, Button, Sheet, inputCls } from '../components/ui'
import { SECONDHAND } from '../data/secondhand'
import { usePersistentState } from '../lib/usePersistentState'
import { wearSpec } from '../types'
import { cn, money } from '../lib/utils'

/**
 * 圈子分三段：推荐、集市、消息。
 *
 * 原来推荐和发现是两个一级标签，但两边内容都撑不满一屏——推荐是动态流，
 * 发现是圈子列表，分开放显得空。现在合成一个「推荐」，里面用二级切换
 * 分开「动态」和「圈子」：看内容、找同好，本来就是同一件事的两个动作。
 */
type Tab = 'feed' | 'market' | 'chat'

const TAB_LABEL: Record<Tab, string> = {
  feed: '推荐',
  market: '集市',
  chat: '消息',
}

type Kind = '兴趣' | '年龄' | '职业' | '学校'

const KIND_TONE: Record<Kind, 'accent' | 'mint' | 'warn' | 'neutral'> = {
  兴趣: 'accent',
  年龄: 'mint',
  职业: 'warn',
  学校: 'neutral',
}

interface CircleItem {
  id: string
  name: string
  kind: Kind
  cat: string
  tag: string
  members: number
  hue: number
  desc: string
}

/** 发现页的圈子池。类别做宽，是为了让"按喜好/年龄/职业/学校"四种切法都有人 */
const CIRCLES: CircleItem[] = [
  { id: 'c1', name: '电竞开黑搭子', kind: '兴趣', cat: '电竞', tag: '开黑 · 赛事', members: 3421, hue: 258, desc: '看比赛穿什么、队服怎么搭，都在这儿。' },
  { id: 'c2', name: '妆容配穿搭', kind: '兴趣', cat: '美妆', tag: '妆造一体', members: 1892, hue: 340, desc: '口红色号和衣服颜色一起考虑，才不打架。' },
  { id: 'c3', name: '00 后衣柜', kind: '年龄', cat: '00后', tag: '同龄人互相看', members: 5620, hue: 168, desc: '同龄人的衣橱最值得抄，尺码和预算都接近。' },
  { id: 'c4', name: '上班族通勤', kind: '职业', cat: '上班族', tag: '上班穿什么', members: 2140, hue: 26, desc: '每天一套能直接穿出门的，少想五分钟。' },
  { id: 'c5', name: 'KPOP 同款', kind: '兴趣', cat: 'KPOP', tag: '打歌服复刻', members: 4310, hue: 292, desc: '把打歌服拆成能日常穿的几件。' },
  { id: 'c6', name: '街头摄影', kind: '兴趣', cat: '摄影', tag: '出片穿搭', members: 1276, hue: 200, desc: '什么颜色在镜头里最好看，拍过才知道。' },
  { id: 'c7', name: '考研自习室', kind: '职业', cat: '学生', tag: '久坐舒适', members: 880, hue: 214, desc: '图书馆一坐十小时，舒服比好看重要。' },
  { id: 'c8', name: '球鞋交换所', kind: '兴趣', cat: '球鞋', tag: '换鞋 · 验真', members: 3050, hue: 12, desc: '鞋和裤子怎么配，换了才知道。' },
  { id: 'c9', name: '汉服日常化', kind: '兴趣', cat: '汉服', tag: '能穿出门', members: 1640, hue: 348, desc: '把汉服拆进日常，不是只有节日能穿。' },
  { id: 'c10', name: '健身房穿搭', kind: '兴趣', cat: '健身', tag: '训练 · 恢复', members: 990, hue: 158, desc: '练的时候穿什么，练完穿什么。' },
  { id: 'c11', name: '东华 · 服装学院', kind: '学校', cat: '东华', tag: '校园换衣', members: 389, hue: 36, desc: '同校面交，省运费也省等待；毕业季集中流转。' },
  { id: 'c12', name: '露营与机能', kind: '兴趣', cat: '户外', tag: '山系', members: 742, hue: 96, desc: '冲锋衣不只在山上穿。' },
]

const CATS = ['全部', '兴趣', '年龄', '职业', '学校'] as const
type Cat = (typeof CATS)[number]

/* ---------------- 推荐流 ---------------- */

/**
 * 动态里的衣服全部指向 `SECONDHAND`（别人挂出来的闲置），**不能**指向自己衣橱的档案。
 *
 * 原来这五条都引用了 `g_xxx`，等于阿柚、小满发的是我自己的衣服，小满那条
 * 「风衣挂二手了」正好是我在交易页显示「待寄件」的那件——同一个源头在两个方向都漏。
 */

type FeedKind = 'look' | 'sale'

interface Post {
  id: string
  kind: FeedKind
  user: string
  hue: number
  circle: string
  at: string
  text: string
  ids: string[]
  likes: number
  comments: number
  price?: number
  original?: number
}

const POSTS: Post[] = [
  {
    id: 'p1',
    kind: 'look',
    user: '阿柚',
    hue: 262,
    circle: '上班族通勤',
    at: '2 小时前',
    text: '亚麻衬衫配西装直筒裤，通勤最稳的一套。衬衫下摆别全塞，留一点更松弛。',
    ids: ['sh1', 'sh13'],
    likes: 128,
    comments: 12,
  },
  {
    id: 'p2',
    kind: 'sale',
    user: '小满',
    hue: 36,
    circle: '东华 · 服装学院',
    at: '3 小时前',
    text: '灯芯绒夹克挂二手了，穿过 5 次，M 码。同校可以面交，档案直通不用重新量。',
    ids: ['sh3'],
    likes: 41,
    comments: 6,
    price: 450,
    original: 799,
  },
  {
    id: 'p3',
    kind: 'look',
    user: 'Momo',
    hue: 168,
    circle: '00 后衣柜',
    at: '5 小时前',
    text: '珊瑚粉卫衣配深灰牛仔，早八也能穿出门。这套我存了三天，今天终于穿上了。',
    ids: ['sh7', 'sh5'],
    likes: 96,
    comments: 9,
  },
  {
    id: 'p4',
    kind: 'look',
    user: 'K',
    hue: 292,
    circle: 'KPOP 同款',
    at: '昨天',
    text: '把打歌服拆成能日常穿的两件：短开衫 + 泡泡袖短裙，只留一个重点。',
    ids: ['sh2', 'sh4'],
    likes: 233,
    comments: 28,
  },
  {
    id: 'p5',
    kind: 'sale',
    user: '阿树',
    hue: 200,
    circle: '街头摄影',
    at: '昨天',
    text: '这条针织背心裙出片率太高了，但我穿短了。¥149 出，档案可查洗护记录。',
    ids: ['sh9'],
    likes: 18,
    comments: 4,
    price: 149,
    original: 399,
  },
]

const FRIENDS = [
  { name: '阿柚', hue: 262 },
  { name: 'Momo', hue: 168 },
  { name: '小满', hue: 36 },
  { name: 'K', hue: 292 },
  { name: '阿树', hue: 200 },
]

/* ---------------- 消息 ---------------- */

interface Conv {
  id: string
  name: string
  hue: number
  group: boolean
  members?: number
  last: string
  at: string
  unread: number
  /** 是不是互相关注的人 */
  friend: boolean
}

const CONVS: Conv[] = [
  { id: 'v1', name: '早八人穿搭互助', hue: 258, group: true, members: 12, last: '阿柚：明天降温，外套记得带', at: '09:12', unread: 3, friend: true },
  { id: 'v2', name: '阿柚', hue: 262, group: false, last: '那件条纹衬衫我也有一件，链接发你', at: '昨天', unread: 1, friend: true },
  { id: 'v3', name: 'Momo', hue: 168, group: false, last: '这套卫衣我抄了，室友说好看', at: '昨天', unread: 0, friend: true },
  { id: 'v4', name: '东华 · 面交群', hue: 36, group: true, members: 38, last: '小满：明天中午图书馆门口', at: '周日', unread: 0, friend: false },
  { id: 'v5', name: '小满', hue: 36, group: false, last: '风衣还在，你要的话我先给你留着', at: '周日', unread: 0, friend: true },
]

const SEED_MSGS: Record<string, { me: boolean; text: string }[]> = {
  v1: [
    { me: false, text: '明天降温，外套记得带' },
    { me: false, text: '我打算穿那件卡其风衣' },
    { me: true, text: '我这件冲锋衣够不够？' },
    { me: false, text: '够，里面加件毛衣就行' },
  ],
  v2: [
    { me: false, text: '你那套条纹衬衫在哪买的' },
    { me: true, text: 'MUJI 的，299' },
    { me: false, text: '那件条纹衬衫我也有一件，链接发你' },
  ],
  v3: [{ me: false, text: '这套卫衣我抄了，室友说好看' }],
  v4: [{ me: false, text: '明天中午图书馆门口' }],
  v5: [{ me: false, text: '风衣还在，你要的话我先给你留着' }],
}

export default function Circle() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const garments = useStore((s) => s.garments)
  const body = useStore((s) => s.body)
  const tryOnIds = useStore((s) => s.tryOnIds)
  const setMarketPick = useStore((s) => s.setMarketPick)

  /**
   * 当前在哪一栏，存在 URL 上，不放组件状态。
   *
   * 放状态里会出一个很难受的 bug：从集市点进商品详情，点返回时组件重新挂载，
   * 状态回到默认值「推荐」——用户明明是从集市进去的，退回来却站在推荐页。
   * 写进 query 之后，浏览器的「返回」天然就把这一栏带回来了。
   */
  const tabParam = params.get('tab')
  const tab: Tab = tabParam === 'market' || tabParam === 'chat' ? tabParam : 'feed'

  function setTab(t: Tab) {
    const next = new URLSearchParams(params)
    if (t === 'feed') next.delete('tab')
    else next.set('tab', t)
    // replace 不留历史，不然来回切几次标签，返回键要点很多下才出得去
    setParams(next, { replace: true })
  }

  /* 推荐 */
  const [feedFilter, setFeedFilter] = useState<'全部' | '穿搭' | '出售' | '关注'>('全部')
  const [liked, setLiked] = usePersistentState<string[]>('ct_circle_liked', [])

  /* 发现 */
  /**
   * 两个栏目：动态是交流内容，发现是找同好。
   *
   * 默认落在「动态」——进圈子第一眼该看到别人在穿什么，而不是一份名单。
   * 「发现」这个名字也顺手错开了页头的一级标题「圈子」，不然两级标题同名。
   */
  const [dtab, setDtab] = useState<'moments' | 'circles'>('moments')
  const [cat, setCat] = useState<Cat>('全部')
  const [q, setQ] = useState('')
  const [joined, setJoined] = usePersistentState<string[]>('ct_circle_joined', ['c1', 'c11'])
  const [createOpen, setCreateOpen] = useState(false)
  const [extra, setExtra] = usePersistentState<CircleItem[]>('ct_circle_extra', [])
  const [draft, setDraft] = useState<{ name: string; kind: Kind; desc: string }>({
    name: '',
    kind: '兴趣',
    desc: '',
  })

  /* 消息 */
  const [msgs, setMsgs] = usePersistentState<Record<string, { me: boolean; text: string }[]>>(
    'ct_circle_msgs',
    SEED_MSGS,
  )
  /** 会话列表也要能改：读完要把未读清零，不然红点永远挂着 */
  const [convs, setConvs] = usePersistentState<Conv[]>('ct_circle_convs', CONVS)
  const [openConv, setOpenConv] = useState<Conv | null>(null)
  const [typed, setTyped] = useState('')
  const [groupOpen, setGroupOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>([])

  const allCircles = useMemo(() => [...extra, ...CIRCLES], [extra])
  const joinedCircles = allCircles.filter((c) => joined.includes(c.id))

  const shownCircles = useMemo(
    () =>
      allCircles
        .filter((c) => (cat === '全部' ? true : c.kind === cat))
        .filter((c) => (q.trim() ? c.name.includes(q.trim()) || c.cat.includes(q.trim()) : true)),
    [allCircles, cat, q],
  )

  const shownPosts = useMemo(
    () =>
      POSTS.filter((p) => {
        if (feedFilter === '穿搭') return p.kind === 'look'
        if (feedFilter === '出售') return p.kind === 'sale'
        if (feedFilter === '关注') return FRIENDS.some((f) => f.name === p.user)
        return true
      }),
    [feedFilter],
  )

  const wornSpecs = useMemo(
    () =>
      tryOnIds
        .map((id) => garments.find((g) => g.id === id))
        .filter((g): g is NonNullable<typeof g> => !!g)
        .map(wearSpec),
    [tryOnIds, garments],
  )

  /**
   * 动态里的衣服有两种来源：二手集市（sh*，别人的闲置）和自己衣橱（g_*，历史数据兜底）。
   * 统一在这里还原成「名字 + spec + 封面」，渲染层就不用管 id 前缀了。
   */
  const feedItem = useCallback(
    (id: string) => {
      const g = garments.find((x) => x.id === id)
      if (g) return { id, name: g.name, spec: g.spec, photo: g.photos[0] as string | undefined }
      const s = SECONDHAND.find((x) => x.id === id)
      if (s) return { id, name: s.name, spec: s.spec, photo: undefined }
      return null
    },
    [garments],
  )

  /**
   * 抄这套 = 把这几件放进试穿清单，先去试穿间上身看看。
   *
   * 不能再直接 setTryOn：试穿清单里是别人的闲置，我没有它们的档案，
   * 塞进 tryOnIds 首页 3D 是穿不上的。走 marketPick 才能和商城、集市共用一套。
   */
  function copyLook(ids: string[]) {
    setMarketPick(ids)
    navigate('/fitting')
  }

  function createCircle() {
    if (!draft.name.trim()) return
    const item: CircleItem = {
      id: `c_${Date.now()}`,
      name: draft.name.trim(),
      kind: draft.kind,
      cat: '我建的',
      tag: '我创建的',
      members: 1,
      hue: 262,
      desc: draft.desc.trim() || '还没有简介',
    }
    setExtra((prev) => [item, ...prev])
    setJoined((prev) => [...prev, item.id])
    setCreateOpen(false)
    setDraft({ name: '', kind: '兴趣', desc: '' })
  }

  function send() {
    if (!typed.trim() || !openConv) return
    const text = typed.trim()
    setMsgs((prev) => ({
      ...prev,
      [openConv.id]: [...(prev[openConv.id] ?? []), { me: true, text }],
    }))
    // 发完这一条，列表里的「最近一条」和时间也该跟着变，不然退出去还显示旧内容
    setConvs((prev) =>
      prev.map((x) => (x.id === openConv.id ? { ...x, last: `我：${text}`, at: '刚刚' } : x)),
    )
    setTyped('')
  }

  /** 点开对话就算读过了：未读清零，红点才会消失 */
  function openChat(c: Conv) {
    setOpenConv(c)
    setTyped('')
    setConvs((prev) => prev.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)))
  }

  const unreadTotal = convs.reduce((n, c) => n + c.unread, 0)

  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-5 pb-2 pt-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight">圈子</h1>
          <p className="mt-0.5 text-[11px] text-faint">
            {tab === 'feed'
              ? '看别人怎么穿，也找同好'
              : tab === 'market'
                ? '能买别人的，也能把自己的挂出来'
                : '和关注的人说话，也能拉个群'}
          </p>
        </div>
        {tab !== 'market' && (
          <button
            onClick={() => (tab === 'chat' ? setGroupOpen(true) : setCreateOpen(true))}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-white shadow-pill active:scale-95"
            aria-label={tab === 'chat' ? '发起群聊' : '创建圈子'}
          >
            <Plus size={17} />
          </button>
        )}
      </header>

      {/* ---- 二级导航 ---- */}
      <div className="px-4">
        <div className="flex gap-1 rounded-[20px] bg-ink/[0.055] p-1.5">
          {(['feed', 'market', 'chat'] as const).map((t) => {
            const on = tab === t
            const n = t === 'chat' ? unreadTotal : 0
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 rounded-[15px] py-2.5 transition-all',
                  on ? 'bg-surface text-ink shadow-card' : 'text-muted',
                )}
              >
                <span className={cn('text-[12.5px] tracking-tight', on && 'font-semibold')}>
                  {TAB_LABEL[t]}
                </span>
                {n > 0 && (
                  <span className="grid h-[15px] min-w-[15px] place-items-center rounded-full bg-danger px-1 text-[9px] font-medium text-white">
                    {n}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* ==================== 集市 ==================== */}
      {/* 双向市场：有档案的（衣橱挂出来的）能试穿，无档案的只能看图。
          加号在集市自己的右下角，所以页头那个 + 在集市页收起。 */}
      {tab === 'market' && <CircleMarket />}

      {tab === 'feed' && (
        <div className="mt-3 flex px-4">
          {/*
           * 二级切换做成小号胶囊，不再和上面「推荐 / 集市 / 消息」那条等宽等高。
           * 原来两层完全同尺寸的分段控件上下叠着，看上去像两个同级导航打架，
           * 用户分不清哪层管什么。缩小 + 左对齐之后，层级一眼能读出来。
           */}
          <div className="flex gap-0.5 rounded-full bg-ink/[0.045] p-0.5">
            {(['moments', 'circles'] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDtab(d)}
                className={cn(
                  'rounded-full px-3.5 py-[5px] text-[11.5px] leading-none transition-all',
                  dtab === d ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted',
                )}
              >
                {d === 'moments' ? '动态' : '发现'}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== 推荐 · 动态 ==================== */}
      {tab === 'feed' && dtab === 'moments' && (
        <div>
          {/* 关注的人 + 发动态 */}
          <div className="no-scrollbar mt-4 flex gap-3 overflow-x-auto px-4 pb-1">
            <button
              onClick={() => setDtab('circles')}
              className="flex w-[52px] shrink-0 flex-col items-center gap-1.5"
            >
              <span className="grid h-[52px] w-[52px] place-items-center rounded-full border-2 border-dashed border-accent/35 text-accent">
                <Plus size={18} />
              </span>
              <span className="text-[9px] text-faint">找同好</span>
            </button>
            {FRIENDS.map((f) => (
              <button
                key={f.name}
                onClick={() => setTab('chat')}
                className="flex w-[52px] shrink-0 flex-col items-center gap-1.5"
              >
                <span
                  className="grid h-[52px] w-[52px] place-items-center rounded-full text-[15px] font-medium text-white ring-2 ring-white"
                  style={{ background: `hsl(${f.hue} 56% 62%)` }}
                >
                  {f.name.slice(0, 1)}
                </span>
                <span className="w-full truncate text-center text-[9px] text-muted">{f.name}</span>
              </button>
            ))}
          </div>

          {/* 内容筛选 */}
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-4">
            {(['全部', '穿搭', '出售', '关注'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFeedFilter(f)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1.5 text-[11px] transition-colors',
                  feedFilter === f
                    ? 'bg-ink font-medium text-white'
                    : 'bg-surface text-muted shadow-card',
                )}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-3 px-4">
            {shownPosts.map((p) => {
              const items = p.ids
                .map((id) => feedItem(id))
                .filter((x): x is NonNullable<ReturnType<typeof feedItem>> => !!x)
              const on = liked.includes(p.id)
              return (
                <article key={p.id} className="rounded-2xl bg-surface p-3.5 shadow-card">
                  <div className="flex items-center gap-2">
                    <span
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[12px] font-medium text-white"
                      style={{ background: `hsl(${p.hue} 56% 62%)` }}
                    >
                      {p.user.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12px] font-medium">{p.user}</span>
                        {p.kind === 'sale' && <Badge tone="mint">出闲置</Badge>}
                      </div>
                      <div className="truncate text-[9.5px] text-faint">
                        在「{p.circle}」· {p.at}
                      </div>
                    </div>
                  </div>

                  <p className="mt-2.5 text-[12px] leading-relaxed text-ink/85">{p.text}</p>

                  <div className="mt-2.5 flex gap-1.5">
                    {items.map((g) => (
                      <div
                        key={g.id}
                        className="flex h-[78px] flex-1 items-center justify-center overflow-hidden rounded-xl bg-studio/70"
                      >
                        {g.photo ? (
                          <img
                            src={g.photo}
                            alt={g.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <GarmentFlat spec={g.spec} size={46} />
                        )}
                      </div>
                    ))}
                  </div>

                  {p.kind === 'sale' && (
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="tabular text-[14px] font-semibold">{money(p.price ?? 0)}</span>
                      <span className="tabular text-[10px] text-faint line-through">
                        {money(p.original ?? 0)}
                      </span>
                      <span className="ml-auto text-[9.5px] text-faint">档案直通</span>
                    </div>
                  )}

                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() =>
                          setLiked((prev) =>
                            on ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                          )
                        }
                        className={cn(
                          'flex items-center gap-1 text-[11px]',
                          on ? 'text-danger' : 'text-faint',
                        )}
                      >
                        <Heart size={13} fill={on ? 'currentColor' : 'none'} />{' '}
                        {p.likes + (on ? 1 : 0)}
                      </button>
                      <span className="flex items-center gap-1 text-[11px] text-faint">
                        <MessageCircle size={13} /> {p.comments}
                      </span>
                    </div>
                    <button
                      onClick={() =>
                        p.kind === 'sale'
                          ? navigate(`/listing/${p.ids[0]}`)
                          : copyLook(p.ids)
                      }
                      className="flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1.5 text-[11px] font-medium text-accent active:scale-95"
                    >
                      {p.kind === 'sale' ? (
                        <>
                          <Store size={11} /> 看橱窗
                        </>
                      ) : (
                        <>
                          <Sparkles size={11} /> 抄这套
                        </>
                      )}
                    </button>
                  </div>
                </article>
              )
            })}
            {shownPosts.length === 0 && (
              <div className="rounded-2xl border border-dashed border-line py-12 text-center text-[11.5px] text-faint">
                这一类还没有动态，换个筛选看看
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 推荐 · 圈子 ==================== */}
      {tab === 'feed' && dtab === 'circles' && (
        <div className="mt-4">
          {/* 我的 3D 形象 */}
          <div className="px-4">
            <div className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card">
              <div className="relative h-[92px] w-[64px] shrink-0 overflow-hidden rounded-xl bg-studio/70">
                <TwinCanvas
                  body={body}
                  garments={wornSpecs}
                  pose="a"
                  zoom={1.35}
                  className="canvas-host absolute inset-0"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium">你的 3D 形象</div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                  发动态时露的是它，穿的就是你现在身上这套。别人点「抄这套」，抄的是你的搭配。
                </p>
                <button
                  onClick={() => navigate('/body')}
                  className="mt-2 rounded-full bg-ink px-3 py-1 text-[10.5px] font-medium text-white active:scale-95"
                >
                  编辑形象
                </button>
              </div>
            </div>
          </div>



          {/* 搜索 */}
          <div className="px-4 pt-3">
            <div className="relative">
              <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜圈子、搜类别（电竞 / 美妆 / 00 后）"
                className={`${inputCls} h-11 rounded-full border-0 pl-10 shadow-card`}
              />
            </div>
          </div>

          {/* 我加入的 */}
          {joinedCircles.length > 0 && (
            <div className="mt-4">
              <div className="px-4 text-[11.5px] font-medium text-muted">
                我加入的 {joinedCircles.length}
              </div>
              <div className="no-scrollbar mt-2 flex gap-2.5 overflow-x-auto px-4 pb-1">
                {joinedCircles.map((c) => (
                  <div
                    key={c.id}
                    className="flex h-[104px] w-[112px] shrink-0 flex-col items-start rounded-2xl bg-surface p-3 text-left shadow-card"
                  >
                    <span
                      className="grid h-9 w-9 place-items-center rounded-xl text-[13px] font-semibold text-white"
                      style={{ background: `hsl(${c.hue} 58% 62%)` }}
                    >
                      {c.name.slice(0, 1)}
                    </span>
                    <span className="mt-2 line-clamp-2 text-[11.5px] font-medium leading-tight">
                      {c.name}
                    </span>
                    <span className="mt-auto text-[9.5px] text-faint">{c.members} 人</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 分类 */}
          <div className="mt-4 flex items-center justify-between px-4">
            <span className="text-[13.5px] font-semibold">发现圈子</span>
            <div className="no-scrollbar flex gap-1.5">
              {CATS.map((k) => (
                <button
                  key={k}
                  onClick={() => setCat(k)}
                  className={cn(
                    'shrink-0 rounded-full px-2.5 py-1 text-[10.5px] transition-colors',
                    cat === k ? 'bg-ink font-medium text-white' : 'bg-surface text-muted shadow-card',
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2.5 px-4">
            {shownCircles.map((c) => {
              const on = joined.includes(c.id)
              return (
                <div key={c.id} className="rounded-2xl bg-surface p-3 shadow-card">
                  <div className="flex items-start gap-2">
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[13px] font-semibold text-white"
                      style={{ background: `hsl(${c.hue} 58% 62%)` }}
                    >
                      {c.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium leading-tight">{c.name}</div>
                      <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-faint">
                        <Users size={9} /> {c.members}
                        <span className="text-line">·</span>
                        {c.cat}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 min-h-[28px] text-[10px] leading-relaxed text-muted">
                    {c.desc}
                  </p>
                  <button
                    onClick={() =>
                      setJoined((prev) => (on ? prev.filter((x) => x !== c.id) : [...prev, c.id]))
                    }
                    className={cn(
                      'mt-2 flex h-7 w-full items-center justify-center gap-1 rounded-full text-[10.5px] font-medium transition-colors active:scale-[0.97]',
                      on ? 'bg-mint-soft text-mint' : 'bg-accent-soft text-accent',
                    )}
                  >
                    {on ? (
                      <>
                        <Check size={11} /> 已加入
                      </>
                    ) : (
                      '加入'
                    )}
                  </button>
                </div>
              )
            })}
          </div>

          {shownCircles.length === 0 && (
            <div className="mx-4 mt-2.5 rounded-2xl border border-dashed border-line py-12 text-center text-[11.5px] text-faint">
              没有匹配的圈子，换个关键词，或者自己建一个
            </div>
          )}

          <button
            onClick={() => setCreateOpen(true)}
            className="mx-4 mt-3 flex w-[calc(100%-32px)] items-center gap-3 rounded-2xl border border-dashed border-line bg-surface/50 px-4 py-3.5 text-left"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Plus size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium">建一个自己的圈子</div>
              <div className="mt-0.5 text-[10px] text-faint">
                比如「早八人穿搭互助」，建好就能拉人、发动态、挂闲置
              </div>
            </div>
          </button>
        </div>
      )}

      {/* ==================== 消息 ==================== */}
      {tab === 'chat' && (
        <div className="mt-4 px-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-[13.5px] font-semibold">最近消息</span>
            <button
              onClick={() => setGroupOpen(true)}
              className="flex items-center gap-1 text-[11px] text-accent"
            >
              <Users size={12} /> 发起群聊
            </button>
          </div>

          <div className="mt-2.5 space-y-2">
            {convs.map((c) => (
              <button
                key={c.id}
                onClick={() => openChat(c)}
                className="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left shadow-card active:scale-[0.99]"
              >
                <span
                  className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-[15px] font-medium text-white"
                  style={{ background: `hsl(${c.hue} 56% 62%)` }}
                >
                  {c.group ? <Users size={17} /> : c.name.slice(0, 1)}
                  {c.unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[9px] font-medium text-white ring-2 ring-surface">
                      {c.unread}
                    </span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-medium">{c.name}</span>
                    {c.group && (
                      <span className="shrink-0 text-[9px] text-faint">{c.members} 人</span>
                    )}
                    <span className="ml-auto shrink-0 text-[9.5px] text-faint">{c.at}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] text-muted">{c.last}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-3 rounded-2xl bg-studio/70 px-4 py-3 text-[10px] leading-relaxed text-muted">
            只能和互相关注的人私聊。想找人说句话，先去「发现」里加入圈子，在动态下聊起来。
          </div>
        </div>
      )}

      {/* ---- 创建圈子 ---- */}
      <Sheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="创建圈子"
        desc="按喜好、年龄、职业或学校聚人。建好后可以发动态、也能挂闲置。"
        footer={
          <Button className="w-full" onClick={createCircle}>
            创建并加入
          </Button>
        }
      >
        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-[11.5px] text-muted">圈子名称</div>
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="比如：早八人穿搭互助"
              className={inputCls}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-muted">类型</div>
            <div className="flex gap-2">
              {(['兴趣', '年龄', '职业', '学校'] as Kind[]).map((k) => (
                <button
                  key={k}
                  onClick={() => setDraft((d) => ({ ...d, kind: k }))}
                  className={cn(
                    'flex-1 rounded-full py-2 text-[12px] transition-colors',
                    draft.kind === k ? 'bg-ink font-medium text-white' : 'bg-studio text-muted',
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-muted">一句话简介</div>
            <input
              value={draft.desc}
              onChange={(e) => setDraft((d) => ({ ...d, desc: e.target.value }))}
              placeholder="这个圈子是干什么的"
              className={inputCls}
            />
          </div>
        </div>
      </Sheet>

      {/* ---- 发起群聊 ---- */}
      <Sheet
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        title="发起群聊"
        desc="从你关注的人里挑，至少两个才能建群。"
        footer={
          <Button
            className="w-full"
            disabled={picked.length < 2}
            onClick={() => {
              setGroupOpen(false)
              setPicked([])
              setTab('chat')
            }}
          >
            {picked.length < 2 ? '再选几个人' : `创建群聊 · ${picked.length} 人`}
          </Button>
        }
      >
        <div className="space-y-2">
          {FRIENDS.map((f) => {
            const on = picked.includes(f.name)
            return (
              <button
                key={f.name}
                onClick={() =>
                  setPicked((prev) =>
                    on ? prev.filter((x) => x !== f.name) : [...prev, f.name],
                  )
                }
                className={cn(
                  'flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors',
                  on ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface',
                )}
              >
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-medium text-white"
                  style={{ background: `hsl(${f.hue} 56% 62%)` }}
                >
                  {f.name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12.5px]">{f.name}</span>
                <span
                  className={cn(
                    'grid h-5 w-5 shrink-0 place-items-center rounded-full border',
                    on ? 'border-accent bg-accent text-white' : 'border-line text-transparent',
                  )}
                >
                  <Check size={11} />
                </span>
              </button>
            )
          })}
        </div>
      </Sheet>

      {/* ---- 聊天 ---- */}
      <Sheet
        open={!!openConv}
        onClose={() => setOpenConv(null)}
        title={openConv?.name ?? ''}
        desc={
          openConv
            ? openConv.group
              ? `${openConv.members} 人 · 群聊`
              : openConv.friend
                ? '互相关注 · 可以私聊'
                : '未关注'
            : undefined
        }
      >
        {openConv && (
          <div>
            <div className="no-scrollbar max-h-[46vh] space-y-2.5 overflow-y-auto pb-1">
              {(msgs[openConv.id] ?? []).map((m, i) => (
                <div key={i} className={cn('flex', m.me ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[76%] rounded-2xl px-3.5 py-2 text-[12px] leading-relaxed',
                      m.me
                        ? 'rounded-br-md bg-ink text-white'
                        : 'rounded-bl-md bg-studio text-ink/88',
                    )}
                  >
                    {m.text}
                  </div>
                </div>
              ))}
              {(msgs[openConv.id] ?? []).length === 0 && (
                <div className="py-10 text-center text-[11.5px] text-faint">
                  还没有消息，说点什么
                </div>
              )}
            </div>

            <div className="mt-3 flex gap-2">
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && send()}
                placeholder="说点什么…"
                className={`${inputCls} h-11 rounded-full`}
              />
              <button
                onClick={send}
                aria-label="发送"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-white active:scale-95"
              >
                <Send size={16} />
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
