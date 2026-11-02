import * as THREE from 'three'
import type { GarmentSpec, MaterialKind, PatternKind } from '../types'

const cache = new Map<string, THREE.MeshPhysicalMaterial>()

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
      // 小碎花：在底色上散布多色小花。每朵花 = 中心 + 5 片花瓣，
      // 颜色从粉/绿/黄/橙中随机，模拟茶歇裙的田园碎花。
      const flowerColors = ['#D98C8C', '#7FA87A', '#E8C468', '#C97B5A', '#B07FA8']
      const step = size / 6
      for (let gy = 0; gy < 6; gy++) {
        for (let gx = 0; gx < 6; gx++) {
          const cx = gx * step + step * (0.3 + rand() * 0.4)
          const cy = gy * step + step * (0.3 + rand() * 0.4)
          const petalColor = flowerColors[Math.floor(rand() * flowerColors.length)]
          const petalR = step * 0.11
          // 5 片花瓣
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2
            const px = cx + Math.cos(a) * petalR * 0.9
            const py = cy + Math.sin(a) * petalR * 0.9
            ctx.fillStyle = petalColor
            ctx.beginPath()
            ctx.arc(px, py, petalR * 0.7, 0, Math.PI * 2)
            ctx.fill()
          }
          // 花心
          ctx.fillStyle = lightOnDark ? '#F5E6A8' : '#C9A84A'
          ctx.beginPath()
          ctx.arc(cx, cy, petalR * 0.45, 0, Math.PI * 2)
          ctx.fill()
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
): THREE.MeshPhysicalMaterial {
  const reps = patternRepeats(spec, dims)
  const key = [
    spec.color,
    spec.pattern,
    spec.patternScale,
    spec.material,
    spec.category,
    Math.round(dims.girthCm),
    Math.round(dims.lengthCm),
  ].join('|')
  const hit = cache.get(key)
  if (hit) return hit

  const phys = PHYSICAL[spec.material]
  const map = makeTexture(spec, reps)
  const bump = makeBump(reps)

  const material = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: spec.material === 'leather' ? 0.02 : 0.011,
    roughness: phys.roughness,
    metalness: 0,
    sheen: phys.sheen,
    sheenRoughness: phys.sheenRoughness,
    // 丝光混白原先是 0.55，会把藏青、驼色这类中深色整体拉灰；
    // 降到 0.3 只保留绒面反光，颜色不再被冲淡
    sheenColor: new THREE.Color(spec.color).lerp(new THREE.Color('#ffffff'), 0.3),
    clearcoat: phys.clearcoat ?? 0,
    clearcoatRoughness: 0.6,
    side: THREE.DoubleSide,
  })
  cache.set(key, material)
  return material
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
