import type { MediaItem, SeriesDetails } from '../types'
import { apiUrl } from './api'

export type XtreamCredentials = { server: string; username: string; password: string }

export type XtreamCatalog = {
  sessionId: string
  items: MediaItem[]
  paged?: boolean
  catalogCounts?: { live: number; movie: number; series: number }
  catalogCategories?: { live: string[]; movie: string[]; series: string[] }
  liveCount: number
  movieCount: number
  seriesCount: number
  accountStatus: string
  expiration: string | null
  warnings?: string[]
}

const BACKEND_DOWN = 'Não foi possível acessar o backend NEXA TV. Verifique a conexão e se o serviço está ativo.'
const XTREAM_CONNECT_TIMEOUT_MS = 120000

export async function connectXtream(input: XtreamCredentials, paged = false): Promise<XtreamCatalog> {
  const rawServer = input.server.trim().replace(/\/+$/, '')
  if (!rawServer) {
    throw new Error('Informe o endereço do servidor.')
  }
  const server = /^https?:\/\//i.test(rawServer) ? rawServer : `http://${rawServer}`

  if (!input.username.trim() || !input.password) {
    throw new Error('Preencha usuário e senha.')
  }

  let response: Response
  let data: XtreamCatalog & { error?: string }
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), XTREAM_CONNECT_TIMEOUT_MS)
  try {
    response = await fetch(apiUrl('/api/xtream/connect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        server,
        username: input.username.trim(),
        password: input.password,
        paged
      }),
      signal: controller.signal
    })
    data = await response.json()
  } catch (err) {
    if (controller.signal.aborted || (err instanceof DOMException && err.name === 'TimeoutError')) {
      throw new Error('A conexão Xtream excedeu 2 minutos. Confira o endereço e tente novamente.')
    }
    if (err instanceof SyntaxError) {
      throw new Error('O backend retornou uma resposta inválida ao carregar a lista.')
    }
    throw new Error(BACKEND_DOWN)
  } finally {
    clearTimeout(timeoutId)
  }

  if (!response.ok) {
    throw new Error(data.error || `Falha na conexão (HTTP ${response.status}).`)
  }
  return data
}

export async function refreshXtreamSession(sessionId: string, paged = false): Promise<XtreamCatalog> {
  if (!/^[a-f0-9]{48}$/.test(sessionId)) throw new Error('Sessão Xtream inválida. Reconecte a lista em Minhas listas.')
  let response: Response
  let data: XtreamCatalog & { error?: string }
  try {
    response = await fetch(apiUrl(`/api/xtream/session/${encodeURIComponent(sessionId)}/refresh`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ paged }),
      signal: AbortSignal.timeout(XTREAM_CONNECT_TIMEOUT_MS)
    })
    data = await response.json()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error('A atualização Xtream excedeu 2 minutos. Tente novamente quando o provedor estiver disponível.')
    }
    if (error instanceof SyntaxError) throw new Error('O backend retornou uma resposta inválida ao atualizar a lista.')
    throw new Error(BACKEND_DOWN)
  }
  if (!response.ok) throw new Error(data.error || `Falha ao atualizar a lista (HTTP ${response.status}).`)
  return data
}

export async function fetchXtreamCatalogPage(
  sessionId: string,
  options: { kind: 'all' | 'live' | 'movie' | 'series'; offset: number; limit: number; query?: string; group?: string; ids?: string[]; kids?: boolean }
): Promise<{ items: MediaItem[]; total: number; hasMore: boolean }> {
  const params: [string, string][] = [
    ['kind', options.kind],
    ['offset', String(options.offset)],
    ['limit', String(options.limit)]
  ]
  if (options.query) params.push(['q', options.query])
  if (options.group && options.group !== 'Todas') params.push(['group', options.group])
  if (options.ids?.length) params.push(['ids', options.ids.join(',')])
  if (options.kids) params.push(['kids', '1'])
  const search = params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')

  let response: Response
  try {
    response = await fetch(apiUrl(`/api/xtream/catalog/${encodeURIComponent(sessionId)}?${search}`), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(45000)
    })
  } catch {
    throw new Error(BACKEND_DOWN)
  }
  const data = await response.json().catch(() => ({})) as { items?: MediaItem[]; total?: number; hasMore?: boolean; error?: string }
  if (!response.ok) throw new Error(data.error || `Falha ao carregar o catálogo (HTTP ${response.status}).`)
  return { items: data.items || [], total: data.total || 0, hasMore: data.hasMore === true }
}

export async function fetchSeriesDetails(
  sessionId: string,
  seriesId: string
): Promise<SeriesDetails> {
  if (!sessionId || !seriesId) {
    throw new Error('Sessão ou identificador da série ausente.')
  }

  let response: Response
  try {
    response = await fetch(
      apiUrl(`/api/xtream/series/${encodeURIComponent(sessionId)}/${encodeURIComponent(seriesId)}`),
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(120000)
      }
    )
  } catch {
    throw new Error('Falha de comunicação ao buscar temporadas e episódios da série. Verifique sua conexão e o backend.')
  }

  const data = (await response.json().catch(() => ({}))) as SeriesDetails & { error?: string }
  if (!response.ok) {
    throw new Error(data.error || `Não foi possível carregar os detalhes da série (HTTP ${response.status}).`)
  }
  return data
}


// Remove do backend as credenciais guardadas para esta sessão (ao excluir a lista).
export async function removeXtreamSession(sessionId: string): Promise<void> {
  if (!/^[a-f0-9]{48}$/.test(sessionId)) return
  try {
    await fetch(apiUrl(`/api/xtream/session/${sessionId}`), { method: 'DELETE', signal: AbortSignal.timeout(8000) })
  } catch {
    /* backend offline: nada a limpar agora */
  }
}

// Baixa uma lista M3U pelo backend (evita bloqueio de CORS e de User-Agent do provedor).
export async function fetchM3uViaBackend(url: string): Promise<string> {
  let response: Response
  try {
    response = await fetch(apiUrl(`/api/proxy/m3u?url=${encodeURIComponent(url)}`), { signal: AbortSignal.timeout(130000) })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') throw new Error('A lista demorou demais para baixar.')
    throw new Error(BACKEND_DOWN)
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(data.error || `Não foi possível baixar a lista (HTTP ${response.status}).`)
  }
  return response.text()
}
