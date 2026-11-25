// 一次性探针：直接解析 GLB 二进制，不走 three.js（无 DOM 也能跑）
import fs from 'node:fs'

const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] }
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

export function loadGlb(path) {
  const buf = fs.readFileSync(path)
  let off = 12
  let json = null
  let bin = null
  while (off < buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'))
    if (type === 0x004e4942) bin = data
    off += 8 + len + ((4 - (len % 4)) % 4)
  }
  return { json, bin }
}

function accessor(g, idx) {
  const { json, bin } = g
  const a = json.accessors[idx]
  const [Arr, bytes] = COMP[a.componentType]
  const n = NUM[a.type]
  if (a.bufferView === undefined) return { data: new Arr(a.count * n), n, count: a.count }
  const bv = json.bufferViews[a.bufferView]
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const stride = bv.byteStride ?? n * bytes
  const out = new Arr(a.count * n)
  for (let i = 0; i < a.count; i++) {
    const p = base + i * stride
    for (let k = 0; k < n; k++) {
      const q = p + k * bytes
      out[i * n + k] =
        Arr === Float32Array ? bin.readFloatLE(q)
        : Arr === Uint16Array ? bin.readUInt16LE(q)
        : Arr === Uint32Array ? bin.readUInt32LE(q)
        : Arr === Uint8Array ? bin.readUInt8(q)
        : Arr === Int16Array ? bin.readInt16LE(q)
        : bin.readInt8(q)
    }
  }
  return { data: out, n, count: a.count }
}

// 4x4 列主序矩阵
const M = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16).fill(0)
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]
        o[c * 4 + r] = s
      }
    return o
  },
  fromTRS(t, q, s) {
    const [x, y, z, w] = q
    const x2 = x + x, y2 = y + y, z2 = z + z
    const xx = x * x2, xy = x * y2, xz = x * z2
    const yy = y * y2, yz = y * z2, zz = z * z2
    const wx = w * x2, wy = w * y2, wz = w * z2
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ]
  },
  xform(m, v) {
    const [x, y, z] = v
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ]
  },
}

export function nodeWorld(g) {
  const { json } = g
  const world = new Array(json.nodes.length)
  const visit = (i, parent) => {
    const n = json.nodes[i]
    let local
    if (n.matrix) local = n.matrix.slice()
    else local = M.fromTRS(n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1])
    world[i] = parent ? M.mul(parent, local) : local
    for (const c of n.children ?? []) visit(c, world[i])
  }
  const scene = json.scenes[json.scene ?? 0]
  for (const r of scene.nodes) visit(r, null)
  return world
}

export function meshes(g) {
  const { json } = g
  const out = []
  json.meshes.forEach((mesh, mi) => {
    mesh.primitives.forEach((p, pi) => {
      const mat = p.material !== undefined ? json.materials[p.material] : null
      out.push({ meshIndex: mi, primIndex: pi, name: mesh.name, material: mat, prim: p })
    })
  })
  return out
}

export function readPrim(g, prim) {
  const pos = accessor(g, prim.attributes.POSITION)
  const idx = prim.indices !== undefined ? accessor(g, prim.indices) : null
  const jnt = prim.attributes.JOINTS_0 !== undefined ? accessor(g, prim.attributes.JOINTS_0) : null
  const wgt = prim.attributes.WEIGHTS_0 !== undefined ? accessor(g, prim.attributes.WEIGHTS_0) : null
  const uv = prim.attributes.TEXCOORD_0 !== undefined ? accessor(g, prim.attributes.TEXCOORD_0) : null
  return { pos, idx, jnt, wgt, uv }
}

export { accessor, M }
