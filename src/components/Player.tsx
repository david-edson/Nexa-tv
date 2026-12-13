import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TouchEvent, CSSProperties, RefObject, MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from 'react'
import type Hls from 'hls.js'
import type mpegts from 'mpegts.js'
import { resolveSeekTarget } from '../lib/media-seek'
import {
  clearPlaybackProgress,
  getResumableProgress,
  readPlaybackProgress,
  savePlaybackProgress,
  type PlaybackProgress
} from '../lib/playback-progress'
import {
  X, Volume2, VolumeX, Maximize, Minimize, Play, Pause, SkipForward, SkipBack,
  Settings, Cast, Lock, Unlock, Subtitles, Menu,
  ChevronLeft, Loader2, AlertCircle, RotateCcw, Zap,
  FastForward, Rewind, Volume1, Minimize2,
  Layers, Square, Music, Check, LoaderCircle
} from 'lucide-react'
import type { MediaItem, SeriesDetails, SeriesEpisode } from '../types'

type Engine = 'hls' | 'mpegts' | 'native'
type Attempt = { url: string; engine: Engine }

const PROXY_PATH = '/api/proxy/live'

// ============================================================
// Tipos e Interfaces
// ============================================================

interface QualityOption {
  label: string
  height: number
  level?: number
}

interface SubtitleTrack {
  id: string
  label: string
  language: string
  src: string
  default?: boolean
  kind: 'subtitles' | 'captions'
}

interface AudioTrack {
  id: string
  label: string
  language: string
  default?: boolean
}

type VideoFit = 'cover' | 'contain' | 'fill'

interface SubtitleStyle {
  fontSize: number
  color: string
  backgroundColor: string
  outlineColor: string
  outlineWidth: number
  fontFamily: string
  position: 'bottom' | 'top' | 'center'
}

interface PlayerProps {
  item: MediaItem | null
  onClose: () => void
  tvMode?: boolean
  onNextItem?: () => void
  nextItemLabel?: string
  seriesDetails?: SeriesDetails
  currentEpisode?: SeriesEpisode
  onSelectSeriesEpisode?: (seasonNumber: number, episodeId: string) => void
  onPreviousItem?: () => void
  previousItemLabel?: string
}

const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontSize: 18,
  color: '#ffffff',
  backgroundColor: 'rgba(0, 0, 0, 0.6)',
  outlineColor: '#000000',
  outlineWidth: 2,
  fontFamily: 'DM Sans, system-ui, sans-serif',
  position: 'bottom'
}

const QUALITY_LABELS: Record<number, string> = {
  360: '360p',
  480: '480p',
  720: '720p HD',
  1080: '1080p Full HD',
  1440: '1440p 2K',
  2160: '2160p 4K'
}

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

// ============================================================
// Utilitários
// ============================================================

function unwrapProxy(url: string): string {
  try {
    const parsed = new URL(url, window.location.href)
    if (!parsed.pathname.endsWith(PROXY_PATH)) return url
    return parsed.searchParams.get('url') || url
  } catch {
    return url
  }
}

function isImageSource(url: string): boolean {
  try {
    const source = unwrapProxy(url)
    const pathname = new URL(source, window.location.href).pathname.toLowerCase()
    return /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/.test(pathname)
  } catch {
    return /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:\?|$)/i.test(unwrapProxy(url))
  }
}

function isProxyUrl(url: string): boolean {
  try {
    return new URL(url, window.location.href).pathname.endsWith(PROXY_PATH)
  } catch {
    return false
  }
}

function replaceProxySource(proxyUrl: string, sourceUrl: string): string {
  const parsed = new URL(proxyUrl, window.location.href)
  parsed.searchParams.set('url', sourceUrl)
  return proxyUrl.startsWith('/') ? `${parsed.pathname}${parsed.search}` : parsed.toString()
}

function detectEngine(url: string): Engine {
  if (new URL(url, window.location.href).searchParams.get('transcode') === '1') return 'mpegts'
  const path = unwrapProxy(url).split('?')[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'hls'
  if (path.endsWith('.flv') || path.endsWith('.ts')) return 'mpegts'
  if (/\.(mp4|mkv|avi|webm|mov|m4v)$/.test(path)) return 'native'
  if (/\/live\//.test(path) || isProxyUrl(url)) return 'mpegts'
  return 'native'
}

function swapLiveFormat(url: string): Attempt | null {
  const wrapped = isProxyUrl(url)
  const inner = unwrapProxy(url)
  let next: string | null = null
  let engine: Engine = 'hls'
  if (/\.ts(\?|$)/i.test(inner)) next = inner.replace(/\.ts(\?|$)/i, '.m3u8$1')
  else if (/\.m3u8(\?|$)/i.test(inner)) { next = inner.replace(/\.m3u8(\?|$)/i, '.ts$1'); engine = 'mpegts' }
  if (!next) return null
  return { url: wrapped ? replaceProxySource(url, next) : next, engine }
}

function buildAttempts(item: MediaItem): Attempt[] {
  const primary: Attempt = { url: item.url, engine: detectEngine(item.url) }
  const attempts = [primary]
  if (item.kind === 'live') {
    const alt = swapLiveFormat(item.url)
    if (alt) attempts.push(alt)
    const direct = unwrapProxy(item.url)
    if (direct !== item.url) attempts.push({ url: direct, engine: primary.engine })
  }
  const sourcePath = unwrapProxy(item.url).split('?')[0].toLowerCase()
  if (!/\.m3u8?$/.test(sourcePath)) {
    try {
      const converted = new URL(item.url, window.location.href)
      if (converted.pathname.startsWith('/api/media/') || converted.pathname === PROXY_PATH) {
        converted.searchParams.set('transcode', '1')
        attempts.push({ url: item.url.startsWith('/') ? `${converted.pathname}${converted.search}` : converted.toString(), engine: 'native' })
      }
    } catch { /* URLs externas sem proxy seguem no motor nativo. */ }
  }
  return attempts
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}` : `${m}:${s.toString().padStart(2, '0')}`
}

function formatTimeRemaining(current: number, duration: number): string {
  const remaining = duration - current
  if (!isFinite(remaining) || remaining <= 0) return '-0:00'
  return `-${formatTime(remaining)}`
}

function parseSRT(content: string): Array<{ start: number; end: number; text: string }> {
  const cues: Array<{ start: number; end: number; text: string }> = []
  const blocks = content.replace(/\r/g, '').split(/\n\s*\n/)
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (lines.length < 2) continue
    const timeLine = lines.find(l => l.includes('-->'))
    if (!timeLine) continue
    const [startStr, endStr] = timeLine.split('-->').map(s => s.trim())
    const parseTimestamp = (t: string) => {
      const [time, ms] = t.split(',')
      const [h, m, s] = time.split(':').map(Number)
      return h * 3600 + m * 60 + s + Number(ms || 0) / 1000
    }
    const text = lines.slice(lines.indexOf(timeLine) + 1).join('\n').trim()
    if (text) cues.push({ start: parseTimestamp(startStr), end: parseTimestamp(endStr), text })
  }
  return cues
}

function parseWebVTT(content: string): Array<{ start: number; end: number; text: string }> {
  const cues: Array<{ start: number; end: number; text: string }> = []
  const lines = content.replace(/\r/g, '').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim()
    if (line.includes('-->')) {
      const [startStr, endStr] = line.split('-->').map(s => s.trim().split(' ')[0])
      const parseTimestamp = (t: string) => {
        const parts = t.split(':')
        const h = parts.length === 3 ? Number(parts[0]) : 0
        const m = parts.length === 3 ? Number(parts[1]) : Number(parts[0])
        const [s, ms] = (parts.length === 3 ? parts[2] : parts[1]).split('.')
        return h * 3600 + m * 60 + Number(s) + Number(ms || 0) / 1000
      }
      i++
      let text = ''
      while (i < lines.length && lines[i].trim()) {
        text += (text ? '\n' : '') + lines[i].trim()
        i++
      }
      if (text) cues.push({ start: parseTimestamp(startStr), end: parseTimestamp(endStr), text })
    }
    i++
  }
  return cues
}

function loadSubtitleTrack(src: string): Promise<Array<{ start: number; end: number; text: string }>> {
  return fetch(src)
    .then(r => r.text())
    .then(text => {
      if (text.trim().startsWith('WEBVTT')) return parseWebVTT(text)
      return parseSRT(text)
    })
    .catch(() => [])
}

// ============================================================
// Hook: Atalhos de Teclado
// ============================================================

function useKeyboardShortcuts(
  state: {
    tvMode: boolean
    playing: boolean
    muted: boolean
    volume: number
    playbackRate: number
    isFullscreen: boolean
    showControls: boolean
    currentTime: number
    duration: number
  },
  actions: {
    togglePlay: () => void
    toggleMute: () => void
    setVolume: (v: number) => void
    changeRate: (delta: number) => void
    seek: (seconds: number) => void
    toggleFullscreen: () => void
    togglePiP: () => void
    toggleControls: () => void
    nextEpisode: () => void
    prevEpisode: () => void
    revealControls: () => void
    seekFromDpad: (direction: -1 | 1) => void
  }
) {
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const key = ({
        19: 'ArrowUp',
        20: 'ArrowDown',
        21: 'ArrowLeft',
        22: 'ArrowRight',
        37: 'ArrowLeft',
        38: 'ArrowUp',
        39: 'ArrowRight',
        40: 'ArrowDown',
        23: 'DpadCenter',
        4: 'Escape'
      } as Record<number, string>)[e.keyCode] || e.key

      if (state.tvMode) {
        if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
          actions.revealControls()
          if (target?.getAttribute('role') === 'slider' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
            e.preventDefault()
            actions.seekFromDpad(key === 'ArrowLeft' ? -1 : 1)
          }
          return
        }
        if (e.keyCode === 23 || key === 'DpadCenter' || key === 'Select' || key === 'OK') {
          e.preventDefault()
          actions.revealControls()
          const focused = document.activeElement as HTMLElement | null
          if (focused && focused !== document.body && focused.closest('.player-shell')) focused.click()
          else actions.togglePlay()
          return
        }
      }

      switch (key) {
        case ' ':
        case 'k':
          e.preventDefault()
          actions.togglePlay()
          break
        case 'm':
          e.preventDefault()
          actions.toggleMute()
          break
        case 'ArrowUp':
          e.preventDefault()
          actions.setVolume(Math.min(1, state.volume + 0.1))
          break
        case 'ArrowDown':
          e.preventDefault()
          actions.setVolume(Math.max(0, state.volume - 0.1))
          break
        case 'ArrowRight':
          e.preventDefault()
          actions.seek(e.shiftKey ? 60 : 10)
          break
        case 'ArrowLeft':
          e.preventDefault()
          actions.seek(e.shiftKey ? -60 : -10)
          break
        case 'f':
        case 'F':
          e.preventDefault()
          actions.toggleFullscreen()
          break
        case 'p':
        case 'P':
          e.preventDefault()
          actions.togglePiP()
          break
        case '>':
        case '.':
          e.preventDefault()
          actions.changeRate(0.25)
          break
        case '<':
        case ',':
          e.preventDefault()
          actions.changeRate(-0.25)
          break
        case '0':
          e.preventDefault()
          actions.seek(-state.currentTime)
          break
        case 'n':
        case 'N':
          actions.nextEpisode()
          break
        case 'b':
        case 'B':
          actions.prevEpisode()
          break
        case 'Escape':
          if (state.isFullscreen) {
            e.preventDefault()
            actions.toggleFullscreen()
          } else {
            actions.toggleControls()
          }
          break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [state, actions])
}

// ============================================================
// Componente: SubtitleRenderer
// ============================================================

function SubtitleRenderer({ cues, currentTime, style, videoHeight, videoWidth, position }: {
  cues: Array<{ start: number; end: number; text: string }>
  currentTime: number
  style: SubtitleStyle
  videoHeight: number
  videoWidth: number
  position: 'bottom' | 'top' | 'center'
}) {
  const activeCue = cues.find(c => currentTime >= c.start && currentTime <= c.end)
  if (!activeCue) return null

  const scale = Math.min(videoWidth / 1920, videoHeight / 1080, 1)
  const fontSize = Math.max(14, Math.min(32, style.fontSize * scale))
  const outlineWidth = Math.max(0, Math.min(4, style.outlineWidth * scale))

  const containerStyle: CSSProperties = {
    position: 'absolute',
    left: '50%',
    transform: position === 'center' ? 'translate(-50%, -50%)' : 'translateX(-50%)',
    ...(position === 'top'
      ? { top: '3%' }
      : position === 'center'
        ? { top: '50%' }
        : { bottom: '3%' }),
    pointerEvents: 'none',
    zIndex: 20,
    maxWidth: '90%',
    textAlign: 'center'
  }

  const textStyle: CSSProperties = {
    fontSize: `${fontSize}px`,
    fontFamily: style.fontFamily,
    fontWeight: 500,
    color: style.color,
    backgroundColor: style.backgroundColor,
    padding: '6px 14px',
    borderRadius: '6px',
    lineHeight: 1.4,
    textShadow: outlineWidth > 0
      ? `${outlineWidth}px ${outlineWidth}px 0 ${style.outlineColor}, ` +
        `${-outlineWidth}px ${outlineWidth}px 0 ${style.outlineColor}, ` +
        `${outlineWidth}px ${-outlineWidth}px 0 ${style.outlineColor}, ` +
        `${-outlineWidth}px ${-outlineWidth}px 0 ${style.outlineColor}`
      : '0 2px 8px rgba(0,0,0,0.8)',
    boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word'
  }

  return (
    <div style={containerStyle} role="region" aria-live="polite" aria-label="Legendas">
      <div style={textStyle}>{activeCue.text}</div>
    </div>
  )
}

// ============================================================
// Componente: SettingsPanel
// ============================================================

interface SettingsPanelProps {
  isOpen: boolean
  onClose: () => void
  qualityOptions: QualityOption[]
  currentQuality: QualityOption | 'auto'
  onQualityChange: (q: QualityOption | 'auto') => void
  playbackRate: number
  onPlaybackRateChange: (rate: number) => void
  subtitleTracks: SubtitleTrack[]
  selectedSubtitle: SubtitleTrack | null
  onSubtitleChange: (track: SubtitleTrack | null) => void
  subtitleStyle: SubtitleStyle
  onSubtitleStyleChange: (style: Partial<SubtitleStyle>) => void
  audioTracks: AudioTrack[]
  selectedAudio: AudioTrack | null
  onAudioChange: (track: AudioTrack | null) => void
  videoRef: RefObject<HTMLVideoElement | null>
  videoFit: VideoFit
  onVideoFitChange: (fit: VideoFit) => void
}

function SettingsPanel({
  isOpen, onClose,
  qualityOptions, currentQuality, onQualityChange,
  playbackRate, onPlaybackRateChange,
  subtitleTracks, selectedSubtitle, onSubtitleChange,
  subtitleStyle, onSubtitleStyleChange,
  audioTracks, selectedAudio, onAudioChange, videoFit, onVideoFitChange
}: SettingsPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: Event) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('touchstart', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <>
      <div className="settings-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="settings-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="Configurações de reprodução">
        <div className="settings-header">
          <h3>Configurações</h3>
          <button className="settings-close" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </div>

        <div className="settings-content">
          <div className="settings-section">
            <div className="settings-section-title">
              <Maximize size={16} /> Tamanho da tela
            </div>
            <div className="settings-options">
              {([
                ['cover', 'Preencher tela'],
                ['contain', 'Mostrar vídeo inteiro'],
                ['fill', 'Esticar para caber']
              ] as const).map(([fit, label]) => (
                <label key={fit} className={`quality-option ${videoFit === fit ? 'active' : ''}`} onClick={() => onVideoFitChange(fit)}>
                  <span>{label}</span>
                  {videoFit === fit && <Check size={16} />}
                </label>
              ))}
            </div>
          </div>

          {/* Qualidade */}
          <div className="settings-section">
            <div className="settings-section-title">
              <Zap size={16} /> Qualidade de vídeo
            </div>
            <div className="settings-options">
              <label className={`quality-option ${currentQuality === 'auto' ? 'active' : ''}`} onClick={() => onQualityChange('auto')}>
                <span>Automática</span>
                {currentQuality === 'auto' && <Check size={16} />}
              </label>
              {qualityOptions.map(q => (
                <label key={q.height} className={`quality-option ${currentQuality !== 'auto' && currentQuality.height === q.height ? 'active' : ''}`} onClick={() => onQualityChange(q)}>
                  <span>{q.label}</span>
                  {currentQuality !== 'auto' && currentQuality.height === q.height && <Check size={16} />}
                </label>
              ))}
            </div>
          </div>

          {/* Velocidade */}
          <div className="settings-section">
            <div className="settings-section-title">
              <FastForward size={16} /> Velocidade
            </div>
            <div className="settings-options speed-options">
              {PLAYBACK_RATES.map(rate => (
                <label key={rate} className={`speed-option ${playbackRate === rate ? 'active' : ''}`} onClick={() => onPlaybackRateChange(rate)}>
                  <span>{rate}x</span>
                  {playbackRate === rate && <Check size={16} />}
                </label>
              ))}
            </div>
          </div>

          {/* Legendas */}
          <div className="settings-section">
            <div className="settings-section-title">
              <Subtitles size={16} /> Legendas
            </div>
            <div className="settings-options">
              <label className={`subtitle-option ${!selectedSubtitle ? 'active' : ''}`} onClick={() => onSubtitleChange(null)}>
                <span>Desativadas</span>
                {!selectedSubtitle && <Check size={16} />}
              </label>
              {subtitleTracks.map(track => (
                <label key={track.id} className={`subtitle-option ${selectedSubtitle?.id === track.id ? 'active' : ''}`} onClick={() => onSubtitleChange(track)}>
                  <span>{track.label} {track.language && `(${track.language})`}</span>
                  {selectedSubtitle?.id === track.id && <Check size={16} />}
                </label>
              ))}
            </div>

            {selectedSubtitle && (
              <div className="subtitle-style-panel">
                <div className="style-row">
                  <label>Tamanho: {subtitleStyle.fontSize}px</label>
                  <input type="range" min="12" max="32" value={subtitleStyle.fontSize} onChange={e => onSubtitleStyleChange({ fontSize: Number(e.target.value) })} />
                </div>
                <div className="style-row">
                  <label>Cor</label>
                  <input type="color" value={subtitleStyle.color} onChange={e => onSubtitleStyleChange({ color: e.target.value })} />
                </div>
                <div className="style-row">
                  <label>Fundo</label>
                  <input type="color" value={subtitleStyle.backgroundColor} onChange={e => onSubtitleStyleChange({ backgroundColor: e.target.value })} />
                </div>
                <div className="style-row">
                  <label>Contorno: {subtitleStyle.outlineWidth}px</label>
                  <input type="range" min="0" max="4" value={subtitleStyle.outlineWidth} onChange={e => onSubtitleStyleChange({ outlineWidth: Number(e.target.value) })} />
                </div>
                <div className="style-row">
                  <label>Cor do contorno</label>
                  <input type="color" value={subtitleStyle.outlineColor} onChange={e => onSubtitleStyleChange({ outlineColor: e.target.value })} />
                </div>
                <div className="style-row">
                  <label>Posição</label>
                  <select value={subtitleStyle.position} onChange={e => onSubtitleStyleChange({ position: e.target.value as SubtitleStyle['position'] })}>
                    <option value="bottom">Inferior</option>
                    <option value="top">Superior</option>
                    <option value="center">Centralizado</option>
                  </select>
                </div>
                <button className="reset-style-btn" onClick={() => onSubtitleStyleChange(DEFAULT_SUBTITLE_STYLE)}>
                  <RotateCcw size={14} /> Restaurar padrão
                </button>
              </div>
            )}
          </div>

          {/* Áudio */}
          <div className="settings-section">
            <div className="settings-section-title">
              <Music size={16} /> Áudio
            </div>
            <div className="settings-options">
              {audioTracks.map(track => (
                <label key={track.id} className={`audio-option ${selectedAudio?.id === track.id ? 'active' : ''}`} onClick={() => onAudioChange(track)}>
                  <span>{track.label} {track.language && `(${track.language})`}</span>
                  {selectedAudio?.id === track.id && <Check size={16} />}
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

// ============================================================
// Componente Principal: Player
// ============================================================

export default function Player({
  item, onClose, tvMode = false, onNextItem, nextItemLabel,
  seriesDetails, currentEpisode, onSelectSeriesEpisode, onPreviousItem, previousItemLabel
}: PlayerProps) {
  // Refs
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const playerShellRef = useRef<HTMLDivElement>(null)
  const progressBarRef = useRef<HTMLDivElement>(null)
  const hoverTimeRef = useRef<number | null>(null)
  const ignoreProgressClickUntilRef = useRef(0)
  const settingsButtonRef = useRef<HTMLButtonElement>(null)
  const subtitleCuesRef = useRef<Array<{ start: number; end: number; text: string }>>([])

  // Estado
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [muted, setMuted] = useState(false)
  const [volume, setVolumeState] = useState(1)
  const [attemptIndex, setAttemptIndex] = useState(0)
  const [retryKey, setRetryKey] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [videoFit, setVideoFit] = useState<VideoFit>(() => {
    try {
      const saved = localStorage.getItem('nexa-tv-video-fit')
      return saved === 'contain' || saved === 'fill' ? saved : 'cover'
    } catch { return 'cover' }
  })
  const [isPiP, setIsPiP] = useState(false)
  const [showControls, setShowControls] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [locked, setLocked] = useState(false)
  const [quality, setQuality] = useState<QualityOption | 'auto'>('auto')
  const [qualities, setQualities] = useState<QualityOption[]>([])
  const [playbackRate, setPlaybackRate] = useState(1)
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([])
  const [selectedSubtitle, setSelectedSubtitle] = useState<SubtitleTrack | null>(null)
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE)
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([])
  const [selectedAudio, setSelectedAudio] = useState<AudioTrack | null>(null)
  const [loading, setLoading] = useState(true)
  const [buffered, setBuffered] = useState<TimeRanges | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [hoverPosition, setHoverPosition] = useState<number | null>(null)
  const [isSeeking, setIsSeeking] = useState(false)
  const [showCastMenu, setShowCastMenu] = useState(false)
  const [resumeProgress, setResumeProgress] = useState<PlaybackProgress | null>(null)
  const [progressError, setProgressError] = useState('')
  const resumeProgressRef = useRef<PlaybackProgress | null>(null)
  const lastProgressSaveAtRef = useRef(0)
  const seekPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => {
    if (seekPreviewTimerRef.current) clearTimeout(seekPreviewTimerRef.current)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
  }, [])

  // Attempts
  const attempts = useMemo(() => (item ? buildAttempts(item) : []), [item])

  const saveProgress = useCallback((time: number, total: number, force = false) => {
    if (!item || item.kind === 'live' || resumeProgressRef.current || !Number.isFinite(time) || !Number.isFinite(total) || total <= 0 ||
      (!force && Date.now() - lastProgressSaveAtRef.current < 5000)) return
    try {
      savePlaybackProgress(item.id, time, total)
      lastProgressSaveAtRef.current = Date.now()
      setProgressError('')
    } catch (error) {
      console.error('Não foi possível salvar o progresso da reprodução:', error)
      setProgressError(error instanceof Error ? error.message : 'Não foi possível salvar o progresso.')
    }
  }, [item?.id, item?.kind])

  // Reset on new item
  useEffect(() => {
    setAttemptIndex(0)
    setRetryKey(0)
    setError(null)
    setAutoplayBlocked(false)
    setLoading(true)
    setCurrentTime(0)
    setDuration(0)
    setBuffered(null)
    setQualities([])
    setSubtitleTracks([])
    setSelectedSubtitle(null)
    setAudioTracks([])
    setSelectedAudio(null)
    setPlaybackRate(1)
    setQuality('auto')
    setProgressError('')
    lastProgressSaveAtRef.current = 0
    let resumable: PlaybackProgress | null = null
    if (item && item.kind !== 'live') {
      try {
        resumable = getResumableProgress(readPlaybackProgress(item.id))
      } catch (error) {
        console.error('Não foi possível carregar o progresso da reprodução:', error)
        setProgressError(error instanceof Error ? error.message : 'Não foi possível carregar o progresso.')
      }
    }
    resumeProgressRef.current = resumable
    setResumeProgress(resumable)
  }, [attempts, item?.id, item?.kind])

  useEffect(() => {
    const saveCurrentProgress = () => {
      const video = videoRef.current
      if (video) saveProgress(video.currentTime, video.duration, true)
    }
    window.addEventListener('pagehide', saveCurrentProgress)
    return () => {
      saveCurrentProgress()
      window.removeEventListener('pagehide', saveCurrentProgress)
    }
  }, [saveProgress])

  // Controls callbacks
  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (autoplayBlocked) {
      v.play().then(() => {
        setPlaying(true)
        setAutoplayBlocked(false)
        setError(null)
      }).catch(() => setError('O navegador bloqueou a reprodução. Toque em Play para tentar novamente.'))
      return
    }
    if (error) { setRetryKey(k => k + 1); setAttemptIndex(0); return }
    if (v.paused) {
      v.play().then(() => setPlaying(true)).catch(() => setError('Não foi possível iniciar a reprodução.'))
    } else {
      v.pause()
      setPlaying(false)
    }
  }, [autoplayBlocked, error])

  const startWithProgressChoice = useCallback((resume: boolean) => {
    const video = videoRef.current
    if (!video || !item) return
    const saved = resumeProgressRef.current
    if (resume && saved) {
      try {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.min(saved.time, Math.max(0, video.duration - 1))
        } else {
          throw new Error('A duração do vídeo ainda não está disponível.')
        }
      } catch (error) {
        console.error('Não foi possível retomar do ponto salvo:', error)
        setProgressError('Não foi possível posicionar o vídeo no ponto salvo.')
        return
      }
    } else {
      try {
        clearPlaybackProgress(item.id)
        setProgressError('')
      } catch (error) {
        console.error('Não foi possível limpar o progresso anterior:', error)
        setProgressError(error instanceof Error ? error.message : 'Não foi possível limpar o progresso anterior.')
      }
      try {
        video.currentTime = 0
      } catch (error) {
        console.warn('O navegador ainda não permite reiniciar o vídeo:', error)
      }
    }

    resumeProgressRef.current = null
    setResumeProgress(null)
    setShowControls(true)
    video.play()
      .then(() => { setPlaying(true); setError(null) })
      .catch(error => {
        console.error('Não foi possível iniciar o vídeo:', error)
        setError('Não foi possível iniciar a reprodução. Pressione Play para tentar novamente.')
      })
  }, [item])

  const toggleMute = useCallback(() => {
    const v = videoRef.current
    if (v) { v.muted = !v.muted; setMuted(v.muted) }
  }, [])

  const setVolume = useCallback((v: number) => {
    const video = videoRef.current
    if (video) { video.volume = v; setVolumeState(v); if (v > 0 && video.muted) video.muted = false }
  }, [])

  const seekTo = useCallback((requestedTime: number) => {
    const v = videoRef.current
    if (!v) return
    const target = resolveSeekTarget(v.duration, v.seekable, requestedTime)
    if (target === null) return
    try {
      v.currentTime = target
    } catch (error) {
      console.warn('Não foi possível avançar ou retroceder o vídeo:', error)
    }
  }, [])

  const seek = useCallback((seconds: number) => {
    const v = videoRef.current
    if (v) seekTo(v.currentTime + seconds)
  }, [seekTo])

  const toggleFullscreen = useCallback(async () => {
    const video = videoRef.current
    const shell = playerShellRef.current
    if (!video || !shell) return

    const fullscreenElement = document.fullscreenElement
      || (document as any).webkitFullscreenElement
      || (document as any).mozFullScreenElement
      || (document as any).msFullscreenElement

    if (isFullscreen) {
      if (fullscreenElement) {
        const exit = document.exitFullscreen
          || (document as any).webkitExitFullscreen
          || (document as any).mozCancelFullScreen
          || (document as any).msExitFullscreen
        if (exit) {
          try { await exit.call(document) } catch { setIsFullscreen(false) }
        } else setIsFullscreen(false)
      } else {
        const videoExit = (video as any).webkitExitFullscreen
        if (typeof videoExit === 'function' && (video as any).webkitDisplayingFullscreen) {
          try { videoExit.call(video) } catch { setIsFullscreen(false) }
        } else setIsFullscreen(false)
      }
      return
    }

    try {
      if ((video as any).webkitSupportsFullscreen && typeof (video as any).webkitEnterFullscreen === 'function') {
        ;(video as any).webkitEnterFullscreen()
        setIsFullscreen(true)
        return
      }
      const request = shell.requestFullscreen
        || (shell as any).webkitRequestFullscreen
        || (shell as any).mozRequestFullScreen
        || (shell as any).msRequestFullscreen
      if (!request) throw new Error('Fullscreen API indisponível')
      await request.call(shell)
      setIsFullscreen(true)
    } catch (err) {
      console.warn('Fullscreen failed:', err)
      // Pré-visualizações embutidas podem bloquear a API nativa; a classe CSS
      // mantém o player ocupando a janela como alternativa.
      setIsFullscreen(true)
    }
  }, [isFullscreen])

  const togglePiP = useCallback(async () => {
    const video = videoRef.current
    if (!video) return
    try {
      if (isPiP) {
        await document.exitPictureInPicture()
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture()
      }
    } catch (err) {
      console.warn('PiP failed:', err)
    }
  }, [isPiP])

  // Keyboard shortcuts
  const actions = useMemo(() => ({
    togglePlay,
    toggleMute,
    setVolume,
    changeRate: (delta: number) => setPlaybackRate(r => Math.max(0.5, Math.min(2, Math.round((r + delta) * 4) / 4))),
    seek,
    toggleFullscreen,
    togglePiP,
    toggleControls: () => setShowControls(c => !c),
    nextEpisode: onNextItem || (() => {}),
    prevEpisode: onPreviousItem || (() => {}),
    revealControls: () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      setShowControls(true)
      if (playing && !locked && !showSettings && !error) {
        hideTimerRef.current = setTimeout(() => setShowControls(false), 4000)
      }
    },
    seekFromDpad: (direction: -1 | 1) => {
      const video = videoRef.current
      if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
      const step = tvMode ? 15 : 10
      const target = Math.max(0, Math.min(video.duration, video.currentTime + direction * step))
      seekTo(target)
      setHoverTime(target)
      setHoverPosition(target / video.duration)
      if (seekPreviewTimerRef.current) clearTimeout(seekPreviewTimerRef.current)
      seekPreviewTimerRef.current = setTimeout(() => {
        setHoverTime(null)
        setHoverPosition(null)
      }, 1800)
    }
  }), [togglePlay, toggleMute, setVolume, seek, seekTo, toggleFullscreen, togglePiP, onNextItem, onPreviousItem, playing, locked, showSettings, error, tvMode])

  useKeyboardShortcuts({ tvMode, playing, muted, volume, playbackRate, isFullscreen, showControls, currentTime, duration }, actions)

  // Auto-hide controls
  const scheduleHide = useCallback(() => {
    if (locked || showSettings || error || !playing) return
    hideTimerRef.current = setTimeout(() => setShowControls(false), 4000)
  }, [locked, showSettings, error, playing])

  const showControlsHandler = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    setShowControls(true)
    scheduleHide()
  }, [scheduleHide])

  const hideControlsHandler = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    scheduleHide()
  }, [scheduleHide])

  useEffect(() => {
    if (showControls) scheduleHide()
    return () => { if (hideTimerRef.current) clearTimeout(hideTimerRef.current) }
  }, [showControls, scheduleHide])

  useEffect(() => {
    if (!tvMode || !resumeProgress) return
    playerShellRef.current?.querySelector<HTMLButtonElement>('.resume-prompt button')?.focus()
  }, [tvMode, resumeProgress])

  // Fullscreen handling
  useEffect(() => {
    const onFullscreenChange = () => {
      const fs = document.fullscreenElement
        || (document as any).webkitFullscreenElement
        || (document as any).mozFullScreenElement
        || (document as any).msFullscreenElement
      const shell = playerShellRef.current
      const isFs = fs === shell || fs === videoRef.current || (tvMode && fs === document.documentElement)
      setIsFullscreen(isFs)
      if (!isFs) setShowControls(true)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('webkitfullscreenchange', onFullscreenChange)
    document.addEventListener('mozfullscreenchange', onFullscreenChange)
    document.addEventListener('MSFullscreenChange', onFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
      document.removeEventListener('mozfullscreenchange', onFullscreenChange)
      document.removeEventListener('MSFullscreenChange', onFullscreenChange)
    }
  }, [tvMode])

  // PiP handling
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const onEnterPiP = () => setIsPiP(true)
    const onLeavePiP = () => setIsPiP(false)
    const onBeginFullscreen = () => setIsFullscreen(true)
    const onEndFullscreen = () => setIsFullscreen(false)
    video.addEventListener('enterpictureinpicture', onEnterPiP)
    video.addEventListener('leavepictureinpicture', onLeavePiP)
    video.addEventListener('webkitbeginfullscreen', onBeginFullscreen)
    video.addEventListener('webkitendfullscreen', onEndFullscreen)
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnterPiP)
      video.removeEventListener('leavepictureinpicture', onLeavePiP)
      video.removeEventListener('webkitbeginfullscreen', onBeginFullscreen)
      video.removeEventListener('webkitendfullscreen', onEndFullscreen)
    }
  }, [])

  // Escape key to close
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !showSettings) {
        if (isFullscreen) toggleFullscreen()
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, showSettings, isFullscreen, toggleFullscreen])

  // Click outside settings to close
  useEffect(() => {
    const onClick = (e: globalThis.MouseEvent) => {
      if (showSettings && settingsButtonRef.current && !settingsButtonRef.current.contains(e.target as Node)) {
        const panel = document.querySelector('.settings-panel')
        if (panel && !panel.contains(e.target as Node)) setShowSettings(false)
      }
    }
    if (showSettings) document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [showSettings])

  // Video element setup
  const videoElementProps = useMemo(() => ({
    ref: (el: HTMLVideoElement | null) => {
      if (el) {
        videoRef.current = el
        el.setAttribute('webkit-playsinline', 'true')
        el.setAttribute('x-webkit-airplay', 'allow')
        el.setAttribute('playsinline', 'true')
        el.crossOrigin = 'anonymous'
      } else {
        videoRef.current = null
      }
    },
    controls: false,
    onPlay: () => setPlaying(true),
    onTimeUpdate: () => {
      const v = videoRef.current
      if (v && !isSeeking) {
        setCurrentTime(v.currentTime)
        saveProgress(v.currentTime, v.duration)
      }
    },
    onLoadedMetadata: () => {
      const v = videoRef.current
      if (v) {
        setDuration(v.duration)
        if (!resumeProgressRef.current) setCurrentTime(v.currentTime)
        const nativeAudioTracks = (v as any).audioTracks
        if (nativeAudioTracks?.length) {
          const tracks: AudioTrack[] = Array.from({ length: nativeAudioTracks.length }, (_, index) => {
            const track = nativeAudioTracks[index]
            return {
              id: `native-audio-${index}`,
              label: track.label || track.language || `Áudio ${index + 1}`,
              language: track.language || 'und',
              default: track.enabled
            }
          })
          setAudioTracks(tracks)
          setSelectedAudio(tracks.find(track => track.default) || tracks[0] || null)
        }
        if (v.textTracks.length) {
          const tracks: SubtitleTrack[] = Array.from(v.textTracks).flatMap((track, index) =>
            track.kind === 'subtitles' || track.kind === 'captions'
              ? [{
                id: `native-sub-${index}`,
                label: track.label || track.language || `Legenda ${index + 1}`,
                language: track.language || 'und',
                src: '',
                kind: track.kind,
                default: track.mode === 'showing'
              }]
              : [])
          setSubtitleTracks(tracks)
          setSelectedSubtitle(tracks.find(track => track.default) || null)
        }
      }
    },
    onPause: () => {
      setPlaying(false)
      const v = videoRef.current
      if (v) saveProgress(v.currentTime, v.duration, true)
    },
    onEnded: () => {
      const v = videoRef.current
      if (v) saveProgress(v.currentTime, v.duration, true)
    },
    onDurationChange: () => {
      const v = videoRef.current
      if (v) setDuration(v.duration)
    },
    onProgress: () => {
      const v = videoRef.current
      if (v) setBuffered(v.buffered)
    },
    onWaiting: () => setLoading(true),
    onCanPlay: () => setLoading(false),
    onPlaying: () => { setLoading(false); setPlaying(true); setAutoplayBlocked(false); setError(null) },
    onVolumeChange: () => {
      const v = videoRef.current
      if (v) { setMuted(v.muted); setVolumeState(v.volume) }
    },
    onRateChange: () => {
      const v = videoRef.current
      if (v) setPlaybackRate(v.playbackRate)
    }
  }), [isSeeking, saveProgress])

  // Load video source
  useEffect(() => {
    const video = videoRef.current
    const attempt = attempts[attemptIndex]
    if (!video || !item) return
    if (isImageSource(item.url)) {
      video.pause()
      video.removeAttribute('src')
      setLoading(false)
      setPlaying(false)
      setError(null)
      return
    }
    if (!attempt) return

    let hls: Hls | null = null
    let transport: ReturnType<typeof mpegts.createPlayer> | null = null
    let cancelled = false
    let failed = false
    const isLive = item.kind === 'live'
    const isLastAttempt = attemptIndex >= attempts.length - 1

    setError(null)
    setLoading(true)
    setPlaying(false)

    const fail = (message: string) => {
      if (cancelled || failed) return
      failed = true
      if (!isLastAttempt) setAttemptIndex(i => i + 1)
      else { setError(message); setLoading(false) }
    }

    const onVideoError = () => {
      const code = video.error?.code
      const message = code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
        ? 'Formato não suportado pelo navegador.'
        : code === MediaError.MEDIA_ERR_NETWORK
          ? 'Erro de rede. Verifique a conexão.'
          : code === MediaError.MEDIA_ERR_DECODE
            ? 'Erro de decodificação do vídeo.'
            : 'Falha ao carregar a mídia. Confira se o conteúdo está ativo no provedor.'
      fail(message)
    }
    video.addEventListener('error', onVideoError)

    const loadSource = async () => {
      if (attempt.engine === 'hls') {
        const supportsNativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== ''
        if (supportsNativeHls) {
          video.src = attempt.url
        } else {
          const HlsEngine = (await import('hls.js')).default
          if (cancelled) return
          if (HlsEngine.isSupported()) {
            let recovered = false
            hls = new HlsEngine({
              enableWorker: true,
              lowLatencyMode: isLive,
              capLevelToPlayerSize: true,
              maxBufferLength: 30,
              maxMaxBufferLength: 60,
              maxBufferSize: 60 * 1000 * 1000,
              backBufferLength: 30
            })
            ;(video as any).hlsInstance = hls
            hls.loadSource(attempt.url)
            hls.attachMedia(video)

            hls.on(HlsEngine.Events.MANIFEST_PARSED, (_, data) => {
              const levels = data.levels || []
              const qOpts: QualityOption[] = levels.map((l: any, idx: number) => ({
                label: QUALITY_LABELS[l.height] || `${l.height}p`,
                height: l.height,
                level: idx
              })).sort((a, b) => a.height - b.height)
              setQualities(qOpts)
              if (quality === 'auto' && qOpts.length && hls) hls.currentLevel = -1
              const audioOptions: AudioTrack[] = hls?.audioTracks.map((track: any, idx: number) => ({
                id: `hls-audio-${idx}`,
                label: track.name || track.lang || `Áudio ${idx + 1}`,
                language: track.lang || 'und',
                default: track.default
              })) || []
              setAudioTracks(audioOptions)
              setSelectedAudio(audioOptions.find(track => track.default) || audioOptions[0] || null)
            })

            hls.on(HlsEngine.Events.LEVEL_SWITCHED, (_, data) => {
              if (!hls) return
              const level = hls.levels[data.level]
              if (level) setQuality({ label: QUALITY_LABELS[level.height] || `${level.height}p`, height: level.height, level: data.level })
            })

            hls.on(HlsEngine.Events.ERROR, (_event, data) => {
              if (!data.fatal) return
              if (data.type === HlsEngine.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls?.recoverMediaError(); return }
              fail('Não foi possível reproduzir este conteúdo. O provedor pode estar offline ou exigindo conexão exclusiva.')
            })

            hls.on(HlsEngine.Events.SUBTITLE_TRACKS_UPDATED, () => {
              if (!hls) return
              const tracks = hls.subtitleTracks.map((t: any, idx: number) => ({
                id: `hls-sub-${idx}`,
                label: t.name || `Legenda ${idx + 1}`,
                language: t.lang || 'und',
                src: '',
                kind: 'subtitles' as const,
                default: t.default
              }))
              setSubtitleTracks(tracks)
              const def = tracks.find(t => t.default)
              if (def) {
                setSelectedSubtitle(def)
                hls.subtitleTrack = Number(def.id.replace('hls-sub-', ''))
                hls.subtitleDisplay = true
              }
            })

            hls.on(HlsEngine.Events.AUDIO_TRACKS_UPDATED, () => {
              if (!hls) return
              const tracks: AudioTrack[] = hls.audioTracks.map((track: any, idx: number) => ({
                id: `hls-audio-${idx}`,
                label: track.name || track.lang || `Áudio ${idx + 1}`,
                language: track.lang || 'und',
                default: track.default
              }))
              setAudioTracks(tracks)
              setSelectedAudio(current => current && tracks.some(track => track.id === current.id)
                ? current
                : tracks.find(track => track.default) || tracks[0] || null)
            })

            hls.on(HlsEngine.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
              const track = hls?.audioTracks[data.id]
              if (!track) return
              setSelectedAudio({
                id: `hls-audio-${data.id}`,
                label: track.name || track.lang || `Áudio ${data.id + 1}`,
                language: track.lang || 'und',
                default: track.default
              })
            })
          } else {
            video.src = attempt.url
          }
        }
      } else if (attempt.engine === 'mpegts') {
        const mpegtsEngine = (await import('mpegts.js')).default
        if (cancelled) return
        if (mpegtsEngine.isSupported()) {
          transport = mpegtsEngine.createPlayer({
            type: /\.flv(\?|$)/i.test(unwrapProxy(attempt.url)) ? 'flv' : 'mpegts',
            url: attempt.url,
            isLive
          })
          transport.attachMediaElement(video)
          transport.on(mpegtsEngine.Events.ERROR, () => fail(item.kind === 'live' ? 'Falha ao carregar o canal ao vivo. Verifique se o canal está online no provedor.' : 'Falha ao converter ou reproduzir este vídeo. Tente novamente ou escolha outra fonte.'))
          transport.load()
        } else {
          video.src = attempt.url
        }
      } else {
        video.src = attempt.url
      }

      if (cancelled) return
      video.playbackRate = playbackRate
      video.volume = volume
      video.muted = muted

      if (resumeProgressRef.current) {
        setLoading(false)
        return
      }

      video.play()
        .then(() => { if (!cancelled) setPlaying(true) })
        .catch((err: unknown) => {
          if (cancelled) return
          const name = err instanceof DOMException ? err.name : ''
          if (name === 'AbortError') return
          if (name === 'NotAllowedError') {
            setAutoplayBlocked(true)
            setError('O navegador bloqueou a reprodução automática. Clique em Play para iniciar.')
            setLoading(false)
            return
          }
          fail('A reprodução não iniciou. Clique em Play para tentar novamente.')
        })
    }

    void loadSource().catch(error => {
      if (cancelled) return
      console.error('Não foi possível carregar o mecanismo de reprodução:', error)
      fail('Não foi possível preparar este formato de vídeo.')
    })

    return () => {
      cancelled = true
      video.removeEventListener('error', onVideoError)
      delete (video as any).hlsInstance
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

  // Sincroniza volume/velocidade sem recarregar o stream
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.playbackRate = playbackRate
    v.volume = volume
    v.muted = muted
  }, [playbackRate, volume, muted])

  // Quality change handler
  const handleQualityChange = useCallback((q: QualityOption | 'auto') => {
    setQuality(q)
    const video = videoRef.current
    const hls = video ? (video as any).hlsInstance : null
    if (hls && q !== 'auto' && q.level !== undefined) {
      hls.currentLevel = q.level
    } else if (hls && q === 'auto') {
      hls.currentLevel = -1
    }
    setShowSettings(false)
  }, [])

  // Subtitle track loading
  useEffect(() => {
    if (!selectedSubtitle || !selectedSubtitle.src) {
      subtitleCuesRef.current = []
      return
    }
    if (selectedSubtitle.src.endsWith('.srt') || selectedSubtitle.src.endsWith('.vtt')) {
      loadSubtitleTrack(selectedSubtitle.src).then(cues => {
        subtitleCuesRef.current = cues
      })
    }
  }, [selectedSubtitle])

  // Subtitle style change
  const handleSubtitleStyleChange = useCallback((style: Partial<SubtitleStyle>) => {
    setSubtitleStyle(prev => ({ ...prev, ...style }))
  }, [])

  const handleSubtitleChange = useCallback((track: SubtitleTrack | null) => {
    setSelectedSubtitle(track)
    const video = videoRef.current
    const hls = video ? (video as any).hlsInstance : null
    if (hls) {
      hls.subtitleTrack = track?.id.startsWith('hls-sub-')
        ? Number(track.id.replace('hls-sub-', ''))
        : -1
      hls.subtitleDisplay = Boolean(track?.id.startsWith('hls-sub-'))
    } else if (video) {
      Array.from(video.textTracks).forEach((textTrack, index) => {
        textTrack.mode = track?.id === `native-sub-${index}` ? 'showing' : 'disabled'
      })
    }
    setShowSettings(false)
  }, [])

  // Audio track change
  const handleAudioChange = useCallback((track: AudioTrack | null) => {
    setSelectedAudio(track)
    const video = videoRef.current
    const hls = video ? (video as any).hlsInstance : null
    if (hls && track?.id.startsWith('hls-audio-')) {
      hls.audioTrack = Number(track.id.replace('hls-audio-', ''))
    } else {
      const nativeTracks = (video as any)?.audioTracks
      if (nativeTracks) {
        for (let index = 0; index < nativeTracks.length; index++) {
          nativeTracks[index].enabled = track?.id === `native-audio-${index}`
        }
      }
    }
    setShowSettings(false)
  }, [])

  // Seek handlers
  const getSeekTimeAtClientX = useCallback((clientX: number) => {
    const v = videoRef.current
    const bar = progressBarRef.current
    if (!v || !bar || !Number.isFinite(v.duration) || v.duration <= 0) return null
    const rect = bar.getBoundingClientRect()
    if (rect.width <= 0) return null
    const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return pos * v.duration
  }, [])

  const handleProgressClick = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() < ignoreProgressClickUntilRef.current) return
    const target = getSeekTimeAtClientX(e.clientX)
    if (target !== null) seekTo(target)
  }, [getSeekTimeAtClientX, seekTo])

  const updateHoverFromClientX = useCallback((clientX: number) => {
    const target = getSeekTimeAtClientX(clientX)
    const v = videoRef.current
    if (target === null || !v || !Number.isFinite(v.duration) || v.duration <= 0) return
    const pos = target / v.duration
    hoverTimeRef.current = target
    setHoverPosition(pos)
    setHoverTime(target)
  }, [getSeekTimeAtClientX])

  const handleProgressMouseMove = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    updateHoverFromClientX(e.clientX)
  }, [updateHoverFromClientX])

  const handleProgressMouseLeave = useCallback(() => {
    hoverTimeRef.current = null
    setHoverPosition(null)
    setHoverTime(null)
  }, [])

  const handleTouchStart = useCallback((e: ReactTouchEvent<HTMLDivElement>) => {
    setIsSeeking(true)
    if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX)
  }, [updateHoverFromClientX])

  const handleTouchMove = useCallback((e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX)
  }, [updateHoverFromClientX])

  const handleTouchEnd = useCallback((e: ReactTouchEvent<HTMLDivElement>) => {
    const touch = e.changedTouches[0]
    const target = touch ? getSeekTimeAtClientX(touch.clientX) : hoverTimeRef.current
    if (target !== null) seekTo(target)
    ignoreProgressClickUntilRef.current = Date.now() + 500
    hoverTimeRef.current = null
    setIsSeeking(false)
    setHoverPosition(null)
    setHoverTime(null)
  }, [getSeekTimeAtClientX, seekTo])

  const handleTouchCancel = useCallback(() => {
    hoverTimeRef.current = null
    setIsSeeking(false)
    setHoverPosition(null)
    setHoverTime(null)
  }, [])

  // Double tap for fullscreen on mobile
  const lastTapRef = useRef<number>(0)
  const handleVideoTouchEnd = useCallback((e: TouchEvent) => {
    if (progressBarRef.current?.contains(e.target as Node)) {
      lastTapRef.current = 0
      return
    }
    const now = Date.now()
    if (now - lastTapRef.current < 300) {
      e.preventDefault()
      toggleFullscreen()
      lastTapRef.current = 0
    } else {
      lastTapRef.current = now
      showControlsHandler()
    }
  }, [toggleFullscreen, showControlsHandler])

  // Episode selectors
  const activeSeasonNumber = currentEpisode?.season ?? seriesDetails?.seasons[0]?.seasonNumber ?? 1
  const seasonEpisodes = seriesDetails?.episodesBySeason[String(activeSeasonNumber)] || []

  // Render
  if (!item) return null

  const isLive = item.kind === 'live'
  const isImage = isImageSource(item.url)
  const showProgress = !isLive && Number.isFinite(duration) && duration > 0
  const bufferedPercent = buffered && buffered.length > 0 && duration > 0
    ? (buffered.end(buffered.length - 1) / duration) * 100
    : 0

  return (
    <div className={`player-overlay${tvMode ? ' player-overlay--tv' : ''}`} role="dialog" aria-modal="true" onMouseMove={showControlsHandler} onTouchStart={showControlsHandler}>
      <div
        ref={playerShellRef}
        className={`player-shell${tvMode ? ' player-shell--tv' : ''} ${isFullscreen ? 'fullscreen' : ''} ${isPiP ? 'pip' : ''}`}
        onMouseEnter={showControlsHandler}
        onMouseLeave={hideControlsHandler}
        onTouchStart={showControlsHandler}
      >
        {/* ===== HEADER ===== */}
        <header className={`player-top ${showControls ? 'visible' : 'hidden'}`}>
          <div className="player-top-left">
            <button className="icon-btn glass-btn" onClick={onClose} aria-label="Voltar">
              <ChevronLeft size={22} />
            </button>
            <div className="live-badge">
              <span className="live-dot" />
              {isLive ? 'AO VIVO' : 'REPRODUZINDO'}
            </div>
          </div>

          <div className="player-top-center">
            <strong className="player-title">{item.name}</strong>
          </div>

          <div className="player-top-right">
            {seriesDetails && currentEpisode && onSelectSeriesEpisode && (
              <div className="player-series-selectors glass-capsule">
                <select
                  aria-label="Selecionar temporada"
                  className="player-select"
                  value={activeSeasonNumber}
                  onChange={e => {
                    const nextSeason = Number(e.target.value)
                    const firstEp = seriesDetails.episodesBySeason[String(nextSeason)]?.[0]
                    if (firstEp) onSelectSeriesEpisode(nextSeason, firstEp.id)
                  }}
                >
                  {seriesDetails.seasons.map(s => <option key={s.seasonNumber} value={s.seasonNumber}>{s.name}</option>)}
                </select>
                <select
                  aria-label="Selecionar capítulo"
                  className="player-select"
                  value={currentEpisode.id}
                  onChange={e => onSelectSeriesEpisode(activeSeasonNumber, e.target.value)}
                >
                  {seasonEpisodes.map(ep => (
                    <option key={ep.id} value={ep.id}>Ep. {String(ep.episodeNum).padStart(2, '0')} — {ep.title}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="episode-nav">
              {onPreviousItem && previousItemLabel && (
                <button className="icon-btn glass-btn" onClick={onPreviousItem} aria-label={isLive ? 'Canal anterior' : 'Episódio anterior'} title={previousItemLabel}>
                  <SkipBack size={18} />
                </button>
              )}
              {onNextItem && nextItemLabel && (
                <button className="icon-btn glass-btn" onClick={onNextItem} aria-label={isLive ? 'Próximo canal' : 'Próximo episódio'} title={nextItemLabel}>
                  <SkipForward size={18} />
                </button>
              )}
            </div>

            <button className="icon-btn glass-btn" onClick={() => setShowCastMenu(!showCastMenu)} aria-label="Transmitir">
              <Cast size={22} />
            </button>

            <button className="icon-btn glass-btn" onClick={onClose} aria-label="Fechar player">
              <X size={22} />
            </button>
          </div>

          {/* Cast Menu Dropdown */}
          {showCastMenu && (
            <div className="cast-dropdown glass-panel">
              <div className="cast-header">Dispositivos disponíveis</div>
              <div className="cast-scanning">
                <LoaderCircle className="spin" size={18} />
                <span>Procurando dispositivos...</span>
              </div>
              <div className="cast-note">Certifique-se de que seu dispositivo está na mesma rede Wi-Fi.</div>
            </div>
          )}
        </header>

        {/* ===== VIDEO AREA ===== */}
        <div className={`video-wrap${isImage ? ' image-media' : ''}`} data-video-fit={videoFit} onDoubleClick={toggleFullscreen} onTouchEnd={handleVideoTouchEnd}>
          {isImage ? <img className="player-image" src={item.url} alt={item.name} /> : <video {...videoElementProps} style={{ '--video-fit': videoFit } as CSSProperties} />}

          {/* Loading Overlay */}
          {loading && (
            <div className="loading-overlay glass-panel">
              <Loader2 className="spin" size={40} />
              <p>Carregando...</p>
            </div>
          )}

          {/* Error Overlay */}
          {error && (
            <div className="error-overlay glass-panel">
              <AlertCircle size={48} />
              <p>{error}</p>
              <small>Formatos como MKV/AVI podem não ser suportados. Clique em Play para tentar novamente.</small>
              <button className="primary-btn glass-btn" onClick={togglePlay} style={{ marginTop: '16px' }}>
                <Play size={18} /> Tentar novamente
              </button>
            </div>
          )}

          {resumeProgress && (
            <div className="resume-prompt glass-panel" role="dialog" aria-modal="true" aria-label="Retomar reprodução">
              <h2>Continuar assistindo?</h2>
              <p>Você parou em {formatTime(resumeProgress.time)}.</p>
              <div className="resume-prompt-actions">
                <button className="primary-btn" onClick={() => startWithProgressChoice(true)}>
                  <Play size={17} fill="currentColor" /> Continuar de onde parou ({formatTime(resumeProgress.time)})
                </button>
                <button className="secondary-btn" onClick={() => startWithProgressChoice(false)}>
                  Assistir do início
                </button>
              </div>
            </div>
          )}

          {progressError && (
            <div className="playback-storage-warning" role="status">{progressError}</div>
          )}

          {/* Subtitles Renderer */}
          {selectedSubtitle && subtitleCuesRef.current.length > 0 && (
            <SubtitleRenderer
              cues={subtitleCuesRef.current}
              currentTime={currentTime}
              style={subtitleStyle}
              videoHeight={videoRef.current?.videoHeight || 1080}
              videoWidth={videoRef.current?.videoWidth || 1920}
              position={subtitleStyle.position}
            />
          )}

          {/* Center Controls (Large) */}
          {showControls && !locked && (
            <div className="center-controls glass-capsule" role="group" aria-label="Controles principais">
              <button className="center-btn glass-btn-large" onClick={() => seek(tvMode ? -15 : -10)} aria-label={`Retroceder ${tvMode ? 15 : 10} segundos`}>
                <Rewind size={32} />
                <span className="center-btn-label">{tvMode ? '-15s' : '-10s'}</span>
              </button>
              <button className="center-btn glass-btn-large main-play-btn" onClick={togglePlay} aria-label={playing ? 'Pausar' : 'Reproduzir'}>
                {playing ? <Pause size={48} /> : <Play size={48} />}
              </button>
              <button className="center-btn glass-btn-large" onClick={() => seek(tvMode ? 15 : 10)} aria-label={`Avançar ${tvMode ? 15 : 10} segundos`}>
                <FastForward size={32} />
                <span className="center-btn-label">{tvMode ? '+15s' : '+10s'}</span>
              </button>
            </div>
          )}

          {/* Bottom Controls Bar */}
          <div className={`video-controls ${showControls ? 'visible' : 'hidden'} ${locked ? 'locked' : ''}`}>
            <div className="controls-left">
              <button className="icon-btn glass-btn" onClick={togglePlay} aria-label={playing ? 'Pausar' : 'Reproduzir'}>
                {playing ? <Pause size={22} /> : <Play size={22} />}
              </button>
              <button className="icon-btn glass-btn" onClick={() => seek(tvMode ? -15 : -10)} aria-label={`Retroceder ${tvMode ? 15 : 10}s`}>
                <SkipBack size={22} />
              </button>
              <button className="icon-btn glass-btn" onClick={() => seek(tvMode ? 15 : 10)} aria-label={`Avançar ${tvMode ? 15 : 10}s`}>
                <SkipForward size={22} />
              </button>
            </div>

            <div className="progress-container" ref={progressBarRef}>
              {showProgress && (
                <>
                  <span className="time-current">{formatTime(currentTime)}</span>
                  <div
                    className="progress-bar"
                    onClick={handleProgressClick}
                    onMouseMove={handleProgressMouseMove}
                    onMouseLeave={handleProgressMouseLeave}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchCancel}
                    role="slider"
                    aria-label="Progresso do vídeo"
                    aria-valuemin={0}
                    aria-valuemax={Math.floor(duration)}
                    aria-valuenow={Math.floor(currentTime)}
                    tabIndex={0}
                  >
                    <div className="progress-buffered" style={{ width: `${bufferedPercent}%` }} />
                    <div className="progress-played" style={{ width: `${(currentTime / duration) * 100}%` }} />
                    <div className="progress-hover" style={{ left: hoverPosition !== null ? `${hoverPosition * 100}%` : '0%', opacity: hoverPosition !== null ? 1 : 0 }} />
                    <div className="progress-thumb" style={{ left: `${(currentTime / duration) * 100}%` }} />
                  </div>
                  <span className="time-remaining">{formatTimeRemaining(currentTime, duration)}</span>

                  {/* Hover Preview Thumbnail */}
                  {hoverTime !== null && hoverPosition !== null && (
                    <div className="hover-preview" style={{ left: `${hoverPosition * 100}%` }}>
                      <div className="hover-thumb">📺</div>
                      <div className="hover-time">{formatTime(hoverTime)}</div>
                    </div>
                  )}
                </>
              )}
              {isLive && <span className="live-indicator"><span className="live-dot" /> AO VIVO</span>}
            </div>

            <div className="controls-right">
              <div className="volume-control">
                <button className="icon-btn glass-btn" onClick={toggleMute} aria-label={muted ? 'Ativar som' : 'Silenciar'}>
                  {muted || volume === 0 ? <VolumeX size={22} /> : volume < 0.5 ? <Volume1 size={22} /> : <Volume2 size={22} />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={muted ? 0 : volume}
                  onChange={e => setVolume(Number(e.target.value))}
                  className="volume-slider"
                  aria-label="Volume"
                />
              </div>

              <button
                className="icon-btn glass-btn"
                onClick={() => setPlaybackRate(r => {
                  const idx = PLAYBACK_RATES.indexOf(r)
                  return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length]
                })}
                aria-label={`Velocidade: ${playbackRate}x`}
                title={`Velocidade: ${playbackRate}x`}
              >
                <Zap size={20} />
              </button>

              <button className="icon-btn glass-btn" onClick={togglePiP} aria-label={isPiP ? 'Sair do Picture-in-Picture' : 'Picture-in-Picture'}>
                {isPiP ? <Minimize2 size={22} /> : <Layers size={22} />}
              </button>

              <button className="icon-btn glass-btn" onClick={() => setLocked(!locked)} aria-label={locked ? 'Desbloquear controles' : 'Bloquear controles'}>
                {locked ? <Unlock size={22} /> : <Lock size={22} />}
              </button>

              <button className="icon-btn glass-btn" ref={settingsButtonRef} onClick={() => setShowSettings(!showSettings)} aria-label="Configurações">
                <Settings size={22} />
              </button>

              <button className="icon-btn glass-btn" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}>
                {isFullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
              </button>
            </div>
          </div>
        </div>

        {/* ===== BOTTOM INFO BAR ===== */}
        <footer className={`player-bottom ${showControls ? 'visible' : 'hidden'}`}>
          <div className="bottom-left">
            <div className="content-info">
              <span className="content-title">{item.name}</span>
              <span className="content-meta">{item.group}</span>
            </div>
            {!isLive && (
              <div className="quality-fps-audio glass-capsule">
                <span className="meta-item">
                  <span className="meta-label">Qualidade:</span>
                  <span className="meta-value">{quality === 'auto' ? 'Auto' : quality.label}</span>
                </span>
                <span className="meta-divider" />
                <span className="meta-item">
                  <span className="meta-label">FPS:</span>
                  <span className="meta-value">{isLive ? '—' : '24'}</span>
                </span>
                <span className="meta-divider" />
                <span className="meta-item">
                  <span className="meta-label">Áudio:</span>
                  <span className="meta-value">{selectedAudio?.label || 'Stereo'}</span>
                </span>
              </div>
            )}
          </div>
          <div className="bottom-right">
            <span className="disclaimer">NEXA TV — Player Premium • Conteúdo fornecido pelo usuário</span>
          </div>
        </footer>

        {/* ===== FLOATING CONTROL CAPSULES (Fullscreen) ===== */}
        {isFullscreen && showControls && !locked && (
          <>
            {/* Left Capsule */}
            <div className="floating-capsule left glass-capsule">
              <button className="capsule-btn glass-btn" onClick={() => setLocked(!locked)} aria-label={locked ? 'Desbloquear' : 'Bloquear tela'} title={locked ? 'Desbloquear' : 'Bloquear tela'}>
                {locked ? <Unlock size={20} /> : <Lock size={20} />}
              </button>
              <button className="capsule-btn glass-btn" onClick={() => {}} aria-label="Proporção" title="Proporção de tela">
                <Square size={20} />
              </button>
              <button className="capsule-btn glass-btn" onClick={togglePiP} aria-label={isPiP ? 'Sair PiP' : 'Picture-in-Picture'} title={isPiP ? 'Sair PiP' : 'Picture-in-Picture'}>
                {isPiP ? <Minimize2 size={20} /> : <Layers size={20} />}
              </button>
              {onPreviousItem && (
                <button className="capsule-btn glass-btn" onClick={onPreviousItem} aria-label={isLive ? 'Canal anterior' : 'Episódio anterior'} title={isLive ? 'Canal anterior' : 'Episódio anterior'}>
                  <SkipBack size={20} />
                </button>
              )}
              {onNextItem && (
                <button className="capsule-btn glass-btn" onClick={onNextItem} aria-label={isLive ? 'Próximo canal' : 'Próximo episódio'} title={isLive ? 'Próximo canal' : 'Próximo episódio'}>
                  <SkipForward size={20} />
                </button>
              )}
            </div>

            {/* Right Capsule */}
            <div className="floating-capsule right glass-capsule">
              <button className="capsule-btn glass-btn" onClick={() => setShowSettings(!showSettings)} aria-label="Legendas e idiomas" title="Legendas e idiomas">
                <Subtitles size={20} />
              </button>
              <button className="capsule-btn glass-btn" onClick={() => setShowSettings(!showSettings)} aria-label="Configurações de reprodução" title="Configurações">
                <Settings size={20} />
              </button>
              <button className="capsule-btn glass-btn" onClick={() => {}} aria-label="Mais opções" title="Mais opções">
                <Menu size={20} />
              </button>
            </div>
          </>
        )}

        {/* Settings Panel */}
        <SettingsPanel
          isOpen={showSettings}
          onClose={() => setShowSettings(false)}
          qualityOptions={qualities}
          currentQuality={quality}
          onQualityChange={handleQualityChange}
          playbackRate={playbackRate}
          onPlaybackRateChange={setPlaybackRate}
          subtitleTracks={subtitleTracks}
          selectedSubtitle={selectedSubtitle}
          onSubtitleChange={handleSubtitleChange}
          subtitleStyle={subtitleStyle}
          onSubtitleStyleChange={handleSubtitleStyleChange}
          audioTracks={audioTracks}
          selectedAudio={selectedAudio}
          onAudioChange={handleAudioChange}
          videoRef={videoRef}
          videoFit={videoFit}
          onVideoFitChange={fit => {
            setVideoFit(fit)
            try { localStorage.setItem('nexa-tv-video-fit', fit) } catch { /* Armazenamento pode estar indisponível. */ }
          }}
        />
      </div>
    </div>
  )
}
