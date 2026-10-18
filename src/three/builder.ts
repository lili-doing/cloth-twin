import * as THREE from 'three'
import type { SkinWeight } from './skeleton'

const MAX_INFLUENCES = 4

/** 累积式几何构建器：一次生成 position/uv/skinIndex/skinWeight，避免后处理权重 */
export class MeshBuilder {
  private pos: number[] = []
  private uv: number[] = []
  private idx: number[] = []
  private si: number[] = []
  private sw: number[] = []

  constructor(private boneIndex: Map<string, number>) {}

  get vertexCount() {
    return this.pos.length / 3
  }

  addVertex(p: THREE.Vector3, u: number, v: number, weights: SkinWeight[]): number {
    const index = this.pos.length / 3
    this.pos.push(p.x, p.y, p.z)
    this.uv.push(u, v)
    const sorted = weights
      .filter((w) => w.w > 0.0001)
      .sort((a, b) => b.w - a.w)
      .slice(0, MAX_INFLUENCES)
    let sum = 0
    for (const w of sorted) sum += w.w
    for (let i = 0; i < MAX_INFLUENCES; i++) {
      const w = sorted[i]
      this.si.push(w ? (this.boneIndex.get(w.bone) ?? 0) : 0)
      this.sw.push(w ? w.w / (sum || 1) : 0)
    }
    return index
  }

  addTriangle(a: number, b: number, c: number) {
    this.idx.push(a, b, c)
  }

  addQuad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d)
  }

  /** 连接两圈顶点。closed=true 时首尾相连 */
  bridge(ringA: number[], ringB: number[], closed = true) {
    const n = Math.min(ringA.length, ringB.length)
    const last = closed ? n : n - 1
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n
      this.addQuad(ringA[i], ringA[j], ringB[j], ringB[i])
    }
  }

  /** 用扇形封口，中心点取环的质心 */
  cap(ring: number[], weights: SkinWeight[], flip = false) {
    const cx = new THREE.Vector3()
    for (const i of ring) {
      cx.x += this.pos[i * 3]
      cx.y += this.pos[i * 3 + 1]
      cx.z += this.pos[i * 3 + 2]
    }
    cx.multiplyScalar(1 / ring.length)
    const c = this.addVertex(cx, 0.5, 0.5, weights)
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length
      if (flip) this.addTriangle(c, ring[j], ring[i])
      else this.addTriangle(c, ring[i], ring[j])
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4))
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4))
    g.setIndex(this.idx)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

/** 生成一圈椭圆顶点，theta=0 指向 +Z（正前方） */
export function ellipseRing(
  builder: MeshBuilder,
  y: number,
  rx: number,
  rz: number,
  segments: number,
  weights: SkinWeight[],
  uOffset = 0,
  vCoord = 0,
  radiusMod?: (theta: number) => number,
): number[] {
  const out: number[] = []
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2
    const m = radiusMod ? radiusMod(theta) : 1
    const p = new THREE.Vector3(Math.sin(theta) * rx * m, y, Math.cos(theta) * rz * m)
    out.push(builder.addVertex(p, i / segments + uOffset, vCoord, weights))
  }
  return out
}
