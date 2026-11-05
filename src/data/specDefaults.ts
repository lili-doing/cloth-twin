import type { Category, GarmentSpec } from '../types'

/**
 * 建档与转让共用的品类默认参数。
 *
 * 抽出来是因为「新建档案」和「卖一件新的」都要按品类生成初始版型，
 * 两处各写一份的话，改了一个忘另一个，同一件 T 恤在两个入口的胸围会不一样。
 */
export const CATEGORY_DEFAULTS: Record<Category, Partial<GarmentSpec>> = {
  tee: { length: 68, chest: 106, shoulder: 46, sleeve: 22, ease: 8, collar: 'crew' },
  shirt: { length: 74, chest: 108, shoulder: 47, sleeve: 58, ease: 9, collar: 'band' },
  hoodie: { length: 72, chest: 118, shoulder: 50, sleeve: 62, ease: 16, collar: 'hood' },
  sweater: { length: 66, chest: 110, shoulder: 48, sleeve: 58, ease: 12, collar: 'crew' },
  dress: { length: 95, chest: 100, shoulder: 42, sleeve: 12, hem: 150, pleats: 10, ease: 7, collar: 'crew' },
  coat: { length: 88, chest: 120, shoulder: 50, sleeve: 60, ease: 18, collar: 'band' },
  vest: { length: 62, chest: 104, shoulder: 44, sleeve: 0, ease: 8, collar: 'v' },
  pants: { length: 98, waist: 80, hip: 100, ease: 6 },
  skirt: { length: 58, waist: 70, hem: 168, pleats: 14, ease: 4 },
  shorts: { length: 40, waist: 80, hip: 100, ease: 8 },
}

export const BASE_SPEC: GarmentSpec = {
  category: 'tee',
  length: 68,
  chest: 106,
  shoulder: 46,
  sleeve: 22,
  hem: 106,
  waist: 80,
  hip: 100,
  ease: 8,
  collar: 'crew',
  color: '#F2EFE9',
  pattern: 'solid',
  patternScale: 1,
  material: 'cotton',
  pleats: 0,
}

export const SWATCHES = [
  '#F2EFE9', '#D9CBB4', '#8C8578', '#3B5A7A', '#2F5D46',
  '#4A6B8A', '#23211F', '#EDE6D8', '#7A3B2E', '#B8A88A',
]

/** 色板对应的中文名。给用户看 #F2EFE9 是没有意义的，说"米白"才有 */
export const SWATCH_NAME: Record<string, string> = {
  '#F2EFE9': '米白',
  '#D9CBB4': '燕麦',
  '#8C8578': '灰褐',
  '#3B5A7A': '雾蓝',
  '#2F5D46': '墨绿',
  '#4A6B8A': '牛仔蓝',
  '#23211F': '近黑',
  '#EDE6D8': '奶白',
  '#7A3B2E': '砖红',
  '#B8A88A': '卡其',
}

export const colorName = (hex: string) => SWATCH_NAME[hex.toUpperCase()] ?? hex
