/**
 * 精确诊断喇叭裤：真实 avatar-f 人体 vs 真实 GLB（fit + 腰臀带 clamp），
 * 按 后侧(back, θ≈π) / 大腿内侧(两腿之间) 分区统计穿模深度。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadGlb, nodeWorld, meshes, readPrim, M } from './glb.mjs'
const ROOT = 'D:/lilili_all/ClothTwin', eb = ROOT + '/human_3D/.tmp/esbuild'
const THREE = await import('three')
const S = await import(pathToFileURL(eb + '/skeleton.js').href + '?t=' + Date.now())
const A = await import(pathToFileURL(eb + '/av/avatar.js').href + '?t=' + Date.now())

const d = JSON.parse(fs.readFileSync(ROOT + '/human_3D/.tmp/template.json', 'utf8'))
const template = { meta: d.meta, positions: Float32Array.from(d.positions), joints: Uint16Array.from(d.joints), weights: Float32Array.from(d.weights), vertexCount: d.vertexCount }
const anchor = A.templateAnchors(template)
const body = { height: 170, chest: 94, waist: 80, hip: 96, shoulder: 44, arm: 60, build: 'regular', gender: 'female' }
const rig = new S.BodyRig(body, anchor), lm = rig.lm, H = lm.H
console.log('perineumY', lm.perineumY.toFixed(3), 'crotchY', lm.crotchY.toFixed(3), 'hipY', lm.hipY.toFixed(3), 'waistY', lm.waistY.toFixed(3))

// 真实人体顶点（含 girth）
const p = template.positions, jnt = template.joints, wgt = template.weights, n = template.vertexCount
const bodyPts = []
for (let i = 0; i < n; i++) {
  let x = p[i * 3] * H, y = p[i * 3 + 1] * H, z = p[i * 3 + 2] * H
  let tw = 0
  for (let k = 0; k < 4; k++) if (jnt[i * 4 + k] <= 2) tw += wgt[i * 4 + k]
  if (tw > 1e-3) { const k = rig.girthAt(y); if (Math.abs(k - 1) > 1e-4) { const s = 1 + (k - 1) * tw; x *= s; z *= s } }
  bodyPts.push([x, y, z, jnt[i * 4], jnt[i * 4 + 1], jnt[i * 4 + 2], jnt[i * 4 + 3], wgt[i * 4], wgt[i * 4 + 1], wgt[i * 4 + 2], wgt[i * 4 + 3]])
}
// JOINTS 索引：从 avatar.ts 导出的 JOINTS
const JOINTS = A.JOINTS
const legJs = new Set(['thighL','shinL','footL','thighR','shinR','footR'].map(x => JOINTS.indexOf(x)))
console.log('leg joint idx', [...legJs])

// 人体外轮廓表（分腿高度以上绕中轴，以下按单腿），排除手臂/头
function buildBodyR() {
  const NB = 80, NA = 72, yMin = lm.ankleY, yMax = lm.waistY + 0.06 * H
  // 躯干/臀：绕中轴的 max r（排除手臂/头，只保留躯干+腿骨主导）
  const hull = Array.from({ length: NB }, () => new Float64Array(NA).fill(-1))
  // 单腿：按 x 符号分左右
  const legL = Array.from({ length: NB }, () => new Float64Array(NA).fill(-1))
  const legR = Array.from({ length: NB }, () => new Float64Array(NA).fill(-1))
  for (const pt of bodyPts) {
    const [x, y, z, j0, j1, j2, j3, w0, w1, w2, w3] = pt
    if (y < yMin || y > yMax) continue
    const bi = Math.min(NB - 1, Math.max(0, Math.floor((y - yMin) / (yMax - yMin) * NB)))
    const r = Math.hypot(x, z)
    const th = Math.atan2(x, z)
    const ai = ((Math.round(th / (Math.PI*2) * NA) % NA) + NA) % NA
    // 是否腿部顶点
    let legW = 0
    for (const [j, w] of [[j0,w0],[j1,w1],[j2,w2],[j3,w3]]) if (legJs.has(j)) legW += w
    if (y >= lm.perineumY) { if (r > hull[bi][ai]) hull[bi][ai] = r }
    else {
      const arr = x >= 0 ? legR : legL
      if (r > arr[bi][ai]) arr[bi][ai] = r
    }
  }
  const fill = (arr) => { for (let b=0;b<NB;b++){ const k=[];for(let a=0;a<NA;a++)if(arr[b][a]>0)k.push(a);if(!k.length)continue;for(let a=0;a<NA;a++){if(arr[b][a]>0)continue;let best=k[0],bd=1e9;for(const q of k){let dd=Math.abs(a-q);dd=Math.min(dd,NA-dd);if(dd<bd){bd=dd;best=q}}arr[b][a]=arr[best]}} }
  fill(hull); fill(legL); fill(legR)
  return { NB, NA, yMin, yMax, hull, legL, legR,
    at(y, x, z) { const bi=Math.min(NB-1,Math.max(0,Math.floor((y-yMin)/(yMax-yMin)*NB)));const th=Math.atan2(x,z);const ai=((Math.round(th/(Math.PI*2)*NA)%NA)+NA)%NA;return y>=lm.perineumY?hull[bi][ai]:(x>=0?legR:legL)[bi][ai] } }
}
const bodyR = buildBodyR()

// 喇叭裤 GLB → fit → clamp（腰臀带，与 viewer 一致）
function garmentRaw(file) {
  const g = loadGlb(ROOT + '/' + file), world = nodeWorld(g)
  const j2m = new Map(); g.json.nodes.forEach((n,i)=>{if(n.mesh!==undefined&&!j2m.has(n.mesh))j2m.set(n.mesh,i)})
  const P = []
  for (const m of meshes(g)) { const {pos}=readPrim(g,m.prim);if(!pos?.data)continue;const mat=world[j2m.get(m.meshIndex)]||M.id();for(let i=0;i<pos.count;i++){const v=M.xform(mat,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]);P.push([v[0],v[1],v[2]])} }
  return P
}
function bbox(P){const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(const p of P)for(let k=0;k<3;k++){a[k]=Math.min(a[k],p[k]);b[k]=Math.max(b[k],p[k])}return{a,b,size:[b[0]-a[0],b[1]-a[1],b[2]-a[2]],center:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]}}
function slab(P,yc,half){let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;for(const p of P){if(Math.abs(p[1]-yc)>half)continue;mnx=Math.min(mnx,p[0]);mxx=Math.max(mxx,p[0]);mnz=Math.min(mnz,p[2]);mxz=Math.max(mxz,p[2])}return{w:mxx-mnx,d:mxz-mnz}}
function fitClamp(P){
  const {b,size,center}=bbox(P)
  const anchorY=lm.waistY+0.01*H,desired=0.98,sy=desired/size[1]
  const zoneY=lm.hipY,fracTop=Math.min(0.75,Math.max(0,(anchorY-zoneY)/desired))
  const g=slab(P,b[1]-fracTop*size[1],Math.max(0.025*size[1],0.01))
  const targetW=rig.radiusAt(zoneY).rx*2*1.08,targetD=rig.radiusAt(zoneY).rz*2*1.08
  const sx=g.w>1e-4?Math.min(1.6,Math.max(1,targetW/g.w)):1,sz=g.d>1e-4?Math.min(1.6,Math.max(1,targetD/g.d)):1
  const O=P.map(([x,y,z])=>[(x-center[0])*sx,anchorY+(y-b[1])*sy,(z-center[2])*sz])
  // 腰臀带 clamp
  const yLo=lm.crotchY-0.14,yHi=lm.waistY+0.05
  for(let i=0;i<O.length;i++){const [x,y,z]=O[i];if(y<yLo||y>yHi)continue;const r=Math.hypot(x,z);if(r<1e-5)continue;const need=rig.radiusAtTheta(y,Math.atan2(x,z))+0.004;if(r<need){const k=need/r;O[i][0]=x*k;O[i][2]=z*k}}
  return O
}
const pants = fitClamp(garmentRaw('public/wardrobe/g_zqmbc5pak9z.glb'))

function diag(){
  const zones={butt:[0,0],thighInner:[0,0],thighOuter:[0,0],front:[0,0]}
  const worst={butt:null,thighInner:null}
  for(const [x,y,z] of pants){
    if(y<lm.ankleY||y>lm.waistY+0.06*H)continue
    const hr=bodyR.at(y,x,z)
    if(hr<=0)continue
    const r=Math.hypot(x,z)
    const d=hr-r
    let zone
    if(y>=lm.perineumY-0.02 && z<0)zone='butt'
    else if(y<lm.perineumY && Math.abs(x)<0.06)zone='thighInner'
    else if(y<lm.perineumY)zone='thighOuter'
    else zone='front'
    zones[zone][0]++
    if(d>0.004){zones[zone][1]++;if(worst[zone]===null||d>worst[zone])worst[zone]={x,y,z,d}}
  }
  for(const [k,[t,i]] of Object.entries(zones)){
    console.log(`${k}: 穿模 ${i}/${t}=${t?(i/t*100).toFixed(1):0}%` + (worst[k]?` 最深 ${(worst[k].d*1000).toFixed(0)}mm @ (${(worst[k].x*1000).toFixed(0)},${(worst[k].y*1000).toFixed(0)},${(worst[k].z*1000).toFixed(0)})`:''))
  }
}
diag()
