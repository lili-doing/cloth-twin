import type { GarmentSpec } from '../types'

/**
 * 一手品牌目录。
 *
 * 从 Shop.tsx 抽出来，是因为商品橱窗（/listing/:id）也要展示一手商品——
 * 二手和一手共用同一套展示界面，只是"能不能改展示图"不一样。
 */

export interface Product {
  id: string
  name: string
  brand: string
  price: number
  spec: GarmentSpec
  tag: string
  /** 品牌官方卖点，一手商品没有卖家自己写的 headline */
  blurb: string
}

const base: GarmentSpec = {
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

export const CATALOG: Product[] = [
  {
    id: 'p1',
    name: '重磅纯棉圆领 T 恤',
    brand: 'Uniqlo U',
    price: 99,
    spec: { ...base, color: '#F2EFE9' },
    tag: '基础款',
    blurb: '290g 重磅棉，洗后不易变形',
  },
  {
    id: 'p2',
    name: '牛津纺条纹衬衫',
    brand: 'MUJI',
    price: 249,
    spec: { ...base, category: 'shirt', color: '#3B5A7A', pattern: 'stripe', collar: 'band', length: 74, sleeve: 58 },
    tag: '通勤',
    blurb: '水洗牛津纺，越穿越软',
  },
  {
    id: 'p3',
    name: '燕麦色落肩卫衣',
    brand: 'Champion',
    price: 399,
    spec: { ...base, category: 'hoodie', color: '#D9CBB4', collar: 'hood', ease: 16, length: 72, sleeve: 62, material: 'blend' },
    tag: '休闲',
    blurb: '落肩宽松版型，内里加绒',
  },
  {
    id: 'p4',
    name: '灰调格纹羊毛半裙',
    brand: 'Massimo Dutti',
    price: 590,
    spec: { ...base, category: 'skirt', color: '#8C8578', pattern: 'check', material: 'wool', length: 58, waist: 70, hem: 168, pleats: 14 },
    tag: '秋冬',
    blurb: '意大利羊毛混纺，14 道褶',
  },
  {
    id: 'p5',
    name: '原色直筒牛仔裤',
    brand: 'Levi’s 501',
    price: 899,
    spec: { ...base, category: 'pants', color: '#4A6B8A', pattern: 'denim', material: 'denim', length: 102, waist: 80, hip: 102 },
    tag: '经典',
    blurb: '原色赤耳丹宁，可养出自然褪色',
  },
  {
    id: 'p6',
    name: '墨绿细针针织上衣',
    brand: 'COS',
    price: 450,
    spec: { ...base, category: 'sweater', color: '#2F5D46', pattern: 'knit', material: 'wool', length: 62, chest: 96, sleeve: 56, ease: 4 },
    tag: '针织',
    blurb: '14 针细密织法，贴身不扎',
  },
  {
    id: 'p7',
    name: '碎花雪纺连衣裙',
    brand: '& Other Stories',
    price: 690,
    spec: { ...base, category: 'dress', color: '#7A3B2E', pattern: 'dot', material: 'silk', length: 112, hem: 168, sleeve: 18, pleats: 12, ease: 6 },
    tag: '夏日',
    blurb: '真丝雪纺，内衬不透，垂坠感好',
  },
  {
    id: 'p8',
    name: '黑色针织连身裙',
    brand: 'Uniqlo',
    price: 299,
    spec: { ...base, category: 'dress', color: '#23211F', pattern: 'knit', material: 'blend', length: 100, hem: 120, sleeve: 56, pleats: 0, ease: 4 },
    tag: '通勤',
    blurb: '一条到底，配外套就能出门',
  },
  {
    id: 'p9',
    name: '卡其色长款风衣',
    brand: 'ZARA',
    price: 799,
    spec: { ...base, category: 'coat', color: '#C4A98A', pattern: 'solid', material: 'blend', length: 96, chest: 116, sleeve: 60, ease: 14, collar: 'band' },
    tag: '春秋',
    blurb: '可拆腰带，肩线利落不塌',
  },
  {
    id: 'p10',
    name: '灰调双面呢大衣',
    brand: 'Massimo Dutti',
    price: 1290,
    spec: { ...base, category: 'coat', color: '#8C8578', pattern: 'solid', material: 'wool', length: 92, chest: 118, sleeve: 59, ease: 16, collar: 'band' },
    tag: '秋冬',
    blurb: '双面呢手工缝合，无衬里也保暖',
  },
  {
    id: 'p11',
    name: '高腰阔腿短裤',
    brand: 'GU',
    price: 149,
    spec: { ...base, category: 'shorts', color: '#D9CBB4', pattern: 'solid', material: 'cotton', length: 38, waist: 72, hip: 98, ease: 8 },
    tag: '基础款',
    blurb: '高腰压褶，显腿长',
  },
  {
    id: 'p12',
    name: '条纹长袖 T 恤',
    brand: 'Saint James',
    price: 459,
    spec: { ...base, category: 'tee', color: '#F2EFE9', pattern: 'stripe', material: 'cotton', length: 66, sleeve: 56, ease: 6 },
    tag: '法式',
    blurb: '海魂条纹，肩线是落肩',
  },
]
