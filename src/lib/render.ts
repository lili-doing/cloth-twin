import type { Category, Garment } from '../types'

/**
 * 上身效果分（0-100）。
 *
 * 衣橱里 34 件只有 3 件是 AI 生成的真网格（`displayModel === 'aiGlb'`），
 * 其余都是按 length / chest / ease 参数实时拼出来的基础体。参数化模板的
 * 完成度差得很远，逐件穿上身看过之后是这样：
 *
 * - T 恤、裤装这类「短袖 / 直筒」的简单结构，模板撑得住：肩线落在肩点上，
 *   下摆到胯，合身；
 * - 衬衫、卫衣、外套是长袖 + 长下摆，模板没有肩缝，袖子从桶身斜插出来，
 *   下摆垂到大腿中部，穿上像麻袋；
 * - 裙子的问题在裙腰——腰头会从外衣下摆里穿出来。
 *
 * 所以不能简单按「是不是 aiGlb」二分。之前按模型类型硬排过一次，
 * 白 T 被沉到列表底部，用户直接找不到自己那件白 T，判成「改乱了」。
 * 白 T 是参数化的，但把参数改合身之后上身是成立的，该排前面。
 */
const CATEGORY_RENDER: Record<Category, number> = {
  tee: 92,
  pants: 92,
  sweater: 86,
  shorts: 86,
  skirt: 70,
  dress: 65,
  vest: 60,
  shirt: 45,
  hoodie: 42,
  coat: 45,
}

type RenderInput = { category: Category; displayModel?: Garment['displayModel'] }

/** 衣物在 3D 里的上身效果，用来决定列表顺序和推荐加权 */
export function renderScore(g: RenderInput): number {
  if (g.displayModel === 'aiGlb') return 100
  if (g.displayModel === 'photoMesh') return 78
  return CATEGORY_RENDER[g.category] ?? 60
}

/**
 * 排序用：建模好、穿着好看的排前面，同分再按建档时间新的优先。
 *
 * 商城目录里的商品没有 `displayModel`（都是参数化），也能用同一套品类分。
 */
export function byRenderThenNewest<T extends RenderInput & { createdAt?: string }>(a: T, b: T) {
  const d = renderScore(b) - renderScore(a)
  if (d !== 0) return d
  return (b.createdAt ? +new Date(b.createdAt) : 0) - (a.createdAt ? +new Date(a.createdAt) : 0)
}
