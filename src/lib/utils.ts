import { clsx, type ClassValue } from 'clsx'
import type { BodyParams, GarmentSpec } from '../types'

export const cn = (...args: ClassValue[]) => clsx(args)

export const uid = (prefix = 'id') =>
  `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * 衣长落点：根据衣长(cm)与用户身高，换算这件衣服穿在身体的哪个位置。
 * 比例基准与 three/skeleton.ts 的 landmark 一致（肩 0.815H / 腰 0.615H /
 * 裆 0.47H / 膝 0.26H / 踝 0.042H），clamp 范围与 three/garment.ts 相同，
 * 保证 UI 描述和 3D 实际渲染位置一致。
 */
export function hemLandmark(spec: GarmentSpec, body: BodyParams): string {
  const H = body.height / 100
  const L = spec.length / 100
  const ankle = 0.042 * H
  const knee = 0.26 * H
  const crotch = 0.47 * H
  const hip = crotch + 0.062 * H
  const waist = crotch + 0.145 * H
  const chest = crotch + 0.255 * H
  const shoulder = crotch + 0.345 * H
  const cat = spec.category

  if (cat === 'pants' || cat === 'shorts' || cat === 'skirt') {
    const floor =
      cat === 'shorts' ? crotch + 0.1 * H : cat === 'skirt' ? knee - 0.05 * H : ankle - 0.02 * H
    const ceil = cat === 'shorts' ? knee + 0.06 * H : cat === 'skirt' ? waist - 0.12 * H : knee
    const y = clamp(waist - L, floor, ceil)
    if (cat === 'skirt') {
      if (y > crotch + 0.05 * H) return '大腿中部 · 超短裙'
      if (y > knee + 0.05 * H) return '膝上'
      if (y > knee - 0.03 * H) return '及膝'
      if (y > ankle + 0.12 * H) return '小腿中部'
      return '脚踝上方 · 长裙'
    }
    if (y > crotch + 0.12 * H) return '大腿根 · 超短裤'
    if (y > knee + 0.06 * H) return '大腿中部'
    if (y > knee - 0.02 * H) return '及膝'
    if (y > ankle + 0.1 * H) return '小腿下部 · 九分'
    return '脚踝上方 · 全长'
  }

  // 上装/连衣裙：衣长从肩点向下量。
  // 大衣的下限要放到膝下——和 garment.ts 的 hemFromLength 同一口径，
  // 否则界面写"长款"，穿上却截在大腿中段。
  const floor =
    cat === 'dress' ? ankle + 0.06 * H : cat === 'coat' ? knee - 0.07 * H : crotch - 0.14 * H
  const ceil = shoulder - 0.12 * H
  const y = clamp(shoulder - L, floor, ceil)
  if (cat === 'dress') {
    if (y > waist) return '腰线上方 · 超短款'
    if (y > crotch + 0.06 * H) return '大腿上部'
    if (y > knee + 0.06 * H) return '膝上'
    if (y > knee - 0.03 * H) return '及膝'
    if (y > ankle + 0.12 * H) return '小腿中部'
    return '脚踝上方 · 长裙'
  }
  if (y > chest + 0.02 * H) return '肋下 · 短款'
  if (y > waist - 0.01 * H) return '盖过腰线'
  if (y > hip - 0.02 * H) return '胯部'
  if (y > crotch - 0.04 * H) return '臀下 · 长款'
  if (y > knee) return '大腿'
  return '膝盖附近 · 风衣级长款'
}

export const money = (v: number) =>
  `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: v % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 })}`

export const shortDate = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export const dateTime = (iso: string) => {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 同一自然日（本地时区）。用于「今天已经穿过这件了」的判断 */
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export const daysAgo = (iso: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))

export function hexToHsl(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let hue = 0
  if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) hue = ((b - r) / d + 2) / 6
  else hue = ((r - g) / d + 4) / 6
  return [hue * 360, s, l]
}

export const isNeutral = (hex: string) => {
  const [, s, l] = hexToHsl(hex)
  return s < 0.16 || l < 0.14 || l > 0.88
}

export function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}
