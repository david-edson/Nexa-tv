import { fileURLToPath } from 'node:url'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

let ipadLegacyLoader = ''

const ipadIos9Loader: Plugin = {
  name: 'ipad-ios9-explicit-loader',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      if (!isIpad) return
      const polyfills = Object.keys(bundle).find(file => file.startsWith('assets/polyfills-legacy-') && file.endsWith('.js'))
      const entry = Object.keys(bundle).find(file => file.startsWith('assets/index-legacy-') && file.endsWith('.js'))
      if (!polyfills || !entry) return

      const fail = `function(reason){var root=document.getElementById('root');if(root){root.innerHTML='';var message=document.createElement('div');message.style.cssText='padding:24px;color:#eef5fb;font:16px Arial,sans-serif';var title=document.createElement('h2');title.textContent='NEXA TV nao iniciou';var detail=document.createElement('p');detail.textContent=reason||'Feche esta aba e abra novamente. Confira tambem sua conexao.';message.appendChild(title);message.appendChild(detail);root.appendChild(message)}}`
      const loader = `<script>(function(){var probe=document.createElement('script');var ua=navigator.userAgent;var oldIOS=/iP(ad|hone|od).*OS (9|10|11)_/.test(ua);if(('noModule' in probe)&&!oldIOS)return;var fail=${fail};var poly=document.createElement('script');poly.src='/${route}/${polyfills}';poly.onerror=function(){fail('Nao foi possivel baixar os polyfills do Safari. Recarregue a pagina e confira a conexao.')};poly.onload=function(){if(!window.System){fail('Os polyfills foram baixados, mas o SystemJS nao iniciou.');return}try{window.System.import('/${route}/${entry}').catch(function(error){fail('O pacote principal do app falhou: '+(error&&error.message?error.message:String(error)))})}catch(error){fail('O Safari nao conseguiu importar o app: '+(error&&error.message?error.message:String(error)))}};document.body.appendChild(poly)})()</script>`
      ipadLegacyLoader = loader
    }
  },
  closeBundle: {
    order: 'post',
    handler() {
      if (!isIpad) return
      if (!ipadLegacyLoader) throw new Error('iOS 9 loader assets were not generated.')
      const outputDir = path.resolve(projectRoot, `dist/${route}`)
      const htmlPath = path.join(outputDir, 'index.html')
      const files = readdirSync(path.join(outputDir, 'assets'))
      const modernEntry = files.find(file => /^index-[^l][^/]*\.js$/.test(file))
      const modernCss = files.find(file => /^index-[^/]*\.css$/.test(file))
      if (!modernEntry || !modernCss) throw new Error('Modern iPad web assets were not generated.')
      const sourceHtml = readFileSync(path.resolve(projectRoot, 'ipad/index.html'), 'utf8')
      const html = sourceHtml
        .replace(/\s*<script\b[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/i, '')
        .replace(/<\/head>/i, `<link rel="stylesheet" crossorigin href="/${route}/assets/${modernCss}"></head>`)
        .replace(/<\/body>/i, `<script type="module" crossorigin src="/${route}/assets/${modernEntry}"></script>${ipadLegacyLoader}</body>`)
      mkdirSync(outputDir, { recursive: true })
      writeFileSync(htmlPath, html)
    }
  }
}

export default defineConfig({
  root: path.resolve(projectRoot, isLite ? 'lite' : isIpad ? 'ipad' : 'legacy'),
  base: `/${route}/`,
  publicDir: false,
  plugins: [
    react(),
    removeRemoteFontImport,
    ...(isLegacy || isLite || isIpad ? [legacy({ targets: ['iOS >= 9', 'Safari >= 9', 'Android >= 5', 'Chrome >= 49'] })] : []),
    emitLegacyLogo,
    ipadIos9Loader
  ],
  build: {
    outDir: path.resolve(projectRoot, `dist/${route}`),
    emptyOutDir: true,
    ...(isIpad ? { minify: 'esbuild', cssMinify: true, sourcemap: false } : {})
  }
})
