import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url'
import {loadGlb,nodeWorld,meshes,readPrim,M} from './glb.mjs'
const ROOT='D:/lilili_all/ClothTwin',eb=ROOT+'/human_3D/.tmp/esbuild',OUT=ROOT+'/human_3D/previews'
const THREE=await import('three')
const S=await import(pathToFileURL(eb+'/skeleton.js').href),A=await import(pathToFileURL(eb+'/av/avatar.js').href)
const {renderDepth,savePng}=await import(pathToFileURL(ROOT+'/human_3D/scripts/raster.mjs').href)
const d=JSON.parse(fs.readFileSync(ROOT+'/human_3D/.tmp/template.json','utf8'))
const t={meta:d.meta,positions:Float32Array.from(d.positions),joints:Uint16Array.from(d.joints),weights:Float32Array.from(d.weights),vertexCount:d.vertexCount}
const rig=new S.BodyRig({height:170,chest:94,waist:80,hip:96,shoulder:44,arm:60,build:'regular',gender:'female'},A.templateAnchors(t)),lm=rig.lm,H=lm.H
const p=t.positions,jnt=t.joints,wgt=t.weights,n=t.vertexCount
const bp=new Float32Array(n*3)
for(let i=0;i<n;i++){let x=p[i*3]*H,y=p[i*3+1]*H,z=p[i*3+2]*H;let tw=0;for(let k=0;k<4;k++)if(jnt[i*4+k]<=2)tw+=wgt[i*4+k];if(tw>1e-3){const k=rig.girthAt(y);if(Math.abs(k-1)>1e-4){const s=1+(k-1)*tw;x*=s;z*=s}}bp[i*3]=x;bp[i*3+1]=y;bp[i*3+2]=z}
const bi=Uint32Array.from(d.indices)
// 喇叭裤 fit + clamp（新下限 crotchY-0.14）
const g=loadGlb(ROOT+'/public/wardrobe/g_zqmbc5pak9z.glb'),world=nodeWorld(g)
const j2m=new Map();g.json.nodes.forEach((nd,i)=>{if(nd.mesh!==undefined&&!j2m.has(nd.mesh))j2m.set(nd.mesh,i)})
const P=[]
for(const m of meshes(g)){const {pos}=readPrim(g,m.prim);if(!pos?.data)continue;const mat=world[j2m.get(m.meshIndex)]||M.id();for(let i=0;i<pos.count;i++){const v=M.xform(mat,[pos.data[i*3],pos.data[i*3+1],pos.data[i*3+2]]);P.push([v[0],v[1],v[2]])}}
let a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(const q of P)for(let k=0;k<3;k++){a[k]=Math.min(a[k],q[k]);b[k]=Math.max(b[k],q[k])}
const size=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],center=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]
function slab(yc,half){let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;for(const q of P){if(Math.abs(q[1]-yc)>half)continue;mnx=Math.min(mnx,q[0]);mxx=Math.max(mxx,q[0]);mnz=Math.min(mnz,q[2]);mxz=Math.max(mxz,q[2])}return{w:mxx-mnx,d:mxz-mnz}}
const anchorY=lm.waistY+0.01*H,desired=0.98,sy=desired/size[1],zoneY=lm.hipY,fracTop=Math.min(0.75,Math.max(0,(anchorY-zoneY)/desired))
const sl=slab(b[1]-fracTop*size[1],Math.max(0.025*size[1],0.01))
const tw=rig.radiusAt(zoneY).rx*2*1.08,td=rig.radiusAt(zoneY).rz*2*1.08
const sx=sl.w>1e-4?Math.min(1.6,Math.max(1,tw/sl.w)):1,sz=sl.d>1e-4?Math.min(1.6,Math.max(1,td/sl.d)):1
const O=P.map(([x,y,z])=>[(x-center[0])*sx,anchorY+(y-b[1])*sy,(z-center[2])*sz])
const yLo=lm.crotchY-0.14,yHi=lm.waistY+0.05
for(let i=0;i<O.length;i++){const [x,y,z]=O[i];if(y<yLo||y>yHi)continue;const r=Math.hypot(x,z);if(r<1e-5)continue;const need=rig.radiusAtTheta(y,Math.atan2(x,z))+0.004;if(r<need){const k=need/r;O[i][0]=x*k;O[i][2]=z*k}}
const cp=new Float32Array(O.length*3);O.forEach((q,i)=>{cp[i*3]=q[0];cp[i*3+1]=q[1];cp[i*3+2]=q[2]})
const ci=new Uint32Array(O.length);for(let i=0;i<O.length;i++)ci[i]=i
const parts=[{positions:bp,indices:bi,color:[212,175,155]},{positions:cp,indices:ci,color:[59,90,122]}]
const box=[-0.35,0.35,0.55,1.15]
for(const view of ['back','front','side']){savePng(path.join(OUT,`pants_real_${view}.png`),400,440,renderDepth(400,440,parts,{view,box,bg:[28,30,36]}).img)}
console.log('done')
