import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Send, Sparkles, X } from 'lucide-react'
import { cn } from '../lib/utils'

/**
 * 首页右下角的 AI 小人「小衣」。
 *
 * 为什么放在这儿：人物居中、左右两条栏各占一边之后，右下角是一块空场。
 * 与其空着，不如放一个能说话的角色——它同时承担两个职责：
 *   1. 把「搭配分 / 合身」这些数字翻译成人话，比一个冷冰冰的角标亲切；
 *   2. 洗护、二手这些业务入口散在各个一级页里，这里给一个能问的出口。
 *
 * 形象是手绘 SVG 的 Q 版小朋友，不引外部图片：整个应用只有 3D 人物用位图，
 * 插画走矢量既不会拖慢首屏，也不会在 2x/3x 屏上糊。
 */

export interface BuddyContext {
  score: number | null
  fitLabel: string | null
  wornCount: number
  wornNames: string[]
  needCare: number
  recScore: number | null
}

interface Msg {
  id: number
  from: 'me' | 'buddy'
  text: string
}

let msgId = 0

export function AiBuddy({ context }: { context: BuddyContext }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [typing, setTyping] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setHost(document.querySelector('.app-frame') as HTMLElement | null)
  }, [])

  /* 打开时给一句开场，别让对话窗空着 */
  useEffect(() => {
    if (!open || msgs.length) return
    setMsgs([{ id: ++msgId, from: 'buddy', text: greeting(context) }])
    // 只在首次打开时补开场白
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, typing])

  function send(text: string) {
    const t = text.trim()
    if (!t) return
    setMsgs((m) => [...m, { id: ++msgId, from: 'me', text: t }])
    setDraft('')
    setTyping(true)
    const answer = reply(t, context)
    window.setTimeout(() => {
      setTyping(false)
      setMsgs((m) => [...m, { id: ++msgId, from: 'buddy', text: answer }])
    }, 520)
  }

  const bubble = hintOf(context)

  return (
    <>
      {/* ---- 站在右下角的小人 ---- */}
      <button
        onClick={() => setOpen(true)}
        aria-label="和小衣聊两句"
        className="absolute bottom-[64px] right-2 z-20 flex flex-col items-center active:scale-95"
      >
        <span className="mb-1 max-w-[108px] rounded-2xl rounded-br-md bg-white/92 px-2 py-1 text-center text-[9px] leading-[1.35] text-ink shadow-card backdrop-blur-md">
          {bubble}
        </span>
        <ChibiKid className="h-[84px] w-[66px] drop-shadow-[0_6px_10px_rgba(23,21,31,0.14)]" />
      </button>

      {/* ---- 对话面板 ---- */}
      {open &&
        host &&
        createPortal(
          <div className="absolute inset-0 z-50 flex flex-col justify-end">
            <div
              className="absolute inset-0 bg-ink/28 backdrop-blur-[2px]"
              onClick={() => setOpen(false)}
            />
            <div className="relative mx-3 mb-3 flex max-h-[68%] flex-col overflow-hidden rounded-[26px] bg-surface shadow-float">
              {/* 头部 */}
              <div className="flex shrink-0 items-center gap-2 border-b border-line/70 px-3.5 py-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-soft">
                  <ChibiKid className="h-6 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold tracking-tight">小衣</p>
                  <p className="text-[9.5px] text-mint">在线 · 看搭配、提醒洗护</p>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="关闭"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-paper text-muted"
                >
                  <X size={14} />
                </button>
              </div>

              {/* 消息 */}
              <div ref={scroller} className="no-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto px-3.5 py-3">
                {msgs.map((m) => (
                  <div
                    key={m.id}
                    className={cn('flex', m.from === 'me' ? 'justify-end' : 'justify-start')}
                  >
                    <p
                      className={cn(
                        'max-w-[78%] rounded-2xl px-2.5 py-1.5 text-[11.5px] leading-relaxed',
                        m.from === 'me'
                          ? 'rounded-br-md bg-ink text-white'
                          : 'rounded-bl-md bg-paper text-ink',
                      )}
                    >
                      {m.text}
                    </p>
                  </div>
                ))}
                {typing && (
                  <div className="flex justify-start">
                    <span className="rounded-2xl rounded-bl-md bg-paper px-3 py-2 text-[11px] text-faint">
                      正在想…
                    </span>
                  </div>
                )}
              </div>

              {/* 快捷问 */}
              <div className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-3.5 pb-2">
                {['这套怎么样', '有衣服要洗吗', '换一套', '怎么卖闲置'].map((q) => (
                  <button
                    key={q}
                    onClick={() => send(q)}
                    className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-medium text-accent active:scale-95"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* 输入 */}
              <div className="flex shrink-0 items-center gap-1.5 border-t border-line/70 px-3 py-2.5">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') send(draft)
                  }}
                  placeholder="问小衣点什么…"
                  className="h-9 min-w-0 flex-1 rounded-full bg-paper px-3.5 text-[12px] outline-none placeholder:text-faint"
                />
                <button
                  onClick={() => send(draft)}
                  aria-label="发送"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-white active:scale-95"
                >
                  <Send size={14} />
                </button>
              </div>
            </div>
          </div>,
          host,
        )}
    </>
  )
}

/* ------------------------------------------------------------------ */

/** 气泡里的一句话：优先说搭配分，其次提醒洗护 */
function hintOf(c: BuddyContext) {
  if (!c.wornCount) return '身上还没穿搭配，挑两件试试？'
  if (c.score != null) {
    if (c.score >= 86) return `这套 ${c.score} 分，很稳`
    if (c.score >= 72) return `这套 ${c.score} 分，还行`
    return `这套 ${c.score} 分，有点打架`
  }
  if (c.needCare > 0) return `${c.needCare} 件该洗了`
  return '点我聊两句'
}

function greeting(c: BuddyContext) {
  if (!c.wornCount) return '你好，我是小衣。从左栏挑一件上衣、一件下装，我帮你看合不合适。'
  const base = c.score != null ? `这套 ${c.score} 分` : '这身搭配'
  const tail = c.needCare > 0 ? `另外有 ${c.needCare} 件该洗了。` : ''
  return `${base}${c.fitLabel ? `，${c.fitLabel}` : ''}。${tail}想换风格可以点右边「换一套」。`
}

/** 关键词命中就给具体答案，命中不了就老实说不会——比编一段像样的废话好 */
function reply(q: string, c: BuddyContext): string {
  if (/洗|护理|脏|干净/.test(q)) {
    return c.needCare > 0
      ? `有 ${c.needCare} 件该洗了。去「衣橱 → 洗护服务」，挑一件能直接估价，师傅上门取件。`
      : '衣服都挺干净的，暂时不用洗。健康分低于 80 的我会记着提醒你。'
  }
  if (/换|推荐|别的|风格/.test(q)) {
    return '点右边卡片下面那个「换一套」就行，我会从你衣橱里再配一套，分数不合适就再换。'
  }
  if (/分|怎么样|好看|评价|搭不搭/.test(q)) {
    if (!c.wornCount) return '身上还没穿东西，先从左栏挑一件上衣。'
    if (c.score == null) return '还缺一件下装，配齐了我才能给分。'
    const verdict = c.score >= 86 ? '可以直接穿出门。' : c.score >= 72 ? '换条下装可能会更好。' : '颜色有点撞，建议换一件。'
    return `这套 ${c.score} 分${c.fitLabel ? `，${c.fitLabel}` : ''}。${verdict}`
  }
  if (/卖|闲置|二手|出手/.test(q)) {
    return '去「商城 → 卖」，衣橱里的衣服能直接带出档案和成色，不用重拍。也可以走「商城 → 二手集市」看别人在卖什么价。'
  }
  if (/你|谁|名字|是什么/.test(q)) {
    return '我是小衣，住在这个角落。帮你看搭配分、提醒该洗的衣服，也能带你去各个板块。'
  }
  return '这个我还没学会。你可以问我「这套怎么样」「有衣服要洗吗」，或者让我「换一套」。'
}

/**
 * Q 版小朋友。
 *
 * 手绘路径，没有外部资源。比例按 chibi 来：头几乎和身子一样宽，
 * 眼睛占脸的三分之一——这两个比例是「可爱」的主要来源，别改小。
 */
function ChibiKid({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 128" className={className} aria-hidden="true">
      {/* 地面影子 */}
      <ellipse cx="50" cy="121" rx="23" ry="4.2" fill="#17151F" opacity="0.10" />

      {/* 腿 */}
      <rect x="39" y="96" width="9" height="20" rx="4.5" fill="#F6DAC4" />
      <rect x="52" y="96" width="9" height="20" rx="4.5" fill="#F6DAC4" />
      {/* 鞋 */}
      <ellipse cx="43" cy="117" rx="8" ry="4.6" fill="#6C5CE7" />
      <ellipse cx="57" cy="117" rx="8" ry="4.6" fill="#6C5CE7" />

      {/* 手臂（在身体后面） */}
      <rect x="26" y="72" width="10" height="26" rx="5" fill="#8578EE" />
      <rect x="64" y="72" width="10" height="26" rx="5" fill="#8578EE" />
      <circle cx="31" cy="100" r="5" fill="#F6DAC4" />
      <circle cx="69" cy="100" r="5" fill="#F6DAC4" />

      {/* 身体：一件小卫衣 */}
      <path
        d="M33 74 Q33 66 41 64 H59 Q67 66 67 74 V96 Q67 101 61 101 H39 Q33 101 33 96 Z"
        fill="#8B7BF0"
      />
      {/* 卫衣口袋 */}
      <path d="M42 88 H58 V96 Q58 98 55 98 H45 Q42 98 42 96 Z" fill="#7A69E8" />
      {/* 胸口小徽章，暗示它是 AI */}
      <circle cx="50" cy="74" r="4.4" fill="#FFFFFF" opacity="0.9" />
      <path
        d="M50 71.6 L50.9 73.4 L52.8 74.2 L50.9 75 L50 76.8 L49.1 75 L47.2 74.2 L49.1 73.4 Z"
        fill="#6C5CE7"
      />

      {/* 脖子 */}
      <rect x="45" y="55" width="10" height="12" rx="4" fill="#EFCDB4" />

      {/* 头发（底） */}
      <circle cx="50" cy="34" r="27" fill="#3B3352" />
      {/* 脸 */}
      <circle cx="50" cy="38" r="23.5" fill="#F9E1CC" />
      {/* 刘海 */}
      <path
        d="M27 34 Q27 13 50 13 Q73 13 73 34 Q68 25 60 27 Q55 21 50 25 Q45 20 40 27 Q32 25 27 34 Z"
        fill="#3B3352"
      />

      {/* 眼睛 */}
      <ellipse cx="41" cy="40" rx="3.8" ry="4.7" fill="#2C2740" />
      <ellipse cx="59" cy="40" rx="3.8" ry="4.7" fill="#2C2740" />
      <circle cx="42.4" cy="38.2" r="1.4" fill="#FFFFFF" />
      <circle cx="60.4" cy="38.2" r="1.4" fill="#FFFFFF" />
      {/* 腮红 */}
      <ellipse cx="32.5" cy="47" rx="4.4" ry="2.7" fill="#F0958F" opacity="0.42" />
      <ellipse cx="67.5" cy="47" rx="4.4" ry="2.7" fill="#F0958F" opacity="0.42" />
      {/* 嘴 */}
      <path
        d="M46 48 Q50 51.6 54 48"
        stroke="#B0715E"
        strokeWidth="1.7"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

export { ChibiKid }
