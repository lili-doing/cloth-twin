import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BodyRig } from './skeleton'

/**
 * 写实人体：把烘焙好的 ANNY 网格（public/models/body.glb）套到参数化骨架上。
 *
 * 关键约束：衣服仍然由 BodyRig.radiusAt(y) 生成，所以人体必须被"贴"到同一条
 * 截面曲线上，否则袖子、裤腿会立刻穿模。这里的做法是：
 *
 *   每个关节给一个仿射变换 M_j = T(目标骨位) · S(围度比, 身高, 围度比) · T(-模板骨位)
 *   顶点位置 = Σ w_j · M_j · v
 *
 * 权重来自 ANNY 自己的蒙皮（已按 BodyRig 的 19 根骨重排），所以关节处会自动混合，
 * 不需要做权重迁移，也不需要每帧重算——只在身材参数变化时跑一次。
 */

interface TorsoRow {
  y: number
  rx: number
  rz: number
}

export interface BodyMeta {
  joints: string[]
  jointHeads: Record<string, [number, number, number]>
  torsoProfile: TorsoRow[]
}

export interface HairTemplate {
  positions: Float32Array
  indices: Uint16Array | Uint32Array
}

export interface BodyTemplate {
  meta: BodyMeta
  positions: Float32Array
  uvs: Float32Array
  joints: Uint16Array
  weights: Float32Array
  indices: Uint16Array | Uint32Array
  vertexCount: number
  hair: HairTemplate | null
}

const BASE = import.meta.env.BASE_URL || '/'
let cached: Promise<BodyTemplate | null> | null = null
let resolved: BodyTemplate | null = null

export function getCachedBodyTemplate(): BodyTemplate | null {
  return resolved
}

export function loadBodyTemplate(): Promise<BodyTemplate | null> {
  if (!cached) {
    cached = fetchTemplate()
      .then((t) => {
        resolved = t
        return t
      })
      .catch(() => null)
  }
  return cached
}

async function fetchTemplate(): Promise<BodyTemplate> {
  const texturePromise = new Promise<THREE.Texture | null>((resolve) => {
    new THREE.TextureLoader().load(
      `${BASE}models/skin.jpg`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = 4
        skinTexture = tex
        if (material) {
          material.map = tex
          material.color.set('#ffffff')
          material.needsUpdate = true
        }
        resolve(tex)
      },
      undefined,
      () => resolve(null),
    )
  })
  const [gltf, meta, , hair] = await Promise.all([
    new GLTFLoader().loadAsync(`${BASE}models/body.glb`),
    fetch(`${BASE}models/body.json`).then((r) => {
      if (!r.ok) throw new Error(`body.json ${r.status}`)
      return r.json() as Promise<BodyMeta>
    }),
    texturePromise,
    loadHair().catch(() => null),
  ])

  let source: THREE.BufferGeometry | null = null
  gltf.scene.traverse((o) => {
    if (!source && (o as THREE.Mesh).isMesh) source = (o as THREE.Mesh).geometry
  })
  if (!source) throw new Error('body.glb has no mesh')
  const geometry = source as THREE.BufferGeometry

  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const jnt = geometry.getAttribute('skinIndex')
  const wgt = geometry.getAttribute('skinWeight')
  if (!pos || !uv || !jnt || !wgt) throw new Error('body.glb is missing skin attributes')

  const count = pos.count
  const positions = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const joints = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = pos.getX(i)
    positions[i * 3 + 1] = pos.getY(i)
    positions[i * 3 + 2] = pos.getZ(i)
    uvs[i * 2] = uv.getX(i)
    uvs[i * 2 + 1] = uv.getY(i)
    for (let k = 0; k < 4; k++) {
      joints[i * 4 + k] = jnt.getComponent(i, k)
      weights[i * 4 + k] = wgt.getComponent(i, k)
    }
  }

  const index = geometry.getIndex()
  const indices = index
    ? (index.array instanceof Uint32Array ? Uint32Array.from(index.array) : Uint16Array.from(index.array))
    : new Uint32Array(Array.from({ length: count }, (_, i) => i))

  geometry.dispose()
  return { meta, positions, uvs, joints, weights, indices, vertexCount: count, hair }
}

async function loadHair(): Promise<HairTemplate | null> {
  const gltf = await new GLTFLoader().loadAsync(`${BASE}models/hair.glb`)
  let source: THREE.BufferGeometry | null = null
  gltf.scene.traverse((o) => {
    if (!source && (o as THREE.Mesh).isMesh) source = (o as THREE.Mesh).geometry
  })
  if (!source) return null
  const g = source as THREE.BufferGeometry
  const pos = g.getAttribute('position')
  const idx = g.getIndex()
  const positions = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    positions[i * 3] = pos.getX(i)
    positions[i * 3 + 1] = pos.getY(i)
    positions[i * 3 + 2] = pos.getZ(i)
  }
  const indices = idx
    ? (idx.array instanceof Uint32Array ? Uint32Array.from(idx.array) : Uint16Array.from(idx.array))
    : new Uint32Array(Array.from({ length: pos.count }, (_, i) => i))
  g.dispose()
  return { positions, indices }
}

/** 骨骼在骨架空间中的位置（BodyRig 的 root 没有位移，直接沿父链累加即可） */
function rigHeads(rig: BodyRig): THREE.Vector3[] {
  const byBone = new Map<THREE.Object3D, THREE.Vector3>()
  for (const bone of rig.bones) {
    const p = bone.position.clone()
    if (bone.parent && byBone.has(bone.parent)) p.add(byBone.get(bone.parent)!)
    byBone.set(bone, p)
  }
  return rig.bones.map((b) => byBone.get(b)!.clone())
}

function profileAt(rows: TorsoRow[], y: number): { rx: number; rz: number } {
  if (rows.length === 0) return { rx: 0, rz: 0 }
  if (y <= rows[0].y) return rows[0]
  const last = rows[rows.length - 1]
  if (y >= last.y) return last
  let lo = 0
  let hi = rows.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (rows[mid].y <= y) lo = mid
    else hi = mid
  }
  const a = rows[lo]
  const b = rows[hi]
  const f = (y - a.y) / (b.y - a.y || 1)
  return { rx: a.rx + (b.rx - a.rx) * f, rz: a.rz + (b.rz - a.rz) * f }
}

const TORSO = new Set(['hips', 'spine', 'chest'])

export function buildRealBody(rig: BodyRig, template: BodyTemplate): THREE.SkinnedMesh {
  const H = rig.lm.H
  const heads = rigHeads(rig)
  const { meta, positions, uvs, joints, weights, indices, vertexCount } = template

  const ordered = meta.joints
  const mats: THREE.Matrix4[] = ordered.map((name, j) => {
    const h0 = meta.jointHeads[name] ?? [0, 0, 0]
    const h1 = heads[rig.boneIndex.get(name) ?? j] ?? new THREE.Vector3()
    let kx = H
    let kz = H
    if (TORSO.has(name)) {
      const src = profileAt(meta.torsoProfile, h0[1])
      const dst = rig.radiusAt(h1.y)
      kx = src.rx > 1e-4 ? dst.rx / (src.rx * H) : H
      kz = src.rz > 1e-4 ? dst.rz / (src.rz * H) : H
    }
    return new THREE.Matrix4()
      .makeTranslation(h1.x, h1.y, h1.z)
      .multiply(new THREE.Matrix4().makeScale(kx, H, kz))
      .multiply(new THREE.Matrix4().makeTranslation(-h0[0], -h0[1], -h0[2]))
  })

  // JOINTS_0 已经在烘焙时按 BodyRig 的骨骼顺序重排，直接用作 mats 的下标
  const out = new Float32Array(vertexCount * 3)
  const acc = new Float64Array(16)
  for (let i = 0; i < vertexCount; i++) {
    acc.fill(0)
    let total = 0
    for (let k = 0; k < 4; k++) {
      const w = weights[i * 4 + k]
      if (w < 1e-4) continue
      const j = joints[i * 4 + k]
      if (j >= mats.length) continue
      const m = mats[j].elements
      for (let q = 0; q < 16; q++) acc[q] += m[q] * w
      total += w
    }
    if (total < 1e-4) {
      const m = mats[0].elements
      for (let q = 0; q < 16; q++) acc[q] = m[q]
    }
    const x = positions[i * 3]
    const y = positions[i * 3 + 1]
    const z = positions[i * 3 + 2]
    out[i * 3] = acc[0] * x + acc[4] * y + acc[8] * z + acc[12]
    out[i * 3 + 1] = acc[1] * x + acc[5] * y + acc[9] * z + acc[13]
    out[i * 3 + 2] = acc[2] * x + acc[6] * y + acc[10] * z + acc[14]
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const mesh = new THREE.SkinnedMesh(geometry, skinMaterial())
  mesh.name = 'body'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton, new THREE.Matrix4())

  const headIndex = ordered.indexOf('head')
  if (template.hair && headIndex >= 0) {
    mesh.add(buildHair(rig, template.hair, mats[headIndex], rig.boneIndex.get('head') ?? headIndex))
  }
  return mesh
}

/** 头发是刚性的：整体只跟随 head 关节，不参与躯干围度缩放 */
function buildHair(rig: BodyRig, hair: HairTemplate, matrix: THREE.Matrix4, headJoint: number): THREE.SkinnedMesh {
  const n = hair.positions.length / 3
  const pos = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    v.set(hair.positions[i * 3], hair.positions[i * 3 + 1], hair.positions[i * 3 + 2]).applyMatrix4(matrix)
    pos[i * 3] = v.x
    pos[i * 3 + 1] = v.y
    pos[i * 3 + 2] = v.z
  }
  const joints = new Uint16Array(n * 4)
  const weights = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    joints[i * 4] = headJoint
    weights[i * 4] = 1
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(hair.indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const mesh = new THREE.SkinnedMesh(geometry, hairMaterial())
  mesh.name = 'hair'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton, new THREE.Matrix4())
  return mesh
}

let hairMat: THREE.MeshPhysicalMaterial | null = null

function hairMaterial(): THREE.MeshPhysicalMaterial {
  if (hairMat) return hairMat
  hairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#241a16'),
    roughness: 0.46,
    metalness: 0,
    sheen: 0.55,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color('#6b5546'),
    side: THREE.DoubleSide,
  })
  return hairMat
}

let material: THREE.MeshPhysicalMaterial | null = null
let skinTexture: THREE.Texture | null = null

export function skinMaterial(): THREE.MeshPhysicalMaterial {
  if (material) return material
  material = new THREE.MeshPhysicalMaterial({
    color: skinTexture ? new THREE.Color('#ffffff') : new THREE.Color('#E7BFA9'),
    map: skinTexture,
    roughness: 0.56,
    metalness: 0,
    // 很轻的绒毛感：皮肤是唯一需要一点 sheen 的材质，布料另有参数
    sheen: 0.35,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#FFD8C6'),
    clearcoat: 0,
    envMapIntensity: 0.55,
  })
  return material
}
