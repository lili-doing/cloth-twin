import type {
  BodyParams,
  Category,
  GarmentSpec,
  MaterialKind,
  PatternKind,
} from '../../types'

/** 照片来源：平铺 / 挂拍，或真人上身照 */
export type PhotoKind = 'flat' | 'worn'

/** 与 canvas ImageData 同构的像素缓冲，便于在 Node 里用合成图测试 */
export interface RgbaImage {
  data: Uint8ClampedArray | number[]
  width: number
  height: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * 单个参数的估计值。confidence 与 basis 是硬要求：
 * 界面会把它们原样展示，不允许只给一个数字。
 */
export interface FieldEstimate<T> {
  value: T
  confidence: number
  basis: string
}

export interface Silhouette {
  /** 每行的最左/最右前景列，-1 表示该行没有前景 */
  left: number[]
  right: number[]
  width: number[]
  /** 该行左右边界之间最长的背景空档（用于识别裤腿分叉） */
  gap: number[]
  /** 包含画面中心的背景空档宽度：裤腿之间的缝在中心，袖子与躯干之间的缝不在 */
  centerGap: number[]
  /** 包含画面中心的连续前景段长度：上衣/人体躯干宽度，用来剔除分开的手臂 */
  centerRun: number[]
  top: number
  bottom: number
  minX: number
  maxX: number
  maxWidth: number
  maxWidthRow: number
}

export interface SegmentInfo {
  mask: Uint8Array
  background: [number, number, number]
  /** 前景像素占全图比例 */
  coverage: number
  /** 前景与背景的平均色距，用于说明抠图是否可靠 */
  contrast: number
  bbox: Rect
  warnings: string[]
}

export interface GarmentMeasurements {
  bboxW: number
  bboxH: number
  aspect: number
  /** 袖尖所在行（平铺上衣的最宽处） */
  shoulderRow: number
  /** 腋下所在行：宽度回落到躯干宽度的位置 */
  underarmRow: number
  /** 躯干平铺宽度（像素） */
  torsoWidthPx: number
  /** 袖尖到袖尖的总跨度 */
  spanPx: number
  /** 单侧袖长（像素，按袖尖到腋下的二维距离） */
  sleevePx: number
  lengthPx: number
  waistPx: number
  hipPx: number
  hemPx: number
  /** 下半身存在分腿空档的行占比，0 表示完全没有 */
  gapDepth: number
  /** 下半身最大空档 / 该行宽度 */
  gapRatio: number
  pleatPeriod: number | null
}

export interface ReconstructOptions {
  photoKind: PhotoKind
  /** 当前体型：用于把成衣围度换算成松量 ease */
  body: BodyParams
  /** 用户已选的品类；worn 照片下作为强先验 */
  categoryHint?: Category
  sizeLabel?: string
  /** 用户提供的已知衣长（cm），优先级最高的比例尺来源 */
  knownLengthCm?: number
  /** worn 照片的比例尺来源：人物实际身高 */
  personHeightCm?: number
  /** worn 照片：同一次体型拟合的结果，用来把「穿着的轮廓」换算成松量 */
  person?: BodyFitResult
  /** 图片长边的工作分辨率，默认 180 */
  workWidth?: number
}

/** 正背双图：保留各视图的原始分析结果，便于界面展示差异 */
export interface GarmentViewResults {
  front: GarmentReconstruction
  back: GarmentReconstruction
}

export interface GarmentReconstruction {
  ok: boolean
  photoKind: PhotoKind
  spec: GarmentSpec
  category: FieldEstimate<Category>
  fields: Record<
    'length' | 'chest' | 'shoulder' | 'sleeve' | 'waist' | 'hip' | 'hem' | 'ease',
    FieldEstimate<number>
  >
  color: FieldEstimate<string>
  pattern: FieldEstimate<PatternKind>
  patternScale: FieldEstimate<number>
  pleats: FieldEstimate<number>
  material: FieldEstimate<MaterialKind>
  scale: { cmPerPx: number; source: string; confidence: number }
  silhouette: { width: number; height: number; aspect: number; gapDepth: number }
  warnings: string[]
  elapsedMs: number
  /** 正背双图合并时为各视图原始结果；单图分析为 undefined */
  views?: GarmentViewResults
  /** 是否真的做了两视合并；背面被判为不可信时为 false */
  merged?: boolean
}

export interface BodyFitInput {
  /** 必填：人物实际身高，作为像素→厘米的比例尺 */
  heightCm: number
  weightKg?: number
  preset?: 'slim' | 'regular' | 'athletic' | 'strong' | 'curvy' | 'plus'
  /** 用户手填的三围；填了就覆盖照片估计 */
  known?: Partial<Pick<BodyParams, 'chest' | 'waist' | 'hip' | 'shoulder'>>
  workWidth?: number
}

export interface BodyFitResult {
  ok: boolean
  params: BodyParams
  fields: Record<'height' | 'chest' | 'waist' | 'hip' | 'shoulder' | 'arm' | 'leg' | 'build', FieldEstimate<number>>
  landmarks: {
    headTop: number
    footBottom: number
    shoulderRow: number
    chestRow: number
    waistRow: number
    hipRow: number
  } | null
  scale: { cmPerPx: number; confidence: number }
  warnings: string[]
  elapsedMs: number
}
