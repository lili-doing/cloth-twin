import { useRef, useState } from 'react'
import { Check, ImagePlus, ScanLine, Sparkles, Trash2 } from 'lucide-react'
import { DISPLAY_VIEW_LABEL, type DisplayView, type GarmentSpec } from '../types'
import { GarmentFlat } from './GarmentFlat'
import { cn } from '../lib/utils'

const MAX_MB = 3

/** 档案自己生成的三张图。顺序即展示顺序 */
const GENERATED: DisplayView[] = ['flat', 'onbody', 'detail']

/**
 * 封面选择器。
 *
 * 三个自动生成的视图用不同的视觉语言（矢量平铺 / 3D 渲染 / 参数细节），
 * 一眼能分出来；再留一个上传实拍的口子——买家最信的始终是实拍。
 * 向导第二步和挂牌后的"编辑橱窗"共用同一个组件，避免两处行为不一致。
 */
export function CoverPicker({
  spec,
  cover,
  onChange,
  photo,
  onPhoto,
  compact,
}: {
  spec: GarmentSpec
  cover: DisplayView
  onChange: (v: DisplayView) => void
  photo?: string
  onPhoto: (dataUrl: string | undefined) => void
  compact?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState('')

  const tiles: DisplayView[] = photo ? ['photo', ...GENERATED] : GENERATED

  function pick(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setErr('只支持图片文件')
      return
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setErr(`图片不要超过 ${MAX_MB}MB，压一下再传`)
      return
    }
    setErr('')
    const reader = new FileReader()
    reader.onload = () => {
      onPhoto(String(reader.result))
      onChange('photo')
    }
    reader.readAsDataURL(file)
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((v) => (
          <button
            key={v}
            onClick={() => onChange(v)}
            className={cn(
              'relative flex aspect-[3/4] flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border transition-all',
              cover === v ? 'border-ink bg-surface' : 'border-line bg-paper',
            )}
          >
            {cover === v && (
              <span className="absolute right-1.5 top-1.5 z-10 grid h-4 w-4 place-items-center rounded-full bg-ink text-white">
                <Check size={9} />
              </span>
            )}

            {v === 'flat' && <GarmentFlat spec={spec} size={compact ? 38 : 44} />}
            {v === 'onbody' && <Sparkles size={compact ? 15 : 17} className={cover === v ? 'text-ink' : 'text-faint'} />}
            {v === 'detail' && <ScanLine size={compact ? 15 : 17} className={cover === v ? 'text-ink' : 'text-faint'} />}
            {v === 'photo' && photo && (
              <img src={photo} alt="实拍封面" className="absolute inset-0 h-full w-full object-cover" />
            )}

            {/* 实拍图占满整格，标签压一层底才读得清 */}
            <span
              className={cn(
                'text-[9.5px]',
                v === 'photo' ? 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent pb-1.5 pt-3 text-white' : '',
                cover === v && v !== 'photo' ? 'font-medium' : v !== 'photo' && 'text-muted',
              )}
            >
              {DISPLAY_VIEW_LABEL[v]}
            </span>
          </button>
        ))}
      </div>

      {/* 上传 / 删除实拍 */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <button
          onClick={() => inputRef.current?.click()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-surface py-2 text-[11px] text-muted active:scale-[0.99]"
        >
          <ImagePlus size={12} />
          {photo ? '换一张实拍封面' : '上传实拍封面'}
        </button>
        {photo && (
          <button
            onClick={() => {
              onPhoto(undefined)
              if (cover === 'photo') onChange('flat')
            }}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink/[0.05] text-faint"
            aria-label="删除实拍封面"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {err ? (
        <p className="mt-1.5 text-[9.5px] text-danger">{err}</p>
      ) : (
        <p className="mt-1.5 text-[9.5px] leading-relaxed text-faint">
          实拍图存在本机，不会上传到服务器。用网图或 AI 生成图会被核验驳回。
        </p>
      )}
    </div>
  )
}
