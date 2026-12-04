import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'playback-progress-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/playback-progress.ts'),
  '--outDir', out, '--rootDir', path.join(root, 'src'), '--module', 'commonjs', '--target', 'es2020',
  '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { clearPlaybackProgress, getPlaybackStatus, getResumableProgress, readPlaybackProgress, savePlaybackProgress } =
  require(path.join(out, 'lib', 'playback-progress.js'))
const data = new Map()
globalThis.localStorage = {
  getItem: key => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: key => data.delete(key)
}
globalThis.window = { dispatchEvent: () => true }

test('preserva progresso entre sessões e permite retomar entre 5% e 90%', () => {
  const saved = savePlaybackProgress('movie-1', 42, 100)
  assert.deepEqual(readPlaybackProgress('movie-1'), saved)
  assert.deepEqual(JSON.parse(data.get('nexa_watch_history'))['movie-1'], {
    currentTime: 42, duration: 100, updatedAt: saved.updatedAt
  })
  assert.equal(getPlaybackStatus(saved), 'in-progress')
  assert.deepEqual(getResumableProgress(saved), saved)
})

test('lê registros antigos e os remove ao limpar o progresso', () => {
  data.set('nexa-progress-old-movie', JSON.stringify({ time: 25, duration: 100, timestamp: 10 }))
  assert.deepEqual(readPlaybackProgress('old-movie'), { time: 25, duration: 100, updatedAt: 10 })
  clearPlaybackProgress('old-movie')
  assert.equal(data.has('nexa-progress-old-movie'), false)
})

test('classifica limites de não visto, em andamento e concluído', () => {
  assert.equal(getPlaybackStatus({ time: 4, duration: 100, updatedAt: 1 }), 'unwatched')
  assert.equal(getPlaybackStatus({ time: 5, duration: 100, updatedAt: 1 }), 'in-progress')
  assert.equal(getPlaybackStatus({ time: 90, duration: 100, updatedAt: 1 }), 'in-progress')
  assert.equal(getPlaybackStatus({ time: 91, duration: 100, updatedAt: 1 }), 'completed')
  assert.equal(getResumableProgress({ time: 91, duration: 100, updatedAt: 1 }), null)
})

test('mantém o marcador de conclusão e apaga o progresso somente quando solicitado', () => {
  savePlaybackProgress('episode-1', 95, 100)
  assert.equal(getPlaybackStatus(readPlaybackProgress('episode-1')), 'completed')
  clearPlaybackProgress('episode-1')
  assert.equal(readPlaybackProgress('episode-1'), null)
})

test.after(() => fs.rmSync(out, { recursive: true, force: true }))
