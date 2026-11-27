import { useEffect, useMemo, useRef, useState } from 'react'
import type { TouchEvent } from 'react'
import Hls from 'hls.js'
import mpegts from 'mpegts.js'
import { X, Volume2, VolumeX, Maximize, Play, Pause, AlertCircle, SkipForward } from 'lucide-react'
import type { MediaItem, SeriesDetails, SeriesEpisode } from '../types'

type Props = {
  item: MediaItem | null
  onClose: () => void
  onNextEpisode?: () => void
  nextEpisodeLabel?: string
  seriesDetails?: SeriesDetails
  currentEpisode?: SeriesEpisode
  onSelectSeriesEpisode?: (seasonNumber: number, episodeId: string) => void
}

type Engine = 'hls' | 'mpegts' | 'native'
type Attempt = { url: string; engine: Engine }

const PROXY_PREFIX = '/api/proxy/live?url='

function unwrapProxy(url: string): string {
  if (!url.startsWith(PROXY_PREFIX)) return url
  try { return decodeURIComponent(url.slice(PROXY_PREFIX.length)) } catch { return url }
}

function detectEngine(url: string): Engine {
  const path = unwrapProxy(url).split('?')[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'hls'
  if (path.endsWith('.flv') || path.endsWith('.ts')) return 'mpegts'
  if (/\.(mp4|mkv|avi|webm|mov|m4v)$/.test(path)) return 'native'
  // Sem extensão em rota /live/ ou proxy: normalmente é MPEG-TS.
  if (/\/live\//.test(path) || url.startsWith(PROXY_PREFIX)) return 'mpegts'
  return 'native'
}

// Troca .ts <-> .m3u8 mantendo o proxy (alternativa quando o formato principal falha).
function swapLiveFormat(url: string): Attempt | null {
  const wrapped = url.startsWith(PROXY_PREFIX)
  const inner = unwrapProxy(url)
  let next: string | null = null
  let engine: Engine = 'hls'
  if (/\.ts(\?|$)/i.test(inner)) next = inner.replace(/\.ts(\?|$)/i, '.m3u8$1')
  else if (/\.m3u8(\?|$)/i.test(inner)) { next = inner.replace(/\.m3u8(\?|$)/i, '.ts$1'); engine = 'mpegts' }
  if (!next) return null
  return { url: wrapped ? PROXY_PREFIX + encodeURIComponent(next) : next, engine }
}

function buildAttempts(item: MediaItem): Attempt[] {
  const primary: Attempt = { url: item.url, engine: detectEngine(item.url) }
  if (item.kind !== 'live') return [primary]
  const attempts = [primary]
  const alt = swapLiveFormat(item.url)
  if (alt) attempts.push(alt)
  const direct = unwrapProxy(item.url)
  // Última tentativa: direto no navegador (só funciona se o provedor liberar CORS).
  if (direct !== item.url) attempts.push({ url: direct, engine: primary.engine })
  return attempts
}

export default function Player({
  item, onClose, onNextEpisode, nextEpisodeLabel, seriesDetails, currentEpisode, onSelectSeriesEpisode
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const [muted, setMuted] = useState(false)
  const [attemptIndex, setAttemptIndex] = useState(0)
  const [retryKey, setRetryKey] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const attempts = useMemo(() => (item ? buildAttempts(item) : []), [item])

  // Novo item (ou nova lista de tentativas) sempre recomeça da primeira tentativa.
  useEffect(() => { setAttemptIndex(0); setRetryKey(0) }, [attempts])

  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)

    // Listeners para mudanças de fullscreen
    const onFullscreenChange = () => {
      const fsElement = document.fullscreenElement || (document as any).webkitFullscreenElement || (document as any).mozFullScreenElement || (document as any).msFullscreenElement
      const shell = videoRef.current?.closest('.player-shell')
      const isFs = fsElement === shell
      setIsFullscreen(isFs)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('webkitfullscreenchange', onFullscreenChange)
    document.addEventListener('mozfullscreenchange', onFullscreenChange)
    document.addEventListener('MSFullscreenChange', onFullscreenChange)

    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
      document.removeEventListener('mozfullscreenchange', onFullscreenChange)
      document.removeEventListener('MSFullscreenChange', onFullscreenChange)
    }
  }, [item, onClose])

  useEffect(() => {
    const video = videoRef.current
    const attempt = attempts[attemptIndex]
    if (!video || !item || !attempt) return

    let hls: Hls | null = null
    let transport: ReturnType<typeof mpegts.createPlayer> | null = null
    let cancelled = false
    let failed = false
    const isLive = item.kind === 'live'
    const isLastAttempt = attemptIndex >= attempts.length - 1

    setError('')
    setPlaying(false)

    // Garante UMA única falha por tentativa (hls.js, mpegts.js e <video> podem reportar o mesmo erro).
    const fail = (message: string) => {
      if (cancelled || failed) return
      failed = true
      if (!isLastAttempt) setAttemptIndex(i => i + 1)
      else setError(message)
    }
    const onVideoError = () => fail('Falha ao carregar a mídia. Confira se o conteúdo está ativo no provedor e se o servidor local (porta 8787) está rodando.')
    video.addEventListener('error', onVideoError)

    try {
      if (attempt.engine === 'hls' && Hls.isSupported()) {
        let recovered = false
        hls = new Hls({
          enableWorker: true, lowLatencyMode: isLive, capLevelToPlayerSize: true,
          maxBufferLength: 30, maxMaxBufferLength: 60, maxBufferSize: 60 * 1000 * 1000, backBufferLength: 30
        })
        hls.loadSource(attempt.url)
        hls.attachMedia(video)
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls?.recoverMediaError(); return }
          fail('Não foi possível reproduzir este conteúdo. O provedor pode estar offline ou exigindo conexão exclusiva.')
        })
      } else if (attempt.engine === 'mpegts' && mpegts.isSupported()) {
        transport = mpegts.createPlayer({
          type: /\.flv(\?|$)/i.test(unwrapProxy(attempt.url)) ? 'flv' : 'mpegts',
          url: attempt.url,
          isLive
        })
        transport.attachMediaElement(video)
        transport.on(mpegts.Events.ERROR, () => fail('Falha ao carregar o canal ao vivo. Verifique se o servidor local (porta 8787) está ativo e se o canal está online.'))
        transport.load()
      } else {
        video.src = attempt.url
      }

      video.play()
        .then(() => { if (!cancelled) setPlaying(true) })
        .catch((err: unknown) => {
          if (cancelled) return
          const name = err instanceof DOMException ? err.name : ''
          if (name === 'AbortError') return // interrompido por troca de fonte: normal
          if (name === 'NotAllowedError') { setError('O navegador bloqueou a reprodução automática. Clique em Play para iniciar.'); return }
          fail('A reprodução não iniciou. Clique em Play para tentar novamente.')
        })
    } catch {
      if (!cancelled) setError('Formato de mídia não suportado neste navegador.')
    }

    return () => {
      cancelled = true
      video.removeEventListener('error', onVideoError)
      hls?.destroy()
      if (transport) {
        transport.pause()
        transport.unload()
        transport.detachMediaElement()
        transport.destroy()
      }
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [item, attempts, attemptIndex, retryKey])

  if (!item) return null

  const togglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (error) { setRetryKey(k => k + 1); setAttemptIndex(0); return }
    if (v.paused) {
      v.play().then(() => setPlaying(true)).catch(() => setError('Não foi possível iniciar a reprodução.'))
    } else {
      v.pause()
      setPlaying(false)
    }
  }

  // Double-tap detection para fullscreen em mobile
  const lastTapRef = useRef<number>(0)
  const handleTouchEnd = (e: TouchEvent) => {
    const now = Date.now()
    const DOUBLE_TAP_DELAY = 300
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
      e.preventDefault()
      fullscreen()
      lastTapRef.current = 0
    } else {
      lastTapRef.current = now
    }
  }

  // Função robusta de tela cheia que funciona em desktop e mobile (iOS/Android)
  const fullscreen = async () => {
    const video = videoRef.current
    const shell = video?.closest('.player-shell') as HTMLElement | null
    if (!video) return

    try {
      // Em iOS Safari, o vídeo tem método próprio para fullscreen nativo
      if ('webkitEnterFullscreen' in video && typeof (video as any).webkitEnterFullscreen === 'function') {
        ;(video as any).webkitEnterFullscreen()
        return
      }

      // Em Android Chrome e outros: tenta fullscreen no container (player-shell)
      // para manter controles customizados visíveis
      const target = shell || video

      if (target.requestFullscreen) {
        await target.requestFullscreen()
      } else if ((video as any).webkitRequestFullscreen) {
        await (video as any).webkitRequestFullscreen()
      } else if ((video as any).mozRequestFullScreen) {
        await (video as any).mozRequestFullScreen()
      } else if ((video as any).msRequestFullscreen) {
        await (video as any).msRequestFullscreen()
      }
    } catch (err) {
      // Fallback silencioso - alguns navegadores podem rejeitar se não for user gesture
      console.warn('Fullscreen request failed:', err)
      // Tenta fallback no video se falhou no shell
      if (shell && video.requestFullscreen && !document.fullscreenElement) {
        try { await video.requestFullscreen() } catch {}
      }
    }
  }

  // Sair do fullscreen
  const exitFullscreen = async () => {
    try {
      if (document.exitFullscreen) await document.exitFullscreen()
      else if ((document as any).webkitExitFullscreen) await (document as any).webkitExitFullscreen()
      else if ((document as any).mozCancelFullScreen) await (document as any).mozCancelFullScreen()
      else if ((document as any).msExitFullscreen) await (document as any).msExitFullscreen()
    } catch (err) {
      console.warn('Exit fullscreen failed:', err)
    }
  }

  const activeSeasonNumber = currentEpisode?.season ?? seriesDetails?.seasons[0]?.seasonNumber ?? 1
  const seasonEpisodes = seriesDetails?.episodesBySeason[String(activeSeasonNumber)] || []

  return (
    <div className="player-overlay" role="dialog" aria-modal="true">
      <div className="player-shell">
        <header className="player-top">
          <div><span className="live-dot" /> REPRODUZINDO</div>
          <strong>{item.name}</strong>

          {seriesDetails && currentEpisode && onSelectSeriesEpisode && (
            <div className="player-series-selectors">
              <select
                aria-label="Selecionar temporada" className="player-select" value={activeSeasonNumber}
                onChange={e => {
                  const nextSeason = Number(e.target.value)
                  const firstEp = seriesDetails.episodesBySeason[String(nextSeason)]?.[0]
                  if (firstEp) onSelectSeriesEpisode(nextSeason, firstEp.id)
                }}
              >
                {seriesDetails.seasons.map(s => <option key={s.seasonNumber} value={s.seasonNumber}>{s.name}</option>)}
              </select>

              <select
                aria-label="Selecionar capítulo" className="player-select" value={currentEpisode.id}
                onChange={e => onSelectSeriesEpisode(activeSeasonNumber, e.target.value)}
              >
                {seasonEpisodes.map(ep => (
                  <option key={ep.id} value={ep.id}>Ep. {String(ep.episodeNum).padStart(2, '0')} — {ep.title}</option>
                ))}
              </select>
            </div>
          )}

          {onNextEpisode && (
            <button className="secondary-btn next-ep-btn" onClick={onNextEpisode} title={nextEpisodeLabel || 'Próximo episódio'}>
              <SkipForward size={15} /> Próximo
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><X /></button>
        </header>

        <div className="video-wrap" onDoubleClick={fullscreen} onTouchEnd={handleTouchEnd}>
          <video
            ref={videoRef}
            playsInline
            controls={false}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            // Permite fullscreen nativo no iOS (webkit-playsinline=false)
            // Nota: webkit-playsinline é atributo HTML, não prop React
            // x-webkit-airplay="allow" - para AirPlay
          />
          {error && (
            <div className="player-error">
              <AlertCircle size={28} />
              <p>{error}</p>
              <small>Clique em Play para tentar novamente. Formatos como MKV/AVI podem não ser suportados pelo navegador.</small>
            </div>
          )}
          <div className="video-controls">
            <button onClick={togglePlay} className="icon-btn" aria-label={playing ? 'Pausar' : 'Reproduzir'}>
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              onClick={() => {
                if (videoRef.current) videoRef.current.muted = !videoRef.current.muted
                setMuted(m => !m)
              }}
              className="icon-btn" aria-label={muted ? 'Ativar som' : 'Silenciar'}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <button onClick={fullscreen} className="icon-btn" aria-label="Tela cheia"><Maximize /></button>
          </div>
        </div>

        <footer className="player-bottom">
          <span>{item.group}</span>
          <span>O NEXA TV reproduz fontes fornecidas pelo usuário.</span>
        </footer>
      </div>
    </div>
  )
}
