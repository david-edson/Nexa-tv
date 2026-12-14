import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const distDir = path.resolve(projectRoot, 'dist')
const androidMobileDir = path.resolve(projectRoot, 'android-mobile')
const androidMobileAssetsDir = path.resolve(androidMobileDir, 'app/src/main/assets')

console.log('[mobile-sync] Copying web assets to android-mobile...')

// Copy web assets to android-mobile/app/src/main/assets/public
fs.cpSync(distDir, path.join(androidMobileAssetsDir, 'public'), { recursive: true })

// Create capacitor.config.json for mobile
const capacitorConfig = {
  appId: 'com.nexatv.app.mobile',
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
    overrideUserAgent: 'NEXA TV Mobile'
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
  path.join(androidMobileAssetsDir, 'capacitor.config.json'),
  JSON.stringify(capacitorConfig, null, 2)
)

console.log('[mobile-sync] Mobile sync complete')