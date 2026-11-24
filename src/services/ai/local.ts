import type { CareQuote, Garment, MaterialKind, MaterialReading, OutfitSuggestion, ResaleQuote } from '../../types'
import { layerOf } from '../../types'
import { CATEGORY_BASE, MATERIAL_FACTOR } from '../../data/care'
import { hexToHsl, hueDistance, isNeutral } from '../../lib/utils'
import { renderScore } from '../../lib/render'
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

        /*
         * 第五个维度：上身还原度。
         *
         * 衣橱里只有三件是 AI 生成的真网格（aiGlb），其余是按长度/围度参数
         * 拼出来的基础体——同样的参数，拼出来的衬衫下摆会盖过臀部，穿上像
         * 裙子。纯按颜色图案打分，第一名往往正好是这种「配色合理但版型失真」
         * 的组合，用户点进试衣间第一眼看到的就是塌掉的模型。
         *
         * 所以把「这条搭配能不能被真实还原」当成评分维度参与加权，而不是
         * 事后加个固定分：加权平均天然锁在 0–100，不会出现 105 分这种越界；
         * 同时分数差控制在个位数，第一名不会比第二名高出一大截显得假。
         */
        const fidelity = (renderScore(top) + renderScore(bottom)) / 2
        if (top.displayModel === 'aiGlb' && bottom.displayModel === 'aiGlb') {
          reasons.push('两件都有写实 3D 模型，上身版型可还原')
        }

        const score = Math.round(
          colorScore * 0.25 +
            patternScore * 0.15 +
            conditionScore * 0.1 +
            occasionScore * 0.1 +
            fidelity * 0.4,
        )

        results.push({
          garmentIds: [top.id, bottom.id],
          score,
          reasons: reasons.slice(0, 3),
          occasion: occasionScore > 80 ? '通勤 / 日常' : '休闲',
        })
      }
    }

    /*
     * 第一张卡片是「基础款兜底」，不按综合分选。
     *
     * 综合分是搭配美学分，它天然偏爱有层次的组合——针织配牛仔、条纹配纯色。
     * 但第一张卡片是用户第一眼看到的，稳妥比巧思重要：纯白 T 配直筒牛仔裤，
     * 颜色不打架、版型不翻车，是最不会出错的一套。
     * 所以第一条按「基础度」选，并在界面上用标签代替分数，明说它是兜底款，
     * 不会出现「84 分排在 90 分前面」的观感矛盾。
     *
     * 基础度里也带上上身效果：同样是「白 T + 长裤」，真网格的牛仔裤
     * 比参数化西裤更值得放在第一眼，这一条和衣橱排序用的是同一个分。
     */
    const byId = new Map<string, Garment>()
    for (const g of [...tops, ...bottoms]) byId.set(g.id, g)
    const BASIC_CAT = new Set(['tee', 'pants'])
    const basicsOf = (id: string) => {
      const g = byId.get(id)
      if (!g) return 0
      // 注意：牛仔要看 material，不是 pattern——蓝色喇叭牛仔裤的
      // pattern 记的是 'solid'（布面没有图案），只有 material 是 'denim'
      const denim = g.spec.material === 'denim' || g.spec.pattern === 'denim'
      return (
        // 牛仔蓝和黑白灰一样算基础色，搭配里不抢戏
        (isNeutral(g.spec.color) || denim ? 25 : 0) +
        // 牛仔布的百搭度独一档：几乎能配任何上衣
        (denim ? 5 : 0) +
        (g.spec.pattern === 'solid' || denim ? 20 : 0) +
        (BASIC_CAT.has(g.category) ? 20 : 0) +
        renderScore(g) * 0.3
      )
    }
    const basicsKey = (s: OutfitSuggestion) =>
      s.garmentIds.reduce((n, id) => n + basicsOf(id), 0)

    const ranked = results.sort((x, y) => y.score - x.score)
    const basics = [...ranked].sort((x, y) => basicsKey(y) - basicsKey(x))[0]

    /*
     * 每件衣服最多进榜两次。
     *
     * 牛仔裤和灰色针织衫是真网格，上身还原度那一维度会把它们顶到前面，
     * 结果六条推荐里五条配的都是同一条裤子（或者同一件上衣），列表看起来
     * 像引擎只会算一种搭配。这里做一次轻量的多样性约束：按分数从高到低取，
     * 任意一件用满两次就跳过。
     */
    const limit = input.limit ?? 4
    const used = new Map<string, number>()
    const picked: OutfitSuggestion[] = []
    if (basics) {
      basics.garmentIds.forEach((id) => used.set(id, 1))
      picked.push({
        ...basics,
        kind: 'basics',
        reasons: ['纯色基础款，颜色和版型都不会出错', ...basics.reasons].slice(0, 3),
      })
    }
    for (const s of ranked) {
      if (picked.length >= limit) break
      if (s === basics) continue
      if (s.garmentIds.some((id) => (used.get(id) ?? 0) >= 2)) continue
      s.garmentIds.forEach((id) => used.set(id, (used.get(id) ?? 0) + 1))
      picked.push({ ...s, kind: 'scored' })
    }
    return picked
  },
}
