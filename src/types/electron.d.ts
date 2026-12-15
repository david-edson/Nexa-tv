interface ElectronAPI {
  checkForUpdates: () => Promise<any>
  downloadUpdate: () => Promise<any>
  installUpdate: () => Promise<void>
  onUpdateStatus: (callback: (event: Event, info: UpdateInfo) => void) => () => void
  onUpdateProgress: (callback: (event: Event, progress: UpdateInfo['progress']) => void) => () => void
  getVersion: () => Promise<string>
  getPlatform: () => Promise<string>
  minimize: () => Promise<void>
  maximize: () => Promise<void>
  close: () => Promise<void>
  openExternal: (url: string) => Promise<void>
}

interface UpdateInfo {
  status: 'checking' | 'available' | 'not-available' | 'downloaded' | 'error'
  version?: string
  releaseNotes?: string
  releaseDate?: string
  error?: string
  progress?: { percent: number; transferred: number; total: number; bytesPerSecond: number }
}

interface Window {
  electronAPI?: ElectronAPI
  Capacitor?: {
    App?: {
      getInfo: () => Promise<{ version: string; name: string; id: string; build: string }>
    }
    Filesystem?: any
    Share?: any
  }
}