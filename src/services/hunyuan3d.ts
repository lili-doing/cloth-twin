/**
 * 腾讯混元3D 专业版 前端服务层
 *
 * 调用 vite dev middleware 代理到 ai3d.tencentcloudapi.com，
 * 后端已注入 TC3-HMAC-SHA256 签名。
 */

export type HunyuanStatus = 'WAIT' | 'RUN' | 'FAIL' | 'DONE'

export interface HunyuanSubmitResult {
  JobId: string
}

export interface Hunyuan3dFile {
  Type: 'OBJ' | 'GLB' | 'MTL' | 'OBJ_ZIP' | string
  Url: string
  PreviewImageUrl?: string
}

export interface HunyuanQueryResult {
  Status: HunyuanStatus
  ErrorCode?: string
  ErrorMessage?: string
  ResultFile3Ds?: Hunyuan3dFile[]
}

const BASE = '/api/hunyuan3d'

/** 把 data:URL 里的 base64 纯数据拿出来（去掉前缀） */
function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',')
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl
}

/**
 * 提交图生3D任务。
 * frontDataUrl：正面照片的 data:URL（必填）
 * backDataUrl：背面可选，有则作为 back 多视角
 */
export async function submitHunyuanTo3D(
  frontDataUrl: string,
  backDataUrl?: string | null,
  opts: { model?: '3.0' | '3.1'; faceCount?: number; enablePBR?: boolean } = {},
): Promise<HunyuanSubmitResult> {
  const body: Record<string, unknown> = {
    ImageBase64: stripDataUrlPrefix(frontDataUrl),
    Model: opts.model ?? '3.1',
    FaceCount: opts.faceCount ?? 200000,
    EnablePBR: opts.enablePBR ?? false,
    GenerateType: 'Normal',
  }
  if (backDataUrl) {
    body.MultiViewImages = [{ ViewType: 'back', ViewImageBase64: stripDataUrlPrefix(backDataUrl) }]
  }
  const res = await fetch(`${BASE}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`提交失败 ${res.status}: ${text}`)
  }
  const data = (await res.json()) as { Response: HunyuanSubmitResult | { Error: { Message: string } } }
  if ('JobId' in data.Response) return data.Response
  throw new Error((data.Response as { Error: { Message: string } }).Error?.Message ?? '未知错误')
}

export async function queryHunyuanJob(jobId: string): Promise<HunyuanQueryResult> {
  const res = await fetch(`${BASE}/status/${encodeURIComponent(jobId)}`)
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`查询失败 ${res.status}: ${text}`)
  }
  const data = (await res.json()) as { Response: HunyuanQueryResult | { Error: { Message: string } } }
  if ('Status' in data.Response) return data.Response
  throw new Error((data.Response as { Error: { Message: string } }).Error?.Message ?? '未知错误')
}

/**
 * 轮询直到 DONE 或 FAIL。间隔 10s，超时 15 分钟。
 * onProgress 回调状态变化和轮询次数。
 */
export async function waitHunyuanJob(
  jobId: string,
  onProgress?: (status: HunyuanStatus, pollCount: number) => void,
): Promise<HunyuanQueryResult> {
  const POLL_MS = 10_000
  const MAX_POLL = 90 // 15 min
  let count = 0
  let lastStatus: HunyuanStatus | null = null
  while (count < MAX_POLL) {
    count++
    const r = await queryHunyuanJob(jobId)
    if (r.Status !== lastStatus) {
      lastStatus = r.Status
      onProgress?.(r.Status, count)
    }
    if (r.Status === 'DONE' || r.Status === 'FAIL') return r
    await new Promise((res) => setTimeout(res, POLL_MS))
  }
  throw new Error('生成超时（15分钟未完成）')
}

/** 从结果里拿 glb 下载 URL */
export function glbUrlOf(result: HunyuanQueryResult): string | null {
  return result.ResultFile3Ds?.find((f) => f.Type.toUpperCase() === 'GLB')?.Url ?? null
}
