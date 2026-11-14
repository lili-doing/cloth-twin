import { USE_API } from './api'

/**
 * M2 灰度接线用的薄封装。
 *
 * 设计要点：VITE_USE_API=false（默认）时 remote() 直接返回 null，
 * 页面保持原来的 IndexedDB 行为，一行本地逻辑都不变；
 * 开启后即使后端不可用，也只 console.warn 并回落到本地数据，绝不白屏。
 */
export const remoteEnabled = USE_API

export async function remote<T>(fn: () => Promise<T>): Promise<T | null> {
  if (!USE_API) return null
  try {
    return await fn()
  } catch (err) {
    console.warn('[clothtwin/api] 后端不可用，回落本地数据', err)
    return null
  }
}

/** 后端 listing 的 payload 由前端 JSON.stringify 写入，这里安全还原 */
export function parsePayload<T>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}
