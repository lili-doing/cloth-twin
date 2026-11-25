/**
 * 离线试穿渲染：人体（bind pose 归一化到米制） + 变形后 AI 衣服，正/侧视图。
 * 穿模处 = 衣服被人体表面挡住（人体色盖过衣服色）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadGlb, nodeWorld, meshes, readPrim, accessor, M } from './glb.mjs'
import { render, savePng } from './raster.mjs'

const ROOT = 'D:/lilili_all/ClothTwin'
const OUT = path.join(ROOT,'human_3D/previews')
fs.mkdirSync(OUT,{recursive:true})

// ---------- 蒙皮 bind pose 顶点（复刻 render_previews.mjs） ----------
function skinnedVerts(g, wantCount){
  const world=nodeWorld(g); const {json}=g
  const nodeForMesh=new Map(); json.nodes.forEach((n,i)=>{if(n.mesh!==undefined&&!nodeForMesh.has(n.mesh))nodeForMesh.set(n.mesh,i)})
  const ibmCache=new Map()
  function inverseBind(si,ji){
    if(!ibmCache.has(si)){const skin=json.skins[si];ibmCache.set(si,skin.inverseBindMatrices!==undefined?accessor(g,skin.inverseBindMatrices):null)}
    const acc=ibmCache.get(si); if(!acc)return M.id()
    const o=new Array(16);for(let k=0;k<16;k++)o[k]=acc.data[ji*16+k];return o
  }
  const all=[]
  for(const m of meshes(g)){
    const {pos,idx,jnt,wgt}=readPrim(g,m.prim);if(!pos?.data)continue
    if(wantCount&&pos.count<wantCount)continue
    const ni=nodeForMesh.get(m.meshIndex);const node=ni!==undefined?json.nodes[ni]:null
    const mat4=node?world[ni]:M.id()
    const skinned=node&&node.skin!==undefined&&jnt&&wgt
    let indices=idx?.data?Uint32Array.from(idx.data):Uint32Array.from({length:pos.count},(_,i)=>i)
    const P=new Float32Array(pos.count*3)
    if(skinned){
      const skin=json.skins[node.skin]
      for(let i=0;i<pos.count;i++){
        let X=0,Y=0,Z=0
        for(let k=0;k<4;k++){const w=wgt.data[i*4+k];if(!w)continue;const j=jnt.data[i*4+k];const jw=world[skin.joints[j]]||M.id();const bm=M.mul(jw,inverseBind(node.skin,j));const v=M.xform(bm,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]);X+=v[0]*w;Y+=v[1]*w;Z+=v[2]*w}
        P[i*3]=X;P[i*3+1]=Y;P[i*3+2]=Z
      }
    } else {
      for(let i=0;i<pos.count;i++){const v=M.xform(mat4,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]);P[i*3]=v[0];P[i*3+1]=v[1];P[i*3+2]=v[2]}
    }
    all.push({P,indices})
  }
  return all
}

// ---------- 人体：归一化到米制 ----------
const bg=loadGlb(ROOT+'/public/models/avatar-f.glb')
const bodyParts=skinnedVerts(bg,20000)
// 求 y 范围（身体网格）
let by0=1e9,by1=-1e9
for(const part of bodyParts)for(let i=1;i<part.P.length;i+=3){by0=Math.min(by0,part.P[i]);by1=Math.max(by1,part.P[i])}
const sc=1.7/(by1-by0)
// z 居中（躯干中位）——简化：用全部躯顶点中位
const zs=[];for(const part of bodyParts)for(let i=2;i<part.P.length;i+=3)zs.push(part.P[i]);zs.sort((a,b)=>a-b);const zc=zs[Math.floor(zs.length/2)]||0
function normBody(part){
  const P=new Float32Array(part.P.length)
  for(let i=0;i<part.P.length;i+=3){P[i]=(part.P[i])*sc;P[i+1]=(part.P[i+1]-by0)*sc;P[i+2]=(part.P[i+2]-zc)*sc}
  return {positions:P,indices:part.indices,color:[210,175,155]}
}
const bodyNorm=bodyParts.map(normBody)

// ---------- 衣服：复刻 fitAiGarment 非平铺路径 ----------
const bj=JSON.parse(fs.readFileSync(ROOT+'/public/models/body.json','utf8'));const jh=bj.jointHeads
const anchor={crotchY:jh.hips[1]-0.02,hipY:jh.hips[1],waistY:jh.spine[1],chestY:jh.chest[1],shoulderY:jh.shoulderL[1],neckY:jh.neck[1],headY:jh.head[1],armLen:0.44,armOriginX:jh.upperArmL[0],elbowT:0.5,torsoProfile:bj.torsoProfile}
const eb='human_3D/.tmp/esbuild'
await build({entryPoints:[ROOT+'/src/three/skeleton.ts'],outdir:eb,bundle:true,format:'esm',platform:'node',logLevel:'error'})
const S=await import(pathToFileURL(path.join(ROOT,eb,'skeleton.js')).href+'?t='+Date.now())
const rig=new S.BodyRig({height:170,chest:94,waist:80,hip:96,shoulder:44,arm:60,build:'regular',gender:'female'},anchor)
const lm=rig.lm

function garmentPartsDeformed(g,spec,color){
  const parts=skinnedVerts(g,0)
  // 合并所有顶点求 bbox
  let a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9],cnt=0
  for(const p of parts)for(let i=0;i<p.P.length;i+=3){cnt++;for(let k=0;k<3;k++){a[k]=Math.min(a[k],p.P[i+k]);b[k]=Math.max(b[k],p.P[i+k])}}
  const size=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],center=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]
  const isBottom=spec.category==='pants'||spec.category==='shorts'||spec.category==='skirt'
  const anchorY=isBottom?lm.waistY+0.01*lm.H:lm.shoulderY
  const desired=Math.max(spec.length/100,0.15),sy=desired/size[1]
  const zoneY=isBottom?lm.hipY:lm.chestY
  const fracTop=Math.min(0.75,Math.max(0,(anchorY-zoneY)/desired))
  const slabCenter=b[1]-fracTop*size[1],slabHalf=Math.max(0.025*size[1],0.01)
  let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9
  for(const p of parts)for(let i=0;i<p.P.length;i+=3){if(Math.abs(p.P[i+1]-slabCenter)>slabHalf)continue;mnx=Math.min(mnx,p.P[i]);mxx=Math.max(mxx,p.P[i]);mnz=Math.min(mnz,p.P[i+2]);mxz=Math.max(mxz,p.P[i+2])}
  const gw=mxx-mnx,gd=mxz-mnz
  const margin=isBottom?1.08:1.05,cap=isBottom?1.6:2.0
  const targetW=rig.radiusAt(zoneY).rx*2*margin,targetD=rig.radiusAt(zoneY).rz*2*margin
  const sx=gw>1e-4?Math.min(cap,Math.max(1,targetW/gw)):1
  const sz=gd>1e-4?Math.min(cap,Math.max(1,targetD/gd)):1
  const out=parts.map(p=>{
    const P=new Float32Array(p.P.length)
    for(let i=0;i<P.length;i+=3){P[i]=(p.P[i]-center[0])*sx;P[i+1]=anchorY+(p.P[i+1]-b[1])*sy;P[i+2]=(p.P[i+2]-center[2])*sz}
    return {positions:P,indices:p.indices,color}
  })
  console.log(`${spec.category}: sx=${sx.toFixed(2)} sy=${sy.toFixed(2)} sz=${sz.toFixed(2)} slab w=${gw.toFixed(3)} d=${gd.toFixed(3)} target ${targetW.toFixed(3)}/${targetD.toFixed(3)}`)
  return out
}

const box=[-0.45,0.45,0.85,1.55] // 躯干区裁剪
function draw(name,parts,view){
  const img=render(360,420,[...bodyNorm,...parts],{view,box,bg:[30,32,38]})
  savePng(path.join(OUT,name+'_'+view+'.png'),360,420,img)
}
for(const [name,file,spec] of [
  ['sweater','public/wardrobe/g_iryv9do3amw.glb',{category:'sweater',length:66}],
]){
  const g=loadGlb(ROOT+'/'+file)
  const parts=garmentPartsDeformed(g,spec,[225,80,80]) // 红色衣服
  draw('tryon_'+name+'_front',parts,'front')
  draw('tryon_'+name+'_side',parts,'side')
  // 只看衣服
  const img=render(360,420,parts,{view:'front',box,bg:[30,32,38]});savePng(path.join(OUT,'tryon_'+name+'_only.png'),360,420,img)
}
console.log('done')
