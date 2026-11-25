import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BodyMeta, BodyTemplate, EyesTemplate, HairTemplate, SliceRow } from './body'
import { SLICE_ANG } from './body'
import type { LandmarksAnchor, Vec2 } from './skeleton'

const BASE = import.meta.env.BASE_URL || '/'
/**
 * 人物资产提取：把第三方 GLB（Mixamo 骨架）转成 app 的 19 骨模板。
 *
 * 为什么不在离线烘焙：`anny` 包只发在 GitHub，这台机器拿不到；而现成的写实人物
 * （catwalk.glb，26.5k 顶点的女性网格 + 真实眼球 + 长发）已经在本地。运行时做一次
 * 提取，产出的结构和 body.json/body.glb 完全一致，后面 buildRealBody 的仿射贴合逻辑
 * 一行都不用改。
 *
 * 提取做四件事：
 *   1. 骨骼合并：65 根 Mixamo 骨按名字归并到 19 骨，逐顶点权重聚合取 top4
 *   2. 姿势对齐：Mixamo 是 T-pose，本项目的骨架是 20.6° 下垂，绕肩关节转回来
 *   3. 归一化：身高缩到 1.0、脚底落在 y=0、躯干在 x/z 上居中
 *   4. 量截面：按 y 分桶统计躯干半宽/半深，作为 body.json 里的 torsoProfile
 */

/** 与 src/three/skeleton.ts 的 boneSpecs() 顺序严格一致 */
export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'upperArmL', 'foreArmL', 'handL',
  'thighL', 'shinL', 'footL',
  'shoulderR', 'upperArmR', 'foreArmR', 'handR',
  'thighR', 'shinR', 'footR',
] as const

const JOINT_INDEX = new Map<string, number>(JOINTS.map((n, i) => [n, i]))

/** 与 skeleton.ts 的 armFrame() 保持一致 */
const ARM_TARGET_ANGLE = 0.36

/** Mixamo 骨名 → 19 骨。glTF 导出会把 `mixamorig:LeftArm` 的冒号吃掉 */
const BONE_MAP: Record<string, string> = {
  mixamorigHips: 'hips',
  mixamorigSpine: 'spine',
  mixamorigSpine1: 'spine',
  mixamorigSpine2: 'chest',
  mixamorigNeck: 'neck',
  mixamorigHead: 'head',
  mixamorigHeadTop_End: 'head',
  mixamorigLeftShoulder: 'shoulderL',
  mixamorigLeftArm: 'upperArmL',
  mixamorigLeftForeArm: 'foreArmL',
  mixamorigLeftHand: 'handL',
  mixamorigRightShoulder: 'shoulderR',
  mixamorigRightArm: 'upperArmR',
  mixamorigRightForeArm: 'foreArmR',
  mixamorigRightHand: 'handR',
  mixamorigLeftUpLeg: 'thighL',
  mixamorigLeftLeg: 'shinL',
  mixamorigLeftFoot: 'footL',
  mixamorigRightUpLeg: 'thighR',
  mixamorigRightLeg: 'shinR',
  mixamorigRightFoot: 'footR',
}

/** 手指/脚趾没有独立关节，按左右手归并 */
function jointOfBone(name: string): string | null {
  const exact = BONE_MAP[name]
  if (exact) return exact
  const left = name.includes('Left')
  const right = name.includes('Right')
  if (!left && !right) return null
  const side = left ? 'L' : 'R'
  if (/Thumb|Index|Middle|Ring|Pinky|Palm|Hand/.test(name)) return `hand${side}`
  if (/Toe/.test(name)) return `foot${side}`
  return null
}

interface RawMesh {
  positions: Float32Array
  uvs: Float32Array | null
  joints: Uint16Array
  weights: Float32Array
  indices: Uint32Array
  count: number
}

/** 读一个蒙皮网格，顶点转到 mesh 局部空间（bind 空间不一定等于局部空间） */
function readSkinned(mesh: THREE.SkinnedMesh): RawMesh {
  const geo = mesh.geometry
  const pos = geo.getAttribute('position')
  const uv = geo.getAttribute('uv')
  const jnt = geo.getAttribute('skinIndex')
  const wgt = geo.getAttribute('skinWeight')
  if (!pos || !jnt || !wgt) throw new Error(`mesh ${mesh.name} missing skin attrs`)

  const count = pos.count
  const positions = new Float32Array(count * 3)
  const v = new THREE.Vector3()
  const bind = mesh.bindMatrix
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(bind)
    positions[i * 3] = v.x
    positions[i * 3 + 1] = v.y
    positions[i * 3 + 2] = v.z
  }

  const uvs = uv ? new Float32Array(count * 2) : null
  if (uv && uvs) {
    for (let i = 0; i < count; i++) {
      uvs[i * 2] = uv.getX(i)
      uvs[i * 2 + 1] = uv.getY(i)
    }
  }

  const joints = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) {
      joints[i * 4 + k] = jnt.getComponent(i, k)
      weights[i * 4 + k] = wgt.getComponent(i, k)
    }
  }

  const idx = geo.getIndex()
  const indices = idx ? Uint32Array.from(idx.array as ArrayLike<number>) : new Uint32Array(count)
  if (!idx) for (let i = 0; i < count; i++) indices[i] = i

  return { positions, uvs, joints, weights, indices, count }
}

/** 65 骨权重 → 19 骨权重，逐顶点聚合后取前四并归一化 */
function mergeWeights(raw: RawMesh, bones: THREE.Bone[]) {
  const n = raw.count
  const joints = new Uint16Array(n * 4)
  const weights = new Float32Array(n * 4)
  const dominant = new Int32Array(n)
  const boneJoint = bones.map((b) => jointOfBone(b.name))

  for (let i = 0; i < n; i++) {
    const acc = new Map<number, number>()
    for (let k = 0; k < 4; k++) {
      const w = raw.weights[i * 4 + k]
      if (w < 1e-4) continue
      const bi = raw.joints[i * 4 + k]
      const name = boneJoint[bi]
      if (!name) continue
      const j = JOINT_INDEX.get(name)!
      acc.set(j, (acc.get(j) ?? 0) + w)
    }
    if (acc.size === 0) acc.set(JOINT_INDEX.get('hips')!, 1)

    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    let total = 0
    for (const [, w] of top) total += w
    for (let k = 0; k < top.length; k++) {
      joints[i * 4 + k] = top[k][0]
      weights[i * 4 + k] = top[k][1] / total
    }
    dominant[i] = top[0][0]
  }
  return { joints, weights, dominant }
}

/**
 * 骨骼位置，用世界坐标。
 *
 * 这里有个坑：`mesh.worldToLocal(bone.getWorldPosition())` 会得到 Z-up 的坐标
 * （y 变成 -1.0 那种），因为 mesh.matrixWorld 里带着一层 Y-up→Z-up 的旋转。
 * 但顶点的几何空间本来就是 Y-up（身高 1.79 落在 y 轴），bindMatrix 又是单位矩阵，
 * 所以骨骼的世界坐标才和顶点在同一个空间。实测两者 y 范围一致（0→1.78 / 0→1.79）。
 */
function boneWorldPositions(mesh: THREE.SkinnedMesh): THREE.Vector3[] {
  mesh.updateWorldMatrix(true, true)
  return mesh.skeleton.bones.map((b) => b.getWorldPosition(new THREE.Vector3()))
}

/** 19 骨的位置：同名多根时取第一根（手指都归到 hand，取手腕） */
function jointHeadsFrom(bones: THREE.Bone[], pos: THREE.Vector3[]) {
  const out: Record<string, THREE.Vector3> = {}
  for (let i = 0; i < bones.length; i++) {
    const name = jointOfBone(bones[i].name)
    if (!name || out[name]) continue
    out[name] = pos[i].clone()
  }
  return out
}

/**
 * T-pose → 项目 A-pose。
 *
 * Mixamo 的手臂是水平的（相对竖直 90°），项目骨架是 20.6°，要转 69.4°。
 * 按 upperArm/foreArm/hand 链的权重混合，肩关节是支点——直接整条手臂刚性转会把
 * 腋下的皮肤撕开。
 */
function reposeArms(
  raw: RawMesh,
  weights: { joints: Uint16Array; weights: Float32Array },
  heads: Record<string, THREE.Vector3>,
) {
  for (const side of ['L', 'R'] as const) {
    const upper = heads[`upperArm${side}`]
    const fore = heads[`foreArm${side}`]
    if (!upper || !fore) continue

    const dx = Math.abs(fore.x - upper.x)
    const dy = Math.abs(fore.y - upper.y)
    if (dx < 1e-6 && dy < 1e-6) continue
    const current = Math.atan2(dx, dy)
    const delta = current - ARM_TARGET_ANGLE
    if (Math.abs(delta) < 0.02) continue

    // 左臂在 +x，要往下转就是绕 z 负向；右臂镜像
    const sign = side === 'L' ? -1 : 1
    const chain = new Set([
      JOINT_INDEX.get(`upperArm${side}`)!,
      JOINT_INDEX.get(`foreArm${side}`)!,
      JOINT_INDEX.get(`hand${side}`)!,
    ])

    const n = raw.count
    const p = raw.positions
    for (let i = 0; i < n; i++) {
      let w = 0
      for (let k = 0; k < 4; k++) {
        if (chain.has(weights.joints[i * 4 + k])) w += weights.weights[i * 4 + k]
      }
      if (w < 1e-4) continue
      const theta = sign * delta * w
      const c = Math.cos(theta)
      const s = Math.sin(theta)
      const rx = p[i * 3] - upper.x
      const ry = p[i * 3 + 1] - upper.y
      p[i * 3] = upper.x + rx * c - ry * s
      p[i * 3 + 1] = upper.y + rx * s + ry * c
    }

    // 关节位置跟着转，否则 fit 用的骨位还是 T-pose 的
    const a = sign * delta
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    for (const name of [`foreArm${side}`, `hand${side}`]) {
      const h = heads[name]
      if (!h) continue
      const rx = h.x - upper.x
      const ry = h.y - upper.y
      h.x = upper.x + rx * ca - ry * sa
      h.y = upper.y + rx * sa + ry * ca
    }
  }
}

/** 按 y 分桶量躯干截面，供 body.json 的 torsoProfile 用。
 * 排除手臂和腿部关节的顶点（否则手臂会被算进躯干截面），
 * 保留躯干、头部、肩部，这样乳房/三角肌/肩胛骨都会被量到。
 */
function torsoProfile(
  positions: Float32Array,
  dominant: Int32Array,
  count: number,
  heads: Record<string, THREE.Vector3>,
): BodyMeta['torsoProfile'] {
  // 手臂+腿部关节 —— 这些顶点不该被算进躯干截面
  const excludeJoints = new Set([
    JOINT_INDEX.get('upperArmL')!, JOINT_INDEX.get('upperArmR')!,
    JOINT_INDEX.get('foreArmL')!, JOINT_INDEX.get('foreArmR')!,
    JOINT_INDEX.get('handL')!, JOINT_INDEX.get('handR')!,
    JOINT_INDEX.get('thighL')!, JOINT_INDEX.get('thighR')!,
    JOINT_INDEX.get('shinL')!, JOINT_INDEX.get('shinR')!,
    JOINT_INDEX.get('footL')!, JOINT_INDEX.get('footR')!,
  ])
  const ys: number[] = []
  for (let i = 0; i < count; i++) {
    if (excludeJoints.has(dominant[i])) continue
    ys.push(positions[i * 3 + 1])
  }
  if (ys.length === 0) {
    const hipY = heads.hips?.y ?? 0.5
    const chestY = heads.chest?.y ?? 0.7
    return [
      { y: hipY, rx: 0.12, rz: 0.1 },
      { y: chestY, rx: 0.13, rz: 0.1 },
    ]
  }
  ys.sort((a, b) => a - b)
  const y0 = ys[Math.floor(ys.length * 0.02)]
  const y1 = ys[Math.floor(ys.length * 0.98)]

  const BINS = 28
  const binH = (y1 - y0) / BINS || 1
  const rx = new Float64Array(BINS)
  const rz = new Float64Array(BINS)
  const hits = new Int32Array(BINS)

  for (let i = 0; i < count; i++) {
    if (excludeJoints.has(dominant[i])) continue
    const y = positions[i * 3 + 1]
    if (y < y0 || y > y1) continue
    const b = Math.min(BINS - 1, Math.max(0, Math.floor((y - y0) / binH)))
    const ax = Math.abs(positions[i * 3])
    const az = Math.abs(positions[i * 3 + 2])
    if (ax > rx[b]) rx[b] = ax
    if (az > rz[b]) rz[b] = az
    hits[b]++
  }

  const rows: BodyMeta['torsoProfile'] = []
  for (let b = 0; b < BINS; b++) {
    if (hits[b] < 4) continue
    rows.push({
      y: +(y0 + (b + 0.5) * binH).toFixed(5),
      rx: +rx[b].toFixed(5),
      rz: +rz[b].toFixed(5),
    })
  }
  return rows
}

/**
 * 按角度实测身体外轮廓，供衣物直接取点。
 *
 * 为什么不用椭圆：躯干截面不是椭圆。乳房是左右两瓣、髋骨在两侧外凸、
 * 肩胛在后上方——用一条 rx/rz 的椭圆去套，凸出来的地方衣服就切进去（穿模），
 * 凹进去的地方衣服就悬空。绕一圈量半径没有这个近似误差。
 *
 * 取每格的最大半径 = 取外轮廓包络，天然偏保守（宁可衣服略松，也不穿模）。
 */
function sliceProfile(
  positions: Float32Array,
  dominant: Int32Array,
  count: number,
  yLo: number,
  yHi: number,
  opts: { bins?: number; ang?: number; skipArms?: boolean } = {},
): SliceRow[] {
  const BINS = opts.bins ?? 44
  const ang = opts.ang ?? SLICE_ANG
  // 手臂必须排除：垂下来的上臂/前臂在 x 上到 20-25cm，算进来会把
  // 侧面半径撑成两倍，"T恤"直接变成帐篷。腿要保留——下摆和短裤都在腿区。
  // 唯一的例外是肩部那几厘米：那里三角肌本来就是外轮廓的一部分，见 shoulderProfile。
  const skip = opts.skipArms === false
    ? new Set<number>()
    : new Set([
        JOINT_INDEX.get('upperArmL')!,
        JOINT_INDEX.get('upperArmR')!,
        JOINT_INDEX.get('foreArmL')!,
        JOINT_INDEX.get('foreArmR')!,
        JOINT_INDEX.get('handL')!,
        JOINT_INDEX.get('handR')!,
      ])
  const rows: Float64Array[] = Array.from({ length: BINS }, () => new Float64Array(ang))
  const binH = (yHi - yLo) / BINS || 1
  for (let i = 0; i < count; i++) {
    if (skip.has(dominant[i])) continue
    const y = positions[i * 3 + 1]
    if (y < yLo || y > yHi) continue
    const x = positions[i * 3]
    const z = positions[i * 3 + 2]
    const rad = Math.hypot(x, z)
    if (rad < 1e-5) continue
    // 与衣物参数化一致：x = sinθ·r, z = cosθ·r
    let a = Math.atan2(x, z)
    if (a < 0) a += Math.PI * 2
    // 角度分格必须【以 i·Δ 为中心】，不能用 floor 的左闭区间。
    // 用左闭区间时 bin i 覆盖 [iΔ,(i+1)Δ)，它的镜像落在 bin 31-i 而不是 32-i——
    // 左右各差半格，于是"每格取最大值"在左右两侧量到的其实是同一圈上偏了半格
    // 的两个点。身体左右对称，这张表却差出 1.6cm（髋部实测），白 T 就歪了，
    // 黑短裤也从偏窄的那一侧顶出来。Math.round 天然给出居中的格子。
    const ai = Math.round((a / (Math.PI * 2)) * ang) % ang
    const bi = Math.min(BINS - 1, Math.max(0, Math.floor((y - yLo) / binH)))
    if (rad > rows[bi][ai]) rows[bi][ai] = rad
  }

  // 空格补齐。
  //
  // 必须【先沿 y 补，再沿角度补】，不能只做环向。
  // 顶点是按环排布的：某一层环在某个方向上没有顶点很常见（肩顶那层就只在
  // 右肩有顶点、左肩 110° 是空的）。只做环向补齐时，它只能去找同一层上
  // 离得最近的非空格——可能隔着 100°，补出来 2.7cm（真实肩头 17.8cm）。
  // 这一格再被相邻两层插值，整个肩顶的半径就塌掉 2cm，
  // 衣身肩顶按塌掉的线走，肩头就露出一条肉。
  // 沿 y 补是对的：身体表面在竖直方向连续，上下两层同一个角度的值才可信。
  for (let a = 0; a < ang; a++) {
    const known: number[] = []
    for (let b = 0; b < BINS; b++) if (rows[b][a] > 1e-5) known.push(b)
    if (known.length === 0) continue
    for (let b = 0; b < BINS; b++) {
      if (rows[b][a] > 1e-5) continue
      // 找上下最近的两个已知层，线性插值；只有一侧时用那一侧的值
      let up = -1
      let dn = -1
      for (const k of known) {
        if (k < b) dn = k
        else if (k > b) { up = k; break }
      }
      if (dn >= 0 && up >= 0) {
        const t = (b - dn) / (up - dn)
        rows[b][a] = rows[dn][a] + (rows[up][a] - rows[dn][a]) * t
      } else {
        rows[b][a] = rows[dn >= 0 ? dn : up][a]
      }
    }
  }
  // 仍然空着的（整列都没有顶点，比如腋下）再沿环向取左右邻格的较大者
  for (const row of rows) {
    for (let a = 0; a < ang; a++) {
      if (row[a] > 1e-5) continue
      for (let d = 1; d < ang; d++) {
        const l = row[(a - d + ang) % ang]
        const h = row[(a + d) % ang]
        if (l > 1e-5 || h > 1e-5) {
          row[a] = Math.max(l, h)
          break
        }
      }
    }
  }

  // 环向平滑一次，避免折线在衣服上留下棱
  const smoothed = rows.map((row) => {
    const out = new Float64Array(ang)
    for (let a = 0; a < ang; a++) {
      out[a] = (row[(a - 1 + ang) % ang] + 2 * row[a] + row[(a + 1) % ang]) / 4
    }
    return out
  })

  const result: SliceRow[] = []
  for (let b = 0; b < BINS; b++) {
    if (smoothed[b].every((v) => v <= 1e-5)) continue
    result.push({
      y: +(yLo + (b + 0.5) * binH).toFixed(5),
      r: Array.from(smoothed[b], (v) => +v.toFixed(5)),
    })
  }
  return result
}

/**
 * 单腿逐高度的横截面。
 *
 * 整身按角度的轮廓在分腿点以下是无效的：两腿之间是空的，θ=0 方向量不到表面，
 * 补空值会得到忽大忽小的半径。下装要的是"这条腿多粗、中心在哪"，所以单独量。
 */
function legProfile(
  t: { positions: Float32Array; joints: Uint16Array; weights: Float32Array; vertexCount: number },
  yLo: number,
  yHi: number,
): { y: number; cx: number; cz: number; rx: number; rz: number }[] {
  const idx = JOINTS.indexOf('thighL')
  const BINS = 26
  const binH = (yHi - yLo) / BINS || 1
  const rows = Array.from({ length: BINS }, () => ({
    n: 0,
    x0: Infinity,
    x1: -Infinity,
    z0: Infinity,
    z1: -Infinity,
  }))
  for (let i = 0; i < t.vertexCount; i++) {
    if (t.joints[i * 4] !== idx || t.weights[i * 4] < 0.5) continue
    const y = t.positions[i * 3 + 1]
    if (y < yLo || y > yHi) continue
    const b = Math.min(BINS - 1, Math.max(0, Math.floor((y - yLo) / binH)))
    const r = rows[b]
    const x = t.positions[i * 3]
    const z = t.positions[i * 3 + 2]
    r.n++
    if (x < r.x0) r.x0 = x
    if (x > r.x1) r.x1 = x
    if (z < r.z0) r.z0 = z
    if (z > r.z1) r.z1 = z
  }
  const out: { y: number; cx: number; cz: number; rx: number; rz: number }[] = []
  for (let b = 0; b < BINS; b++) {
    const r = rows[b]
    if (r.n < 6) continue
    out.push({
      y: +(yLo + (b + 0.5) * binH).toFixed(5),
      cx: +((r.x0 + r.x1) / 2).toFixed(5),
      cz: +((r.z0 + r.z1) / 2).toFixed(5),
      rx: +((r.x1 - r.x0) / 2).toFixed(5),
      rz: +((r.z1 - r.z0) / 2).toFixed(5),
    })
  }
  // 从高到低排列，legAt 的二分会假设这个顺序
  out.sort((a, b) => b.y - a.y)
  // 顶部桶是不可信的：越靠近裆部，大腿外侧那圈顶点的主导骨就换成了 hips，
  // 只剩内侧/前方一小片还算 thighL。量出来的包围盒于是「中心偏外、半轴偏小」
  // （实测 91.4cm 处 cx=10.5/rx=4.7，而下面 88.2cm 处是 8.8/7.4）——
  // 裤腿顶部按这个行起筒，就会在裆部收成一个偏外的小椭圆，渲染出黑色尖角。
  // 这里把这种「比下一行明显更窄」的顶部桶丢掉，让 legAt 直接沿用下面可靠的那行。
  while (out.length >= 3 && out[0].rx < 0.85 * out[1].rx) out.shift()
  return out
}

/** 找出材质名匹配的网格 */
function findByMaterial(root: THREE.Object3D, matName: string): THREE.SkinnedMesh | null {
  let hit: THREE.SkinnedMesh | null = null
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (hit || !m.isMesh) return
    const mat = Array.isArray(m.material) ? m.material[0] : m.material
    if ((mat as THREE.Material)?.name === matName) hit = m
  })
  return hit
}

function toHair(mesh: THREE.SkinnedMesh, headJoint: number, heads: Record<string, THREE.Vector3>): HairTemplate {
  const geo = mesh.geometry
  const pos = geo.getAttribute('position')
  const n = pos.count
  const positions = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix)
    positions[i * 3] = v.x
    positions[i * 3 + 1] = v.y
    positions[i * 3 + 2] = v.z
  }
  const idx = geo.getIndex()
  const indices = idx
    ? Uint32Array.from(idx.array as ArrayLike<number>)
    : Uint32Array.from({ length: n }, (_, i) => i)
  void headJoint
  void heads
  return { positions, indices }
}

function toEyes(
  mesh: THREE.SkinnedMesh,
  heads: Record<string, THREE.Vector3>,
): EyesTemplate {
  const raw = readSkinned(mesh)
  const merged = mergeWeights(raw, mesh.skeleton.bones)
  return {
    positions: raw.positions,
    uvs: raw.uvs ?? new Float32Array(raw.count * 2),
    joints: merged.joints,
    weights: merged.weights,
    indices: raw.indices,
    vertexCount: raw.count,
  }
}


function firstMaterial(mesh: THREE.Mesh): THREE.Material | null {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  return m ?? null
}

/** 深棕发色。资产的发色是接近白的米色，直接透传会像戴了顶白假发 */
function tintHair(src: THREE.Material | null): THREE.Material | null {
  if (!src) return null
  const mat = (src as THREE.MeshStandardMaterial).clone()
  if ('color' in mat && (mat as THREE.MeshStandardMaterial).color) {
    ;(mat as THREE.MeshStandardMaterial).color.set('#3a2c24')
  }
  if ('roughness' in mat) (mat as THREE.MeshStandardMaterial).roughness = 0.58
  mat.needsUpdate = true
  return mat
}


/** 高斯权重：把"某个高度附近的形变"做成平滑过渡，避免出现硬边 */
function band(y: number, mu: number, sigma: number): number {
  const d = (y - mu) / sigma
  return Math.exp(-d * d)
}

function masculinize(pos: Float32Array, count: number, heads: Record<string, THREE.Vector3>) {
  const neckY = heads.neck?.y ?? 0.83
  const headY = heads.head?.y ?? 0.88

  for (let i = 0; i < count; i++) {
    const y = pos[i * 3 + 1]
    const z = pos[i * 3 + 2]

    // 下颌：颅腔下半部横向加宽，脸更方
    const jaw = band(y, headY - 0.022, 0.024)
    if (jaw > 0.02) pos[i * 3] *= 1 + jaw * 0.085

    // 眉弓：眼线以上往前顶一点，男性额头更"压"下来
    const brow = band(y, headY + 0.028, 0.016)
    if (brow > 0.02 && z > 0.02) {
      pos[i * 3 + 2] = z + brow * Math.min(1, (z - 0.02) / 0.04) * 0.006
    }

    // 脖子：加粗，男性颈围比女性大 15% 左右
    const neck = band(y, neckY, 0.03)
    if (neck > 0.02) {
      pos[i * 3] *= 1 + neck * 0.09
      pos[i * 3 + 2] *= 1 + neck * 0.07
    }
  }
}


/**
 * 头皮壳：把颅顶那圈皮肤顶点沿法线外扩一点点，直接当"头发底色"。
 *
 * 两个用途：
 *   - 垫在长发下面。资产的长发是 1 万来个三角形的发片，
 *     发片之间必然有缝，缝里露出的就是皮肤——看起来像"头发缺了一块"。
 *     垫一层同色的头皮，缝里透出来的是头发色而不是肉色，视觉上就连续了。
 */
function scalpShell(
  positions: Float32Array,
  indices: Uint32Array,
  joints: Uint16Array,
  weights: Float32Array,
  count: number,
  heads: Record<string, THREE.Vector3>,
  offset: number,
  /** 前额发际线往下留多少（相对头顶）。垫在长发下面，可以留低一点 */
  frontDrop: number,
): HairTemplate | null {
  const headIdx = JOINT_INDEX.get('head')
  if (headIdx === undefined) return null
  const headY = heads.head?.y ?? 0.88

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))
  geo.computeVertexNormals()
  const normals = geo.getAttribute('normal')

  // 头顶高度只能从顶点量：head 骨在颅底，不能当基准
  let topY = headY
  for (let i = 0; i < count; i++) {
    if (joints[i * 4] !== headIdx || weights[i * 4] < 0.55) continue
    const y = positions[i * 3 + 1]
    if (y > topY) topY = y
  }

  const keep = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    if (joints[i * 4] !== headIdx || weights[i * 4] < 0.55) continue
    const y = positions[i * 3 + 1]
    const z = positions[i * 3 + 2]
    // 分三段收边：正面留到发际线（额头以上），侧面留到耳上，后脑留到脖子
    const limit = z > 0.02 ? topY - frontDrop : z < -0.02 ? topY - 0.115 : topY - 0.075
    if (y > limit) keep[i] = 1
  }

  const remap = new Int32Array(count).fill(-1)
  const outPos: number[] = []
  const outIdx: number[] = []
  for (let i = 0; i < count; i++) {
    if (!keep[i]) continue
    remap[i] = outPos.length / 3
    outPos.push(
      positions[i * 3] + normals.getX(i) * offset,
      positions[i * 3 + 1] + normals.getY(i) * offset,
      positions[i * 3 + 2] + normals.getZ(i) * offset,
    )
  }
  if (outPos.length === 0) return null

  for (let f = 0; f < indices.length; f += 3) {
    const a = indices[f]
    const b = indices[f + 1]
    const c = indices[f + 2]
    if (remap[a] < 0 || remap[b] < 0 || remap[c] < 0) continue
    outIdx.push(remap[a], remap[b], remap[c])
  }
  if (outIdx.length === 0) return null
  geo.dispose()

  return {
    positions: new Float32Array(outPos),
    indices: new Uint32Array(outIdx),
  }
}

export interface AvatarBuildResult {
  template: BodyTemplate
  /** 提取过程的中间量，便于调试 */
  debug: {
    boneCount: number
    bodyVerts: number
    hairVerts: number
    eyeVerts: number
    armAngleBefore: [number, number]
  }
}

export async function loadAvatarTemplate(url: string): Promise<AvatarBuildResult> {
  const gltf = await new GLTFLoader().loadAsync(url)
  const root = gltf.scene
  root.updateMatrixWorld(true)

  const bodyMesh = findByMaterial(root, 'body')
  if (!bodyMesh) throw new Error('avatar glb: no mesh with material "body"')
  const hairMesh = findByMaterial(root, 'hair_inner')
  const eyeMesh = findByMaterial(root, 'eyes_inner')

  // 用修改过的皮肤纹理覆盖 GLB 内嵌的（眉毛/瞳孔已染黑）
  try {
    const tex = await new THREE.TextureLoader().loadAsync(`${BASE}models/body-skin.jpg`)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    tex.flipY = false // glTF 内嵌纹理不翻转，外部覆盖也要保持一致
    const mat = Array.isArray(bodyMesh.material) ? bodyMesh.material[0] : bodyMesh.material
    if (mat && 'map' in mat) {
      ;(mat as THREE.MeshStandardMaterial).map = tex
      ;(mat as THREE.MeshStandardMaterial).needsUpdate = true
    }
  } catch {
    // 外部纹理加载失败就用 GLB 内嵌的，不影响主流程
  }

  const bones = bodyMesh.skeleton.bones
  const bonePos = boneWorldPositions(bodyMesh)
  const heads = jointHeadsFrom(bones, bonePos)

  const raw = readSkinned(bodyMesh)
  const merged = mergeWeights(raw, bones)

  // 记录转换前的手臂角度，用于日志
  const angleOf = (side: 'L' | 'R') => {
    const u = heads[`upperArm${side}`]
    const f = heads[`foreArm${side}`]
    if (!u || !f) return 0
    return Math.atan2(Math.abs(f.x - u.x), Math.abs(f.y - u.y))
  }
  const armAngleBefore: [number, number] = [angleOf('L'), angleOf('R')]

  reposeArms(raw, merged, heads)

  // 归一化：身高 → 1.0，脚底 y=0
  let y0 = Infinity
  let y1 = -Infinity
  for (let i = 0; i < raw.count; i++) {
    const y = raw.positions[i * 3 + 1]
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const scale = 1 / (y1 - y0 || 1)
  for (let i = 0; i < raw.count; i++) {
    raw.positions[i * 3] *= scale
    raw.positions[i * 3 + 1] = (raw.positions[i * 3 + 1] - y0) * scale
    raw.positions[i * 3 + 2] *= scale
  }

  // 躯干在 z 上居中（有些资产的原点不在重心）
  const torsoJoints = new Set(['hips', 'spine', 'chest'].map((n) => JOINT_INDEX.get(n)!))
  const zs: number[] = []
  for (let i = 0; i < raw.count; i++) {
    if (torsoJoints.has(merged.dominant[i])) zs.push(raw.positions[i * 3 + 2])
  }
  zs.sort((a, b) => a - b)
  const zCenter = zs.length ? zs[Math.floor(zs.length / 2)] : 0
  if (Math.abs(zCenter) > 1e-4) {
    for (let i = 0; i < raw.count; i++) raw.positions[i * 3 + 2] -= zCenter
  }

  // 归一化后的骨位：scalpShell 都在这套坐标里判断高度
  const nheads: Record<string, THREE.Vector3> = {}
  for (const [name, v] of Object.entries(heads)) {
    nheads[name] = new THREE.Vector3(v.x * scale, (v.y - y0) * scale, v.z * scale - zCenter)
  }

  const headMap: Record<string, [number, number, number]> = {}
  for (const [name, v] of Object.entries(heads)) {
    headMap[name] = [
      +(v.x * scale).toFixed(5),
      +((v.y - y0) * scale).toFixed(5),
      +(v.z * scale - zCenter).toFixed(5),
    ]
  }

  const meta: BodyMeta = {
    joints: [...JOINTS],
    jointHeads: headMap,
    torsoProfile: torsoProfile(raw.positions, merged.dominant, raw.count, heads),
    // 从大腿中部量到脖子：下摆、短裤、裙腰全在这段范围内
    sliceProfile: sliceProfile(
      raw.positions,
      merged.dominant,
      raw.count,
      (nheads['thighL']?.y ?? 0.54) - 0.22,
      0.975,
    ),
    // 肩部那 5cm 单独量一张【含手臂】的表：衣身收口时只按躯干轮廓走，
    // 肩顶（三角肌最外到 18.9cm，而躯干只有 12.6cm）就会露出一条肉。
    // 24 格（15°）：12 格时三角肌的尖峰被抹平，肩顶地板按矮 1cm 的线走。
    shoulderProfile: sliceProfile(
      raw.positions,
      merged.dominant,
      raw.count,
      (nheads['upperArmL']?.y ?? 0.82) - 0.015,
      (nheads['neck']?.y ?? 0.84) + 0.025,
      { bins: 24, ang: 48, skipArms: false },
    ),
  }

  const headJoint = JOINT_INDEX.get('head')!
  // 头皮壳：垫在长发下面补发缝
  const scalp = scalpShell(
    raw.positions,
    raw.indices,
    merged.joints,
    merged.weights,
    raw.count,
    nheads,
    0.0025,
    0.05,
  )
  // 长发保留
  const hair = hairMesh ? scaleHair(toHair(hairMesh, headJoint, heads), scale, y0, zCenter, hairMesh) : null
  const eyes = eyeMesh ? scaleEyes(toEyes(eyeMesh, heads), scale, y0, zCenter, eyeMesh) : null

  const template: BodyTemplate = {
    meta,
    positions: raw.positions,
    uvs: raw.uvs ?? new Float32Array(raw.count * 2),
    joints: merged.joints,
    weights: merged.weights,
    indices: raw.indices,
    vertexCount: raw.count,
    hair,
    scalp,
    eyes,
    // 资产自带照片级皮肤贴图、发色和眼球贴图，直接透传，别再套程序化材质
    materials: {
      skin: firstMaterial(bodyMesh),
      // 头发的 baseColorFactor 是接近白的米色（0.98/0.95/0.93），又没有颜色贴图，
      // 直接透传会渲染成"一头白发"。这里按深棕给一个写实发色，
      // 法线贴图仍然用资产自带的，发丝走向不会丢。
      hair: hairMesh ? tintHair(firstMaterial(hairMesh)) : null,
      eyes: eyeMesh ? firstMaterial(eyeMesh) : null,
    },
  }

  return {
    template,
    debug: {
      boneCount: bones.length,
      bodyVerts: raw.count,
      hairVerts: hair ? hair.positions.length / 3 : 0,
      eyeVerts: eyes ? eyes.vertexCount : 0,
      armAngleBefore,
    },
  }
}

/** 头发/眼球是在各自 mesh 的局部空间读的，要按同一套归一化参数变换 */
function scaleHair(
  hair: HairTemplate,
  scale: number,
  y0: number,
  zCenter: number,
  mesh: THREE.SkinnedMesh,
): HairTemplate {
  void mesh
  const p = hair.positions
  for (let i = 0; i < p.length / 3; i++) {
    p[i * 3] *= scale
    p[i * 3 + 1] = (p[i * 3 + 1] - y0) * scale
    p[i * 3 + 2] = (p[i * 3 + 2] - zCenter) * scale
  }
  return hair
}

function scaleEyes(
  eyes: EyesTemplate,
  scale: number,
  y0: number,
  zCenter: number,
  mesh: THREE.SkinnedMesh,
): EyesTemplate {
  void mesh
  const p = eyes.positions
  for (let i = 0; i < p.length / 3; i++) {
    p[i * 3] *= scale
    p[i * 3 + 1] = (p[i * 3 + 1] - y0) * scale
    p[i * 3 + 2] = (p[i * 3 + 2] - zCenter) * scale
  }
  return eyes
}

/**
 * 从模板实测出身体比例，交给 BodyRig 当骨架锚点。
 *
 * 这是"保持原人物形象"的关键一步：参数化骨架原先用固定系数假设比例，
 * 而真实资产的腿长、腰线、头身比都不一样。把骨架改成跟随资产，
 * 衣服就会按真实比例生成，人体顶点也退化成纯缩放（不再被拉伸）。
 */
function profAt(rows: BodyMeta['torsoProfile'], y: number): Vec2 {
  if (rows.length === 0) return { rx: 0, rz: 0 }
  if (y <= rows[0].y) return rows[0]
  const last = rows[rows.length - 1]
  if (y >= last.y) return last
  let lo = 0, hi = rows.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (rows[mid].y <= y) lo = mid
    else hi = mid
  }
  const a = rows[lo], b = rows[hi]
  const f = (y - a.y) / (b.y - a.y || 1)
  return { rx: a.rx + (b.rx - a.rx) * f, rz: a.rz + (b.rz - a.rz) * f }
}

export function templateAnchors(t: BodyTemplate): LandmarksAnchor {
  const j = t.meta.jointHeads
  const at = (n: string): [number, number, number] => j[n] ?? [0, 0, 0]

  const hips = at('hips')
  const spine = at('spine')
  const chest = at('chest')
  const neck = at('neck')
  const head = at('head')
  const thigh = at('thighL')
  const shin = at('shinL')
  const foot = at('footL')
  const upper = at('upperArmL')
  const fore = at('foreArmL')
  const hand = at('handL')

  // 头顶与头半宽只能从顶点量：骨骼里没有这两个信息
  const headIdx = JOINTS.indexOf('head')
  let topY = head[1]
  let halfW = 0
  for (let i = 0; i < t.vertexCount; i++) {
    if (t.joints[i * 4] !== headIdx || t.weights[i * 4] < 0.5) continue
    const y = t.positions[i * 3 + 1]
    if (y > topY) topY = y
    // 只在颅腔高度以上量宽度，避免把下颌和脖子算进来
    if (y > head[1] + (topY - head[1]) * 0.15) {
      const ax = Math.abs(t.positions[i * 3])
      if (ax > halfW) halfW = ax
    }
  }

  // Mixamo 的 Head 骨在颅底，颅腔中心大约在颅底到头顶的 45% 处
  const headCenterY = head[1] + (topY - head[1]) * 0.45

  const armDx = hand[0] - upper[0]
  const armDy = hand[1] - upper[1]
  const armDz = hand[2] - upper[2]
  const armLen = Math.hypot(armDx, armDy, armDz)

  // 肘在「肩→腕」连线上的归一化位置。实测 0.511，而骨架原先假设 0.47，
  // 腕又只放到 0.92 臂长处——手部顶点被硬拽回 8% 臂长（约 4cm），
  // 手腕处就折出一道褶。这里把实测值交给骨架，腕落在 1.0，整条手臂退化成纯缩放。
  const elbowDx = fore[0] - upper[0]
  const elbowDy = fore[1] - upper[1]
  const elbowDz = fore[2] - upper[2]
  const elbowT = Math.min(0.75, Math.max(0.3, Math.hypot(elbowDx, elbowDy, elbowDz) / (armLen || 1)))

  // 资产实测躯干截面，供骨架围度跟随资产（保持原资产比例优先）
  const profile = t.meta.torsoProfile
  const chestRadii = profAt(profile, chest[1])
  const waistRadii = profAt(profile, spine[1])
  const hipRadii = profAt(profile, hips[1])

  // 大腿实测：股骨下方 5%H 处取 thighL 主导顶点的横截面。
  // 下装腿管的中心与半径原先都是按髋宽猜的（hipR.rx*0.46 / 0.052H），
  // 实测中心在 0.085、半宽 0.078——猜出来的中心偏内 2cm、半径偏大 1.5cm，
  // 于是两条腿管在中间粘成一块、外侧又盖不住大腿（露肉）。
  const thighIdx = JOINTS.indexOf('thighL')
  let txMin = Infinity
  let txMax = -Infinity
  let tzMin = Infinity
  let tzMax = -Infinity
  const probeY = thigh[1] - 0.05
  for (let i = 0; i < t.vertexCount; i++) {
    if (t.joints[i * 4] !== thighIdx || t.weights[i * 4] < 0.5) continue
    if (Math.abs(t.positions[i * 3 + 1] - probeY) > 0.02) continue
    const x = t.positions[i * 3]
    const z = t.positions[i * 3 + 2]
    if (x < txMin) txMin = x
    if (x > txMax) txMax = x
    if (z < tzMin) tzMin = z
    if (z > tzMax) tzMax = z
  }
  const thighBox = Number.isFinite(txMin)
    ? {
        cx: (txMin + txMax) / 2,
        cz: (tzMin + tzMax) / 2,
        rx: (txMax - txMin) / 2,
        rz: (tzMax - tzMin) / 2,
      }
    : undefined

  // 真实裆点：两腿开始分开、中缝不再有皮肉的那一层。
  //
  // crotchY 用的是股骨关节（54%H），比解剖学裆点（49%H）高出 8cm。下装按
  // crotchY 分腿，裆部那 8cm 就是一个敞开的洞——深度图实测裆中心的人体
  // 比裤面还靠前 62mm，渲染出来是短裤裆部透出内裤。这里直接量：
  // 从股骨关节往下扫，找中缝（|x| < 1cm）里还有顶点的最低一层。
  let perineumY = thigh[1] - 0.05
  {
    const lo = thigh[1] - 0.14
    let y = thigh[1]
    let lastMerged = -Infinity
    while (y > lo) {
      let mn = Infinity
      for (let i = 0; i < t.vertexCount; i++) {
        if (Math.abs(t.positions[i * 3 + 1] - y) > 0.0015) continue
        const ax = Math.abs(t.positions[i * 3])
        if (ax < mn) mn = ax
      }
      if (mn < 0.006) lastMerged = y
      else if (y < lastMerged - 0.015) break
      y -= 0.002
    }
    if (Number.isFinite(lastMerged)) perineumY = lastMerged
  }

  return {
    crotchY: thigh[1],
    perineumY,
    kneeY: shin[1],
    ankleY: foot[1],
    hipY: hips[1],
    waistY: spine[1],
    chestY: chest[1],
    shoulderY: upper[1],
    neckY: neck[1],
    headCenterY,
    headR: Math.max(halfW, 0.03),
    armLen,
    armOriginX: Math.abs(upper[0]),
    elbowT,
    // 19 骨实测位置原样交给骨架。腕部折痕的根因就是"骨架骨位和模板骨位差几毫米"，
    // 差多少折多少——把骨位对齐之后整具身体退化成同一个纯缩放，褶子没有生成条件。
    joints: { ...j },
    chestRadii,
    waistRadii,
    hipRadii,
    // 完整的截面曲线直接交给骨架，radiusAt 用它代替 buildProfile 的平滑曲线
    torsoProfile: profile,
    // 按角度的实测轮廓：衣物按它取点，乳房两瓣/髋骨/肩胛都不会再穿模
    sliceProfile: t.meta.sliceProfile,
    shoulderProfile: t.meta.shoulderProfile,
    thigh: thighBox,
    legProfile: legProfile(
      { positions: t.positions, joints: t.joints, weights: t.weights, vertexCount: t.vertexCount },
      foot[1] + 0.03,
      thigh[1] + 0.04,
    ),
  }
}
