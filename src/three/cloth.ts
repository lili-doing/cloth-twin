import * as THREE from 'three'
import type { BodyRig } from './skeleton'
import type { MaterialKind } from '../types'

export type PhysicsMode = 'off' | 'hem' | 'full'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const STEP = 1 / 60

/**
 * 面料动态风格。物理只负责"形态表达"，不改变版型。
 *
 * - wind：风力加速度幅值
 * - rate：摆动频率倍率（真丝抖得快，皮革慢慢晃）
 * - swing：位移上限倍率（决定这件衣服"能飘多远"）
 * - damp：速度保留比例。越大越不容易停下——轻薄料会持续抖，
 *   厚重料一两下就定住，所以真丝 0.985、皮革 0.945（注意是反的：
 *   原先写成真丝阻尼低，等于把"轻飘"做成了"立刻停住"）
 * - stiff：边约束刚度（面料抗拉伸）
 */
const FABRIC_STYLE: Record<
  MaterialKind,
  { wind: number; rate: number; swing: number; damp: number; stiff: number }
> = {
  silk: { wind: 1.0, rate: 1.4, swing: 1.25, damp: 0.985, stiff: 0.5 },
  polyester: { wind: 0.85, rate: 1.15, swing: 1.0, damp: 0.978, stiff: 0.62 },
  cotton: { wind: 0.62, rate: 1.0, swing: 0.75, damp: 0.97, stiff: 0.72 },
  blend: { wind: 0.66, rate: 0.96, swing: 0.8, damp: 0.972, stiff: 0.68 },
  wool: { wind: 0.4, rate: 0.78, swing: 0.45, damp: 0.962, stiff: 0.88 },
  denim: { wind: 0.32, rate: 0.7, swing: 0.3, damp: 0.955, stiff: 0.94 },
  leather: { wind: 0.24, rate: 0.64, swing: 0.18, damp: 0.945, stiff: 1 },
}

/**
 * 基础层的动态强度系数（1 = 普通外衣的默认摆幅，0 = 完全静止）。
 *
 * 基础层是"量体生成"的贴体衣物，围度只比身体大 3~5cm。外衣那套摆幅
 * （xz 上限 7.5cm）套到它身上，布面会整体离开身体飘成一张壳——
 * 看起来不是"衣服在动"，而是"衣服不合身"。
 *
 * 所以基础层要单独收：
 * - 黑短裤：0。裤腿摆动的收益几乎为零，代价是每帧都要重算法线、
 *   而且摆出去以后裆部容易和另一条裤腿互相穿插。干脆整件不做物理，
 *   保持生成时的贴体位形。
 * - 白短袖：0.35。留一点余量呼吸感（袖口/下摆轻微起伏），
 *   但摆幅压到 2.6cm 以内，肉眼看是"棉布自然的松弛"，不是"被风吹"。
 */
export const BASE_FLUTTER: Record<string, number> = {
  shorts: 0,
  tee: 0.35,
  shirt: 0.35,
  vest: 0.3,
}

/**
 * 衣物 Verlet 布料模拟。
 *
 * 设计原则（与产品语义对齐）：
 * 1. 衣长不变——y 轴强锚定到蒙皮目标位，物理只让布料横向（x/z）摆动；
 *    不加重力，衣服不会被"拉长"或"缩上去"。
 * 2. 身体永远在衣服里面——躯干用 BodyRig 椭圆截面碰撞，腿区（y < crotchY）
 *    用左右腿骨骼本地空间的圆柱碰撞：腿摆动时骨骼矩阵跟随，布料被推出。
 * 3. 面料质感——按 MaterialKind 调整摆幅、阻尼与约束刚度。
 * 4. 动态强度可整体缩放（flutter）——基础层要静，外衣要飘，见 BASE_FLUTTER。
 *
 * 蒙皮位置用主骨骼近似：pm = (modelInv * bone.matrixWorld * boneInverse) * local，
 * 模拟在 model 本地坐标系进行（model 只绕 y 自转，方向语义稳定）。
 */
export class ClothSim {
  private posAttr: THREE.BufferAttribute
  private bones: THREE.Bone[]
  private boneInv: THREE.Matrix4[]

  /** 参与模拟的顶点（geometry 索引）与主骨骼 */
  private simIdx: number[] = []
  private mainBone: number[] = []
  private locked: boolean[] = []
  private edges: number[] = [] // [a, b, restLen] * 3，a/b 为 sim 槽位
  private tmpM = new Map<number, { m: THREE.Matrix4; inv: THREE.Matrix4 }>()
  /** 腿部碰撞用的骨骼当前 model-local 矩阵 */
  private tmpB = new Map<number, { m: THREE.Matrix4; inv: THREE.Matrix4 }>()
  private thighIdx: [number, number] = [-1, -1]
  private thighAxis: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, -1, 0),
  ]
  private thighLen: [number, number] = [1, 1]

  private style: (typeof FABRIC_STYLE)[MaterialKind]

  private pos: Float32Array
  private prev: Float32Array
  private target: Float32Array
  private acc = 0
  private time = Math.random() * 20
  private initialized = false

  constructor(
    private mesh: THREE.SkinnedMesh,
    private model: THREE.Object3D,
    private rig: BodyRig,
    private mode: PhysicsMode,
    material: MaterialKind,
    /** 动态强度缩放，1 = 默认摆幅，0.35 = 基础层那种"几乎不动" */
    private flutter = 1,
  ) {
    const geo = mesh.geometry
    this.posAttr = geo.getAttribute('position') as THREE.BufferAttribute
    this.bones = mesh.skeleton.bones
    this.boneInv = mesh.skeleton.boneInverses
    const count = this.posAttr.count
    this.pos = new Float32Array(count * 3)
    this.prev = new Float32Array(count * 3)
    this.target = new Float32Array(count * 3)
    this.style = FABRIC_STYLE[material] ?? FABRIC_STYLE.cotton

    // 腿部碰撞体：thigh 骨骼本地空间里，腿轴 = shin 的相对位置（bind 时固定）
    for (const [k, side] of ['L', 'R'].entries()) {
      const idx = this.bones.findIndex((b) => b.name === `thigh${side}`)
      this.thighIdx[k] = idx
      const thigh = idx >= 0 ? this.bones[idx] : null
      const shin = thigh?.children.find((c) => c.name === `shin${side}`)
      if (thigh && shin) {
        this.thighAxis[k] = shin.position.clone().normalize()
        this.thighLen[k] = Math.max(0.1, shin.position.length())
      }
    }
    this.selectVertices()
  }

  /** 选参与顶点：hem 只取下摆一圈（裙摆/裤脚/衣摆），full 取全部 */
  private selectVertices() {
    const geo = this.mesh.geometry
    const skinIdx = geo.getAttribute('skinIndex') as THREE.BufferAttribute
    const skinW = geo.getAttribute('skinWeight') as THREE.BufferAttribute
    const pos = this.posAttr
    const lm = this.rig.lm

    // hem 模式只模拟下摆这一圈。早先取「腰线以下全部」，
    // 髋部/裤腰都在摆动，位移上限 5cm 直接把裤腰推进白 T 里面——
    // 渲染出来就是腰胯上一片白色斑驳，以及看起来像灯笼裤的鼓包。
    // 真实的物理也如此：裤腰被腰头箍住，会动的只有垂下来的下摆。
    if (this.mode === 'hem') geo.computeBoundingBox()
    const bbox = geo.boundingBox
    const hemTop =
      this.mode === 'hem' && bbox
        ? bbox.min.y + Math.min(0.16 * (bbox.max.y - bbox.min.y), 0.2 * lm.H)
        : 0

    for (let i = 0; i < pos.count; i++) {
      if (this.mode === 'hem') {
        // 几何判据比权重判据可靠：裙子权重是常量，腰部 hips 占比不保证够高
        if (pos.getY(i) > hemTop) continue
        let best = 0
        let bestW = -1
        for (let k = 0; k < 4; k++) {
          const w = skinW.getComponent(i, k)
          if (w > bestW) {
            bestW = w
            best = skinIdx.getComponent(i, k)
          }
        }
        const name = this.bones[best]?.name ?? ''
        if (/^(upperArm|foreArm|hand)/.test(name)) continue
        this.simIdx.push(i)
        this.mainBone.push(best)
      } else {
        let best = 0
        let bestW = -1
        for (let k = 0; k < 4; k++) {
          const w = skinW.getComponent(i, k)
          if (w > bestW) {
            bestW = w
            best = skinIdx.getComponent(i, k)
          }
        }
        this.simIdx.push(i)
        this.mainBone.push(best)
      }
    }
    // 锁定带：full 模式把肩部以上和腰线以上钉住防崩边；hem 只锁摆动区的上沿
    this.locked =
      this.mode === 'full'
        ? this.simIdx.map((i) => pos.getY(i) > lm.shoulderY - 0.03 || pos.getY(i) > lm.waistY + 0.015)
        : this.simIdx.map((i) => pos.getY(i) > hemTop - 0.035)
    this.extractEdges()
  }

  /** 从三角形索引提取边约束，restLen 取 bind 位形下两点距离 */
  private extractEdges() {
    const geo = this.mesh.geometry
    const index = geo.getIndex()
    if (!index) return
    const pos = this.posAttr
    const slot = new Map<number, number>()
    this.simIdx.forEach((gi, s) => slot.set(gi, s))
    const seen = new Set<string>()

    const addEdge = (a: number, b: number) => {
      const sa = slot.get(a)
      const sb = slot.get(b)
      if (sa === undefined || sb === undefined || sa === sb) return
      const key = sa < sb ? `${sa}_${sb}` : `${sb}_${sa}`
      if (seen.has(key)) return
      seen.add(key)
      const rest = Math.hypot(
        pos.getX(a) - pos.getX(b),
        pos.getY(a) - pos.getY(b),
        pos.getZ(a) - pos.getZ(b),
      )
      if (rest < 1e-5) return
      this.edges.push(sa, sb, rest)
    }

    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t)
      const b = index.getX(t + 1)
      const c = index.getX(t + 2)
      addEdge(a, b)
      addEdge(b, c)
      addEdge(c, a)
    }
  }

  update(dt: number) {
    if (this.simIdx.length === 0) return
    this.acc = Math.min(this.acc + dt, STEP * 2)
    while (this.acc >= STEP) {
      this.acc -= STEP
      this.step()
    }
  }

  private step() {
    this.time += STEP
    this.model.updateMatrixWorld(true)
    const modelInv = this.model.matrixWorld.clone().invert()

    // 参与顶点主骨骼的 model-local 蒙皮矩阵及其逆
    this.tmpM.clear()
    for (const bIdx of this.mainBone) {
      if (this.tmpM.has(bIdx)) continue
      const bone = this.bones[bIdx]
      if (!bone) return
      const m = new THREE.Matrix4()
        .multiplyMatrices(modelInv, bone.matrixWorld)
        .multiply(this.boneInv[bIdx])
      this.tmpM.set(bIdx, { m, inv: m.clone().invert() })
    }

    // 腿部碰撞矩阵：B = modelInv * bone.matrixWorld（骨骼当前 model-local 位形）
    this.tmpB.clear()
    const lm = this.rig.lm
    for (const idx of this.thighIdx) {
      if (idx < 0) continue
      const bone = this.bones[idx]
      if (!bone) continue
      const b = new THREE.Matrix4().multiplyMatrices(modelInv, bone.matrixWorld)
      this.tmpB.set(idx, { m: b, inv: b.clone().invert() })
    }

    const pos = this.posAttr
    const arr = pos.array as Float32Array
    const full = this.mode === 'full'
    // flutter 越小 → 风更弱、回中更硬、位移上限更低，三条一起收才是"不飘"，
    // 只压风会把摆幅换成"慢慢飘过去不回来"的漂移。
    const fl = clamp(this.flutter, 0, 1)
    // 面料自身的摆幅与频率也要进物理：只改阻尼和刚度的话，真丝和皮革的
    // 位移上限都是同一个 5cm、抖的是同一组正弦，看起来就是"所有衣服一样飘"。
    const swing = this.style.swing
    const rate = this.style.rate
    const windAmp = (full ? this.style.wind : this.style.wind * 0.5) * fl * swing
    const wx =
      (Math.sin(this.time * 1.15 * rate) * 0.6 + Math.sin(this.time * 2.31 * rate + 1.7) * 0.4) *
      windAmp
    const wz = Math.cos(this.time * 0.92 * rate + 0.5) * 0.5 * windAmp
    const damping = this.style.damp
    const springXZ = (full ? 0.05 : 0.1) / Math.max(0.3, fl)
    // y 强锚定：衣长由版型决定，物理不允许改变长度
    const springY = 0.45
    const maxOffXZ = (full ? 0.075 : 0.05) * fl * swing
    const maxOffY = 0.022
    // 朝身体方向的位移要单独收紧。
    //
    // xz 上限是"离体"和"贴体"两个方向共用的。布料生成时已经落在身体表面
    // 外 4mm（FABRIC_CLEARANCE），所以往里只留 1.5mm 的数值抖动余量：
    // 物理永远不能把布面推进身体里，也就不会出现"身体跑到衣服外边"。
    const maxInXZ = 0.0015

    for (let s = 0; s < this.simIdx.length; s++) {
      const gi = this.simIdx[s]
      const { m } = this.tmpM.get(this.mainBone[s])!
      const lx = arr[gi * 3]
      const ly = arr[gi * 3 + 1]
      const lz = arr[gi * 3 + 2]
      // 蒙皮目标位（model 本地）
      const e = m.elements
      const tx = e[0] * lx + e[4] * ly + e[8] * lz + e[12]
      const ty = e[1] * lx + e[5] * ly + e[9] * lz + e[13]
      const tz = e[2] * lx + e[6] * ly + e[10] * lz + e[14]

      const i3 = gi * 3
      if (!this.initialized) {
        this.pos[i3] = tx
        this.pos[i3 + 1] = ty
        this.pos[i3 + 2] = tz
        this.prev[i3] = tx
        this.prev[i3 + 1] = ty
        this.prev[i3 + 2] = tz
      }
      this.target[i3] = tx
      this.target[i3 + 1] = ty
      this.target[i3 + 2] = tz
    }
    this.initialized = true

    // Verlet 积分（锁定顶点直接跟随目标；无重力，y 由强锚定维持）
    for (let s = 0; s < this.simIdx.length; s++) {
      const gi = this.simIdx[s]
      const i3 = gi * 3
      if (this.locked[s]) {
        this.pos[i3] = this.target[i3]
        this.pos[i3 + 1] = this.target[i3 + 1]
        this.pos[i3 + 2] = this.target[i3 + 2]
        this.prev[i3] = this.pos[i3]
        this.prev[i3 + 1] = this.pos[i3 + 1]
        this.prev[i3 + 2] = this.pos[i3 + 2]
        continue
      }
      const vx = (this.pos[i3] - this.prev[i3]) * damping
      const vy = (this.pos[i3 + 1] - this.prev[i3 + 1]) * damping
      const vz = (this.pos[i3 + 2] - this.prev[i3 + 2]) * damping
      this.prev[i3] = this.pos[i3]
      this.prev[i3 + 1] = this.pos[i3 + 1]
      this.prev[i3 + 2] = this.pos[i3 + 2]
      this.pos[i3] += vx + wx * STEP * STEP
      this.pos[i3 + 1] += vy
      this.pos[i3 + 2] += vz + wz * STEP * STEP
      // 锚定弹簧：xz 弱（允许飘动），y 强（衣长不变）
      this.pos[i3] += (this.target[i3] - this.pos[i3]) * springXZ
      this.pos[i3 + 1] += (this.target[i3 + 1] - this.pos[i3 + 1]) * springY
      this.pos[i3 + 2] += (this.target[i3 + 2] - this.pos[i3 + 2]) * springXZ
    }

    // 边约束：保持面料不被过度拉伸，full 模式是主要形状保持力
    const iterations = full ? 2 : 1
    const stiff = this.style.stiff * (full ? 0.9 : 0.35) * (1 + (1 - fl) * 0.3)
    for (let it = 0; it < iterations; it++) {
      for (let e = 0; e < this.edges.length; e += 3) {
        const ia = this.simIdx[this.edges[e]] * 3
        const ib = this.simIdx[this.edges[e + 1]] * 3
        const rest = this.edges[e + 2]
        const la = this.locked[this.edges[e]]
        const lb = this.locked[this.edges[e + 1]]
        if (la && lb) continue
        let dx = this.pos[ib] - this.pos[ia]
        let dy = this.pos[ib + 1] - this.pos[ia + 1]
        let dz = this.pos[ib + 2] - this.pos[ia + 2]
        const d = Math.hypot(dx, dy, dz)
        if (d < 1e-6) continue
        const corr = ((d - rest) / d) * stiff
        dx *= corr
        dy *= corr
        dz *= corr
        if (!la) {
          const f = lb ? 1 : 0.5
          this.pos[ia] += dx * f
          this.pos[ia + 1] += dy * f
          this.pos[ia + 2] += dz * f
        }
        if (!lb) {
          const f = la ? 1 : 0.5
          this.pos[ib] -= dx * f
          this.pos[ib + 1] -= dy * f
          this.pos[ib + 2] -= dz * f
        }
      }
    }

    // 位移上限（分轴：y 收得紧，xz 允许摆）+ 解析碰撞 + 地面
    for (let s = 0; s < this.simIdx.length; s++) {
      if (this.locked[s]) continue
      const i3 = this.simIdx[s] * 3
      // xz 偏移上限
      let dx = this.pos[i3] - this.target[i3]
      let dz = this.pos[i3 + 2] - this.target[i3 + 2]
      const offXZ = Math.hypot(dx, dz)
      if (offXZ > maxOffXZ) {
        const k = maxOffXZ / offXZ
        this.pos[i3] = this.target[i3] + dx * k
        this.pos[i3 + 2] = this.target[i3 + 2] + dz * k
      }
      // y 偏移上限：衣长不允许被物理改变
      const offY = this.pos[i3 + 1] - this.target[i3 + 1]
      if (Math.abs(offY) > maxOffY) {
        this.pos[i3 + 1] = this.target[i3 + 1] + Math.sign(offY) * maxOffY
      }
      // 朝身体方向的位移要单独收紧。
      //
      // xz 上限是"离体"和"贴体"两个方向共用的，但版型给的松量只有 2cm
      // （基础层 ease 0.8 + 面料 0.4 + 层间外扩 0.8），外衣满摆幅 7.5cm
      // 往里一摆就穿过身体了——实测白T在臀部 y=91~97cm 有 15mm 的穿模。
      // 布料可以往外飘，但往里只能贴住版型位置，所以内摆单独限到 3mm。
      const rIn = Math.hypot(this.target[i3], this.target[i3 + 2])
      if (rIn > 1e-4) {
        const ux = this.target[i3] / rIn
        const uz = this.target[i3 + 2] / rIn
        const radial =
          (this.pos[i3] - this.target[i3]) * ux + (this.pos[i3 + 2] - this.target[i3 + 2]) * uz
        if (radial < -maxInXZ) {
          const corr = -maxInXZ - radial
          this.pos[i3] += ux * corr
          this.pos[i3 + 2] += uz * corr
        }
      }
      this.resolveBody(i3, lm)
      if (this.pos[i3 + 1] < 0.015) this.pos[i3 + 1] = 0.015
    }

    // 写回 geometry：pos_local = Minv * pm
    for (let s = 0; s < this.simIdx.length; s++) {
      const gi = this.simIdx[s]
      const { inv } = this.tmpM.get(this.mainBone[s])!
      const e = inv.elements
      const px = this.pos[gi * 3]
      const py = this.pos[gi * 3 + 1]
      const pz = this.pos[gi * 3 + 2]
      arr[gi * 3] = e[0] * px + e[4] * py + e[8] * pz + e[12]
      arr[gi * 3 + 1] = e[1] * px + e[5] * py + e[9] * pz + e[13]
      arr[gi * 3 + 2] = e[2] * px + e[6] * py + e[10] * pz + e[14]
    }
    pos.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  /**
   * 身体碰撞：身体永远在衣服里面。
   * - 躯干（y > crotchY）：直接查 BodyRig 的【实测】按角度截面，半径不够就沿
   *   半径方向推到表面外 12mm。不能用椭圆近似——臀部、髋骨比同周长椭圆凸出
   *   1~2cm，椭圆兜不住，布料贴着椭圆走就会陷进臀肉里。
   * - 腿区（y <= crotchY）：左右腿各一根圆柱，在 thigh 骨骼本地空间求解——
   *   骨骼本地系随走路摆动，圆柱天然跟随腿部动作
   * 两侧腿都检测，修正穿透更深的一侧。
   */
  private resolveBody(i3: number, lm: BodyRig['lm']) {
    const y = this.pos[i3 + 1]
    // 分界用【真实裆点】而不是髋关节高度。髋关节在 92.8cm，真实裆点在 84.55cm，
    // 差 8cm——这一段身体还是一整块（臀、髋），不是两条独立的腿。
    // 原先按髋关节分界，白 T 的下摆（88.4cm，真实裆点上方 4cm）也被当成腿区，
    // 交给两根"半径 11.5cm"的通用大腿圆柱去碰撞；圆柱比真实大腿（7.7cm）粗 3.8cm，
    // 下摆整圈被撑到直径 43cm，渲染出来就是胯上一块白色横台。
    if (y > lm.perineumY) {
      this.pushOutRadial(i3, clamp(y, lm.perineumY, lm.neckY))
      return
    }
    if (y < lm.perineumY - 0.45) return

    const H = lm.H
    const build = this.rig.params.build
    const thighR = 0.058 * H * (1 + build * 0.14)
    const kneeR = 0.036 * H
    const ankleR = 0.03 * H
    let bestDepth = 0
    let fixX = 0
    let fixZ = 0

    // 裆点上下这一小段（两腿刚分开）仍按整块兜一遍：
    // 两根大腿圆柱在正后方只到 -13cm，且 x=0 处落在两柱的空隙里，
    // 布料被吹进去就会在两腿之间露出肉。
    if (y > lm.perineumY - 0.03) this.pushOutRadial(i3, lm.perineumY)

    for (let k = 0; k < 2; k++) {
      const idx = this.thighIdx[k]
      const entry = this.tmpB.get(idx)
      if (!entry) continue
      // model-local → thigh 骨骼本地
      const e = entry.inv.elements
      const px = this.pos[i3]
      const py = this.pos[i3 + 1]
      const pz = this.pos[i3 + 2]
      const lx = e[0] * px + e[4] * py + e[8] * pz + e[12]
      const ly = e[1] * px + e[5] * py + e[9] * pz + e[13]
      const lz = e[2] * px + e[6] * py + e[10] * pz + e[14]
      const axis = this.thighAxis[k]
      const t = clamp(lx * axis.x + ly * axis.y + lz * axis.z, 0, this.thighLen[k] * 1.35)
      // 轴上最近点
      const cx = axis.x * t
      const cy = axis.y * t
      const cz = axis.z * t
      // 半径随腿形收窄：髋 → 膝 → 踝
      const tn = t / this.thighLen[k]
      const r =
        (tn <= 1 ? thighR + (kneeR - thighR) * tn : kneeR + (ankleR - kneeR) * (tn - 1) / 0.35) +
        0.015
      let ox = lx - cx
      let oy = ly - cy
      let oz = lz - cz
      const d = Math.hypot(ox, oy, oz)
      if (d >= r) continue
      const depth = 1 - d / r
      if (depth <= bestDepth) continue
      bestDepth = depth
      // 推到圆柱表面（骨骼本地），再变换回 model 本地
      const s = r / (d || 1e-6)
      ox *= s
      oy *= s
      oz *= s
      const nx = cx + ox
      const ny = cy + oy
      const nz = cz + oz
      const me = entry.m.elements
      const fx = me[0] * nx + me[4] * ny + me[8] * nz + me[12]
      const fy = me[1] * nx + me[5] * ny + me[9] * nz + me[13]
      const fz = me[2] * nx + me[6] * ny + me[10] * nz + me[14]
      fixX = fx - this.pos[i3]
      fixZ = fz - this.pos[i3 + 2]
      // 碰撞不改变 y（衣长语义），只横向推
      void fy
    }
    if (bestDepth > 0) {
      this.pos[i3] += fixX
      this.pos[i3 + 2] += fixZ
    }
  }

  /**
   * 按【实测】的按角度截面把点推到身体表面外 12mm。
   *
   * 不能用椭圆近似：臀部、髋骨比同周长椭圆凸出 1~2cm，乳房也一样，
   * 椭圆兜不住——布料贴着椭圆走就陷进肉里。
   * 半径按点自身的方位角取，所以点被推开后仍落在同一个方向上。
   */
  private pushOutRadial(i3: number, y: number) {
    const px = this.pos[i3]
    const pz = this.pos[i3 + 2]
    const rr = Math.hypot(px, pz)
    if (rr < 1e-5) return
    const need = this.rig.radiusAtTheta(y, Math.atan2(px, pz)) + 0.012
    if (rr >= need) return
    this.pos[i3] = (px / rr) * need
    this.pos[i3 + 2] = (pz / rr) * need
  }

  dispose() {
    // 位置与法线随 geometry 一起由 viewer 释放，这里无需额外清理
  }
}
