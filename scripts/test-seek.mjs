import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'seek-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/media-seek.ts'),
  '--outDir', out, '--module', 'commonjs', '--target', 'es2020', '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { resolveSeekTarget } = require(path.join(out, 'media-seek.js'))

test.after(() => fs.rmSync(out, { recursive: true, force: true }))

function timeRanges(ranges) {
  return {
    length: ranges.length,
    start: index => ranges[index][0],
    end: index => ranges[index][1]
  }
}

test('mantém a posição dentro da duração do vídeo', () => {
  const ranges = timeRanges([])
  assert.equal(resolveSeekTarget(120, ranges, 35), 35)
  assert.equal(resolveSeekTarget(120, ranges, -10), 0)
  assert.equal(resolveSeekTarget(120, ranges, 200), 119.95)
})

test('busca dentro do trecho disponível mais próximo', () => {
  const ranges = timeRanges([[0, 40], [60, 100]])
  assert.equal(resolveSeekTarget(Infinity, ranges, 70), 70)
  assert.equal(resolveSeekTarget(Infinity, ranges, 55), 60)
})

test('não tenta buscar sem duração nem intervalo válido', () => {
  assert.equal(resolveSeekTarget(Infinity, timeRanges([]), 10), null)
  assert.equal(resolveSeekTarget(120, timeRanges([]), NaN), null)
})
