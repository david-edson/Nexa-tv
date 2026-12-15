import { useEffect, useState } from 'react'
import { AlertCircle, RefreshCw, Smartphone, Tv } from 'lucide-react'
import { checkApkUpdate, downloadAndInstallApk, type ApkUpdateInfo } from '../lib/apk-update'

type ApkType = 'mobile' | 'tvModern'

export default function ApkUpdateNotifier() {
  const [updateInfo, setUpdateInfo] = useState<ApkUpdateInfo | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('2.0.0')

  useEffect(() => {
    if (typeof window !== 'undefined' && window.Capacitor?.App?.getInfo) {
      window.Capacitor.App.getInfo().then((info: any) => {
        setCurrentVersion(info.version || '2.0.0')
      })
    }
  }, [])

  const apkType = getApkType()
  const ApkIcon = apkType === 'mobile' ? Smartphone : Tv
  const apkLabel = apkType === 'mobile' ? 'Mobile' : 'TV Modern'

  useEffect(() => {
    if (typeof window === 'undefined') return
    checkUpdate()
    const interval = setInterval(checkUpdate, 4 * 60 * 60 * 1000)
    return () => clearInterval(interval)
  }, [])

  async function checkUpdate() {
    try {
      const info = await checkApkUpdate(currentVersion)
      setUpdateInfo(info)
      if (info.available) setShowDetails(true)
    } catch (err) {
      console.error('[ApkUpdate] Check failed:', err)
    }
  }

  async function handleDownloadAndInstall() {
    if (!updateInfo?.downloadUrl) return
    setDownloading(true)
    setInstalling(true)
    
    try {
      const result = await downloadAndInstallApk(updateInfo.downloadUrl)
      if (result.success) {
        setUpdateInfo(prev => prev ? { ...prev, available: false } : null)
      } else {
        setUpdateInfo(prev => prev ? { ...prev, error: result.error } : null)
      }
    } catch (err) {
      setUpdateInfo(prev => prev ? { ...prev, error: err instanceof Error ? err.message : 'Erro desconhecido' } : null)
    } finally {
      setDownloading(false)
      setInstalling(false)
    }
  }

  if (!updateInfo || !updateInfo.available) {
    return (
      <button
        className="update-check-btn"
        onClick={checkUpdate}
        disabled={downloading || installing}
        title="Verificar atualização do APK"
        style={{
          position: 'fixed',
          bottom: '20px',
          left: '20px',
          zIndex: 999,
          padding: '8px 12px',
          background: 'rgba(40, 180, 255, 0.1)',
          border: '1px solid #28b4ff',
          borderRadius: '8px',
          color: '#28b4ff',
          fontSize: '12px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          backdropFilter: 'blur(8px)'
        }}
      >
        <RefreshCw size={14} className={downloading ? 'spin' : ''} />
        <span>Verificar atualização {apkLabel}</span>
      </button>
    )
  }

  if (updateInfo.error && !updateInfo.available) {
    return (
      <div className="update-toast error" style={{
        position: 'fixed',
        bottom: '20px',
        left: '20px',
        zIndex: 999,
        background: '#1f2a3a',
        border: '1px solid #e74c3c',
        borderRadius: '12px',
        padding: '16px',
        maxWidth: '360px',
        boxShadow: '0 8px 32px rgba(0,0,0,0.3)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <AlertCircle size={20} style={{ color: '#e74c3c' }} />
          <strong style={{ color: '#eef5fb' }}>Erro na atualização</strong>
        </div>
        <p style={{ color: '#8da3b8', fontSize: '13px', marginBottom: '12px' }}>{updateInfo.error}</p>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={checkUpdate} className="btn-secondary" style={{ flex: 1 }}>
            Tentar novamente
          </button>
          <button onClick={() => setUpdateInfo(null)} className="btn-secondary" style={{ flex: 1 }}>
            Dispensar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="update-toast available" style={{
      position: 'fixed',
      bottom: '20px',
      left: '20px',
      zIndex: 999,
      background: '#1f2a3a',
      border: '1px solid #28b4ff',
      borderRadius: '12px',
      padding: '16px',
      maxWidth: '380px',
      boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
      animation: 'slideIn 0.3s ease-out'
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
        <ApkIcon size={24} style={{ color: '#28b4ff', marginTop: '2px', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <strong style={{ color: '#eef5fb' }}>Nova versão {apkLabel} disponível</strong>
            <button onClick={() => setShowDetails(!showDetails)} style={{
              background: 'none', border: 'none', color: '#8da3b8', cursor: 'pointer', padding: '2px'
            }}>
              {showDetails ? '▲' : '▼'}
            </button>
          </div>
          <div style={{ color: '#28b4ff', fontSize: '13px', marginBottom: '8px' }}>
            v{updateInfo.currentVersion} → v{updateInfo.latestVersion}
            {updateInfo.releaseDate && ` · ${new Date(updateInfo.releaseDate).toLocaleDateString('pt-BR')}`}
          </div>
          {showDetails && updateInfo.releaseNotes && (
            <div style={{ 
              color: '#8da3b8', 
              fontSize: '12px', 
              lineHeight: 1.5,
              marginBottom: '12px',
              padding: '8px',
              background: '#0d1320',
              borderRadius: '6px',
              whiteSpace: 'pre-wrap',
              maxHeight: '120px',
              overflow: 'auto'
            }}>
              {updateInfo.releaseNotes}
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button 
              onClick={handleDownloadAndInstall} 
              disabled={downloading || installing} 
              className="btn-primary" 
              style={{ flex: 1 }}
            >
              {installing ? 'Instalando...' : downloading ? 'Baixando...' : 'Baixar e instalar'}
            </button>
            <button onClick={() => setUpdateInfo(null)} className="btn-secondary" style={{ flex: 1 }}>
              Depois
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function getApkType(): ApkType {
  if (typeof window === 'undefined') return 'mobile'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('tv') || (ua.includes('android') && screen.width >= 1280)) {
    return 'tvModern'
  }
  return 'mobile'
}

const style = document.createElement('style')
style.textContent = `
  @keyframes slideIn {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .spin { animation: spin 1s linear infinite; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .btn-primary {
    background: #28b4ff; color: #080b12; border: none; padding: 10px 16px; border-radius: 8px;
    font-weight: 600; cursor: pointer; transition: background 0.2s;
  }
  .btn-primary:hover:not(:disabled) { background: #1ea8e8; }
  .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
  .btn-secondary {
    background: #1f2a3a; color: #eef5fb; border: 1px solid #2a3f52; padding: 10px 16px; border-radius: 8px;
    font-weight: 500; cursor: pointer; transition: background 0.2s;
  }
  .btn-secondary:hover { background: #2a3f52; }
`
document.head.appendChild(style)