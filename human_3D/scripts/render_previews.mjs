// 离线批量渲染：把每个 GLB 画成 正/侧/3-4 三视角 PNG（无浏览器环境用）
// 复用项目已有的 glb.mjs 解析器 + raster.mjs 光栅器
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadGlb, nodeWorld, meshes, readPrim, accessor, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.dirname(HERE)
const ASSETS = path.join(ROOT, 'assets')
const PREVIEWS = path.join(ROOT, 'previews')
fs.mkdirSync(PREVIEWS, { recursive: true })

const manifest = JSON.parse(fs.readFileSync(path.join(ASSETS, 'manifest.json'), 'utf8'))

function colorFromMaterial(mat, fallback) {
  const pbr = mat?.pbrMetallicRoughness?.baseColorFactor
  if (pbr) return [Math.round(pbr[0]*255), Math.round(pbr[1]*255), Math.round(pbr[2]*255)]
  return fallback
}

// 从 GLB 提取三角网格 parts，应用节点世界变换 + 蒙皮 bind pose
function extractParts(g) {
  const world = nodeWorld(g)
  const { json, bin } = g
  const nodeForMesh = new Map()
  json.nodes.forEach((n, i) => { if (n.mesh !== undefined && !nodeForMesh.has(n.mesh)) nodeForMesh.set(n.mesh, i) })

  // 预计算每个 skin 的 inverseBindMatrices（列主序 4x4）
  const ibmCache = new Map()
  function inverseBind(skinIndex, jointIndex) {
    if (!ibmCache.has(skinIndex)) {
      const skin = json.skins[skinIndex]
      const acc = skin.inverseBindMatrices !== undefined ? accessor(g, skin.inverseBindMatrices) : null
      ibmCache.set(skinIndex, acc)
    }
    const acc = ibmCache.get(skinIndex)
    if (!acc) return M.id()
    const o = new Array(16)
    for (let k = 0; k < 16; k++) o[k] = acc.data[jointIndex * 16 + k]
    return o
  }

  const parts = []
  const fallbackPalette = [
    [205, 168, 148], [150, 160, 175], [190, 170, 150], [130, 140, 150], [210, 190, 170], [160, 150, 140],
  ]
  let pi = 0
  for (const m of meshes(g)) {
    const { pos, idx, jnt, wgt } = readPrim(g, m.prim)
    if (!pos || !pos.data || pos.count < 3) {
      if (!pos?.data) continue
    }
    const ni = nodeForMesh.get(m.meshIndex)
    const node = ni !== undefined ? json.nodes[ni] : null
    const mat4 = node ? world[ni] : M.id()
    const skinned = node && node.skin !== undefined && jnt && wgt
    const positions = new Float32Array(pos.count * 3)

    if (skinned) {
      // SkinnedMesh：顶点在骨骼局部空间，需 jointWorld * inverseBind 加权求 bind pose
      const skin = json.skins[node.skin]
      for (let i = 0; i < pos.count; i++) {
        let X = 0, Y = 0, Z = 0
        for (let k = 0; k < 4; k++) {
          const w = wgt.data[i * 4 + k]
          if (!w) continue
          const j = jnt.data[i * 4 + k]
          const jw = world[skin.joints[j]] || M.id()
          const ib = inverseBind(node.skin, j)
          const bm = M.mul(jw, ib)
          const v = M.xform(bm, [pos.data[i*3], pos.data[i*3+1], pos.data[i*3+2]])
          X += v[0]*w; Y += v[1]*w; Z += v[2]*w
        }
        positions[i*3] = X; positions[i*3+1] = Y; positions[i*3+2] = Z
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        const v = M.xform(mat4, [pos.data[i*3], pos.data[i*3+1], pos.data[i*3+2]])
        positions[i*3] = v[0]; positions[i*3+1] = v[1]; positions[i*3+2] = v[2]
      }
    }
    let indices
    if (idx && idx.data) indices = Uint32Array.from(idx.data)
    else indices = Uint32Array.from({ length: pos.count }, (_, i) => i)
    const color = colorFromMaterial(m.material, fallbackPalette[pi % fallbackPalette.length])
    parts.push({ positions, indices, color, skinned: !!skinned })
    pi++
  }
  return parts
}

function bounds(parts) {
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity
  for (const p of parts) for (let i=0;i<p.positions.length;i+=3) {
    const x=p.positions[i],y=p.positions[i+1],z=p.positions[i+2]
    if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; if(z<z0)z0=z; if(z>z1)z1=z
  }
  return {x0,x1,y0,y1,z0,z1}
}

// 拼三张视角图为一张（水平排列），加间隔
function stitch(imgs, w, h, gap, bg) {
  const outW = w*imgs.length + gap*(imgs.length-1)
  const out = new Uint8ClampedArray(outW*h*4)
  for (let i=0;i<outW*h;i++){ out[i*4]=bg[0]; out[i*4+1]=bg[1]; out[i*4+2]=bg[2]; out[i*4+3]=255 }
  imgs.forEach((im,k)=>{
    const off = k*(w+gap)
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const s=(y*w+x)*4, d=(y*outW+off+x)*4
      out[d]=im[s]; out[d+1]=im[s+1]; out[d+2]=im[s+2]; out[d+3]=im[s+3]
    }
  })
  return {data: out, w: outW, h}
}

const W=340, H=460, GAP=10, BG=[20,24,31]
let done=0, fail=0
for (const ch of manifest.characters) {
  try {
    const file = path.join(ROOT, ch.file)
    const g = loadGlb(file)
    const parts = extractParts(g)
    if (!parts.length) throw new Error('no mesh')
    const b = bounds(parts)
    const pad = 0.08
    const spanX = (b.x1-b.x0)||1, spanY=(b.y1-b.y0)||1
    const cx=(b.x0+b.x1)/2
    const box=[b.x0-spanX*pad, b.x1+spanX*pad, b.y0-spanY*pad, b.y1+spanY*pad]
    const opts={ box, bg: BG, light:[0.4,0.75,0.55] }
    const front = render(W,H,parts,{...opts, view:'front'})
    const side  = render(W,H,parts,{...opts, view:'side'})
    const back  = render(W,H,parts,{...opts, view:'back'})
    const st = stitch([front,side,back],W,H,GAP,BG)
    savePng(path.join(PREVIEWS, ch.id+'.png'), st.w, st.h, st.data)
    console.log(`OK  ${ch.id.padEnd(24)} ${parts.length} mesh  ${st.w}x${st.h}`)
    done++
  } catch(e) {
    console.log(`FAIL ${ch.id}: ${e.message}`)
    fail++
  }
}
console.log(`\nRendered ${done}, failed ${fail} -> ${PREVIEWS}`)
