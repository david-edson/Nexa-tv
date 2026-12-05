import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))
const route = ['tv-lite', 'tv-ipad'].includes(process.env.NEXA_WEB_ROUTE || '')
  ? process.env.NEXA_WEB_ROUTE!
  : 'tv-legacy'
const isLite = route === 'tv-lite'
const isLegacy = route === 'tv-legacy'
const isIpad = route === 'tv-ipad'
const legacyLogo = readFileSync(path.resolve(projectRoot, 'public/icons/nexa-tv-horizontal.svg'))

const removeRemoteFontImport = {
  name: 'remove-remote-font-import-for-legacy',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.split('?')[0].endsWith('/src/styles.css')) return null
    return code.replace(/^@import[^\n]*\n/, '')
  }
}

const emitLegacyLogo: Plugin = {
  name: 'emit-legacy-logo',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'icons/nexa-tv-horizontal.svg',
      source: legacyLogo
    })
  }
}

export default defineConfig({
  root: path.resolve(projectRoot, isLite ? 'lite' : isIpad ? 'ipad' : 'legacy'),
  base: `/${route}/`,
  publicDir: false,
  plugins: [
    react(),
    removeRemoteFontImport,
    ...(isLegacy || isLite ? [legacy({ targets: ['iOS >= 9', 'Safari >= 9', 'Android >= 5', 'Chrome >= 49'] })] : []),
    emitLegacyLogo
  ],
  build: {
    outDir: path.resolve(projectRoot, `dist/${route}`),
    emptyOutDir: true,
    ...(isIpad ? { target: 'safari15', minify: 'esbuild', cssMinify: true, sourcemap: false } : {})
  }
})
