import type { Category } from '../types'
import { layerOf } from '../types'

/**
 * 商城、洗护、卖一手共用的四个品类板块。
 *
 * 为什么是四个而不是十个品类：用户找衣服时先想"我要找件上衣"，
 * 不会先想"我要找件马甲"。四个板块就是人的第一层分类直觉，
 * 十个品类留给第二层（选完板块再细分）。
 */
export type BoardKey = 'top' | 'bottom' | 'onepiece' | 'outer'

export interface Board {
  key: BoardKey
  label: string
  desc: string
  categories: Category[]
}

export const BOARDS: Board[] = [
  { key: 'top', label: '上衣', desc: 'T 恤 · 衬衫 · 卫衣 · 毛衣 · 马甲', categories: ['tee', 'shirt', 'hoodie', 'sweater', 'vest'] },
  { key: 'bottom', label: '下装', desc: '长裤 · 半裙 · 短裤', categories: ['pants', 'skirt', 'shorts'] },
  { key: 'onepiece', label: '连衣裙', desc: '连身款', categories: ['dress'] },
  { key: 'outer', label: '外套', desc: '大衣 · 风衣 · 夹克', categories: ['coat'] },
]

export const BOARD_LABEL: Record<BoardKey, string> = {
  top: '上衣',
  bottom: '下装',
  onepiece: '连衣裙',
  outer: '外套',
}

/** 品类 → 板块。直接复用穿着层级，两个概念在这里是同一件事 */
export const boardOf = (c: Category): BoardKey => layerOf(c) as BoardKey

export const boardCategories = (k: BoardKey): Category[] =>
  BOARDS.find((b) => b.key === k)?.categories ?? []

export const inBoard = (c: Category, k: BoardKey) => boardOf(c) === k
