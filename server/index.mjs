// ClothTwin 后端 MVP —— 零依赖 Node（无需 npm install，node:built-in 即可）
//
// 目的：把"纯前端本地 demo"先跑成"前后端分离"的最小可用后端，验证 /api 契约。
// 生产后端将替换为 RuoYi (Java) + 数据库；3D 模型生成走独立 Python 微服务（img2threejs/forge）。
//
// 运行：  node server/index.mjs          （默认端口 8787）
// 前端：  vite 已配置 /api 代理到 http://localhost:8787（见 vite.config.ts）
// 健康检查：curl http://localhost:8787/api/health

import http from 'node:http'
import { randomUUID } from 'node:crypto'

const PORT = process.env.PORT || 8787

// ---- 内存数据（仅 MVP，进程重启即清空；生产用 RuoYi + MySQL/Redis）----
const db = {
  users: new Map(),      // id -> { id, username }
  careOrders: new Map(), // id -> 洗护订单
  listings: new Map(),   // id -> 二手商品
  trades: new Map(),     // id -> 二手交易
  models: new Map(),     // id -> 3D 模型元数据
}

const tokenOf = (user) => Buffer.from(`${user.id}:${user.username}`).toString('base64url')

function send(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  })
  res.end(JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve) => {
    let buf = ''
    req.on('data', (c) => (buf += c))
    req.on('end', () => {
      try { resolve(buf ? JSON.parse(buf) : {}) } catch { resolve({}) }
    })
  })
}

function authUser(req) {
  const h = req.headers['authorization'] || ''
  if (!h.startsWith('Bearer ')) return null
  try {
    const raw = Buffer.from(h.slice(7), 'base64url').toString()
    const [id, username] = raw.split(':')
    return { id, username }
  } catch { return null }
}

const routes = {
  'GET /api/health': () => ({ ok: true, ts: Date.now() }),

  // ---- 用户 / 鉴权（生产由 RuoYi 的 Spring Security + JWT 接管）----
  'POST /api/auth/register': async (req) => {
    const { username, password } = await readBody(req)
    if (!username || !password) return [400, { error: 'username & password required' }]
    const id = randomUUID()
    db.users.set(id, { id, username })
    return [201, { token: tokenOf({ id, username }), user: { id, username } }]
  },
  'POST /api/auth/login': async (req) => {
    const { username } = await readBody(req)
    if (!username) return [400, { error: 'username required' }]
    let user = [...db.users.values()].find((u) => u.username === username)
    if (!user) { const id = randomUUID(); user = { id, username }; db.users.set(id, user) }
    return [200, { token: tokenOf(user), user }]
  },

  // ---- 洗护（赵同学负责的前端页面 Care.tsx / Orders.tsx 将消费此接口）----
  'GET /api/care/orders': (req) => {
    const u = authUser(req) || { id: 'anon' }
    const list = [...db.careOrders.values()].filter((o) => o.userId === u.id || u.id === 'anon')
    return [200, { items: list }]
  },
  'POST /api/care/orders': async (req) => {
    const u = authUser(req)
    const b = await readBody(req)
    const id = randomUUID()
    const order = { id, userId: u?.id || 'anon', item: b.item || '', service: b.service || '', status: 'pending', createdAt: Date.now() }
    db.careOrders.set(id, order)
    return [201, order]
  },

  // ---- 二手转卖（赵同学：Resale.tsx / Listing.tsx / Trades.tsx / Sell*）----
  'GET /api/resale/listings': () => [200, { items: [...db.listings.values()] }],
  'POST /api/resale/listings': async (req) => {
    const u = authUser(req)
    const b = await readBody(req)
    const id = randomUUID()
    const item = { id, sellerId: u?.id || 'anon', title: b.title || '', price: b.price ?? 0, status: 'open', createdAt: Date.now() }
    db.listings.set(id, item)
    return [201, item]
  },
  'GET /api/resale/trades': () => [200, { items: [...db.trades.values()] }],
  'POST /api/resale/trades': async (req) => {
    const u = authUser(req)
    const b = await readBody(req)
    const id = randomUUID()
    const trade = { id, buyerId: u?.id || 'anon', listingId: b.listingId || '', status: 'created', createdAt: Date.now() }
    db.trades.set(id, trade)
    return [201, trade]
  },

  // ---- 3D 模型（文同学衣服3D建模 / 我 人物建模 的产出登记；真实生成异步调 Python 3D 微服务）----
  'GET /api/models': () => [200, { items: [...db.models.values()] }],
  'POST /api/models': async (req) => {
    const b = await readBody(req)
    const id = randomUUID()
    const m = { id, name: b.name || '未命名', kind: b.kind || 'garment', status: 'queued', createdAt: Date.now() }
    db.models.set(id, m)
    return [201, m]
  },
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})
  const key = `${req.method} ${req.url?.split('?')[0]}`
  const handler = routes[key]
  if (!handler) return send(res, 404, { error: `no route: ${key}` })
  try {
    const out = await handler(req)
    const [code, body] = Array.isArray(out) ? out : [200, out]
    send(res, code, body)
  } catch (e) {
    send(res, 500, { error: String(e) })
  }
})

server.listen(PORT, () => {
  console.log(`[clothtwin-server] MVP 后端已启动: http://localhost:${PORT}  (vite 的 /api 已代理到此)`)
})
