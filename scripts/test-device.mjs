import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'device-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/device.ts'),
  '--outDir', out, '--rootDir', path.join(root, 'src'), '--module', 'commonjs', '--target', 'es2020', '--moduleResolution', 'node', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}')
const require = createRequire(import.meta.url)
const { shouldUseTvLayout } = require(path.join(out, 'lib', 'device.js'))

const baseDisplay = {
  userAgent: 'Mozilla/5.0 (Linux; Android 7.1.2; Tigre2 Build/NHG47L)',
  screenWidth: 1280,
  screenHeight: 720,
  viewportWidth: 720,
  viewportHeight: 405,
  devicePixelRatio: 1,
  maxTouchPoints: 0,
  hasTouchEvent: false,
  finePointer: false
}

test('identifica TV Box e Google TV pelo identificador do navegador', () => {
  assert.equal(shouldUseTvLayout({ ...baseDisplay, userAgent: 'Android TV' }), true)
  assert.equal(shouldUseTvLayout({ ...baseDisplay, userAgent: 'Google TV' }), true)
  assert.equal(shouldUseTvLayout(baseDisplay), true)
})

test('identifica TV Box Android com user-agent genérico em tela grande e paisagem', () => {
  assert.equal(shouldUseTvLayout({
    ...baseDisplay,
    userAgent: 'Mozilla/5.0 (Linux; Android 7.1.2; AOSP Build)',
    maxTouchPoints: 5,
    hasTouchEvent: true
  }), true)
})

test('não aplica o layout de TV a um celular Android em paisagem ou retrato', () => {
  const phone = {
    ...baseDisplay,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel Mobile)',
    screenWidth: 412,
    screenHeight: 915,
    devicePixelRatio: 3,
    maxTouchPoints: 5,
    hasTouchEvent: true
  }
  assert.equal(shouldUseTvLayout({ ...phone, viewportWidth: 915, viewportHeight: 412 }), false)
  assert.equal(shouldUseTvLayout({ ...phone, viewportWidth: 412, viewportHeight: 915 }), false)
})

test('não ativa layout de TV em desktop', () => {
  assert.equal(shouldUseTvLayout({
    ...baseDisplay,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    maxTouchPoints: 0
  }), false)
})
