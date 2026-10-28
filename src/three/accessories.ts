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

  // 蛋形修正：前高后略扁
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ny = y * (1.0 + 0.12 * (y / r))   // 越高越拉长
    const nz = z * 0.95                        // 前后稍压扁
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

    const t = y / (r * 1.12)   // 归一化高度
    if (t < 0.85) {
      const fall = smooth(1 - t / 0.85)
      pos.setXYZ(i, x + (x / rr) * bump * fall, y, z + (z / rr) * bump * fall)
    }
  }

  geo.computeVertexNormals()

  // 做旧：随机顶点色噪声 + 局部 value 偏移
  const colors = new Float32Array(n * 3)
  const base = new THREE.Color(color)
  const rand = seeded(distressed ? 42 : 0)
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i)
    const t = y / (r * 1.12)
    let v = 1.0
    if (distressed) {
      v += (rand() - 0.5) * 0.08          // 微噪声
      v -= smooth(t) * 0.06               // 顶部略褪色
      v += (1 - smooth(t)) * 0.04         // 底部边缘稍深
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
   Brim：扇形 disc，前缘下弯 + 侧边微翘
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

  const vArr: number[] = []
  const nArr: number[] = []
  const uvArr: number[] = []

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
      const y = drop + sideCurl

      vArr.push(x, y, z)
      nArr.push(0, 1, 0)
      uvArr.push(s, t)
    }
  }

  const idx: number[] = []
  const cols = segA + 1
  for (let j = 0; j < segR; j++) {
    for (let i = 0; i < segA; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols
      const d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vArr, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nArr, 3))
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
function buildLogoFront(logoColor: string): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: logoColor, roughness: 0.7 })

  const barW = 0.0026
  const thick = 0.0008

  /* ---- N：两竖 + 一斜 ---- */
  const nLeft = new THREE.Mesh(new THREE.BoxGeometry(barW, 0.016, thick), mat)
  nLeft.position.set(-0.0075, 0, 0)
  g.add(nLeft)

  const nRight = new THREE.Mesh(new THREE.BoxGeometry(barW, 0.016, thick), mat)
  nRight.position.set(-0.0045, 0, 0)
  g.add(nRight)

  // 斜笔：下端在左竖、上端在右竖，所以要往右倾（rotation.z 为负时顶向右）
  const nDiag = new THREE.Mesh(new THREE.BoxGeometry(barW * 0.8, 0.0175, thick), mat)
  nDiag.rotation.z = -0.36
  nDiag.position.set(-0.006, 0, 0)
  g.add(nDiag)

  /* ---- Y：两条斜臂 + 一根竖干 ---- */
  const yFork = 0.0055   // 分叉点高度
  const yX = 0.0062     // 整字中心

  const yArmL = new THREE.Mesh(new THREE.BoxGeometry(barW * 0.9, 0.0088, thick), mat)
  yArmL.rotation.z = 0.72   // 顶部向左
  yArmL.position.set(yX - 0.0027, yFork, 0)
  g.add(yArmL)

  const yArmR = new THREE.Mesh(new THREE.BoxGeometry(barW * 0.9, 0.0088, thick), mat)
  yArmR.rotation.z = -0.72  // 顶部向右
  yArmR.position.set(yX + 0.0027, yFork, 0)
  g.add(yArmR)

  const yStem = new THREE.Mesh(new THREE.BoxGeometry(barW, 0.0115, thick), mat)
  yStem.position.set(yX, yFork - 0.0055, 0)
  g.add(yStem)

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
   磨损破洞（distress）：用 subtractive boolean 太复杂，
   改用局部顶点色变浅 + 小圆片（粉色内衬透出）
   ------------------------------------------------------------------ */
function buildDistressPatches(r: number): THREE.Group {
  const g = new THREE.Group()
  const pink = new THREE.MeshStandardMaterial({
    color: '#e7b8c0',
    roughness: 0.92,
    side: THREE.DoubleSide,
  })

  // 前左两颗破洞
  const h1 = new THREE.Mesh(new THREE.CircleGeometry(0.004, 12), pink)
  h1.position.set(-0.025, r * 0.55, r * 0.78)
  h1.lookAt(0, r * 0.55, 0)
  g.add(h1)

  const h2 = new THREE.Mesh(new THREE.CircleGeometry(0.003, 12), pink)
  h2.position.set(-0.032, r * 0.48, r * 0.72)
  h2.lookAt(0, r * 0.48, 0)
  g.add(h2)

  // 后右大片磨损
  const h3 = new THREE.Mesh(new THREE.CircleGeometry(0.007, 16), pink)
  h3.position.set(0.03, r * 0.42, -r * 0.78)
  h3.lookAt(0, r * 0.42, 0)
  g.add(h3)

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

  // 前 logo
  const frontLogo = buildLogoFront(o.logoColor)
  frontLogo.position.set(0, h * 0.38, r * 0.91)
  frontLogo.rotation.x = -0.12
  group.add(frontLogo)

  // 后 logo
  const backLogo = buildLogoBack(o.logoColor)
  backLogo.position.set(0, h * 0.35, -r * 0.91)
  backLogo.rotation.x = 0.12
  backLogo.rotation.y = Math.PI
  group.add(backLogo)

  // 后调节带
  group.add(buildStrap(r))

  // 做旧破洞
  if (o.distressed) {
    group.add(buildDistressPatches(r))
  }

  return group
}

/* ------------------------------------------------------------------
   把帽子戴到数字人头上（ClothTwin 集成用）
   ------------------------------------------------------------------ */
export function wearCap(
  cap: THREE.Group,
  headCenter: THREE.Vector3,
  headRadius: number,
): THREE.Group {
  cap.position.copy(headCenter)
  cap.position.y += headRadius * 0.18   // 让帽檐自然落在额头位置
  const s = headRadius / HEAD_R
  cap.scale.setScalar(s)
  return cap
}

/* helper */
function seeded(s: number) {
  let state = s >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}
