import { loadAvatarTemplate, templateAnchors } from '../src/three/avatar'
import { BodyRig, landmarks } from '../src/three/skeleton'

export async function exportRig(glbUrl: string, body: Parameters<typeof landmarks>[0]) {
  const { template } = await loadAvatarTemplate(glbUrl)
  if (!template) throw new Error('avatar template unavailable')
  const anchor = templateAnchors(template)
  const rig = new BodyRig(body, anchor)
  const H = rig.lm.H
  const ANG = 32
  const rows: { y: number; r: number[] }[] = []
  // 椭圆半轴（radiusAt）：viewer.fitAiGarment 量围度用的就是它，离线对齐必须同一来源
  const ellipse: { y: number; rx: number; rz: number }[] = []
  for (let i = 0; i <= 200; i++) {
    const y = (i / 200) * H
    const r: number[] = []
    for (let a = 0; a < ANG; a++) r.push(+rig.radiusAtTheta(y, (a / ANG) * Math.PI * 2).toFixed(6))
    rows.push({ y: +y.toFixed(6), r })
    const e = rig.radiusAt(y)
    ellipse.push({ y: +y.toFixed(6), rx: +e.rx.toFixed(6), rz: +e.rz.toFixed(6) })
  }
  return {
    H,
    lm: {
      ...rig.lm,
      jointPos: rig.lm.jointPos,
      legProfile: rig.lm.legProfile,
      torsoProfile: null,
      sliceProfile: null,
      shoulderProfile: null,
      girth: null,
    },
    bones: rig.bones.map((b) => ({ name: b.name, parent: b.parent?.name ?? null, position: b.position.toArray() })),
    radius: rows,
    ellipse,
    ang: ANG,
  }
}
