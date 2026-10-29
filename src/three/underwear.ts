import * as THREE from 'three'
import type { BodyRig } from './skeleton'
import type { Sex } from '../types'

/**
 * 内衣层：由内向外的最内一层，不可脱下。
 *
 * 为什么不写一个参数化的内衣网格：内衣必须严丝合缝贴住身体，任何一点松量
 * 都会露出皮肤，而紧到 0 松量又会和皮肤 z-fighting。这里换个做法——
 * 直接从**已经蒙好皮的人体顶点**里挑出胸部和胯部那一圈，沿法线外扩 4mm，
 * 就得到一层和身体完全同形、又永远在皮肤外面的壳。
 *
 * 好处：
 *   - 换身材、换姿势、布料模拟都不用管它，它跟着人体骨架走
 *   - 和外衣共用同一套碰撞体（就是人体本身），不会穿模
 *   - 覆盖范围由解剖高度决定，不依赖美术资源
 */

const BRA_COLOR = '#efe8e0'
const BRIEF_COLOR = '#2a2a2e'
/** 沿法线外扩的距离：够盖住皮肤又不显臃肿 */
const LIFT = 0.004

export interface UnderwearShell {
  positions: Float32Array
  joints: Uint16Array
  weights: Float32Array
  indices: Uint32Array
  count: number
  color: string
  name: string
}

/** 顶点主导关节（mergeWeights 已按权重降序排好，取第一个即可） */
const dominant = (joints: Uint16Array, i: number) => joints[i * 4]

export function underwearShells(
  rig: BodyRig,
  positions: Float32Array,
  indices: Uint16Array | Uint32Array,
  joints: Uint16Array,
  weights: Float32Array,
  count: number,
  sex: Sex,
): UnderwearShell[] {
  const lm = rig.lm
  const H = lm.H

  // 法线只能现算：模板里没有法线属性
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(new THREE.BufferAttribute(indices as Uint32Array, 1))
  geo.computeVertexNormals()
  const normals = geo.getAttribute('normal')

  const idx = joints
  const byName = (name: string) => rig.boneIndex.get(name) ?? -1
  const chestJ = byName('chest')
  const spineJ = byName('spine')
  const hipsJ = byName('hips')
  const thighL = byName('thighL')
  const thighR = byName('thighR')

  // 胸：只取躯干骨主导的顶点，肩/臂一律排除，否则会把三角肌也裹进去。
  // 上下界卡在「胸下围到锁骨下」这一段，太高会变成吊带衫
  const braMin = lm.chestY - 0.055 * H
  const braMax = lm.chestY + 0.022 * H
  // 胯：从大腿中上段到腰线以下，正好是内裤的高度
  const briefMin = lm.crotchY - 0.075 * H
  const briefMax = lm.hipY + 0.035 * H

  const pick = (test: (i: number) => boolean): UnderwearShell | null => {
    const remap = new Int32Array(count).fill(-1)
    const outPos: number[] = []
    const outJ: number[] = []
    const outW: number[] = []
    for (let i = 0; i < count; i++) {
      if (!test(i)) continue
      remap[i] = outPos.length / 3
      outPos.push(
        positions[i * 3] + normals.getX(i) * LIFT,
        positions[i * 3 + 1] + normals.getY(i) * LIFT,
        positions[i * 3 + 2] + normals.getZ(i) * LIFT,
      )
      for (let k = 0; k < 4; k++) {
        outJ.push(joints[i * 4 + k])
        outW.push(weights[i * 4 + k])
      }
    }
    if (outPos.length === 0) return null
    const outIdx: number[] = []
    for (let f = 0; f < indices.length; f += 3) {
      const a = indices[f]
      const b = indices[f + 1]
      const c = indices[f + 2]
      if (remap[a] < 0 || remap[b] < 0 || remap[c] < 0) continue
      outIdx.push(remap[a], remap[b], remap[c])
    }
    if (outIdx.length === 0) return null
    return {
      positions: new Float32Array(outPos),
      joints: new Uint16Array(outJ),
      weights: new Float32Array(outW),
      indices: new Uint32Array(outIdx),
      count: outPos.length / 3,
      color: '',
      name: '',
    }
  }

  const shells: UnderwearShell[] = []

  // 胸衣：男性不需要，只给女性
  if (sex !== 'male') {
    const bra = pick((i) => {
      const y = positions[i * 3 + 1]
      if (y < braMin || y > braMax) return false
      const d = dominant(idx, i)
      return d === chestJ || d === spineJ
    })
    if (bra) {
      bra.color = BRA_COLOR
      bra.name = 'underwear-bra'
      shells.push(bra)
    }
  }

  // 内裤：男女都要。大腿骨主导的顶点只在大腿根附近才收，
  // 否则会把整条腿包成紧身裤
  const briefs = pick((i) => {
    const y = positions[i * 3 + 1]
    if (y < briefMin || y > briefMax) return false
    const d = dominant(idx, i)
    if (d === hipsJ || d === spineJ) return true
    if (d === thighL || d === thighR) return y > lm.crotchY - 0.055 * H
    return false
  })
  if (briefs) {
    briefs.color = BRIEF_COLOR
    briefs.name = 'underwear-briefs'
    shells.push(briefs)
  }

  geo.dispose()
  return shells
}

/** 内衣材质：比外衣更细密、更贴肤。这层没有 uv，所以不用贴图，纯色即可 */
const cache = new Map<string, THREE.MeshPhysicalMaterial>()

export function underwearMaterialOf(color: string): THREE.MeshPhysicalMaterial {
  const hit = cache.get(color)
  if (hit) return hit
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    roughness: 0.72,
    metalness: 0,
    sheen: 0.4,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color('#ffffff'),
    clearcoat: 0,
    envMapIntensity: 0.4,
  })
  cache.set(color, mat)
  return mat
}
