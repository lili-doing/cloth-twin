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

  switch (pattern) {
    case 'stripe': {
      const n = 8
      const w = size / n
      for (let i = 0; i < n; i++) {
        if (i % 2 === 1) continue
        ctx.fillStyle = shade(color, 0.82)
        ctx.fillRect(i * w, 0, w, size)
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
      ctx.fillStyle = shade(color, 0.75)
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

function makeTexture(spec: GarmentSpec): THREE.CanvasTexture {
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
  const s = Math.max(0.4, spec.patternScale)
  const repeat = patternRepeat(spec.pattern) * s
  tex.repeat.set(repeat, repeat)
  return tex
}

function patternRepeat(pattern: PatternKind) {
  switch (pattern) {
    case 'stripe':
      return 3
    case 'check':
      return 2.5
    case 'dot':
      return 2
    case 'knit':
      return 4
    case 'denim':
      return 2
    default:
      return 1.4
  }
}

export function createFabricMaterial(spec: GarmentSpec): THREE.MeshPhysicalMaterial {
  const key = [
    spec.color,
    spec.pattern,
    spec.patternScale,
    spec.material,
    spec.category,
  ].join('|')
  const hit = cache.get(key)
  if (hit) return hit

  const phys = PHYSICAL[spec.material]
  const map = makeTexture(spec)
  const bump = makeTexture(spec)
  bump.colorSpace = THREE.NoColorSpace

  const material = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: spec.material === 'leather' ? 0.02 : 0.008,
    roughness: phys.roughness,
    metalness: 0,
    sheen: phys.sheen,
    sheenRoughness: phys.sheenRoughness,
    sheenColor: new THREE.Color(spec.color).lerp(new THREE.Color('#ffffff'), 0.55),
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
