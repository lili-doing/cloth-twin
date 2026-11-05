/**
 * 下载 Phase 2 需要的 MakeHuman CC0 资产到 tmp/mh/。
 *
 *   node scripts/fetch-makehuman-assets.mjs
 *   node scripts/build-body-morphs.mjs
 *
 * tmp/ 被 .gitignore 忽略，所以资产不入库；入库的只有产物
 * public/models/body-morphs.json。已存在的文件会跳过，可反复运行/断点续传。
 *
 * 授权：MakeHuman 仓库 data/ 下的资产为 CC0 1.0（见 LICENSE.ASSETS.md），
 * 代码为 AGPL-3.0（见 LICENSE.CODE.md）。本脚本只取数据，不引入其代码。
 * 仓库：https://github.com/makehumancommunity/makehuman  (master)
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const OUT = join(ROOT, 'tmp', 'mh')
const RAW =
  'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data'

/** 20 对 incr/decr = 40 个围度/长度 morph target */
const MEASURES = [
  'ankle-circ',
  'bust-circ',
  'calf-circ',
  'frontchest-dist',
  'hips-circ',
  'knee-circ',
  'lowerarm-length',
  'lowerleg-height',
  'napetowaist-dist',
  'neck-circ',
  'neck-height',
  'shoulder-dist',
  'thigh-circ',
  'underbust-circ',
  'upperarm-circ',
  'upperarm-length',
  'upperleg-height',
  'waist-circ',
  'waisttohip-dist',
  'wrist-circ',
]

/** [远端相对路径, 本地相对路径] */
const FILES = [
  ['3dobjs/base.obj', 'base.obj'],
  ['rigs/default.mhskel', 'default.mhskel'],
  ['rigs/default_weights.mhw', 'default_weights.mhw'],
  ...MEASURES.flatMap((m) => [
    [`targets/measure/measure-${m}-incr.target`, `targets/measure-${m}-incr.target`],
    [`targets/measure/measure-${m}-decr.target`, `targets/measure-${m}-decr.target`],
  ]),
]

async function main() {
  mkdirSync(join(OUT, 'targets'), { recursive: true })
  let downloaded = 0
  let skipped = 0
  let failed = 0
  for (const [remote, local] of FILES) {
    const dst = join(OUT, local)
    if (existsSync(dst)) {
      skipped++
      continue
    }
    try {
      const res = await fetch(`${RAW}/${remote}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length === 0) throw new Error('empty response')
      writeFileSync(dst, buf)
      downloaded++
      console.log(`  + ${local} (${buf.length} B)`)
    } catch (err) {
      failed++
      console.warn(`  ! ${remote}: ${err instanceof Error ? err.message : err}`)
    }
  }
  console.log(
    `MakeHuman 资产：新增 ${downloaded}，跳过 ${skipped}，失败 ${failed}，共 ${FILES.length} 个`,
  )
  if (failed > 0) process.exitCode = 1
}

main()
