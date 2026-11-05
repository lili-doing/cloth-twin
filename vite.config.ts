import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    open: true,
    // 前后端分离：开发时把 /api 代理到后端 MVP（server/index.mjs，端口 8787）
    // 生产由 RuoYi 接管，前端改指 RuoYi 地址即可
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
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
})
