/**
 * 穿模修复验证：对比 fitAiGarment 变形「加逐顶点径向 clamp 前后」的穿模率。
 * clamp 用规范共同基线 radiusAtTheta(y,θ) + FABRIC_CLEARANCE(4mm)，
 * 只推埋进人体的顶点（rCloth < rBody），袖子/下摆天然不受影响。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadGlb, nodeWorld, meshes, readPrim, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT='D:/lilili_all/ClothTwin', OUT=path.join(ROOT,'human_3D/previews')
const CLEAR=0.004
const bj=JSON.parse(fs.readFileSync(ROOT+'/public/models/body.json','utf8'));const jh=bj.jointHeads
const anchor={crotchY:jh.hips[1]-0.02,hipY:jh.hips[1],waistY:jh.spine[1],chestY:jh.chest[1],shoulderY:jh.shoulderL[1],neckY:jh.neck[1],headY:jh.head[1],armLen:0.44,armOriginX:jh.upperArmL[0],elbowT:0.5,torsoProfile:bj.torsoProfile}
const eb=ROOT+'/human_3D/.tmp/esbuild'
await build({entryPoints:[ROOT+'/src/three/skeleton.ts'],outdir:eb,bundle:true,format:'esm',platform:'node',logLevel:'error'})
const S=await import(pathToFileURL(path.join(eb,'skeleton.js')).href+'?t='+Date.now())
const rig=new S.BodyRig({height:170,chest:94,waist:80,hip:96,shoulder:44,arm:60,build:'regular',gender:'female'},anchor)
const lm=rig.lm

function garmentRaw(path){
  const g=loadGlb(path),world=nodeWorld(g)
  const j2m=new Map();g.json.nodes.forEach((n,i)=>{if(n.mesh!==undefined&&!j2m.has(n.mesh))j2m.set(n.mesh,i)})
  const P=[]
  for(const m of meshes(g)){const {pos}=readPrim(g,m.prim);if(!pos?.data)continue;const mat=world[j2m.get(m.meshIndex)]||M.id();for(let i=0;i<pos.count;i++){const v=M.xform(mat,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]);P.push(v[0],v[1],v[2])}}
  return Float32Array.from(P)
}
function bbox(P){let a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(let i=0;i<P.length;i+=3)for(let k=0;k<3;k++){a[k]=Math.min(a[k],P[i+k]);b[k]=Math.max(b[k],P[i+k])}return{a,b,size:[b[0]-a[0],b[1]-a[1],b[2]-a[2]],center:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]}}
function slab(P,yc,half){let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;for(let i=0;i<P.length;i+=3){if(Math.abs(P[i+1]-yc)>half)continue;mnx=Math.min(mnx,P[i]);mxx=Math.max(mxx,P[i]);mnz=Math.min(mnz,P[i+2]);mxz=Math.max(mxz,P[i+2])}return{w:mxx-mnx,d:mxz-mnz}}
function fit(P,spec){
  const {a,b,size,center}=bbox(P)
  const isBottom=spec.category==='pants'||spec.category==='shorts'||spec.category==='skirt'
  const anchorY=isBottom?lm.waistY+0.01*lm.H:lm.shoulderY
  const desired=Math.max(spec.length/100,0.15),sy=desired/size[1]
  const zoneY=isBottom?lm.hipY:lm.chestY
  const fracTop=Math.min(0.75,Math.max(0,(anchorY-zoneY)/desired))
  const g=slab(P,b[1]-fracTop*size[1],Math.max(0.025*size[1],0.01))
  const margin=isBottom?1.08:1.05,cap=isBottom?1.6:2.0
  const targetW=rig.radiusAt(zoneY).rx*2*margin,targetD=rig.radiusAt(zoneY).rz*2*margin
  const sx=g.w>1e-4?Math.min(cap,Math.max(1,targetW/g.w)):1
  const sz=g.d>1e-4?Math.min(cap,Math.max(1,targetD/g.d)):1
  const O=new Float32Array(P.length)
  for(let i=0;i<P.length;i+=3){O[i]=(P[i]-center[0])*sx;O[i+1]=anchorY+(P[i+1]-b[1])*sy;O[i+2]=(P[i+2]-center[2])*sz}
  return {O,isBottom}
}
// 逐顶点径向 clamp：把埋进人体的顶点沿径向推到 body+CLEAR
function clampRadial(P,isBottom,clear=CLEAR){
  const O=Float32Array.from(P)
  const yLo=isBottom?lm.crotchY-0.08:lm.hipY-0.02
  const yHi=isBottom?lm.waistY+0.05:lm.shoulderY+0.02
  let pushed=0,maxPush=0
  for(let i=0;i<P.length;i+=3){
    const y=P[i+1];if(y<yLo||y>yHi)continue
    const x=P[i],z=P[i+2],r=Math.hypot(x,z);if(r<1e-5)continue
    const rBody=rig.radiusAtTheta(y,Math.atan2(x,z))
    const need=rBody+clear
    if(r<need){const k=need/r;O[i]=x*k;O[i+2]=z*k;pushed++;maxPush=Math.max(maxPush,(need-r))}
  }
  return {O,pushed,maxPush}
}
function penetrate(P,isBottom){
  let total=0,inside=0,deep=0,sum=0
  const yLo=isBottom?lm.crotchY-0.08:lm.hipY-0.02
  const yHi=isBottom?lm.waistY+0.05:lm.shoulderY+0.02
  for(let i=0;i<P.length;i+=3){
    const y=P[i+1];if(y<yLo||y>yHi)continue
    const x=P[i],z=P[i+2],r=Math.hypot(x,z)
    const rBody=rig.radiusAtTheta(y,Math.atan2(x,z))
    total++;const d=rBody-r
    if(d>0){inside++;sum+=d;if(d>0.01)deep++}
  }
  return {total,inside,deep,rate:total?inside/total:0,avg:inside?sum/inside:0}
}

for(const [name,file,spec,color] of [
  ['sweater','public/wardrobe/g_iryv9do3amw.glb',{category:'sweater',length:66},[225,70,70]],
  ['pants','public/wardrobe/g_zqmbc5pak9z.glb',{category:'pants',length:98},[70,90,180]],
]){
  const raw=garmentRaw(ROOT+'/'+file)
  const {O,isBottom}=fit(raw,spec)
  const before=penetrate(O,isBottom)
  const {O:fixed,pushed,maxPush}=clampRadial(O,isBottom)
  const after=penetrate(fixed,isBottom)
  console.log(`\n=== ${name} ===`)
  console.log(`修复前穿模: ${before.inside}/${before.total}=${(before.rate*100).toFixed(1)}% 深>1cm:${before.deep} 平均${(before.avg*1000).toFixed(1)}mm`)
  console.log(`修复后穿模: ${after.inside}/${after.total}=${(after.rate*100).toFixed(1)}% 深>1cm:${after.deep} 平均${(after.avg*1000).toFixed(1)}mm`)
  console.log(`推动顶点 ${pushed}, 最大推动 ${(maxPush*1000).toFixed(1)}mm`)
  // 人体代理 + 修复后衣服渲染
  const NA=32,NY=40,P=[],idx=[],y0=lm.hipY-0.1,y1=lm.neckY+0.02
  for(let j=0;j<=NY;j++){const y=y0+(y1-y0)*j/NY;for(let a=0;a<=NA;a++){const th=a/NA*Math.PI*2,r=rig.radiusAtTheta(y,th);P.push(Math.sin(th)*r,y,Math.cos(th)*r)}}
  for(let j=0;j<NY;j++)for(let a=0;a<NA;a++){const i=j*(NA+1)+a;idx.push(i,i+1,i+NA+1,i+1,i+NA+2,i+NA+1)}
  const proxy={positions:Float32Array.from(P),indices:Uint32Array.from(idx),color:[210,175,155]}
  const cloth={positions:fixed,indices:Uint32Array.from({length:fixed.length/3},(_,i)=>i),color}
  const box=[-0.5,0.5,0.75,1.5]
  for(const view of ['front','side']){
    savePng(path.join(OUT,`fix_${name}_${view}.png`),380,460,render(380,460,[proxy,cloth],{view,box,bg:[30,32,38]}))
  }
}
console.log('\ndone')
