import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.nexatv.app',
  appName: 'NEXA TV',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
}

export default config
