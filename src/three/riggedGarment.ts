/**
 * 原 GLB 立体版型 + 蒙皮的运行时接线。
 *
 * 离线脚本 scripts/build-rigged-garments.mjs 已经做完摆放与权重：
 *   1. 按 viewer.fitAiGarment 的原始整件缩放，把顶点摆到归一化人体空间；
 *   2. 按语义区域写入 JOINTS_0 / WEIGHTS_0（袖子归臂骨，裤腿归腿骨）；
 *   3. 原材质、贴图、UV、3D 褶皱一律保留。
 *
 * 所以这里**只绑骨，不碰几何**：形状与用户认可的原始静态 GLB 逐点一致。
 * 唯一的几何动作由调用方（viewer.attachAiGarment）补：原路径那条髋带径向兜底。
 * 绑骨失败时由 viewer 回退到原始静态 GLB。
 */
import * as THREE from 'three'
import type { BodyRig } from './skeleton'

/** 有蒙皮版的衣物；外套走它自己的照片/参数化流程，不在这里 */
export const RIGGED_MODELS: Record<string, string> = {
  '/wardrobe/g_iryv9do3amw.glb': '/wardrobe/g_iryv9do3amw-rigged.glb',
  '/wardrobe/g_zqmbc5pak9z.glb': '/wardrobe/g_zqmbc5pak9z-rigged.glb',
}

/**
 * 把已经摆好位置的蒙皮衣物实例绑到当前骨架。
 *
 * 关键：**这里不再动几何**。离线脚本已经把顶点摆到归一化人体空间
 * （下装是 viewer.fitAiGarment 的原始整件缩放，上装是按部位映射），
 * 调用方随后补上原路径那条"髋带径向兜底"，几何就与静态 GLB 完全一致。
 *
 * bindMatrix 取 mesh.matrixWorld（= 身高 H 的等比缩放），于是静止时
 * matrixWorld · bindMatrix⁻¹ · I · bindMatrix = matrixWorld，渲染位置
 * 与未蒙皮时逐点相同；骨骼一动，形变在米制空间里绕关节求值。
 */
export function bindRiggedAiGarment(
  scene: THREE.Object3D,
  rig: BodyRig,
  parentWorld: THREE.Matrix4,
): THREE.Group | null {
  const group = new THREE.Group()
  group.name = 'aiGlbRigged'
  // 沿用调用方已设好的摆放变换（scale = H），否则 bindMatrix 会和 matrixWorld 对不上
  group.position.copy(scene.position)
  group.quaternion.copy(scene.quaternion)
  group.scale.copy(scene.scale)

  let found = false
  scene.updateMatrixWorld(true)
  scene.traverse((obj) => {
    const src = obj as THREE.Mesh
    if (!src.isMesh || !src.geometry?.getAttribute('position')) return
    if (!src.geometry.getAttribute('skinIndex') || !src.geometry.getAttribute('skinWeight')) return
    const geo = src.geometry.clone()
    const material = Array.isArray(src.material)
      ? src.material[0]?.clone()
      : src.material?.clone()
    const mesh = new THREE.SkinnedMesh(geo, material ?? new THREE.MeshStandardMaterial())
    mesh.name = src.name || 'ai-garment-rigged'
    mesh.frustumCulled = false
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    found = true
  })
  if (!found) return null
  // bindMatrix 必须等于"绑骨那一刻的完整世界矩阵"（含 this.model 的转台旋转）。
  // 保持 attached 模式：updateMatrixWorld 会把 bindMatrixInverse 重设成
  // matrixWorld⁻¹，于是静止时 B·bindMatrix·v 恰好还原原位置，转台转动也不漂。
  group.updateMatrixWorld(true)
  const bindWorld = new THREE.Matrix4()
  group.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return
    bindWorld.multiplyMatrices(parentWorld, m.matrixWorld)
    m.bind(rig.skeleton, bindWorld.clone())
  })
  return group
}
