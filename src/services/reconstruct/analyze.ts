/**
 * 衣物照片的几何分析：抠图 → 轮廓 → 尺码比例 → 参数化 GarmentSpec。
 *
 * 这里刻意不依赖 DOM：输入是 RgbaImage（与 canvas ImageData 同构），
 * 所以可以用合成图在 Node 里跑回归测试。DOM 只在 services/reconstruct/index.ts 里出现。
 *
 * 诚实边界：单张平铺照能可靠给出的是「比例」（长宽比、袖展与躯干宽之比、分腿空档），
 * 绝对尺寸必须靠一个锚点（用户填的衣长 / 尺码表 / 人物身高）。所有字段都带 basis 与 confidence。
 */

import type { Category, GarmentSpec, MaterialKind, PatternKind } from '../../types'
import type {
  FieldEstimate,
  GarmentMeasurements,
  GarmentReconstruction,
  ReconstructOptions,
  RgbaImage,
  Rect,
  SegmentInfo,
  Silhouette,
} from './types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round1 = (v: number) => Math.round(v * 10) / 10

/** 一块前景区域：整件衣物，或上身照里按颜色切出来的那件 */
export interface Region {
  mask: Uint8Array
  bbox: Rect
  coverage: number
}

// ---------------------------------------------------------------- 抠图

function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * 背景色：取四条边上像素的逐通道中位数。
 * 中位数而不是均值——衣服若贴到画框边缘，均值会被拉偏，中位数不会。
 */
export function estimateBackground(img: RgbaImage): { color: [number, number, number]; noise: number } {
  const { data, width, height } = img
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.04))
  const rs: number[] = []
  const gs: number[] = []
  const bs: number[] = []
  const push = (x: number, y: number) => {
    const i = (y * width + x) * 4
    rs.push(data[i])
    gs.push(data[i + 1])
    bs.push(data[i + 2])
  }
  for (let x = 0; x < width; x += 2) {
    for (let d = 0; d < band; d++) {
      push(x, d)
      push(x, height - 1 - d)
    }
  }
  for (let y = 0; y < height; y += 2) {
    for (let d = 0; d < band; d++) {
      push(d, y)
      push(width - 1 - d, y)
    }
  }
  const color: [number, number, number] = [median(rs), median(gs), median(bs)]
  const dists = rs.map((_, i) => Math.hypot(rs[i] - color[0], gs[i] - color[1], bs[i] - color[2]))
  return { color, noise: median(dists) }
}

/** Sobel 边缘幅度图（灰） */
function computeSobelEdgeMagnitude(img: RgbaImage): Float32Array {
  const { data, width, height } = img
  // 先灰度
  const gray = new Float32Array(width * height)
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  }
  const edge = new Float32Array(width * height)
  const sobelX = [-1, 0, 1, -2, 0, 2, -1, 0, 1]
  const sobelY = [-1, -2, -1, 0, 0, 0, 1, 2, 1]
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let gx = 0, gy = 0
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const idx = (y + ky) * width + (x + kx)
          const k = ky * 3 + kx + 4
          gx += gray[idx] * sobelX[k]
          gy += gray[idx] * sobelY[k]
        }
      }
      edge[y * width + x] = Math.hypot(gx, gy)
    }
  }
  return edge
}

/** 连通域（4 邻域）及其包围盒 */
interface Component {
  size: number
  pixels: number[]
  box: Rect
}

function connectedComponents(mask: Uint8Array, width: number, height: number): Component[] {
  const seen = new Uint8Array(width * height)
  const stack = new Int32Array(width * height)
  const out: Component[] = []

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let sp = 0
    stack[sp++] = start
    seen[start] = 1
    const pixels: number[] = []
    let minX = width
    let maxX = -1
    let minY = height
    let maxY = -1
    while (sp > 0) {
      const p = stack[--sp]
      pixels.push(p)
      const x = p % width
      const y = (p - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x > 0 && mask[p - 1] && !seen[p - 1]) {
        seen[p - 1] = 1
        stack[sp++] = p - 1
      }
      if (x < width - 1 && mask[p + 1] && !seen[p + 1]) {
        seen[p + 1] = 1
        stack[sp++] = p + 1
      }
      if (y > 0 && mask[p - width] && !seen[p - width]) {
        seen[p - width] = 1
        stack[sp++] = p - width
      }
      if (y < height - 1 && mask[p + width] && !seen[p + width]) {
        seen[p + width] = 1
        stack[sp++] = p + width
      }
    }
    out.push({
      size: pixels.length,
      pixels,
      box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
    })
  }
  return out
}

/** 两个包围盒在 x / y 方向上的空隙（重叠时为 0） */
function boxGap(a: Rect, b: Rect): { dx: number; dy: number } {
  return {
    dx: Math.max(0, Math.max(a.x - (b.x + b.w - 1), b.x - (a.x + a.w - 1))),
    dy: Math.max(0, Math.max(a.y - (b.y + b.h - 1), b.y - (a.y + a.h - 1))),
  }
}

/** 前景分割。透明 PNG 直接走 alpha 通道；否则用边带中位色做距离阈值。
 *  阈值会自适应：如果低对比度场景抠出来前景太少，会自动降低阈值重试，
 *  并用 Sobel 边缘图辅助（强边缘附近的像素强制保留为前景候选）。
 */
export function segment(img: RgbaImage): SegmentInfo {
  const { data, width, height } = img
  const n = width * height
  const warnings: string[] = []

  let transparent = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent++
  const alphaMode = transparent / n > 0.02

  const mask = new Uint8Array(n)
  let background: [number, number, number] = [255, 255, 255]
  let contrast = 255
  let finalThreshold = 0

  if (alphaMode) {
    for (let p = 0; p < n; p++) mask[p] = data[p * 4 + 3] > 128 ? 1 : 0
  } else {
    const bg = estimateBackground(img)
    background = bg.color

    // 预计算 Sobel 边缘图（用于辅助：边缘附近的像素保留为前景候选）
    const edgeStrength = computeSobelEdgeMagnitude(img)
    // 取边缘强度的 85 百分位作为"强边缘"阈值
    const sortedEdge = new Float32Array(edgeStrength).sort()
    const edgeStrongThreshold = sortedEdge[Math.floor(n * 0.85)]

    // 渐进式阈值：先纯阈值跑 coverage，不够再加 Sobel 辅助
    const baseThreshold = clamp(14 + bg.noise * 3, 14, 96)
    const thresholdsToTry = [baseThreshold, 10, 6, 4]

    let found = false
    for (const thr of thresholdsToTry) {
      // 阶段 1：纯阈值分割
      const trial = new Uint8Array(n)
      for (let p = 0; p < n; p++) {
        const i = p * 4
        const d = Math.hypot(
          data[i] - bg.color[0],
          data[i + 1] - bg.color[1],
          data[i + 2] - bg.color[2],
        )
        trial[p] = d > thr ? 1 : 0
      }
      const cov1 = trial.reduce((a, b) => a + b, 0) / n

      if (cov1 >= 0.08 && cov1 <= 0.85) {
        // 纯阈值就够了
        mask.set(trial)
        finalThreshold = thr
        found = true
        break
      }

      if (cov1 < 0.08) {
        // threshold 太高，衣服大部分被当成背景 → 加 Sobel 辅助试试
        // 辅助：把强边缘附近的背景像素也拉成前景
        for (let p = 0; p < n; p++) {
          if (trial[p]) continue
          const x = p % width
          const y = (p - x) / width
          let nearEdge = false
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
              if (edgeStrength[ny * width + nx] > edgeStrongThreshold) { nearEdge = true; break }
            }
            if (nearEdge) break
          }
          if (nearEdge) trial[p] = 1
        }
        const cov2 = trial.reduce((a, b) => a + b, 0) / n
        if (cov2 >= 0.08 && cov2 <= 0.85) {
          mask.set(trial)
          finalThreshold = thr
          found = true
          break
        }
        // Sobel 辅助后还不行，继续降 threshold
        continue
      }

      // cov1 > 0.85：纯阈值太低，背景被当成前景，放弃这个 threshold
      continue
    }

    if (!found) {
      // 所有方案都不行，用最后一次纯阈值的结果（保底）
      const thr = thresholdsToTry[thresholdsToTry.length - 1]
      for (let p = 0; p < n; p++) {
        const i = p * 4
        const d = Math.hypot(data[i] - bg.color[0], data[i + 1] - bg.color[1], data[i + 2] - bg.color[2])
        mask[p] = d > thr ? 1 : 0
      }
      finalThreshold = thr
    }

    contrast = finalThreshold
    if (finalThreshold !== baseThreshold) {
      warnings.push(`背景与衣物颜色接近，已自动降低抠图阈值到 ${finalThreshold}（默认 ${Math.round(baseThreshold)}）`)
    }
    if (bg.noise > 18) {
      warnings.push('背景不均匀，抠图阈值已放宽；建议换纯色背景重拍')
    }
  }

  // 取最大连通域，并把它附近的小块并回来。
  // 真人站姿里手臂常与躯干留一条细缝，头部与脖子也可能被衣领隔开；
  // 若只保留最大块，量到的「肩宽」会缺两条手臂、头顶也会被切掉。
  const comps = connectedComponents(mask, width, height)
  const ordered = [...comps].sort((a, b) => b.size - a.size)
  const best = ordered[0] ?? { size: 0, pixels: [], box: { x: 0, y: 0, w: 0, h: 0 } }
  const keep = [best]
  let merged = 0
  if (best.size > 0) {
    const reach = Math.max(3, Math.round(Math.max(best.box.w, best.box.h) * 0.025))
    let grew = true
    while (grew) {
      grew = false
      for (const c of ordered) {
        if (keep.includes(c) || c.size < best.size * 0.01) continue
        const near = keep.some((k) => {
          const g = boxGap(k.box, c.box)
          return g.dx <= reach && g.dy <= reach
        })
        if (near) {
          keep.push(c)
          merged++
          grew = true
        }
      }
    }
  }

  const clean = new Uint8Array(n)
  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  let kept = 0
  for (const c of keep) {
    kept += c.size
    for (const p of c.pixels) {
      clean[p] = 1
      const x = p % width
      const y = (p - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (merged > 0) {
    warnings.push(`轮廓被分成 ${merged + 1} 块（例如手臂与躯干之间的缝隙），已按邻近关系合并`)
  }

  const coverage = kept / n
  if (best.size === 0 || maxX < 0) {
    warnings.push('没有检测到前景物体，请确认照片里有衣物且与背景有对比')
  } else if (coverage < 0.04) {
    warnings.push('前景占比过小，衣物在画面里太小，建议裁近一些')
  } else if (coverage > 0.9) {
    warnings.push('前景几乎铺满画面，可能背景与衣物颜色太接近')
  }

  return {
    mask: clean,
    background,
    coverage,
    contrast,
    bbox: { x: minX, y: minY, w: Math.max(1, maxX - minX + 1), h: Math.max(1, maxY - minY + 1) },
    warnings,
  }
}

// ---------------------------------------------------------------- 轮廓

export function silhouette(seg: SegmentInfo, width: number, height: number): Silhouette {
  const { mask, bbox } = seg
  const left: number[] = new Array(height).fill(-1)
  const right: number[] = new Array(height).fill(-1)
  const span: number[] = new Array(height).fill(0)
  const gap: number[] = new Array(height).fill(0)
  const centerGap: number[] = new Array(height).fill(0)
  const centerRun: number[] = new Array(height).fill(0)
  const centerX = Math.round(bbox.x + bbox.w / 2)

  let top = height
  let bottom = -1
  let minX = width
  let maxX = -1
  let maxWidth = 0
  let maxWidthRow = bbox.y

  for (let y = 0; y < height; y++) {
    let l = -1
    let r = -1
    let biggestGap = 0
    let gapStart = -1
    let centerGapWidth = 0
    let run = 0
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) {
        // 只在「空档之后又遇到前景」时结算：行尾的空白不是分腿空档
        if (run > biggestGap) biggestGap = run
        if (gapStart >= 0 && gapStart <= centerX && x - 1 >= centerX) {
          centerGapWidth = Math.max(centerGapWidth, run)
        }
        run = 0
        gapStart = -1
        if (l < 0) l = x
        r = x
      } else if (l >= 0) {
        if (run === 0) gapStart = x
        run++
      }
    }
    left[y] = l
    right[y] = r
    if (l >= 0) {
      const w = r - l + 1
      span[y] = w
      gap[y] = biggestGap
      centerGap[y] = centerGapWidth
      if (y < top) top = y
      if (y > bottom) bottom = y
      if (l < minX) minX = l
      if (r > maxX) maxX = r
      if (w > maxWidth) {
        maxWidth = w
        maxWidthRow = y
      }
      centerRun[y] = centerRunAt(mask, width, y, centerX)
    }
  }

  return {
    left,
    right,
    width: span,
    gap,
    centerGap,
    centerRun,
    top: top === height ? bbox.y : top,
    bottom: bottom < 0 ? bbox.y + bbox.h - 1 : bottom,
    minX,
    maxX,
    maxWidth,
    maxWidthRow,
  }
}

/** 该行中包含（或最接近）centerX 的连续前景段长度 */
function centerRunAt(mask: Uint8Array, width: number, y: number, centerX: number): number {
  const row = y * width
  if (mask[row + centerX]) {
    let a = centerX
    let b = centerX
    while (a > 0 && mask[row + a - 1]) a--
    while (b < width - 1 && mask[row + b + 1]) b++
    return b - a + 1
  }
  // 中心落在空档里（例如分腿处）：取左右最近的段，返回较长的一段
  let best = 0
  for (let x = 0; x < width; x++) {
    if (!mask[row + x]) continue
    let b = x
    while (b < width - 1 && mask[row + b + 1]) b++
    if (best === 0 || b - x + 1 > best) best = b - x + 1
    x = b
  }
  return best
}

// ---------------------------------------------------------------- 测量

function medianRange(values: number[], from: number, to: number): number {
  const slice: number[] = []
  const a = Math.max(0, Math.round(from))
  const b = Math.min(values.length - 1, Math.round(to))
  for (let i = a; i <= b; i++) if (values[i] > 0) slice.push(values[i])
  return median(slice)
}

/** 从轮廓提取与品类无关的测量量 */
export function measure(seg: SegmentInfo, sil: Silhouette): GarmentMeasurements {
  const { bbox } = seg
  const bboxW = bbox.w
  const bboxH = bbox.h
  const aspect = bboxH / Math.max(1, bboxW)
  const rowAt = (f: number) => bbox.y + bboxH * f

  // 先看有没有分腿空档：它决定了「躯干」应该在哪一段量。
  // 必须用中心空档：袖子与躯干之间的背景缝不在中心，长袖衬衫很容易被误判成裤子。
  let gapRows = 0
  let lowerRows = 0
  let gapRatioMax = 0
  for (let y = Math.round(rowAt(0.5)); y <= sil.bottom; y++) {
    if (sil.width[y] <= 0) continue
    lowerRows++
    const ratio = sil.centerGap[y] / sil.width[y]
    if (ratio > gapRatioMax) gapRatioMax = ratio
    if (sil.centerGap[y] >= 3 && ratio > 0.04) gapRows++
  }
  const gapDepth = lowerRows ? gapRows / lowerRows : 0

  // 上半部最宽处：上衣是袖尖，下装是髋部
  const upperLimit = rowAt(0.6)
  let spanRow = bbox.y
  let spanPx = 0
  for (let y = bbox.y; y <= Math.min(sil.bottom, upperLimit); y++) {
    if (sil.width[y] > spanPx) {
      spanPx = sil.width[y]
      spanRow = y
    }
  }

  // 躯干宽用「含中心连续段」而不是整行跨度：
  // 手臂与躯干之间常有背景缝，整行跨度会把手臂算进躯干。
  let torsoWidthPx: number
  let sleevePx = 0
  let shoulderRow = spanRow
  let underarmRow = spanRow

  if (gapDepth > 0.3) {
    // 下装：髋部是单筒。分腿之后中心段只剩一条腿，所以取上半段的最大值而不是中位数。
    let widest = 0
    for (let y = Math.round(rowAt(0.12)); y <= Math.round(rowAt(0.46)); y++) {
      if (sil.centerRun[y] > widest) widest = sil.centerRun[y]
    }
    torsoWidthPx = widest || medianRange(sil.centerRun, rowAt(0.2), rowAt(0.4))
  } else {
    // 上衣：先找手臂区（整行跨度明显超过躯干宽），再从手臂下方量躯干
    const roughTorso = medianRange(sil.centerRun, rowAt(0.3), rowAt(0.85))
    let armTop = -1
    let armBottom = -1
    let armSpan = 0
    for (let y = bbox.y; y <= sil.bottom; y++) {
      if (sil.width[y] <= 0 || roughTorso <= 0) continue
      if (sil.width[y] > roughTorso * 1.08) {
        if (armTop < 0) armTop = y
        armBottom = y
        if (sil.width[y] > armSpan) armSpan = sil.width[y]
      }
    }
    if (armTop >= 0) {
      const reach = Math.max(0, (armSpan - roughTorso) / 2)
      sleevePx = Math.hypot(reach, armBottom - armTop)
      // 肩线是袖子开始的那一行；袖窿/袖口在手臂区结束处
      shoulderRow = armTop
      underarmRow = armBottom
      // 袖口以下才是纯躯干
      torsoWidthPx = medianRange(
        sil.centerRun,
        armBottom + 1,
        Math.min(sil.bottom, armBottom + bboxH * 0.55),
      )
      if (torsoWidthPx <= 0) torsoWidthPx = roughTorso
    } else {
      torsoWidthPx = roughTorso
    }
  }

  const lengthPx = bboxH
  // 腰口在最上缘：往下 10% 已经被髋部撑开，量出来会偏大
  const waistPx = medianRange(sil.width, rowAt(0.02), rowAt(0.1))
  const hipPx = medianRange(sil.width, rowAt(0.26), rowAt(0.4))
  const hemPx = medianRange(sil.width, rowAt(0.93), rowAt(0.99))

  return {
    bboxW,
    bboxH,
    aspect,
    shoulderRow,
    underarmRow,
    torsoWidthPx,
    spanPx,
    sleevePx,
    lengthPx,
    waistPx,
    hipPx,
    hemPx,
    gapDepth,
    gapRatio: gapRatioMax,
    pleatPeriod: null,
  }
}

// ---------------------------------------------------------------- 品类

export interface CategoryGuess {
  category: Category
  confidence: number
  basis: string
}

export function classify(seg: SegmentInfo, sil: Silhouette, m: GarmentMeasurements): CategoryGuess {
  const spanRatio = m.spanPx / Math.max(1, m.torsoWidthPx)
  const lowerMedian = medianRange(
    sil.width,
    seg.bbox.y + seg.bbox.h * 0.72,
    seg.bbox.y + seg.bbox.h * 0.97,
  )
  const upperMax = Math.max(1, m.spanPx)

  if (m.gapDepth > 0.3) {
    return {
      category: 'pants',
      confidence: round1(clamp(0.62 + m.gapDepth * 0.3, 0, 0.92)),
      basis: `下半身有 ${Math.round(m.gapDepth * 100)}% 的行存在分腿空档，判定为裤装`,
    }
  }

  if (lowerMedian > upperMax * 1.12) {
    return {
      category: 'skirt',
      confidence: round1(clamp(0.55 + (lowerMedian / upperMax - 1.12), 0, 0.86)),
      basis: `下摆宽 ${Math.round(lowerMedian)}px 明显大于上半身最宽 ${Math.round(upperMax)}px，判定为裙装`,
    }
  }

  // 长短袖的判据是「袖子往下延伸了多远」，不是袖尖的二维长度：
  // 平铺时短袖也会斜向下，单看长度会把 T 恤误判成长袖。
  const sleeveDrop = (m.underarmRow - m.shoulderRow) / Math.max(1, m.bboxH)
  const longSleeve = sleeveDrop > 0.52 || m.sleevePx / Math.max(1, m.bboxH) > 0.62

  // 平铺轮廓分不出衬衫和卫衣：两者都是长袖，差别在领口、帽子和厚度，照片里没有这些信息。
  // 所以长袖一律判衬衫，卫衣交给用户指定——宁可少猜，也不给一个假的确定性。
  if (longSleeve) {
    return {
      category: 'shirt',
      confidence: round1(clamp(0.45 + (sleeveDrop - 0.52) * 0.7, 0, 0.75)),
      basis: `袖子向下延伸至衣长的 ${Math.round(sleeveDrop * 100)}%，按长袖判定为衬衫（卫衣/外套请手动指定）`,
    }
  }
  return {
    category: 'tee',
    confidence: round1(clamp(0.55 + (0.52 - sleeveDrop) * 0.6, 0, 0.82)),
    basis: `袖子只延伸到衣长的 ${Math.round(sleeveDrop * 100)}%，按短袖判定为 T 恤`,
  }
}

// ---------------------------------------------------------------- 图案与颜色

interface PatternReading {
  pattern: FieldEstimate<PatternKind>
  patternScale: FieldEstimate<number>
}

function luminance(r: number, g: number, b: number) {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

/**
 * 斜纹能量占比：丹宁的经纱斜向排列，梯度方向集中在 ±45°。
 * 纯色棉布没有这个方向性，所以这个比值能把「深蓝棉 T」和「深蓝牛仔」分开。
 */
export function diagonalTexture(img: RgbaImage, region: Region): number {
  const { data, width } = img
  const { bbox, mask } = region
  const at = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null
    const p = y * width + x
    if (!mask[p]) return null
    const i = p * 4
    return luminance(data[i], data[i + 1], data[i + 2])
  }
  let diagonal = 0
  let total = 0
  for (let y = bbox.y + 1; y < bbox.y + bbox.h - 1; y++) {
    for (let x = bbox.x + 1; x < bbox.x + bbox.w - 1; x++) {
      const c = at(x, y)
      if (c === null) continue
      const l = at(x - 1, y)
      const r = at(x + 1, y)
      const u = at(x, y - 1)
      const d = at(x, y + 1)
      if (l === null || r === null || u === null || d === null) continue
      const gx = r - l
      const gy = d - u
      const mag = Math.abs(gx) + Math.abs(gy)
      if (mag < 6) continue
      total++
      // 45° 附近：|gx| 与 |gy| 接近
      const ratio = Math.min(Math.abs(gx), Math.abs(gy)) / (Math.max(Math.abs(gx), Math.abs(gy)) || 1)
      if (ratio > 0.45) diagonal++
    }
  }
  return total > 40 ? diagonal / total : 0
}

/** 归一化自相关：返回 { lag, score } */
function autocorr(series: number[]): { lag: number; score: number } {
  const n = series.length
  if (n < 8) return { lag: 0, score: 0 }
  const mean = series.reduce((a, b) => a + b, 0) / n
  const dev = series.map((v) => v - mean)
  const denom = dev.reduce((a, v) => a + v * v, 0)
  if (denom < 1e-6) return { lag: 0, score: 0 }
  let best = { lag: 0, score: 0 }
  const maxLag = Math.max(3, Math.min(Math.floor(n / 2), 48))
  for (let lag = 3; lag <= maxLag; lag++) {
    let num = 0
    for (let i = 0; i + lag < n; i++) num += dev[i] * dev[i + lag]
    const score = num / denom
    if (score > best.score) best = { lag, score }
  }
  return best
}

export function analyzePattern(img: RgbaImage, region: Region): PatternReading {
  const { data, width } = img
  const { bbox, mask } = region
  // 图案周期可能只有几个像素，抽样步长必须为 1，否则会与条纹发生拍频
  const step = 1
  // 只看躯干中央 60%：袖子是斜的，它的宽度变化会给「行均值」造出假周期，
  // 把竖条纹误判成格纹。中央带的上下贯通，才是布料本身的纹理。
  const cx = bbox.x + bbox.w / 2
  const halfW = Math.max(4, bbox.w * 0.3)
  const x0 = Math.max(0, Math.round(cx - halfW))
  const x1 = Math.min(img.width - 1, Math.round(cx + halfW))
  const cols: number[] = []
  const rows: number[] = []
  let count = 0
  let rSum = 0
  let gSum = 0
  let bSum = 0

  for (let y = bbox.y; y < bbox.y + bbox.h; y += step) {
    let rowSum = 0
    let rowN = 0
    for (let x = x0; x <= x1; x += step) {
      const p = y * width + x
      if (!mask[p]) continue
      const i = p * 4
      rowSum += luminance(data[i], data[i + 1], data[i + 2])
      rowN++
      rSum += data[i]
      gSum += data[i + 1]
      bSum += data[i + 2]
      count++
    }
    if (rowN > 0) rows.push(rowSum / rowN)
  }

  for (let x = x0; x <= x1; x += step) {
    let colSum = 0
    let colN = 0
    for (let y = bbox.y; y < bbox.y + bbox.h; y += step) {
      const p = y * width + x
      if (!mask[p]) continue
      const i = p * 4
      colSum += luminance(data[i], data[i + 1], data[i + 2])
      colN++
    }
    if (colN > 0) cols.push(colSum / colN)
  }

  const colA = autocorr(cols)
  const rowA = autocorr(rows)
  const colPeak = colA.score
  const rowPeak = rowA.score

  if (count === 0) {
    return {
      pattern: { value: 'solid', confidence: 0.1, basis: '没有可用前景像素' },
      patternScale: { value: 1, confidence: 0.1, basis: '默认值' },
    }
  }

  const solidResult = (extra: string): PatternReading => ({
    pattern: {
      value: 'solid',
      confidence: round1(clamp(0.62 + (0.3 - Math.max(colPeak, rowPeak)), 0, 0.9)),
      basis: `横纵自相关峰值都很低（${colPeak.toFixed(2)} / ${rowPeak.toFixed(2)}）${extra}，判定为纯色`,
    },
    patternScale: { value: 1, confidence: 0.3, basis: '纯色没有重复单元，密度不适用' },
  })

  const r = rSum / count
  const g = gSum / count
  const b = bSum / count
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const sat = max === 0 ? 0 : (max - min) / max
  const hue = (() => {
    if (max === min) return 0
    const d = max - min
    let h: number
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
    return h * 360
  })()

  const scaleFrom = (lag: number) => ({
    value: round1(clamp(lag / 18, 0.5, 2.5)),
    confidence: 0.45,
    basis: `由图案周期 ${lag}px 折算，仅用于近似重复密度`,
  })

  // 牛仔：蓝色相 + 中等饱和 + 斜向梯度。仅凭蓝色相会把深蓝棉 T 误判成丹宁，
  // 所以必须要求纹理有 45° 方向性（照片里的斜纹）才敢下结论。
  const diagonal = diagonalTexture(img, region)
  if (hue > 185 && hue < 260 && sat > 0.12 && sat < 0.62 && colPeak < 0.5 && diagonal > 0.42) {
    return {
      pattern: {
        value: 'denim',
        confidence: round1(clamp(0.45 + diagonal * 0.4, 0, 0.8)),
        basis: `蓝色相 ${Math.round(hue)}°、饱和度 ${sat.toFixed(2)}，且 ${Math.round(diagonal * 100)}% 的梯度落在斜向，符合靛蓝斜纹`,
      },
      patternScale: { value: 1, confidence: 0.4, basis: '牛仔布纹按默认密度' },
    }
  }

  // 白/浅色布料的亮度低方差会被噪声放大出自相关假峰，先用动态范围兜一层
  const dynamicRange = (() => {
    const all = [...cols, ...rows]
    return Math.max(...all) - Math.min(...all)
  })()
  if (dynamicRange < 18) return solidResult('，且整体明暗差 < 18 级（几乎是均匀色块）')

  if (colPeak > 0.5 && colPeak > rowPeak + 0.1) {
    return {
      pattern: {
        value: 'stripe',
        confidence: round1(clamp(colPeak, 0, 0.9)),
        basis: `纵向亮度自相关峰值 ${colPeak.toFixed(2)}（周期 ${colA.lag}px），横向仅 ${rowPeak.toFixed(2)}`,
      },
      patternScale: scaleFrom(colA.lag),
    }
  }

  if (colPeak > 0.38 && rowPeak > 0.38) {
    return {
      pattern: {
        value: 'check',
        confidence: round1(clamp(Math.min(colPeak, rowPeak) + 0.2, 0, 0.85)),
        basis: `横纵两个方向都有周期性（${colPeak.toFixed(2)} / ${rowPeak.toFixed(2)}），判定为格纹`,
      },
      patternScale: scaleFrom(Math.min(colA.lag, rowA.lag)),
    }
  }

  if (colPeak > 0.32 && colA.lag <= 6) {
    return {
      pattern: {
        value: 'knit',
        confidence: 0.55,
        basis: `高频纵向周期 ${colA.lag}px，接近针织罗纹`,
      },
      patternScale: scaleFrom(colA.lag),
    }
  }

  return solidResult('')
}

/** 前景主色：只在抠出的衣物像素里投票，背景不参与 */
export function garmentColor(img: RgbaImage, region: Region): FieldEstimate<string> {
  const { data, width, height } = img
  const { bbox, mask } = region
  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>()
  let total = 0
  for (let y = bbox.y; y < Math.min(height, bbox.y + bbox.h); y++) {
    for (let x = bbox.x; x < Math.min(width, bbox.x + bbox.w); x++) {
      const p = y * width + x
      if (!mask[p]) continue
      const i = p * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const sat = max === 0 ? 0 : (max - min) / max
      const lum = (r + g + b) / 3
      // 跳过高光与阴影：它们不改变衣物本色，只会把结果拉向白/黑
      if (lum > 243 || lum < 16) continue
      if (sat < 0.05 && lum > 220) continue
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`
      const hit = buckets.get(key)
      if (hit) {
        hit.r += r
        hit.g += g
        hit.b += b
        hit.n++
      } else {
        buckets.set(key, { r, g, b, n: 1 })
      }
      total++
    }
  }
  let best: { r: number; g: number; b: number; n: number } | null = null
  for (const v of buckets.values()) if (!best || v.n > best.n) best = v
  if (!best) {
    return { value: '#8C8578', confidence: 0.15, basis: '前景像素不足以统计主色，使用中性灰兜底' }
  }
  const hex = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  const share = best.n / Math.max(1, total)
  return {
    value: `#${hex(best.r / best.n)}${hex(best.g / best.n)}${hex(best.b / best.n)}`.toUpperCase(),
    confidence: round1(clamp(0.45 + share * 0.5, 0, 0.95)),
    basis: `前景中占比 ${Math.round(share * 100)}% 的色簇`,
  }
}

export function inferMaterial(
  category: Category,
  pattern: PatternKind,
  sat: number,
): FieldEstimate<MaterialKind> {
  if (pattern === 'denim') {
    return { value: 'denim', confidence: 0.78, basis: '斜纹 + 靛蓝色相，丹宁的典型组合' }
  }
  if (pattern === 'knit') {
    return { value: 'wool', confidence: 0.62, basis: '罗纹结构多为羊毛或羊毛混纺' }
  }
  if (pattern === 'check') {
    return { value: 'blend', confidence: 0.55, basis: '格纹常见于精纺混纺，无法仅凭照片确定纤维' }
  }
  if (category === 'shirt') {
    return { value: 'cotton', confidence: 0.6, basis: '衬衫品类先验，棉质最常见' }
  }
  if (category === 'hoodie') {
    return { value: 'blend', confidence: 0.62, basis: '卫衣多为棉涤混纺' }
  }
  if (category === 'sweater') {
    return { value: 'wool', confidence: 0.66, basis: '毛衣多为羊毛/腈纶针织' }
  }
  if (category === 'pants') {
    return { value: 'polyester', confidence: 0.5, basis: '裤装品类先验，垂坠感指向化纤' }
  }
  return {
    value: 'cotton',
    confidence: sat > 0.25 ? 0.58 : 0.6,
    basis: '常见 T 恤面料先验',
  }
}

// ---------------------------------------------------------------- 比例尺

interface ScaleReading {
  cmPerPx: number
  source: string
  confidence: number
}

const SIZE_CHEST: Record<string, number> = {
  XS: 96,
  S: 100,
  M: 106,
  L: 112,
  XL: 118,
  XXL: 124,
}

const SIZE_WAIST: Record<string, number> = {
  XS: 66,
  S: 70,
  M: 74,
  L: 80,
  XL: 86,
  XXL: 92,
}

const SIZE_HIP: Record<string, number> = {
  XS: 88,
  S: 92,
  M: 96,
  L: 100,
  XL: 106,
  XXL: 112,
}

/**
 * 绝对尺寸需要一个锚点。照片本身只提供比例。
 * 优先级：用户填的衣长 > 尺码表 > 默认 M 码。
 * 锚点必须和测量位置一致：上衣量胸宽，裤装量髋宽，半裙量腰口。
 */
export function resolveScale(
  m: GarmentMeasurements,
  opts: ReconstructOptions,
  category: Category,
): ScaleReading {
  if (opts.knownLengthCm && opts.knownLengthCm > 10) {
    return {
      cmPerPx: opts.knownLengthCm / Math.max(1, m.lengthPx),
      source: `以你填写的衣长 ${opts.knownLengthCm}cm 为比例尺`,
      confidence: 0.92,
    }
  }
  const isTop = category === 'tee' || category === 'shirt' || category === 'hoodie' || category === 'sweater'
  const size = opts.sizeLabel && SIZE_CHEST[opts.sizeLabel] ? opts.sizeLabel : 'M'
  const circ = isTop ? SIZE_CHEST[size] : category === 'skirt' ? SIZE_WAIST[size] : SIZE_HIP[size]
  const refPx = isTop ? m.torsoWidthPx : category === 'skirt' ? m.waistPx : m.torsoWidthPx
  const label = isTop ? '胸围' : category === 'skirt' ? '腰围' : '臀围'
  const cmPerPx = circ / (2 * Math.max(1, refPx))
  if (opts.sizeLabel) {
    return {
      cmPerPx,
      source: `以 ${size} 码${label} ${circ}cm 为锚点（平铺宽度 ≈ 围度一半）`,
      confidence: 0.55,
    }
  }
  return {
    cmPerPx,
    source: `未提供尺码，按 M 码${label} ${circ}cm 估算，绝对尺寸偏差可能较大`,
    confidence: 0.3,
  }
}

// ---------------------------------------------------------------- 主流程

const CATEGORY_DEFAULTS: Record<Category, Partial<GarmentSpec>> = {
  tee: { length: 68, chest: 106, shoulder: 46, sleeve: 22, ease: 8, collar: 'crew' },
  shirt: { length: 74, chest: 108, shoulder: 47, sleeve: 58, ease: 9, collar: 'band' },
  hoodie: { length: 72, chest: 118, shoulder: 50, sleeve: 62, ease: 16, collar: 'hood' },
  sweater: { length: 66, chest: 110, shoulder: 48, sleeve: 58, ease: 12, collar: 'crew' },
  dress: { length: 100, chest: 92, waist: 74, hip: 98, sleeve: 20, ease: 6, collar: 'crew' },
  coat: { length: 92, chest: 118, shoulder: 49, sleeve: 61, ease: 14, collar: 'band' },
  // 马甲无袖：sleeve 归零，肩宽按无袖版型收窄
  vest: { length: 60, chest: 102, shoulder: 40, sleeve: 0, ease: 6, collar: 'v' },
  pants: { length: 98, waist: 80, hip: 100, ease: 6 },
  skirt: { length: 58, waist: 70, hem: 168, pleats: 14, ease: 4 },
  shorts: { length: 45, waist: 78, hip: 98, ease: 5 },
}

function baseSpec(category: Category): GarmentSpec {
  return {
    category,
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
    ...CATEGORY_DEFAULTS[category],
  }
}

const field = (value: number, confidence: number, basis: string): FieldEstimate<number> => ({
  value: Math.round(value),
  confidence: round1(clamp(confidence, 0, 1)),
  basis,
})

/** 平铺/挂拍：从轮廓与比例还原版型 */
function reconstructFlat(
  img: RgbaImage,
  seg: SegmentInfo,
  sil: Silhouette,
  m: GarmentMeasurements,
  opts: ReconstructOptions,
  warnings: string[],
): Omit<GarmentReconstruction, 'elapsedMs'> {
  const guess = classify(seg, sil, m)
  const category = opts.categoryHint ?? guess.category
  const scale = resolveScale(m, opts, category)
  const cm = scale.cmPerPx
  const region: Region = { mask: seg.mask, bbox: seg.bbox, coverage: seg.coverage }

  const color = garmentColor(img, region)
  const pat = analyzePattern(img, region)
  const material = inferMaterial(category, pat.pattern.value, 0.3)

  const isTop = category === 'tee' || category === 'shirt' || category === 'hoodie' || category === 'sweater'
  const length = m.lengthPx * cm
  const spec = baseSpec(category)
  spec.color = color.value
  spec.pattern = pat.pattern.value
  spec.patternScale = pat.patternScale.value
  spec.material = material.value
  spec.length = Math.round(clamp(length, 40, 110))

  const fields = {
    length: field(length, scale.confidence, `轮廓高度 ${m.lengthPx}px × ${cm.toFixed(3)} cm/px`),
    chest: field(spec.chest, 0.3, ''),
    shoulder: field(spec.shoulder, 0.3, ''),
    sleeve: field(spec.sleeve, 0.3, ''),
    waist: field(spec.waist, 0.3, ''),
    hip: field(spec.hip, 0.3, ''),
    hem: field(spec.hem, 0.3, ''),
    ease: field(spec.ease, 0.3, ''),
  }

  if (isTop) {
    // 平铺胸围 ≈ 平铺宽度 × 2（前后片各占一半）
    const chest = m.torsoWidthPx * 2 * cm
    spec.chest = Math.round(clamp(chest, 80, 140))
    fields.chest = field(
      spec.chest,
      clamp(scale.confidence * 0.9, 0, 0.9),
      `平铺躯干宽 ${Math.round(m.torsoWidthPx)}px，按前后片各半折算为胸围`,
    )

    const shoulder = m.spanPx * cm * 0.44
    spec.shoulder = Math.round(clamp(shoulder, 36, 60))
    fields.shoulder = field(
      spec.shoulder,
      clamp(scale.confidence * 0.55, 0, 0.7),
      '袖尖跨度按肩宽占比折算；袖窿缝线不可见，属估计值',
    )

    const sleeve = m.sleevePx * cm
    spec.sleeve = Math.round(clamp(sleeve, 0, 68))
    fields.sleeve = field(
      spec.sleeve,
      m.sleevePx > 0 ? clamp(scale.confidence * 0.6, 0, 0.75) : 0.2,
      m.sleevePx > 0
        ? `手臂区二维长度 ${Math.round(m.sleevePx)}px（外伸 ${Math.round((m.spanPx - m.torsoWidthPx) / 2)}px）`
        : '未找到明显的手臂外伸，袖长按比例估计',
    )

    spec.ease = Math.round(clamp(spec.chest - opts.body.chest, 0, 24))
    fields.ease = field(spec.ease, 0.7, `成衣胸围 ${spec.chest} − 你的胸围 ${opts.body.chest}`)
    spec.hem = spec.chest
    // 上衣的腰围/臀围不参与建模（版型由下摆自然过渡），保留默认值但要说清楚
    fields.waist = field(spec.waist, 0.15, '上衣腰围不参与建模，保留默认值')
    fields.hip = field(spec.hip, 0.15, '上衣臀围不参与建模，保留默认值')
    fields.hem = field(spec.hem, 0.6, '下摆取胸围，形成直筒版型')
  } else {
    const waist = m.waistPx * 2 * cm
    const hip = m.hipPx * 2 * cm
    const hem = m.hemPx * 2 * cm
    spec.waist = Math.round(clamp(waist, 56, 120))
    spec.hip = Math.round(clamp(hip, 70, 140))
    spec.hem = Math.round(clamp(hem, 100, 260))
    fields.waist = field(spec.waist, clamp(scale.confidence * 0.85, 0, 0.85), `腰口平铺宽 ${Math.round(m.waistPx)}px × 2`)
    fields.hip = field(spec.hip, clamp(scale.confidence * 0.8, 0, 0.8), `髋部平铺宽 ${Math.round(m.hipPx)}px × 2`)
    fields.hem = field(spec.hem, clamp(scale.confidence * 0.8, 0, 0.8), `下摆平铺宽 ${Math.round(m.hemPx)}px × 2`)
    spec.ease = Math.round(clamp(spec.waist - opts.body.waist, 0, 24))
    fields.ease = field(spec.ease, 0.65, `成衣腰围 ${spec.waist} − 你的腰围 ${opts.body.waist}`)
    spec.chest = Math.round(clamp(spec.waist + 20, 80, 140))
    fields.chest = field(spec.chest, 0.25, '下装没有胸围，取腰围 + 20 的占位值')
    spec.shoulder = 46
    fields.shoulder = field(46, 0.15, '下装不使用肩宽，保留默认值')
    spec.sleeve = 0
    fields.sleeve = field(0, 0.95, '下装无袖长')
    spec.pleats = 0
  }

  if (m.aspect > 1.95) warnings.push('长宽比偏大，画面里可能混入了衣架或吊牌，请检查裁剪')
  if (m.aspect < 0.75) warnings.push('衣物宽大于高，平铺姿势可能不是正面展开')
  if (scale.confidence < 0.5) {
    warnings.push('缺少绝对尺寸锚点：当前比例尺来自默认尺码，建议填写衣长或选择尺码')
  }

  return {
    ok: true,
    photoKind: 'flat',
    spec,
    category: {
      value: category,
      confidence: opts.categoryHint ? 1 : guess.confidence,
      basis: opts.categoryHint ? '你在界面上指定的品类' : guess.basis,
    },
    fields,
    color,
    pattern: pat.pattern,
    patternScale: pat.patternScale,
    pleats: {
      value: spec.pleats,
      confidence: category === 'skirt' ? 0.15 : 0.9,
      basis: category === 'skirt' ? '平铺照无法可靠数褶，先按 0，可在参数页调整' : '该品类无褶',
    },
    material,
    scale,
    silhouette: {
      width: m.bboxW,
      height: m.bboxH,
      aspect: round1(m.aspect),
      gapDepth: round1(m.gapDepth),
    },
    warnings: [...seg.warnings, ...warnings],
  }
}

/** 只保留某几行的前景：上身照里用来给「那件衣服」取种子色 */
function bandRegion(seg: SegmentInfo, width: number, y0: number, y1: number): Region {
  const h = seg.mask.length / width
  const a = clamp(Math.round(y0), 0, h - 1)
  const b = clamp(Math.round(y1), a + 1, h)
  const mask = new Uint8Array(seg.mask.length)
  let minX = width
  let maxX = -1
  let count = 0
  for (let y = a; y < b; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (!seg.mask[p]) continue
      mask[p] = 1
      count++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
  }
  return {
    mask,
    bbox:
      count > 0
        ? { x: minX, y: a, w: maxX - minX + 1, h: b - a }
        : { x: 0, y: a, w: 1, h: b - a },
    coverage: count / seg.mask.length,
  }
}

/** 按主色切出「穿着的那件衣服」：上身照里用来把衣物从皮肤/下装上分出来 */
export function colorRegion(
  img: RgbaImage,
  seg: SegmentInfo,
  colorHex: string,
): Region {
  const { data, width, height } = img
  const hex = colorHex.replace('#', '')
  const cr = parseInt(hex.slice(0, 2), 16)
  const cg = parseInt(hex.slice(2, 4), 16)
  const cb = parseInt(hex.slice(4, 6), 16)
  const mask = new Uint8Array(width * height)
  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  let count = 0
  for (let p = 0; p < mask.length; p++) {
    if (!seg.mask[p]) continue
    const i = p * 4
    const d = Math.hypot(data[i] - cr, data[i + 1] - cg, data[i + 2] - cb)
    if (d > 46) continue
    mask[p] = 1
    count++
    const x = p % width
    const y = (p - x) / width
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  if (count === 0) {
    return { mask, bbox: seg.bbox, coverage: 0 }
  }
  return {
    mask,
    bbox: { x: minX, y: minY, w: Math.max(1, maxX - minX + 1), h: Math.max(1, maxY - minY + 1) },
    coverage: count / mask.length,
  }
}

/**
 * 真人上身照：衣物的版型细节（领型、袖型、下摆弧线）被身体遮挡。
 * 能做的是「找到那件衣服的像素 → 长度与轮廓 → 颜色/图案」，松量按品类默认值，
 * 并把每一处推断的依据写进 basis。
 */
function reconstructWorn(
  img: RgbaImage,
  seg: SegmentInfo,
  sil: Silhouette,
  m: GarmentMeasurements,
  opts: ReconstructOptions,
  warnings: string[],
): Omit<GarmentReconstruction, 'elapsedMs'> {
  const category = opts.categoryHint ?? 'tee'
  const isTop = category === 'tee' || category === 'shirt' || category === 'hoodie' || category === 'sweater'
  const full: Region = { mask: seg.mask, bbox: seg.bbox, coverage: seg.coverage }

  // 种子色只取胸线附近的一条横带：那里一定是上衣，不会把头部肤色或下装算进来。
  // 直接对整人轮廓取主色时，深色上衣与深色裤子经常难分，浅色上衣又会被皮肤拉偏。
  const seedRow = opts.person?.landmarks
    ? opts.person.landmarks.chestRow
    : seg.bbox.y + seg.bbox.h * 0.35
  const bandHalf = Math.max(4, Math.round(seg.bbox.h * 0.06))
  const band = bandRegion(seg, img.width, seedRow - bandHalf, seedRow + bandHalf)
  const seed = garmentColor(img, band)
  let region = colorRegion(img, seg, seed.value)
  if (region.coverage < 0.004) {
    warnings.push('没有找到与主色一致的衣物区域，改用整人轮廓；颜色/图案可能被皮肤或下装干扰')
    region = full
  }
  const color = region === full ? seed : garmentColor(img, region)
  const pat = analyzePattern(img, region)
  const material = inferMaterial(category, pat.pattern.value, 0.3)

  const spec = baseSpec(category)
  spec.color = color.value
  spec.pattern = pat.pattern.value
  spec.patternScale = pat.patternScale.value
  spec.material = material.value

  const person = opts.person
  const cmPerPx =
    person && person.landmarks
      ? opts.personHeightCm
        ? opts.personHeightCm / Math.max(1, person.landmarks.footBottom - person.landmarks.headTop + 1)
        : person.scale.cmPerPx
      : 0

  // 衣物区域的行宽：用来给「胸围 / 腰围 / 衣长」一个照片侧的读数
  const rows: number[] = new Array(img.height).fill(0)
  for (let y = region.bbox.y; y < region.bbox.y + region.bbox.h; y++) {
    let l = -1
    let r = -1
    for (let x = region.bbox.x; x < region.bbox.x + region.bbox.w; x++) {
      if (region.mask[y * img.width + x]) {
        if (l < 0) l = x
        r = x
      }
    }
    rows[y] = l < 0 ? 0 : r - l + 1
  }
  const rowWidth = (y: number) => rows[Math.max(0, Math.min(rows.length - 1, Math.round(y)))]

  const conf = cmPerPx > 0 ? clamp(0.3 + region.coverage * 2.4, 0.3, 0.55) : 0.15

  if (cmPerPx > 0) {
    spec.length = Math.round(clamp(region.bbox.h * cmPerPx, 40, 110))
    if (isTop) {
      const chestRow = person?.landmarks
        ? person.landmarks.chestRow
        : region.bbox.y + region.bbox.h * 0.3
      const clothedChest = rowWidth(chestRow) * 2 * cmPerPx
      // 轮廓是「身体 + 衣服」，身体围度来自同一次体型拟合；差即松量
      const ease = clamp(clothedChest - (person?.params.chest ?? opts.body.chest), 0, 24)
      spec.chest = Math.round(clamp(clothedChest, 80, 140))
      spec.ease = Math.round(ease)
      spec.hem = spec.chest
    } else {
      const waistRow = person?.landmarks
        ? person.landmarks.waistRow
        : region.bbox.y + region.bbox.h * 0.12
      const hipRow = person?.landmarks ? person.landmarks.hipRow : region.bbox.y + region.bbox.h * 0.4
      const clothedWaist = rowWidth(waistRow) * 2 * cmPerPx
      const clothedHip = rowWidth(hipRow) * 2 * cmPerPx
      spec.waist = Math.round(clamp(clothedWaist, 56, 120))
      spec.hip = Math.round(clamp(clothedHip, 70, 140))
      spec.hem = spec.hip
      spec.ease = Math.round(clamp(clothedWaist - (person?.params.waist ?? opts.body.waist), 0, 24))
    }
    warnings.push('上身照里衣物与身体贴合在一起：长度与围度是「穿着的轮廓」，松量按身体围度相减得到')
  } else {
    warnings.push('没有人物身高作为比例尺，长度与围度无法换算；版型按品类默认值生成')
  }
  warnings.push('领型、袖型、下摆弧线被身体遮挡，按品类默认值生成，可在版型页调整')

  const basisLen =
    cmPerPx > 0
      ? `衣物区域高 ${region.bbox.h}px × ${cmPerPx.toFixed(3)} cm/px（按主色分割）`
      : '无比例尺，采用品类默认衣长'

  return {
    ok: true,
    photoKind: 'worn',
    spec,
    category: {
      value: category,
      confidence: opts.categoryHint ? 0.95 : 0.4,
      basis: opts.categoryHint ? '你在界面上指定的品类' : '上身照无法可靠区分类别，按 T 恤处理',
    },
    fields: {
      length: field(spec.length, conf, basisLen),
      chest: field(spec.chest, isTop ? conf : 0.2, isTop ? '衣物区域胸线宽 × 2' : '下装不使用胸围'),
      shoulder: field(spec.shoulder, 0.15, '肩线被衣物覆盖，采用默认值'),
      sleeve: field(spec.sleeve, 0.15, '袖长无法从上身照测量，采用默认值'),
      waist: field(spec.waist, isTop ? 0.2 : conf, isTop ? '上衣不约束腰围，保留默认' : '衣物区域腰线宽 × 2'),
      hip: field(spec.hip, isTop ? 0.2 : conf * 0.9, isTop ? '上衣不约束臀围，保留默认' : '衣物区域髋线宽 × 2'),
      hem: field(spec.hem, conf * 0.6, '下摆被身体遮挡，取相邻围度'),
      ease: field(spec.ease, conf * 0.8, `穿着轮廓 − 身体围度 ${isTop ? opts.body.chest : opts.body.waist}cm`),
    },
    color,
    pattern: pat.pattern,
    patternScale: pat.patternScale,
    pleats: { value: spec.pleats, confidence: 0.1, basis: '上身照无法判断褶量' },
    material,
    scale: {
      cmPerPx,
      source: cmPerPx > 0 ? `以人物身高 ${opts.personHeightCm}cm 为比例尺` : '无比例尺',
      confidence: round1(clamp(conf, 0, 0.6)),
    },
    silhouette: {
      width: m.bboxW,
      height: m.bboxH,
      aspect: round1(m.aspect),
      gapDepth: round1(m.gapDepth),
    },
    warnings: [...seg.warnings, ...warnings],
  }
}

export function reconstructGarment(
  img: RgbaImage,
  opts: ReconstructOptions,
): GarmentReconstruction {
  const t0 = performance.now()
  const seg = segment(img)
  const sil = silhouette(seg, img.width, img.height)
  const m = measure(seg, sil)
  const warnings: string[] = []

  if (seg.bbox.w < 12 || seg.bbox.h < 12) {
    return {
      ok: false,
      photoKind: opts.photoKind,
      spec: baseSpec(opts.categoryHint ?? 'tee'),
      category: { value: opts.categoryHint ?? 'tee', confidence: 0, basis: '未能识别出衣物轮廓' },
      fields: {
        length: field(68, 0, '未识别'),
        chest: field(106, 0, '未识别'),
        shoulder: field(46, 0, '未识别'),
        sleeve: field(22, 0, '未识别'),
        waist: field(80, 0, '未识别'),
        hip: field(100, 0, '未识别'),
        hem: field(106, 0, '未识别'),
        ease: field(8, 0, '未识别'),
      },
      color: { value: '#8C8578', confidence: 0, basis: '未识别' },
      pattern: { value: 'solid', confidence: 0, basis: '未识别' },
      patternScale: { value: 1, confidence: 0, basis: '未识别' },
      pleats: { value: 0, confidence: 0, basis: '未识别' },
      material: { value: 'cotton', confidence: 0, basis: '未识别' },
      scale: { cmPerPx: 0, source: '无', confidence: 0 },
      silhouette: { width: 0, height: 0, aspect: 0, gapDepth: 0 },
      warnings: [...seg.warnings, ...warnings, '没有检测到可用的衣物轮廓'],
      elapsedMs: Math.round(performance.now() - t0),
    }
  }

  const out =
    opts.photoKind === 'worn'
      ? reconstructWorn(img, seg, sil, m, opts, warnings)
      : reconstructFlat(img, seg, sil, m, opts, warnings)

  return { ...out, elapsedMs: Math.round(performance.now() - t0) }
}

// ---------------------------------------------------------------- 正背双图合并

function hexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** 两个色值的 RGB 欧氏距离；任一侧解析失败返回 null */
function hexDistance(a: string, b: string): number | null {
  const x = hexRgb(a)
  const y = hexRgb(b)
  if (!x || !y) return null
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

const MERGE_NOTE = '正背双图'

/**
 * 同一项两视加权平均。
 * 单侧置信度为 0 时直接采用另一侧——否则 0 权重会把有效值拉向 0。
 */
function blendField(
  a: FieldEstimate<number>,
  b: FieldEstimate<number>,
): FieldEstimate<number> {
  if (a.confidence <= 0 && b.confidence <= 0) return { ...a, basis: `${a.basis}（${MERGE_NOTE}）` }
  if (a.confidence <= 0) return { ...b, basis: `${b.basis}（${MERGE_NOTE}）` }
  if (b.confidence <= 0) return { ...a, basis: `${a.basis}（${MERGE_NOTE}）` }
  const w = a.confidence + b.confidence
  const value = Math.round((a.value * a.confidence + b.value * b.confidence) / w)
  return {
    value,
    // 两个独立视角互相印证，置信度按独立事件合成
    confidence: round1(clamp(1 - (1 - a.confidence) * (1 - b.confidence), 0, 0.95)),
    basis: `${MERGE_NOTE}：正面 ${a.value} 与背面 ${b.value} 按置信度加权`,
  }
}

/** 取置信度更高的那一侧 */
function pickHigher<T>(a: FieldEstimate<T>, b: FieldEstimate<T>): FieldEstimate<T> {
  return a.confidence >= b.confidence ? a : b
}

/**
 * 正背两张平铺图 → 一份结果。
 *
 * 平铺照是 2D 投影，两张图都拿不到厚度，所以这里只提高「版型参数」的可靠性：
 *  - 围度 / 长度：两视按置信度加权平均（后片不等长时会被拉回中间值）
 *  - 褶数：取较大者（多一个视角只会数得更全）
 *  - 颜色 / 图案：先做一致性校验，不一致保留置信度高的一侧并给出警告
 * 背面独有的后领口、后中缝不在 GarmentSpec 里，暂不参与建模。
 */
export function mergeReconstructions(
  front: GarmentReconstruction,
  back: GarmentReconstruction,
): GarmentReconstruction {
  // 合理性校验：同一件衣服的正背面，衣长与宽高比应当接近。
  // 偏离过大说明背面不是同一件、没平铺展开、或拍进了衣架/模特，
  // 此时宁可用正面单图，也不要把荒谬数值加权进结果。
  const lenRatio =
    front.fields.length.value > 0 && back.fields.length.value > 0
      ? back.fields.length.value / front.fields.length.value
      : 1
  const aspectRatio =
    front.silhouette.aspect > 0 && back.silhouette.aspect > 0
      ? back.silhouette.aspect / front.silhouette.aspect
      : 1
  const implausible =
    lenRatio < 0.65 || lenRatio > 1.5 || aspectRatio < 0.6 || aspectRatio > 1.65
  if (implausible) {
    return {
      ...front,
      warnings: [
        ...front.warnings,
        '背面照与正面版型差异过大（可能不是同一件衣服、没平铺展开，或拍进了衣架/模特），本次只用正面结果',
      ],
      views: { front, back },
      merged: false,
    }
  }

  const fields = {
    length: blendField(front.fields.length, back.fields.length),
    chest: blendField(front.fields.chest, back.fields.chest),
    shoulder: blendField(front.fields.shoulder, back.fields.shoulder),
    sleeve: blendField(front.fields.sleeve, back.fields.sleeve),
    waist: blendField(front.fields.waist, back.fields.waist),
    hip: blendField(front.fields.hip, back.fields.hip),
    hem: blendField(front.fields.hem, back.fields.hem),
    ease: blendField(front.fields.ease, back.fields.ease),
  }

  const warnings: string[] = []
  const seen = new Set<string>()
  for (const w of [...front.warnings, ...back.warnings]) {
    if (seen.has(w)) continue
    seen.add(w)
    warnings.push(w)
  }

  // 颜色：两视明显不一致时，说明打光/背景偏色或图案被误当底色
  const dist = hexDistance(front.color.value, back.color.value)
  let color = front.color
  if (dist !== null && dist >= 40) {
    color = pickHigher(front.color, back.color)
    warnings.push(
      `正反面主色差异较大（${front.color.value} / ${back.color.value}），已取置信度更高的 ${
        color.value === front.color.value ? '正面' : '背面'
      }`,
    )
  } else if (dist !== null) {
    color = {
      ...front.color,
      confidence: round1(clamp(1 - (1 - front.color.confidence) * (1 - back.color.confidence), 0, 0.95)),
      basis: `${MERGE_NOTE}主色一致`,
    }
  }

  // 图案：两视不一致时保留更可信的一侧，并提示说明
  const patternSame = front.pattern.value === back.pattern.value
  const pattern = patternSame
    ? {
        ...front.pattern,
        confidence: round1(clamp(1 - (1 - front.pattern.confidence) * (1 - back.pattern.confidence), 0, 0.95)),
        basis: `${MERGE_NOTE}图案一致`,
      }
    : pickHigher(front.pattern, back.pattern)
  if (!patternSame) {
    warnings.push(
      `正反面图案判断不一致（${front.pattern.value} / ${back.pattern.value}），已取更可信的一侧，请在参数页核对`,
    )
  }

  const patternScale = blendField(front.patternScale, back.patternScale)
  const material = pickHigher(front.material, back.material)
  const category = pickHigher(front.category, back.category)
  // 褶数取较大者：多一个视角只会数得更全
  const pleatsValue = Math.max(front.pleats.value, back.pleats.value)
  const pleats = {
    value: pleatsValue,
    confidence: round1(clamp(1 - (1 - front.pleats.confidence) * (1 - back.pleats.confidence), 0, 0.95)),
    basis: `${MERGE_NOTE}：取两视中较多的 ${pleatsValue} 道`,
  }

  const wScale = front.scale.confidence + back.scale.confidence
  const scale = {
    cmPerPx:
      wScale > 0
        ? round1(
            (front.scale.cmPerPx * front.scale.confidence + back.scale.cmPerPx * back.scale.confidence) /
              wScale *
              1000,
          ) / 1000
        : front.scale.cmPerPx,
    source: `${MERGE_NOTE}（${front.scale.source}）`,
    confidence: round1(clamp(1 - (1 - front.scale.confidence) * (1 - back.scale.confidence), 0, 0.95)),
  }

  const spec: GarmentSpec = {
    ...front.spec,
    category: category.value,
    color: color.value,
    pattern: pattern.value,
    patternScale: patternScale.value,
    material: material.value,
    length: fields.length.value,
    chest: fields.chest.value,
    shoulder: fields.shoulder.value,
    sleeve: fields.sleeve.value,
    waist: fields.waist.value,
    hip: fields.hip.value,
    hem: fields.hem.value,
    ease: fields.ease.value,
    pleats: pleatsValue,
  }

  return {
    ok: front.ok && back.ok,
    photoKind: front.photoKind,
    spec,
    category,
    fields,
    color,
    pattern,
    patternScale,
    pleats,
    material,
    scale,
    // 轮廓只用于说明「照片质量」，取正面（正面视图的袖展信息最完整）
    silhouette: front.silhouette,
    warnings,
    elapsedMs: front.elapsedMs + back.elapsedMs,
    views: { front, back },
    merged: true,
  }
}
