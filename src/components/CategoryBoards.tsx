import { BOARDS, type BoardKey } from '../data/boards'
import { cn } from '../lib/utils'

/**
 * 四个品类板块的线稿图标。
 *
 * 用自绘 SVG 而不是图标库：lucide 里没有"裤子/连衣裙"这种衣物廓形，
 * 硬凑一个抽象的图标，用户得先猜它是什么。四笔线稿反而一眼就认出来。
 */
const GLYPH: Record<BoardKey, string> = {
  top: 'M9 4 H15 L19 6 L17.5 9.5 L15.5 8.5 V20 H8.5 V8.5 L6.5 9.5 L5 6 Z',
  bottom: 'M7 3.5 H17 L16.5 20.5 H13.2 L12 11 L10.8 20.5 H7.5 Z',
  onepiece: 'M9.5 3.5 H14.5 L15.5 8 L19 20.5 H5 L8.5 8 Z',
  outer: 'M9 3.5 H15 L18.5 5.5 L19.5 20.5 H13 V9 H11 V20.5 H4.5 L5.5 5.5 Z',
}

export function BoardGlyph({ board, size = 22 }: { board: BoardKey; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d={GLYPH[board]} />
    </svg>
  )
}

export function CategoryBoards({
  value,
  onChange,
  counts,
  className,
  variant = 'card',
}: {
  value: BoardKey | null
  onChange: (k: BoardKey) => void
  /** 每个板块有几件，显示在标签下方 */
  counts?: Partial<Record<BoardKey, number>>
  className?: string
  /**
   * card：四张大卡，用于"选板块"本身就是主交互的页面（洗护估价、卖新衣）。
   * strip：一行横滑胶囊，用于浏览页（商城）——那里的分类只是过滤条件，
   *        不该比商品本身还占版面。
   */
  variant?: 'card' | 'strip'
}) {
  if (variant === 'strip') {
    return (
      <div className={cn('no-scrollbar flex gap-2 overflow-x-auto', className)}>
        {BOARDS.map((b) => {
          const on = value === b.key
          const n = counts?.[b.key]
          return (
            <button
              key={b.key}
              onClick={() => onChange(b.key)}
              aria-pressed={on}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 transition-all active:scale-[0.97]',
                on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink',
              )}
            >
              <BoardGlyph board={b.key} size={13} />
              <span className="text-[12px] font-medium leading-none">{b.label}</span>
              {n !== undefined && (
                <span
                  className={cn(
                    'tabular text-[10px] leading-none',
                    on ? 'text-accent/70' : 'text-faint',
                  )}
                >
                  {n}
                </span>
              )}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div className={cn('grid grid-cols-4 gap-2', className)}>
      {BOARDS.map((b) => {
        const on = value === b.key
        const n = counts?.[b.key]
        return (
          <button
            key={b.key}
            onClick={() => onChange(b.key)}
            aria-pressed={on}
            className={cn(
              'flex flex-col items-center gap-1 rounded-2xl px-1 py-3 transition-all active:scale-[0.97]',
              on ? 'bg-ink text-white shadow-pill' : 'bg-surface text-ink shadow-card',
            )}
          >
            <BoardGlyph board={b.key} />
            <span className="text-[11.5px] font-medium leading-none">{b.label}</span>
            <span className={cn('text-[9px] leading-none', on ? 'text-white/50' : 'text-faint')}>
              {/* 有数量就报件数；没有数量时报品类数——直接拿第一个品类当副标题会误导，
                  比如"上衣"下面写"T 恤"，但上衣其实还有衬衫、卫衣、毛衣 */}
              {n === undefined ? `${b.categories.length} 个品类` : `${n} 件`}
            </span>
          </button>
        )
      })}
    </div>
  )
}
