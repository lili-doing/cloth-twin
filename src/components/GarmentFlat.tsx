import { useId } from 'react'
import type { GarmentSpec } from '../types'
import { cn } from '../lib/utils'

function shade(hex: string, amount: number) {
  const h = hex.replace('#', '')
  const r = Math.min(255, Math.round(parseInt(h.slice(0, 2), 16) * amount))
  const g = Math.min(255, Math.round(parseInt(h.slice(2, 4), 16) * amount))
  const b = Math.min(255, Math.round(parseInt(h.slice(4, 6), 16) * amount))
  return `rgb(${r},${g},${b})`
}

const SILHOUETTE: Record<string, string> = {
  tee: 'M44 16 Q60 27 76 16 L90 21 L109 47 L97 57 L85 45 L85 123 Q60 129 35 123 L35 45 L23 57 L11 47 L30 21 Z',
  shirt:
    'M44 16 L53 29 L60 20 L67 29 L76 16 L90 21 L109 47 L97 57 L85 45 L85 123 Q60 129 35 123 L35 45 L23 57 L11 47 L30 21 Z',
  hoodie:
    'M38 12 Q60 26 82 12 L97 19 L112 50 L99 60 L88 47 L88 124 Q60 131 32 124 L32 47 L21 60 L8 50 L23 19 Z',
  // 毛衣与卫衣同廓形，只是没有帽子——帽檐叠加层只对 hoodie 绘制
  sweater:
    'M38 12 Q60 26 82 12 L97 19 L112 50 L99 60 L88 47 L88 124 Q60 131 32 124 L32 47 L21 60 L8 50 L23 19 Z',
  dress:
    'M42 16 Q60 26 78 16 L90 20 L105 43 L93 52 L85 44 L80 66 L102 128 Q60 137 18 128 L40 66 L35 44 L27 52 L15 43 L30 20 Z',
  coat:
    'M42 14 L60 23 L78 14 L96 20 L115 50 L101 60 L90 48 L90 126 Q60 133 30 126 L30 48 L19 60 L5 50 L24 20 Z',
  vest:
    'M46 18 Q60 30 74 18 L86 24 L101 47 L90 55 L84 47 L84 120 Q60 127 36 120 L36 47 L30 55 L19 47 L34 24 Z',
  pants: 'M36 14 L84 14 L89 126 L66 126 L60 60 L54 126 L31 126 Z',
  shorts: 'M36 14 L84 14 L90 76 L63 76 L60 42 L57 76 L30 76 Z',
  skirt: 'M39 16 L81 16 L97 122 Q60 132 23 122 Z',
}

export function GarmentFlat({
  spec,
  photo,
  className,
  size = 120,
  fit = 'contain',
}: {
  spec: GarmentSpec
  /**
   * 实拍图。传了就显示照片，没传回退到矢量轮廓。
   *
   * 矢量轮廓是给「没有照片」的场景兜底的（比如用户刚建档还没上传），
   * 但它只是几个几何色块，放在商品卡里一眼就能看出是占位图。
   * 有实拍图就用实拍图，这是买家判断成色和版型的唯一依据。
   */
  photo?: string | null
  className?: string
  size?: number
  /** contain 保留完整轮廓；cover 裁切填满（商品卡图片区用这个） */
  fit?: 'contain' | 'cover'
}) {
  const raw = useId()
  const pid = `p${raw.replace(/[:]/g, '')}`
  const base = spec.color
  const dark = shade(base, 0.78)
  const light = shade(base, 1.14)
  const d = SILHOUETTE[spec.category] ?? SILHOUETTE.tee

  const h = Math.round((size * 140) / 120)

  if (photo) {
    return (
      <img
        src={photo}
        alt=""
        draggable={false}
        className={cn(
          'select-none',
          fit === 'cover' ? 'object-cover' : 'object-contain',
          className,
        )}
        style={{ width: size, height: h }}
      />
    )
  }

  return (
    <svg
      viewBox="0 0 120 140"
      width={size}
      height={(size * 140) / 120}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={`${spec.category} ${spec.color}`}
    >
      <defs>
        <pattern id={pid} width="10" height="10" patternUnits="userSpaceOnUse">
          <rect width="10" height="10" fill={base} />
          {spec.pattern === 'stripe' && <rect x="0" y="0" width="10" height="5" fill={dark} />}
          {spec.pattern === 'check' && (
            <>
              <rect x="0" y="0" width="10" height="5" fill={dark} opacity="0.75" />
              <rect x="0" y="0" width="5" height="10" fill={dark} opacity="0.45" />
            </>
          )}
          {spec.pattern === 'denim' && (
            <>
              <line x1="0" y1="10" x2="10" y2="0" stroke={light} strokeWidth="1.6" opacity="0.55" />
              <line x1="-2" y1="8" x2="8" y2="-2" stroke={light} strokeWidth="1.6" opacity="0.55" />
            </>
          )}
          {spec.pattern === 'knit' && (
            <>
              <rect x="1" y="0" width="1.6" height="10" fill={dark} opacity="0.8" />
              <rect x="6" y="0" width="1.6" height="10" fill={light} opacity="0.5" />
            </>
          )}
          {spec.pattern === 'dot' && <circle cx="5" cy="5" r="1.6" fill={light} opacity="0.9" />}
          {spec.pattern === 'floral' && (
            <>
              <circle cx="3" cy="3" r="0.9" fill="#D98C8C" />
              <circle cx="7" cy="3" r="0.9" fill="#7FA87A" />
              <circle cx="5" cy="5" r="0.9" fill="#E8C468" />
              <circle cx="3" cy="7" r="0.9" fill="#B07FA8" />
              <circle cx="7" cy="7" r="0.9" fill="#C97B5A" />
            </>
          )}
        </pattern>
      </defs>

      <path d={d} fill={`url(#${pid})`} stroke="rgba(22,19,15,0.16)" strokeWidth="0.8" />

      {spec.category === 'shirt' && (
        <>
          <line x1="60" y1="30" x2="60" y2="122" stroke="rgba(22,19,15,0.16)" strokeWidth="0.7" />
          <path d="M44 16 L53 29 L60 20 L67 29 L76 16" fill="none" stroke="rgba(22,19,15,0.2)" strokeWidth="0.7" />
        </>
      )}
      {spec.category === 'hoodie' && (
        <>
          <path d="M40 14 Q60 4 80 14" fill="none" stroke="rgba(22,19,15,0.22)" strokeWidth="1.1" />
          <line x1="52" y1="30" x2="52" y2="48" stroke="rgba(22,19,15,0.18)" strokeWidth="0.7" />
          <line x1="68" y1="30" x2="68" y2="48" stroke="rgba(22,19,15,0.18)" strokeWidth="0.7" />
        </>
      )}
      {spec.category === 'pants' && (
        <>
          <line x1="36" y1="22" x2="84" y2="22" stroke="rgba(22,19,15,0.18)" strokeWidth="0.7" />
          <line x1="60" y1="22" x2="60" y2="60" stroke="rgba(22,19,15,0.14)" strokeWidth="0.7" />
        </>
      )}
      {spec.category === 'skirt' &&
        Array.from({ length: 7 }).map((_, i) => {
          const t = i / 6
          return (
            <line
              key={i}
              x1={39 + t * 42}
              y1={18}
              x2={23 + t * 74}
              y2={124}
              stroke="rgba(22,19,15,0.13)"
              strokeWidth="0.7"
            />
          )
        })}
      {spec.category === 'tee' && (
        <path d="M44 16 Q60 27 76 16" fill="none" stroke="rgba(22,19,15,0.18)" strokeWidth="1.4" />
      )}
      {spec.category === 'dress' && (
        <>
          <path d="M42 16 Q60 26 78 16" fill="none" stroke="rgba(22,19,15,0.18)" strokeWidth="1.2" />
          <line x1="40" y1="66" x2="80" y2="66" stroke="rgba(22,19,15,0.2)" strokeWidth="0.9" />
          {Array.from({ length: 5 }).map((_, i) => {
            const t = i / 4
            return (
              <line
                key={i}
                x1={44 + t * 32}
                y1={68}
                x2={26 + t * 68}
                y2={128}
                stroke="rgba(22,19,15,0.12)"
                strokeWidth="0.7"
              />
            )
          })}
        </>
      )}
      {spec.category === 'coat' && (
        <>
          <path d="M42 14 L60 23 L78 14" fill="none" stroke="rgba(22,19,15,0.2)" strokeWidth="0.9" />
          <line x1="55" y1="30" x2="55" y2="126" stroke="rgba(22,19,15,0.16)" strokeWidth="0.7" />
          <line x1="65" y1="30" x2="65" y2="126" stroke="rgba(22,19,15,0.16)" strokeWidth="0.7" />
        </>
      )}
      {spec.category === 'vest' && (
        <>
          <path d="M46 18 L60 34 L74 18" fill="none" stroke="rgba(22,19,15,0.2)" strokeWidth="0.9" />
          <line x1="60" y1="36" x2="60" y2="120" stroke="rgba(22,19,15,0.16)" strokeWidth="0.7" />
        </>
      )}
      {spec.category === 'shorts' && (
        <>
          <line x1="36" y1="22" x2="84" y2="22" stroke="rgba(22,19,15,0.18)" strokeWidth="0.7" />
          <line x1="60" y1="22" x2="60" y2="40" stroke="rgba(22,19,15,0.14)" strokeWidth="0.7" />
        </>
      )}
    </svg>
  )
}
