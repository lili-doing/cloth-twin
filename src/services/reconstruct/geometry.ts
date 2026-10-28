/**
 * 共用的截面几何。放在单独文件里是为了避免 analyze.ts 与 body.ts 互相 import。
 *
 * 单张正面照只能量到「左右宽」，前后径必须假设。躯干截面近似椭圆，
 * depthRatio = 前后径 / 左右径，人体躯干约 0.68–0.78。
 */

/** 正面宽度 → 椭圆周长。Ramanujan 第二近似，与 skeleton.ts 的 ellipseFromCircumference 互逆。 */
export function circumferenceFromWidth(frontWidthCm: number, depthRatio = 0.74): number {
  const a = frontWidthCm / 2
  const b = a * depthRatio
  const h = Math.pow((a - b) / (a + b), 2)
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
}
