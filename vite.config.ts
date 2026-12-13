import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'

// O backend NEXA TV (server/index.mjs) roda em API_PORT (padrão 8787).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const apiTarget = `http://127.0.0.1:${env.API_PORT || 8787}`
  const proxy = { '/api': { target: apiTarget, changeOrigin: false } }
  const androidLegacy = env.NEXA_ANDROID_LEGACY === 'true'
  return {
    plugins: [
      react(),
      ...(androidLegacy ? [
        {
          name: 'android-legacy-entry',
          transformIndexHtml: {
            order: 'pre' as const,
            handler(html: string) {
              return html.replace('/src/main.tsx', '/src/legacy-main.tsx')
            }
          }
        },
        legacy({ targets: ['Android >= 5', 'Chrome >= 49'] })
      ] : [])
    ],
    base: './',
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { proxy },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-hls': ['hls.js'],
            'vendor-mpegts': ['mpegts.js'],
            'vendor-react': ['react', 'react-dom'],
            'vendor-lucide': ['lucide-react'],
            'vendor-capacitor': ['@capacitor/core', '@capacitor/app']
          }
        }
      },
      chunkSizeWarningLimit: 600
    }
  }
})
