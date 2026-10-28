import * as THREE from 'three'

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) }

/* ================================================================
   ClothTwin · 配饰参数化工厂
   当前实现：水洗做旧棉质棒球帽（6 片式硬顶 + 弯檐）
   ================================================================ */

interface CapOptions {
  /** 帽冠主色 */
  color?: string
  /** 刺绣/logo 色 */
  logoColor?: string
  /** 帽檐弯曲度 0=平檐, 1=深弯 */
  brimCurve?: number
  /** 是否做旧磨损 */
  distressed?: boolean
  /** 缩放，1 = 成人标准头围 */
  scale?: number
}

const DEFAULT: Required<CapOptions> = {
  color: '#8a4a56',
  logoColor: '#efe6e0',
  brimCurve: 0.45,
  distressed: true,
  scale: 1.0,
}

/** 成人标准头围 56cm → 半径 ≈ 8.9cm */
const HEAD_R = 0.089

/* ------------------------------------------------------------------
   Crown：半球 + 6 条 meridian 脊（模拟面板接缝）
   ------------------------------------------------------------------ */
function buildCrown(r: number, h: number, color: string, distressed: boolean): THREE.Mesh {
  const segs = 30        // 环向分段（6 的倍数，让接缝落在顶点上）
  const rings = 16       // 纵向分段
  const geo = new THREE.SphereGeometry(r, segs, rings, 0, Math.PI * 2, 0, Math.PI / 2)
  const pos = geo.attributes.position
  const n = pos.count

  // 帽冠轮廓：半球略微拔高，顶部压平一点。
  // 纯半球太像碗，圆锥又不像棒球帽，用幂函数比线性拉伸更接近真实版型。
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const u = clamp(y / r, 0, 1)
    const ny = h * Math.pow(u, 0.84)
    const nz = z * 0.96                        // 前后稍压扁
    pos.setXYZ(i, x, ny, nz)
  }

  // 6 条 meridian 接缝脊
  const panelAngles = [0, Math.PI / 3, 2 * Math.PI / 3, Math.PI, 4 * Math.PI / 3, 5 * Math.PI / 3]
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const y = pos.getY(i)
    const rr = Math.sqrt(x * x + z * z)
    if (rr < 0.001) continue

    const ang = Math.atan2(x, z)
    let minD = Infinity
    for (const pa of panelAngles) {
      let d = Math.abs(ang - pa)
      if (d > Math.PI) d = 2 * Math.PI - d
      if (d < minD) minD = d
    }

    const ridgeW = 0.07          // 弧度
    const ridgeH = 0.0025        // 米
    const bump = ridgeH * Math.exp(-(minD * minD) / (2 * ridgeW * ridgeW))

    const t = y / h   // 归一化高度
    if (t < 0.85) {
      const fall = smooth(1 - t / 0.85)
      pos.setXYZ(i, x + (x / rr) * bump * fall, y, z + (z / rr) * bump * fall)
    }
  }

  geo.computeVertexNormals()

  // 做旧：按顶点位置取哈希噪声 + 上下渐变。
  // 早先用 LCG 的 rand()，但 SphereGeometry 的顶点是按纬线环排列的，
  // LCG 相邻输出相关 → 整圈同值，帽子上出现一圈圈同心条纹。改成按位置哈希。
  const colors = new Float32Array(n * 3)
  const base = new THREE.Color(color)
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const t = clamp(y / h, 0, 1)
    let v = 1.0
    if (distressed) {
      const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
      v += (s - Math.floor(s) - 0.5) * 0.05   // 微噪声
      v -= smooth(t) * 0.06                   // 顶部略褪色
      v += (1 - smooth(t)) * 0.04             // 底部边缘稍深
    }
    const c = base.clone().multiplyScalar(v)
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.88,
    sheen: 0.35,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#ffffff'),
    side: THREE.DoubleSide,
  })

  return new THREE.Mesh(geo, mat)
}

/* ------------------------------------------------------------------
   Brim：扇形 disc，前缘下弯 + 侧边微翘 + 实体厚度
   零厚度的单面片侧看就是一张纸，所以上下各生成一层再封边。
   ------------------------------------------------------------------ */
function buildBrim(
  innerR: number,
  outerR: number,
  color: string,
  curve: number,
): THREE.Mesh {
  const arc = Math.PI * 0.72          // 约 130°，前向扇形
  const segR = 8
  const segA = 28
  const THICK = 0.0018                // 内缘厚度，向外缘渐薄

  const grid: { x: number; y: number; z: number; s: number; t: number; half: number }[] = []

  for (let j = 0; j <= segR; j++) {
    const t = j / segR
    const radius = lerp(innerR, outerR, t)
    for (let i = 0; i <= segA; i++) {
      const s = i / segA
      const a = -arc / 2 + s * arc   // 以 +Z 为正中

      const x = radius * Math.sin(a)
      const z = radius * Math.cos(a)

      // 下弯：越靠前、越靠外缘越低
      const front = Math.max(0, Math.cos(a))
      const drop = 0.018 * curve * front * t * t
      // 侧边微翘
      const sideCurl = 0.004 * Math.sin(a) * Math.sin(a) * t

      grid.push({ x, y: drop + sideCurl, z, s, t, half: THICK * (1 - 0.65 * t) * 0.5 })
    }
  }

  const cols = segA + 1
  const N = grid.length
  const vArr: number[] = []
  const uvArr: number[] = []

  for (const g of grid) { vArr.push(g.x, g.y + g.half, g.z); uvArr.push(g.s, g.t) }
  for (const g of grid) { vArr.push(g.x, g.y - g.half, g.z); uvArr.push(g.s, g.t) }

  const idx: number[] = []
  const quad = (a: number, b: number, c: number, d: number) => {
    // a-b 与 c-d 平行；材质是 DoubleSide，绕序错了也不会黑面
    idx.push(a, b, c, b, d, c)
  }

  // 上表面 / 下表面
  for (let j = 0; j < segR; j++) {
    for (let i = 0; i < segA; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols
      const d = c + 1
      idx.push(a, c, b, b, c, d)
      idx.push(a + N, b + N, c + N, b + N, d + N, c + N)
    }
  }

  // 封边：外弧、内弧、左右两条放射边
  for (let i = 0; i < segA; i++) {
    const outer = segR * cols + i
    quad(outer, outer + 1, outer + N, outer + N + 1)
    quad(i, i + N, i + 1, i + N + 1)
  }
  for (let j = 0; j < segR; j++) {
    const left = j * cols
    quad(left, left + cols, left + N, left + cols + N)
    const right = j * cols + segA
    quad(right, right + N, right + cols, right + cols + N)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vArr, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()

  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.88,
    sheen: 0.35,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#ffffff'),
    side: THREE.DoubleSide,
  })

  return new THREE.Mesh(geo, mat)
}

/* ------------------------------------------------------------------
   Squatcho（顶纽）
   ------------------------------------------------------------------ */
function buildButton(r: number, color: string): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.045, 12, 12),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  )
}

/* ------------------------------------------------------------------
   Eyelets：6 个金属气眼，位于两片接缝的下方
   ------------------------------------------------------------------ */
function buildEyelets(r: number): THREE.Group {
  const g = new THREE.Group()
  // 在接缝下方约 1/3 高度处
  const angles = [0, Math.PI / 3, 2 * Math.PI / 3, Math.PI, 4 * Math.PI / 3, 5 * Math.PI / 3]
  const mat = new THREE.MeshStandardMaterial({
    color: '#b8b8b8',
    metalness: 0.9,
    roughness: 0.35,
  })
  for (const a of angles) {
    const torus = new THREE.Mesh(new THREE.TorusGeometry(0.0028, 0.0007, 8, 16), mat)
    const rr = r * 0.72
    const yy = r * 0.32
    torus.position.set(rr * Math.sin(a), yy, rr * Math.cos(a))
    // 让气眼平面贴合帽面
    torus.lookAt(0, yy * 1.3, 0)
    g.add(torus)
  }
  return g
}

/* ------------------------------------------------------------------
   Sweatband（帽冠下沿的一圈竖立头带）
   没有它，半球的截断面会直接露出来，侧面看是一条生硬的横切边。
   ------------------------------------------------------------------ */
function buildSweatband(r: number, color: string): THREE.Mesh {
  const h = r * 0.14
  const geo = new THREE.CylinderGeometry(r * 0.995, r * 0.975, h, 30, 1, true)
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color).multiplyScalar(0.82),
    roughness: 0.92,
    sheen: 0.2,
    sheenRoughness: 0.9,
    side: THREE.DoubleSide,
  })
  const m = new THREE.Mesh(geo, mat)
  m.position.y = -h / 2 // 上沿正好接在帽冠赤道
  return m
}

/* ------------------------------------------------------------------
   Logo：近似刺绣块（非精确商标字形）
   正前「NY」风格 + 正后「MLB」风格，只做位置与色块轮廓
   ------------------------------------------------------------------ */
/**
 * 把平面字块贴到球面上：字宽 2.7cm 在半径 8.9cm 的帽冠上，
 * 直板放上去外沿会浮起 1mm 以上，所以逐个按 x 往下压。
 */
function wrapToCrown(g: THREE.Group, r: number, y0: number) {
  const z0 = Math.sqrt(Math.max(1e-6, r * r - y0 * y0))
  for (const child of g.children) {
    const x = child.position.x
    const y = y0 + child.position.y
    const zs = Math.sqrt(Math.max(1e-6, r * r - x * x - y * y))
    // 平移到球面 + 绕 x 转到与球面相切。
    // 只补 y 方向倾角：帽冠在 logo 高度已经后仰 25°，不转会整片浮起来。
    child.position.z += zs - z0
    child.rotation.x = -Math.atan2(y, zs)
  }
}

function buildLogoFront(logoColor: string, crownR: number, y0: number): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: logoColor, roughness: 0.7 })

  const barW = 0.0036      // 笔画宽
  const thick = 0.0028     // 刺绣厚度（埋一半在帽冠里，露出来的部分才像绣花）
  const H = 0.0088         // 半高（整字 17.6mm）
  const letterW = 0.0088   // 半宽（整字 17.6mm，方字才不会被看成 И）

  /* ---- N：左竖 + 右竖 + 左下到右上的斜笔 ---- */
  const nX = -0.0105
  for (const dx of [-letterW, letterW]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(barW, H * 2, thick), mat)
    bar.position.set(nX + dx, 0, 0)
    g.add(bar)
  }
  // 斜笔长度 = 对角线。N 的斜笔是「左上 → 右下」（\），
  // 写成「左下 → 右上」（/）就是俄文字母 И 了。
  const nDiag = new THREE.Mesh(
    new THREE.BoxGeometry(barW * 0.85, Math.hypot(letterW * 2, H * 2), thick),
    mat,
  )
  nDiag.rotation.z = Math.atan2(letterW * 2, H * 2)
  nDiag.position.set(nX, 0, 0)
  g.add(nDiag)

  /* ---- Y：两条斜臂 + 一根竖干 ---- */
  const yX = 0.0105
  const armLen = Math.hypot(letterW, H)
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(barW * 0.85, armLen, thick), mat)
    // 顶部向外：左侧臂顶向左（正角度），右侧臂顶向右（负角度）
    arm.rotation.z = -side * Math.atan2(letterW, H)
    arm.position.set(yX + (side * letterW) / 2, H / 2, 0)
    g.add(arm)
  }
  const stem = new THREE.Mesh(new THREE.BoxGeometry(barW, H, thick), mat)
  stem.position.set(yX, -H / 2, 0)
  g.add(stem)

  wrapToCrown(g, crownR, y0)
  return g
}

function buildLogoBack(logoColor: string): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: logoColor, roughness: 0.7 })
  // 后标：简单的横向矩形块（代表 MLB 横条标）
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 0.0008), mat)
  g.add(bar)
  return g
}

/* ------------------------------------------------------------------
   后调节带
   ------------------------------------------------------------------ */
function buildStrap(r: number): THREE.Group {
  const g = new THREE.Group()
  const strap = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.004, 0.0012),
    new THREE.MeshStandardMaterial({ color: '#7a3a46', roughness: 0.9 }),
  )
  strap.position.set(0, r * 0.05, -r * 0.92)
  g.add(strap)

  // 金属扣
  const buckle = new THREE.Mesh(
    new THREE.BoxGeometry(0.005, 0.005, 0.002),
    new THREE.MeshStandardMaterial({ color: '#b8b8b8', metalness: 0.9, roughness: 0.35 }),
  )
  buckle.position.set(0, r * 0.05, -r * 0.935)
  g.add(buckle)

  return g
}


/* ------------------------------------------------------------------
   主入口
   ------------------------------------------------------------------ */
export function buildCap(opts: CapOptions = {}): THREE.Group {
  const o = { ...DEFAULT, ...opts }
  const r = HEAD_R * o.scale
  const h = r * 1.12

  const group = new THREE.Group()

  // 帽冠
  const crown = buildCrown(r, h, o.color, o.distressed)
  group.add(crown)

  // 帽冠下沿的头带
  group.add(buildSweatband(r, o.color))

  // 帽檐
  const brim = buildBrim(r * 0.88, r * 1.55, o.color, o.brimCurve)
  group.add(brim)

  // 顶纽
  const btn = buildButton(r, o.color)
  btn.position.set(0, h, 0)
  group.add(btn)

  // 气眼
  group.add(buildEyelets(r))

  // 前 logo：贴在帽冠球面上，位置按 y0 算出来的实际表面 z
  const logoY = h * 0.38
  const logoZ = Math.sqrt(Math.max(1e-6, r * r - logoY * logoY)) + 0.0004
  const frontLogo = buildLogoFront(o.logoColor, r, logoY)
  frontLogo.position.set(0, logoY, logoZ)
  group.add(frontLogo)

  // 后 logo
  const backLogo = buildLogoBack(o.logoColor)
  backLogo.position.set(0, h * 0.35, -r * 0.91)
  backLogo.rotation.x = 0.12
  backLogo.rotation.y = Math.PI
  group.add(backLogo)

  // 后调节带
  group.add(buildStrap(r))

  // 做旧效果全部走帽冠的顶点色噪声。
  // 早先另外贴了几片平面圆片当破洞，实际渲染出来是浮在帽面上的浅色斑点，
  // 既不像磨损也不贴曲面，已经去掉。

  return group
}

/* ------------------------------------------------------------------
   把帽子戴到数字人头上（ClothTwin 集成用）
   ------------------------------------------------------------------ */

/** 帽冠在局部坐标下的高度，与 buildCap 里 h = r * 1.12 保持一致 */
const CROWN_H = HEAD_R * 1.12

/**
 * 帽子贴合参数：从实际头部网格量出来的包围椭球。
 *
 * 早先只用一个 headRadius 等比缩放，但头是椭球（前后比左右长 15%~20%），
 * 等比缩放的圆帽冠两侧被撑爆、前后却缩进头发里。改成三轴独立缩放。
 */
export interface HeadFit {
  /** 帽冠赤道中心（模型空间） */
  center: THREE.Vector3
  /** 左右半宽 */
  halfWidth: number
  /** 前后半长 */
  halfDepth: number
  /** 头顶最高点 */
  topY: number
}

/** 布料 + 发量余量：帽子要盖住头发，不能贴着头皮 */
const CAP_CLEARANCE = 0.009

/**
 * 帽带高度微调：实测出来的「最宽层」略低于真实佩戴位置，
 * 不抬一点帽檐会压到眼睛上。
 */
export const CAP_BAND_LIFT = 0.010

export function wearCap(cap: THREE.Group, fit: HeadFit): THREE.Group {
  const crownTop = fit.topY + CAP_CLEARANCE * 0.5 - fit.center.y
  cap.scale.set(
    (fit.halfWidth + CAP_CLEARANCE) / HEAD_R,
    Math.max(0.55, crownTop / CROWN_H),
    (fit.halfDepth + CAP_CLEARANCE) / HEAD_R,
  )
  cap.position.copy(fit.center)
  return cap
}

/**
 * 从人体网格量出头部椭球。
 *
 * 做法：先找头顶最高点，只在「头骨高度范围」内按 y 分桶，
 * 取左右最宽那一层作为帽檐所在的赤道层。分桶而不是取全体极值，
 * 是因为下颌、脖子、斜方肌都比头骨宽，直接取 max 会被它们带偏。
 */
export function measureHeadFit(
  geometry: THREE.BufferGeometry,
  H: number,
  fallback: HeadFit,
): HeadFit {
  const pos = geometry.getAttribute('position')
  if (!pos || pos.count < 64) return fallback

  let topY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    if (y > topY) topY = y
  }
  if (!Number.isFinite(topY)) return fallback

  // 头骨区间：从头顶往下 1.45 倍「赤道到头顶」的高度，约到下颌线
  const halfHead = Math.max(topY - fallback.center.y, H * 0.02)
  const lo = topY - halfHead * 1.45
  const maxX = H * 0.07          // 头半宽上限，用来剔掉肩膀和手臂

  const BINS = 12
  const binH = (topY - lo) / BINS || 1
  const halfW = new Float64Array(BINS)
  const front = new Float64Array(BINS).fill(-Infinity)
  const back = new Float64Array(BINS).fill(Infinity)
  const count = new Int32Array(BINS)

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    if (y < lo || y > topY) continue
    const x = pos.getX(i)
    if (Math.abs(x) > maxX) continue
    const b = Math.min(BINS - 1, Math.max(0, Math.floor((y - lo) / binH)))
    const ax = Math.abs(x)
    if (ax > halfW[b]) halfW[b] = ax
    const z = pos.getZ(i)
    if (z > front[b]) front[b] = z
    if (z < back[b]) back[b] = z
    count[b]++
  }

  // 取最宽的一层；前后取邻层极值。宽度必须取 max 而不是平均——
  // 帽子小一毫米就会陷进头里，宁可稍微宽松。
  let best = -1
  for (let b = 0; b < BINS; b++) {
    if (count[b] < 6) continue
    if (best < 0 || halfW[b] > halfW[best]) best = b
  }
  if (best < 0 || halfW[best] < H * 0.012) return fallback

  let w = halfW[best]
  let fz = front[best]
  let bz = back[best]
  for (let d = -1; d <= 1; d += 2) {
    const b = best + d
    if (b < 0 || b >= BINS || count[b] < 6) continue
    if (halfW[b] > w) w = halfW[b]
    if (front[b] > fz) fz = front[b]
    if (back[b] < bz) bz = back[b]
  }
  if (!Number.isFinite(fz) || !Number.isFinite(bz)) return fallback

  return {
    center: new THREE.Vector3(0, lo + (best + 0.5) * binH + CAP_BAND_LIFT, (fz + bz) / 2),
    halfWidth: w,
    halfDepth: (fz - bz) / 2,
    topY,
  }
}

/** 释放帽子整棵子树的几何与材质（材质都是 buildCap 内新建的，可安全释放） */
export function disposeCap(cap: THREE.Object3D) {
  cap.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) m.dispose()
  })
}
