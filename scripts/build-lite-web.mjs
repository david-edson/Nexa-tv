import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const requestedRoute = process.argv[2]
const routes = requestedRoute ? [requestedRoute] : ['tv-legacy', 'tv-lite']
if (routes.some(route => route !== 'tv-legacy' && route !== 'tv-lite')) {
  throw new Error('Rota inválida para o build leve.')
}

for (const route of routes) {
  const output = path.join(root, 'dist', route)
  rmSync(output, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })
  copyFileSync(path.join(root, 'lite', 'index.html'), path.join(output, 'index.html'))
  console.log(`Versão leve publicada em ${path.join(output, 'index.html')}`)
}
