import type { BodyParams, Garment, GarmentSpec, Sex } from '../types'
import { DEFAULT_SEX } from '../types'

/**
 * 基础贴身服饰。
 *
 * 分层由内向外：内衣（不可脱下，见 underwear.ts）→ 基础贴身服饰 → 用户穿搭外衣。
 * 这一层是衣橱里的普通衣物，可以穿上脱下；全脱光之后只剩内衣，不会露出裸身。
 *
 * 女：白色短袖 T 恤 + 黑色短裤
 * 男：白色背心 + 黑色短裤
 *
 * 直接复用 buildGarment 的参数化生成，不另写一套网格——这样基础衣物和外衣
 * 共用同一条截面曲线、同一套骨骼权重与碰撞接口，叠穿时不会互相穿模。
 *
 * 松量压到 2-5cm，比外衣贴身一档；颜色只有黑白两色，免得抢外衣的视觉。
 */

const TOP_COLOR = '#f4f3ef'
const BOTTOM_COLOR = '#1c1c1e'

/** 稳定的 id：换性别只换内容，不换 id，tryOnIds 里存的引用不会失效 */
export const BASE_TOP_ID = 'base-top'
export const BASE_BOTTOM_ID = 'base-bottom'

export function baseWearSpecs(body: BodyParams, sex: Sex = DEFAULT_SEX): GarmentSpec[] {
  const common = {
    chest: body.chest,
    waist: body.waist,
    hip: body.hip,
    shoulder: body.shoulder,
    hem: 0,
    pattern: 'solid' as const,
    patternScale: 1,
    material: 'cotton' as const,
    pleats: 0,
    ease: 5,
    isBase: true,
  }

  // 女：短袖，衣长到大腿根；男：无袖背心，略长一点盖住腰
  const top: GarmentSpec =
    sex === 'male'
      ? {
          ...common,
          category: 'vest',
          length: 48,
          sleeve: 0,
          collar: 'v',
          color: TOP_COLOR,
        }
      : {
          ...common,
          category: 'tee',
          length: 52,
          sleeve: 17,
          collar: 'crew',
          color: TOP_COLOR,
        }

  const bottom: GarmentSpec = {
    ...common,
    category: 'shorts',
    length: 34,
    sleeve: 0,
    collar: 'crew',
    color: BOTTOM_COLOR,
    // 短裤必须比上衣更贴身：buildPants 里额外加了 4mm 防 z-fighting，
    // 短裤松量一大于上衣，腰头就会顶到 T 恤外面露出一圈
    ease: 2,
  }

  return [top, bottom]
}

/** 把基础服饰包装成正常的衣物档案，这样衣橱与试穿页都能像普通衣物一样处理 */
export function baseWearGarments(body: BodyParams, sex: Sex = DEFAULT_SEX): Garment[] {
  const [top, bottom] = baseWearSpecs(body, sex)
  const stamp = '2024-01-01T00:00:00.000Z'
  const make = (id: string, spec: GarmentSpec, name: string, brand: string): Garment => ({
    id,
    name,
    category: spec.category,
    brand,
    sizeLabel: sex === 'male' ? 'L' : 'M',
    tagCode: id.toUpperCase(),
    spec,
    price: 0,
    purchasedAt: stamp,
    createdAt: stamp,
    photos: [],
    healthScore: 100,
    issues: [],
    careLog: [],
    washCount: 0,
    wearCount: 0,
    listedForResale: false,
    archived: false,
    isBase: true,
  })

  return [
    make(BASE_TOP_ID, top, sex === 'male' ? '基础白背心' : '基础白短袖', '基础衣橱'),
    make(BASE_BOTTOM_ID, bottom, '基础黑短裤', '基础衣橱'),
  ]
}
