import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BodyRig } from './skeleton'
import { underwearMaterialOf, underwearShells } from './underwear'

/**
 * 每个关节给一个仿射变换 M_j = T(目标骨位) · S(H, H, H) · T(-模板骨位)
 * 顶点位置 = Σ w_j · M_j · v
 *
 * 由于 templateAnchors() 已经把骨架骨位对齐到模板实测值（h1 = H·h0），
 * 整具身体退化成同一个纯缩放——围度、头身比、肩宽全部和原资产一致，
 * 不会再被用户参数（chest/waist/hip）压细或拉胖。
 *
 * 权重来自资产自己的蒙皮（已按 BodyRig 的 19 根骨重排），关节处自动混合，
 * 不需要做权重迁移，只在身材参数变化时跑一次。
 */

interface TorsoRow {
  y: number
  rx: number
  rz: number
}

/**
 * 一层高度的「按角度实测轮廓」。
 *
 * 椭圆近似盖不住乳房的左右两瓣，也盖不住髋骨和肩胛——衣服会从那些地方穿出去。
 * 这里直接绕身体量一圈半径：r[i] 是第 i 个角度上的外轮廓半径（归一化，与
 * positions 同尺度）。衣物按 (sinθ·r, y, cosθ·r) 取点，天然贴合。
 */
export interface SliceRow {
  y: number
  r: number[]
}

/** 轮廓表的角度分辨率。32 段即 11.25°，足够表现乳房/髋骨这种尺度 */
export const SLICE_ANG = 32

export interface BodyMeta {
  joints: string[]
  jointHeads: Record<string, [number, number, number]>
  torsoProfile: TorsoRow[]
  /** 按角度的实测轮廓。有它时衣物用真实截面，不再用椭圆近似 */
  sliceProfile?: SliceRow[]
  /**
   * 肩部截面表（含手臂/三角肌），只覆盖肩线到颈根那几厘米。
   *
   * `sliceProfile` 排除了手臂（否则整具躯干的侧面半径被撑成帐篷），
   * 但肩头本来就是三角肌撑起来的：衣身按"无手臂"的轮廓收口，
   * 肩顶就会露出一条肉。这张表专门补这一段。
   */
  shoulderProfile?: SliceRow[]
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

/** 模板只解析一次，之后复用 */
let pending: Promise<BodyTemplate | null> | null = null
let resolved: BodyTemplate | null = null

export function getCachedBodyTemplate(): BodyTemplate | null {
  return resolved
}

export function loadBodyTemplate(): Promise<BodyTemplate | null> {
  if (pending) return pending
  pending = fetchTemplate()
    .then((t) => {
      resolved = t
      return t
    })
    .catch(() => null)
  return pending
}

async function fetchTemplate(): Promise<BodyTemplate> {
  // 第三方写实人物（avatar-f.glb：26.5k 顶点、真实眼球、长发）。
  // 提取逻辑在 avatar.ts，产出的结构与旧 ANNY 模板同构，所以下游一行不用改。
  try {
    const { loadAvatarTemplate } = await import('./avatar')
    const { template } = await loadAvatarTemplate(`${BASE}models/avatar-f.glb`)
    return template
  } catch (err) {
    console.warn('[body] avatar-f.glb 不可用', err)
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
    const kx = H
    const kz = H
    return new THREE.Matrix4()
      .makeTranslation(h1.x, h1.y, h1.z)
      .multiply(new THREE.Matrix4().makeScale(kx, H, kz))
      .multiply(new THREE.Matrix4().makeTranslation(-h0[0], -h0[1], -h0[2]))
  })

  const out = skinVertices(positions, joints, weights, mats, vertexCount)

  // 围度：只作用在躯干（髋/腰/胸权重上），手臂和腿保持资产原样。
  // 衣物读的是同一张 sliceProfile × girthAt，所以两层一起变，不会穿模。
  for (let i = 0; i < vertexCount; i++) {
    let torsoWeight = 0
    for (let k = 0; k < 4; k++) {
      const j = joints[i * 4 + k]
      if (j <= 2) torsoWeight += weights[i * 4 + k]
    }
    if (torsoWeight < 1e-3) continue
    const k = rig.girthAt(out[i * 3 + 1])
    if (Math.abs(k - 1) < 1e-4) continue
    const s = 1 + (k - 1) * torsoWeight
    out[i * 3] *= s
    out[i * 3 + 2] *= s
  }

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
  )) {
    mesh.add(buildUnderwear(rig, shell))
  }

  if (template.scalp && headIndex >= 0) {
    // 头皮壳跟着头走，不需要额外偏移
    mesh.add(
      buildHair(rig, template.scalp, mats[headIndex], headJoint, template.materials?.hair ?? null, 'scalp'),
    )
  }
  if (template.hair && headIndex >= 0) {
    // 刘海挡眼睛：把整层头发往上抬 ~1.4cm（归一化 0.008 × H）
    const hairMat = mats[headIndex].clone()
    hairMat.elements[13] += 0.008 * H
    mesh.add(buildHair(rig, template.hair, hairMat, headJoint, template.materials?.hair ?? null))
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

  // 眼球太大（资产里 ~9cm 宽，真实 ~2.4cm）且虹膜朝后：缩小 + 往脸里推
  // 先算眼球中心（所有顶点的均值）
  let cx = 0, cy = 0, cz = 0
  const n = eyes.vertexCount
  for (let i = 0; i < n; i++) {
    cx += pos[i * 3]
    cy += pos[i * 3 + 1]
    cz += pos[i * 3 + 2]
  }
  cx /= n; cy /= n; cz /= n
  const scale = 0.62
  const pushBack = 0.004 // 往 -z 推 4mm，让眼皮盖住边缘
  for (let i = 0; i < n; i++) {
    const ix = i * 3
    pos[ix]     = cx + (pos[ix]     - cx) * scale
    pos[ix + 1] = cy + (pos[ix + 1] - cy) * scale
    pos[ix + 2] = cz + (pos[ix + 2] - cz) * scale - pushBack
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(eyes.uvs, 2))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(eyes.joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(eyes.weights, 4))
  geometry.setIndex(new THREE.BufferAttribute(eyes.indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()

  const material = srcMaterial ? srcMaterial.clone() : new THREE.MeshStandardMaterial({ color: '#e9e9ea' })
  // 眼球是球体，背面也要画（虹膜可能在背面）；降低环境反射避免过亮
  if ('side' in material) (material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
  if ('envMapIntensity' in material) (material as THREE.MeshStandardMaterial).envMapIntensity = 0.4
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

/**
 * 头发材质（升级版）。
 *
 * "像头盔"的根因：
 * 1. color #241a16 太深太均——整头发纯黑，看不到发丝层次。
 *    改成 #3a2820（深棕黑），配合 sheen 做出边缘高光层次。
 * 2. roughness 0.46 太光滑——塑料感。提到 0.62，头发是半粗糙的。
 * 3. sheen 0.55 太强——边缘发白像绒毛布料。降到 0.3，只在一束光的边缘高光。
 * 4. sheenRoughness 0.6 → 0.45：高光更聚焦，不是一片散光。
 * 5. 新增 clearcoat 0.12：头发表面有一层天然光泽，不是哑光的。
 */
function hairMaterial(): THREE.MeshPhysicalMaterial {
  if (hairMat) return hairMat
  hairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#3a2820'),
    roughness: 0.62,
    metalness: 0,
    sheen: 0.3,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#8a6a52'),
    clearcoat: 0.12,
    clearcoatRoughness: 0.3,
    side: THREE.DoubleSide,
    envMapIntensity: 0.6,
  })
  return hairMat
}

let material: THREE.MeshPhysicalMaterial | null = null
let skinTexture: THREE.Texture | null = null

/**
 * 皮肤材质（升级版）。
 *
 * 卡通报感的根因：
 * 1. roughness 0.56 太均匀——真实皮肤 T 区油亮（0.35）、面颊干燥（0.7），
 *    单一粗糙度让整张脸像塑料。改成分区：整体 0.62，靠贴图的 roughnessMap 体现差异。
 * 2. sheen 0.35 + sheenRoughness 0.85 太强——像涂了一层粉。
 *    降到 0.15 / 0.9，只在边缘光看到一点点绒毛感。
 * 3. 缺少 SSS（次表面散射）——皮肤被光照后应该透出暖色。
 *    用 transmission + thickness 模拟（不是真 SSS，但比没有好很多）。
 * 4. envMapIntensity 0.55 太低——环境反射不够，脸部暗面发灰。提到 0.8。
 * 5. 没有贴图时用 #E7BFA9 太偏粉——改成更自然的肤色 #D4A584。
 */
export function skinMaterial(): THREE.MeshPhysicalMaterial {
  if (material) return material
  material = new THREE.MeshPhysicalMaterial({
    color: skinTexture ? new THREE.Color('#ffffff') : new THREE.Color('#D4A584'),
    map: skinTexture,
    roughness: 0.62,
    metalness: 0,
    sheen: 0.15,
    sheenRoughness: 0.9,
    sheenColor: new THREE.Color('#FFD0B8'),
    clearcoat: 0.08,
    clearcoatRoughness: 0.4,
    // 轻微透光：皮肤不是完全不透明的，光打在耳朵/鼻翼边缘会透出暖色
    transmission: 0.015,
    thickness: 0.02,
    ior: 1.4,
    envMapIntensity: 0.8,
  })
  return material
}
