import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'spatial-navigation-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/spatial-navigation.ts'),
  '--outDir', out, '--rootDir', path.join(root, 'src'), '--module', 'commonjs', '--target', 'es2020',
  '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { nearestSpatialIndex } = require(path.join(out, 'lib', 'spatial-navigation.js'))

test('prioriza o vizinho alinhado espacialmente ao descer', () => {
  const current = { left: 0, top: 0, right: 80, bottom: 40 }
  const candidates = [
    { left: 0, top: 60, right: 80, bottom: 100 },
    { left: 130, top: 44, right: 210, bottom: 84 }
  ]
  assert.equal(nearestSpatialIndex(current, candidates, 'down'), 0)
})

test('ignora candidatos que não estão na direção pressionada', () => {
  const current = { left: 100, top: 100, right: 180, bottom: 140 }
  const candidates = [
    { left: 0, top: 100, right: 80, bottom: 140 },
    { left: 100, top: 160, right: 180, bottom: 200 }
  ]
  assert.equal(nearestSpatialIndex(current, candidates, 'down'), 1)
  assert.equal(nearestSpatialIndex(current, candidates, 'right'), null)
})

test.after(() => fs.rmSync(out, { recursive: true, force: true }))
