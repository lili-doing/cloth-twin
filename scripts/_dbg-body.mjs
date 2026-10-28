import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { SAMPLES } from './synthetic.mjs'
const out = mkdtempSync(join(tmpdir(), 'dbg-'))
await build({ entryPoints: ['src/services/reconstruct/analyze.ts','src/services/reconstruct/body.ts'], outdir: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
const a = await import(pathToFileURL(join(out,'analyze.js')).href)
const b = await import(pathToFileURL(join(out,'body.js')).href)
const img = SAMPLES.person()
const seg = a.segment(img)
const sil = a.silhouette(seg, img.width, img.height)
console.log('top/bottom', sil.top, sil.bottom)
for (let y = sil.top; y <= sil.bottom; y += 8) {
  if (sil.width[y] > 0) console.log(y, 'w', sil.width[y], 'run', sil.centerRun[y], 'gap', sil.centerGap[y])
}
console.log('lm', b.findLandmarks(sil))
const r = b.fitBodyFromImage(img, { heightCm: 172, weightKg: 65 })
console.log(r.params, r.landmarks, r.fields.hip.basis, r.fields.chest.basis)
