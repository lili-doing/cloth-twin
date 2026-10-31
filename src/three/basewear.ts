import type { BodyParams, Garment, GarmentSpec } from '../types'

/**
 * 基础贴身服饰。
 *
 * 分层由内向外：内衣（不可脱下，见 underwear.ts）→ 基础贴身服饰 → 用户穿搭外衣。
 * 这一层是衣橱里的普通衣物，可以穿上脱下；全脱光之后只剩内衣，不会露出裸身。
 *
 * 白短袖 T 恤 + 黑短裤。
 *
 * 直接复用 buildGarment 的参数化生成，不另写一套网格——这样基础衣物和外衣
 * 共用同一条截面曲线、同一套骨骼权重与碰撞接口，叠穿时不会互相穿模。
 *
 * 松量压到 2-5cm，比外衣贴身一档；颜色只有黑白两色，免得抢外衣的视觉。
 */

const TOP_COLOR = '#f4f3ef'
const BOTTOM_COLOR = '#1c1c1e'

/** 稳定的 id：tryOnIds 里存的引用不会因为重建而失效 */
export const BASE_TOP_ID = 'base-top'
export const BASE_BOTTOM_ID = 'base-bottom'

export function baseWearSpecs(body: BodyParams): GarmentSpec[] {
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

  const top: GarmentSpec = {
    ...common,
    category: 'tee',
    // 衣长 46 而不是 52：52 的下摆在 88.4cm，正好压在大腿根两条裤腿的顶端
    // （短裤腿管从 88.0cm 起往上插进髋筒）。髋筒在裆前只有 5cm 半径，
    // 腿管顶端前缘却到 9.6cm——白 T 下摆从这两块黑裤腿前面切过去，
    // 渲染出来就是下摆两侧各一团黑色锯齿。下摆抬到 95.4cm 就整体在上面了。
    length: 46,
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
    // 短裤必须比上衣更贴身：它是最内层，松量一大就会从长裤/裙子里顶出来
    // 但 ease=2 在大腿根部容易穿模，加到 3 留出足够间隙
    ease: 3,
  }

  return [top, bottom]
}

/** 把基础服饰包装成正常的衣物档案，这样衣橱与试穿页都能像普通衣物一样处理 */
export function baseWearGarments(body: BodyParams): Garment[] {
  const [top, bottom] = baseWearSpecs(body)
  const stamp = '2024-01-01T00:00:00.000Z'
  const make = (id: string, spec: GarmentSpec, name: string): Garment => ({
    id,
    name,
    category: spec.category,
    brand: '基础衣橱',
    sizeLabel: 'M',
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
    make(BASE_TOP_ID, top, '基础白短袖'),
    make(BASE_BOTTOM_ID, bottom, '基础黑短裤'),
  ]
}
