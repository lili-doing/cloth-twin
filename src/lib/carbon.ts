import type { DonationRecord } from '../store/useStore'
import { TRADES, type Trade } from '../data/secondhand'
import type { Garment, MaterialKind } from '../types'

/**
 * 碳足迹账单。
 *
 * 这一页的数字必须能解释——「减碳 23.4 kg」这种没来由的数字，用户看一眼就忘，
 * 评审时也答不上来。所以每一项都写清楚是怎么折算的：
 *
 *   1. 转售 / 捐赠：一件衣服被继续穿，就不用再生产一件新的。
 *      基准值按材质给（羊毛皮革比棉高得多），再乘 0.85 的净减系数
 *      ——剩下 15% 是洗护、打包、物流产生的排放，不能假装不存在。
 *   2. 延长穿着：每多穿一次，摊到单次的新衣制造成本就更低。
 *      按 0.05 kg/次 计——一件 8 kg 的棉 T 多穿 9 个月（约 50 次）
 *      大约省下 2.5 kg，和「延长 9 个月减碳 20~30%」的行业口径对得上。
 *      早期版本按 0.21 kg/次 算，一件衣服穿 20 次就报 4 kg，
 *      比卖掉一整件还多，账面上明显失真。
 *
 * 等效换算用两个大家能感知的量：少开车公里数（0.21 kg/km）和种树棵数（18.3 kg/年）。
 */

/** 一件新衣的平均碳足迹，按主材质加权（kg CO2e） */
const BASE_KG: Record<MaterialKind, number> = {
  cotton: 8.0,
  polyester: 9.5,
  wool: 12.5,
  denim: 11.0,
  silk: 14.0,
  leather: 18.0,
  blend: 9.0,
}

/** 转售 / 捐赠的净减系数：洗护、打包、物流仍会产生排放 */
const NET_FACTOR = 0.85
/** 每多穿一次的摊薄收益 */
const PER_WEAR_KG = 0.05
/** 汽油车每公里排放 */
const CAR_KG_PER_KM = 0.21
/** 一棵树一年吸收 */
const TREE_KG_PER_YEAR = 18.3

export type CarbonKind = 'resale' | 'donate' | 'wear'

export interface CarbonLine {
  id: string
  at: string
  kind: CarbonKind
  title: string
  detail: string
  kg: number
}

export interface CarbonLedger {
  total: number
  byKind: Record<CarbonKind, number>
  lines: CarbonLine[]
  /** 等效少开车公里数 */
  carKm: number
  /** 相当于种了几棵树（一年吸收量） */
  trees: number
}

export const KIND_LABEL: Record<CarbonKind, string> = {
  resale: '转售',
  donate: '捐赠',
  wear: '延长穿着',
}

/** 一件衣服的制造碳足迹 */
export function garmentCarbon(material: MaterialKind): number {
  return BASE_KG[material] ?? 9
}

export function buildCarbonLedger(
  garments: Garment[],
  donations: DonationRecord[],
  trades: Trade[] = TRADES,
): CarbonLedger {
  const lines: CarbonLine[] = []

  /* ---- 转售：每成交一件，等于少生产一件 ---- */
  trades
    .filter((t) => t.stage === 'done')
    .forEach((t) => {
      const kg = round(garmentCarbon(t.spec.material) * NET_FACTOR)
      lines.push({
        id: `trade-${t.id}`,
        at: t.createdAt,
        kind: 'resale',
        title: `卖掉「${t.name}」`,
        detail: `${MATERIAL_CN[t.spec.material]} · 少生产一件新衣`,
        kg,
      })
    })

  /* ---- 捐赠：同样是让这件继续穿下去 ---- */
  donations.forEach((d) => {
    const names = d.garmentNames.length ? d.garmentNames : ['衣物']
    const kg =
      d.garmentIds.length > 0
        ? round(
            d.garmentIds.reduce((s, gid) => {
              const g = garments.find((x) => x.id === gid)
              return s + garmentCarbon(g?.spec.material ?? 'cotton') * NET_FACTOR
            }, 0),
          )
        : round(garmentCarbon('cotton') * NET_FACTOR * names.length)
    lines.push({
      id: `donate-${d.id}`,
      at: d.at,
      kind: 'donate',
      title: `捐出「${names[0]}」${names.length > 1 ? ` 等 ${names.length} 件` : ''}`,
      detail: `${d.orgName} · 送到需要的人手里`,
      kg,
    })
  })

  /* ---- 延长穿着：按每件实际穿过的次数摊 ----
   *
   * 只列穿得最多的三件，其余并成一条。
   * 一开始是每件一条，35 件衣橱直接刷出 30 多条「多穿 X 1 次 −0.1 kg」，
   * 明细被噪声淹没、总数还看不出重点。账单要的是能读，不是全量流水。
   */
  const wearables = garments
    .filter((g) => g.wearCount > 0 && !g.isBase)
    .sort((a, b) => b.wearCount - a.wearCount)

  wearables.slice(0, 3).forEach((g) => {
    lines.push({
      id: `wear-${g.id}`,
      at: g.lastWornAt ?? g.createdAt,
      kind: 'wear',
      title: `多穿「${g.name}」${g.wearCount} 次`,
      detail: `单次摊薄 · 每次 ${PER_WEAR_KG} kg`,
      kg: round(g.wearCount * PER_WEAR_KG),
    })
  })

  const rest = wearables.slice(3)
  if (rest.length) {
    const restWears = rest.reduce((s, g) => s + g.wearCount, 0)
    const latest = rest
      .map((g) => g.lastWornAt ?? g.createdAt)
      .sort((a, b) => +new Date(b) - +new Date(a))[0]
    lines.push({
      id: 'wear-rest',
      at: latest,
      kind: 'wear',
      title: `其余 ${rest.length} 件衣物`,
      detail: `合计多穿 ${restWears} 次 · 单次摊薄`,
      kg: round(restWears * PER_WEAR_KG),
    })
  }

  lines.sort((a, b) => +new Date(b.at) - +new Date(a.at))

  const byKind: Record<CarbonKind, number> = { resale: 0, donate: 0, wear: 0 }
  lines.forEach((l) => {
    byKind[l.kind] = round(byKind[l.kind] + l.kg)
  })
  const total = round(byKind.resale + byKind.donate + byKind.wear)

  return {
    total,
    byKind,
    lines,
    carKm: Math.round(total / CAR_KG_PER_KM),
    trees: round(total / TREE_KG_PER_YEAR),
  }
}

const MATERIAL_CN: Record<MaterialKind, string> = {
  cotton: '棉',
  polyester: '聚酯纤维',
  wool: '羊毛',
  denim: '牛仔',
  silk: '真丝',
  leather: '皮革',
  blend: '混纺',
}

const round = (n: number) => Math.round(n * 10) / 10
