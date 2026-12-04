import { useEffect, useRef, useState } from 'react'

export default function StartupSplash() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [visible, setVisible] = useState(!reducedMotion)
  const [leaving, setLeaving] = useState(false)
  const finishing = useRef(false)
  const hideTimer = useRef<number | null>(null)
  const fallbackTimer = useRef<number | null>(null)

  useEffect(() => {
    if (!visible) return
    fallbackTimer.current = window.setTimeout(finishSplash, 12000)
    return () => {
      if (fallbackTimer.current !== null) window.clearTimeout(fallbackTimer.current)
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current)
    }
  }, [visible])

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
    </div>
  )
}
