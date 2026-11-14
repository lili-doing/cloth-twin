import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import crypto from 'node:crypto'

// -------------------------------------------------------------------------------- TC3 签名代理
// 在 dev 期把 /api/hunyuan3d/* 请求转发到腾讯云 ai3d.tencentcloudapi.com，
// 并注入 TC3-HMAC-SHA256 签名。密钥从 .env.local 读，不进仓库。

const HOST = 'ai3d.tencentcloudapi.com'
const VERSION = '2025-05-13'
const SERVICE = 'ai3d'

function tc3Sign(secretKey: string, date: string, service: string, stringToSign: string) {
  const kDate = crypto.createHmac('sha256', `TC3${secretKey}`).update(date).digest()
  const kService = crypto.createHmac('sha256', kDate).update(service).digest()
  const kSigning = crypto.createHmac('sha256', kService).update('tc3_request').digest()
  return crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')
}

function buildAuthHeaders(secretId: string, secretKey: string, action: string, body: string) {
  const timestamp = Math.floor(Date.now() / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const payloadHash = crypto.createHash('sha256').update(body, 'utf8').digest('hex')

  const canonicalHeaders =
    `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${action.toLowerCase()}\n`
  const signedHeaders = 'content-type;host;x-tc-action'
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`

  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${date}/${SERVICE}/tc3_request\n${crypto
    .createHash('sha256')
    .update(canonicalRequest, 'utf8')
    .digest('hex')}`

  const signature = tc3Sign(secretKey, date, SERVICE, stringToSign)

  return {
    Host: HOST,
    'Content-Type': 'application/json; charset=utf-8',
    'X-TC-Action': action,
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Version': VERSION,
    'X-TC-Region': 'ap-guangzhou',
    Authorization: `TC3-HMAC-SHA256 Credential=${secretId}/${date}/${SERVICE}/tc3_request, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }
}

function hunyuanProxy(env: NodeJS.ProcessEnv): Plugin {
  const secretId = env.TENCENT_SECRET_ID
  const secretKey = env.TENCENT_SECRET_KEY

  return {
    name: 'hunyuan3d-proxy',
    configureServer(server) {
      // configureServer middleware 优先于 server.proxy，所以这里拦截住
      // /api/hunyuan3d/* 和 /api/glb-proxy 后，剩下的 /api/* 才会被代理到后端 8787

      // ---- 混元3D API 签名代理 ----
      server.middlewares.use('/api/hunyuan3d', async (req, res) => {
        if (!secretId || !secretKey) {
          res.statusCode = 500
          res.end('TENCENT_SECRET_ID / TENCENT_SECRET_KEY 未配置')
          return
        }

        const url = req.url ?? ''
        const pathname = url.split('?')[0]
        let action: string | null = null
        let clientBody = ''
        try {
          clientBody = await new Promise<string>((resolve, reject) => {
            const chunks: Buffer[] = []
            req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
            req.on('error', reject)
          })
        } catch {
          clientBody = ''
        }

        let upstreamBody = clientBody
        const statusMatch = pathname.match(/^\/status\/(.+)$/)
        if (pathname === '/submit') {
          action = 'SubmitHunyuanTo3DProJob'
        } else if (statusMatch) {
          action = 'QueryHunyuanTo3DProJob'
          upstreamBody = JSON.stringify({ JobId: statusMatch[1] })
        } else {
          res.statusCode = 404
          res.end('not found')
          return
        }

        const headers = buildAuthHeaders(secretId, secretKey, action!, upstreamBody)

        try {
          const upstream = await fetch(`https://${HOST}/`, {
            method: 'POST',
            headers,
            body: upstreamBody,
          })
          res.statusCode = upstream.status
          const text = await upstream.text()
          res.setHeader('Content-Type', 'application/json')
          res.end(text)
        } catch (err) {
          res.statusCode = 502
          res.end(JSON.stringify({ error: (err as Error).message }))
        }
      })

      // ---- GLB 下载代理：绕过 COS CORS ----
      server.middlewares.use('/api/glb-proxy', async (req, res) => {
        const q = new URL(req.url ?? '', 'http://localhost')
        const target = q.searchParams.get('url')
        if (!target) {
          res.statusCode = 400
          res.end('缺少 url 参数')
          return
        }
        let parsed: URL
        try {
          parsed = new URL(target)
        } catch {
          res.statusCode = 400
          res.end('url 格式错误')
          return
        }
        if (!parsed.protocol.startsWith('http')) {
          res.statusCode = 400
          res.end('只允许 http/https')
          return
        }

        try {
          const upstream = await fetch(parsed.toString())
          if (!upstream.ok) {
            res.statusCode = upstream.status
            res.end(`upstream ${upstream.status}: ${upstream.statusText}`)
            return
          }
          const buf = Buffer.from(await upstream.arrayBuffer())
          res.setHeader('Content-Type', upstream.headers.get('content-type') || 'model/gltf-binary')
          res.setHeader('Content-Length', String(buf.length))
          res.end(buf)
        } catch (err) {
          res.statusCode = 502
          res.end(`代理失败: ${(err as Error).message}`)
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // VITE_API_TARGET 可把 /api 代理切到 Java 主平台(:8080) 或 Node MVP(:8787)。
  // 默认仍指 Node MVP，保证既有联调行为不变。
  const apiTarget = env.VITE_API_TARGET || 'http://localhost:8787'
  return {
    plugins: [react(), hunyuanProxy(env)],
    server: {
      port: 5180,
      open: true,
      // 前后端分离：开发时把其余 /api 代理到后端 MVP（server/index.mjs，端口 8787）
      // 生产由 RuoYi 接管，前端改指 RuoYi 地址即可
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
      },
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          // three 占了打包体积的大头，单独切出来便于缓存，也避免主包超限告警
          manualChunks: {
            three: ['three'],
            react: ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
  }
})
