import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BodyRig } from './skeleton'
import { underwearMaterialOf, underwearShells } from './underwear'
import type { Sex } from '../types'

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

/** 眼球：带贴图，所以比头发多 uv 和蒙皮（虽然实际只跟 head 一根骨） */
export interface EyesTemplate {
  positions: Float32Array
  uvs: Float32Array
  joints: Uint16Array
  weights: Float32Array
  indices: Uint16Array | Uint32Array
  vertexCount: number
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
  /**
   * 头皮壳。男性就是发型本身（寸头）；女性垫在长发下面补发缝——
   * 发片之间的缝透出来的是头发色，而不是肉色。
   */
  scalp?: HairTemplate | null
  /** 新人物资产自带真实眼球；旧 ANNY 模板没有 */
  eyes?: EyesTemplate | null
  /** 资产自带的材质（皮肤贴图 / 头发 / 眼球），没有就退回程序化材质 */
  materials?: {
    skin: THREE.Material | null
    hair: THREE.Material | null
    eyes: THREE.Material | null
  }
}

const BASE = import.meta.env.BASE_URL || '/'

/**
 * 男女各缓存一份：同一套网格做过体型变换后就是两个模板，
 * 切性别时直接取缓存，不用重新下载解析 26.5k 顶点。
 */
const pending = new Map<string, Promise<BodyTemplate | null>>()
const resolved = new Map<string, BodyTemplate>()

export function getCachedBodyTemplate(sex: string = 'female'): BodyTemplate | null {
  return resolved.get(sex) ?? null
}

export function loadBodyTemplate(sex: string = 'female'): Promise<BodyTemplate | null> {
  const hit = pending.get(sex)
  if (hit) return hit
  const task = fetchTemplate(sex)
    .then((t) => {
      resolved.set(sex, t)
      return t
    })
    .catch(() => null)
  pending.set(sex, task)
  return task
}

async function fetchTemplate(sex: string): Promise<BodyTemplate> {
  // 首选第三方写实人物（avatar-f.glb：26.5k 顶点、真实眼球、长发）。
  // 提取逻辑在 avatar.ts，产出的结构与旧 ANNY 模板同构，所以下游一行不用改。
  //
  // 男性优先找 avatar-m.glb：只要往 public/models 里放一份 Mixamo 骨架的男性 GLB
  // （材质名 body / hair_inner / eyes_inner，T-pose），就会自动用它，
  // 不再走"女性网格 + 体型参数化"那条退路。
  const files = sex === 'male' ? ['avatar-m.glb', 'avatar-f.glb'] : ['avatar-f.glb']
  for (const file of files) {
    try {
      const { loadAvatarTemplate } = await import('./avatar')
      const { template } = await loadAvatarTemplate(`${BASE}models/${file}`, sex)
      return template
    } catch (err) {
      console.warn(`[body] ${file} 不可用`, err)
    }
  }
  return fetchLegacyTemplate()
}

/** 旧的 ANNY 模板（body.glb + body.json + hair.glb + skin.jpg） */
async function fetchLegacyTemplate(): Promise<BodyTemplate> {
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

/**
 * 男性压胸：必须在蒙皮之后做。
 *
 * 在模板阶段压没有用——上面的仿射会按 torsoProfile 把 z 重新拉到 rig 截面，
 * 压下去的部分又被顶回来。蒙皮之后压，改的就是最终几何。
 * 只压前胸、只压胸高附近，侧面和腰腹不动，所以不会把胸廓压扁。
 */
function flattenBust(pos: Float32Array, count: number, lm: { chestY: number; H: number }) {
  const H = lm.H
  const mu = lm.chestY - 0.022 * H
  const sigma = 0.042 * H
  const z0 = 0.012 * H
  const span = 0.055 * H
  for (let i = 0; i < count; i++) {
    const y = pos[i * 3 + 1]
    const z = pos[i * 3 + 2]
    if (z <= z0) continue
    const d = (y - mu) / sigma
    const w = Math.exp(-d * d)
    if (w < 0.05) continue
    const front = Math.min(1, (z - z0) / span)
    pos[i * 3 + 2] = z - w * front * 0.034 * H
  }
}

/**
 * 骨骼语义因资产而异：Mixamo 的 Head 骨在颅底（88% 身高），MakeHuman/ANNY 在头骨中心
 * （92%），差了 4 个百分点。直接套模板值会把头往上拉 6cm、同时把脖子拉长 4cm，
 * 看起来就是"长脖子大头"。这两个关节不参与身材参数化（身高由 H 统一缩放），
 * 所以一律以骨架的位置为准，让模板退化成纯缩放。
 */
const SEMANTIC_JOINTS = new Set(['neck', 'head'])

/**
 * 逐顶点仿射：顶点位置 = Σ w_j · M_j · v
 *
 * 权重和 joints 在模板里已经是 19 骨的顺序，所以 mats 可以直接用 joints 当下标。
 */
function skinVertices(
  positions: Float32Array,
  joints: Uint16Array,
  weights: Float32Array,
  mats: THREE.Matrix4[],
  count: number,
): Float32Array {
  const out = new Float32Array(count * 3)
  const acc = new Float64Array(16)
  for (let i = 0; i < count; i++) {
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
  return out
}

export function buildRealBody(rig: BodyRig, template: BodyTemplate): THREE.SkinnedMesh {
  const H = rig.lm.H
  const heads = rigHeads(rig)
  const { meta, positions, uvs, joints, weights, indices, vertexCount } = template

  const ordered = meta.joints
  const mats: THREE.Matrix4[] = ordered.map((name, j) => {
    const raw = meta.jointHeads[name] ?? [0, 0, 0]
    const h1 = heads[rig.boneIndex.get(name) ?? j] ?? new THREE.Vector3()
    const h0: [number, number, number] = SEMANTIC_JOINTS.has(name)
      ? [h1.x / H, h1.y / H, h1.z / H]
      : [raw[0], raw[1], raw[2]]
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

  const out = skinVertices(positions, joints, weights, mats, vertexCount)
  const sex: Sex = (rig.params.sex ?? 'female') as Sex
  // 男性压胸放在蒙皮之后：内衣壳也是从 out 派生的，所以会一起贴到压平后的胸上
  if (sex === 'male') flattenBust(out, vertexCount, rig.lm)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const mesh = new THREE.SkinnedMesh(geometry, resolveSkinMaterial(template))
  mesh.name = 'body'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton, new THREE.Matrix4())

  const headIndex = ordered.indexOf('head')
  const headJoint = rig.boneIndex.get('head') ?? headIndex

  // ---- 分层顺序（由内向外）----
  // 内衣永远贴在皮肤上，头发/头皮跟着头，外衣由 viewer 挂到 model 上。
  // 上层靠"外扩半径"遮挡下层，不靠 renderOrder，所以这里只保证内衣在皮肤外面 4mm。
  for (const shell of underwearShells(
    rig,
    out,
    indices,
    joints,
    weights,
    vertexCount,
    sex,
  )) {
    mesh.add(buildUnderwear(rig, shell))
  }

  if (template.scalp && headIndex >= 0) {
    mesh.add(
      buildHair(rig, template.scalp, mats[headIndex], headJoint, template.materials?.hair ?? null, 'scalp'),
    )
  }
  if (template.hair && headIndex >= 0) {
    mesh.add(buildHair(rig, template.hair, mats[headIndex], headJoint, template.materials?.hair ?? null))
  }
  if (template.eyes) {
    mesh.add(buildEyes(rig, template.eyes, mats, template.materials?.eyes ?? null))
  }
  return mesh
}

/** 内衣壳：顶点已经是蒙皮后的位置，直接绑到同一套骨架即可 */
function buildUnderwear(
  rig: BodyRig,
  shell: ReturnType<typeof underwearShells>[number],
): THREE.SkinnedMesh {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(shell.positions, 3))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(shell.joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(shell.weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(shell.indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const mesh = new THREE.SkinnedMesh(geometry, underwearMaterialOf(shell.color))
  mesh.name = shell.name
  mesh.frustumCulled = false
  mesh.castShadow = false
  mesh.receiveShadow = true
  mesh.bind(rig.skeleton, new THREE.Matrix4())
  return mesh
}

/** 资产自带贴图材质优先；旧 ANNY 路径退回程序化皮肤 */
function resolveSkinMaterial(template: BodyTemplate): THREE.Material {
  const src = template.materials?.skin
  if (!src) return skinMaterial()
  const mat = (src as THREE.MeshStandardMaterial).clone()
  mat.envMapIntensity = 0.6
  mat.needsUpdate = true
  return mat
}

/** 眼球：顶点少（~400），直接走同一套仿射，实际只会被 head 骨带动 */
function buildEyes(
  rig: BodyRig,
  eyes: EyesTemplate,
  mats: THREE.Matrix4[],
  srcMaterial: THREE.Material | null,
): THREE.SkinnedMesh {
  const pos = skinVertices(eyes.positions, eyes.joints, eyes.weights, mats, eyes.vertexCount)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(eyes.uvs, 2))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(eyes.joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(eyes.weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(eyes.indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const material = srcMaterial ? srcMaterial.clone() : new THREE.MeshStandardMaterial({ color: '#e9e9ea' })
  if ('envMapIntensity' in material) {
    ;(material as THREE.MeshStandardMaterial).envMapIntensity = 0.8
  }
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = 'eyes'
  mesh.frustumCulled = false
  mesh.castShadow = false
  mesh.receiveShadow = false
  // 眼球和身体共用骨架；不 bind 的话渲染循环里 skeleton 是空的，每帧报错
  mesh.bind(rig.skeleton, new THREE.Matrix4())
  return mesh
}

/** 头发是刚性的：整体只跟随 head 关节，不参与躯干围度缩放 */
function buildHair(
  rig: BodyRig,
  hair: HairTemplate,
  matrix: THREE.Matrix4,
  headJoint: number,
  srcMaterial: THREE.Material | null,
  name = 'hair',
): THREE.SkinnedMesh {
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

  const material = srcMaterial ? srcMaterial.clone() : hairMaterial()
  // 资产里的头发用 COLOR_0 做发丝渐变，这里没搬顶点色，
  // 留着 vertexColors 会把整头发渲染成黑色
  material.vertexColors = false
  // 长发是发片，背面必须画：只画正面会在发缝和发梢处露出"洞"
  material.side = name === 'scalp' ? THREE.FrontSide : THREE.DoubleSide
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = name
  mesh.frustumCulled = false
  mesh.castShadow = name !== 'scalp'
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
