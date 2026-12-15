import { useEffect, useState } from 'react'
import { Download, AlertCircle, CheckCircle, RefreshCw } from 'lucide-react'

type UpdateInfo = {
  status: 'checking' | 'available' | 'not-available' | 'downloaded' | 'error'
  version?: string
  releaseNotes?: string
  releaseDate?: string
  error?: string
  progress?: { percent: number; transferred: number; total: number; bytesPerSecond: number }
}

export default function UpdateNotifier() {
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    if (!window.electronAPI) return

    const handleStatus = (_event: Event, info: UpdateInfo) => {
      setUpdateInfo(info)
      if (info.status === 'available') setShowDetails(true)
    }
    const handleProgress = (_event: Event, progress: UpdateInfo['progress']) => {
      setUpdateInfo(prev => prev ? { ...prev, progress } : null)
    }

    window.electronAPI.onUpdateStatus(handleStatus)
    window.electronAPI.onUpdateProgress(handleProgress)

    window.electronAPI.checkForUpdates()

    return () => {
      window.electronAPI?.onUpdateStatus(handleStatus)
      window.electronAPI?.onUpdateProgress(handleProgress)
    }
  }, [])

  const handleDownload = async () => {
    if (!window.electronAPI) return
    setDownloading(true)
    const result = await window.electronAPI.downloadUpdate()
    if (result.error) {
      setUpdateInfo(prev => prev ? { ...prev, status: 'error', error: result.error } : null)
    }
    setDownloading(false)
  }

  const handleInstall = async () => {
    if (!window.electronAPI) return
    window.electronAPI.installUpdate()
  }

  const handleCheck = async () => {
    if (!window.electronAPI) return
    setUpdateInfo({ status: 'checking' })
    const result = await window.electronAPI.checkForUpdates()
    setUpdateInfo(result)
  }

  if (!updateInfo || updateInfo.status === 'not-available' || updateInfo.status === 'checking') {
    return (
      <button
        className="update-check-btn"
        onClick={handleCheck}
        disabled={updateInfo?.status === 'checking'}
        title="Verificar atualizações"
        style={{
          position: 'fixed',
          bottom: '20px',
          right: '20px',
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
        <RefreshCw size={14} className={updateInfo?.status === 'checking' ? 'spin' : ''} />
        <span>Verificar atualização</span>
      </button>
    )
  }

  if (updateInfo.status === 'error') {
    return (
      <div className="update-toast error" style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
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
          <button onClick={handleCheck} className="btn-secondary" style={{ flex: 1 }}>
            Tentar novamente
          </button>
          <button onClick={() => setUpdateInfo(null)} className="btn-secondary" style={{ flex: 1 }}>
            Dispensar
          </button>
        </div>
      </div>
    )
  }

  if (updateInfo.status === 'available') {
    return (
      <div className="update-toast available" style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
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
          <Download size={24} style={{ color: '#28b4ff', marginTop: '2px', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <strong style={{ color: '#eef5fb' }}>Nova versão disponível</strong>
              <button onClick={() => setShowDetails(!showDetails)} style={{
                background: 'none', border: 'none', color: '#8da3b8', cursor: 'pointer', padding: '2px'
              }}>
                {showDetails ? '▲' : '▼'}
              </button>
            </div>
            <div style={{ color: '#28b4ff', fontSize: '13px', marginBottom: '8px' }}>
              v{updateInfo.version} {updateInfo.releaseDate && `· ${new Date(updateInfo.releaseDate).toLocaleDateString('pt-BR')}`}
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
              <button onClick={handleDownload} disabled={downloading} className="btn-primary" style={{ flex: 1 }}>
                {downloading ? 'Baixando...' : 'Baixar e instalar'}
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

  if (updateInfo.status === 'downloaded') {
    return (
      <div className="update-toast downloaded" style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        zIndex: 999,
        background: '#1f2a3a',
        border: '1px solid #27ae60',
        borderRadius: '12px',
        padding: '16px',
        maxWidth: '360px',
        boxShadow: '0 8px 32px rgba(0,0,0,0.3)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <CheckCircle size={24} style={{ color: '#27ae60' }} />
          <div style={{ flex: 1 }}>
            <strong style={{ color: '#eef5fb' }}>Atualização pronta</strong>
            <p style={{ color: '#8da3b8', fontSize: '12px', marginTop: '4px' }}>
              v{updateInfo.version} será instalada ao fechar o app
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
          <button onClick={handleInstall} className="btn-primary" style={{ flex: 1 }}>
            Instalar e reiniciar agora
          </button>
          <button onClick={() => setUpdateInfo(null)} className="btn-secondary" style={{ flex: 1 }}>
            Ao fechar
          </button>
        </div>
      </div>
    )
  }

  return null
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