import { useEffect, useRef, useState } from 'react'
import { ensureBackendAwake, API_BASE } from '../lib/api'

type StartupSplashProps = {
  onReady: () => void
  legacy?: boolean
  ipadMode?: boolean
}

export default function StartupSplash({ onReady, legacy, ipadMode }: StartupSplashProps) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [visible, setVisible] = useState(!reducedMotion)
  const [leaving, setLeaving] = useState(false)
  const [waking, setWaking] = useState(false)
  const [wakeMessage, setWakeMessage] = useState('')
  const finishing = useRef(false)
  const hideTimer = useRef<number | null>(null)
  const fallbackTimer = useRef<number | null>(null)

  useEffect(() => {
    if (!visible) return
    
    const init = async () => {
      if (legacy || ipadMode || !API_BASE) {
        onReady()
        finishSplash()
        return
      }

      setWaking(true)
      try {
        await ensureBackendAwake((msg) => setWakeMessage(msg))
      } catch (error) {
        setWakeMessage(error instanceof Error ? error.message : 'Erro ao conectar ao servidor')
        await new Promise(r => setTimeout(r, 3000))
      } finally {
        setWaking(false)
        onReady()
        finishSplash()
      }
    }

    init()
    fallbackTimer.current = window.setTimeout(finishSplash, 12000)

    return () => {
      if (fallbackTimer.current !== null) window.clearTimeout(fallbackTimer.current)
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current)
    }
  }, [visible, legacy, ipadMode, onReady])

  function finishSplash() {
    if (finishing.current) return
    finishing.current = true
    if (fallbackTimer.current !== null) {
      window.clearTimeout(fallbackTimer.current)
      fallbackTimer.current = null
    }
    setLeaving(true)
    hideTimer.current = window.setTimeout(() => setVisible(false), 450)
  }

  if (!visible) return null

  return (
    <div
      className={`startup-splash${leaving ? ' startup-splash--leaving' : ''}`}
      role="status"
      aria-label="Iniciando NEXA TV"
    >
      <video
        className="startup-splash-video"
        autoPlay
        muted
        playsInline
        preload="auto"
        onCanPlay={event => {
          try {
            const playback = event.currentTarget.play()
            void playback?.catch(error => {
              console.error('Não foi possível iniciar o vídeo de abertura do NEXA TV:', error)
              finishSplash()
            })
          } catch (error) {
            console.error('Não foi possível iniciar o vídeo de abertura do NEXA TV:', error)
            finishSplash()
          }
        }}
        onEnded={finishSplash}
        onError={event => {
          console.error('Falha ao carregar o vídeo de abertura do NEXA TV:', event.currentTarget.error)
          finishSplash()
        }}
      >
        <source src="./media/nexa-tv-opening.mp4" type="video/mp4" />
      </video>

      {waking && (
        <div className="startup-splash-wake" style={{
          position: 'absolute',
          bottom: '20%',
          left: '50%',
          transform: 'translateX(-50%)',
          textAlign: 'center',
          color: '#eef5fb',
          fontSize: '14px',
          fontFamily: 'system-ui, sans-serif',
          pointerEvents: 'none',
          zIndex: 10
        }}>
          <div style={{ marginBottom: '8px' }}>🔄 {wakeMessage || 'Conectando ao servidor...'}</div>
          <div style={{
            width: '120px',
            height: '4px',
            background: 'rgba(255,255,255,0.2)',
            borderRadius: '2px',
            overflow: 'hidden',
            margin: '0 auto'
          }}>
            <div style={{
              width: '100%',
              height: '100%',
              background: '#28b4ff',
              animation: 'pulse 1.5s ease-in-out infinite'
            }} />
          </div>
          <style dangerouslySetInnerHTML={{ __html: `
            @keyframes pulse {
              0%, 100% { transform: translateX(-100%); }
              50% { transform: translateX(0); }
            }
          ` }} />
        </div>
      )}
    </div>
  )
}