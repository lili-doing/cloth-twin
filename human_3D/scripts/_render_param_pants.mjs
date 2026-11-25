import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url'
const ROOT='D:/lilili_all/ClothTwin',eb=ROOT+'/human_3D/.tmp/esbuild',OUT=ROOT+'/human_3D/previews'
const THREE=await import('three')
const S=await import(pathToFileURL(eb+'/skeleton.js').href),A=await import(pathToFileURL(eb+'/av/avatar.js').href),G=await import(pathToFileURL(eb+'/g/garment.js').href)
const {renderDepth,savePng}=await import(pathToFileURL(ROOT+'/human_3D/scripts/raster.mjs').href)
const d=JSON.parse(fs.readFileSync(ROOT+'/human_3D/.tmp/template.json','utf8'))
const t={meta:d.meta,positions:Float32Array.from(d.positions),joints:Uint16Array.from(d.joints),weights:Float32Array.from(d.weights),vertexCount:d.vertexCount}
const rig=new S.BodyRig({height:170,chest:94,waist:80,hip:96,shoulder:44,arm:60,build:'regular',gender:'female'},A.templateAnchors(t)),H=rig.lm.H
const p=t.positions,jnt=t.joints,wgt=t.weights,n=t.vertexCount
const bp=new Float32Array(n*3)
for(let i=0;i<n;i++){let x=p[i*3]*H,y=p[i*3+1]*H,z=p[i*3+2]*H;let tw=0;for(let k=0;k<4;k++)if(jnt[i*4+k]<=2)tw+=wgt[i*4+k];if(tw>1e-3){const k=rig.girthAt(y);if(Math.abs(k-1)>1e-4){const s=1+(k-1)*tw;x*=s;z*=s}}bp[i*3]=x;bp[i*3+1]=y;bp[i*3+2]=z}
const bi=Uint32Array.from(d.indices)
// 喇叭裤参数（seed.ts g_zqmbc5pak9z）
const spec={category:'pants',length:98,chest:94,shoulder:46,sleeve:0,hem:109,waist:80,hip:95,ease:6,collar:'crew',color:'#3B5A7A',pattern:'solid',patternScale:1,material:'denim',pleats:0}
const gm=G.buildGarment(rig,spec,new THREE.MeshStandardMaterial(),0)
console.log('meshes',gm.map(m=>m.name+':'+m.geometry.attributes.position.count).join(','))
const cp=[],ci=[],v=new THREE.Vector3()
for(const m of gm){m.updateMatrixWorld(true);const gp=m.geometry.attributes.position,gi=m.geometry.index,off=cp.length/3;for(let i=0;i<gp.count;i++){v.fromBufferAttribute(gp,i).applyMatrix4(m.matrixWorld);cp.push(v.x,v.y,v.z)}if(gi)for(let i=0;i<gi.count;i++)ci.push(off+gi.getX(i))}
// 蒙皮权重
const m=gm[0],si=m.geometry.attributes.skinIndex
let legVerts=0;for(let i=0;i<si.count;i++){for(let k=0;k<4;k++){const j=si.getComponent(i,k);if([9,10,11,16,17,18].includes(j)){legVerts++;break}}}
console.log('带腿部蒙皮顶点',legVerts,'/',si.count)
const parts=[{positions:bp,indices:bi,color:[212,175,155]},{positions:Float32Array.from(cp),indices:Uint32Array.from(ci),color:[59,90,122]}]
const box=[-0.32,0.32,0.05,1.10]
for(const view of ['back','front','side']){savePng(path.join(OUT,`pants_param_${view}.png`),400,480,renderDepth(400,480,parts,{view,box,bg:[28,30,36]}).img)}
console.log('done')
