import * as THREE from 'three'
import { MeshBuilder, ellipseRing } from './builder'
import type { BodyRig, SkinWeight } from './skeleton'

const SEG = 44

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)

/** 参数化人体模特：所有截面由 BodyRig 的同一套半径函数驱动 */
export function buildMannequinGeometry(rig: BodyRig): THREE.BufferGeometry {
  const { lm, params } = rig
  const b = new MeshBuilder(rig.boneIndex)
  const H = lm.H

  // ---- 躯干：一直收到脖子，避免肩部出现平台 ----
  const torsoRows = 40
  // 躯干只到胯下 2cm：再往下就会从两腿之间露出来，变成"垂着的鼓包"
  const yStart = lm.crotchY - 0.02 * H
  const yEnd = lm.neckY
  const pinchSpan = 0.04 * H
  const pinchAt = (y: number) => 1 - 0.16 * smooth(clamp01((yStart + pinchSpan - y) / pinchSpan))
  const startR = rig.radiusAt(yStart)
  let prev = ellipseRing(b, yStart, startR.rx * pinchAt(yStart), startR.rz * pinchAt(yStart), SEG, rig.torsoWeights(yStart), 0, 0)
  const bottomRing = prev
  for (let j = 1; j <= torsoRows; j++) {
    const t = j / torsoRows
    const y = lerp(yStart, yEnd, t)
    const r = rig.radiusAt(y)
    const k = pinchAt(y)
    const ring = ellipseRing(b, y, r.rx * k, r.rz * k, SEG, rig.torsoWeights(y), 0, t)
    b.bridge(prev, ring)
    prev = ring
  }
  b.cap(bottomRing, rig.torsoWeights(yStart), true)
  b.cap(prev, rig.torsoWeights(yEnd))

  // ---- 腿 ----
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1
    const xHip = sign * lm.hipR.rx * 0.46
    const rows = 22
    const yTop = lm.crotchY + 0.07 * H
    let prevRing: number[] | null = null
    let firstRing: number[] | null = null
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const y = lerp(yTop, lm.ankleY, t)
      const r = legRadius(H, params.build, lm, y, t)
      const cx = lerp(xHip, xHip * 0.9, smooth(t))
      const weights = rig.legWeights(y, side)
      const ring: number[] = []
      for (let i = 0; i < SEG; i++) {
        const theta = (i / SEG) * Math.PI * 2
        const p = new THREE.Vector3(cx + Math.sin(theta) * r, y, Math.cos(theta) * r)
        ring.push(b.addVertex(p, i / SEG, t, weights))
      }
      if (prevRing) b.bridge(ring, prevRing)
      else firstRing = ring
      prevRing = ring
    }
    if (firstRing) b.cap(firstRing, rig.legWeights(yTop, side))
    if (prevRing) b.cap(prevRing, rig.legWeights(lm.ankleY, side), true)

    // ---- 脚 ----
    addEllipsoid(
      b,
      new THREE.Vector3(xHip * 0.9, lm.ankleY * 0.55, 0.034 * H),
      new THREE.Vector3(0.028 * H, 0.030 * H, 0.076 * H),
      [{ bone: `foot${side}`, w: 1 }],
    )
  }

  // ---- 手臂 ----
  for (const side of ['L', 'R'] as const) {
    const { origin, dir, length } = rig.armAxis(side)
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
    const up = new THREE.Vector3().crossVectors(dir, right).normalize()
    const rows = 18
    const tStart = -0.04
    const tWrist = 0.9
    let prevRing: number[] | null = null
    let firstRing: number[] | null = null
    for (let j = 0; j <= rows; j++) {
      const t = lerp(tStart, tWrist, j / rows)
      const r = armRadius(H, lm, t)
      const center = origin.clone().addScaledVector(dir, t * length)
      const weights = rig.armWeights(Math.max(0, t), side)
      const ring: number[] = []
      for (let i = 0; i < 20; i++) {
        const theta = (i / 20) * Math.PI * 2
        const p = center
          .clone()
          .addScaledVector(right, Math.cos(theta) * r)
          .addScaledVector(up, Math.sin(theta) * r)
        ring.push(b.addVertex(p, i / 20, (t - tStart) / (tWrist - tStart), weights))
      }
      if (prevRing) b.bridge(prevRing, ring)
      else firstRing = ring
      prevRing = ring
    }
    if (firstRing) b.cap(firstRing, rig.armWeights(0, side), true)

    // ---- 手：沿手臂轴的扁椭球，掌面朝前 ----
    const handRows = 9
    const hw = 0.026 * H
    const ht = 0.012 * H
    let handPrev: number[] | null = null
    for (let j = 0; j <= handRows; j++) {
      const t = j / handRows
      const bulge =
        t < 0.3
          ? lerp(0.75, 1.06, smooth(t / 0.3))
          : t < 0.75
            ? lerp(1.06, 0.98, smooth((t - 0.3) / 0.45))
            : lerp(0.98, 0.52, smooth((t - 0.75) / 0.25))
      const along = lerp(tWrist - 0.02, 1.03, t)
      const center = origin.clone().addScaledVector(dir, along * length)
      const weights = rig.armWeights(1, side)
      const ring: number[] = []
      for (let i = 0; i < 16; i++) {
        const theta = (i / 16) * Math.PI * 2
        const p = center
          .clone()
          .addScaledVector(right, Math.cos(theta) * hw * bulge)
          .addScaledVector(up, Math.sin(theta) * ht * bulge)
        ring.push(b.addVertex(p, i / 16, t, weights))
      }
      if (handPrev) b.bridge(handPrev, ring)
      handPrev = ring
    }
    if (handPrev) b.cap(handPrev, rig.armWeights(1, side))
  }

  // ---- 脖子 ----
  const neckRows = 6
  const neckBottom = lm.neckY - 0.03 * H
  const neckTop = lm.headCenterY - lm.headR * 0.72
  let neckPrev: number[] | null = null
  for (let j = 0; j <= neckRows; j++) {
    const t = j / neckRows
    const y = lerp(neckBottom, neckTop, t)
    const r = lerp(lm.neckR.rx * 1.15, lm.neckR.rx * 0.92, t)
    const w = blendNeck(t)
    const ring = ellipseRing(b, y, r, r * 0.95, 28, w, 0, t)
    if (neckPrev) b.bridge(neckPrev, ring)
    neckPrev = ring
  }

  // ---- 头 ----
  addEllipsoid(
    b,
    new THREE.Vector3(0, lm.headCenterY, 0.004 * H),
    new THREE.Vector3(lm.headR, lm.headR * 1.34, lm.headR * 0.96),
    [{ bone: 'head', w: 1 }],
    28,
    20,
  )

  // ---- 鼻：只为一件事——让人一眼分清正面和背面 ----
  addEllipsoid(
    b,
    new THREE.Vector3(0, lm.headCenterY - 0.012 * H, 0.004 * H + lm.headR * 0.97),
    new THREE.Vector3(0.010 * H, 0.016 * H, 0.016 * H),
    [{ bone: 'head', w: 1 }],
    16,
    12,
  )

  return b.build()
}

function blendNeck(t: number): SkinWeight[] {
  const f = smooth(Math.min(1, Math.max(0, t)))
  if (f < 0.02) return [{ bone: 'chest', w: 1 }]
  if (f > 0.98) return [{ bone: 'head', w: 1 }]
  if (f < 0.5) return [{ bone: 'chest', w: 1 - f * 1.6 }, { bone: 'neck', w: f * 1.6 }]
  const g = (f - 0.5) * 1.6
  return [{ bone: 'neck', w: 1 - g }, { bone: 'head', w: g }]
}

export function legRadius(
  H: number,
  build: number,
  lm: { crotchY: number; kneeY: number; ankleY: number },
  y: number,
  t: number,
) {
  const thigh = 0.053 * H * (1 + build * 0.14)
  const knee = 0.034 * H * (1 + build * 0.1)
  const ankle = 0.022 * H
  if (y >= lm.kneeY) {
    const f = smooth((lm.crotchY - y) / (lm.crotchY - lm.kneeY || 1))
    return lerp(thigh, knee, f)
  }
  const f = (lm.kneeY - y) / (lm.kneeY - lm.ankleY || 1)
  const calf = 0.037 * H * (1 + build * 0.08)
  const bulge = Math.sin(Math.min(1, f * 1.15) * Math.PI) * 0.35
  return lerp(knee, ankle, smooth(f)) + (calf - knee) * bulge * (1 - f)
}

export function armRadius(H: number, lm: { armLen: number }, t: number) {
  const shoulder = 0.033 * H
  const elbow = 0.024 * H
  const wrist = 0.0165 * H
  // 三角肌从躯干内部一个很小的截面长出来，形成圆润的肩头而不是硬边
  if (t < 0.12) return lerp(0.32 * shoulder, shoulder, smooth((t + 0.06) / 0.18))
  if (t < 0.52) return lerp(shoulder, elbow, smooth((t - 0.12) / 0.4))
  return lerp(elbow, wrist, smooth((t - 0.52) / 0.42))
}

function addEllipsoid(
  b: MeshBuilder,
  center: THREE.Vector3,
  radii: THREE.Vector3,
  weights: SkinWeight[],
  segs = 24,
  rows = 16,
) {
  const rings: number[][] = []
  for (let j = 0; j <= rows; j++) {
    const phi = (j / rows) * Math.PI
    const ring: number[] = []
    for (let i = 0; i < segs; i++) {
      const theta = (i / segs) * Math.PI * 2
      const p = new THREE.Vector3(
        center.x + Math.sin(phi) * Math.cos(theta) * radii.x,
        center.y + Math.cos(phi) * radii.y,
        center.z + Math.sin(phi) * Math.sin(theta) * radii.z,
      )
      ring.push(b.addVertex(p, i / segs, j / rows, weights))
    }
    rings.push(ring)
  }
  for (let j = 0; j < rows; j++) b.bridge(rings[j], rings[j + 1])
}

export function buildMannequin(rig: BodyRig, material: THREE.Material): THREE.SkinnedMesh {
  const geometry = buildMannequinGeometry(rig)
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = 'mannequin'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton)
  return mesh
}
