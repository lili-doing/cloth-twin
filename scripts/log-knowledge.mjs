#!/usr/bin/env node
// 把一条经验按模板追加到 docs/KNOWLEDGE_BASE.md 对应章节末尾。
// 用法：
//   node scripts/log-knowledge.mjs --section=3 --title="腰带更贴身" \
//     --need="用户要更紧" --cause="lift 偏大" --fix="addTorsoBand innerLift=0" --verify="tsc+渲染"
// section: 1=衣服3D生成 2=人物建模 3=合身调整 4=通用坑
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(process.cwd())
const FILE = path.join(ROOT, 'docs', 'KNOWLEDGE_BASE.md')

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=([\s\S]*)$/)
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true]
  }),
)

const section = String(args.section || '').trim()
const title = args.title
if (!section || !title) {
  console.error('缺少 --section 或 --title。示例：node scripts/log-knowledge.mjs --section=3 --title="..." --need=... --cause=... --fix=... --verify=...')
  process.exit(1)
}

const today = new Date().toISOString().slice(0, 10)
const block = [
  `### ${today} ${title}`,
  `- 现象/需求：${args.need || '（待补）'}`,
  `- 根因：${args.cause || '（待补）'}`,
  `- 解法：${args.fix || '（待补）'}`,
  `- 验证：${args.verify || '（待补）'}`,
  '',
].join('\n')

let text = fs.readFileSync(FILE, 'utf8')
const lines = text.split('\n')
const startIdx = lines.findIndex((l) => l.startsWith(`## ${section}.`))
if (startIdx < 0) {
  console.error(`找不到章节 "## ${section}."`)
  process.exit(1)
}
// 章节结束：下一个 `## ` 或 `---` 分隔线（第 4 章后面是 --- 再 ## 5）
let endIdx = lines.length
for (let i = startIdx + 1; i < lines.length; i++) {
  if (lines[i].startsWith('## ') || lines[i].trim() === '---') { endIdx = i; break }
}
// 回退到章节最后一段非空行之后
let insertAt = endIdx
while (insertAt > startIdx + 1 && lines[insertAt - 1].trim() === '') insertAt--

lines.splice(insertAt, 0, '', block.trimEnd())
fs.writeFileSync(FILE, lines.join('\n'))
console.log(`已追加到 §${section}：${title}`)
