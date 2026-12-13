import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'profiles-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/profiles.ts'),
  '--outDir', out, '--module', 'commonjs', '--target', 'es2020', '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { getAgeClassification, isKidAppropriate } = require(path.join(out, 'lib', 'profiles.js'))

test('interpreta somente classificações indicativas explícitas', () => {
  assert.equal(getAgeClassification('Livre'), 0)
  assert.equal(getAgeClassification('10 anos'), 10)
  assert.equal(getAgeClassification('+12'), 12)
  assert.equal(getAgeClassification('TV-14'), 14)
  assert.equal(getAgeClassification('TV-Y7-FV'), 7)
  assert.equal(getAgeClassification('14'), null)
  assert.equal(getAgeClassification('IMDb 8.5'), null)
  assert.equal(getAgeClassification(undefined), null)
})

test('modo Kids oculta ao vivo, classificação desconhecida, idade acima de 12 e conteúdo adulto', () => {
  const item = { name: 'Filme', group: 'Filmes', kind: 'movie' }
  assert.equal(isKidAppropriate({ ...item, rating: '12 anos' }), true)
  assert.equal(isKidAppropriate({ ...item, rating: '14 anos' }), false)
  assert.equal(isKidAppropriate({ ...item, rating: '12' }), false)
  assert.equal(isKidAppropriate({ ...item, rating: '8.5' }), false)
  assert.equal(isKidAppropriate({ ...item, name: 'Filme adulto', rating: '10' }), false)
  assert.equal(isKidAppropriate({ ...item, kind: 'live', rating: 'Livre' }), false)
})
