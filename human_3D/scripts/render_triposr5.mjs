// 渲染 TripoSR 生成的带顶点色网格（COLOR_0）为三视角 PNG
import fs from 'node:fs'
import path from 'node:path'
import { loadGlb, nodeWorld, meshes, readPrim, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w):/, '$1:')))
const GLB = path.join(ROOT, 'triposr', 'output5', '0', 'mesh.glb')
const OUT = path.join(ROOT, 'previews', 'triposr_official.png')

const g = loadGlb(GLB)
const { json, bin } = g
const world = nodeWorld(g)
const nodeForMesh = new Map()
json.nodes.forEach((n, i) => { if (n.mesh !== undefined && !nodeForMesh.has(n.mesh)) nodeForMesh.set(n.mesh, i) })

const COMP = { 5121: [Uint8Array, 1], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] }
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
function accessor(idx) {
  const a = json.accessors[idx]; const [Arr, bytes] = COMP[a.componentType]; const n = NUM[a.type]
  const out = new Arr(a.count * n)
  if (a.bufferView !== undefined) {
    const bv = json.bufferViews[a.bufferView]
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const stride = bv.byteStride ?? n * bytes
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
      const q = base + i * stride + k * bytes
      out[i*n+k] = Arr===Float32Array ? bin.readFloatLE(q) : Arr===Uint8Array ? bin.readUInt8(q) : bin.readUInt16LE(q)
    }
  }
  return { data: out, n, count: a.count }
}

const parts = []
for (const m of meshes(g)) {
  const { pos, idx } = readPrim(g, m.prim)
  const ni = nodeForMesh.get(m.meshIndex)
  const mat4 = ni !== undefined ? world[ni] : M.id()
  const positions = new Float32Array(pos.count * 3)
  for (let i=0;i<pos.count;i++){ const v=M.xform(mat4,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]); positions[i*3]=v[0];positions[i*3+1]=v[1];positions[i*3+2]=v[2] }
  const indices = idx?.data ? Uint32Array.from(idx.data) : Uint32Array.from({length:pos.count},(_,i)=>i)
  // 顶点色取平均作为整体色（raster 只支持每 part 单色）
  let color = [210,180,165]
  if (m.prim.attributes.COLOR_0 !== undefined) {
    const c = accessor(m.prim.attributes.COLOR_0)
    let r=0,gg=0,b=0
    const step=Math.max(1,Math.floor(c.count/1000))
    let cnt=0
    for(let i=0;i<c.count;i+=step){ const f=c.n>=4?4:3; r+=c.data[i*f];gg+=c.data[i*f+1];b+=c.data[i*f+2];cnt++ }
    if (c.data instanceof Uint8Array) color=[Math.round(r/cnt),Math.round(gg/cnt),Math.round(b/cnt)]
    else color=[Math.round(r/cnt*255),Math.round(gg/cnt*255),Math.round(b/cnt*255)]
  }
  parts.push({positions,indices,color})
  console.log('part',m.name,'verts',pos.count,'color',color)
}

function bounds(parts){let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
  for(const p of parts)for(let i=0;i<p.positions.length;i+=3){const x=p.positions[i],y=p.positions[i+1];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  return{x0,x1,y0,y1}}
const b=bounds(parts); const spanX=(b.x1-b.x0)||1, spanY=(b.y1-b.y0)||1, pad=0.08
const box=[b.x0-spanX*pad,b.x1+spanX*pad,b.y0-spanY*pad,b.y1+spanY*pad]
const W=340,H=460,GAP=10,BG=[20,24,31]
const opts={box,bg:BG,light:[0.4,0.75,0.55]}
const imgs=[render(W,H,parts,{...opts,view:'front'}),render(W,H,parts,{...opts,view:'side'}),render(W,H,parts,{...opts,view:'back'})]
const outW=W*3+GAP*2
const out=new Uint8ClampedArray(outW*H*4)
for(let i=0;i<outW*H;i++){out[i*4]=BG[0];out[i*4+1]=BG[1];out[i*4+2]=BG[2];out[i*4+3]=255}
imgs.forEach((im,k)=>{const off=k*(W+GAP);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const s=(y*W+x)*4,d=(y*outW+off+x)*4;out[d]=im[s];out[d+1]=im[s+1];out[d+2]=im[s+2];out[d+3]=im[s+3]}})
savePng(OUT,outW,H,out)
console.log('saved',OUT,outW+'x'+H)
