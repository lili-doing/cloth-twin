import * as THREE from 'three'
import { MeshBuilder } from './builder'
import { armRadius, legRadius } from './mannequin'
import type { BodyRig, SkinWeight } from './skeleton'
import type { GarmentSpec } from '../types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

export const isTop = (c: GarmentSpec['category']) => c === 'tee' || c === 'shirt' || c === 'hoodie'

interface RingResult {
  indices: number[]
  points: THREE.Vector3[]
}

function makeRing(
  b: MeshBuilder,
  points: THREE.Vector3[],
  weights: SkinWeight[],
  v: number,
): RingResult {
  const indices: number[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    indices.push(b.addVertex(p, i / points.length, v, weights))
  }
  return { indices, points }
}

/**
 * 面料与皮肤的最小间隙（米，半径方向）。
 * 只用来避免衣物与人体 z-fighting，不参与「松量」——spec.ease 才是成衣胸围
 * 与身体胸围的差。早先这里用 0.014（1.4cm/侧），会让椭圆周长凭空多出约
 * 8.8cm：界面报告 106cm 的胸围，网格实际是 114cm，相当于虚报了一个尺码。
 */
const FABRIC_CLEARANCE = 0.002

/** 衣物截面半径：人体半径 + 松量，腰线以下转为盖过下装的垂坠轮廓 */
function garmentRadius(rig: BodyRig, spec: GarmentSpec, y: number) {
  const lm = rig.lm
  const ease = spec.ease / 100 / (2 * Math.PI)
  const body = rig.radiusAt(y)
  const baseRx = body.rx + ease + FABRIC_CLEARANCE
  const baseRz = body.rz + ease + FABRIC_CLEARANCE
  // 上衣要压在下装外面。松量小的上衣（真丝衬衫 4cm）单独靠 ease 盖不住宽松牛仔裤，
  // 所以腰线以下给一个与自身松量无关的最小垂坠量。
  const drapeEase = Math.max(ease, 0.02)
  const belowWaist = smooth((lm.waistY - y) / (0.16 * lm.H))
  const hangRx = lm.hipR.rx + drapeEase + 0.03
  const hangRz = lm.hipR.rz + drapeEase + 0.03
  return {
    rx: lerp(baseRx, Math.max(baseRx, hangRx), belowWaist),
    rz: lerp(baseRz, Math.max(baseRz, hangRz), belowWaist),
    ease,
  }
}

/** 衣长以肩点为基准向下量 */
function hemFromLength(rig: BodyRig, spec: GarmentSpec) {
  const lm = rig.lm
  return clamp(lm.shoulderY - spec.length / 100, lm.crotchY - 0.14 * lm.H, lm.shoulderY - 0.12 * lm.H)
}

export function buildGarment(
  rig: BodyRig,
  spec: GarmentSpec,
  material: THREE.Material,
): THREE.SkinnedMesh {
  const b = new MeshBuilder(rig.boneIndex)
  if (isTop(spec.category)) buildTop(b, rig, spec)
  else if (spec.category === 'pants') buildPants(b, rig, spec)
  else buildSkirt(b, rig, spec)

  const geometry = b.build()
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = `garment-${spec.category}`
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton)
  return mesh
}

function buildTop(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 48
  const ease = spec.ease / 100 / (2 * Math.PI)
  const hemY = hemFromLength(rig, spec)
  const shoulderY = lm.shoulderY
  const rows = 26

  const weightAt = (y: number) => rig.torsoWeights(y)

  // 主筒身
  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(hemY, shoulderY, t)
    const r = garmentRadius(rig, spec, y)
    const drape = smooth((lm.hipY - y) / (0.22 * H)) * 0.018
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const m = 1 + drape * Math.sin(theta * 7 + 0.6)
      points.push(
        new THREE.Vector3(Math.sin(theta) * r.rx * m, y, Math.cos(theta) * r.rz * m),
      )
    }
    const ring = makeRing(b, points, weightAt(y), t)
    if (prev) b.bridge(prev.indices, ring.indices)
    prev = ring
  }

  // 肩部收口 → 领口：沿肩线自然升起，而非在 3cm 内硬收成方肩
  const capRows = 9
  const shR = garmentRadius(rig, spec, shoulderY)
  const neckX = lm.neckR.rx + ease * 0.55 + 0.008
  const neckZ = lm.neckR.rz + ease * 0.55 + 0.008
  const rise = Math.max(0.03 * H, lm.neckY - shoulderY)
  const vDepth = spec.collar === 'v' ? 0.075 * H : 0
  let last: RingResult | null = prev

  for (let k = 1; k <= capRows; k++) {
    const s = k / capRows
    const e = smooth(s)
    const y = shoulderY + rise * e
    const rx = lerp(shR.rx, neckX, e)
    const rz = lerp(shR.rz, neckZ, e)
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const front = Math.max(0, Math.cos(theta))
      const dip = k === capRows ? vDepth * front ** 2.2 : 0
      points.push(new THREE.Vector3(Math.sin(theta) * rx, y - dip, Math.cos(theta) * rz))
    }
    const ring = makeRing(b, points, weightAt(shoulderY), s)
    if (last) b.bridge(last.indices, ring.indices)
    last = ring
  }

  // 领口滚边：三圈向上并先外扩再收，形成有厚度的领圈
  if (last) {
    const bandH = spec.collar === 'band' ? 0.018 * H : spec.collar === 'hood' ? 0.026 * H : 0.008 * H
    const flare = spec.collar === 'band' ? 1.18 : spec.collar === 'hood' ? 1.1 : 1.06
    const ribRows = 3
    let ribPrev = last
    for (let k = 1; k <= ribRows; k++) {
      const s = k / ribRows
      const scale = 1 + (flare - 1) * Math.sin(s * Math.PI * 0.8)
      const dy = bandH * s
      const points = last.points.map(
        (p) => new THREE.Vector3(p.x * scale, p.y + dy, p.z * scale),
      )
      const ring = makeRing(b, points, weightAt(shoulderY), 1 + s * 0.05)
      b.bridge(ribPrev.indices, ring.indices)
      ribPrev = ring
    }

    if (spec.collar === 'hood') {
      addRollCollar(b, rig, ribPrev.points, weightAt(shoulderY))
    }
  }

  // 袖子
  const sleeveLen = spec.sleeve / 100
  if (sleeveLen > 0.02) {
    for (const side of ['L', 'R'] as const) {
      const { origin, dir, length } = rig.armAxis(side)
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
      const up = new THREE.Vector3().crossVectors(dir, right).normalize()
      const tEnd = clamp(sleeveLen / lm.armLen, 0.18, 1.04)
      const rowsS = 16
      let prevS: RingResult | null = null
      let firstS: RingResult | null = null
      for (let j = 0; j <= rowsS; j++) {
        const t = lerp(-0.02, tEnd, j / rowsS)
        const base = armRadius(H, lm, t)
        const r = base + ease * 0.85 + 0.005
        const center = origin.clone().addScaledVector(dir, t * length)
        const points: THREE.Vector3[] = []
        for (let i = 0; i < 22; i++) {
          const theta = (i / 22) * Math.PI * 2
          points.push(
            center
              .clone()
              .addScaledVector(right, Math.cos(theta) * r)
              .addScaledVector(up, Math.sin(theta) * r),
          )
        }
        const ring = makeRing(b, points, rig.armWeights(Math.max(0, t), side), j / rowsS)
        if (prevS) b.bridge(prevS.indices, ring.indices)
        else firstS = ring
        prevS = ring
      }
      if (firstS) b.cap(firstS.indices, rig.armWeights(0, side), true)
      if (prevS) b.cap(prevS.indices, rig.armWeights(tEnd, side))
    }
  }
}

function addRollCollar(b: MeshBuilder, rig: BodyRig, edge: THREE.Vector3[], weights: SkinWeight[]) {
  const lm = rig.lm
  const tubeR = 0.022 * lm.H
  const segs = 12
  let prev: number[] | null = null
  for (let i = 0; i < edge.length; i++) {
    const p = edge[i]
    const next = edge[(i + 1) % edge.length]
    const tangent = next.clone().sub(p).normalize()
    const outward = new THREE.Vector3(p.x, 0, p.z).normalize()
    const normal = new THREE.Vector3().crossVectors(tangent, outward).normalize()
    const ring: number[] = []
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2
      const pos = p
        .clone()
        .addScaledVector(outward, Math.cos(a) * tubeR * 0.6)
        .addScaledVector(normal, Math.sin(a) * tubeR)
      ring.push(b.addVertex(pos, i / edge.length, k / segs, weights))
    }
    if (prev) b.bridge(prev, ring, false)
    prev = ring
  }
}

function buildPants(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 40
  const ease = spec.ease / 100 / (2 * Math.PI)
  const waistY = lm.waistY + 0.01 * H
  const hemY = clamp(waistY - spec.length / 100, lm.ankleY - 0.02 * H, lm.kneeY)
  const splitY = lm.crotchY + 0.02 * H

  // ---- 髋部：单筒，从腰到分腿点 ----
  const hipRows = 12
  const hipBottom = splitY - 0.05 * H
  let prev: RingResult | null = null
  let hipFirst: RingResult | null = null
  for (let j = 0; j <= hipRows; j++) {
    const t = j / hipRows
    const y = lerp(waistY, hipBottom, t)
    const r = rig.radiusAt(y)
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      points.push(
        new THREE.Vector3(
          Math.sin(theta) * (r.rx + ease + 0.004),
          y,
          Math.cos(theta) * (r.rz + ease + 0.004),
        ),
      )
    }
    const ring = makeRing(b, points, rig.torsoWeights(y), t)
    if (prev) b.bridge(ring.indices, prev.indices)
    else hipFirst = ring
    prev = ring
  }
  if (hipFirst) b.cap(hipFirst.indices, rig.torsoWeights(waistY))
  if (prev) b.cap(prev.indices, rig.torsoWeights(hipBottom), true)

  // ---- 分腿：从髋部内部起筒，往下到裤脚 ----
  const rows = 26
  const xLeg = lm.hipR.rx * 0.46
  const thighR = 0.052 * H * (1 + rig.params.build * 0.14)
  const cuffR = 0.036 * H
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1
    let prevLeg: RingResult | null = null
    let legFirst: RingResult | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = lerp(splitY, hemY, t)
      const st = smooth(t)
      // 裤管不能贴着腿收，直筒版型靠这条下限维持
      const straight = lerp(thighR, cuffR, Math.pow(st, 0.85))
      const base = Math.max(legRadius(H, rig.params.build, lm, y, t), straight)
      const cx = sign * lerp(xLeg, xLeg * 0.92, st)
      const r = base + ease + 0.002
      const kneePinch = Math.exp(-Math.pow((y - lm.kneeY) / (0.06 * H), 2)) * 0.04
      const points: THREE.Vector3[] = []
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        const m = 1 - kneePinch
        points.push(new THREE.Vector3(cx + Math.sin(theta) * r * m, y, Math.cos(theta) * r * m))
      }
      const weights = pantsWeights(rig, y, side, waistY, hemY)
      const ring = makeRing(b, points, weights, t)
      if (prevLeg) b.bridge(ring.indices, prevLeg.indices)
      else legFirst = ring
      prevLeg = ring
    }
    if (legFirst) b.cap(legFirst.indices, pantsWeights(rig, splitY, side, waistY, hemY))
    if (prevLeg) b.cap(prevLeg.indices, pantsWeights(rig, hemY, side, waistY, hemY), true)
  }
}

function pantsWeights(
  rig: BodyRig,
  y: number,
  side: 'L' | 'R',
  waistY: number,
  hemY: number,
): SkinWeight[] {
  const t = clamp((waistY - y) / (waistY - hemY || 1), 0, 1)
  const chain = ['hips', `thigh${side}`, `shin${side}`, `foot${side}`]
  const x = t * (chain.length - 1)
  const i0 = Math.min(chain.length - 2, Math.floor(x))
  const f = smooth(x - i0)
  if (f <= 0.001) return [{ bone: chain[i0], w: 1 }]
  if (f >= 0.999) return [{ bone: chain[i0 + 1], w: 1 }]
  return [
    { bone: chain[i0], w: 1 - f },
    { bone: chain[i0 + 1], w: f },
  ]
}

function buildSkirt(b: MeshBuilder, rig: BodyRig, spec: GarmentSpec) {
  const lm = rig.lm
  const H = lm.H
  const SEG = 64
  const ease = spec.ease / 100 / (2 * Math.PI)
  const waistY = lm.waistY + 0.012 * H
  const hemY = clamp(waistY - spec.length / 100, lm.kneeY - 0.05 * H, waistY - 0.12 * H)
  const rows = 20
  const hemR = Math.max(spec.hem / 100 / (2 * Math.PI), lm.hipR.rx + 0.04)
  const pleats = Math.max(0, Math.round(spec.pleats))
  const weights = rig.torsoWeights(waistY)

  let prev: RingResult | null = null
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const y = lerp(waistY, hemY, t)
    const r = lerp(lm.waistR.rx * 0.98 + ease, hemR, Math.pow(t, 0.9))
    const rz = lerp(lm.waistR.rz * 0.98 + ease, hemR * 0.86, Math.pow(t, 0.9))
    const pleatAmp = pleats > 0 ? 0.055 * smooth(t) : 0
    const points: THREE.Vector3[] = []
    for (let i = 0; i < SEG; i++) {
      const theta = (i / SEG) * Math.PI * 2
      const m = 1 + pleatAmp * Math.cos(theta * pleats)
      points.push(new THREE.Vector3(Math.sin(theta) * r * m, y, Math.cos(theta) * rz * m))
    }
    const ring = makeRing(b, points, weights, t)
    if (prev) b.bridge(ring.indices, prev.indices)
    prev = ring
  }
}
