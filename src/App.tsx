import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Tv, Film, Clapperboard, Plus, Settings, Heart, Play, CalendarDays,
  Upload, Link2, Menu, X, Radio, Trash2, MonitorPlay, ListVideo, ShieldCheck, RefreshCw, Puzzle, ChevronLeft, ChevronRight, Trophy
} from 'lucide-react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { groupSeriesItems, parseM3U } from './lib/m3u'
import { shouldUseTvLayout } from './lib/device'
import { connectXtream, fetchM3uViaBackend, fetchXtreamCatalogPage, refreshXtreamSession, removeXtreamSession } from './lib/xtream'
import { preservePlaylistItemIds } from './lib/playlist-identity'
import { nearestSpatialIndex, type SpatialDirection } from './lib/spatial-navigation'
import { apiUrl } from './lib/api'
import { loadPlaylists, newId, savePlaylists } from './lib/storage'
import { isAdultContent, isKidAppropriate, loadProfileStore, MAX_PROFILES, saveProfileStore } from './lib/profiles'
import type { Profile } from './lib/profiles'
import type { MediaItem, Playlist, SeriesDetails, SeriesEpisode } from './types'
import Player from './components/Player'
import SeriesModal from './components/SeriesModal'
import StartupSplash from './components/StartupSplash'
import ProfileSwitcher from './components/ProfileSwitcher'
import SupportPage from './components/SupportPage'
import AddonsPage from './components/AddonsPage'
import MovieDetails from './components/MovieDetails'
import UpdateNotifier from './components/UpdateNotifier'
import ApkUpdateNotifier from './components/ApkUpdateNotifier'

type Page = 'home' | 'live' | 'events' | 'ondemand' | 'radio' | 'favorites' | 'settings' | 'addons' | 'search' | 'support'

type ActiveEpisodeContext = {
  details: SeriesDetails
  episode: SeriesEpisode
  seriesItem: MediaItem
}

type PlaylistRefreshResult = {
  id: string
  refreshedXtream: boolean
  update?: Partial<Playlist>
  warnings: string[]
  error?: string
  local?: boolean
  expiredSession?: boolean
  playlist?: Playlist
}

type AppProps = { legacy?: boolean; ipadMode?: boolean }
type PublicRadioStation = { stationuuid: string; name: string; url_resolved: string; favicon?: string; state?: string; tags?: string }
type DiscoveryEvent = { id: string; title: string; league: string; date: string; time: string; timestamp: string; homeTeam: string; awayTeam: string; homeBadge: string; awayBadge: string; status: string; sport: string; broadcastChannels?: string[] }
type TrendingTitle = { id: string; kind: 'movie' | 'series'; title: string; overview: string; poster: string; backdrop: string; rating: number; year: string }
type DiscoveryData = { date: string; events: DiscoveryEvent[]; trending: TrendingTitle[]; tmdbEnabled: boolean }
type SpotlightEntry = { key: string; title: string; badge: string; description: string; image?: string; media?: MediaItem; event?: DiscoveryEvent }

function detectTvLayout(): boolean {
  const finePointer = typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches
  return shouldUseTvLayout({
    userAgent: navigator.userAgent || '',
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
    maxTouchPoints: typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : undefined,
    hasTouchEvent: 'ontouchstart' in window,
    finePointer
  })
}

function formatMatchTime(event: DiscoveryEvent): string {
  if (event.timestamp && !Number.isNaN(Date.parse(event.timestamp))) {
    return new Date(event.timestamp).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
  }
  return event.time ? `${event.time.slice(0, 5)} (horário local)` : 'Horário a confirmar'
}

const nav: { id: Page; label: string; icon: typeof Tv }[] = [
  { id: 'home', label: 'Início', icon: MonitorPlay },
  { id: 'live', label: 'TV ao vivo', icon: Tv },
  { id: 'events', label: 'Eventos', icon: CalendarDays },
  { id: 'ondemand', label: 'On Demand', icon: Film },
  { id: 'favorites', label: 'Favoritos', icon: Heart },
  { id: 'addons', label: 'Addons', icon: Puzzle },
  { id: 'radio', label: 'Rádios', icon: Radio },
  { id: 'support', label: 'Apoiar NEXA TV', icon: Heart }
]

const RADIO_GROUP_RE = /r[aá]dio|radio|fm\b|am\b/i
const EVENT_GROUP_RE = /esport|sport|futebol|football|basquete|basket|v[oô]lei|luta|combate|eventos?|pay.?per.?view|\bppv\b/i

function extractSessionIdFromPlaylist(playlist?: Playlist): string | undefined {
  if (!playlist) return undefined
  if (playlist.sessionId) return playlist.sessionId
  for (const item of playlist.items) {
    if (item.sessionId) return item.sessionId
    const match = item.url?.match(/\/api\/media\/([a-f0-9]{48})\//)
    if (match) return match[1]
  }
  return undefined
}

// URLs externas passam pelo proxy; URLs da API acompanham o backend escolhido para cada app.
function buildPlayableItem(item: MediaItem): MediaItem {
  if (item.url.startsWith('/api/')) return { ...item, url: apiUrl(item.url) }
  if (/^https?:\/\//i.test(item.url)) {
    const parsed = new URL(item.url)
    if (parsed.pathname.startsWith('/api/')) return item
    return { ...item, url: apiUrl(`/api/proxy/live?url=${encodeURIComponent(item.url)}`) }
  }
  return item
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Não foi possível ler o arquivo selecionado.'))
    reader.onerror = () => reject(reader.error || new Error('Não foi possível ler o arquivo selecionado.'))
    reader.readAsText(file)
  })
}

function getSpatialDirection(event: KeyboardEvent): SpatialDirection | null {
  const key = ({
    19: 'ArrowUp', 20: 'ArrowDown', 21: 'ArrowLeft', 22: 'ArrowRight',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown'
  } as Record<number, string>)[event.keyCode] || event.key
  if (key === 'ArrowUp') return 'up'
  if (key === 'ArrowDown') return 'down'
  if (key === 'ArrowLeft') return 'left'
  if (key === 'ArrowRight') return 'right'
  return null
}

type TvTextInput = HTMLInputElement | HTMLTextAreaElement
type LockableScreenOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>
  unlock?: () => void
}

function getTvTextInput(target: EventTarget | null): TvTextInput | null {
  if (!(target instanceof HTMLElement) || target.dataset.tvInput !== 'true') return null
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target
  return null
}

function getRemoteKey(event: KeyboardEvent): string {
  const key = ({
    4: 'Escape', 13: 'Enter', 19: 'ArrowUp', 20: 'ArrowDown',
    21: 'ArrowLeft', 22: 'ArrowRight', 23: 'DpadCenter',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
    66: 'Enter', 111: 'Escape'
  } as Record<number, string>)[event.keyCode] || event.key
  if (key === 'Select') return 'DpadCenter'
  if (key === 'Back' || key === 'BrowserBack' || key === 'GoBack') return 'Escape'
  return key
}

function prepareTvInputForNavigation(input: TvTextInput): void {
  if (input.dataset.tvEditing === 'true') return
  input.readOnly = true
  input.dataset.tvEditing = 'false'
}

function exitTvInputEditing(input: TvTextInput): void {
  input.readOnly = true
  input.dataset.tvEditing = 'false'
  input.blur()
  input.focus()
}

function requestTvFullscreen(): void {
  const orientation = screen.orientation as LockableScreenOrientation | undefined
  const root = document.documentElement
  if (!root.requestFullscreen) return
  void root.requestFullscreen()
    .then(() => orientation?.lock?.('landscape'))
    .catch(error => console.warn('Fullscreen/orientação não disponíveis; usando o player em tela cheia visual:', error))
}

function releaseTvFullscreen(): void {
  const orientation = screen.orientation as LockableScreenOrientation | undefined
  if (document.fullscreenElement && document.exitFullscreen) {
    void document.exitFullscreen().catch(error => console.warn('Não foi possível sair do modo fullscreen:', error))
  }
  try {
    orientation?.unlock?.()
  } catch (error) {
    console.warn('Não foi possível liberar a orientação da tela:', error)
  }
}

export default function App({ legacy = false, ipadMode = false }: AppProps) {
  const [tvLayout, setTvLayout] = useState(detectTvLayout)
  const [appReady, setAppReady] = useState(legacy || ipadMode)
  const [page, setPage] = useState<Page>('home')
  const [selectedMovie, setSelectedMovie] = useState<MediaItem | null>(null)
  const [discovery, setDiscovery] = useState<DiscoveryData | null>(null)
  const [selectedEventId, setSelectedEventId] = useState('')
  const [spotlightIndex, setSpotlightIndex] = useState(0)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [profileStore, setProfileStore] = useState(loadProfileStore)
  const [profileChooserOpen, setProfileChooserOpen] = useState(profileStore.askOnStartup)
  const [profileStorageError, setProfileStorageError] = useState('')
  const [active, setActive] = useState<MediaItem | null>(null)
  const [episodeContext, setEpisodeContext] = useState<ActiveEpisodeContext | null>(null)
  const [selectedSeries, setSelectedSeries] = useState<MediaItem | null>(null)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const pageSize = legacy || ipadMode ? 24 : 60
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [group, setGroup] = useState('Todas')
  const [onDemandKind, setOnDemandKind] = useState<'all' | 'movie' | 'series'>('all')
  const [message, setMessage] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const [connectingXtream, setConnectingXtream] = useState(false)
  const [xtreamFeedback, setXtreamFeedback] = useState<{ type: 'info' | 'success' | 'warning' | 'error'; text: string } | null>(null)
  const [importingUrl, setImportingUrl] = useState(false)
  const [listName, setListName] = useState('')
  const [m3uUrl, setM3uUrl] = useState('')
  const [xtream, setXtream] = useState({ server: '', username: '', password: '' })
  const [reconnectXtreamList, setReconnectXtreamList] = useState<Playlist | null>(null)
  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([])
  const [remoteOffsets, setRemoteOffsets] = useState<Record<string, number>>({})
  const [remoteHasMore, setRemoteHasMore] = useState(false)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState('')
  const [publicRadioStations, setPublicRadioStations] = useState<PublicRadioStation[]>([])
  const [publicRadioLoading, setPublicRadioLoading] = useState(false)
  const [publicRadioError, setPublicRadioError] = useState('')
  const [refreshingLists, setRefreshingLists] = useState(false)
  const [remoteRefreshKey, setRemoteRefreshKey] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const topSearchRef = useRef<HTMLInputElement>(null)
  const playlistsRef = useRef(playlists)
  const appBackHandlerRef = useRef<() => void>(() => {})

  useEffect(() => {
    playlistsRef.current = playlists
  }, [playlists])

  useEffect(() => {
    if (page !== 'home' && page !== 'events') return
    let cancelled = false
    const loadDiscovery = () => fetch(apiUrl('/api/discovery/today'))
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!cancelled && data) setDiscovery(data as DiscoveryData) })
      .catch(() => {})
    void loadDiscovery()
    const timer = window.setInterval(loadDiscovery, 15 * 60 * 1000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [page])

  useEffect(() => {
    if (page !== 'radio') return
    let cancelled = false
    setPublicRadioLoading(true)
    setPublicRadioError('')
    fetch(apiUrl('/api/radio/stations'))
      .then(async response => {
        if (!response.ok) throw new Error('Não foi possível carregar as rádios públicas agora.')
        return response.json()
      })
      .then(data => {
        if (!cancelled) setPublicRadioStations(Array.isArray(data?.stations) ? data.stations : [])
      })
      .catch(error => {
        if (!cancelled) setPublicRadioError(error instanceof Error ? error.message : 'Não foi possível carregar as rádios públicas agora.')
      })
      .finally(() => { if (!cancelled) setPublicRadioLoading(false) })
    return () => { cancelled = true }
  }, [page])

  useEffect(() => {
    appBackHandlerRef.current = () => {
      const focusedInput = getTvTextInput(document.activeElement)
      if (tvLayout && focusedInput?.dataset.tvEditing === 'true') {
        exitTvInputEditing(focusedInput)
        return
      }
      if (active) {
        closePlayer()
        return
      }
      if (profileChooserOpen) {
        setProfileChooserOpen(false)
        return
      }
      if (selectedSeries) {
        setSelectedSeries(null)
        return
      }
      if (selectedMovie) {
        setSelectedMovie(null)
        return
      }
      if (mobileMenu) {
        setMobileMenu(false)
        return
      }
      if (page !== 'home') {
        setPage('home')
        return
      }
      void CapacitorApp.exitApp().catch(error => console.error('Não foi possível fechar o aplicativo:', error))
    }
  }, [active, profileChooserOpen, selectedSeries, selectedMovie, mobileMenu, page, tvLayout])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    let listener: import('@capacitor/core').PluginListenerHandle | undefined
    void CapacitorApp.addListener('backButton', () => appBackHandlerRef.current())
      .then(handle => {
        if (disposed) {
          void handle.remove().catch(error => console.error('Não foi possível remover o listener do botão Voltar:', error))
        }
        else listener = handle
      })
      .catch(error => console.error('Não foi possível registrar o botão Voltar do Android:', error))
    return () => {
      disposed = true
      if (listener) {
        void listener.remove().catch(error => console.error('Não foi possível remover o listener do botão Voltar:', error))
      }
    }
  }, [])

  useEffect(() => {
    const updateTvLayout = () => setTvLayout(detectTvLayout())
    window.addEventListener('resize', updateTvLayout)
    window.addEventListener('orientationchange', updateTvLayout)
    return () => {
      window.removeEventListener('resize', updateTvLayout)
      window.removeEventListener('orientationchange', updateTvLayout)
    }
  }, [])

  useEffect(() => {
    if (!tvLayout) return

    const onFocusIn = (event: FocusEvent) => {
      const input = getTvTextInput(event.target)
      if (input) prepareTvInputForNavigation(input)
    }
    const onFocusOut = (event: FocusEvent) => {
      const input = getTvTextInput(event.target)
      if (!input || input.dataset.tvEditing !== 'true') return
      input.readOnly = true
      input.dataset.tvEditing = 'false'
    }
    const onPointerDown = (event: PointerEvent) => {
      const input = getTvTextInput(event.target)
      if (!input) return
      input.dataset.tvEditing = 'true'
      input.readOnly = false
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const input = getTvTextInput(document.activeElement)
      if (!input) return
      const key = getRemoteKey(event)
      const editing = input.dataset.tvEditing === 'true'
      if (editing && (key === 'Enter' || key === 'Escape')) {
        event.preventDefault()
        event.stopPropagation()
        exitTvInputEditing(input)
        return
      }
      if (!editing && (key === 'Enter' || key === 'DpadCenter')) {
        event.preventDefault()
        event.stopPropagation()
        input.dataset.tvEditing = 'true'
        input.readOnly = false
        input.focus()
      }
    }

    window.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('focusout', onFocusOut, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('focusout', onFocusOut, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      document.querySelectorAll<TvTextInput>('[data-tv-input="true"]').forEach(input => {
        input.readOnly = false
        delete input.dataset.tvEditing
      })
    }
  }, [tvLayout])

  const allItems = useMemo(() => playlists.reduce<MediaItem[]>(
    (items, playlist) => items.concat(groupSeriesItems(playlist.items, playlist.id.slice(0, 8))),
    []
  ), [playlists])
  const activeProfile = profileStore.profiles.find(profile => profile.id === profileStore.activeProfileId) || profileStore.profiles[0]
  const favorites = activeProfile?.favorites || []
  const remotePlaylists = useMemo(
    () => playlists.filter(playlist => playlist.sessionId && playlist.catalogCounts),
    [playlists]
  )
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])
  const profileItems = useMemo(
    () => activeProfile?.isKids ? allItems.filter(isKidAppropriate) : allItems,
    [activeProfile, allItems]
  )
  const recentItems = useMemo(() => {
    const itemsById = new Map([...profileItems, ...remoteItems].map(item => [item.id, item]))
    return (activeProfile?.recent || []).map(id => itemsById.get(id)).filter((item): item is MediaItem => Boolean(item))
  }, [activeProfile, profileItems, remoteItems])
  const homeItems = useMemo(
    () => activeProfile?.isKids ? remoteItems.filter(isKidAppropriate) : remoteItems,
    [activeProfile, remoteItems]
  )

  const seriesSessionMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const pl of playlists) {
      const sid = extractSessionIdFromPlaylist(pl)
      if (!sid) continue
      for (const item of pl.items) {
        if (item.kind === 'series') map.set(item.id, sid)
      }
    }
    return map
  }, [playlists])

  useEffect(() => {
    let mounted = true
    loadPlaylists().then(items => {
      if (!mounted) return
      playlistsRef.current = items
      setPlaylists(items)
    })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    let active = true
    const kind = page === 'live' || page === 'events' || page === 'radio' ? 'live'
      : page === 'ondemand' ? onDemandKind : 'all'
    const ids = page === 'favorites' ? favorites : undefined
    const query = page === 'search' ? deferredQuery.trim() : ''
    const needsCatalog = remotePlaylists.length > 0 && page !== 'settings' && page !== 'addons' && page !== 'support' &&
      (page !== 'favorites' || Boolean(ids?.length)) && (page !== 'search' || Boolean(query))

    setRemoteError('')
    if (!needsCatalog) {
      setRemoteItems([])
      setRemoteOffsets({})
      setRemoteHasMore(false)
      setRemoteLoading(false)
      return () => { active = false }
    }

    const limit = page === 'home' ? 12 : pageSize
    setRemoteLoading(true)
    Promise.all(remotePlaylists.map(async playlist => {
      const sessionId = playlist.sessionId!
      const result = await fetchXtreamCatalogPage(sessionId, {
        kind,
        offset: 0,
        limit,
        query,
        group: page === 'live' || page === 'ondemand' ? group : undefined,
        ids,
        kids: activeProfile.isKids
      })
      const recentResult = page === 'home' && activeProfile.recent.length
        ? await fetchXtreamCatalogPage(sessionId, {
          kind: 'all',
          offset: 0,
          limit: 24,
          ids: activeProfile.recent,
          kids: activeProfile.isKids
        })
        : null
      return { sessionId, ...result, recentItems: recentResult?.items || [] }
    })).then(results => {
      if (!active) return
      setRemoteItems(results.reduce<MediaItem[]>(
        (items, result) => items.concat(result.items, result.recentItems),
        []
      ))
      setRemoteOffsets(results.reduce<Record<string, number>>((offsets, result) => {
        offsets[result.sessionId] = result.items.length
        return offsets
      }, {}))
      setRemoteHasMore(results.some(result => result.hasMore))
    }).catch(error => {
      if (active) setRemoteError(error instanceof Error ? error.message : 'Não foi possível carregar o catálogo Xtream.')
    }).finally(() => {
      if (active) setRemoteLoading(false)
    })

    return () => { active = false }
  }, [remotePlaylists, page, group, onDemandKind, deferredQuery, favorites, activeProfile.isKids, pageSize, remoteRefreshKey])

  useEffect(() => {
    if (!legacy && !tvLayout) return

    function moveFocus(event: KeyboardEvent) {
      const direction = getSpatialDirection(event)
      if (!direction) return

      const active = document.activeElement as HTMLElement | null
      if (active?.tagName === 'SELECT') return
      if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) {
        const textInput = getTvTextInput(active)
        if (!tvLayout || !textInput || textInput.dataset.tvEditing === 'true') return
      }
      if (active?.getAttribute('role') === 'slider' && (direction === 'left' || direction === 'right')) return

      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
      const scope = dialogs.length ? dialogs[dialogs.length - 1] : document
      const matches = scope.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [role="slider"], [tabindex]:not([tabindex="-1"])')
      const candidates: HTMLElement[] = []
      for (let index = 0; index < matches.length; index++) {
        const candidate = matches[index]
        let visible = candidate.getClientRects().length > 0
        let ancestor: HTMLElement | null = candidate
        while (visible && ancestor) {
          const style = window.getComputedStyle(ancestor)
          visible = ancestor.getAttribute('aria-hidden') !== 'true' &&
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            Number(style.opacity) > 0.05 &&
            style.pointerEvents !== 'none'
          ancestor = ancestor.parentElement
        }
        if (visible && !candidate.matches(':disabled')) candidates.push(candidate)
      }
      if (!candidates.length) return

      const focusCandidate = (candidate: HTMLElement) => {
        const input = getTvTextInput(candidate)
        if (tvLayout && input) prepareTvInputForNavigation(input)
        candidate.focus()
        try {
          candidate.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        } catch {
          candidate.scrollIntoView(false)
        }
      }

      if (!active || candidates.indexOf(active) < 0 || !scope.contains(active)) {
        focusCandidate(candidates[0])
        event.preventDefault()
        return
      }

      const findNeighbor = (pool: HTMLElement[]) => {
        const neighbors = pool.filter(candidate => candidate !== active)
        const currentRect = active.getBoundingClientRect()
        const index = nearestSpatialIndex(currentRect, neighbors.map(candidate => {
          const rect = candidate.getBoundingClientRect()
          return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
        }), direction)
        return index === null ? null : neighbors[index]
      }
      const region = active.closest<HTMLElement>('.sidebar, .topbar, .page-wrap, .app-footer')
      const localNeighbor = region ? findNeighbor(candidates.filter(candidate => region.contains(candidate))) : null
      const nearest = localNeighbor || findNeighbor(candidates)
      if (nearest) {
        event.preventDefault()
        focusCandidate(nearest)
      }
    }

    window.addEventListener('keydown', moveFocus)
    return () => window.removeEventListener('keydown', moveFocus)
  }, [legacy, tvLayout])

  useEffect(() => {
    if (!legacy || !profileChooserOpen) return
    document.querySelector<HTMLElement>('.profiles-overlay .profile-choice')?.focus()
  }, [legacy, profileChooserOpen])

  useEffect(() => {
    try {
      saveProfileStore(profileStore)
      setProfileStorageError('')
    } catch (error) {
      console.error('Não foi possível salvar os perfis:', error)
      setProfileStorageError('Não foi possível salvar os perfis neste dispositivo.')
    }
  }, [profileStore])

  useEffect(() => { setVisibleCount(pageSize) }, [page, deferredQuery, group, onDemandKind, pageSize])

  // Avisos fora da tela "Minhas listas" aparecem como toast e somem sozinhos.
  useEffect(() => {
    if (!message || page === 'settings') return
    const timer = setTimeout(() => setMessage(''), 7000)
    return () => clearTimeout(timer)
  }, [message, page])

  const publicRadioItems = useMemo<MediaItem[]>(() => publicRadioStations.map(station => ({
    id: `radio-browser:${station.stationuuid}`,
    name: station.name,
    url: station.url_resolved,
    group: ['Brasil', station.state, station.tags?.split(',').slice(0, 2).join(' · ')].filter(Boolean).join(' · '),
    logo: station.favicon || undefined,
    kind: 'live'
  })), [publicRadioStations])

  const filtered = useMemo(() => {
    let items = [...profileItems, ...remoteItems, ...(page === 'radio' ? publicRadioItems : [])]
    if (page === 'live') items = items.filter(i => i.kind === 'live')
    if (page === 'events') items = items.filter(i => i.kind === 'live' && EVENT_GROUP_RE.test(`${i.group} ${i.name}`))
    if (page === 'radio') items = items.filter(i => i.id.startsWith('radio-browser:') || i.kind === 'live' && RADIO_GROUP_RE.test(`${i.group} ${i.name}`))
    if (page === 'ondemand') items = items.filter(i => i.kind !== 'live' && (onDemandKind === 'all' || i.kind === onDemandKind))
    if (page === 'favorites') items = items.filter(i => favoriteSet.has(i.id))
    // page === 'search' busca em todos os tipos
    if (group !== 'Todas' && (page === 'live' || page === 'ondemand')) {
      items = items.filter(i => i.group === group)
    }
    if (deferredQuery.trim()) {
      const q = deferredQuery.trim().toLocaleLowerCase()
      items = items.filter(i => i.name.toLocaleLowerCase().includes(q))
    }
    return items
  }, [profileItems, remoteItems, publicRadioItems, page, favoriteSet, group, deferredQuery, onDemandKind])

  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])
  const liveChannels = useMemo(() => {
    const seen = new Set<string>()
    return [...profileItems, ...remoteItems].filter(item => {
      if (item.kind !== 'live' || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  }, [profileItems, remoteItems])

  const groups = useMemo(() => {
    const targetKind = page === 'ondemand' && onDemandKind === 'series' ? 'series'
      : page === 'ondemand' && onDemandKind !== 'all' ? 'movie' : 'live'
    const remoteGroups = remotePlaylists.reduce<string[]>(
      (groups, playlist) => groups.concat(playlist.catalogCategories?.[targetKind] || []),
      []
    )
    return ['Todas', ...Array.from(new Set([
      ...profileItems.filter(i => i.kind === targetKind && (page !== 'ondemand' || onDemandKind !== 'all')).map(i => i.group),
      ...remoteGroups.filter(group => !activeProfile?.isKids || !isAdultContent({ name: '', group }))
    ])).sort()]
  }, [profileItems, remotePlaylists, page, onDemandKind, activeProfile?.isKids])

  const counts = useMemo(() => profileItems.reduce((acc, item) => {
    if (item.kind === 'live') acc.live++
    else if (item.kind === 'movie') acc.movies++
    else if (item.kind === 'series') acc.series++
    return acc
  }, {
    live: remotePlaylists.reduce((total, playlist) => total + (playlist.catalogCounts?.live || 0), 0),
    movies: remotePlaylists.reduce((total, playlist) => total + (playlist.catalogCounts?.movie || 0), 0),
    series: remotePlaylists.reduce((total, playlist) => total + (playlist.catalogCounts?.series || 0), 0)
  }), [profileItems, remotePlaylists])

  function persist(next: Playlist[]) {
    playlistsRef.current = next
    setPlaylists(next)
    void savePlaylists(next).catch(error => {
      console.error('Não foi possível salvar a biblioteca:', error)
      setMessage('Não foi possível salvar a biblioteca.')
    })
  }

  function beginXtreamReconnect(playlist: Playlist) {
    const username = playlist.name.replace(/^.*[—-]\s*/, '').trim()
    setXtream({ server: playlist.source, username, password: '' })
    setXtreamFeedback({ type: 'info', text: 'A sessão temporária expirou. Digite a senha do provedor para renovar esta lista; os itens salvos serão mantidos.' })
    setPage('settings')
    setMessage('Informe novamente a senha Xtream para reconectar a lista existente.')
    window.setTimeout(() => document.getElementById('xtream-password-field')?.focus(), 80)
  }

  async function refreshLists() {
    if (refreshingLists) return
    const currentPlaylists = playlistsRef.current
    if (!currentPlaylists.length) {
      setMessage('Não há listas para atualizar.')
      return
    }

    setRefreshingLists(true)
    setMessage('Atualizando suas listas...')
    const results: PlaylistRefreshResult[] = await Promise.all(currentPlaylists.map(async playlist => {
      try {
        if (playlist.sessionId) {
          const catalog = await refreshXtreamSession(playlist.sessionId, Boolean(playlist.catalogCounts))
          return {
            id: playlist.id,
            refreshedXtream: true,
            update: {
              items: catalog.paged ? playlist.items : preservePlaylistItemIds(playlist.items, catalog.items),
              catalogCounts: catalog.catalogCounts,
              catalogCategories: catalog.catalogCategories
            } satisfies Partial<Playlist>,
            warnings: catalog.warnings || []
          }
        }

        if (/^https?:\/\//i.test(playlist.source)) {
          const content = await fetchM3uViaBackend(playlist.source)
          const items = parseM3U(content, playlist.id.slice(0, 8))
          if (!items.length) throw new Error('O endereço não retornou itens M3U válidos.')
          return {
            id: playlist.id,
            refreshedXtream: false,
            update: { items: preservePlaylistItemIds(playlist.items, items) } satisfies Partial<Playlist>,
            warnings: []
          }
        }

        return { id: playlist.id, refreshedXtream: false, local: true, warnings: [] }
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Erro inesperado ao atualizar.'
        console.error(`Não foi possível atualizar a lista "${playlist.name}":`, error)
        return { id: playlist.id, refreshedXtream: false, error: detail, warnings: [], expiredSession: Boolean(playlist.sessionId && /sess[aã]o xtream expirada|reconecte a lista em minhas listas/i.test(detail)), playlist }
      }
    }))

    try {
      const updates = new Map(results.filter(result => result.update).map(result => [result.id, result.update!]))
      if (updates.size) {
        persist(playlistsRef.current.map(playlist => ({
          ...playlist,
          ...(updates.get(playlist.id) || {})
        })))
      }
      if (results.some(result => result.refreshedXtream && !result.error)) {
        setRemoteRefreshKey(key => key + 1)
      }

      const successful = results.filter(result => result.update).length
      const warnings = results.flatMap(result => result.warnings)
      const failures = results.filter(result => result.error)
      const expiredSessions = failures.filter(result => result.expiredSession)
      if (expiredSessions.length) setReconnectXtreamList(expiredSessions[0].playlist || null)
      const localLists = results.filter(result => result.local).length
      const summary = [
        successful ? `${successful} lista(s) atualizada(s)` : '',
        expiredSessions.length ? `${expiredSessions.length} conta(s) Xtream precisam de reconexao: ${expiredSessions.map(result => result.playlist?.name || 'lista Xtream').join(', ')}. Informe novamente a senha em Ajustes.` : '',
        failures.length > expiredSessions.length ? `${failures.length - expiredSessions.length} falha(s): ${failures.filter(result => !result.expiredSession).map(result => result.error).join(' · ')}` : '',
        warnings.length ? `Avisos do provedor: ${warnings.join(' · ')}` : '',
        localLists ? `${localLists} arquivo(s) local(is) precisam ser importados novamente para receber mudanças` : ''
      ].filter(Boolean).join('. ')
      setMessage(`${summary || 'Nenhuma lista online para atualizar.'}.`)
    } finally {
      setRefreshingLists(false)
    }
  }

  async function loadMoreRemote() {
    if (remoteLoading || !remoteHasMore) return
    const kind = page === 'live' || page === 'events' || page === 'radio' ? 'live'
      : page === 'ondemand' ? onDemandKind : 'all'
    const query = page === 'search' ? deferredQuery.trim() : ''
    const ids = page === 'favorites' ? favorites : undefined
    setRemoteLoading(true)
    setRemoteError('')
    try {
      const results = await Promise.all(remotePlaylists.map(async playlist => {
        const sessionId = playlist.sessionId!
        const result = await fetchXtreamCatalogPage(sessionId, {
          kind,
          offset: remoteOffsets[sessionId] || 0,
          limit: pageSize,
          query,
          group: page === 'live' || page === 'ondemand' ? group : undefined,
          ids,
          kids: activeProfile.isKids
        })
        return { sessionId, ...result }
      }))
      setRemoteItems(current => results.reduce<MediaItem[]>(
        (items, result) => items.concat(result.items),
        current.slice()
      ))
      setRemoteOffsets(current => {
        const next = { ...current }
        for (const result of results) next[result.sessionId] = (current[result.sessionId] || 0) + result.items.length
        return next
      })
      setRemoteHasMore(results.some(result => result.hasMore))
    } catch (error) {
      setRemoteError(error instanceof Error ? error.message : 'Não foi possível carregar mais itens Xtream.')
    } finally {
      setRemoteLoading(false)
    }
  }

  function recordRecent(itemId: string) {
    setProfileStore(current => ({
      ...current,
      profiles: current.profiles.map(profile => profile.id === current.activeProfileId
        ? { ...profile, recent: [itemId, ...profile.recent.filter(id => id !== itemId)].slice(0, 24) }
        : profile)
    }))
  }

  function selectProfile(id: string) {
    if (id !== profileStore.activeProfileId) clearActiveMedia()
    setProfileStore(current => ({ ...current, activeProfileId: id }))
    setProfileChooserOpen(false)
    setPage('home')
    setMobileMenu(false)
  }

  function clearActiveMedia() {
    setSelectedSeries(null)
    setActive(null)
    setEpisodeContext(null)
  }

  function addProfile(profile: Pick<Profile, 'name' | 'avatar' | 'isKids'>) {
    if (profileStore.profiles.length >= MAX_PROFILES) return
    const newProfile: Profile = { ...profile, id: newId(), favorites: [], recent: [] }
    setProfileStore(current => current.profiles.length >= MAX_PROFILES ? current : ({
      ...current,
      profiles: [...current.profiles, newProfile],
      activeProfileId: newProfile.id
    }))
    clearActiveMedia()
    setPage('home')
    setProfileChooserOpen(false)
  }

  function updateProfile(id: string, changes: Partial<Pick<Profile, 'name' | 'avatar' | 'isKids'>>) {
    if (id === profileStore.activeProfileId && changes.isKids !== undefined) clearActiveMedia()
    setProfileStore(current => ({
      ...current,
      profiles: current.profiles.map(profile => profile.id === id ? { ...profile, ...changes } : profile)
    }))
  }

  function removeProfile(id: string) {
    if (id === profileStore.activeProfileId) clearActiveMedia()
    setProfileStore(current => {
      if (current.profiles.length <= 1) return current
      const profiles = current.profiles.filter(profile => profile.id !== id)
      return {
        ...current,
        profiles,
        activeProfileId: current.activeProfileId === id ? profiles[0].id : current.activeProfileId
      }
    })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (selectedSeries) setSelectedSeries(null)
    if (selectedMovie) setSelectedMovie(null)
    if (value.trim() && page !== 'search') setPage('search')
    else if (!value.trim() && page === 'search') setPage('home')
  }

  function addPlaylist(name: string, source: string, items: MediaItem[], sessionId?: string, id?: string) {
    if (!items.length) { setMessage('Nenhum conteúdo válido foi encontrado nesta lista.'); return }
    const canonicalServer = (value: string) => value.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLocaleLowerCase('en-US')
    const existing = sessionId ? playlistsRef.current.find(playlist =>
      playlist.sessionId && playlist.name === name && canonicalServer(playlist.source) === canonicalServer(source)
    ) : undefined
    const playlist: Playlist = {
      id: id || existing?.id || newId(),
      name: name || 'Minha lista',
      source,
      addedAt: existing?.addedAt || Date.now(),
      sessionId,
      items: existing && sessionId ? preservePlaylistItemIds(existing.items, items) : items
    }
    persist(existing
      ? playlistsRef.current.map(saved => saved.id === existing.id ? playlist : saved)
      : [...playlistsRef.current, playlist])
    setMessage(`${items.length} itens importados com sucesso.`)
    setSelectedSeries(null)
    setPage('live')
    window.scrollTo(0, 0)
  }

  async function importFile(file?: File) {
    if (!file) return
    try {
      const content = await readFileAsText(file)
      const pid = newId()
      addPlaylist(listName || file.name.replace(/\.[^.]+$/, ''), file.name, parseM3U(content, pid.slice(0, 8)), undefined, pid)
      setListName('')
    } catch {
      setMessage('Não foi possível ler o arquivo selecionado.')
    }
  }

  async function importUrl() {
    const url = m3uUrl.trim()
    if (!url || importingUrl) return
    if (!/^https?:\/\//i.test(url)) { setMessage('Informe um endereço completo, começando com http:// ou https://.'); return }
    setImportingUrl(true)
    setMessage('Baixando e processando a lista...')
    try {
      let content: string
      try {
        content = await fetchM3uViaBackend(url)
      } catch (backendError) {
        // Plano B: direto do navegador (só funciona se o servidor liberar CORS).
        try {
          const response = await fetch(url)
          if (!response.ok) throw new Error('HTTP')
          content = await response.text()
        } catch {
          throw backendError
        }
      }
      const pid = newId()
      addPlaylist(listName || 'Lista por URL', url, parseM3U(content, pid.slice(0, 8)), undefined, pid)
      setM3uUrl(''); setListName('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível buscar a lista. Baixe o arquivo M3U e importe-o pelo computador.')
    } finally {
      setImportingUrl(false)
    }
  }

  async function importXtream() {
    if (connectingXtream) return
    if (!xtream.server.trim() || !xtream.username.trim() || !xtream.password) {
      setXtreamFeedback({ type: 'error', text: 'Preencha servidor, usuário e senha para continuar.' })
      return
    }
    setConnectingXtream(true)
    setXtreamFeedback({ type: 'info', text: 'Validando acesso e consultando canais, filmes e séries...' })
    try {
      const catalog = await connectXtream(xtream, legacy)
      if (catalog.paged && catalog.catalogCounts && catalog.catalogCategories) {
        const normalizeServer = (value: string) => value.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLocaleLowerCase('en-US')
        const source = xtream.server.trim().replace(/\/+$/, '')
        const existing = playlistsRef.current.find(playlist =>
          playlist.sessionId && playlist.name.endsWith(xtream.username.trim()) && normalizeServer(playlist.source) === normalizeServer(source)
        )
        const playlist: Playlist = {
          id: existing?.id || newId(),
          name: `Xtream — ${xtream.username.trim()}`,
          source,
          addedAt: existing?.addedAt || Date.now(),
          sessionId: catalog.sessionId,
          catalogCounts: catalog.catalogCounts,
          catalogCategories: catalog.catalogCategories,
          items: existing?.items || []
        }
        persist(existing
          ? playlistsRef.current.map(saved => saved.id === existing.id ? playlist : saved)
          : [...playlistsRef.current, playlist])
        setPage('live')
        setGroup('Todas')
        setMessage('Conta Xtream conectada. Carregando canais em partes.')
      } else {
        addPlaylist(`Xtream — ${xtream.username.trim()}`, xtream.server.trim().replace(/\/$/, ''), catalog.items, catalog.sessionId)
      }
      setReconnectXtreamList(null)
      const warningText = catalog.warnings?.length ? ` Catálogo parcial: ${catalog.warnings.join('; ')}.` : ''
      setXtreamFeedback({
        type: warningText ? 'warning' : 'success',
        text: `Conexão concluída: ${catalog.liveCount} canais, ${catalog.movieCount} filmes e ${catalog.seriesCount} séries encontrados. Conta: ${catalog.accountStatus}${catalog.expiration ? ` · Validade: ${catalog.expiration}` : ''}.${warningText}`
      })
      setXtream({ server: '', username: '', password: '' })
    } catch (error) {
      setXtreamFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível concluir a conexão Xtream.'
      })
    } finally {
      setConnectingXtream(false)
    }
  }

  function toggleFavorite(item: MediaItem) {
    setProfileStore(current => ({
      ...current,
      profiles: current.profiles.map(profile => {
        if (profile.id !== current.activeProfileId) return profile
        const next = profile.favorites.includes(item.id)
          ? profile.favorites.filter(id => id !== item.id)
          : [...profile.favorites, item.id]
        return { ...profile, favorites: next }
      })
    }))
  }

  function removePlaylist(id: string) {
    const target = playlists.find(p => p.id === id)
    const next = playlists.filter(p => p.id !== id)
    const sid = extractSessionIdFromPlaylist(target)
    if (sid && !next.some(p => extractSessionIdFromPlaylist(p) === sid)) void removeXtreamSession(sid)
    persist(next)
    setSelectedSeries(null)
    setMessage('Lista removida.')
  }

  function closePlayer() {
    setActive(null)
    setEpisodeContext(null)
    if (tvLayout) releaseTvFullscreen()
  }

  function handleSelectMedia(item: MediaItem) {
    recordRecent(item.id)
    if (item.id.startsWith('radio-browser:')) {
      const stationId = item.id.slice('radio-browser:'.length)
      void fetch(apiUrl(`/api/radio/click/${stationId}`)).catch(() => {})
    }
    if (item.kind === 'series') {
      if (item.embeddedSeries || item.streamId) { setSelectedSeries(item); return }
      if (item.url) {
        setEpisodeContext(null)
        if (tvLayout) requestTvFullscreen()
        setActive(buildPlayableItem(item))
        return
      }
    }
    if (item.kind === 'movie') {
      setSelectedMovie(item)
      return
    }
    setEpisodeContext(null)
    if (tvLayout) requestTvFullscreen()
    setActive(buildPlayableItem(item))
  }

  function handlePlaySeriesEpisode(playableEpisode: MediaItem, ctx: { details: SeriesDetails; episode: SeriesEpisode }) {
    if (!selectedSeries) return
    recordRecent(selectedSeries.id)
    setEpisodeContext({ details: ctx.details, episode: ctx.episode, seriesItem: selectedSeries })
    if (tvLayout) requestTvFullscreen()
    setActive(buildPlayableItem(playableEpisode))
  }

  function handleSelectEpisodeFromPlayer(seasonNumber: number, episodeId: string) {
    if (!episodeContext) return
    const { details, seriesItem } = episodeContext
    recordRecent(seriesItem.id)
    const ep = details.episodesBySeason[String(seasonNumber)]?.find(e => e.id === episodeId)
    if (!ep) return
    const playable = {
      id: `xt-ep-${ep.id}`, streamId: ep.id, sessionId: seriesItem.sessionId || seriesSessionMap.get(seriesItem.id),
      name: `${details.name || seriesItem.name} — T${String(ep.season).padStart(2, '0')}E${String(ep.episodeNum).padStart(2, '0')} · ${ep.title}`,
      url: ep.url, group: `${seriesItem.group} · Temporada ${ep.season}`, logo: ep.cover || details.cover || seriesItem.logo,
      kind: 'movie' as const, extension: ep.extension, plot: ep.plot
    }
    setEpisodeContext({ details, episode: ep, seriesItem })
    setActive(buildPlayableItem(playable))
  }

  const nextEpisodeInfo = useMemo(() => {
    if (!episodeContext) return null
    const { details, episode } = episodeContext
    const sequence = details.seasons.flatMap(season => details.episodesBySeason[String(season.seasonNumber)] || [])
    const index = sequence.findIndex(item => item.id === episode.id)
    return index >= 0 ? sequence[index + 1] || null : null
  }, [episodeContext])

  const previousEpisodeInfo = useMemo(() => {
    if (!episodeContext) return null
    const { details, episode } = episodeContext
    const sequence = details.seasons.flatMap(season => details.episodesBySeason[String(season.seasonNumber)] || [])
    const index = sequence.findIndex(item => item.id === episode.id)
    return index > 0 ? sequence[index - 1] : null
  }, [episodeContext])

  const liveChannelIndex = active?.kind === 'live' ? liveChannels.findIndex(channel => channel.id === active.id) : -1
  const previousLiveChannel = liveChannelIndex > 0 ? liveChannels[liveChannelIndex - 1] : null
  const nextLiveChannel = liveChannelIndex >= 0 ? liveChannels[liveChannelIndex + 1] || null : null

  function playPreviousEpisode() {
    if (!previousEpisodeInfo) return
    handleSelectEpisodeFromPlayer(previousEpisodeInfo.season, previousEpisodeInfo.id)
  }

  function playNextEpisode() {
    if (!episodeContext || !nextEpisodeInfo) return
    handleSelectEpisodeFromPlayer(nextEpisodeInfo.season, nextEpisodeInfo.id)
  }

  function playLiveChannel(channel: MediaItem | null) {
    if (!channel) return
    recordRecent(channel.id)
    setActive(buildPlayableItem(channel))
  }

  function navigateTo(target: Page) {
    setPage(target)
    setGroup('Todas')
    setSelectedSeries(null)
    setSelectedMovie(null)
    setMobileMenu(false)
    setMobileSearchOpen(false)
  }

  const title = selectedSeries ? selectedSeries.name : selectedMovie ? selectedMovie.name : page === 'search' ? 'Resultados da busca' : page === 'settings' ? 'Ajustes' : page === 'addons' ? 'Addons e Debrid' : nav.find(n => n.id === page)?.label || 'Início'
  const featured = profileItems.find(i => i.kind === 'live') || profileItems[0]
  const catalogTitles = useMemo(() => [...profileItems, ...homeItems], [profileItems, homeItems])
  const spotlightEntries = useMemo<SpotlightEntry[]>(() => {
    const byTitle = (name: string, kind: 'movie' | 'series') => catalogTitles.find(item => item.kind === kind && (item.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()) || name.toLocaleLowerCase().includes(item.name.toLocaleLowerCase())))
    const movieTrend = activeProfile?.isKids ? undefined : discovery?.trending.find(item => item.kind === 'movie')
    const seriesTrend = activeProfile?.isKids ? undefined : discovery?.trending.find(item => item.kind === 'series')
    const fallbackMovie = catalogTitles.find(item => item.kind === 'movie')
    const fallbackSeries = catalogTitles.find(item => item.kind === 'series')
    const event = discovery?.events[0]
    const entries: SpotlightEntry[] = []
    if (movieTrend || fallbackMovie) entries.push({ key: 'movie', title: movieTrend?.title || fallbackMovie!.name, badge: 'FILMES EM ALTA', description: movieTrend?.overview || fallbackMovie?.plot || 'Descubra este título nas suas listas.', image: movieTrend?.backdrop || movieTrend?.poster || fallbackMovie?.backdrop || fallbackMovie?.logo, media: byTitle(movieTrend?.title || fallbackMovie!.name, 'movie') || fallbackMovie })
    if (seriesTrend || fallbackSeries) entries.push({ key: 'series', title: seriesTrend?.title || fallbackSeries!.name, badge: 'SÉRIES DO MOMENTO', description: seriesTrend?.overview || fallbackSeries?.plot || 'Continue sua próxima série nas suas listas.', image: seriesTrend?.backdrop || seriesTrend?.poster || fallbackSeries?.backdrop || fallbackSeries?.logo, media: byTitle(seriesTrend?.title || fallbackSeries!.name, 'series') || fallbackSeries })
    if (event) entries.push({ key: `event-${event.id}`, title: `${event.homeTeam} x ${event.awayTeam}`, badge: 'AO VIVO · ESPORTE', description: `${event.league} · ${formatMatchTime(event)}`, image: '', event })
    else entries.push({ key: 'football', title: 'Jogos de futebol de hoje', badge: 'AO VIVO · ESPORTE', description: 'Confira a agenda de futebol e encontre os canais disponíveis.', image: featured?.logo, event: undefined })
    return entries
  }, [catalogTitles, discovery, featured, activeProfile?.isKids])

  useEffect(() => {
    if (page !== 'home' || spotlightEntries.length < 2) return
    const timer = window.setInterval(() => setSpotlightIndex(index => (index + 1) % spotlightEntries.length), 8000)
    return () => window.clearInterval(timer)
  }, [page, spotlightEntries.length])
  useEffect(() => { setSpotlightIndex(index => spotlightEntries.length ? index % spotlightEntries.length : 0) }, [spotlightEntries.length])
  const activeSpotlight = spotlightEntries[spotlightIndex]

  function openDiscoverySearch(value: string) {
    setSelectedMovie(null)
    setSelectedSeries(null)
    setQuery(value)
    setPage('search')
    setMobileSearchOpen(false)
  }

  return (
    <div className={`app-shell${legacy || ipadMode ? ' app-shell--legacy' : ''}${tvLayout ? ' app-shell--tv' : ''}`}>
      {!legacy && !ipadMode && <StartupSplash onReady={() => setAppReady(true)} legacy={legacy} ipadMode={ipadMode} />}
      {appReady && (
        <>
          <main className="main-content">
          <header className="topbar">
          <div className="brand"></div>
          <button className="mobile-menu icon-btn" onClick={() => setMobileMenu(value => !value)} aria-label={mobileMenu ? 'Fechar menu' : 'Abrir menu'}>{mobileMenu ? <X /> : <Menu />}</button>
          <div className={`search-box top-search${mobileSearchOpen ? ' mobile-search-expanded' : ''}`}>
            <input ref={topSearchRef} data-tv-input="true" value={query} onChange={e => handleSearchChange(e.target.value)} placeholder="Buscar canais, filmes e séries..." />
            {query && <button onClick={() => handleSearchChange('')} aria-label="Limpar busca"><X size={14} /></button>}
          </div>
          <nav className={`primary-nav${mobileMenu ? ' open' : ''}`} aria-label="Navegação principal">
            {nav.map(item => (
              <button key={item.id} className={`nav-item${item.id === 'support' ? ' nav-item--support' : ''} ${page === item.id && !selectedSeries ? 'selected' : ''}`} onClick={() => { navigateTo(item.id); setMobileMenu(false) }} title={item.id === 'support' ? 'Apoie o NEXA TV' : item.label} aria-label={item.id === 'support' ? 'Apoie o NEXA TV' : item.label}>
                <item.icon size={18} /><span>{item.id === 'support' ? 'Apoie' : item.id === 'ondemand' ? 'Filmes / Series' : item.label}</span>
                {item.id === 'live' && counts.live > 0 && <small>{counts.live}</small>}
              </button>
            ))}
          </nav>
          <button className="mobile-search-toggle" aria-label={mobileSearchOpen ? 'Fechar busca' : 'Abrir busca'} onClick={() => {
            const open = !mobileSearchOpen
            setMobileSearchOpen(open)
            if (open) window.setTimeout(() => topSearchRef.current?.focus(), 0)
          }}></button>
          <div className="top-actions">
            <button
              className="profile-menu-trigger"
              onClick={() => setProfileChooserOpen(true)}
              title={`Perfil: ${activeProfile.name} (trocar)`}
              aria-label={`Perfil: ${activeProfile.name}. Trocar perfil`}
            >
              <span className="profile-menu-avatar">{activeProfile.avatar}</span>
              <span className="profile-menu-name">{activeProfile.name}</span>
            </button>
            <button
              className="refresh-list-btn"
              onClick={() => void refreshLists()}
              disabled={refreshingLists}
              tabIndex={0}
              aria-label={refreshingLists ? 'Atualizando listas' : 'Recarregar listas'}
              title={refreshingLists ? 'Atualizando listas...' : 'Recarregar listas'}
            >
              <RefreshCw size={17} className={refreshingLists ? 'spin' : ''} />
              <span>{refreshingLists ? 'Atualizando' : 'Recarregar lista'}</span>
            </button>
            <button className={`settings-menu-trigger${page === 'settings' || page === 'addons' ? ' selected' : ''}`} onClick={() => navigateTo('settings')} aria-label="Ajustes" title="Ajustes"><Settings size={20} /></button>
          </div>
        </header>

        {profileStorageError && <div className="profile-storage-error" role="alert">{profileStorageError}</div>}
        {remoteError && <div className="notice" role="alert"><span>{remoteError}</span><button onClick={() => setRemoteError('')}><X size={16} /></button></div>}

        {selectedMovie ? (
          <section className="page-wrap movie-details-wrap">
            <MovieDetails movie={selectedMovie} isFavorite={favoriteSet.has(selectedMovie.id)} onFavorite={toggleFavorite} onClose={() => setSelectedMovie(null)} onPlay={() => {
              const movie = selectedMovie
              setSelectedMovie(null)
              if (tvLayout) requestTvFullscreen()
              setActive(buildPlayableItem(movie))
            }} />
          </section>
        ) : selectedSeries ? (
          <section className="page-wrap">
            <SeriesModal
              series={selectedSeries} sessionId={selectedSeries.sessionId || seriesSessionMap.get(selectedSeries.id)} isFavorite={favoriteSet.has(selectedSeries.id)}
              onToggleFavorite={toggleFavorite} onPlayEpisode={handlePlaySeriesEpisode} onGoToSettings={() => navigateTo('settings')} onClose={() => setSelectedSeries(null)}
            />
          </section>
        ) : (
          <>
            {page === 'home' && (
              <section className="page-wrap home-page">
                {activeProfile.isKids && (
                  <div className="kids-safety-note"><ShieldCheck size={16} /> Modo Kids: somente conteúdos com classificação indicativa confiável de até 12 anos.</div>
                )}
                <div className="hero spotlight-hero" style={activeSpotlight?.image ? { backgroundImage: `linear-gradient(90deg,#07131cee 0%,#09121dcc 45%,#0a111b55 100%),url("${activeSpotlight.image}")` } : undefined}>
                  <div className="hero-content">
                    <div className="eyebrow"><span className={activeSpotlight?.key.startsWith('event') || activeSpotlight?.key === 'football' ? 'live-dot' : ''} /> {activeSpotlight?.badge || `NEXA TV · PERFIL ${activeProfile.name.toLocaleUpperCase('pt-BR')}`}</div>
                    <h1 style={{ width: '195px', height: '24px', fontSize: '20px' }}>{activeSpotlight?.title || 'O que vamos assistir?'}<br /><em>{activeSpotlight?.key === 'movie' ? 'Filmes em alta' : activeSpotlight?.key === 'series' ? 'Séries populares' : 'Acompanhe ao vivo'}</em></h1>
                    <p>{activeSpotlight?.description || 'Filmes, séries e canais das suas listas.'}</p>
                    <div className="hero-buttons">
                      <button className="primary-btn" onClick={() => activeSpotlight?.media ? handleSelectMedia(activeSpotlight.media) : activeSpotlight?.event ? openDiscoverySearch(activeSpotlight.event.homeTeam) : activeSpotlight?.key === 'movie' || activeSpotlight?.key === 'series' ? openDiscoverySearch(activeSpotlight.title) : navigateTo('events')}><Play size={17} fill="currentColor" /> {activeSpotlight?.media ? activeSpotlight.media.kind === 'movie' ? 'Ver detalhes' : 'Abrir série' : activeSpotlight?.event ? 'Buscar canal' : activeSpotlight?.key === 'movie' || activeSpotlight?.key === 'series' ? 'Buscar no catálogo' : 'Ver eventos'}</button>
                      <button className="secondary-btn" onClick={() => navigateTo(activeSpotlight?.key.startsWith('event') || activeSpotlight?.key === 'football' ? 'events' : 'ondemand')}><Film size={17} /> Explorar catálogo</button>
                    </div>
                  </div>
                  <div className="spotlight-controls">
                    <button className="spotlight-arrow" aria-label="Destaque anterior" onClick={() => setSpotlightIndex(index => (index - 1 + spotlightEntries.length) % spotlightEntries.length)}><ChevronLeft /></button>
                    <div className="spotlight-dots">{spotlightEntries.map((entry, index) => <>
                      <img src="/vce-placeholder.svg" alt="" style={{ width: '100%', maxWidth: '448px', height: 'auto', borderRadius: '8px' }} />
                      <button style={{ marginLeft: '1px' }} key={entry.key} aria-label={`Destaque ${index + 1}: ${entry.title}`} aria-current={index === spotlightIndex} className={index === spotlightIndex ? 'active' : ''} onClick={() => setSpotlightIndex(index)} />
                    </>)}</div>
                    <button className="spotlight-arrow" aria-label="Próximo destaque" onClick={() => setSpotlightIndex(index => (index + 1) % spotlightEntries.length)}><ChevronRight /></button>
                  </div>
                </div>

                {discovery?.events.length ? <>
                  <SectionHeading title="Jogos de Hoje" subtitle={`${discovery.events.length} partida(s) · horários de Brasília`} />
                  <div className="event-card-rail">{discovery.events.slice(0, 8).map(event => {
                    const related = profileItems.find(item => item.kind === 'live' && `${item.name} ${item.group}`.toLocaleLowerCase().includes(event.league.toLocaleLowerCase().split(' ')[0]))
                    return <article className="event-card" key={event.id}>
                      <div className="event-card-league"><Trophy size={14} /> {event.league}</div>
                      <div className="event-card-teams">{event.homeBadge && <img src={event.homeBadge} alt="" loading="lazy" />}<b>{event.homeTeam}</b><span>×</span><b>{event.awayTeam}</b>{event.awayBadge && <img src={event.awayBadge} alt="" loading="lazy" />}</div>
                      <div className="event-card-time">{formatMatchTime(event)}</div>
                      <button className="secondary-btn" onClick={() => related ? handleSelectMedia(related) : openDiscoverySearch(event.homeTeam)}>{related ? 'Assistir no canal' : 'Buscar na TV ao vivo'}</button>
                    </article>
                  })}</div>
                </> : null}

                {!activeProfile.isKids && (
                  <>
                    <SectionHeading title="Ao vivo agora" subtitle={`${counts.live} canais disponíveis`} />
                    {[...profileItems, ...homeItems].some(item => item.kind === 'live') ? (
                      <MediaGrid className="home-live-rail" items={[...new Map([...profileItems, ...homeItems].filter(item => item.kind === 'live').map(item => [item.id, item])).values()].slice(0, 12)} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} />
                    ) : <div className="empty-inline">Adicione uma lista para ver seus canais ao vivo.</div>}
                  </>
                )}

                {recentItems.length > 0 && (
                  <>
                    <SectionHeading title="Vistos recentemente" subtitle={`Perfil ${activeProfile.name}`} />
                    <MediaGrid items={recentItems.slice(0, 12)} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} />
                  </>
                )}
                <SectionHeading title="Filmes em Destaque" subtitle="Filmes das suas listas e tendências da semana." />
                {[...new Map(catalogTitles.filter(item => item.kind === 'movie').map(item => [item.id, item])).values()].length ? <MediaGrid className="home-demand-rail" items={[...new Map(catalogTitles.filter(item => item.kind === 'movie').map(item => [item.id, item])).values()].slice(0, 16)} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} /> : remoteLoading ? (
                  <div className="empty-inline" role="status">Carregando itens do catálogo...</div>
                ) : activeProfile.isKids ? (
                  <div className="empty-inline">Nenhum conteúdo com classificação confiável de até 12 anos foi encontrado. Confira as classificações fornecidas pela sua lista.</div>
                ) : <EmptyState onAdd={() => navigateTo('settings')} />}
                {!activeProfile.isKids && <>
                  <SectionHeading title="Séries Populares" subtitle="Continue de onde parou ou descubra uma nova série." />
                  {[...new Map(catalogTitles.filter(item => item.kind === 'series').map(item => [item.id, item])).values()].length ? <MediaGrid className="home-demand-rail" items={[...new Map(catalogTitles.filter(item => item.kind === 'series').map(item => [item.id, item])).values()].slice(0, 16)} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} /> : <div className="empty-inline">Suas listas ainda não têm séries disponíveis.</div>}
                </>}
                {featured && <div className="home-note"><ShieldCheck size={17} /> Suas listas são armazenadas neste dispositivo. O NEXA TV não fornece canais ou conteúdos.</div>}
              </section>
            )}

            {page !== 'home' && page !== 'settings' && page !== 'addons' && page !== 'support' && (
              <section className="page-wrap">
                {activeProfile.isKids && (
                  <div className="kids-safety-note"><ShieldCheck size={16} /> Modo Kids: canais ao vivo e conteúdos sem classificação confiável ficam ocultos.</div>
                )}
                <div className="page-heading">
                  <div>
                    <div className="eyebrow">{page === 'events' ? 'ESPORTES E EVENTOS' : page === 'radio' ? 'ÁUDIO AO VIVO' : page === 'ondemand' ? 'FILMES E SÉRIES' : 'SUA BIBLIOTECA'}</div>
                    <h1>{title}</h1>
                    <p>
                      {page === 'search' ? `Resultados para “${deferredQuery.trim()}” em canais, filmes e séries.` : page === 'live' ? 'Explore seus canais e categorias.' : page === 'events' ? 'Canais de esportes e eventos encontrados nas suas listas.' : page === 'radio' ? 'Estações de rádio identificadas nas suas listas.' : page === 'ondemand' ? 'Filmes e séries disponíveis nas suas listas.' : page === 'favorites' ? 'Seus conteúdos favoritos em um só lugar.' : 'Descubra os conteúdos disponíveis nas suas listas.'}
                    </p>
                  </div>
                  <div className="result-count">{filtered.length} conteúdo(s)</div>
                </div>

                {page === 'events' && <div className="catalog-info-note">A lista atual não fornece programação EPG. Esta área mostra canais classificados como esportes ou eventos.</div>}
                {page === 'events' && discovery?.events.length ? <>
                  <SectionHeading title="Jogos de Hoje" subtitle={`${discovery.events.length} partidas · horário de Brasília`} />
                  <div className="event-card-rail">{discovery.events.map(event => {
                    const broadcastChannels = event.broadcastChannels || []
                    const related = liveChannels.filter(item => broadcastChannels.some(name => `${item.name} ${item.group}`.toLocaleLowerCase().includes(name.toLocaleLowerCase()) || name.toLocaleLowerCase().includes(item.name.toLocaleLowerCase())))
                    const isSelected = selectedEventId === event.id
                    return <article className="event-card" key={event.id}>
                      <div className="event-card-league"><Trophy size={14} /> {event.league}</div>
                      <div className="event-card-teams">{event.homeBadge && <img src={event.homeBadge} alt="" loading="lazy" />}<b>{event.homeTeam}</b><span>×</span><b>{event.awayTeam}</b>{event.awayBadge && <img src={event.awayBadge} alt="" loading="lazy" />}</div>
                      <div className="event-card-time">{formatMatchTime(event)}</div>
                      <button className="secondary-btn" onClick={() => setSelectedEventId(isSelected ? '' : event.id)}>{isSelected ? 'Ocultar canais' : 'Ver canais da partida'}</button>
                      {isSelected && <div className="event-broadcast-list">
                        {broadcastChannels.length > 0 ? <><small>Transmissão informada pela agenda</small>{broadcastChannels.map(channel => <div className="event-broadcast-row" key={channel}><span>{channel}</span>{related.find(item => `${item.name} ${item.group}`.toLocaleLowerCase().includes(channel.toLocaleLowerCase()) || channel.toLocaleLowerCase().includes(item.name.toLocaleLowerCase())) && <button className="secondary-btn" onClick={() => handleSelectMedia(related.find(item => `${item.name} ${item.group}`.toLocaleLowerCase().includes(channel.toLocaleLowerCase()) || channel.toLocaleLowerCase().includes(item.name.toLocaleLowerCase()))!)}>Abrir canal</button>}</div>)}</>
                          : <><small>A agenda não informou a emissora desta partida. Canais de esporte disponíveis na sua lista:</small>{liveChannels.filter(item => /sport|esporte|futebol|football|premiere|espn|fox|band|globo|dazn/i.test(`${item.name} ${item.group}`)).slice(0, 8).map(item => <div className="event-broadcast-row" key={item.id}><span>{item.name}</span><button className="secondary-btn" onClick={() => handleSelectMedia(item)}>Abrir canal</button></div>)}{!liveChannels.some(item => /sport|esporte|futebol|football|premiere|espn|fox|band|globo|dazn/i.test(`${item.name} ${item.group}`)) && <span>Nenhum canal esportivo encontrado na lista conectada.</span>}</>}
                      </div>}
                    </article>
                  })}</div>
                </> : page === 'events' && <div className="catalog-info-note">Não há partidas de futebol retornadas para hoje. A agenda é atualizada automaticamente quando os dados estão disponíveis.</div>}
                {page === 'events' && !activeProfile.isKids && discovery?.trending.length ? <>
                  <SectionHeading title="Filmes e Séries do Momento" subtitle="Tendências da semana · busque na sua lista" />
                  <div className="discovery-card-rail">{discovery.trending.slice(0, 16).map(item => <article className="discovery-title-card" key={`${item.kind}-${item.id}`}>
                    <button className="discovery-title-art" onClick={() => openDiscoverySearch(item.title)} style={item.poster ? { backgroundImage: `url("${item.poster}")` } : undefined} aria-label={`Buscar ${item.title}`} />
                    <div><b>{item.title}</b><small>{item.kind === 'series' ? 'Série' : 'Filme'}{item.year ? ` · ${item.year}` : ''}{item.rating ? ` · ★ ${item.rating.toFixed(1)}` : ''}</small></div>
                    <button className="secondary-btn" onClick={() => openDiscoverySearch(item.title)}>Buscar no catálogo</button>
                  </article>)}</div>
                </> : page === 'events' && !activeProfile.isKids && !discovery?.tmdbEnabled ? <div className="catalog-info-note">Para tendências de filmes e séries, configure TMDB_API_KEY no ambiente do servidor. Canais e títulos das suas listas continuam disponíveis abaixo.</div> : null}
                {page === 'radio' && <div className="catalog-info-note">Estações públicas do Brasil com nome e capa fornecidos pelo Radio Browser. A disponibilidade depende de cada emissora.{publicRadioError ? ` ${publicRadioError}` : ''}</div>}

                {page === 'ondemand' && (
                  <div className="category-row demand-kind-row" aria-label="Tipo de conteúdo">
                    {([{ id: 'all', label: 'Tudo' }, { id: 'movie', label: 'Filmes' }, { id: 'series', label: 'Séries' }] as const).map(option => (
                      <button key={option.id} className={`category-chip ${onDemandKind === option.id ? 'active' : ''}`} onClick={() => { setOnDemandKind(option.id); setGroup('Todas') }}>{option.label}</button>
                    ))}
                  </div>
                )}

                {(page === 'live' || page === 'ondemand' && onDemandKind !== 'all') && groups.length > 1 && (
                  <div className="category-row">
                    {groups.map(g => (
                      <button key={g} className={`category-chip ${group === g ? 'active' : ''}`} onClick={() => setGroup(g)}>{g}</button>
                    ))}
                  </div>
                )}

                {filtered.length ? (
                  <>
                    <MediaGrid className={page === 'radio' ? 'radio-stations-grid' : ''} items={visibleItems} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} />
                    {(visibleCount < filtered.length || remoteHasMore) && (
                      <button className="load-more-btn" disabled={remoteLoading} onClick={() => {
                        setVisibleCount(n => n + pageSize)
                        void loadMoreRemote()
                      }}>
                        {remoteLoading ? 'Carregando...' : 'Carregar mais'}
                      </button>
                    )}
                  </>
                ) : remoteLoading || page === 'radio' && publicRadioLoading ? (
                  <div className="empty-inline" role="status">Carregando itens do catálogo...</div>
                ) : (
                  <div className="empty-state">
                    <div className="empty-icon"><Tv /></div>
                    <h3>{activeProfile.isKids ? 'Nenhum conteúdo liberado neste perfil' : page === 'events' ? 'Nenhum canal de eventos identificado' : page === 'radio' ? 'Nenhuma rádio identificada' : 'Nenhum conteúdo encontrado'}</h3>
                    <p>{activeProfile.isKids ? 'O modo Kids mostra somente filmes e séries com classificação indicativa confiável de até 12 anos. Conteúdos sem classificação e canais ao vivo ficam ocultos.' : page === 'events' ? 'Confira se sua lista usa categorias como Esportes, Futebol ou Eventos. Programação de partidas exige um guia EPG.' : page === 'radio' ? 'Confira se sua lista identifica as estações como rádio, FM ou AM.' : 'Adicione uma lista IPTV ou ajuste sua busca.'}</p>
                    {!activeProfile.isKids && (remoteLoading
                      ? <p>Carregando catálogo Xtream...</p>
                      : <button className="primary-btn" onClick={() => navigateTo('settings')}><Plus size={16} /> Adicionar lista</button>)}
                  </div>
                )}
              </section>
            )}

            {page === 'settings' && (
              <section className="page-wrap">
                <div className="page-heading"><div><div className="eyebrow">NEXA TV · AJUSTES</div><h1>Ajustes</h1><p>Listas, conteúdo e integrações deste dispositivo.</p></div></div>
                {message && <div className="notice"><span>{message}</span><button onClick={() => setMessage('')}><X size={16} /></button></div>}
                {reconnectXtreamList && <div className="notice reconnect-notice" role="alert"><span>A conexão de <b>{reconnectXtreamList.name}</b> expirou no servidor. A lista continua salva. Digite novamente a senha Xtream para recuperar canais, filmes e séries.</span><button className="secondary-btn" onClick={() => beginXtreamReconnect(reconnectXtreamList)}>Reconectar lista</button></div>}

                <SectionHeading title="Listas e conteúdo" subtitle="Conecte fontes que você tem autorização para utilizar." />
                <button className="addons-entry-card" onClick={() => navigateTo('addons')}>
                  <span className="settings-icon"><Link2 /></span>
                  <span><b>Addons Stremio e Debrid</b><small>Gerencie manifestos e credenciais de serviços compatíveis.</small></span>
                  <span className="quick-arrow">›</span>
                </button>

                <div className="settings-grid">
                  <div className="settings-card">
                    <div className="settings-card-head"><span className="settings-icon"><Upload /></span><div><h3>Importar arquivo M3U</h3><p>Selecione um arquivo .m3u ou .m3u8 do seu computador.</p></div></div>
                    <label className="field-label">Nome da lista (opcional)</label>
                    <input data-tv-input="true" className="field" value={listName} onChange={e => setListName(e.target.value)} placeholder="Ex.: Minha TV" />
                    <input ref={fileRef} type="file" accept=".m3u,.m3u8,.txt" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void importFile(f) }} />
                    <button className="primary-btn full-btn" onClick={() => fileRef.current?.click()}><Upload size={17} /> Escolher arquivo</button>
                  </div>

                  <div className="settings-card">
                    <div className="settings-card-head"><span className="settings-icon"><Link2 /></span><div><h3>Adicionar por URL</h3><p>Informe o endereço direto de uma lista M3U.</p></div></div>
                    <label className="field-label">Nome da lista</label>
                    <input data-tv-input="true" className="field" value={listName} onChange={e => setListName(e.target.value)} placeholder="Ex.: Lista pessoal" />
                    <label className="field-label">URL M3U</label>
                    <input data-tv-input="true" className="field" value={m3uUrl} onChange={e => setM3uUrl(e.target.value)} placeholder="https://servidor.com/lista.m3u" />
                    <button className="primary-btn full-btn" onClick={importUrl} disabled={importingUrl}><Plus size={17} /> {importingUrl ? 'Baixando lista...' : 'Conectar lista'}</button>
                  </div>

                  <div className="settings-card xtream-card">
                    <div className="settings-card-head"><span className="settings-icon"><MonitorPlay /></span><div><h3>Xtream Codes API</h3><p>Conecte usando os dados fornecidos pelo seu provedor autorizado.</p></div></div>
                    <label className="field-label">URL do servidor</label>
                    <input data-tv-input="true" className="field" value={xtream.server} onChange={e => setXtream({ ...xtream, server: e.target.value })} placeholder="https://servidor.com:8080" />
                    <div className="field-row">
                      <div><label className="field-label">Usuário</label><input data-tv-input="true" className="field" value={xtream.username} onChange={e => setXtream({ ...xtream, username: e.target.value })} placeholder="Usuário" /></div>
                      <div><label className="field-label">Senha</label><input id="xtream-password-field" data-tv-input="true" className="field" type="password" value={xtream.password} onChange={e => setXtream({ ...xtream, password: e.target.value })} placeholder="Senha" /></div>
                    </div>
                    <button className="primary-btn full-btn" onClick={importXtream} disabled={connectingXtream}><Plus size={17} /> {connectingXtream ? 'Conectando e importando...' : 'Conectar Xtream'}</button>
                    {xtreamFeedback && <div className={`xtream-feedback ${xtreamFeedback.type}`} role={xtreamFeedback.type === 'error' ? 'alert' : 'status'} aria-live="polite">{xtreamFeedback.text}</div>}
                    <p className="security-note"><ShieldCheck size={14} /> As credenciais Xtream são enviadas ao backend configurado. No Windows, ficam no seu computador; no APK, são processadas pelo serviço Render. Use apenas um backend sob seu controle e um provedor autorizado.</p>
                  </div>
                </div>

                <SectionHeading title="Minhas listas" subtitle={`${playlists.length} lista(s) cadastrada(s)`} />
                {playlists.length ? (
                  <div className="playlist-list">
                    {playlists.map(p => (
                      <div className="playlist-row" key={p.id}>
                        <div className="playlist-symbol"><ListVideo /></div>
                        <div className="playlist-info"><b>{p.name}</b><small>{p.catalogCounts ? p.catalogCounts.live + p.catalogCounts.movie + p.catalogCounts.series : p.items.length} itens · {new Date(p.addedAt).toLocaleDateString('pt-BR')}</small><small className="source-text">{p.source}</small></div>
                        <div className="playlist-actions">
                          {p.sessionId && (
                            <button className="icon-btn secondary" onClick={() => beginXtreamReconnect(p)} title="Forçar reconexão Xtream (pede senha)">
                              <RefreshCw size={18} />
                            </button>
                          )}
                          <button className="icon-btn danger" onClick={() => removePlaylist(p.id)} title="Remover lista"><Trash2 size={18} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <div className="empty-inline">Nenhuma lista conectada ainda.</div>}
                {discovery?.tmdbEnabled && <div className="tmdb-credits">
                  <span>Créditos de dados e imagens</span>
                  <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer" aria-label="The Movie Database (TMDB)"><img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue.svg" alt="TMDB" /></a>
                  <small>Este produto usa a API TMDB, mas não é endossado nem certificado pela TMDB.</small>
                </div>}
              </section>
            )}

            {page === 'addons' && <AddonsPage onBack={() => navigateTo('settings')} />}

            {page === 'support' && <SupportPage />}
          </>
        )}

        <footer className="app-footer">
          <img src={legacy ? `${import.meta.env.BASE_URL}icons/nexa-tv-horizontal.svg` : './icons/nexa-tv-horizontal.svg'} alt="NEXA TV" />
          <small>© {new Date().getFullYear()} NEXA TV</small>
        </footer>
      </main>

      {message && page !== 'settings' && (
        <div className="toast" role="status"><span>{message}</span>{reconnectXtreamList && <button className="toast-action" onClick={() => beginXtreamReconnect(reconnectXtreamList)}>Reconectar</button>}<button onClick={() => setMessage('')} aria-label="Fechar aviso"><X size={14} /></button></div>
      )}

      <Player
        key={active?.id ?? 'none'}
        item={active} onClose={closePlayer} tvMode={tvLayout}
        onNextItem={active?.kind === 'live'
          ? nextLiveChannel ? () => playLiveChannel(nextLiveChannel) : undefined
          : nextEpisodeInfo ? playNextEpisode : undefined}
        nextItemLabel={active?.kind === 'live'
          ? nextLiveChannel?.name
          : nextEpisodeInfo ? `T${String(nextEpisodeInfo.season).padStart(2, '0')}E${String(nextEpisodeInfo.episodeNum).padStart(2, '0')} · ${nextEpisodeInfo.title}` : undefined}
        onPreviousItem={active?.kind === 'live'
          ? previousLiveChannel ? () => playLiveChannel(previousLiveChannel) : undefined
          : previousEpisodeInfo ? playPreviousEpisode : undefined}
        previousItemLabel={active?.kind === 'live'
          ? previousLiveChannel?.name
          : previousEpisodeInfo ? `T${String(previousEpisodeInfo.season).padStart(2, '0')}E${String(previousEpisodeInfo.episodeNum).padStart(2, '0')} · ${previousEpisodeInfo.title}` : undefined}
        seriesDetails={episodeContext?.details} currentEpisode={episodeContext?.episode}
        onSelectSeriesEpisode={episodeContext ? handleSelectEpisodeFromPlayer : undefined}
      />
      {profileChooserOpen && (
        <ProfileSwitcher
          profiles={profileStore.profiles}
          activeProfileId={profileStore.activeProfileId}
          askOnStartup={profileStore.askOnStartup}
          onSelect={selectProfile}
          onClose={() => setProfileChooserOpen(false)}
          onAskOnStartupChange={value => setProfileStore(current => ({ ...current, askOnStartup: value }))}
          onAdd={addProfile}
          onUpdate={updateProfile}
          onRemove={removeProfile}
        />
      )}
          <UpdateNotifier />
          {!legacy && !ipadMode && <ApkUpdateNotifier />}
        </>
      )}
    </div>
  )
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (<div className="section-heading"><div><h2 style={{ textAlign: 'left' }}>{title}</h2><p>{subtitle}</p></div></div>)
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (<div className="empty-state"><div className="empty-icon"><ListVideo /></div><h3>Sua experiência começa aqui</h3><p>Adicione sua primeira lista M3U ou conexão Xtream para carregar seus conteúdos.</p><button className="primary-btn" onClick={onAdd}><Plus size={16} /> Adicionar primeira lista</button></div>)
}

function MediaGrid({ items, favorites, onSelect, onFavorite, className = '' }: { items: MediaItem[], favorites: Set<string>, onSelect: (item: MediaItem) => void, onFavorite: (item: MediaItem) => void, className?: string }) {
  return (
    <div className={`media-grid ${className}`.trim()}>
      {items.map(item => (
        <article className="media-card" key={item.id}>
          <button className="media-poster" onClick={() => onSelect(item)}>
            {item.logo ? <img src={item.logo} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none' }} /> : <div className="poster-placeholder">{item.id.startsWith('radio-browser:') ? <Radio /> : item.kind === 'live' ? <Tv /> : item.kind === 'movie' ? <Film /> : <Clapperboard />}<span>{item.id.startsWith('radio-browser:') ? 'RÁDIO' : 'NEXA TV'}</span></div>}
            <span className="poster-play"><Play fill="currentColor" size={22} /></span>
            <span className="poster-kind">{item.kind === 'live' ? 'AO VIVO' : item.kind === 'movie' ? 'FILME' : 'SÉRIE'}</span>
          </button>
          <div className="media-meta">
            <div><b title={item.name}>{item.name}</b><small style={{ fontSize: '10px' }}>{item.group}</small></div>
            <button style={{ width: '50px', height: '35px' }} className={`favorite-btn ${favorites.has(item.id) ? 'is-fav' : ''}`} onClick={() => onFavorite(item)} title="Favoritar"><Heart size={17} fill={favorites.has(item.id) ? 'currentColor' : 'none'} /></button>
          </div>
        </article>
      ))}
    </div>
  )
}
