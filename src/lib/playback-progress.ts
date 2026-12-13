export type PlaybackProgress = {
  time: number
  duration: number
  updatedAt: number
}

export type PlaybackStatus = 'unwatched' | 'in-progress' | 'completed'

const HISTORY_KEY = 'nexa_watch_history'
const LEGACY_KEY_PREFIX = 'nexa-progress-'
export const PLAYBACK_PROGRESS_EVENT = 'nexa-playback-progress'

function validateItemId(itemId: string): void {
  if (!itemId.trim()) throw new Error('O conteúdo não possui um identificador para salvar o progresso.')
}

function readHistory(): Record<string, unknown> {
  let raw: string | null
  try {
    raw = localStorage.getItem(HISTORY_KEY)
  } catch (error) {
    throw new Error(`Não foi possível ler o histórico de reprodução: ${String(error)}`)
  }
  if (!raw) return {}
  try {
    const history = JSON.parse(raw) as unknown
    if (!history || typeof history !== 'object' || Array.isArray(history)) {
      throw new Error('O histórico salvo não possui o formato esperado.')
    }
    return history as Record<string, unknown>
  } catch (error) {
    throw new Error(`Não foi possível interpretar o histórico de reprodução: ${String(error)}`)
  }
}

function normalizeProgress(value: unknown): PlaybackProgress {
  if (!value || typeof value !== 'object') throw new Error('Os dados salvos estão incompletos ou inválidos.')
  const stored = value as { time?: unknown; currentTime?: unknown; duration?: unknown; updatedAt?: unknown; timestamp?: unknown }
  const time = Number(stored.currentTime ?? stored.time)
  const duration = Number(stored.duration)
  const updatedAt = Number(stored.updatedAt ?? stored.timestamp)
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0 ||
    !Number.isFinite(updatedAt) || time < 0) {
    throw new Error('Os dados salvos estão incompletos ou inválidos.')
  }
  return { time: Math.min(time, duration), duration, updatedAt }
}

function notifyProgressChanged(): void {
  if (typeof window === 'undefined') return
  const event = typeof Event === 'function'
    ? new Event(PLAYBACK_PROGRESS_EVENT)
    : document.createEvent('Event')
  if (typeof Event !== 'function') event.initEvent(PLAYBACK_PROGRESS_EVENT, false, false)
  window.dispatchEvent(event)
}

export function getPlaybackStatus(progress: PlaybackProgress | null): PlaybackStatus {
  if (!progress || progress.duration <= 0) return 'unwatched'
  const ratio = progress.time / progress.duration
  if (ratio > 0.9) return 'completed'
  if (ratio >= 0.05) return 'in-progress'
  return 'unwatched'
}

export function getResumableProgress(progress: PlaybackProgress | null): PlaybackProgress | null {
  return getPlaybackStatus(progress) === 'in-progress' ? progress : null
}

export function readPlaybackProgress(itemId: string): PlaybackProgress | null {
  validateItemId(itemId)
  const history = readHistory()
  if (Object.prototype.hasOwnProperty.call(history, itemId)) {
    try {
      return normalizeProgress(history[itemId])
    } catch (error) {
      throw new Error(`Não foi possível interpretar o progresso salvo: ${String(error)}`)
    }
  }
  let legacyRaw: string | null
  try {
    legacyRaw = localStorage.getItem(`${LEGACY_KEY_PREFIX}${itemId}`)
  } catch (error) {
    throw new Error(`Não foi possível ler o progresso de reprodução: ${String(error)}`)
  }
  if (!legacyRaw) return null
  try {
    return normalizeProgress(JSON.parse(legacyRaw))
  } catch (error) {
    throw new Error(`Não foi possível interpretar o progresso salvo: ${String(error)}`)
  }
}

export function savePlaybackProgress(itemId: string, time: number, duration: number): PlaybackProgress {
  validateItemId(itemId)
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) {
    throw new Error('Não é possível salvar o progresso sem tempo e duração válidos.')
  }
  const progress = { time: Math.min(Math.max(0, time), duration), duration, updatedAt: Date.now() }
  try {
    const history = readHistory()
    history[itemId] = { currentTime: progress.time, duration, updatedAt: progress.updatedAt }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch (error) {
    throw new Error(`Não foi possível salvar o progresso de reprodução: ${String(error)}`)
  }
  notifyProgressChanged()
  return progress
}

export function clearPlaybackProgress(itemId: string): void {
  validateItemId(itemId)
  try {
    const history = readHistory()
    delete history[itemId]
    if (Object.keys(history).length) localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
    else localStorage.removeItem(HISTORY_KEY)
    localStorage.removeItem(`${LEGACY_KEY_PREFIX}${itemId}`)
  } catch (error) {
    throw new Error(`Não foi possível apagar o progresso de reprodução: ${String(error)}`)
  }
  notifyProgressChanged()
}
