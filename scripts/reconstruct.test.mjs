/**
 * 参数化重建的回归测试（Node，不依赖浏览器）。
 *
 *   node scripts/reconstruct.test.mjs            # 跑测试
 *   node scripts/reconstruct.test.mjs --dump     # 顺便把合成样例写成 PNG
 *
 * 用 esbuild 把 src/services/reconstruct 打包成 ESM，再用 node:test 断言。
 * 合成图的答案是手写的，所以这里测的是「分析器有没有按预期读轮廓」，
 * 不是「它像不像真照片」——后者只能靠截图门禁。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { SAMPLES, savePng } from './synthetic.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = join(here, '..')
const outDir = mkdtempSync(join(tmpdir(), 'ct-reconstruct-'))

await build({
  entryPoints: [
    join(root, 'src/services/reconstruct/analyze.ts'),
    join(root, 'src/services/reconstruct/body.ts'),
  ],
  outdir: outDir,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  logLevel: 'error',
})

const { reconstructGarment, segment, silhouette, measure, classify } = await import(
  pathToFileURL(join(outDir, 'analyze.js')).href
)
const { fitBodyFromImage, fitBody, circumferenceFromWidth } = await import(
  pathToFileURL(join(outDir, 'body.js')).href
)

const body = { height: 172, chest: 92, waist: 76, hip: 96, shoulder: 44, arm: 60, leg: 80, build: 0.45 }

const flat = (extra = {}) => ({
  photoKind: 'flat',
  body,
  sizeLabel: 'M',
  ...extra,
})

if (process.argv.includes('--dump')) {
  const dir = join(root, 'work', 'reconstruct-samples')
  for (const [name, make] of Object.entries(SAMPLES)) {
    savePng(join(dir, `${name}.png`), make())
  }
  console.log(`samples → ${dir}`)
}

test('短袖 T 恤：识别品类、主色与纯色图案', () => {
  const img = SAMPLES.tee()
  const r = reconstructGarment(img, flat())
  assert.equal(r.ok, true)
  assert.equal(r.category.value, 'tee', r.category.basis)
  assert.equal(r.pattern.value, 'solid', r.pattern.basis)
  assert.equal(r.color.value, '#3B5A7A', r.color.basis)
  assert.ok(r.fields.sleeve.value <= 30, `袖长应短，实际 ${r.fields.sleeve.value}`)
  assert.ok(r.fields.chest.value >= 90 && r.fields.chest.value <= 125, `胸围 ${r.fields.chest.value}`)
})

test('条纹 T 恤：图案检测为 stripe', () => {
  const img = SAMPLES.teeStripe()
  const r = reconstructGarment(img, flat())
  assert.equal(r.pattern.value, 'stripe', r.pattern.basis)
  assert.ok(r.pattern.confidence > 0.5)
})

test('长袖衬衫：袖长比例把品类推向 shirt', () => {
  const img = SAMPLES.shirt()
  const r = reconstructGarment(img, flat())
  assert.equal(r.category.value, 'shirt', r.category.basis)
  assert.ok(r.fields.sleeve.value > 40, `袖长 ${r.fields.sleeve.value}`)
})

test('长裤：分腿空档把品类推向 pants', () => {
  const img = SAMPLES.pants()
  const seg = segment(img)
  const sil = silhouette(seg, img.width, img.height)
  const m = measure(seg, sil)
  assert.ok(m.gapDepth > 0.3, `gapDepth ${m.gapDepth}`)
  const r = reconstructGarment(img, flat())
  assert.equal(r.category.value, 'pants', r.category.basis)
  assert.equal(r.fields.sleeve.value, 0)
  assert.ok(r.fields.waist.value >= 60 && r.fields.waist.value <= 110, `腰围 ${r.fields.waist.value}`)
})

test('A 字半裙：下摆宽于上身，判为 skirt', () => {
  const img = SAMPLES.skirt()
  const r = reconstructGarment(img, flat())
  assert.equal(r.category.value, 'skirt', r.category.basis)
  assert.ok(r.fields.hem.value > r.fields.waist.value, `下摆 ${r.fields.hem.value} 腰 ${r.fields.waist.value}`)
})

test('品类先验：用户指定的品类优先于自动分类', () => {
  const img = SAMPLES.tee()
  const r = reconstructGarment(img, flat({ categoryHint: 'hoodie' }))
  assert.equal(r.category.value, 'hoodie')
  assert.equal(r.category.confidence, 1)
})

test('衣长锚点：填了衣长后，绝对尺寸由它决定', () => {
  const img = SAMPLES.tee()
  const a = reconstructGarment(img, flat())
  const b = reconstructGarment(img, flat({ knownLengthCm: 70 }))
  assert.ok(b.scale.confidence > a.scale.confidence)
  assert.equal(b.spec.length, 70)
  assert.ok(Math.abs(b.fields.chest.value - a.fields.chest.value) < 25)
})

test('没有前景时如实返回 ok=false，而不是编一个结果', () => {
  const blank = { data: new Uint8ClampedArray(40 * 40 * 4).fill(250), width: 40, height: 40 }
  const r = reconstructGarment(blank, flat())
  assert.equal(r.ok, false)
  assert.ok(r.warnings.length > 0)
})

test('每条字段都带 basis，界面才能解释结果', () => {
  const r = reconstructGarment(SAMPLES.tee(), flat())
  for (const [name, f] of Object.entries(r.fields)) {
    assert.ok(typeof f.basis === 'string' && f.basis.length > 0, `${name} 缺少 basis`)
    assert.ok(f.confidence >= 0 && f.confidence <= 1, `${name} 置信度越界`)
  }
  for (const f of [r.category, r.color, r.pattern, r.material, r.patternScale, r.pleats]) {
    assert.ok(typeof f.basis === 'string' && f.basis.length > 0)
  }
})

test('自动分类结果与 classify() 一致', () => {
  const img = SAMPLES.shirt()
  const seg = segment(img)
  const sil = silhouette(seg, img.width, img.height)
  const guess = classify(seg, sil, measure(seg, sil))
  const r = reconstructGarment(img, flat())
  assert.equal(r.category.value, guess.category)
})

// ---------------------------------------------------------------- 体型拟合

test('椭圆周长反解：正面宽 34cm 的躯干，周长应在 95–100cm', () => {
  const c = circumferenceFromWidth(34, 0.74)
  assert.ok(c > 92 && c < 102, `周长 ${c.toFixed(1)}`)
})

test('正面全身照：肩/胸/腰/髋都能找到，且三围落在真实区间', () => {
  const img = SAMPLES.person()
  const r = fitBodyFromImage(img, { heightCm: 172, weightKg: 65 })
  assert.equal(r.ok, true)
  assert.ok(r.landmarks, '应找到解剖行')
  assert.ok(r.params.chest > 80 && r.params.chest < 115, `胸围 ${r.params.chest}`)
  assert.ok(r.params.waist > 60 && r.params.waist < 100, `腰围 ${r.params.waist}`)
  assert.ok(r.params.hip > 80 && r.params.hip < 115, `臀围 ${r.params.hip}`)
  assert.ok(r.params.waist < r.params.chest, '腰应细于胸')
  assert.ok(r.scale.cmPerPx > 0)
})

test('手填三围覆盖照片估计，并把置信度标成 1', () => {
  const img = SAMPLES.person()
  const r = fitBodyFromImage(img, {
    heightCm: 172,
    known: { chest: 99, waist: 81, hip: 103 },
  })
  assert.equal(r.params.chest, 99)
  assert.equal(r.params.waist, 81)
  assert.equal(r.params.hip, 103)
  assert.equal(r.fields.chest.confidence, 1)
  assert.match(r.fields.chest.basis, /你填写的/)
})

test('没有照片时只靠身高体重也能给出可用参数', () => {
  const r = fitBody({ heightCm: 180, weightKg: 80, preset: 'strong' })
  assert.equal(r.ok, true)
  assert.equal(r.params.height, 180)
  assert.ok(r.params.chest > 90, `胸围 ${r.params.chest}`)
  assert.equal(r.landmarks, null)
  assert.ok(r.warnings.length > 0)
})

test('体型拟合的每个字段也都有 basis', () => {
  const r = fitBodyFromImage(SAMPLES.person(), { heightCm: 172 })
  for (const [name, f] of Object.entries(r.fields)) {
    assert.ok(f.basis.length > 0, `${name} 缺少 basis`)
    assert.ok(f.confidence >= 0 && f.confidence <= 1, `${name} 置信度越界`)
  }
})

test('解剖行必须自上而下有序，且落在身高比例的合理区间', () => {
  const img = SAMPLES.person()
  const r = fitBodyFromImage(img, { heightCm: 172 })
  const lm = r.landmarks
  const h = lm.footBottom - lm.headTop
  const at = (row) => (row - lm.headTop) / h
  assert.ok(lm.shoulderRow < lm.chestRow, `肩 ${lm.shoulderRow} 应在胸 ${lm.chestRow} 之上`)
  assert.ok(lm.chestRow < lm.waistRow, '胸应在腰之上')
  assert.ok(lm.waistRow < lm.hipRow, '腰应在髋之上')
  assert.ok(at(lm.chestRow) > 0.15 && at(lm.chestRow) < 0.35, `胸线在身高 ${at(lm.chestRow).toFixed(2)}`)
  assert.ok(at(lm.waistRow) > 0.32 && at(lm.waistRow) < 0.48, `腰线在身高 ${at(lm.waistRow).toFixed(2)}`)
  assert.ok(at(lm.hipRow) > 0.42 && at(lm.hipRow) < 0.58, `髋线在身高 ${at(lm.hipRow).toFixed(2)}`)
})

test('腰必须细于胸和髋——量到分腿处就会失败', () => {
  const r = fitBodyFromImage(SAMPLES.person(), { heightCm: 172 })
  assert.ok(r.params.waist < r.params.chest, `腰 ${r.params.waist} 胸 ${r.params.chest}`)
  assert.ok(r.params.waist < r.params.hip, `腰 ${r.params.waist} 髋 ${r.params.hip}`)
})

test('build 是 0–1 的比例，不能被四舍五入成整数', () => {
  const r = fitBodyFromImage(SAMPLES.person(), { heightCm: 172, weightKg: 65 })
  assert.ok(r.fields.build.value > 0 && r.fields.build.value < 1, `build ${r.fields.build.value}`)
  assert.equal(r.fields.build.value, Math.round(r.fields.build.value * 100) / 100)
})

// ---------------------------------------------------------------- 上身照

test('上身照：按主色把衣物从皮肤/下装上分出来，松量非负', () => {
  const img = SAMPLES.person()
  const body = { height: 172, chest: 92, waist: 76, hip: 96, shoulder: 44, arm: 60, leg: 80, build: 0.45 }
  const r = reconstructGarment(img, {
    photoKind: 'worn',
    body,
    categoryHint: 'tee',
    personHeightCm: 172,
  })
  assert.equal(r.ok, true)
  assert.equal(r.category.value, 'tee')
  assert.equal(r.color.value, '#3C4048', `主色 ${r.color.value}`)
  assert.ok(r.spec.ease >= 0 && r.spec.ease <= 24, `松量 ${r.spec.ease}`)
  assert.ok(r.warnings.some((w) => w.includes('遮挡')), '应如实说明被遮挡的版型细节')
})
