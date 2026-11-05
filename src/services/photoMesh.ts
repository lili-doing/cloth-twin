import * as THREE from 'three'
import type { SegmentInfo } from './reconstruct/types'

/**
 * 从前景 mask 里提外轮廓的有序边界点（顺时针）。
 * 用 Moore 邻域追踪算法的简化版：找到第一个前景-背景边界像素，
 * 然后按 8 邻域顺时针跟踪直到回到起点。
 */
export function traceOuterContour(
  seg: SegmentInfo,
  width: number,
  height: number,
  stride = 2,
): THREE.Vector2[] {
  const { mask } = seg

  // 1) 找起始点：从上到下、从左到右扫，找到第一个前景像素的左/上边界
  let startX = -1
  let startY = -1
  outer: for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] && !mask[y * width + Math.max(0, x - 1)]) {
        startX = x
        startY = y
        break outer
      }
    }
  }
  if (startX < 0) return []

  // 2) Moore 8 邻域边界追踪
  // 方向序列：N, NE, E, SE, S, SW, W, NW —— 顺时针 8 个方向
  const dx = [0, 1, 1, 1, 0, -1, -1, -1]
  const dy = [-1, -1, 0, 1, 1, 1, 0, -1]

  const visited = new Set<number>()
  const path: { x: number; y: number }[] = []
  const MAX_PATH = 20000 // 防止低对比度场景轮廓爆炸

  let cx = startX
  let cy = startY
  let dir = 5 // SW

  for (let iter = 0; iter < width * height; iter++) {
    if (visited.size > MAX_PATH) break
    const key = cy * width + cx
    if (visited.has(key)) break
    visited.add(key)
    path.push({ x: cx, y: cy })

    let nextDir = -1
    for (let i = 1; i <= 8; i++) {
      const d = (dir + i) % 8
      const nx = cx + dx[d]
      const ny = cy + dy[d]
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const np = mask[ny * width + nx]
      if (np) {
        let hasBg = false
        for (let k = 0; k < 8; k++) {
          const bx = nx + dx[k]
          const by = ny + dy[k]
          if (bx < 0 || by < 0 || bx >= width || by >= height) { hasBg = true; break }
          if (!mask[by * width + bx]) { hasBg = true; break }
        }
        if (hasBg) { nextDir = d; break }
      }
    }
    if (nextDir < 0) break
    cx = cx + dx[nextDir]
    cy = cy + dy[nextDir]
    dir = (nextDir + 4) % 8
    if (cx === startX && cy === startY && path.length > 4) break
  }

  if (path.length < 4) return []

  // 3) 按 stride 降采样，同时做一个简单的平滑（3 点平均）
  const result: THREE.Vector2[] = []
  for (let i = 0; i < path.length; i += stride) {
    const p = path[i]
    const prev = path[(i - 1 + path.length) % path.length]
    const next = path[(i + 1) % path.length]
    const sx = (prev.x + p.x * 2 + next.x) / 4
    const sy = (prev.y + p.y * 2 + next.y) / 4
    result.push(new THREE.Vector2(sx, sy))
  }
  return result
}

/**
 * 从原始图像 + mask 把衣物区域裁出来，生成贴图。
 * 返回的 canvas 宽高 = bbox 宽高，mask 外的区域保持透明。
 */
export function extractClothingTexture(
  img: { data: Uint8ClampedArray; width: number; height: number },
  seg: SegmentInfo,
): HTMLCanvasElement {
  const { bbox, mask } = seg
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, bbox.w)
  canvas.height = Math.max(2, bbox.h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const out = ctx.createImageData(canvas.width, canvas.height)

  const data = img.data
  for (let y = 0; y < bbox.h; y++) {
    for (let x = 0; x < bbox.w; x++) {
      const srcX = bbox.x + x
      const srcY = bbox.y + y
      const maskOn = mask[srcY * img.width + srcX]
      const si = (srcY * img.width + srcX) * 4
      const di = (y * canvas.width + x) * 4
      if (maskOn) {
        out.data[di] = data[si]
        out.data[di + 1] = data[si + 1]
        out.data[di + 2] = data[si + 2]
        out.data[di + 3] = 255
      } else {
        // 透明
        out.data[di] = data[si]
        out.data[di + 1] = data[si + 1]
        out.data[di + 2] = data[si + 2]
        out.data[di + 3] = 0
      }
    }
  }
  ctx.putImageData(out, 0, 0)
  return canvas
}

/**
 * 结构感知的"伪 3D 衣物"：
 * 纯代码，从平铺照抠图 → 提轮廓 → 按结构分区厚度挤出 → 照片贴图。
 *
 * 与 L1（均匀挤出）的区别：
 *  - 肩部厚（6cm）、衣身中厚（4cm）、下摆薄（2cm）
 *  - 袖子沿长度方向向外前探（自然弯曲，不是硬纸片）
 *  - 领口向内凹（颈部让位）
 *  - 下摆带自然弧度（布料下垂）
 *
 * @param canvas    原始上传的照片（canvas）
 * @param seg       segment() 返回的前景分割
 * @param thickness 基准厚度（cm，默认 4）
 */
export function buildPhotoExtrusionMesh(
  canvas: HTMLCanvasElement,
  seg: SegmentInfo,
  thickness = 4,
): THREE.Group | null {
  const { bbox } = seg
  if (bbox.w < 4 || bbox.h < 4) return null

  const width = canvas.width
  const height = canvas.height

  // --- 1. 提轮廓 + 归一化 ---
  const contour = traceOuterContour(seg, width, height, 2)
  // 硬上限：THREE.Shape + ExtrudeGeometry 对太多顶点吃不消
  const MAX_SHAPE = 500
  let finalContour = contour
  if (contour.length > MAX_SHAPE) {
    const step = Math.ceil(contour.length / MAX_SHAPE)
    finalContour = contour.filter((_, i) => i % step === 0)
  }
  if (finalContour.length < 8) return null

  const cx = bbox.x + bbox.w / 2
  const cy = bbox.y + bbox.h / 2
  const bboxMax = Math.max(bbox.w, bbox.h)

  const shapePoints: THREE.Vector2[] = finalContour.map((p) => {
    const nx = (p.x - cx) / bboxMax
    const ny = -(p.y - cy) / bboxMax
    return new THREE.Vector2(nx, ny)
  })

  const shape = new THREE.Shape(shapePoints)

  // --- 2. 挤出基础几何 ---
  // depth 给一个较大的基准，之后我们会分区修改 back face 的 z 来实现厚度变化
  const baseDepth = thickness / 100
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: baseDepth,
    bevelEnabled: true,
    bevelThickness: baseDepth * 0.25,
    bevelSize: baseDepth * 0.25,
    bevelSegments: 2,
    curveSegments: 10,
    steps: 1,
  })
  geo.center()
  geo.computeVertexNormals()

  // --- 3. 分区厚度：修改 back face 顶点 z ---
  // center() 之后 z ∈ [-baseDepth/2, +baseDepth/2]
  // 我们把 back face（z < 0 那一侧）按轮廓位置推到不同的 z 值
  partitionAndThickenBackFaces(geo, shapePoints, baseDepth)

  // --- 4. 构建贴图 ---
  const textureCanvas = extractClothingTexture(
    {
      data: canvas.getContext('2d')!.getImageData(0, 0, width, height).data,
      width,
      height,
    },
    seg,
  )

  const frontTex = new THREE.CanvasTexture(textureCanvas)
  frontTex.colorSpace = THREE.SRGBColorSpace
  frontTex.anisotropy = 8

  // 背面贴图：正面镜像
  const backCanvas = document.createElement('canvas')
  backCanvas.width = textureCanvas.width
  backCanvas.height = textureCanvas.height
  const bctx = backCanvas.getContext('2d')!
  bctx.save()
  bctx.translate(backCanvas.width, 0)
  bctx.scale(-1, 1)
  bctx.drawImage(textureCanvas, 0, 0)
  bctx.restore()
  const backTex = new THREE.CanvasTexture(backCanvas)
  backTex.colorSpace = THREE.SRGBColorSpace
  backTex.anisotropy = 8

  // 侧面主色
  const sideColor = new THREE.Color(0.45, 0.45, 0.48)
  const mainColor = extractDominantColor(
    {
      data: canvas.getContext('2d')!.getImageData(0, 0, width, height).data,
      width,
      height,
    },
    seg,
  )
  if (mainColor) sideColor.copy(mainColor).multiplyScalar(0.85)

  const matFront = new THREE.MeshStandardMaterial({
    map: frontTex,
    transparent: true,
    alphaTest: 0.5,
    roughness: 0.7,
    metalness: 0.0,
    side: THREE.FrontSide,
  })
  const matBack = new THREE.MeshStandardMaterial({
    map: backTex,
    transparent: true,
    alphaTest: 0.5,
    roughness: 0.75,
    metalness: 0.0,
    side: THREE.FrontSide,
  })
  const matSide = new THREE.MeshStandardMaterial({
    color: sideColor,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
  })

  const group = new THREE.Group()
  const mesh = new THREE.Mesh(geo, [matFront, matSide, matBack])
  addExtrudeGroups(geo)
  group.add(mesh)
  return group
}

/**
 * 给 ExtrudeGeometry 的 back face 顶点按结构分区改 z 值，实现厚度变化。
 *
 * 分区策略（轮廓点按 y 排序，y 大 = 底部，y 小 = 顶部）：
 *   顶部 15% 轮廓（肩部/领口）：厚 → 推得更深 (-z 方向)
 *   袖部（两侧外凸）：沿袖长方向前探 (+z 方向)
 *   中上部（胸部/腰部）：标准厚度
 *   下摆（底部 20%）：薄 → 推得较浅，并且沿底部轮廓加自然弧度
 */
function partitionAndThickenBackFaces(
  geo: THREE.BufferGeometry,
  shapePoints: THREE.Vector2[],
  baseDepth: number,
) {
  const pos = geo.attributes.position as THREE.BufferAttribute
  const normals = geo.attributes.normal as THREE.BufferAttribute
  const maxZ = Math.max(...Array.from({ length: pos.count }, (_, i) => pos.getZ(i)))
  const minZ = Math.min(...Array.from({ length: pos.count }, (_, i) => pos.getZ(i)))
  const threshold = (maxZ + minZ) / 2
  const isBack = (z: number) => z < threshold - 1e-6

  // 找到轮廓点的 y 范围（归一化坐标）
  const ys = shapePoints.map((p) => p.y)
  const minY = Math.min(...ys) // 顶部（领口）
  const maxY = Math.max(...ys) // 底部（下摆）
  const ySpan = maxY - minY
  // 归一化 y' ∈ [0, 1]，0 = 顶部，1 = 底部
  const normY = (p: THREE.Vector2) => (p.y - minY) / Math.max(1e-6, ySpan)

  // 找到左/右极值 x
  const xs = shapePoints.map((p) => p.x)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const xSpan = maxX - minX
  const midX = (minX + maxX) / 2

  // 基准 back Z = -baseDepth/2（center() 后）
  const targetBackZ = -baseDepth / 2

  // 为每个 shape point 计算它应该有的 back Z（结构函数）
  // 然后给 back face 顶点按最近的 shape point 插值
  const perPointBackZ = shapePoints.map((p) => {
    const y = normY(p)
    const x = p.x
    const absXNorm = Math.abs(x - midX) / Math.max(1e-6, xSpan / 2) // 0=center, 1=edge

    // --- 肩部/领口（顶部 15%）---
    if (y < 0.15) {
      // 肩部厚（-z 更深），但领口中心向内凹（+z 方向）
      const isNeckCenter = y < 0.1 && absXNorm < 0.15
      if (isNeckCenter) {
        // 领口向内凹（脖子让位）
        return targetBackZ * 0.4 // 厚度减半
      }
      // 肩部：厚 + 微微前探（自然肩线）
      const shoulderBoost = 0.3 * (1 - absXNorm) // 越靠近中心 boost 越小
      return targetBackZ * 1.4 + shoulderBoost * baseDepth // 更深 + 前探
    }

    // --- 袖部（两侧外凸 + y 中上部）---
    if (y < 0.55 && absXNorm > 0.6) {
      // 袖子：沿袖长方向向外+前探
      // 袖长方向 y：从 shoulder (y≈0.15) 到 cuff (y≈0.55)
      const sleeveT = (y - 0.15) / 0.4
      // 越到袖口越前探（自然下垂）
      const sleeveForward = 0.6 * baseDepth * sleeveT
      // 袖子厚度比衣身稍薄
      const sleeveBack = targetBackZ * 0.9
      return sleeveBack + sleeveForward
    }

    // --- 衣身中上部（胸/腰，y 0.15 ~ 0.55）---
    if (y < 0.55) {
      // 标准厚度，中心（前襟）略微内收
      const bodyCenterInset = absXNorm < 0.15 ? 0.15 * baseDepth : 0
      return targetBackZ - bodyCenterInset
    }

    // --- 衣身下部（y 0.55 ~ 0.8）---
    if (y < 0.8) {
      // 逐步变薄（布料自然垂落，侧面看下摆会有弧度）
      const taper = (y - 0.55) / 0.25
      return targetBackZ * (1 - 0.15 * taper)
    }

    // --- 下摆（底部 20%）---
    // 薄 + 带自然弧度（中间比两侧稍短，像裙摆在风中）
    const bottomT = (y - 0.8) / 0.2
    const bottomThin = targetBackZ * (0.5 - 0.2 * bottomT) // 薄化
    // 底部中心稍短（自然下垂的弧度）
    const bottomCurve = absXNorm < 0.5 ? -0.1 * baseDepth * (1 - absXNorm * 2) : 0
    return bottomThin + bottomCurve
  })

  // 给每个 back face 顶点按 XY 坐标找最近的 shape point，插值得到目标 z
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i)
    if (!isBack(z)) continue
    const vx = pos.getX(i)
    const vy = pos.getY(i)

    // 找最近的 shape point
    let bestIdx = 0
    let bestDist = Infinity
    for (let j = 0; j < shapePoints.length; j++) {
      const dx = vx - shapePoints[j].x
      const dy = vy - shapePoints[j].y
      const d = dx * dx + dy * dy
      if (d < bestDist) { bestDist = d; bestIdx = j }
    }

    // 在附近 3 个点里插值（smooth）
    const p0 = shapePoints[(bestIdx - 1 + shapePoints.length) % shapePoints.length]
    const p1 = shapePoints[bestIdx]
    const p2 = shapePoints[(bestIdx + 1) % shapePoints.length]
    const z0 = perPointBackZ[(bestIdx - 1 + shapePoints.length) % shapePoints.length]
    const z1 = perPointBackZ[bestIdx]
    const z2 = perPointBackZ[(bestIdx + 1) % shapePoints.length]

    const d0 = (vx - p0.x) ** 2 + (vy - p0.y) ** 2
    const d1 = (vx - p1.x) ** 2 + (vy - p1.y) ** 2
    const d2 = (vx - p2.x) ** 2 + (vy - p2.y) ** 2
    const total = d0 + d1 + d2 + 1e-9
    const newZ = (z0 * d0 + z1 * d1 + z2 * d2) / total

    pos.setZ(i, newZ)
  }

  pos.needsUpdate = true
  geo.computeVertexNormals()
}

/** 给 ExtrudeGeometry 手动加 groups：0=front, 1=side, 2=back */
function addExtrudeGroups(geo: THREE.BufferGeometry) {
  // ExtrudeGeometry 的顶点排列是：front verts → side verts → back verts
  // 我们用 position 的 z 值来切分：z > depth*0.45 是 front（挤出后 depth 在 0~depth 之间）
  // 但我们刚才 geo.center() 了，所以 z 在 [-depth/2, +depth/2]
  // 取 z 阈值 = 0
  const pos = geo.attributes.position as THREE.BufferAttribute
  const zs: number[] = []
  for (let i = 0; i < pos.count; i++) zs.push(pos.getZ(i))
  const maxZ = Math.max(...zs)
  const minZ = Math.min(...zs)
  const threshold = (maxZ + minZ) / 2

  const frontIdx: number[] = []
  const sideIdx: number[] = []
  const backIdx: number[] = []

  // 三个顶点中任意一个 z > threshold+eps 归 front，< threshold-eps 归 back，其他归 side
  const eps = Math.max(1e-6, (maxZ - minZ) * 0.15)

  // 兼容 indexed 和 non-indexed geometry
  const index = geo.index
  const positions = pos.array as Float32Array
  const vertCount = pos.count

  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2)
      const za = pos.getZ(ia), zb = pos.getZ(ib), zc = pos.getZ(ic)
      const avgZ = (za + zb + zc) / 3
      if (avgZ > threshold + eps) frontIdx.push(ia, ib, ic)
      else if (avgZ < threshold - eps) backIdx.push(ia, ib, ic)
      else sideIdx.push(ia, ib, ic)
    }
  } else {
    // non-indexed：每个三角形 3 个顶点连续
    for (let i = 0; i < vertCount; i += 3) {
      const za = pos.getZ(i), zb = pos.getZ(i + 1), zc = pos.getZ(i + 2)
      const avgZ = (za + zb + zc) / 3
      if (avgZ > threshold + eps) frontIdx.push(i, i + 1, i + 2)
      else if (avgZ < threshold - eps) backIdx.push(i, i + 1, i + 2)
      else sideIdx.push(i, i + 1, i + 2)
    }
  }

  geo.clearGroups()
  const all = [
    { arr: frontIdx, matIndex: 0 },
    { arr: sideIdx, matIndex: 1 },
    { arr: backIdx, matIndex: 2 },
  ]
  let offset = 0
  for (const { arr, matIndex } of all) {
    geo.addGroup(offset, arr.length, matIndex)
    offset += arr.length
  }
  geo.setIndex([...frontIdx, ...sideIdx, ...backIdx].flat())
}

/** 从 mask 里取衣物区域的平均主色（排除极亮/极暗像素） */
function extractDominantColor(
  img: { data: Uint8ClampedArray; width: number; height: number },
  seg: SegmentInfo,
): THREE.Color | null {
  const { mask } = seg
  let rSum = 0, gSum = 0, bSum = 0, count = 0
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!mask[y * img.width + x]) continue
      const i = (y * img.width + x) * 4
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      if (lum < 0.08 || lum > 0.95) continue
      rSum += r; gSum += g; bSum += b; count++
    }
  }
  if (count < 20) return null
  return new THREE.Color(rSum / count / 255, gSum / count / 255, bSum / count / 255)
}
