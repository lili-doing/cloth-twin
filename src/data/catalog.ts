import type { GarmentSpec } from '../types'

/**
 * 一手品牌目录。
 *
 * 从 Shop.tsx 抽出来，是因为商品橱窗（/listing/:id）也要展示一手商品——
 * 二手和一手共用同一套展示界面，只是"能不能改展示图"不一样。
 *
 * 选品原则：**商城卖的是"你还没有的"，不是"你已经穿在身上的"。**
 * 原来这 12 件和 seed 里的衣橱数据重了 6 件（白 T、牛津衬衫、燕麦卫衣、
 * 格纹半裙、牛仔裤、墨绿针织），用户一进商城就看见自己衣柜里那几件在标价卖，
 * 会以为商城是个"我的衣橱"列表。现在全部换成不同品类、不同品牌、不同配色，
 * 只保留「上衣 / 下装 / 连衣裙 / 外套」四个板块各有货这个结构。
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
  /**
   * 商品实拍图（白底平铺）。
   *
   * 目录里没有照片时只能画矢量轮廓，那只是几个色块拼出的形状，
   * 放在商城首屏一眼就能看出是占位图。12 件都有对应的一张。
   */
  photo: string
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
  /* ---------------- 上衣 ---------------- */
  {
    id: 'p1',
    name: '桑蚕丝圆领短袖',
    brand: 'Theory',
    price: 459,
    spec: { ...base, category: 'tee', color: '#E8DFD2', material: 'silk', sleeve: 24, length: 62, ease: 6 },
    tag: '真丝',
    blurb: '19 姆米桑蚕丝，凉感不粘身',
    photo: '/wardrobe/catalog/p1.png',
  },
  {
    id: 'p2',
    name: '水洗麻质宽松衬衫',
    brand: 'MUJI Labo',
    price: 259,
    spec: {
      ...base,
      category: 'shirt',
      color: '#A8B5A0',
      collar: 'band',
      length: 76,
      sleeve: 56,
      ease: 12,
    },
    tag: '亚麻',
    blurb: '亚麻混纺，越洗越软',
    photo: '/wardrobe/catalog/p2.png',
  },
  {
    id: 'p3',
    name: '复古插肩袖卫衣',
    brand: 'Carhartt WIP',
    price: 429,
    spec: {
      ...base,
      category: 'hoodie',
      color: '#B0553F',
      collar: 'hood',
      ease: 14,
      length: 70,
      sleeve: 60,
      material: 'blend',
    },
    tag: '重磅',
    blurb: '400g 毛圈布，插肩袖不挑肩宽',
    photo: '/wardrobe/catalog/p3.png',
  },
  {
    id: 'p4',
    name: '美利奴圆领打底衫',
    brand: 'Uniqlo',
    price: 149,
    spec: {
      ...base,
      category: 'sweater',
      color: '#2B2B2E',
      pattern: 'knit',
      material: 'wool',
      length: 62,
      chest: 92,
      sleeve: 58,
      ease: 2,
    },
    tag: '打底',
    blurb: '17.5 微米美利奴，贴身不扎',
    photo: '/wardrobe/catalog/p4.png',
  },
  {
    id: 'p5',
    name: '亨利领长袖 T',
    brand: 'Everlane',
    price: 249,
    spec: {
      ...base,
      category: 'tee',
      color: '#7E96AD',
      collar: 'v',
      length: 68,
      sleeve: 58,
      ease: 6,
    },
    tag: '基础款',
    blurb: '有机棉，领口三颗扣',
    photo: '/wardrobe/catalog/p5.png',
  },

  /* ---------------- 下装 ---------------- */
  {
    id: 'p6',
    name: '高腰锥形休闲裤',
    brand: 'COS',
    price: 359,
    spec: {
      ...base,
      category: 'pants',
      color: '#4A4A4E',
      material: 'blend',
      length: 98,
      waist: 72,
      hip: 96,
      ease: 6,
    },
    tag: '通勤',
    blurb: '九分锥形，裤线压得挺',
    photo: '/wardrobe/catalog/p6.png',
  },
  {
    id: 'p7',
    name: '卡其斜纹工装长裤',
    brand: 'Dickies',
    price: 329,
    spec: {
      ...base,
      category: 'pants',
      color: '#B8A183',
      length: 104,
      waist: 78,
      hip: 104,
      ease: 10,
    },
    tag: '耐穿',
    blurb: '874 版型，厚实斜纹布',
    photo: '/wardrobe/catalog/p7.png',
  },
  {
    id: 'p8',
    name: '短款百褶网球裙',
    brand: 'Nike',
    price: 299,
    spec: {
      ...base,
      category: 'skirt',
      color: '#F5F5F2',
      material: 'polyester',
      length: 42,
      waist: 68,
      hem: 150,
      pleats: 16,
      ease: 4,
    },
    tag: '运动',
    blurb: '内衬安全裤，速干面料',
    photo: '/wardrobe/catalog/p8.png',
  },

  /* ---------------- 连衣裙 ---------------- */
  {
    id: 'p9',
    name: '醋酸缎面吊带裙',
    brand: '& Other Stories',
    price: 349,
    spec: {
      ...base,
      category: 'dress',
      color: '#D9C7A8',
      material: 'silk',
      length: 118,
      hem: 140,
      sleeve: 6,
      ease: 4,
    },
    tag: '约会',
    blurb: '醋酸缎面，垂坠有光泽',
    photo: '/wardrobe/catalog/p9.png',
  },
  {
    id: 'p10',
    name: '泡泡纱收腰连衣裙',
    brand: 'ZARA',
    price: 259,
    spec: {
      ...base,
      category: 'dress',
      color: '#A8C4D9',
      length: 108,
      hem: 180,
      sleeve: 22,
      pleats: 8,
      ease: 8,
    },
    tag: '夏日',
    blurb: '泡泡纱肌理，自带蓬度不闷',
    photo: '/wardrobe/catalog/p10.png',
  },

  /* ---------------- 外套 ---------------- */
  {
    id: 'p11',
    name: '短款羊羔绒夹克',
    brand: 'UGG',
    price: 599,
    spec: {
      ...base,
      category: 'coat',
      color: '#EDE6DA',
      material: 'polyester',
      length: 62,
      chest: 112,
      sleeve: 58,
      ease: 10,
      collar: 'band',
    },
    tag: '保暖',
    blurb: '羊羔绒内里，短款显腿长',
    photo: '/wardrobe/catalog/p11.png',
  },
  {
    id: 'p12',
    name: '落肩牛仔夹克',
    brand: 'Levi’s',
    price: 459,
    spec: {
      ...base,
      category: 'coat',
      color: '#3E5570',
      pattern: 'denim',
      material: 'denim',
      length: 66,
      chest: 114,
      sleeve: 58,
      ease: 12,
      collar: 'shirt',
    },
    tag: '经典',
    blurb: 'Type III 版型，硬挺有型',
    photo: '/wardrobe/catalog/p12.png',
  },
]
