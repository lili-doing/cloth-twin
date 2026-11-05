/**
 * DOM 胶水层：把 dataURL 解码成像素缓冲，再交给纯函数分析器。
 *
 * 分析逻辑本身不碰 DOM（见 analyze.ts / body.ts），
 * 这样它能在 Node 里用合成图做回归测试，也能在 Worker 里跑。
 */

import { loadImage } from '../../lib/image'
import { fitBody, fitBodyFromImage } from './body'
import { mergeReconstructions, reconstructGarment } from './analyze'
import type {
  BodyFitInput,
  BodyFitResult,
  GarmentReconstruction,
  ReconstructOptions,
  RgbaImage,
} from './types'

export * from './types'
export { segment, silhouette, measure, classify, reconstructGarment, mergeReconstructions } from './analyze'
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
 * 衣物照片 → GarmentSpec，支持正背两张。
 *
 * 传了 backUrl 就两视各分析一次再合并（见 mergeReconstructions）；
 * 只传正面则与单图流程完全一致。
 * 上身照会先用正面图拟合人物体型：轮廓是「身体 + 衣服」，
 * 没有身体围度就没法把松量分离出来——背面照看不到全身轮廓，不参与拟合。
 */
export async function reconstructGarmentFromPhotos(
  frontUrl: string,
  backUrl: string | null | undefined,
  opts: ReconstructOptions,
): Promise<GarmentReconstruction> {
  const workWidth = opts.workWidth ?? 180
  const frontImg = await imageToRgba(frontUrl, workWidth)
  const frontOpts =
    opts.photoKind === 'worn' && opts.personHeightCm && !opts.person
      ? {
          ...opts,
          person: fitBodyFromImage(frontImg, {
            heightCm: opts.personHeightCm,
            preset: 'regular' as const,
            workWidth: opts.workWidth,
          }),
        }
      : opts

  const front = reconstructGarment(frontImg, frontOpts)
  if (!backUrl) return front

  const backImg = await imageToRgba(backUrl, workWidth)
  const back = reconstructGarment(backImg, frontOpts)
  if (!back.ok) {
    return {
      ...front,
      warnings: [...front.warnings, '背面照未能识别到衣物轮廓，本次只用正面结果'],
    }
  }
  return mergeReconstructions(front, back)
}

/** 单张照片的兼容入口 */
export async function reconstructGarmentFromPhoto(
  dataUrl: string,
  opts: ReconstructOptions,
): Promise<GarmentReconstruction> {
  return reconstructGarmentFromPhotos(dataUrl, null, opts)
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
