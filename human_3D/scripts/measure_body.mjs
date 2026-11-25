// 量 avatar-f 人体在 bind pose 下各高度带的真实截面（横向半宽 rx、深度半深 rz）
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'
const g = loadGlb('D:/lilili_all/ClothTwin/public/models/avatar-f.glb')
const world = nodeWorld(g)
const j2m = new Map()
g.json.nodes.forEach((n,i)=>{ if(n.mesh!==undefined && !j2m.has(n.mesh)) j2m.set(n.mesh,i) })
// 找 skin 的 inverseBindMatrices 与 joints（body 网格）
const bodyMeshIdx = [...j2m.entries()].find(([mi])=>{
  const p=g.json.meshes[mi].primitives[0]; return readPrim(g,p).pos?.count>20000
})?.[0]
console.log('body mesh index', bodyMeshIdx)
// 收集所有非头发/眼睛顶点的世界坐标（bind pose = 节点世界变换，avatar-f 顶点已是绑定空间）
const skin = g.json.nodes[j2m.get(bodyMeshIdx)]?.skin
console.log('skin idx', skin, 'joints', g.json.skins?.[skin]?.joints?.length)
const pts=[]
for (const m of meshes(g)) {
  if (m.meshIndex!==bodyMeshIdx) continue
  const { pos } = readPrim(g,m.prim)
  const mat = world[j2m.get(m.meshIndex)] || M.id()
  for(let i=0;i<pos.count;i++){
    const v=M.xform(mat,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]])
    pts.push(v)
  }
}
console.log('body verts', pts.length)
const ymin=Math.min(...pts.map(p=>p[1])), ymax=Math.max(...pts.map(p=>p[1]))
console.log('y range', ymin.toFixed(3), ymax.toFixed(3))
// 按高度带量截面（躯干区 y 0.5~0.9）
const bands=40, y0=0.45, y1=0.92, dy=(y1-y0)/bands
console.log('band_y  rx     rz     n')
for(let b=0;b<bands;b++){
  const cy=y0+(b+0.5)*dy
  const inB=pts.filter(p=>Math.abs(p[1]-cy)<dy/2)
  if(inB.length<5) continue
  const rx=Math.max(...inB.map(p=>Math.abs(p[0])))
  const rz=Math.max(...inB.map(p=>Math.abs(p[2])))
  if(b%2===0) console.log(cy.toFixed(3), rx.toFixed(3), rz.toFixed(3), inB.length)
}
