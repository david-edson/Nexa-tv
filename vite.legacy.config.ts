import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))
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
  root: path.resolve(projectRoot, 'legacy'),
  base: '/tv-legacy/',
  publicDir: false,
  plugins: [
    react(),
    removeRemoteFontImport,
    legacy({ targets: ['iOS >= 9', 'Safari >= 9', 'Android >= 5', 'Chrome >= 49'] }),
    emitLegacyLogo
  ],
  build: {
    outDir: path.resolve(projectRoot, 'dist/tv-legacy'),
    emptyOutDir: true
  }
})
