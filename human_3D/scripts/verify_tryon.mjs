/**
 * 离线穿模验证：复刻 viewer.ts 的 fitAiGarment 非平铺路径，
 * 统计变形后衣服顶点落在人体表面【内侧】的比例。
 * theta 约定：衣服点 (x,y,z)，人体半径 radiusAtTheta(y, atan2(x,z))。
 * 判据：hypot(x,z) < radiusAtTheta(y,theta) - tol  →  穿模（埋进人体）
 */
import fs from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadGlb, meshes, readPrim, nodeWorld, M } from './glb.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const CWD = ROOT
const out = ROOT+'/human_3D/.tmp/esbuild'
await build({ entryPoints:[ROOT+'/src/three/skeleton.ts'], outdir:out, bundle:true, format:'esm', platform:'node', logLevel:'error' })
const S = await import(pathToFileURL(join(out,'skeleton.js')).href+'?t='+Date.now())
const bj = JSON.parse(fs.readFileSync(ROOT+'/public/models/body.json','utf8'))
const jh=bj.jointHeads
const anchor = {
  crotchY: jh.hips[1]-0.02, hipY: jh.hips[1], waistY: jh.spine[1], chestY: jh.chest[1],
  shoulderY: jh.shoulderL[1], neckY: jh.neck[1], headY: jh.head[1],
  armLen: 0.44, armOriginX: jh.upperArmL[0], elbowT:0.5, torsoProfile: bj.torsoProfile,
}
const rig = new S.BodyRig({height:170,chest:94,waist:80,hip:96,shoulder:44,arm:60,build:'regular',gender:'female'}, anchor)
const lm = rig.lm

function loadVerts(path){
  const g=loadGlb(path); const world=nodeWorld(g)
  const j2m=new Map(); g.json.nodes.forEach((n,i)=>{if(n.mesh!==undefined&&!j2m.has(n.mesh))j2m.set(n.mesh,i)})
  const pts=[]
  for(const m of meshes(g)){
    const {pos}=readPrim(g,m.prim); if(!pos?.data)continue
    const mat=world[j2m.get(m.meshIndex)]||M.id()
    for(let i=0;i<pos.count;i+=3) pts.push(M.xform(mat,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]))
  }
  return pts
}
function bbox(pts){let a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(const p of pts)for(let k=0;k<3;k++){if(p[k]<a[k])a[k]=p[k];if(p[k]>b[k])b[k]=p[k]}return{a,b,size:[b[0]-a[0],b[1]-a[1],b[2]-a[2]],center:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]}}

// 复刻 measureAiSlab
function slab(pts, yc, half){let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9,n=0
  for(const p of pts){if(Math.abs(p[1]-yc)>half)continue;n++;mnx=Math.min(mnx,p[0]);mxx=Math.max(mxx,p[0]);mnz=Math.min(mnz,p[2]);mxz=Math.max(mxz,p[2])}
  return {w:mxz===-1e9?0:mxx-mnx,d:mxz===-1e9?0:mxz-mnz,n}}

// 复刻 fitAiGarment 非平铺路径
function fit(pts, spec){
  const {a,b,size,center}=bbox(pts)
  const isBottom = spec.category==='pants'||spec.category==='shorts'||spec.category==='skirt'
  const anchorY = isBottom ? lm.waistY+0.01*lm.H : lm.shoulderY
  const desired = Math.max(spec.length/100, 0.15)
  const sy = desired/size[1]
  const zoneY = isBottom ? lm.hipY : lm.chestY
  const fracTop = Math.min(0.75,Math.max(0,(anchorY-zoneY)/desired))
  const slabCenter = b[1]-fracTop*size[1]
  const slabHalf = Math.max(0.025*size[1],0.01)
  const g = slab(pts,slabCenter,slabHalf)
  const margin = isBottom?1.08:1.05, cap=isBottom?1.6:2.0
  const targetW=rig.radiusAt(zoneY).rx*2*margin
  const targetD=rig.radiusAt(zoneY).rz*2*margin
  const sx=g.w>1e-4?Math.min(cap,Math.max(1,targetW/g.w)):1
  const sz=g.d>1e-4?Math.min(cap,Math.max(1,targetD/g.d)):1
  // 变形：new = (p - center)*(s) + offset  (offset 使 anchor 对齐)
  const out=pts.map(p=>[ (p[0]-center[0])*sx, anchorY+(p[1]-b[1])*sy, (p[2]-center[2])*sz ])
  return {out,sx,sy,sz,g,targetW,targetD,zoneY,fracTop,slabCenter}
}

// 穿模统计：只统计躯干区（胸线附近）衣身顶点（|x| < 0.7*rx，排除袖子）
function penetrate(pts, {yLo,yHi}){
  let total=0,inside=0,deep=0,sumDepth=0
  for(const p of pts){
    if(p[1]<yLo||p[1]>yHi)continue
    const r=Math.hypot(p[0],p[2])
    const rBody=rig.radiusAtTheta(p[1], Math.atan2(p[0],p[2]))
    const rx=rig.radiusAt(p[1]).rx
    if(Math.abs(p[0])>0.75*rx)continue // 排除袖片
    total++
    const depth=rBody-r
    if(depth>0){inside++;sumDepth+=depth;if(depth>0.01)deep++}
  }
  return {total,inside,deep,rate:total?inside/total:0,avgDepth:inside?sumDepth/inside:0}
}

const specs = {
  pants:{category:'pants',length:98},
  sweater:{category:'sweater',length:66},
}
const files = {
  pants:ROOT+'/public/wardrobe/g_zqmbc5pak9z.glb',
  sweater:ROOT+'/public/wardrobe/g_iryv9do3amw.glb',
}
for(const name of ['pants','sweater']){
  const raw=loadVerts(files[name])
  // 复刻 fitAiGarment 里的平铺检测：topLike 时逐层测 maxD
  const bb=bbox(raw); let maxD=0
  if(specs[name].category!=='pants'){
    for(let fr=0.15;fr<=0.9;fr+=0.15){
      const m=slab(raw, bb.a[1]+fr*bb.size[1], Math.max(0.025*bb.size[1],0.01))
      maxD=Math.max(maxD,m.d)
    }
    console.log(`\n[${name}] 平铺检测 maxD=${maxD.toFixed(3)} vs 阈值 ${(0.17*bb.size[1]).toFixed(3)} -> ${maxD<0.17*bb.size[1]?'触发wrapFlat':'走非平铺fit'}`)
  }
  const f=fit(raw,specs[name])
  const zoneY=f.zoneY
  const r=penetrate(f.out,{yLo:zoneY-0.15,yHi:zoneY+0.15})
  console.log(`\n=== ${name} (${specs[name].category}, len ${specs[name].length}cm) ===`)
  console.log(`scale sx=${f.sx.toFixed(2)} sy=${f.sy.toFixed(2)} sz=${f.sz.toFixed(2)}`)
  console.log(`slab w=${f.g.w.toFixed(3)} d=${f.g.d.toFixed(3)} targetW=${f.targetW.toFixed(3)} targetD=${f.targetD.toFixed(3)}`)
  console.log(`胸线 y=${zoneY.toFixed(3)} 人体 rx=${rig.radiusAt(zoneY).rx.toFixed(3)} rz=${rig.radiusAt(zoneY).rz.toFixed(3)}`)
  console.log(`穿模: ${r.inside}/${r.total} = ${(r.rate*100).toFixed(1)}%, 深度>1cm: ${r.deep}, 平均深度 ${(r.avgDepth*1000).toFixed(1)}mm`)
}
