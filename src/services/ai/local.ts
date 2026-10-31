import type { CareQuote, Garment, MaterialKind, MaterialReading, OutfitSuggestion, ResaleQuote } from '../../types'
import { layerOf } from '../../types'
import { hexToHsl, hueDistance, isNeutral } from '../../lib/utils'
import type { AiProvider, CareInput, MaterialInput, OutfitInput } from './types'

const CARE_LABEL: Record<MaterialKind, { labels: string[]; temp: number; notes: string[] }> = {
  cotton: {
    labels: ['40℃ 以下机洗', '可中温熨烫', '避免长时间浸泡'],
    temp: 40,
    notes: ['棉纤维耐碱不耐酸，中性洗涤剂即可', '反面洗涤可减少表面起球'],
  },
  polyester: {
    labels: ['30℃ 机洗', '低温熨烫', '不可高温烘干'],
    temp: 30,
    notes: ['聚酯纤维吸湿性低，快干', '与粗糙面料混洗易起球'],
  },
  wool: {
    labels: ['冷水手洗或干洗', '平铺阴干', '不可拧干'],
    temp: 20,
    notes: ['羊毛鳞片层遇热遇摩擦会毡化', '必须平铺，悬挂会拉长变形'],
  },
  denim: {
    labels: ['反面冷水洗', '减少洗涤频次', '阴干避免暴晒'],
    temp: 30,
    notes: ['原色丹宁前 3 次单独洗，防串色', '反面洗可保留靛蓝层次'],
  },
  silk: {
    labels: ['专业干洗', '避光存放', '禁止机洗'],
    temp: 0,
    notes: ['真丝蛋白纤维怕碱怕晒', '汗渍需 24 小时内处理'],
  },
  leather: {
    labels: ['专业护理', '禁止水洗', '远离热源'],
    temp: 0,
    notes: ['皮革需定期上油保养', '受潮后自然阴干，不可烘烤'],
  },
  blend: {
    labels: ['30℃ 轻柔机洗', '低温熨烫', '装洗衣袋'],
    temp: 30,
    notes: ['混纺以最娇贵的成分为准', '建议使用洗衣袋减少摩擦'],
  },
}

const CATEGORY_BASE: Record<string, number> = {
  tee: 12,
  shirt: 18,
  hoodie: 22,
  sweater: 24,
  dress: 28,
  coat: 32,
  vest: 14,
  pants: 20,
  skirt: 18,
  shorts: 12,
}

const MATERIAL_FACTOR: Record<MaterialKind, number> = {
  cotton: 1,
  polyester: 0.9,
  wool: 1.35,
  denim: 1.1,
  silk: 1.8,
  leather: 2.2,
  blend: 1.05,
}

const URGENCY_FACTOR = { standard: 1, express: 1.35, urgent: 1.7 }

function guessMaterial(input: MaterialInput): { material: MaterialKind; confidence: number; why: string } {
  if (input.declared) {
    return { material: input.declared, confidence: 1, why: '用户指定，已锁定' }
  }
  if (input.pattern === 'denim') {
    return { material: 'denim', confidence: 0.86, why: '斜纹纹理 + 靛蓝色相，符合丹宁特征' }
  }
  if (input.pattern === 'knit') {
    return { material: 'wool', confidence: 0.78, why: '纵向罗纹结构，针织物典型特征' }
  }
  if (input.pattern === 'check') {
    return { material: 'wool', confidence: 0.72, why: '格纹多为精纺羊毛或混纺' }
  }
  if (input.category === 'shirt') {
    return { material: 'cotton', confidence: 0.74, why: '衬衫品类先验，棉质最常见' }
  }
  if (input.category === 'hoodie') {
    return { material: 'blend', confidence: 0.7, why: '卫衣多为棉涤混纺' }
  }
  if (input.category === 'sweater') {
    return { material: 'wool', confidence: 0.72, why: '毛衣多为羊毛/腈纶针织，建议冷水手洗平铺晾干' }
  }
  if (input.category === 'pants' || input.category === 'shorts') {
    return { material: 'polyester', confidence: 0.62, why: '裤装品类先验，垂坠感指向化纤' }
  }
  if (input.category === 'dress') {
    return { material: 'silk', confidence: 0.58, why: '连衣裙先验，垂坠光泽常见真丝/雪纺' }
  }
  if (input.category === 'coat') {
    return { material: 'wool', confidence: 0.72, why: '外套品类先验，呢料/羊毛最常见' }
  }
  if (input.category === 'vest') {
    return { material: 'blend', confidence: 0.6, why: '马甲品类先验，混纺居多' }
  }
  const [, s] = hexToHsl(input.color)
  return { material: 'cotton', confidence: s > 0.25 ? 0.68 : 0.71, why: '常见 T 恤面料先验' }
}

export const localProvider: AiProvider = {
  id: 'local',
  label: '本地规则引擎',

  async detectMaterial(input: MaterialInput): Promise<MaterialReading> {
    const guess = guessMaterial(input)
    const care = CARE_LABEL[guess.material]
    return {
      material: guess.material,
      confidence: guess.confidence,
      careLabels: care.labels,
      washTemp: care.temp,
      notes: [guess.why, ...care.notes],
      provider: 'local',
    }
  },

  async quoteCare(input: CareInput): Promise<CareQuote> {
    const { garment, urgency } = input
    const material = garment.spec.material
    const base = CATEGORY_BASE[garment.category] ?? 15
    const materialFactor = MATERIAL_FACTOR[material]
    const severity = garment.issues.reduce((sum, i) => sum + i.severity, 0)
    const damageFactor = 1 + severity * 0.14
    const urgencyFactor = URGENCY_FACTOR[urgency]
    const total = Math.round(base * materialFactor * damageFactor * urgencyFactor * 10) / 10

    return {
      base,
      materialFactor,
      damageFactor,
      urgency: urgencyFactor,
      total,
      breakdown: [
        { label: `基础洗护（${garment.category}）`, value: base },
        { label: `面料系数（${material}）`, value: Math.round((materialFactor - 1) * base * 10) / 10 },
        { label: `污损加价（${severity} 级）`, value: Math.round((damageFactor - 1) * base * 10) / 10 },
        { label: `时效加价`, value: Math.round((urgencyFactor - 1) * base * 10) / 10 },
      ],
      provider: 'local',
    }
  },

  async quoteResale(garment: Garment): Promise<ResaleQuote> {
    const ageYears = Math.max(0, (Date.now() - new Date(garment.purchasedAt).getTime()) / (365 * 86400000))
    const depreciation = Math.max(0.22, 1 - ageYears * 0.22)
    const conditionFactor = 0.4 + 0.6 * (garment.healthScore / 100)
    const brandFactor = garment.price > 500 ? 1.08 : 1
    const estimate = Math.round(garment.price * depreciation * conditionFactor * brandFactor)
    const reasons = [
      `已使用 ${ageYears.toFixed(1)} 年，折旧系数 ${depreciation.toFixed(2)}`,
      `健康分 ${garment.healthScore}，成色系数 ${conditionFactor.toFixed(2)}`,
      garment.issues.length
        ? `存在 ${garment.issues.length} 处瑕疵，已在估价中扣减`
        : '无明显瑕疵，成色加分',
    ]
    return {
      original: garment.price,
      depreciation,
      conditionFactor,
      estimate,
      low: Math.round(estimate * 0.88),
      high: Math.round(estimate * 1.14),
      reasons,
      provider: 'local',
    }
  },

  async suggestOutfits(input: OutfitInput): Promise<OutfitSuggestion[]> {
    const tops = input.garments.filter((g) => layerOf(g.category) === 'top')
    const bottoms = input.garments.filter((g) => layerOf(g.category) === 'bottom')
    const results: OutfitSuggestion[] = []

    for (const top of tops) {
      for (const bottom of bottoms) {
        const a = top.spec.color
        const b = bottom.spec.color
        const reasons: string[] = []

        let colorScore: number
        if (isNeutral(a) || isNeutral(b)) {
          colorScore = 84
          reasons.push('中性色打底，搭配容错率高')
        } else {
          const [ha] = hexToHsl(a)
          const [hb] = hexToHsl(b)
          const d = hueDistance(ha, hb)
          if (d < 22) {
            colorScore = 90
            reasons.push('同色系，靠明度差拉开层次')
          } else if (d < 48) {
            colorScore = 79
            reasons.push('邻近色，过渡柔和')
          } else if (d > 150) {
            colorScore = 71
            reasons.push('对比色，视觉有记忆点')
          } else {
            colorScore = 54
            reasons.push('色相相距较远，容易互相干扰')
          }
        }

        const patternA = top.spec.pattern !== 'solid'
        const patternB = bottom.spec.pattern !== 'solid'
        let patternScore: number
        if (patternA && patternB) {
          patternScore = 44
          reasons.push('两件都带图案，容易抢视线')
        } else if (patternA || patternB) {
          patternScore = 88
          reasons.push('一繁一简，图案不打架')
        } else {
          patternScore = 81
          reasons.push('双纯色，干净利落')
        }

        const conditionScore = (top.healthScore + bottom.healthScore) / 2
        if (Math.min(top.healthScore, bottom.healthScore) < 75) {
          reasons.push('其中一件健康分偏低，建议先护理')
        }

        const formality: Record<string, number> = { shirt: 0.82, pants: 0.72, skirt: 0.68, tee: 0.36, sweater: 0.32, hoodie: 0.2 }
        const fa = formality[top.category] ?? 0.5
        const fb = formality[bottom.category] ?? 0.5
        const occasionScore = 100 - Math.abs(fa - fb) * 110
        if (occasionScore > 82) reasons.push('正式度接近，场景统一')

        const score = Math.round(
          colorScore * 0.42 + patternScore * 0.26 + conditionScore * 0.16 + occasionScore * 0.16,
        )

        results.push({
          garmentIds: [top.id, bottom.id],
          score,
          reasons: reasons.slice(0, 3),
          occasion: occasionScore > 80 ? '通勤 / 日常' : '休闲',
        })
      }
    }

    return results.sort((x, y) => y.score - x.score).slice(0, input.limit ?? 4)
  },
}
