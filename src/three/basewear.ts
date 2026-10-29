import type { BodyParams, GarmentSpec, Sex } from '../types'
import { DEFAULT_SEX } from '../types'

/**
 * 贴身基础衣物。
 *
 * 人物没穿外衣时不能裸露，所以每个人体自带一层"打底"：
 *   女：白色短袖 T 恤 + 黑色短裤
 *   男：白色背心 + 黑色短裤
 *
 * 直接复用 buildGarment 的参数化生成，不另写一套网格——这样基础衣物和外衣
 * 共用同一条截面曲线与骨骼权重，叠穿时不会互相穿模。
 *
 * 松量（ease）压到 2-3cm，比外衣贴身一档；面料统一纯棉，颜色只有黑白两色，
 * 免得抢外衣的视觉。
 */

const TOP_COLOR = '#f4f3ef'
const BOTTOM_COLOR = '#1c1c1e'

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
