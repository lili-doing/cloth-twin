import * as THREE from 'three'
import type { GarmentSpec, MaterialKind, PatternKind } from '../types'

const cache = new Map<string, THREE.MeshPhysicalMaterial>()

/**
 * 照片贴图缓存：URL → Promise<HTMLCanvasElement>
 * 避免同一张照片在重建时重复 fetch + drawImage。
 */
const photoCanvasCache = new Map<string, Promise<HTMLCanvasElement>>()

function loadImageToCanvas(url: string): Promise<HTMLCanvasElement> {
  const cached = photoCanvasCache.get(url)
  if (cached) return cached
  const p = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      c.getContext('2d')!.drawImage(img, 0, 0)
      resolve(c)
    }
    img.onerror = () => reject(new Error('failed to load ' + url))
    img.src = url
  })
  photoCanvasCache.set(url, p)
  return p
}

/**
 * 把平铺照合成成一张 girth-based 大纹理。
 * 规则：mesh UV 的 u 绕身体一圈 [0, 1]，我们把：
 *   u ∈ [0.0, 0.25]  背面左半（镜像正面 或 backTexture）
 *   u ∈ [0.25, 0.5]  正面右半（原图）
 *   u ∈ [0.5, 0.75]  正面左半（原图镜像）
 *   u ∈ [0.75, 1.0]  背面右半（镜像正面 或 backTexture）
 * 这样正面恰好贴在身体正面区域，背面在背后。
 */
export async function buildPhotoGirthTexture(
  spec: GarmentSpec,
  coatTemplate = false,
): Promise<THREE.CanvasTexture | null> {
  if (!spec.photoTextureUrl) return null

  let frontCanvas: HTMLCanvasElement
  try {
    frontCanvas = await loadImageToCanvas(spec.photoTextureUrl)
  } catch {
    return null
  }

  let backCanvas: HTMLCanvasElement | null = null
  if (spec.backTextureUrl) {
    try {
      backCanvas = await loadImageToCanvas(spec.backTextureUrl)
    } catch { /* ignore, fall back to mirrored front */ }
  }

  if (coatTemplate) return buildCoatTemplateTexture(spec, frontCanvas, backCanvas)

  // 大纹理尺寸：高 1024，宽 2048（2:1 对应 u∈[0,1] 绕一圈，v∈[0,1] 沿长度）
  const W = 2048
  const H = 1024
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')!

  // 背景：纯色兜底（万一照片覆盖不全）
  ctx.fillStyle = spec.color || '#cccccc'
  ctx.fillRect(0, 0, W, H)

  // 把正面照片拉伸到中间 50% 宽度（u∈[0.25, 0.75]）
  const frontW = W / 2
  const frontX = W / 4
  ctx.drawImage(frontCanvas, frontX, 0, frontW, H)

  // 背面：有 backTexture 就直接放左右两边，没有就用正面水平镜像
  const leftBackX = 0
  const leftBackW = W / 4
  const rightBackX = (W * 3) / 4
  const rightBackW = W / 4
  if (backCanvas) {
    ctx.drawImage(backCanvas, leftBackX, 0, leftBackW, H)
    ctx.drawImage(backCanvas, rightBackX, 0, rightBackW, H)
  } else {
    // 水平镜像
    ctx.save()
    ctx.translate(leftBackX + leftBackW, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(frontCanvas, 0, 0, leftBackW, H)
    ctx.restore()
    ctx.save()
    ctx.translate(rightBackX + rightBackW, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(frontCanvas, 0, 0, rightBackW, H)
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(out)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/**
 * AI 外套试穿模板图集。衣身 UV 的前中线在 u=0/1，因此左右半张照片必须
 * 分放在衣身区域两端；背面没有照片时用面料色，避免把胸前 Logo 镜像到背后。
 * 袖片按平铺照中左袖的斜向中心线逐行取图，把三道杠拉直到袖轴方向。
 */
function buildCoatTemplateTexture(
  spec: GarmentSpec,
  front: HTMLCanvasElement,
  back: HTMLCanvasElement | null,
): THREE.CanvasTexture {
  const W = 2048
  const H = 1024
  const bodyW = W * 0.7
  const sleeveW = W * 0.22
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')!
  ctx.fillStyle = spec.color || '#cccccc'
  ctx.fillRect(0, 0, W, H)

  const fw = front.width
  const fh = front.height
  // 躯干照片从原衣领下方开始，避免衣领、内侧标签被拉伸到肩盖和胸前。
  const cropX = fw * 0.29
  const cropY = fh * 0.32
  const cropW = fw * 0.42
  const cropH = fh * 0.53
  // 前中线 → 右侧缝，以及左侧缝 → 前中线。
  ctx.drawImage(front, cropX + cropW / 2, cropY, cropW / 2, cropH, 0, 0, bodyW * 0.25, H)
  ctx.drawImage(front, cropX, cropY, cropW / 2, cropH, bodyW * 0.75, 0, bodyW * 0.25, H)

  if (back) {
    // 后中线在衣身 UV 的 u=0.5，左右后片分别落在 [0.25,0.75]。
    ctx.drawImage(back, cropX, cropY, cropW / 2, cropH, bodyW * 0.25, 0, bodyW * 0.25, H)
    ctx.drawImage(back, cropX + cropW / 2, cropY, cropW / 2, cropH, bodyW * 0.5, 0, bodyW * 0.25, H)
  }

  // 将斜放的左袖拉直为矩形袖片；256 行足够保留条纹边缘。
  const sleeve = document.createElement('canvas')
  sleeve.width = 512
  sleeve.height = H
  const sleeveCtx = sleeve.getContext('2d')!
  const slices = 256
  for (let i = 0; i < slices; i++) {
    const v = i / slices
    const nextV = (i + 1) / slices
    const cy = fh * (0.23 + (0.77 - 0.23) * v)
    const nextCy = fh * (0.23 + (0.77 - 0.23) * nextV)
    const cx = fw * (0.34 + (0.215 - 0.34) * v)
    const sw = fw * (0.14 + (0.13 - 0.14) * v)
    sleeveCtx.drawImage(
      front,
      cx - sw / 2,
      cy,
      sw,
      Math.max(1, nextCy - cy + 1),
      0,
      v * H,
      sleeve.width,
      H / slices + 1,
    )
  }
  // 双袖共用一份袖片；左右圆周朝向差由袖筒几何的 UV 相位校正。
  ctx.drawImage(sleeve, bodyW, 0, sleeveW, H)

  // 从照片领部区域提取深色面料的平均色，领圈用纯色而不是再次贴整张照片。
  const pixels = front
    .getContext('2d')!
    .getImageData(fw * 0.39, fh * 0.17, fw * 0.22, fh * 0.13).data
  let red = 0
  let green = 0
  let blue = 0
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    if (Math.max(r, g, b) >= 215 || Math.max(r, g, b) - Math.min(r, g, b) < 20) continue
    red += r
    green += g
    blue += b
    count++
  }
  ctx.fillStyle = count
    ? `rgb(${Math.round(red / count)}, ${Math.round(green / count)}, ${Math.round(blue / count)})`
    : spec.color || '#cccccc'
  ctx.fillRect(W * 0.94, 0, W * 0.06, H)

  const tex = new THREE.CanvasTexture(out)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

interface Physical {
  roughness: number
  sheen: number
  sheenRoughness: number
  clearcoat?: number
}

const PHYSICAL: Record<MaterialKind, Physical> = {
  cotton: { roughness: 0.88, sheen: 0.35, sheenRoughness: 0.85 },
  polyester: { roughness: 0.52, sheen: 0.62, sheenRoughness: 0.35 },
  wool: { roughness: 0.95, sheen: 0.75, sheenRoughness: 0.9 },
  denim: { roughness: 0.92, sheen: 0.18, sheenRoughness: 0.8 },
  silk: { roughness: 0.3, sheen: 0.9, sheenRoughness: 0.22, clearcoat: 0.15 },
  leather: { roughness: 0.42, sheen: 0.05, sheenRoughness: 0.6, clearcoat: 0.4 },
  blend: { roughness: 0.76, sheen: 0.45, sheenRoughness: 0.6 },
}

function hexToRgb(hex: string) {
  const h = hex.replace('#', '')
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  }
}

function shade(hex: string, amount: number) {
  const { r, g, b } = hexToRgb(hex)
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * amount)))
  return `rgb(${f(r)},${f(g)},${f(b)})`
}

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function drawPattern(ctx: CanvasRenderingContext2D, size: number, spec: GarmentSpec) {
  const { color, pattern, material } = spec
  ctx.fillStyle = color
  ctx.fillRect(0, 0, size, size)

  const rand = seeded(7)

  // 底色相对亮度：决定波点/碎花用深色还是浅色
  const { r, g, b } = hexToRgb(color)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const lightOnDark = lum < 0.5

  switch (pattern) {
    case 'stripe': {
      // 实物衬衫是横条纹（沿水平方向），不是竖条纹。
      const n = 8
      const w = size / n
      for (let i = 0; i < n; i++) {
        if (i % 2 === 1) continue
        ctx.fillStyle = shade(color, 0.82)
        ctx.fillRect(0, i * w, size, w)
      }
      break
    }
    case 'check': {
      const n = 6
      const w = size / n
      ctx.fillStyle = shade(color, 0.78)
      for (let i = 0; i < n; i += 2) ctx.fillRect(i * w, 0, w, size)
      ctx.globalAlpha = 0.55
      ctx.fillStyle = shade(color, 0.55)
      for (let i = 1; i < n; i += 2) ctx.fillRect(0, i * w, size, w)
      ctx.globalAlpha = 1
      break
    }
    case 'denim': {
      ctx.strokeStyle = shade(color, 1.22)
      ctx.lineWidth = 1.6
      for (let i = -size; i < size * 2; i += 5) {
        ctx.beginPath()
        ctx.moveTo(i, 0)
        ctx.lineTo(i + size, size)
        ctx.stroke()
      }
      break
    }
    case 'knit': {
      ctx.strokeStyle = shade(color, 0.84)
      ctx.lineWidth = 2
      for (let i = 0; i < size; i += 6) {
        ctx.beginPath()
        ctx.moveTo(i, 0)
        ctx.lineTo(i, size)
        ctx.stroke()
      }
      ctx.strokeStyle = shade(color, 1.1)
      ctx.lineWidth = 1
      for (let i = 3; i < size; i += 6) {
        ctx.beginPath()
        ctx.moveTo(i, 0)
        ctx.lineTo(i, size)
        ctx.stroke()
      }
      break
    }
    case 'dot': {
      // 实物波点裙是深底浅白点。原先一律 shade(color, 0.75)（比底色深），
      // 藏青底上画出深靛点几乎看不见。改成按底色亮度自动选深浅。
      ctx.fillStyle = lightOnDark ? shade(color, 1.35) : shade(color, 0.72)
      const step = size / 8
      for (let y = step / 2; y < size; y += step) {
        for (let x = step / 2; x < size; x += step) {
          ctx.beginPath()
          ctx.arc(x, y, step * 0.18, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    case 'floral': {
      // 按用户新参考图重绘：浅杏底上是棕灰色系的小碎花，
      // 线描玫瑰（空心叠瓣）+ 实心棕玫瑰 + 五瓣小花 + 浆果点 + 对生叶枝，
      // 大小错落、密布但不成网格。不再出现粉/红色。
      const ink = '#8B6F5A'
      const mid = '#A98B72'
      const pale = '#C8B39C'
      const leaf = '#9C8570'
      const step = size / 6

      // 对生叶枝：细弯枝两侧排 3 对椭圆叶
      const sprig = (r: number) => {
        ctx.strokeStyle = leaf
        ctx.lineWidth = Math.max(0.8, r * 0.08)
        ctx.beginPath()
        ctx.moveTo(-r * 1.5, 0)
        ctx.quadraticCurveTo(0, r * 0.18, r * 1.5, -r * 0.06)
        ctx.stroke()
        ctx.fillStyle = leaf
        for (let i = 0; i < 3; i++) {
          const x = -r + i * r * 0.95
          for (const side of [-1, 1]) {
            ctx.beginPath()
            ctx.ellipse(x, side * r * 0.32, r * 0.34, r * 0.15, side * 0.5, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }
      // 线描玫瑰：三层空心弧瓣 + 花心圈，参考图里最多的那种
      const outlineRose = (r: number) => {
        ctx.strokeStyle = ink
        ctx.lineWidth = Math.max(0.9, r * 0.11)
        const layers = [
          { n: 6, rad: 1.0, phase: 0 },
          { n: 5, rad: 0.68, phase: 0.3 },
          { n: 4, rad: 0.4, phase: 0.6 },
        ]
        for (const L of layers) {
          for (let p = 0; p < L.n; p++) {
            const a = (p / L.n) * Math.PI * 2 + L.phase
            ctx.beginPath()
            ctx.ellipse(
              Math.cos(a) * r * L.rad,
              Math.sin(a) * r * L.rad,
              r * 0.42 * L.rad,
              r * 0.33 * L.rad,
              a,
              0,
              Math.PI * 2,
            )
            ctx.stroke()
          }
        }
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2)
        ctx.stroke()
      }
      // 实心玫瑰：外淡内深三层叠瓣
      const solidRose = (r: number) => {
        const layers = [
          { n: 7, rad: 1.0, col: pale },
          { n: 6, rad: 0.7, col: mid },
          { n: 5, rad: 0.42, col: ink },
        ]
        for (const L of layers) {
          ctx.fillStyle = L.col
          for (let p = 0; p < L.n; p++) {
            const a = (p / L.n) * Math.PI * 2
            ctx.beginPath()
            ctx.ellipse(
              Math.cos(a) * r * L.rad,
              Math.sin(a) * r * L.rad,
              r * 0.43 * L.rad,
              r * 0.35 * L.rad,
              a,
              0,
              Math.PI * 2,
            )
            ctx.fill()
          }
        }
      }
      const tinyFlower = (r: number) => {
        ctx.fillStyle = mid
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2
          ctx.beginPath()
          ctx.ellipse(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.42, r * 0.3, a, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = ink
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2)
        ctx.fill()
      }
      const berries = (r: number) => {
        ctx.strokeStyle = leaf
        ctx.lineWidth = Math.max(0.8, r * 0.09)
        ctx.beginPath()
        ctx.moveTo(-r, r * 0.5)
        ctx.quadraticCurveTo(0, 0, r, -r * 0.5)
        ctx.stroke()
        ctx.fillStyle = mid
        for (const [x, y, s] of [
          [-r * 0.7, r * 0.35, 0.2],
          [-r * 0.1, r * 0.05, 0.24],
          [r * 0.55, -r * 0.3, 0.19],
          [r * 0.9, -r * 0.48, 0.15],
        ]) {
          ctx.beginPath()
          ctx.arc(x, y, r * s, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      for (let gy = 0; gy < 6; gy++) {
        for (let gx = 0; gx < 6; gx++) {
          const cx = gx * step + step * (0.2 + rand() * 0.6)
          const cy = gy * step + step * (0.2 + rand() * 0.6)
          const r = step * (0.17 + rand() * 0.08)
          ctx.save()
          ctx.translate(cx, cy)
          ctx.rotate(rand() * Math.PI * 2)
          const pick = rand()
          if (pick < 0.32) outlineRose(r)
          else if (pick < 0.56) solidRose(r * 0.92)
          else if (pick < 0.82) {
            sprig(r * 1.1)
            tinyFlower(r * 0.5)
          } else berries(r)
          ctx.restore()
        }
      }
      break
    }
    default:
      break
  }

  // 织物微纹理：细噪声，让纯色不至于像塑料
  const density = pattern === 'solid' ? 0.05 : 0.035
  const img = ctx.getImageData(0, 0, size, size)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 255 * density
    img.data[i] += n
    img.data[i + 1] += n
    img.data[i + 2] += n
  }
  ctx.putImageData(img, 0, 0)

  if (material === 'denim') {
    ctx.fillStyle = 'rgba(255,255,255,0.03)'
    for (let i = 0; i < 40; i++) {
      ctx.fillRect(rand() * size, rand() * size, 1, rand() * 6)
    }
  }
}

function makeTexture(spec: GarmentSpec, reps: { u: number; v: number }): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  drawPattern(ctx, size, spec)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.repeat.set(reps.u, reps.v)
  tex.center.set(0.5, 0.5)
  return tex
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** 图案一个重复单元对应的布料边长（厘米） */
const PATTERN_TILE_CM: Record<PatternKind, number> = {
  // 条纹单元含 8 条，条距约 1.2cm
  stripe: 9.6,
  // 格纹单元含 6 格，格约 1.5cm
  check: 9,
  dot: 10,
  knit: 14,
  // 牛仔斜纹每 5px 一条，单元 6cm 时纹路约 1.2mm
  denim: 6,
  solid: 12,
  // 碎花 6x6 网格，花距约 3cm
  floral: 18,
}

/** 图案重复次数需要的衣服尺寸（厘米） */
export interface FabricDims {
  /** 横向一圈的周长：横向 UV 是 0→1 绕一圈 */
  girthCm: number
  /** 纵向衣长：纵向 UV 是 0→1 贯穿整件 */
  lengthCm: number
}

/**
 * 图案重复次数。
 *
 * 原先每种图案写死 3 / 2.5 / 2 / 4 次，与衣服多大无关：一件下摆 176cm 的裙子
 * 和一件胸围 92cm 的 T 恤铺同样数量的条纹，于是大件的条纹粗、小件的细，
 * 和实物永远对不上。这里改成按厘米折算——同一图案单元在任何尺码上占同样的
 * 布料长度，尺码越大重复次数越多。
 *
 * patternScale 也不再是"倍乘重复次数"（那会让 1.4 的粗棒针反而更密），
 * 而是缩放图案单元本身的物理尺寸，与档案里的"图案周期"语义一致。
 */
function patternRepeats(spec: GarmentSpec, dims: FabricDims) {
  const scale = Math.max(0.4, spec.patternScale)
  const tile = PATTERN_TILE_CM[spec.pattern] * scale
  return {
    u: clamp(dims.girthCm / tile, 1, 40),
    v: clamp(dims.lengthCm / tile, 1, 40),
  }
}

/**
 * 织物褶皱凹凸图。
 *
 * 原先凹凸贴图直接复用颜色贴图，纯色衣服等于没有任何起伏——布料看起来是硬壳。
 * 这里单独画一层低频柔和起伏（竖向褶皱 + 斜向轻压 + 细噪声），
 * 在灯光下能读出"布在悬垂"的松弛感；周期取 256 的整数分频，接缝处连续。
 */
function makeBump(reps: { u: number; v: number }): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const rand = seeded(11)
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * Math.PI * 2
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * Math.PI * 2
      const fold = Math.sin(fx * 8 + Math.sin(fy * 3) * 1.2)
      const crease = Math.sin(fx * 17 + fy * 11)
      const n = (rand() - 0.5) * 22
      const v = 128 + fold * 26 + crease * 12 + n
      const i = (y * size + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.repeat.set(reps.u, reps.v)
  return tex
}

export function createFabricMaterial(
  spec: GarmentSpec,
  dims: FabricDims = { girthCm: spec.chest, lengthCm: spec.length },
  /** 路径 B：平铺照贴图覆盖，会替换程序化 canvas */
  photoTex?: THREE.Texture | null,
): THREE.MeshPhysicalMaterial {
  const reps = patternRepeats(spec, dims)
  const keyParts = [
    spec.color,
    spec.pattern,
    spec.patternScale,
    spec.material,
    spec.category,
    Math.round(dims.girthCm),
    Math.round(dims.lengthCm),
  ]
  if (photoTex) {
    // 照片贴图材质按 URL 缓存，避免重复加载（photoTex 对象不是字符串，用 URL 拼 key）
    const template = !!spec.aiModelUrl && spec.category === 'coat'
    keyParts.push((template ? 'PHOTO_TRYON:' : 'PHOTO:') + (spec.photoTextureUrl ?? spec.color))
  }
  const key = keyParts.join('|')
  const hit = cache.get(key)
  if (hit) return hit

  const phys = PHYSICAL[spec.material]
  // 路径 B：照片贴图覆盖程序化 canvas。bump 仍然用程序化的，
  // 因为平铺照没有真实凹凸法线信息，程序化 bump 能保留一点织物质感。
  const map = photoTex ?? makeTexture(spec, reps)
  const bump = photoTex ? makeBumpForPhoto(spec) : makeBump(reps)

  const material = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: photoTex ? 0.004 : spec.material === 'leather' ? 0.02 : 0.011,
    roughness: photoTex ? 0.85 : phys.roughness,
    metalness: 0,
    sheen: phys.sheen,
    sheenRoughness: phys.sheenRoughness,
    sheenColor: new THREE.Color(spec.color).lerp(new THREE.Color('#ffffff'), 0.3),
    clearcoat: phys.clearcoat ?? 0,
    clearcoatRoughness: 0.6,
    side: THREE.DoubleSide,
  })
  cache.set(key, material)
  return material
}

/**
 * 照片贴图材质的 bump：很轻，避免程序化 bump 和照片上的图案冲突。
 * 只给一点点随机起伏，让布料看起来不是塑料。
 */
function makeBumpForPhoto(spec: GarmentSpec): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const imgData = ctx.createImageData(size, size)
  for (let i = 0; i < imgData.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 16
    imgData.data[i] = v
    imgData.data[i + 1] = v
    imgData.data[i + 2] = v
    imgData.data[i + 3] = 255
  }
  ctx.putImageData(imgData, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.repeat.set(6, 6)
  return tex
}

export function mannequinMaterial(): THREE.MeshStandardMaterial {
  // 比纸面略深的暖灰：白色衣物才有对比，否则白衬衫会"消失"在白模特上
  return new THREE.MeshStandardMaterial({
    color: '#BDB3A4',
    roughness: 0.92,
    metalness: 0,
  })
}

export function clearMaterialCache() {
  for (const m of cache.values()) {
    m.map?.dispose()
    m.bumpMap?.dispose()
    m.dispose()
  }
  cache.clear()
}
