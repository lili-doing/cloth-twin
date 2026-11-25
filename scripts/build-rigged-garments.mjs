/**
 * 把用户实拍衣物生成的 AI GLB（无骨骼）改造成可随身体动的蒙皮 GLB。
 *
 * 定稿方案（2026-11-23）：**形状一点都不改，只加权重**。
 *   1. 摆放完全复刻 viewer.fitAiGarment 的原始整件各向异性缩放 + 平移
 *      （`originalPlacement()`）：纵向按档案衣长压一次，横向/深度只在
 *      胸线（上装）或臀线（下装）量一次模型尺寸，够宽就 1:1。
 *      喇叭裤脚、膝褶、V 领交叠、肩缝连续性因此逐点保留。
 *      试过的"按部位逐点映射 / 裤腿逐高度对齐 legAt() / 袖子沿轴压缩"
 *      都会把布料揉成积木或把袖子甩开，已被用户否决，不要改回去。
 *   2. 上装额外叠一层保守贴身（TOP_CONFORM）：只把"悬空量"收掉一半，
 *      收的是相对量，同截面上褶皱的起伏只被等比压小、不会被抹平；袖子跳过。
 *   3. 不靠 KDTree 从人体顶点继承权重。按语义区域（躯干/袖子/裤腿）
 *      解析式生成权重，袖子绝不会被误绑到躯干骨。
 *   4. 保留原 GLB 的材质、贴图、UV；下装法线按 S⁻¹·R 精确变换以保留分缝。
 *
 * 输出的顶点在【归一化人体空间】（身高=1，脚底 y=0），运行时按 rig.lm.H 整体缩放。
 * 原路径那条"髋带径向兜底"（clampAiGarmentToBody）留在运行时做，因为它要用
 * BodyRig.radiusAtTheta（含分腿点以下的腿区凸包），离线算不出同一套值。
 *
 * 用法：
 *   node scripts/build-rigged-garments.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadGlb, meshes, readPrim, nodeWorld, M } from '../human_3D/scripts/glb.mjs'

const ROOT = process.cwd()
const RIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/avatar-rig-cache.json'), 'utf8'))
const WARDROBE = path.join(ROOT, 'public/wardrobe')
const ITEMS = [
  { id: 'g_iryv9do3amw', kind: 'top', spec: { length: 66, sleeve: 58, chest: 110, shoulder: 48, ease: 12 } },
  { id: 'g_zqmbc5pak9z', kind: 'bottom', spec: { length: 98, waist: 80, hip: 100, ease: 6 } },
]

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) }
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

const JP = RIG.lm.jointPos
const H = RIG.H

/** 人体半径：RIG.radius 是米制、32 个角度，全部按身高归一化 */
function bodyRadius(y, theta) {
  const rows = RIG.radius
  const ANG = RIG.ang
  const fy = clamp(y / H, 0, 1) * (rows.length - 1) // 入参是米制高度
  const i0 = Math.floor(fy), i1 = Math.min(rows.length - 1, i0 + 1), ty = fy - i0
  let a = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * ANG
  const a0 = Math.floor(a) % ANG, a1 = (a0 + 1) % ANG, ta = a - Math.floor(a)
  const r0 = lerp(rows[i0].r[a0], rows[i0].r[a1], ta)
  const r1 = lerp(rows[i1].r[a0], rows[i1].r[a1], ta)
  return lerp(r0, r1, ty) // 米制，与原始 GLB 同单位
}

/** 人体椭圆半轴（米），与 BodyRig.radiusAt 同一来源（rig-export 采样的 ellipse 表） */
function ellipseAt(y) {
  const rows = RIG.ellipse
  if (!rows?.length) return { rx: 0.15, rz: 0.13 }
  const fy = clamp(y / H, 0, 1) * (rows.length - 1)
  const i0 = Math.floor(fy), i1 = Math.min(rows.length - 1, i0 + 1), t = fy - i0
  return { rx: lerp(rows[i0].rx, rows[i1].rx, t), rz: lerp(rows[i0].rz, rows[i1].rz, t) }
}


/** 从 GLB 读取世界坐标下的网格（把节点旋转烘焙进顶点，输出节点用单位变换） */
function readWorldMesh(name) {
  const g = loadGlb(path.join(WARDROBE, `${name}.glb`))
  const world = nodeWorld(g)
  const meshNode = g.json.nodes.findIndex((n) => n.mesh !== undefined)
  const meshIndex = g.json.nodes[meshNode].mesh
  const primIndex = 0
  const mat = world[meshNode] || M.id()
  const prim = g.json.meshes[meshIndex].primitives[primIndex]
  const { pos, idx, uv, nrm } = {
    ...readPrim(g, prim),
    nrm: prim.attributes.NORMAL !== undefined
      ? (await0(g, prim.attributes.NORMAL)) : null,
  }
  const positions = new Float64Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const v = M.xform(mat, [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]])
    positions[i * 3] = v[0]; positions[i * 3 + 1] = v[1]; positions[i * 3 + 2] = v[2]
  }
  const indices = idx ? Int32Array.from(idx.data) : Int32Array.from({ length: pos.count }, (_, i) => i)
  return { g, prim, meshIndex, primIndex, positions, indices, uv, nrm, count: pos.count, nodeMatrix: mat }
}
// readPrim 不读 NORMAL，这里单独取
function await0(g, accessorIndex) {
  const { accessor } = globalThis.__glbAccessors || {}
  void accessor
  return readAccessor(g, accessorIndex)
}
function readAccessor(g, index) {
  const a = g.json.accessors[index]
  const map = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
  const Arr = map[a.componentType], n = comps[a.type]
  const bv = g.json.bufferViews[a.bufferView]
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const stride = bv.byteStride ?? n * Arr.BYTES_PER_ELEMENT
  const out = new Arr(a.count * n)
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
    const o = base + i * stride + k * Arr.BYTES_PER_ELEMENT
    out[i * n + k] = Arr === Float32Array ? g.bin.readFloatLE(o)
      : Arr === Uint16Array ? g.bin.readUInt16LE(o)
        : Arr === Uint32Array ? g.bin.readUInt32LE(o) : g.bin.readUInt8(o)
  }
  return { data: out, n, count: a.count }
}

function percentiles(values, qs) {
  const a = Array.from(values).sort((x, y) => x - y)
  return qs.map((q) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0)
}

/** 逐高度带统计衣服的 |x| 中位数，用来找结构点 */
function profileY(positions, count, bands = 32) {
  let y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < count; i++) { const y = positions[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y }
  const h = (y1 - y0) / bands
  const rows = []
  for (let b = 0; b < bands; b++) {
    const yc = y0 + (b + 0.5) * h
    const ax = [], xr = [], zr = []
    for (let i = 0; i < count; i++) {
      if (Math.abs(positions[i * 3 + 1] - yc) > h / 2) continue
      const x = positions[i * 3]
      ax.push(Math.abs(x)); xr.push(x); zr.push(positions[i * 3 + 2])
    }
    if (ax.length < 10) continue
    const p = percentiles(ax, [0, .1, .25, .5, .75, .9, 1])
    rows.push({ y: yc, n: ax.length, ax: p, x0: Math.min(...xr), x1: Math.max(...xr), z0: Math.min(...zr), z1: Math.max(...zr) })
  }
  return { y0, y1, rows }
}


function topLandmarks(pos, count) {
  const { y0, y1, rows } = profileY(pos, count)
  const bodyRows = rows.filter((r) => r.y > y0 + 0.3 * (y1 - y0))
  const minMed = percentiles(bodyRows.map((r) => r.ax[3]), [0.2])[0]
  // 下摆：从袖口往上扫，第一次回到躯干宽度（|x| 中位数）的那一层。
  // 不能从下往上找"超过阈值"——最底层整圈都是袖口，会立刻命中。
  const hemRow = rows.find((r) => r.y > y0 + 0.08 * (y1 - y0) && r.ax[3] <= 1.25 * minMed)
  const yHem = hemRow ? hemRow.y : y0 + 0.24 * (y1 - y0)
  // 肩线：上半段 p75 最大处
  const upper = rows.filter((r) => r.y > yHem + 0.55 * (y1 - yHem))
  const shRow = upper.reduce((best, r) => (r.ax[5] > (best?.ax[5] ?? 0) ? r : best), null)
  const yShoulder = shRow ? shRow.y : y1 - 0.09 * (y1 - yHem)
  // 袖中心：下摆以下（只有袖子）取外侧顶点；肩部取同侧外侧顶点
  const armCenter = (sign, yLo, yHi, xMin) => {
    let sx = 0, sy = 0, sz = 0, n = 0
    for (let i = 0; i < count; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
      if (sign * x < xMin || y < yLo || y > yHi) continue
      sx += x; sy += y; sz += z; n++
    }
    return n ? [sx / n, sy / n, sz / n] : [sign * xMin, (yLo + yHi) / 2, 0]
  }
  const cuff = (sign) => armCenter(sign, y0, y0 + 0.09 * (y1 - y0), 0.25)
  // 袖山上沿不能用 yShoulder 那几厘米（那里量到的是肩片/领口，z 偏后），
  // 否则整条袖轴会往后偏，中段袖子被判成"非袖"而塌回衣身。
  const shoulder = (sign) => armCenter(sign, yShoulder - 0.18 * (y1 - y0), yShoulder - 0.06 * (y1 - y0), 0.23)
  return { y0, y1, yHem, yShoulder, cuff, shoulder }
}
function bottomLandmarks(pos, count) {
  const { y0, y1, rows } = profileY(pos, count)
  const minAx = rows.filter((r) => r.y < y0 + 0.55 * (y1 - y0)).map((r) => r.ax[0])
  // 从腰头往下找第一条出现"中缝"的带：那才是分裆点。
  // 从下往上找会先撞到裤脚的测量噪声，把裆点定到小腿上。
  // 分裆点：从腰头往下，中缝第一次真正分开（|x| 从 0 抬到 5mm）的那一层。
  // 用 2cm 阈值会把裆点定低 10cm，V 形开口就会高过人体裆部、露出身体。
  const crotchRow = [...rows].reverse().find((r) => r.y < y1 - 0.08 * (y1 - y0) && r.ax[0] > 0.005)
  const yCrotch = crotchRow ? crotchRow.y : y0 + 0.72 * (y1 - y0)
  void minAx
  // 腰头中心、臀线中心：整圈均值
  const centerAt = (yLo, yHi) => {
    let sx = 0, sy = 0, sz = 0, n = 0
    for (let i = 0; i < count; i++) {
      const y = pos[i * 3 + 1]
      if (y < yLo || y > yHi) continue
      sx += pos[i * 3]; sy += y; sz += pos[i * 3 + 2]; n++
    }
    return n ? [sx / n, sy / n, sz / n] : [0, (yLo + yHi) / 2, 0]
  }
  return { y0, y1, yCrotch, waist: centerAt(y1 - 0.04 * (y1 - y0), y1), hip: centerAt(yCrotch, yCrotch + 0.08 * (y1 - y0)) }
}

function makeWeights(entries) {
  const acc = new Map()
  for (const [name, w] of entries) if (w > 1e-5) acc.set(name, (acc.get(name) ?? 0) + w)
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4)
  const total = top.reduce((s, [, w]) => s + w, 0) || 1
  const joints = new Uint16Array(4)
  const weights = new Float32Array(4)
  top.forEach(([name, w], i) => { joints[i] = BONE_INDEX.get(name) ?? 0; weights[i] = w / total })
  return { joints, weights }
}
const BONE_INDEX = new Map(RIG.bones.map((b, i) => [b.name, i]))

function chainWeights(chain, t) {
  const f = clamp(t, 0, 1) * (chain.length - 1)
  const i = Math.min(chain.length - 2, Math.floor(f))
  return [[chain[i], 1 - (f - i)], [chain[i + 1], f - i]]
}


/**
 * 原始摆放：**完全复刻** viewer.fitAiGarment 的整件各向异性缩放 + 平移。
 *
 * 这是静态 GLB 那条路径的摆放（用户认可的"原来"）：
 *   sy = 档案衣长 / 模型高度           → 纵向只压一次，褶皱/版型原样
 *   sx = 人体截面宽×margin / 模型宽     → 只在该部位的一条带上量一次，够宽就 1:1
 *   sz = 人体截面厚×margin / 模型厚     → AI 重建普遍偏薄，按同一部位补齐
 * 横向**不逐点改写**，所以喇叭口、膝褶、肩缝、V 领交叠全部逐点保留。
 *
 * @param isBottom 下装锚腰线、量臀线；上装锚肩线、量胸线
 */
function originalPlacement(positions, count, spec, isBottom) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2]
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
  }
  const sizeY = Math.max(1e-4, maxY - minY)
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
  const anchorY = isBottom ? RIG.lm.waistY + 0.01 * H : RIG.lm.shoulderY
  const desired = Math.max((spec.length ?? 66) / 100, 0.15)
  const sy = desired / sizeY
  const zoneY = isBottom ? RIG.lm.hipY : RIG.lm.chestY
  const fracTop = clamp((anchorY - zoneY) / desired, 0, 0.75)
  const slabCenter = maxY - fracTop * sizeY
  const slabHalf = Math.max(0.025 * sizeY, 0.01)
  let gMinX = Infinity, gMaxX = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity
  for (let i = 0; i < count; i++) {
    if (Math.abs(positions[i * 3 + 1] - slabCenter) > slabHalf) continue
    const x = positions[i * 3], z = positions[i * 3 + 2]
    if (x < gMinX) gMinX = x; if (x > gMaxX) gMaxX = x
    if (z < gMinZ) gMinZ = z; if (z > gMaxZ) gMaxZ = z
  }
  const gw = gMaxX === -Infinity ? 0 : gMaxX - gMinX
  const gd = gMaxZ === -Infinity ? 0 : gMaxZ - gMinZ
  const margin = isBottom ? 1.08 : 1.05
  const cap = isBottom ? 1.6 : 2.0
  const e = ellipseAt(zoneY)
  const sx = gw > 1e-4 ? Math.min(cap, Math.max(1, (e.rx * 2 * margin) / gw)) : 1
  const sz = gd > 1e-4 ? Math.min(cap, Math.max(1, (e.rz * 2 * margin) / gd)) : 1
  return {
    sx, sy, sz,
    tx: -cx * sx,
    ty: anchorY - maxY * sy,
    tz: -cz * sz,
    sizeY, bboxY: [minY, maxY], anchorY, zoneY,
  }
}

/**
 * 上装：原始整件摆放 + 一层**保守**贴身修正。
 *
 * 用户反馈"完全不贴身"：原始摆放只在胸线量一次围度，胸部/下摆的悬空量原样留着。
 * 这里只做一件事——把"离人体表面的悬空量"收掉一半：
 *   excess = r - (bodyR + clearance)
 *   r' = r - excess * TOP_CONFORM
 * 收的是相对量，所以同一截面上褶皱的起伏差只被等比压小、不会被抹平；
 * 袖子整段跳过（袖轴不是人体中轴，按中轴收会把袖子压扁）。
 */
const TOP_CONFORM = 0.5

function fitTop(mesh, spec) {
  const { positions, count } = mesh
  const lm = topLandmarks(positions, count)
  const pl = originalPlacement(positions, count, spec, false)
  const shoulderM = RIG.lm.shoulderY
  const clearance = 0.004
  const easeR = Math.max(0, (spec.ease ?? 8)) / 100 / (2 * Math.PI)

  // 先在米制人体空间摆好，再在躯干上做贴身修正
  const body = new Float64Array(positions.length)
  for (let i = 0; i < count; i++) {
    body[i * 3] = positions[i * 3] * pl.sx + pl.tx
    body[i * 3 + 1] = positions[i * 3 + 1] * pl.sy + pl.ty
    body[i * 3 + 2] = positions[i * 3 + 2] * pl.sz + pl.tz
  }

  // 袖/身的判定用**原始**坐标（缩放后袖子会被拉进躯干宽度里，判不出来）
  const isArmAt = (i) => {
    const x = positions[i * 3], y = positions[i * 3 + 1]
    return Math.abs(x) > 0.185 && y < lm.yShoulder + 0.02
  }

  const yLo = RIG.lm.hipY - 0.02, yHi = shoulderM + 0.02
  for (let i = 0; i < count; i++) {
    const y = body[i * 3 + 1]
    if (y < yLo || y > yHi || isArmAt(i)) continue
    const x = body[i * 3], z = body[i * 3 + 2]
    const r = Math.hypot(x, z)
    if (r < 0.015) continue
    const need = bodyRadius(y, Math.atan2(x, z)) + clearance + easeR
    const excess = r - need
    if (excess <= 0) continue
    const k = (r - excess * TOP_CONFORM) / r
    body[i * 3] = x * k
    body[i * 3 + 2] = z * k
  }

  const out = new Float64Array(positions.length)
  const joints = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  const arm = {}
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? 1 : -1
    const gShoulder = armCenterOf(positions, count, sign, lm.yShoulder - 0.18 * (lm.y1 - lm.y0), lm.yShoulder - 0.06 * (lm.y1 - lm.y0), 0.23)
    const gCuff = armCenterOf(positions, count, sign, lm.y0, lm.y0 + 0.09 * (lm.y1 - lm.y0), 0.25)
    const d = sub(gCuff, gShoulder)
    arm[side] = { gShoulder, d, dd: dot(d, d) || 1 }
  }

  for (let i = 0; i < count; i++) {
    const px = body[i * 3], py = body[i * 3 + 1], pz = body[i * 3 + 2]
    out[i * 3] = px / H; out[i * 3 + 1] = py / H; out[i * 3 + 2] = pz / H

    let w
    if (isArmAt(i)) {
      const side = positions[i * 3] >= 0 ? 'L' : 'R'
      const a = arm[side]
      const rel = [positions[i * 3] - a.gShoulder[0], positions[i * 3 + 1] - a.gShoulder[1], positions[i * 3 + 2] - a.gShoulder[2]]
      const t = clamp(dot(rel, a.d) / a.dd, 0, 1)
      const chain = t < 0.1 ? [`shoulder${side}`, `upperArm${side}`]
        : t < 0.5 ? [`upperArm${side}`, `foreArm${side}`] : [`foreArm${side}`, `hand${side}`]
      const tc = t < 0.1 ? t / 0.1 : t < 0.5 ? (t - 0.1) / 0.4 : (t - 0.5) / 0.5
      w = makeWeights(chainWeights(chain, tc))
    } else {
      const chestM = JP.chest[1] * H, waistM = RIG.lm.waistY, hipsM = JP.hips[1] * H
      const chain = py > chestM ? ['chest', 'neck'] : py > waistM ? ['spine', 'chest'] : ['hips', 'spine']
      const tc = py > chestM ? clamp((py - chestM) / (JP.neck[1] * H - chestM), 0, 1)
        : py > waistM ? clamp((py - waistM) / (chestM - waistM), 0, 1)
          : clamp((py - hipsM) / (waistM - hipsM), 0, 1)
      w = makeWeights(chainWeights(chain, tc))
    }
    joints.set(w.joints, i * 4); weights.set(w.weights, i * 4)
  }
  return {
    out, joints, weights, lm,
    scale: [pl.sx, pl.sy, pl.sz],
    srcY: [lm.y0, lm.yHem, lm.yShoulder, lm.y1],
    dstY: [lm.y0 * pl.sy + pl.ty, lm.yHem * pl.sy + pl.ty, lm.yShoulder * pl.sy + pl.ty, lm.y1 * pl.sy + pl.ty],
  }
}

function armCenterOf(pos, count, sign, yLo, yHi, xMin) {
  let sx = 0, sy = 0, sz = 0, n = 0
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    if (sign * x < xMin || y < yLo || y > yHi) continue
    sx += x; sy += y; sz += z; n++
  }
  return n ? [sx / n, sy / n, sz / n] : [sign * xMin, (yLo + yHi) / 2, 0]
}

/**
 * 下装：**完全复刻** viewer.fitAiGarment 的原始摆放，一点形状都不改写。
 *
 * 原始摆放（静态 GLB 那条路径，用户认可的"原来"）是一整件各向异性缩放：
 *   sy = 档案裤长 / 模型高度             → 纵向只压一次，喇叭口/膝褶原样
 *   sx = 人体臀宽×1.08 / 模型臀带宽      → 只在臀线量一次，够宽就 1:1
 *   sz = 人体臀厚×1.08 / 模型臀带厚      → AI 重建普遍偏薄，按臀线补齐
 * 然后整体平移到腰线。逐顶点兜底（clampAiGarmentToBody）留在运行时做，
 * 因为那需要 BodyRig.radiusAtTheta（含腿区凸包），离线算不出同一套值。
 *
 * 所以这里只算一个 (sx, sy, sz) + 平移，不做任何按部位的逐点映射。
 */
function fitBottom(mesh, spec) {
  const { positions, count } = mesh
  const lm = bottomLandmarks(positions, count)
  const pl = originalPlacement(positions, count, spec, true)
  const crotchTarget = lm.yCrotch * pl.sy + pl.ty
  const ankleM = JP.footL[1] * H

  const out = new Float64Array(positions.length)
  const joints = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2]
    const px = x * pl.sx + pl.tx, ny = y * pl.sy + pl.ty, pz = z * pl.sz + pl.tz
    out[i * 3] = px / H; out[i * 3 + 1] = ny / H; out[i * 3 + 2] = pz / H

    let w
    if (ny > crotchTarget) {
      // 裆以上：整片归髋/腰。分裆点用的是裤子自己的裆（比人体裆低，是原版型的掉裆）
      const t = clamp((ny - RIG.lm.hipY) / (RIG.lm.waistY - RIG.lm.hipY), 0, 1)
      w = makeWeights([['hips', 1 - t], ['spine', t]])
    } else {
      const side = x >= 0 ? 'L' : 'R'
      const t = clamp((ny - ankleM) / Math.max(1e-4, crotchTarget - ankleM), 0, 1)
      if (t < 0.42) w = makeWeights([['foot' + side, 1 - smooth(t / 0.42)], ['shin' + side, smooth(t / 0.42)]])
      else if (t < 0.82) w = makeWeights([['shin' + side, 1 - smooth((t - 0.42) / 0.4)], ['thigh' + side, smooth((t - 0.42) / 0.4)]])
      else w = makeWeights([['thigh' + side, 1 - smooth((t - 0.82) / 0.18)], ['hips', smooth((t - 0.82) / 0.18)]])
    }
    joints.set(w.joints, i * 4); weights.set(w.weights, i * 4)
  }
  return {
    out, joints, weights, lm, affine: true,
    scale: [pl.sx, pl.sy, pl.sz],
    srcY: [lm.y0, lm.yCrotch, lm.y1],
    dstY: [lm.y0 * pl.sy + pl.ty, crotchTarget, lm.y1 * pl.sy + pl.ty],
  }
}

/** 在原 GLB 二进制后追加新的属性，保留材质/贴图/UV 原封不动 */
function writeRiggedGlb(mesh, fitted, outPath, kind) {
  const { g, count, indices, uv, meshIndex, primIndex } = mesh
  const json = structuredClone(g.json)
  const prim = json.meshes[meshIndex].primitives[primIndex]
  const blobs = []
  const blobBase = g.bin.length
  const addAccessor = (data, type, componentType, target) => {
    while ((blobBase + blobs.reduce((s, b) => s + b.length, 0)) % 4) blobs.push(Buffer.alloc(1))
    const offset = blobBase + blobs.reduce((s, b) => s + b.length, 0)
    const raw = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    blobs.push(raw)
    const bv = json.bufferViews.length
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: raw.length, target })
    const acc = json.accessors.length
    const count0 = data.length / ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type])
    const a = { bufferView: bv, componentType, count: count0, type }
    if (componentType === 5126 && type !== 'SCALAR') {
      const n = { VEC2: 2, VEC3: 3, VEC4: 4 }[type]
      const mn = Array(n).fill(Infinity), mx = Array(n).fill(-Infinity)
      for (let i = 0; i < count0; i++) for (let k = 0; k < n; k++) {
        const v = data[i * n + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v
      }
      a.min = mn; a.max = mx
    }
    json.accessors.push(a)
    return acc
  }
  // 法线：下装是"整件仿射"，法线按 (S⁻¹·R) 精确变换，保留原 GLB 的分缝/硬边；
  // 上装还叠了一层贴身修正（非仿射），没有解析式，只能重算。
  const normals = new Float32Array(count * 3)
  if (fitted.affine && fitted.scale && mesh.nrm) {
    const R = mesh.nodeMatrix
    const [sx, sy, sz] = fitted.scale
    for (let i = 0; i < count; i++) {
      const nx = mesh.nrm.data[i * 3], ny = mesh.nrm.data[i * 3 + 1], nz = mesh.nrm.data[i * 3 + 2]
      // R 的 3×3（列主序）：只取旋转部分
      const rx = R[0] * nx + R[4] * ny + R[8] * nz
      const ry = R[1] * nx + R[5] * ny + R[9] * nz
      const rz = R[2] * nx + R[6] * ny + R[10] * nz
      const n = norm([rx / sx, ry / sy, rz / sz])
      normals[i * 3] = n[0]; normals[i * 3 + 1] = n[1]; normals[i * 3 + 2] = n[2]
    }
  } else {
    const accN = new Float64Array(count * 3)
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3
      const e1 = [fitted.out[b] - fitted.out[a], fitted.out[b + 1] - fitted.out[a + 1], fitted.out[b + 2] - fitted.out[a + 2]]
      const e2 = [fitted.out[c] - fitted.out[a], fitted.out[c + 1] - fitted.out[a + 1], fitted.out[c + 2] - fitted.out[a + 2]]
      const n = cross(e1, e2)
      for (const o of [a, b, c]) { accN[o] += n[0]; accN[o + 1] += n[1]; accN[o + 2] += n[2] }
    }
    for (let i = 0; i < count; i++) {
      const n = norm([accN[i * 3], accN[i * 3 + 1], accN[i * 3 + 2]])
      normals[i * 3] = n[0]; normals[i * 3 + 1] = n[1]; normals[i * 3 + 2] = n[2]
    }
  }
  const posAcc = addAccessor(Float32Array.from(fitted.out), 'VEC3', 5126, 34962)
  const nrmAcc = addAccessor(normals, 'VEC3', 5126, 34962)
  const jntAcc = addAccessor(fitted.joints, 'VEC4', 5123, 34962)
  const wgtAcc = addAccessor(fitted.weights, 'VEC4', 5126, 34962)

  prim.attributes.POSITION = posAcc
  prim.attributes.NORMAL = nrmAcc
  prim.attributes.JOINTS_0 = jntAcc
  prim.attributes.WEIGHTS_0 = wgtAcc


  // 19 根骨节点（位置为归一化 bind pose），运行时会改绑到 BodyRig.skeleton
  const boneNodes = RIG.bones.map((b) => ({ name: b.name, translation: Array.from(JP[b.name] ?? [0, 0, 0]) }))
  const parentOf = new Map(RIG.bones.map((b) => [b.name, b.parent]))
  const nodeIndex = new Map(RIG.bones.map((b, i) => [b.name, i]))
  for (const b of RIG.bones) if (b.parent) {
    const p = boneNodes[nodeIndex.get(b.parent)]
    ;(p.children ??= []).push(nodeIndex.get(b.name))
  }
  const skinIndex = json.skins?.length ?? 0
  json.skins ??= []
  json.skins.push({ joints: RIG.bones.map((_, i) => i), skeleton: 0, name: `${kind}-19bone` })
  const garmentNode = json.nodes.findIndex((n) => n.mesh !== undefined)
  // 节点数组整体后移 19，场景根节点索引也要跟着平移，否则场景里只剩一根髋骨
  for (const scene of json.scenes) scene.nodes = scene.nodes.map((i) => i + RIG.bones.length)
  json.nodes = [...boneNodes, ...json.nodes]
  const gNode = json.nodes[garmentNode + RIG.bones.length]
  delete gNode.rotation; delete gNode.matrix; delete gNode.translation; delete gNode.scale
  gNode.name = `${kind}-rigged`
  gNode.skin = skinIndex

  // 原 BIN 原样保留，新的属性追加在后面
  const chunks = []
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8')
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')])
  const binBuf = Buffer.concat([g.bin, ...blobs])
  const pad = Buffer.alloc((4 - (binBuf.length % 4)) % 4)
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length + pad.length
  chunks.push(Buffer.from([0x67, 0x6c, 0x54, 0x46, 0x02, 0, 0, 0]))
  const w32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b }
  chunks.push(w32(total))
  chunks.push(w32(jsonBuf.length), w32(0x4e4f534a), jsonBuf)
  chunks.push(w32(binBuf.length + pad.length), w32(0x004e4942), binBuf, pad)
  fs.writeFileSync(outPath, Buffer.concat(chunks))
  void parentOf
}

for (const item of ITEMS) {
  const mesh = readWorldMesh(item.id)
  console.log(item.id, 'verts', mesh.count, 'tris', mesh.indices.length / 3)
  const fitted = item.kind === 'top' ? fitTop(mesh, item.spec) : fitBottom(mesh, item.spec)
  const outPath = path.join(WARDROBE, `${item.id}-rigged.glb`)
  writeRiggedGlb(mesh, fitted, outPath, item.kind)
  console.log('  ->', path.relative(ROOT, outPath), (fs.statSync(outPath).size / 1048576).toFixed(1), 'MB',
    fitted.scale ? 'scale ' + fitted.scale.map((v) => v.toFixed(3)).join('×') : 'per-part',
    'y', fitted.srcY.map((v) => v.toFixed(3)).join('/'), '=>', fitted.dstY.map((v) => v.toFixed(3)).join('/'))
}
