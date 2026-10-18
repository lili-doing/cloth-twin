import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5180, open: true },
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
