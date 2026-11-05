/**
 * Phase 2 形变场的离线验证（不需要浏览器）。
 *
 *   node scripts/verify-body-morphs.mjs
 *
 * 验证三条不变量：
 *   1. 形变场每层高度的环向均值为 0 —— 不改变整体围度，girth 才负责围度，
 *      两者不会重复放大；
 *   2. 人体顶点半径的变化量 == sliceProfile.r 的变化量 —— 衣服按 sliceProfile
 *      取点，人体按顶点渲染，两者差一丝就会穿模（MODELING_SPEC.md 的共同基线）；
 *   3. 形变集中在躯干，头/腿区域基本不动；数据无 NaN。
 *
 * 用 esbuild 把 bodymorph.ts 打成 Node 可跑的 ESM，测的是真实运行时代码，
 * 不是复制一份逻辑。
 */
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const ROOT = process.cwd()
const OUT = join(ROOT, 'tmp', 'bodymorph.verify.mjs')
mkdirSync(join(ROOT, 'tmp'), { recursive: true })

await build({
  entryPoints: [join(ROOT, 'src', 'three', 'bodymorph.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: OUT,
  external: ['three', 'three/*'],
  // body.ts / avatar.ts 顶层读 BASE_URL（浏览器里有 Vite 注入），Node 里补一个常量
  define: { 'import.meta.env.BASE_URL': '"/"' },
  logLevel: 'silent',
})
const { applyBodyMorph } = await import(`${pathToFileURL(OUT).href}?v=${Date.now()}`)

const morphs = JSON.parse(readFileSync(join(ROOT, 'public', 'models', 'body-morphs.json'), 'utf8'))
const { binsY, binsA, channels } = morphs

let failures = 0
const check = (ok, label, detail = '') => {
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures++
}

console.log('1) 形变场零均值与数据完整性')
for (const [name, ch] of Object.entries(channels)) {
  let maxMean = 0
  let bad = 0
  for (let b = 0; b < binsY; b++) {
    let sum = 0
    for (let a = 0; a < binsA; a++) {
      const v = ch.dr[b * binsA + a]
      if (!Number.isFinite(v)) bad++
      sum += v
    }
    maxMean = Math.max(maxMean, Math.abs(sum / binsA))
  }
  check(bad === 0 && maxMean < 1e-5, `${name} 环向零均值 / 无 NaN`, `最大层均值 ${maxMean.toExponential(2)}, 非法值 ${bad}`)
}

// ---- 合成一份与 avatar 模板同构的躯干：顶点刚好落在 sliceProfile 的格心上 ----
const ANG = 32
const Y_LO = 0.32
const Y_HI = 0.975
const BINS = 44
const R0 = 0.09 // 归一化半径（约 15cm @ 1.68m）
const binH = (Y_HI - Y_LO) / BINS
const sliceProfile = []
const torsoProfile = []
for (let b = 0; b < BINS; b++) {
  const y = Y_LO + (b + 0.5) * binH
  sliceProfile.push({ y, r: Array(ANG).fill(R0) })
  torsoProfile.push({ y, rx: R0, rz: R0 })
}
const n = BINS * ANG
const positions = new Float32Array(n * 3)
const joints = new Uint16Array(n * 4)
const weights = new Float32Array(n * 4)
const indices = new Uint32Array(n)
for (let b = 0; b < BINS; b++) {
  for (let a = 0; a < ANG; a++) {
    const i = b * ANG + a
    const th = (a / ANG) * Math.PI * 2
    positions[i * 3] = Math.sin(th) * R0
    positions[i * 3 + 1] = sliceProfile[b].y
    positions[i * 3 + 2] = Math.cos(th) * R0
    weights[i * 4] = 1 // 全部是 hips/spine/chest（骨序 0..2）主导
    indices[i] = i
  }
}
const base = {
  meta: {
    joints: ['hips', 'spine', 'chest'],
    jointHeads: { chest: [0, 0.72, 0], spine: [0, 0.62, 0], hips: [0, 0.53, 0] },
    torsoProfile,
    sliceProfile,
    shoulderProfile: sliceProfile.slice(-6).map((row) => ({ y: row.y, r: [...row.r] })),
  },
  positions,
  uvs: new Float32Array(n * 2),
  joints,
  weights,
  indices,
  vertexCount: n,
  hair: null,
}
const params = {
  height: 168, chest: 108, waist: 94, hip: 114,
  shoulder: 44, arm: 57, leg: 75, build: 0.88,
}

const out = applyBodyMorph(base, params, morphs)
console.log('\n2) 人体顶点与衣服轮廓同步')
check(out !== base, '形变确实生效（未退回原模板）')
check(out.positions !== base.positions, '原始缓存模板未被修改（返回副本）')

let maxSyncErr = 0
let maxDelta = 0
let nonFinite = 0
const deltaAt = []
for (let b = 0; b < BINS; b++) {
  const dRow = []
  for (let a = 0; a < ANG; a++) {
    const i = b * ANG + a
    const rv = Math.hypot(out.positions[i * 3], out.positions[i * 3 + 2])
    const dVertex = rv - R0
    const dSlice = out.meta.sliceProfile[b].r[a] - R0
    if (!Number.isFinite(dVertex) || !Number.isFinite(dSlice)) nonFinite++
    maxSyncErr = Math.max(maxSyncErr, Math.abs(dVertex - dSlice))
    maxDelta = Math.max(maxDelta, Math.abs(dSlice))
    dRow.push(dSlice)
  }
  deltaAt.push(dRow)
}
check(nonFinite === 0, '形变结果无 NaN/Infinity', `非法值 ${nonFinite}`)
check(
  maxSyncErr < 1e-6,
  '人体顶点半径变化 == sliceProfile.r 变化',
  `最大偏差 ${maxSyncErr.toExponential(2)}（归一化身高）`,
)
console.log(`     最大形状位移 ${(maxDelta * 100).toFixed(3)}% 身高 ≈ ${(maxDelta * params.height).toFixed(2)} cm`)

console.log('\n3) 形变局限于躯干')
const layerPeak = deltaAt.map((row) => Math.max(...row.map(Math.abs)))
const torsoPeak = Math.max(...layerPeak.slice(5, 36))
const headLeg = Math.max(...layerPeak.slice(0, 3), ...layerPeak.slice(40))
check(
  headLeg < torsoPeak * 0.2,
  '头/腿区域的形变量远小于躯干',
  `头腿 ${(headLeg * params.height).toFixed(2)}cm vs 躯干 ${(torsoPeak * params.height).toFixed(2)}cm`,
)
let globalMean = 0
for (const d of deltaAt) for (const v of d) globalMean += v
globalMean /= n
check(
  Math.abs(globalMean) < 1e-4,
  '整体围度未被形变场改变（由 girth 单独负责）',
  `平均径向位移 ${(globalMean * params.height).toFixed(4)} cm`,
)

console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`)
if (failures > 0) process.exitCode = 1
