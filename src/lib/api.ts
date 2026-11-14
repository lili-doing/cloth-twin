// 前端 API 客户端 —— 连接后端（开发 MVP: server/index.mjs，生产: RuoYi）。
//
// 开关：通过环境变量 VITE_USE_API 控制。默认 false 时页面仍走本地 IndexedDB(mock)，
//      保证现有 demo 不被破坏；设为 'true' 后页面改走 /api 真实后端。
// 本地联调：vite(5180) 已将 /api 代理到后端(8787)，见 vite.config.ts。

const USE_API = (import.meta as any).env?.VITE_USE_API === 'true'
const BASE = '/api'

function token(): string | null {
  return typeof localStorage !== 'undefined' ? localStorage.getItem('ct_token') : null
}

export async function apiFetch(path: string, init: RequestInit = {}) {
  if (!USE_API) throw new Error('API 未启用（VITE_USE_API != true）')
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  const t = token()
  if (t) headers.set('Authorization', `Bearer ${t}`)
  const res = await fetch(BASE + path, { ...init, headers })
  if (!res.ok) throw new Error(`${path} -> ${res.status}`)
  return res.json()
}

export const auth = {
  login: (username: string, password: string) =>
    apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  register: (username: string, password: string) =>
    apiFetch('/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) }),
}

export const care = {
  listOrders: (userId: string) => apiFetch(`/care/orders?userId=${encodeURIComponent(userId)}`),
  createOrder: (body: unknown) => apiFetch('/care/orders', { method: 'POST', body: JSON.stringify(body) }),
}

export const resale = {
  listListings: () => apiFetch('/resale/listings'),
  createListing: (body: unknown) => apiFetch('/resale/listings', { method: 'POST', body: JSON.stringify(body) }),
  listTrades: () => apiFetch('/resale/trades'),
  createTrade: (body: unknown) =>
    apiFetch('/resale/trades', { method: 'POST', body: JSON.stringify(body) }),
}

export const models = {
  list: () => apiFetch('/models'),
  create: (body: unknown) => apiFetch('/models', { method: 'POST', body: JSON.stringify(body) }),
}

export { USE_API }
