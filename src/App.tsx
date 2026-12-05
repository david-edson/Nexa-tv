import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Tv, Film, Clapperboard, Search, Plus, Settings, Heart, Play, CalendarDays,
  Upload, Link2, Menu, X, Radio, Trash2, MonitorPlay, ListVideo, ShieldCheck, RefreshCw, Puzzle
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
import { isKidAppropriate, loadProfileStore, MAX_PROFILES, saveProfileStore } from './lib/profiles'
import type { Profile } from './lib/profiles'
import type { MediaItem, Playlist, SeriesDetails, SeriesEpisode } from './types'
import Player from './components/Player'
import SeriesModal from './components/SeriesModal'
import StartupSplash from './components/StartupSplash'
import ProfileSwitcher from './components/ProfileSwitcher'
import SupportPage from './components/SupportPage'
import AddonsPage from './components/AddonsPage'

type Page = 'home' | 'live' | 'events' | 'ondemand' | 'radio' | 'favorites' | 'settings' | 'addons' | 'search' | 'support'

const APP_VERSION = 'v2.0.0'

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
}

type AppProps = { legacy?: boolean }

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

export default function App({ legacy = false }: AppProps) {
  const [tvLayout, setTvLayout] = useState(detectTvLayout)
  const [clockTime, setClockTime] = useState(() => new Date())
  const [page, setPage] = useState<Page>('home')
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [profileStore, setProfileStore] = useState(loadProfileStore)
  const [profileChooserOpen, setProfileChooserOpen] = useState(profileStore.askOnStartup)
  const [profileStorageError, setProfileStorageError] = useState('')
  const [active, setActive] = useState<MediaItem | null>(null)
  const [episodeContext, setEpisodeContext] = useState<ActiveEpisodeContext | null>(null)
  const [selectedSeries, setSelectedSeries] = useState<MediaItem | null>(null)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const pageSize = legacy ? 24 : 60
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [group, setGroup] = useState('Todas')
  const [onDemandKind, setOnDemandKind] = useState<'all' | 'movie' | 'series'>('all')
  const [message, setMessage] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [connectingXtream, setConnectingXtream] = useState(false)
  const [xtreamFeedback, setXtreamFeedback] = useState<{ type: 'info' | 'success' | 'warning' | 'error'; text: string } | null>(null)
  const [importingUrl, setImportingUrl] = useState(false)
  const [listName, setListName] = useState('')
  const [m3uUrl, setM3uUrl] = useState('')
  const [xtream, setXtream] = useState({ server: '', username: '', password: '' })
  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([])
  const [remoteOffsets, setRemoteOffsets] = useState<Record<string, number>>({})
  const [remoteHasMore, setRemoteHasMore] = useState(false)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState('')
  const [refreshingLists, setRefreshingLists] = useState(false)
  const [remoteRefreshKey, setRemoteRefreshKey] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const playlistsRef = useRef(playlists)
  const appBackHandlerRef = useRef<() => void>(() => {})

  useEffect(() => {
    playlistsRef.current = playlists
  }, [playlists])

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
  }, [active, profileChooserOpen, selectedSeries, mobileMenu, page, tvLayout])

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
    const timer = window.setInterval(() => setClockTime(new Date()), 30_000)
    return () => window.clearInterval(timer)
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

    setRemoteItems([])
    setRemoteOffsets({})
    setRemoteHasMore(false)
    setRemoteError('')
    if (!needsCatalog) {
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

  const filtered = useMemo(() => {
    let items = [...profileItems, ...remoteItems]
    if (page === 'live') items = items.filter(i => i.kind === 'live')
    if (page === 'events') items = items.filter(i => i.kind === 'live' && EVENT_GROUP_RE.test(`${i.group} ${i.name}`))
    if (page === 'radio') items = items.filter(i => i.kind === 'live' && RADIO_GROUP_RE.test(`${i.group} ${i.name}`))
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
  }, [profileItems, remoteItems, page, favoriteSet, group, deferredQuery, onDemandKind])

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
      ...remoteGroups
    ])).sort()]
  }, [profileItems, remotePlaylists, page, onDemandKind])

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
        return { id: playlist.id, refreshedXtream: false, error: detail, warnings: [] }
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
      const localLists = results.filter(result => result.local).length
      const summary = [
        `${successful} lista(s) atualizada(s)`,
        failures.length ? `${failures.length} falha(s): ${failures.map(result => result.error).join(' · ')}` : '',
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
    if (value.trim() && page !== 'search') setPage('search')
    else if (!value.trim() && page === 'search') setPage('home')
  }

  function addPlaylist(name: string, source: string, items: MediaItem[], sessionId?: string, id?: string) {
    if (!items.length) { setMessage('Nenhum conteúdo válido foi encontrado nesta lista.'); return }
    const playlist: Playlist = { id: id || newId(), name: name || 'Minha lista', source, addedAt: Date.now(), sessionId, items }
    persist([...playlists, playlist])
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
        const playlist: Playlist = {
          id: newId(),
          name: `Xtream — ${xtream.username.trim()}`,
          source: xtream.server.trim().replace(/\/$/, ''),
          addedAt: Date.now(),
          sessionId: catalog.sessionId,
          catalogCounts: catalog.catalogCounts,
          catalogCategories: catalog.catalogCategories,
          items: []
        }
        persist([...playlists, playlist])
        setPage('live')
        setGroup('Todas')
        setMessage('Conta Xtream conectada. Carregando canais em partes.')
      } else {
        addPlaylist(`Xtream — ${xtream.username.trim()}`, xtream.server.trim().replace(/\/$/, ''), catalog.items, catalog.sessionId)
      }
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
    if (item.kind === 'series') {
      if (item.embeddedSeries || item.streamId) { setSelectedSeries(item); return }
      if (item.url) {
        setEpisodeContext(null)
        if (tvLayout) requestTvFullscreen()
        setActive(buildPlayableItem(item))
        return
      }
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
    setMobileMenu(false)
  }

  const title = selectedSeries ? selectedSeries.name : page === 'search' ? 'Resultados da busca' : page === 'settings' ? 'Ajustes' : page === 'addons' ? 'Addons e Debrid' : nav.find(n => n.id === page)?.label || 'Início'
  const featured = profileItems.find(i => i.kind === 'live') || profileItems[0]

  return (
    <div className={`app-shell${legacy ? ' app-shell--legacy' : ''}${tvLayout ? ' app-shell--tv' : ''}`}>
      {!legacy && <StartupSplash />}
      <main className="main-content">
        <header className="topbar">
          <div className="brand"><img className="brand-logo" src={legacy ? `${import.meta.env.BASE_URL}icons/nexa-tv-horizontal.svg` : './icons/nexa-tv-horizontal.svg'} alt="NEXA TV" /></div>
          <button className="mobile-menu icon-btn" onClick={() => setMobileMenu(value => !value)} aria-label={mobileMenu ? 'Fechar menu' : 'Abrir menu'}>{mobileMenu ? <X /> : <Menu />}</button>
          <div className="search-box top-search">
            <Search size={17} />
            <input data-tv-input="true" value={query} onChange={e => handleSearchChange(e.target.value)} placeholder="Buscar canais, filmes e séries..." />
            {query && <button onClick={() => handleSearchChange('')} aria-label="Limpar busca"><X size={14} /></button>}
          </div>
          <nav className={`primary-nav${mobileMenu ? ' open' : ''}`} aria-label="Navegação principal">
            {nav.map(item => (
              <button key={item.id} className={`nav-item${item.id === 'support' ? ' nav-item--support' : ''} ${page === item.id && !selectedSeries ? 'selected' : ''}`} onClick={() => { navigateTo(item.id); setMobileMenu(false) }}>
                <item.icon size={18} /><span>{item.id === 'support' ? 'Apoie' : item.id === 'ondemand' ? 'On Demand' : item.label}</span>
                {item.id === 'live' && counts.live > 0 && <small>{counts.live}</small>}
              </button>
            ))}
          </nav>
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
            <time className="topbar-clock">{clockTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
          </div>
        </header>

        {profileStorageError && <div className="profile-storage-error" role="alert">{profileStorageError}</div>}
        {remoteError && <div className="notice" role="alert"><span>{remoteError}</span><button onClick={() => setRemoteError('')}><X size={16} /></button></div>}

        {selectedSeries ? (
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
                <div className="hero">
                  <div className="hero-content">
                    <div className="eyebrow"><span className="live-dot" /> NEXA TV · PERFIL {activeProfile.name.toLocaleUpperCase('pt-BR')}</div>
                    <h1>{clockTime.getHours() < 12 ? 'Bom dia.' : clockTime.getHours() < 18 ? 'Boa tarde.' : 'Boa noite.'}<br /><em>O que vamos assistir?</em></h1>
                    <p>Canais, filmes e séries das suas listas em uma só tela.</p>
                    <div className="hero-buttons">
                      <button className="primary-btn" onClick={() => { if (activeProfile.isKids) setOnDemandKind('movie'); navigateTo(activeProfile.isKids ? 'ondemand' : 'live') }}><Play size={17} fill="currentColor" /> {activeProfile.isKids ? 'Explorar filmes' : 'Explorar canais'}</button>
                      <button className="secondary-btn" onClick={() => navigateTo('settings')}><Plus size={17} /> Adicionar lista</button>
                    </div>
                  </div>
                  <div className="hero-art">
                    <div className="orb orb-one" /><div className="orb orb-two" />
                    <div className="screen-card">
                      <div className="screen-top"><span /> <span /> <span /></div>
                      <div className="screen-image"><Tv size={54} /><b>NEXA<span>TV</span></b></div>
                      <div className="screen-lines"><i /><i /><i /></div>
                    </div>
                    <div className="floating-tag"><Radio size={15} /> AO VIVO</div>
                  </div>
                  <div className="hero-glow" />
                </div>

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
                <SectionHeading title="Em alta nas suas listas" subtitle="Filmes e séries disponíveis para assistir." />
                {profileItems.length || homeItems.length ? <MediaGrid className="home-demand-rail" items={[...profileItems, ...homeItems].filter(item => item.kind !== 'live').slice(0, 16)} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} /> : remoteLoading ? (
                  <div className="empty-inline" role="status">Carregando itens do catálogo...</div>
                ) : activeProfile.isKids ? (
                  <div className="empty-inline">Nenhum conteúdo com classificação confiável de até 12 anos foi encontrado. Confira as classificações fornecidas pela sua lista.</div>
                ) : <EmptyState onAdd={() => navigateTo('settings')} />}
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
                {page === 'radio' && <div className="catalog-info-note">As rádios aparecem aqui quando a lista identifica o canal ou categoria com “Rádio”, “Radio”, “FM” ou “AM”.</div>}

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
                    <MediaGrid items={visibleItems} favorites={favoriteSet} onSelect={handleSelectMedia} onFavorite={toggleFavorite} />
                    {(visibleCount < filtered.length || remoteHasMore) && (
                      <button className="load-more-btn" disabled={remoteLoading} onClick={() => {
                        setVisibleCount(n => n + pageSize)
                        void loadMoreRemote()
                      }}>
                        {remoteLoading ? 'Carregando...' : 'Carregar mais'}
                      </button>
                    )}
                  </>
                ) : remoteLoading ? (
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
                      <div><label className="field-label">Senha</label><input data-tv-input="true" className="field" type="password" value={xtream.password} onChange={e => setXtream({ ...xtream, password: e.target.value })} placeholder="Senha" /></div>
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
                        <button className="icon-btn danger" onClick={() => removePlaylist(p.id)} title="Remover lista"><Trash2 size={18} /></button>
                      </div>
                    ))}
                  </div>
                ) : <div className="empty-inline">Nenhuma lista conectada ainda.</div>}
              </section>
            )}

            {page === 'addons' && <AddonsPage onBack={() => navigateTo('settings')} />}

            {page === 'support' && <SupportPage />}
          </>
        )}

        <footer className="app-footer"><span>© 2026 NEXA TV</span><span>Player independente · Conteúdo fornecido pelo usuário</span></footer>
      </main>

      {message && page !== 'settings' && (
        <div className="toast" role="status"><span>{message}</span><button onClick={() => setMessage('')} aria-label="Fechar aviso"><X size={14} /></button></div>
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
    </div>
  )
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (<div className="stat-card"><span>{icon}</span><div><b>{value.toLocaleString('pt-BR')}</b><small>{label}</small></div></div>)
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (<div className="section-heading"><div><h2>{title}</h2><p>{subtitle}</p></div></div>)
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
            {item.logo ? <img src={item.logo} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none' }} /> : <div className="poster-placeholder">{item.kind === 'live' ? <Tv /> : item.kind === 'movie' ? <Film /> : <Clapperboard />}<span>NEXA TV</span></div>}
            <span className="poster-play"><Play fill="currentColor" size={22} /></span>
            <span className="poster-kind">{item.kind === 'live' ? 'AO VIVO' : item.kind === 'movie' ? 'FILME' : 'SÉRIE'}</span>
          </button>
          <div className="media-meta">
            <div><b title={item.name}>{item.name}</b><small>{item.group}</small></div>
            <button className={`favorite-btn ${favorites.has(item.id) ? 'is-fav' : ''}`} onClick={() => onFavorite(item)} title="Favoritar"><Heart size={17} fill={favorites.has(item.id) ? 'currentColor' : 'none'} /></button>
          </div>
        </article>
      ))}
    </div>
  )
}
