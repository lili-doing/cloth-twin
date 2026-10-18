import type { AiProvider } from './types'
import { localProvider } from './local'

/**
 * 讯飞能力网关适配器。
 *
 * 比赛现场如果配置了网关地址，就走真实接口；没有配置则整体回落到本地规则引擎，
 * 保证离线也能完整演示。接口契约写在 docs/AI_INTEGRATION.md。
 *
 * 需要配置的环境变量（.env.local）：
 *   VITE_AI_GATEWAY=https://your-gateway.example.com
 *   VITE_AI_TOKEN=xxx
 */
const BASE = (import.meta.env.VITE_AI_GATEWAY as string | undefined)?.replace(/\/$/, '')
const TOKEN = import.meta.env.VITE_AI_TOKEN as string | undefined

export const gatewayConfigured = Boolean(BASE && TOKEN)

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${path} ${res.status}`)
  return (await res.json()) as T
}

export const gatewayProvider: AiProvider = {
  id: 'iflytek',
  label: '讯飞能力网关',

  async detectMaterial(input) {
    if (!gatewayConfigured) return localProvider.detectMaterial(input)
    try {
      return await post('/v1/material', input)
    } catch {
      return localProvider.detectMaterial(input)
    }
  },

  async quoteCare(input) {
    if (!gatewayConfigured) return localProvider.quoteCare(input)
    try {
      return await post('/v1/care/quote', input)
    } catch {
      return localProvider.quoteCare(input)
    }
  },

  async quoteResale(garment) {
    if (!gatewayConfigured) return localProvider.quoteResale(garment)
    try {
      return await post('/v1/resale/quote', { garment })
    } catch {
      return localProvider.quoteResale(garment)
    }
  },

  async suggestOutfits(input) {
    if (!gatewayConfigured) return localProvider.suggestOutfits(input)
    try {
      return await post('/v1/outfit/suggest', input)
    } catch {
      return localProvider.suggestOutfits(input)
    }
  },
}

export const ai: AiProvider = gatewayConfigured ? gatewayProvider : localProvider
export { localProvider }
export type { AiProvider }
