/**
 * 自由发布的闲置：没有数字档案，也不能试穿。
 *
 * 集市之所以要单独养这批数据，是因为「衣服」和「别的东西」在 ClothTwin 里
 * 走的是两条路：衣服必须先在衣橱建档，挂出来才有版型、穿着次数、健康分，
 * 买家能直接上身试；而书、鞋、帽子这些没法定参数化建模，只能拍照挂图。
 *
 * 两条路的卡片长得不一样，买家一眼就能分清「这个能试」和「这个只能看」，
 * 所以数据也从源头分开，不硬塞进 SecondhandItem。
 */
export interface FreeListing {
  id: string
  title: string
  price: number
  originalPrice?: number
  /** 展示归类：帽子单列，其余杂货进「其他」 */
  kind: 'hat' | 'other'
  /** 没有实拍时的占位图形 */
  glyph: string
  /** 占位底色（沿用白紫体系，不引入新色相） */
  tone: string
  desc: string
  seller: string
  city: string
  wants: number
  at: string
}

export const FREE_LISTINGS: FreeListing[] = [
  {
    id: 'f1',
    title: 'Nike 棒球帽 藏青',
    price: 45,
    originalPrice: 199,
    kind: 'hat',
    glyph: '🧢',
    tone: '#EFEDFE',
    desc: '戴过五六次，帽檐没有变形，可调节后扣。',
    seller: '林小满',
    city: '本校 · 3 号楼',
    wants: 8,
    at: '2 小时前',
  },
  {
    id: 'f2',
    title: '米色渔夫帽 纯棉',
    price: 28,
    kind: 'hat',
    glyph: '👒',
    tone: '#F3F0FF',
    desc: '买错尺码，头围 56 以内合适，吊牌还在。',
    seller: '阿泽',
    city: '本校 · 图书馆',
    wants: 5,
    at: '5 小时前',
  },
  {
    id: 'f3',
    title: '帆布托特包 大容量',
    price: 39,
    originalPrice: 129,
    kind: 'other',
    glyph: '👜',
    tone: '#EDEBFA',
    desc: '装得下 15 寸电脑，内袋完好，背带无磨损。',
    seller: '周周',
    city: '本校 · 南门',
    wants: 12,
    at: '昨天',
  },
  {
    id: 'f4',
    title: '亚瑟士跑鞋 42 码',
    price: 180,
    originalPrice: 699,
    kind: 'other',
    glyph: '👟',
    tone: '#F1EEFE',
    desc: '跑了大概 100 公里，鞋底纹路还深，鞋垫换过新的。',
    seller: '老陈',
    city: '本校 · 体育馆',
    wants: 21,
    at: '昨天',
  },
  {
    id: 'f5',
    title: '桌面台灯 三档调光',
    price: 55,
    kind: 'other',
    glyph: '💡',
    tone: '#F5F2FF',
    desc: '毕业出，灯管无闪烁，USB 供电。',
    seller: '毕业季',
    city: '本校 · 6 号楼',
    wants: 9,
    at: '2 天前',
  },
  {
    id: 'f6',
    title: '羊毛围巾 格纹',
    price: 68,
    originalPrice: 260,
    kind: 'other',
    glyph: '🧣',
    tone: '#EEECFB',
    desc: '冬天买的，起球很少，已干洗过一次。',
    seller: '小鹿',
    city: '本校 · 东门',
    wants: 6,
    at: '3 天前',
  },
  {
    id: 'f7',
    title: '针织毛线帽 燕麦色',
    price: 22,
    kind: 'hat',
    glyph: '🧶',
    tone: '#F1EEFE',
    desc: '室友送的，我头大戴不了，全新没出过门。',
    seller: '阿泽',
    city: '本校 · 图书馆',
    wants: 4,
    at: '3 天前',
  },
  {
    id: 'f8',
    title: '复古金属框墨镜',
    price: 32,
    originalPrice: 158,
    kind: 'other',
    glyph: '🕶️',
    tone: '#EDEBFA',
    desc: '拍照用过两次，镜片无划痕，带原装盒。',
    seller: '周周',
    city: '本校 · 南门',
    wants: 7,
    at: '4 天前',
  },
]
