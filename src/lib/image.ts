export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export async function fileToCompressedDataUrl(file: File, max = 900): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const scale = Math.min(1, max / Math.max(img.width, img.height))
    const w = Math.round(img.width * scale)
    const h = Math.round(img.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function toHex(r: number, g: number, b: number) {
  const f = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${f(r)}${f(g)}${f(b)}`.toUpperCase()
}

/** 主色提取：对缩小后的像素做粗量化投票，跳过接近白/黑的背景 */
export async function dominantColor(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl)
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)

  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>()
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    const lum = (r + g + b) / 3
    if (lum > 246 || lum < 12) continue
    if (sat < 0.06 && lum > 225) continue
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
  }

  let best: { r: number; g: number; b: number; n: number } | null = null
  for (const b of buckets.values()) {
    if (!best || b.n > best.n) best = b
  }
  if (!best) return '#8C8578'
  return toHex(best.r / best.n, best.g / best.n, best.b / best.n)
}

export interface BodyEstimate {
  height: number
  shoulder: number
  chest: number
  waist: number
  hip: number
  build: number
  confidence: number
  subjectRatio: number
}

/**
 * 从单张全身照粗估体型。
 * 做法：以四角均值为背景色，抠出前景包围盒，用包围盒长宽比映射身高与体型。
 * 这是可解释的几何估计，不是人体重建——置信度会如实反映这一点。
 */
export async function estimateBodyFromImage(dataUrl: string): Promise<BodyEstimate> {
  const img = await loadImage(dataUrl)
  const W = 120
  const H = Math.round((img.height / img.width) * W)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = Math.min(240, H)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)

  const corner = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return [data[i], data[i + 1], data[i + 2]]
  }
  const corners = [corner(1, 1), corner(width - 2, 1), corner(1, height - 2), corner(width - 2, height - 2)]
  const bg = corners.reduce(
    (acc, c) => [acc[0] + c[0] / 4, acc[1] + c[1] / 4, acc[2] + c[2] / 4],
    [0, 0, 0],
  )

  let minX = width
  let maxX = 0
  let minY = height
  let maxY = 0
  let count = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const dr = data[i] - bg[0]
      const dg = data[i + 1] - bg[1]
      const db = data[i + 2] - bg[2]
      if (Math.sqrt(dr * dr + dg * dg + db * db) > 46) {
        count++
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const ratio = bh / bw
  const coverage = count / (width * height)

  const heightCm = Math.min(196, Math.max(152, 152 + (ratio - 2.2) * 22))
  const build = Math.min(1, Math.max(0.1, (1 / ratio) * 1.9 - 0.28))
  const shoulder = Math.round(38 + build * 12)
  const chest = Math.round(80 + build * 30 + (heightCm - 172) * 0.4)
  const waist = Math.round(chest * 0.82)
  const hip = Math.round(chest * 1.02)
  const confidence = Math.min(0.82, 0.42 + coverage * 0.55)

  return {
    height: Math.round(heightCm),
    shoulder,
    chest,
    waist,
    hip,
    build: Math.round(build * 100) / 100,
    confidence: Math.round(confidence * 100) / 100,
    subjectRatio: Math.round(ratio * 100) / 100,
  }
}
