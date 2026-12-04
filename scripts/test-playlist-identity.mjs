import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'playlist-identity-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/playlist-identity.ts'),
  '--outDir', out, '--rootDir', path.join(root, 'src'), '--module', 'commonjs', '--target', 'es2020',
  '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { preservePlaylistItemIds } = require(path.join(out, 'lib', 'playlist-identity.js'))

test('preserva IDs de favoritos/progresso ao atualizar itens por URL', () => {
  const previous = [{ id: 'old-id', kind: 'movie', name: 'Título antigo', group: 'Filmes', url: 'https://host/movie.mp4' }]
  const refreshed = [{ id: 'new-id', kind: 'movie', name: 'Título atualizado', group: 'Filmes', url: 'https://host/movie.mp4' }]
  assert.equal(preservePlaylistItemIds(previous, refreshed)[0].id, 'old-id')
})

test('preserva IDs por metadados quando o endereço do item muda', () => {
  const previous = [{ id: 'old-id', kind: 'live', name: 'Canal', group: 'Notícias', url: 'https://old/live.ts' }]
  const refreshed = [{ id: 'new-id', kind: 'live', name: 'Canal', group: 'Notícias', url: 'https://new/live.ts' }]
  assert.equal(preservePlaylistItemIds(previous, refreshed)[0].id, 'old-id')
})

test.after(() => fs.rmSync(out, { recursive: true, force: true }))
