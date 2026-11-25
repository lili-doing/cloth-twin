import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { loadAvatarTemplate, templateAnchors } from '../src/three/avatar'
import { BodyRig } from '../src/three/skeleton'
import { bindRiggedAiGarment } from '../src/three/riggedGarment'
import type { GarmentSpec } from '../src/types'

/** 与 viewer 完全一致的接线顺序：摆好位置 → 绑骨 → 挂到 model 下 */
export async function run(glbUrl: string, bodyUrl: string, spec: GarmentSpec, boneName = 'upperArmL') {
  const { template } = await loadAvatarTemplate(bodyUrl)
  if (!template) throw new Error('no avatar template')
  const rig = new BodyRig(
    { height: 172, chest: 92, waist: 76, hip: 96, shoulder: 44, arm: 60, leg: 80, build: 0.45 },
    templateAnchors(template),
  )
  const scene = new THREE.Scene()
  const model = new THREE.Group()
  scene.add(model)
  model.add(rig.root)

  const gltf = await new GLTFLoader().loadAsync(glbUrl)
  const inst = gltf.scene
  inst.scale.setScalar(rig.lm.H)
  // 记录离线顶点，用来确认运行时没有偷偷改几何（默认身材下 fitToBody 必须是恒等）
  const before: Float32Array[] = []
  inst.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) before.push(Float32Array.from(m.geometry.getAttribute('position').array as Float32Array))
  })
  model.updateMatrixWorld(true)
  const group = bindRiggedAiGarment(inst, rig, model.matrixWorld)
  if (!group) throw new Error('bindRiggedAiGarment returned null')
  model.add(group)
  scene.updateMatrixWorld(true)
  let geometryDrift = 0
  {
    let k = 0
    group.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const a = before[k++]!
      const b = m.geometry.getAttribute('position').array as Float32Array
      for (let i = 0; i < a.length; i++) geometryDrift = Math.max(geometryDrift, Math.abs(a[i] - b[i]))
    })
  }

  const meshes: THREE.SkinnedMesh[] = []
  group.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh) })
  const pick = meshes[0]
  const idx = pick.geometry.getAttribute('skinIndex')
  const wgt = pick.geometry.getAttribute('skinWeight')
  const pos = pick.geometry.getAttribute('position')

  const info = meshes.map((m) => ({
    name: m.name,
    verts: m.geometry.getAttribute('position').count,
    hasSkin: !!m.geometry.getAttribute('skinIndex') && !!m.geometry.getAttribute('skinWeight'),
    skeletonSame: m.skeleton === rig.skeleton,
    bindMode: m.bindMode,
    material: (m.material as THREE.Material).type,
    box: (() => { const b = new THREE.Box3().setFromObject(m); return [b.min.toArray().map((v) => +v.toFixed(3)), b.max.toArray().map((v) => +v.toFixed(3))] })(),
  }))

  /** 按 three.js 着色器同一套公式算蒙皮后的世界坐标 */
  const skinAt = (mesh: THREE.SkinnedMesh, vi: number) => {
    const v0 = new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), vi).applyMatrix4(mesh.bindMatrix)
    const acc = new THREE.Vector3()
    for (let k = 0; k < 4; k++) {
      const bi = idx.getComponent(vi, k), w = wgt.getComponent(vi, k)
      if (w < 1e-5) continue
      const m = new THREE.Matrix4().multiplyMatrices(rig.bones[bi].matrixWorld, rig.skeleton.boneInverses[bi])
      acc.addScaledVector(v0.clone().applyMatrix4(m), w)
    }
    return acc.applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld)
  }

  // 挑一个 100% 归目标骨的顶点
  const target = rig.boneIndex.get(boneName)!
  let vi = 0
  for (let i = 0; i < idx.count; i++) if (wgt.getComponent(i, 0) > 0.9 && idx.getComponent(i, 0) === target) { vi = i; break }

  const restSkinned = skinAt(pick, vi)
  const restRaw = new THREE.Vector3().fromBufferAttribute(pos, vi).applyMatrix4(pick.matrixWorld)
  const restIdentity = (() => {
    const m = new THREE.Matrix4().multiplyMatrices(rig.bones[target].matrixWorld, rig.skeleton.boneInverses[target])
    return m.elements.map((x) => +x.toFixed(4))
  })()

  // 转骨：该顶点必须跟着走
  const bone = rig.bones.find((b) => b.name === boneName)!
  bone.rotation.z += 0.6
  rig.root.updateMatrixWorld(true)
  scene.updateMatrixWorld(true)
  const movedSkinned = skinAt(pick, vi)

  // 顺带统计各骨主导的顶点占比
  const tally = new Map<string, number>()
  for (let i = 0; i < idx.count; i++) {
    const bi = idx.getComponent(i, 0), w = wgt.getComponent(i, 0)
    if (w < 0.25) continue
    const n = rig.bones[bi].name
    tally.set(n, (tally.get(n) ?? 0) + 1)
  }

  return {
    info,
    geometryDrift: +geometryDrift.toFixed(6),
    bindMatrixEqualsWorld: pick.bindMatrix.elements.map((x, i) => +Math.abs(x - pick.matrixWorld.elements[i]).toFixed(6)),
    restIdentity,
    restSkinned: restSkinned.toArray().map((v) => +v.toFixed(4)),
    restRaw: restRaw.toArray().map((v) => +v.toFixed(4)),
    restDriftMm: +restSkinned.distanceTo(restRaw).toFixed(6),
    movedSkinned: movedSkinned.toArray().map((v) => +v.toFixed(4)),
    moveMm: +(movedSkinned.distanceTo(restSkinned) * 1000).toFixed(1),
    boneShare: [...tally].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${(v / idx.count * 100).toFixed(0)}%`),
  }
}
