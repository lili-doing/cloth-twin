/**
 * MakeHuman CC0 morph targets → ClothTwin 形变场
 *
 * 输入（由 scripts/fetch-makehuman-assets.mjs 下载到 tmp/mh/）：
 *   tmp/mh/base.obj                       基础网格（19158 顶点）
 *   tmp/mh/targets/measure-*.target      围度 morph target（纯文本：顶点索引 dx dy dz）
 *
 * 输出：
 *   public/models/body-morphs.json
 *
 * 思路：
 *   ClothTwin 现有的人体资产 avatar-f.glb 是 26591 顶点的另一套拓扑，
 *   与 MakeHuman base.obj 的顶点索引不通用，直接套 morph 会错位；换资产又会
 *   丢掉现有照片级皮肤贴图/真实眼球/长发，写实度倒退。
 *
 *   所以把 MakeHuman 的形变「重采样」成一个与拓扑无关的场：按归一化身高 y
 *   和角度 θ 分桶，记录径向位移 dr 与竖直位移 dy。运行时对现有网格的每个顶点
 *   按它自己的 (y, θ) 查表施加，等价于 glTF morph target 的 POSITION delta。
 *
 *   每个通道取 (incr - decr) / 2 作为对称基；再减去该层高度的环向均值，
 *   使形变场的「整体围度贡献」为 0 —— 整体围度继续由 skeleton.ts 的 girth
 *   负责，这里只负责形状分布（乳房前凸、腰侧收、臀后翘），两者不会重复放大。
 *
 * 授权：MakeHuman 资产 CC0 1.0（LICENSE.ASSETS.md），本脚本产出的派生数据同样可商用。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const MH = join(ROOT, 'tmp', 'mh')
const OUT = join(ROOT, 'public', 'models', 'body-morphs.json')

const Y_BINS = 48
const ANG = 32 // 与 src/three/body.ts 的 SLICE_ANG 一致

/** 三个围度通道。incr/decr 成对，构成可正可负的对称形变基 */
const CHANNELS = {
  bust: ['measure-bust-circ-incr', 'measure-bust-circ-decr'],
  waist: ['measure-waist-circ-incr', 'measure-waist-circ-decr'],
  hips: ['measure-hips-circ-incr', 'measure-hips-circ-decr'],
}

function readBase() {
  const verts = []
  for (const line of readFileSync(join(MH, 'base.obj'), 'utf8').split('\n')) {
    if (!line.startsWith('v ')) continue
    const p = line.trim().split(/\s+/).slice(1).map(Number)
    verts.push(p)
  }
  if (verts.length === 0) throw new Error('base.obj has no vertices')
  let yMin = Infinity
  let yMax = -Infinity
  for (const v of verts) {
    if (v[1] < yMin) yMin = v[1]
    if (v[1] > yMax) yMax = v[1]
  }
  return { verts, yMin, height: yMax - yMin }
}

/** 读一个 .target，返回 [顶点索引, dx, dy, dz][] */
function readTarget(name) {
  const rows = []
  for (const line of readFileSync(join(MH, 'targets', `${name}.target`), 'utf8').split('\n')) {
    if (!/^\d+\s/.test(line)) continue
    const p = line.trim().split(/\s+/).map(Number)
    if (p.length < 4) continue
    rows.push(p)
  }
  return rows
}

/**
 * 把一个 target 投影成 (yBin, angBin) 网格上的平均位移。
 * 空桶填 0（该处不形变），后续沿 y 与环向各平滑一次避免硬边。
 */
function project(rows, base) {
  const n = Y_BINS * ANG
  const sumDr = new Float64Array(n)
  const sumDy = new Float64Array(n)
  const cnt = new Int32Array(n)
  let maxIndex = 0

  for (const [idx, dx, dy, dz] of rows) {
    if (idx >= base.verts.length) {
      maxIndex = Math.max(maxIndex, idx)
      continue
    }
    const v = base.verts[idx]
    const yn = (v[1] - base.yMin) / base.height
    if (yn < 0 || yn > 1) continue
    const r = Math.hypot(v[0], v[2])
    if (r < 1e-6) continue
    let theta = Math.atan2(v[0], v[2]) // 与衣物一致：x = sinθ·r, z = cosθ·r
    if (theta < 0) theta += Math.PI * 2
    const a = Math.round((theta / (Math.PI * 2)) * ANG) % ANG
    const b = Math.min(Y_BINS - 1, Math.max(0, Math.floor(yn * Y_BINS)))
    const key = b * ANG + a
    // 位移在水平径向的分量；tangential 分量忽略（围度形变几乎全是径向）
    const dr = (dx * v[0] + dz * v[2]) / r
    sumDr[key] += dr / base.height // 归一化到「身高 = 1」的单位
    sumDy[key] += dy / base.height
    cnt[key]++
  }

  const dr = new Float64Array(n)
  const dy = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    if (cnt[i] === 0) continue
    dr[i] = sumDr[i] / cnt[i]
    dy[i] = sumDy[i] / cnt[i]
  }
  return { dr, dy, cnt, skipped: maxIndex }
}

/** 沿 y 方向 3-tap 平滑：稀疏 target 在相邻层之间容易断层 */
function smoothY(field) {
  const out = new Float64Array(field.length)
  for (let b = 0; b < Y_BINS; b++) {
    for (let a = 0; a < ANG; a++) {
      const key = b * ANG + a
      const prev = Math.max(0, b - 1) * ANG + a
      const next = Math.min(Y_BINS - 1, b + 1) * ANG + a
      out[key] = (field[prev] + 2 * field[key] + field[next]) / 4
    }
  }
  return out
}

/** 环向 3-tap 平滑（首尾相接） */
function smoothAng(field) {
  const out = new Float64Array(field.length)
  for (let b = 0; b < Y_BINS; b++) {
    for (let a = 0; a < ANG; a++) {
      const key = b * ANG + a
      const prev = b * ANG + ((a - 1 + ANG) % ANG)
      const next = b * ANG + ((a + 1) % ANG)
      out[key] = (field[prev] + 2 * field[key] + field[next]) / 4
    }
  }
  return out
}

/** 减去每层高度的环向均值：让形变场不改变整体围度，只改变形状分布 */
function zeroMean(field) {
  const out = new Float64Array(field.length)
  for (let b = 0; b < Y_BINS; b++) {
    let mean = 0
    for (let a = 0; a < ANG; a++) mean += field[b * ANG + a]
    mean /= ANG
    for (let a = 0; a < ANG; a++) out[b * ANG + a] = field[b * ANG + a] - mean
  }
  return out
}

const round6 = (arr) => Array.from(arr, (v) => +v.toFixed(6))

/**
 * 通道的 y 统计（MakeHuman 归一化身高）。
 *
 * 运行时不能直接用这张表的 y：MakeHuman 与 ClothTwin 资产的头身比、腰线高度
 * 不一样，直接套会把乳房推到锁骨、把臀翘推到腰上。所以把「形变质心」记下来，
 * 运行时按当前资产实测的 chestY / waistY / hipY 平移对齐（见 bodymorph.ts）。
 */
function yStats(field) {
  const layer = new Float64Array(Y_BINS)
  let peak = 0
  for (let b = 0; b < Y_BINS; b++) {
    let w = 0
    for (let a = 0; a < ANG; a++) w += Math.abs(field[b * ANG + a])
    layer[b] = w / ANG
    if (layer[b] > peak) peak = layer[b]
  }
  let sumW = 0
  let sumYW = 0
  let yLo = 1
  let yHi = 0
  for (let b = 0; b < Y_BINS; b++) {
    const y = (b + 0.5) / Y_BINS
    sumW += layer[b]
    sumYW += layer[b] * y
    if (peak > 0 && layer[b] > peak * 0.12) {
      if (y < yLo) yLo = y
      if (y > yHi) yHi = y
    }
  }
  return {
    peakY: +(sumW > 0 ? sumYW / sumW : 0.5).toFixed(5),
    yLo: +yLo.toFixed(5),
    yHi: +yHi.toFixed(5),
  }
}

function main() {
  const base = readBase()
  console.log(`base.obj: ${base.verts.length} 顶点, 身高 ${base.height.toFixed(4)} 单位, yMin ${base.yMin.toFixed(4)}`)

  const channels = {}
  for (const [name, [incrName, decrName]] of Object.entries(CHANNELS)) {
    const incr = project(readTarget(incrName), base)
    const decr = project(readTarget(decrName), base)
    const n = incr.dr.length
    const dr = new Float64Array(n)
    const dy = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      dr[i] = (incr.dr[i] - decr.dr[i]) / 2
      dy[i] = (incr.dy[i] - decr.dy[i]) / 2
    }
    const shapedDr = zeroMean(smoothAng(smoothY(dr)))
    const shapedDy = smoothAng(smoothY(dy))
    const stats = yStats(shapedDr)
    channels[name] = { dr: round6(shapedDr), dy: round6(shapedDy), ...stats }

    let peak = 0
    for (const v of shapedDr) if (Math.abs(v) > peak) peak = Math.abs(v)
    console.log(
      `  ${name}: 峰值 ${(peak * 100).toFixed(2)}% 身高, 质心 y=${stats.peakY.toFixed(3)}, ` +
      `有效区 [${stats.yLo.toFixed(3)}, ${stats.yHi.toFixed(3)}], ` +
      `顶点行 ${incr.cnt.reduce((s, c) => s + c, 0)}/${decr.cnt.reduce((s, c) => s + c, 0)}`,
    )
  }

  const payload = {
    format: 'clothtwin-body-morphs/1',
    source: 'MakeHuman (makehumancommunity/makehuman) data/targets/measure, CC0 1.0',
    note: '零均值环向形变场；dr/dy 单位 = 归一化身高，运行时直接叠加到归一化模板顶点',
    binsY: Y_BINS,
    binsA: ANG,
    channels,
  }
  mkdirSync(join(ROOT, 'public', 'models'), { recursive: true })
  writeFileSync(OUT, JSON.stringify(payload))
  console.log(`写出 ${OUT}`)
}

main()
