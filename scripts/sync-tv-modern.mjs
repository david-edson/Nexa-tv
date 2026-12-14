import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const distDir = path.resolve(projectRoot, 'dist')
const androidTvModernDir = path.resolve(projectRoot, 'android-tv-modern')
const androidTvModernAssetsDir = path.resolve(androidTvModernDir, 'app/src/main/assets')

console.log('[tv-modern-sync] Copying web assets to android-tv-modern...')

// Copy web assets to android-tv-modern/app/src/main/assets/public
fs.cpSync(distDir, path.join(androidTvModernAssetsDir, 'public'), { recursive: true })

// Create capacitor.config.json for modern TV
const capacitorConfig = {
  appId: 'com.nexatv.app.tv',
  appName: 'NEXA TV',
  webDir: 'public',
  server: {
    androidScheme: 'https'
  },
  android: {
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    initialFocus: false,
    backgroundColor: '#080b12',
    overrideUserAgent: 'NEXA TV'
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: '#080b12',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false
    },
    StatusBar: {
      style: 'dark',
      backgroundColor: '#080b12'
    },
    Keyboard: {
      resize: 'body',
      style: 'dark',
      resizeOnFullScreen: true
    }
  }
}

fs.writeFileSync(
  path.join(androidTvModernAssetsDir, 'capacitor.config.json'),
  JSON.stringify(capacitorConfig, null, 2)
)

console.log('[tv-modern-sync] Modern TV sync complete')