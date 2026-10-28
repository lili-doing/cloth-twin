/**
 * DOM 胶水层：把 dataURL 解码成像素缓冲，再交给纯函数分析器。
 *
 * 分析逻辑本身不碰 DOM（见 analyze.ts / body.ts），
 * 这样它能在 Node 里用合成图做回归测试，也能在 Worker 里跑。
 */

import { loadImage } from '../../lib/image'
import { fitBody, fitBodyFromImage } from './body'
import { reconstructGarment } from './analyze'
import type {
  BodyFitInput,
  BodyFitResult,
  GarmentReconstruction,
  ReconstructOptions,
  RgbaImage,
} from './types'

export * from './types'
export { segment, silhouette, measure, classify, reconstructGarment } from './analyze'
export { fitBody, fitBodyFromImage, circumferenceFromWidth } from './body'

/** 解码并按长边缩放到工作分辨率。分析只需要轮廓与色块，不需要原始像素。 */
export async function imageToRgba(dataUrl: string, workWidth = 180): Promise<RgbaImage> {
  const img = await loadImage(dataUrl)
  const scale = Math.min(1, workWidth / Math.max(1, img.width))
  const w = Math.max(16, Math.round(img.width * scale))
  const h = Math.max(16, Math.round(img.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  return { data, width: w, height: h }
}

/**
 * 衣物照片 → GarmentSpec。
 * 上身照会先用同一张图拟合人物体型：轮廓是「身体 + 衣服」，
 * 没有身体围度就没法把松量分离出来。
 */
export async function reconstructGarmentFromPhoto(
  dataUrl: string,
  opts: ReconstructOptions,
): Promise<GarmentReconstruction> {
  const img = await imageToRgba(dataUrl, opts.workWidth ?? 180)
  if (opts.photoKind === 'worn' && opts.personHeightCm) {
    const person = fitBodyFromImage(img, {
      heightCm: opts.personHeightCm,
      preset: 'regular',
      workWidth: opts.workWidth,
    })
    return reconstructGarment(img, { ...opts, person })
  }
  return reconstructGarment(img, opts)
}

export async function fitBodyFromPhoto(
  dataUrl: string,
  input: BodyFitInput,
): Promise<BodyFitResult> {
  const img = await imageToRgba(dataUrl, input.workWidth ?? 160)
  return fitBody(input, img)
}

/** 没有照片时（只填身高体重）也能得到一套 BodyParams */
export function fitBodyFromMeasurements(input: BodyFitInput): BodyFitResult {
  return fitBody(input, null)
}
