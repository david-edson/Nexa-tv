export type ApkUpdateInfo = {
  available: boolean
  currentVersion: string
  latestVersion: string
  releaseNotes?: string
  releaseDate?: string
  downloadUrl?: string
  error?: string
}

const GITHUB_REPO = 'david-edson/Nexa-tv'
const APK_PATTERNS = {
  mobile: /nexa-tv-mobile-release-.+\.apk$/i,
  tvModern: /nexa-tv-tv-modern-release-.+\.apk$/i
}

function getCurrentApkType(): 'mobile' | 'tvModern' | null {
  if (typeof window === 'undefined') return null
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('tv') || ua.includes('android') && (ua.includes('tv') || screen.width >= 1280)) {
    return 'tvModern'
  }
  return 'mobile'
}

async function fetchLatestRelease(): Promise<{
  tagName: string
  name: string
  body: string
  publishedAt: string
  assets: Array<{ name: string; browserDownloadUrl: string; size: number }>
} | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github.v3+json' }
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

export async function checkApkUpdate(currentVersion: string): Promise<ApkUpdateInfo> {
  const apkType = getCurrentApkType()
  if (!apkType) {
    return { available: false, currentVersion, latestVersion: currentVersion, error: 'Não é ambiente Android/Capacitor' }
  }

  const release = await fetchLatestRelease()
  if (!release) {
    return { available: false, currentVersion, latestVersion: currentVersion, error: 'Não foi possível verificar atualizações' }
  }

  const pattern = APK_PATTERNS[apkType]
  const asset = release.assets.find(a => pattern.test(a.name))
  if (!asset) {
    return { available: false, currentVersion, latestVersion: release.tagName.replace('v', ''), error: 'APK não encontrado no release' }
  }

  const latestVersion = release.tagName.replace('v', '')
  const isNewer = compareVersions(latestVersion, currentVersion) > 0

  return {
    available: isNewer,
    currentVersion,
    latestVersion,
    releaseNotes: release.body,
    releaseDate: release.publishedAt,
    downloadUrl: asset.browserDownloadUrl,
    error: isNewer ? undefined : 'Já está na versão mais recente'
  }
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0
    const nb = pb[i] || 0
    if (na !== nb) return na - nb
  }
  return 0
}

export async function downloadAndInstallApk(downloadUrl: string): Promise<{ success: boolean; error?: string }> {
  if (typeof window === 'undefined' || !window.Capacitor) {
    return { success: false, error: 'Não disponível no navegador' }
  }

  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')

    const fileName = downloadUrl.split('/').pop() || 'nexa-tv-update.apk'
    const response = await fetch(downloadUrl)
    if (!response.ok) throw new Error('Falha no download')
    
    const blob = await response.blob()
    const base64 = await blobToBase64(blob)

    await Filesystem.writeFile({
      path: fileName,
      data: base64,
      directory: Directory.Cache,
      recursive: true
    })

    const fileUri = await Filesystem.getUri({
      path: fileName,
      directory: Directory.Cache
    })

    await Share.share({
      title: 'NEXA TV Update',
      text: 'Nova versão do NEXA TV disponível',
      url: fileUri.uri,
      dialogTitle: 'Instalar atualização'
    })

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Erro ao instalar' }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve((reader.result as string).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

declare global {
  interface Window {
    Capacitor?: {
      App?: {
        getInfo: () => Promise<{ version: string; name: string; id: string; build: string }>
      }
      Filesystem?: any
      Share?: any
    }
  }
}