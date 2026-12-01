import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// O backend NEXA TV (server/index.mjs) roda em API_PORT (padrão 8787).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const apiTarget = `http://127.0.0.1:${env.API_PORT || 8787}`
  const proxy = { '/api': { target: apiTarget, changeOrigin: false } }
  return {
    plugins: [react()],
    base: './',
    server: { host: '127.0.0.1', proxy },
    // Sem isto, `npm run preview` não encontraria o backend (/api retornaria 404).
    preview: { proxy }
  }
})
