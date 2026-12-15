import http from 'node:http'
import https from 'node:https'
import zlib from 'node:zlib'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import ffmpegPath from 'ffmpeg-static'

// ───────────────────────── Configuração ─────────────────────────
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.resolve(__dirname, '..', 'dist')
const HOST = process.env.API_HOST || '0.0.0.0'
const PORT = Number(process.env.PORT || process.env.API_PORT || 8787)
const IPTV_USER_AGENT = process.env.IPTV_USER_AGENT || 'IPTVSmartersPro'
// Muitos provedores IPTV usam certificado inválido. Por padrão o NEXA TV aceita (como antes);
// defina STRICT_TLS=1 para exigir certificados válidos.
const STRICT_TLS = process.env.STRICT_TLS === '1'
const DATA_DIR = process.env.NEXA_DATA_DIR || path.join(__dirname, 'data')
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json')
const EXTRA_ORIGINS = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
const LOCAL_APP_ORIGINS = ['https://localhost', 'capacitor://localhost']
const MAX_API_BYTES = 250 * 1024 * 1024
const MAX_M3U_BYTES = 150 * 1024 * 1024
const MAX_PLAYLIST_BYTES = 5 * 1024 * 1024
const MAX_ACTIVE_TRANSCODES = Math.max(1, Number(process.env.MAX_ACTIVE_TRANSCODES) || 1)
let activeTranscodes = 0
const MAX_REDIRECTS = 5
const VERSION = '2.0.0'
let discoveryCache = null
let discoveryCacheAt = 0

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json'
}

const httpsAgent = new https.Agent({ rejectUnauthorized: STRICT_TLS, keepAlive: true })
const httpAgent = new http.Agent({ keepAlive: true })

class ApiError extends Error {
  constructor(message, status = 400, code = undefined) { super(message); this.status = status; this.code = code }
}

// ───────────────────────── Sessões Xtream ─────────────────────────
// As credenciais ficam somente aqui (disco local, server/data/sessions.json) e nunca no navegador.
const sessions = new Map()
const xtreamCatalogs = new Map()
const seriesDetailsCache = new Map()
const seriesDetailsInflight = new Map()

function loadSessions() {
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'))
    for (const [id, s] of Object.entries(raw)) {
      if (/^[a-f0-9]{48}$/.test(id) && s && s.server && s.username) sessions.set(id, s)
    }
  } catch { /* primeira execução */ }
}

function saveSessions() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = `${SESSIONS_FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(sessions)), { mode: 0o600 })
    fs.renameSync(tmp, SESSIONS_FILE)
  } catch (e) {
    console.warn('Aviso: não foi possível gravar as sessões em disco:', e.message)
  }
}

// ───────────────────────── Segurança de origem ─────────────────────────
function requestAllowed(req) {
  const site = req.headers['sec-fetch-site']
  const origin = req.headers.origin
  if (origin && (EXTRA_ORIGINS.includes(origin) || LOCAL_APP_ORIGINS.includes(origin))) return true
  if (site === 'cross-site') return false
  if (!origin) return true
  try {
    const parsedOrigin = new URL(origin)
    const hostHeader = String(req.headers.host || '').replace(/:\d+$/, '')
    return parsedOrigin.hostname === hostHeader || ['localhost', '127.0.0.1', '[::1]'].includes(parsedOrigin.hostname)
  } catch { return false }
}

function corsHeaders(req) {
  const origin = req.headers.origin
  if (origin && requestAllowed(req)) return { 'access-control-allow-origin': origin, vary: 'Origin' }
  return {}
}

function json(req, res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...corsHeaders(req)
  })
  res.end(body)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > 65536) throw new ApiError('Requisição muito grande.', 413)
    chunks.push(c)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  try { return JSON.parse(text || '{}') } catch { throw new ApiError('JSON inválido na requisição.') }
}

// ───────────────────────── Arquivos Estáticos (Front-end Vite) ─────────────────────────
function serveStaticFrontend(req, res, pathname) {
  let cleanPath = '/'
  try {
    cleanPath = decodeURIComponent(pathname)
  } catch {
    return json(req, res, 400, { error: 'Caminho inválido.' })
  }

  const relativePath = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '')
  const candidatePath = path.resolve(DIST_DIR, relativePath)

  // Proteção contra Path Traversal
  if (!candidatePath.startsWith(DIST_DIR + path.sep) && candidatePath !== DIST_DIR) {
    return json(req, res, 403, { error: 'Acesso negado.' })
  }

  let fileToServe = candidatePath
  try {
    const stat = fs.statSync(fileToServe)
    if (stat.isDirectory()) fileToServe = path.join(fileToServe, 'index.html')
  } catch {
    // Fallback SPA: rotas do React Router entregam o index.html
    fileToServe = path.join(DIST_DIR, 'index.html')
  }

  if (!fs.existsSync(fileToServe)) {
    return json(req, res, 404, { error: 'Build do front-end não encontrado (pasta dist ausente).' })
  }

  const ext = path.extname(fileToServe).toLowerCase()
  const contentType = MIME_TYPES[ext] || 'application/octet-stream'
  const isAsset = fileToServe.includes(`${path.sep}assets${path.sep}`)
  const cacheControl = isAsset ? 'public, max-age=31536000, immutable' : 'no-cache'

  const supportsGzip = String(req.headers['accept-encoding'] || '').split(',').some(value => {
    const [coding, ...parameters] = value.trim().toLowerCase().split(';')
    return coding === 'gzip' && !parameters.some(parameter => /^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(parameter))
  })
  const compactWebRoute = /^\/tv-(?:lite|ipad)(?:\/|$)/.test(cleanPath)
  const compress = supportsGzip && compactWebRoute && ['.js', '.css', '.json', '.svg'].includes(ext)
  const headers = { 'content-type': contentType, 'cache-control': cacheControl }
  if (compress) {
    headers['content-encoding'] = 'gzip'
    headers.vary = 'Accept-Encoding'
  } else headers['content-length'] = fs.statSync(fileToServe).size
  res.writeHead(200, headers)
  const stream = fs.createReadStream(fileToServe)
  if (compress) stream.pipe(zlib.createGzip()).pipe(res)
  else stream.pipe(res)
}

// ───────────────────────── Cliente HTTP para o provedor ─────────────────────────
function describeNetError(err) {
  const code = err && err.code
  if (code === 'ENOTFOUND') return 'Servidor não encontrado. Confira o endereço informado.'
  if (code === 'ECONNREFUSED') return 'Conexão recusada pelo servidor do provedor.'
  if (code === 'ECONNRESET') return 'A conexão com o provedor foi interrompida.'
  if (code === 'ETIMEDOUT') return 'Tempo esgotado ao conectar ao provedor.'
  return err && err.message ? err.message : 'Falha ao falar com o provedor.'
}

function openUpstream(targetUrl, { headers = {}, redirects = MAX_REDIRECTS, timeoutMs = 30000, agent = undefined } = {}) {
  return new Promise((resolve, reject) => {
    let parsed
    try { parsed = new URL(targetUrl) } catch { return reject(new ApiError('URL inválida.')) }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return reject(new ApiError('Protocolo não permitido.'))
    const isHttps = parsed.protocol === 'https:'
    const req = (isHttps ? https : http).get(parsed, {
      headers: { 'User-Agent': IPTV_USER_AGENT, Accept: '*/*', ...headers },
      agent: agent === undefined ? (isHttps ? httpsAgent : httpAgent) : agent,
      timeout: timeoutMs
    }, res => {
      const code = res.statusCode || 0
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume()
        if (redirects <= 0) return reject(new ApiError('Muitos redirecionamentos do provedor.', 502))
        let next
        try { next = new URL(res.headers.location, parsed).toString() } catch { return reject(new ApiError('Redirecionamento inválido.', 502)) }
        return openUpstream(next, { headers, redirects: redirects - 1, timeoutMs, agent }).then(resolve, reject)
      }
      req.setTimeout(0) // timeout só vale para conectar; transmissões longas não podem expirar
      resolve({ res, finalUrl: parsed.toString() })
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
    req.on('error', err => reject(new ApiError(describeNetError(err), 502, err.code)))
  })
}

async function requestText(url, options = {}, attempt = 0) {
  const { timeoutMs = 60000, maxBytes = MAX_API_BYTES, headers = {}, connectTimeoutMs = 30000 } = options
  let res
  let timer
  try {
    ;({ res } = await openUpstream(url, {
      headers: { Accept: 'application/json, text/plain, */*', 'Accept-Encoding': 'gzip', ...headers },
      timeoutMs: connectTimeoutMs,
      // After a reset, bypass pooled sockets in case the provider closed a keep-alive connection.
      agent: attempt > 0 ? false : undefined
    }))
    if ((res.statusCode || 0) >= 400) { res.resume(); throw new ApiError(`Provedor respondeu HTTP ${res.statusCode}.`, 502) }
    let stream = res
    if (/gzip/i.test(String(res.headers['content-encoding'] || ''))) {
      stream = zlib.createGunzip()
      pipeline(res, stream, () => {})
    }
    timer = setTimeout(() => res.destroy(Object.assign(new Error('Tempo esgotado ao baixar dados do provedor.'), { code: 'ETIMEDOUT' })), timeoutMs)
    const chunks = []
    let size = 0
    for await (const c of stream) {
      size += c.length
      if (size > maxBytes) { res.destroy(); throw new ApiError('Resposta do provedor grande demais.', 502) }
      chunks.push(c)
    }
    return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')
  } catch (error) {
    if (res && !res.destroyed) res.destroy()
    if (error.code === 'ECONNRESET' && attempt < 2) return requestText(url, options, attempt + 1)
    if (error instanceof ApiError) throw error
    throw new ApiError(describeNetError(error), 502, error.code)
  } finally { clearTimeout(timer) }
}

async function xtreamApi(session, action, extraParams = {}, requestOptions = {}) {
  const baseUrl = session.server.endsWith('/') ? session.server : `${session.server}/`
  const u = new URL('player_api.php', baseUrl)
  u.searchParams.set('username', session.username)
  u.searchParams.set('password', session.password)
  if (action) u.searchParams.set('action', action)
  for (const [k, v] of Object.entries(extraParams)) if (v != null && v !== '') u.searchParams.set(k, String(v))
  const text = await requestText(u.toString(), requestOptions)
  try { return JSON.parse(text) } catch { throw new ApiError('O provedor retornou uma resposta inválida.', 502) }
}

async function xtreamList(session, action, label) {
  const result = await xtreamApi(session, action)
  if (Array.isArray(result)) return result
  const providerMessage = result && typeof result === 'object'
    ? [result.error, result.message].find(value => typeof value === 'string' && value.trim())
    : null
  throw new ApiError(
    providerMessage
      ? `O provedor não carregou ${label}: ${providerMessage}`
      : `O provedor retornou uma resposta inválida ao carregar ${label}.`,
    502
  )
}

// ───────────────────────── Proxy de mídia (HLS / TS / MP4) ─────────────────────────
const proxyUrl = abs => `/api/proxy/live?url=${encodeURIComponent(abs)}`

// Reescreve playlists HLS para que playlists filhas, segmentos, chaves e mapas passem pelo proxy.
export function rewriteHls(text, baseUrl) {
  const toAbs = ref => {
    if (/^data:/i.test(ref)) return null
    try { return new URL(ref, baseUrl).toString() } catch { return null }
  }
  return text.split(/\r?\n/).map(line => {
    const t = line.trim()
    if (!t) return line
    if (t.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/gi, (m, uri) => { const a = toAbs(uri); return a ? `URI="${proxyUrl(a)}"` : m })
    }
    const a = toAbs(t)
    return a ? proxyUrl(a) : line
  }).join('\n')
}

async function readLimited(stream, maxBytes) {
  const chunks = []
  let size = 0
  for await (const c of stream) {
    size += c.length
    if (size > maxBytes) { stream.destroy(); throw new ApiError('Playlist grande demais.', 502) }
    chunks.push(c)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function streamMedia(req, res, targetUrl, fallbackUrl = null) {
  const urls = [targetUrl, fallbackUrl].filter(Boolean)
  const reqHeaders = req.headers.range ? { Range: req.headers.range } : {}
  let upstream = null
  let lastError = null

  for (let i = 0; i < urls.length; i++) {
    const isLast = i === urls.length - 1
    try {
      const r = await openUpstream(urls[i], { headers: reqHeaders })
      const code = r.res.statusCode || 0
      if (!isLast && (code === 401 || code === 403 || code === 404 || code >= 500)) { r.res.resume(); continue }
      upstream = r
      break
    } catch (e) {
      lastError = e
      if (isLast) break
    }
  }

  if (!upstream) {
    if (!res.headersSent) json(req, res, lastError && lastError.status ? lastError.status : 502, { error: lastError ? lastError.message : 'Falha ao acessar o provedor.' })
    return
  }

  const up = upstream.res
  const status = up.statusCode || 200
  const closeUpstream = () => { if (!res.writableFinished) up.destroy() }
  res.on('close', closeUpstream)

  if (status >= 400) {
    up.resume()
    res.writeHead(status, { 'cache-control': 'no-store', ...corsHeaders(req) })
    res.end()
    return
  }

  const contentType = String(up.headers['content-type'] || '').toLowerCase()
  let pathname = ''
  try { pathname = new URL(upstream.finalUrl).pathname.toLowerCase() } catch { /* ignore */ }
  const looksLikePlaylist = /mpegurl/.test(contentType) || pathname.endsWith('.m3u8')

  if (looksLikePlaylist) {
    try {
      const text = await readLimited(up, MAX_PLAYLIST_BYTES)
      const out = text.trimStart().startsWith('#EXTM3U') ? rewriteHls(text, upstream.finalUrl) : text
      const buf = Buffer.from(out, 'utf8')
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl', 'content-length': buf.length, 'cache-control': 'no-store', ...corsHeaders(req) })
      res.end(buf)
    } catch (e) {
      if (!res.headersSent) json(req, res, e.status || 502, { error: e.message })
      else res.destroy()
    }
    return
  }

  const headers = { 'cache-control': 'no-store', 'content-type': up.headers['content-type'] || 'video/mp2t', ...corsHeaders(req) }
  for (const h of ['content-length', 'content-range', 'accept-ranges']) if (up.headers[h]) headers[h] = up.headers[h]
  res.writeHead(status, headers)
  up.on('error', () => res.destroy())
  up.pipe(res)
}

async function streamTranscodedMedia(req, res, targetUrl) {
  console.info('[media] Compatibility transcode requested.')
  if (!ffmpegPath || activeTranscodes >= MAX_ACTIVE_TRANSCODES) {
    return json(req, res, 503, { error: ffmpegPath ? 'O conversor de vídeo está ocupado. Tente novamente em instantes.' : 'Conversão de formato indisponível neste servidor.' })
  }
  activeTranscodes++
  let upstream
  let transcoder
  let ffmpegError = ''
  let released = false
  const release = () => {
    if (released) return
    released = true
    activeTranscodes = Math.max(0, activeTranscodes - 1)
  }
  try {
    upstream = await openUpstream(targetUrl, { timeoutMs: 30000 })
    const source = upstream.res
    if ((source.statusCode || 0) >= 400) {
      source.resume()
      release()
      return json(req, res, source.statusCode || 502, { error: `O provedor respondeu HTTP ${source.statusCode || 502} ao abrir o vídeo.` })
    }
    transcoder = spawn(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', 'pipe:0',
      '-map', '0:v:0?', '-map', '0:a:0?', '-sn',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-threads', '1',
      '-profile:v', 'baseline', '-level', '3.0', '-pix_fmt', 'yuv420p', '-g', '50',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1'
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    transcoder.stderr.setEncoding('utf8')
    transcoder.stderr.on('data', chunk => { ffmpegError = (ffmpegError + chunk).slice(-3000) })
    res.setHeader('content-type', 'video/mp4')
    res.setHeader('cache-control', 'no-store')
    for (const [name, value] of Object.entries(corsHeaders(req))) res.setHeader(name, value)
    source.on('error', () => transcoder?.kill('SIGKILL'))
    transcoder.stdin.on('error', () => {})
    source.pipe(transcoder.stdin)
    transcoder.stdout.pipe(res)
    transcoder.once('error', error => {
      console.error('[media] FFmpeg could not start:', error.message)
      source.destroy()
      release()
      if (!res.headersSent) json(req, res, 503, { error: 'Não foi possível iniciar a conversão de vídeo.' })
      else res.destroy(error)
    })
    transcoder.once('close', code => {
      release()
      if (code !== 0) {
        console.warn(`[media] FFmpeg exited with code ${code}: ${ffmpegError.trim() || 'no diagnostic output'}`)
        if (!res.writableEnded) res.destroy()
      }
    })
    res.once('close', () => {
      if (!res.writableFinished) {
        source.destroy()
        transcoder?.kill('SIGKILL')
        release()
      }
    })
  } catch (error) {
    upstream?.res.destroy()
    release()
    if (!res.headersSent) json(req, res, error instanceof ApiError ? error.status : 502, { error: error instanceof Error ? error.message : 'Falha ao abrir o vídeo para conversão.' })
    else res.destroy()
  }
}

// ───────────────────────── Helpers do catálogo ─────────────────────────
const arr = x => (Array.isArray(x) ? x : [])
const cleanExt = raw => String(raw || 'mp4').replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4'
const str = v => (v == null ? undefined : String(v).trim() || undefined)

function formatExpiration(expDate) {
  const n = Number(expDate)
  if (!n || !Number.isFinite(n)) return null
  return new Date(n * 1000).toLocaleDateString('pt-BR')
}

function normalizeServer(raw) {
  let s = String(raw || '').trim().replace(/\/+$/, '')
  if (!s) throw new ApiError('Informe o endereço do servidor.')
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`
  let u
  try { u = new URL(s) } catch { throw new ApiError('Endereço do servidor inválido.') }
  const basePath = u.pathname.replace(/\/+$/, '').replace(/\/(?:player_api|get|portal)\.php$/i, '')
  return `${u.origin}${basePath}`
}

function findOrCreateSession(creds) {
  for (const [id, s] of sessions) {
    if (s.server === creds.server && s.username === creds.username && s.password === creds.password) return id
  }
  const sid = crypto.randomBytes(24).toString('hex')
  sessions.set(sid, creds)
  return sid
}

function buildSeriesDetails(raw, sid, seriesId) {
  const info = raw && raw.info ? raw.info : {}
  const rawEpisodes = raw && raw.episodes ? raw.episodes : {}
  const episodesBySeason = {}

  const pushEp = (seasonKey, ep) => {
    if (!ep || ep.id == null) return
    const season = Number(ep.season ?? seasonKey) || 1
    const key = String(season)
    if (!episodesBySeason[key]) episodesBySeason[key] = []
    const ext = cleanExt(ep.container_extension)
    const epInfo = ep.info || {}
    const num = Number(ep.episode_num)
    episodesBySeason[key].push({
      id: String(ep.id),
      season,
      episodeNum: Number.isFinite(num) && num > 0 ? num : episodesBySeason[key].length + 1,
      title: str(ep.title) || str(epInfo.name) || `Ep. ${ep.episode_num ?? episodesBySeason[key].length + 1}`,
      plot: str(epInfo.plot),
      duration: str(epInfo.duration),
      rating: str(epInfo.rating),
      airDate: str(epInfo.releasedate || epInfo.air_date),
      cover: str(epInfo.movie_image),
      extension: ext,
      url: `/api/media/${sid}/series/${ep.id}.${ext}`
    })
  }

  if (Array.isArray(rawEpisodes)) rawEpisodes.forEach(ep => pushEp(ep && ep.season, ep))
  else Object.entries(rawEpisodes).forEach(([k, list]) => arr(list).forEach(ep => pushEp(k, ep)))

  const seasonNumbers = Object.keys(episodesBySeason).map(Number).sort((a, b) => a - b)
  for (const n of seasonNumbers) episodesBySeason[String(n)].sort((a, b) => a.episodeNum - b.episodeNum)

  const seasons = seasonNumbers.map(n => {
    const meta = arr(raw && raw.seasons).find(s => Number(s.season_number) === n) || {}
    return {
      seasonNumber: n,
      name: str(meta.name) || `Temporada ${n}`,
      overview: str(meta.overview),
      cover: str(meta.cover),
      airDate: str(meta.air_date),
      episodeCount: episodesBySeason[String(n)].length
    }
  })

  const backdrop = Array.isArray(info.backdrop_path) ? info.backdrop_path[0] : info.backdrop_path
  return {
    seriesId: String(seriesId),
    name: str(info.name) || `Série ${seriesId}`,
    cover: str(info.cover),
    backdrop: str(backdrop),
    plot: str(info.plot),
    genre: str(info.genre),
    cast: str(info.cast),
    director: str(info.director),
    releaseDate: str(info.releaseDate || info.release_date || info.releasedate),
    rating: str(info.rating || info.rating_5based),
    seasons,
    episodesBySeason
  }
}

async function getReliableSeriesDetails(session, sid, seriesId) {
  const cacheKey = `${sid}:${seriesId}`
  const cached = seriesDetailsCache.get(cacheKey)
  if (cached && Date.now() - cached.createdAt < 15 * 60 * 1000) return cached.details
  if (seriesDetailsInflight.has(cacheKey)) return seriesDetailsInflight.get(cacheKey)

  const pending = (async () => {
    let lastError
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await xtreamApi(session, 'get_series_info', { series_id: seriesId }, { timeoutMs: 25000, connectTimeoutMs: 12000, maxBytes: 20 * 1024 * 1024 })
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).length) {
          throw new ApiError('O provedor retornou detalhes vazios para esta série.', 502)
        }
        const details = buildSeriesDetails(raw, sid, seriesId)
        seriesDetailsCache.set(cacheKey, { createdAt: Date.now(), details })
        if (seriesDetailsCache.size > 500) seriesDetailsCache.delete(seriesDetailsCache.keys().next().value)
        return details
      } catch (error) {
        lastError = error
        const status = error instanceof ApiError ? error.status : 0
        if (attempt >= 2 || status === 401 || status === 403 || status === 404) throw error
        await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)))
      }
    }
    throw lastError || new ApiError('Não foi possível carregar os detalhes da série.', 502)
  })()
  seriesDetailsInflight.set(cacheKey, pending)
  try { return await pending } finally { seriesDetailsInflight.delete(cacheKey) }
}

function buildXtreamCatalog(sid, live, movies, series, liveCategories, movieCategories, seriesCategories) {
  const categoryMap = list => new Map(arr(list).map(category => [String(category.category_id), category.category_name]))
  const liveGroups = categoryMap(liveCategories)
  const movieGroups = categoryMap(movieCategories)
  const seriesGroups = categoryMap(seriesCategories)
  const previousIds = new Map(arr(xtreamCatalogs.get(sid)?.items).map(item => [
    `${item.kind}:${item.streamId}`,
    item.id
  ]))
  const items = []

  arr(live).forEach((item, index) => items.push({
    id: previousIds.get(`live:${item.stream_id}`) || `xt-live-${item.stream_id}-${index}`,
    streamId: String(item.stream_id),
    sessionId: sid,
    name: item.name,
    group: liveGroups.get(String(item.category_id)) || 'Outros',
    logo: item.stream_icon || undefined,
    url: `/api/media/${sid}/live/${item.stream_id}.ts`,
    kind: 'live',
    categoryId: String(item.category_id ?? '')
  }))
  arr(movies).forEach((item, index) => items.push({
    id: previousIds.get(`movie:${item.stream_id}`) || `xt-movie-${item.stream_id}-${index}`,
    streamId: String(item.stream_id),
    sessionId: sid,
    name: item.name,
    group: movieGroups.get(String(item.category_id)) || 'Outros',
    logo: item.stream_icon || undefined,
    url: `/api/media/${sid}/movie/${item.stream_id}.${cleanExt(item.container_extension)}`,
    kind: 'movie',
    extension: cleanExt(item.container_extension),
    rating: str(item.rating)
  }))
  arr(series).forEach((item, index) => items.push({
    id: previousIds.get(`series:${item.series_id}`) || `xt-series-${item.series_id}-${index}`,
    streamId: String(item.series_id),
    sessionId: sid,
    name: item.name,
    group: seriesGroups.get(String(item.category_id)) || 'Outros',
    logo: item.cover || undefined,
    url: '',
    kind: 'series',
    plot: str(item.plot),
    rating: str(item.rating),
    genre: str(item.genre),
    year: str(item.releaseDate || item.release_date)
  }))

  return {
    items,
    catalogCounts: {
      live: arr(live).length,
      movie: arr(movies).length,
      series: arr(series).length
    },
    catalogCategories: {
      live: arr(liveCategories).map(category => category.category_name).filter(Boolean),
      movie: arr(movieCategories).map(category => category.category_name).filter(Boolean),
      series: arr(seriesCategories).map(category => category.category_name).filter(Boolean)
    }
  }
}

// ───────────────────────── Rotas ─────────────────────────
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  // Rotas de front-end (não começam com /api/)
  if (!u.pathname.startsWith('/api/')) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStaticFrontend(req, res, u.pathname)
    }
    return json(req, res, 405, { error: 'Método não permitido.' })
  }

  if (!requestAllowed(req)) return json(req, res, 403, { error: 'Origem não permitida.' })

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...corsHeaders(req),
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Range'
    })
    res.end()
    return
  }

  try {
    if (req.method === 'GET' && u.pathname === '/api/health') {
      return json(req, res, 200, { ok: true, service: 'NEXA TV API', version: VERSION, sessions: sessions.size })
    }

    if (req.method === 'GET' && u.pathname === '/api/discovery/today') {
      if (discoveryCache && Date.now() - discoveryCacheAt < 15 * 60 * 1000) return json(req, res, 200, discoveryCache)
      const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
      const dateValue = Object.fromEntries(dateParts.map(part => [part.type, part.value]))
      const today = `${dateValue.year}-${dateValue.month}-${dateValue.day}`
      const sportsPromise = requestText(`https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${today}&s=Soccer`, { timeoutMs: 12000, maxBytes: 2 * 1024 * 1024 })
        .then(text => {
          const events = JSON.parse(text)?.events
          return Array.isArray(events) ? events.filter(event => /soccer|football/i.test(event.strSport || 'Soccer')).map(event => ({
            id: String(event.idEvent || ''), title: String(event.strEvent || ''), league: String(event.strLeague || ''),
            date: String(event.dateEvent || today), time: String(event.strTime || ''), timestamp: String(event.strTimestamp || ''),
            homeTeam: String(event.strHomeTeam || ''), awayTeam: String(event.strAwayTeam || ''),
            homeBadge: String(event.strHomeTeamBadge || ''), awayBadge: String(event.strAwayTeamBadge || ''),
            status: String(event.strStatus || ''), sport: String(event.strSport || 'Soccer'), broadcastChannels: []
          })) : []
        }).catch(() => [])
      const tmdbToken = process.env.TMDB_ACCESS_TOKEN
      const tmdbApiKey = process.env.TMDB_API_KEY
      const tmdbCredential = tmdbToken || tmdbApiKey
      const tmdbQuery = tmdbApiKey && !tmdbToken ? `&api_key=${encodeURIComponent(tmdbApiKey)}` : ''
      const trendingPromise = tmdbCredential ? requestText(`https://api.themoviedb.org/3/trending/all/week?language=pt-BR${tmdbQuery}`, {
        timeoutMs: 12000, maxBytes: 2 * 1024 * 1024,
        headers: tmdbToken ? { Authorization: `Bearer ${tmdbToken}` } : {}
      }).then(text => {
        const entries = JSON.parse(text)?.results
        return Array.isArray(entries) ? entries.filter(item => item && (item.media_type === 'movie' || item.media_type === 'tv')).slice(0, 20).map(item => ({
          id: String(item.id), kind: item.media_type === 'tv' ? 'series' : 'movie',
          title: String(item.title || item.name || ''), overview: String(item.overview || ''),
          poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : '',
          backdrop: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : '',
          rating: Number(item.vote_average) || 0, year: String(item.release_date || item.first_air_date || '').slice(0, 4)
        })).filter(item => item.title) : []
      }).catch(() => []) : Promise.resolve([])
      const [scheduledEvents, trending] = await Promise.all([sportsPromise, trendingPromise])
      const events = await Promise.all(scheduledEvents.map(async (event, index) => {
        if (index >= 3 || !event.id) return event
        try {
          const text = await requestText(`https://www.thesportsdb.com/api/v1/json/123/lookuptv.php?id=${encodeURIComponent(event.id)}`, { timeoutMs: 8000, maxBytes: 256 * 1024 })
          const channels = JSON.parse(text)?.tvevent
          return { ...event, broadcastChannels: Array.isArray(channels) ? [...new Set(channels.map(channel => String(channel.strChannel || '').trim()).filter(Boolean))] : [] }
        } catch { return event }
      }))
      discoveryCache = { date: today, events, trending, tmdbEnabled: Boolean(tmdbCredential) }
      discoveryCacheAt = Date.now()
      return json(req, res, 200, discoveryCache)
    }

    if (req.method === 'GET' && u.pathname === '/api/discovery/title') {
      const tmdbToken = process.env.TMDB_ACCESS_TOKEN
      const tmdbApiKey = process.env.TMDB_API_KEY
      if (!tmdbToken && !tmdbApiKey) return json(req, res, 200, { metadata: null, reason: 'TMDB_API_KEY não configurada no servidor.' })
      const titleQuery = (u.searchParams.get('query') || '').trim().slice(0, 120)
      if (!titleQuery) return json(req, res, 400, { error: 'Título ausente.' })
      const headers = tmdbToken ? { Authorization: `Bearer ${tmdbToken}` } : {}
      const keyParam = tmdbApiKey && !tmdbToken ? `&api_key=${encodeURIComponent(tmdbApiKey)}` : ''
      const searchText = await requestText(`https://api.themoviedb.org/3/search/movie?language=pt-BR&include_adult=false&query=${encodeURIComponent(titleQuery)}${keyParam}`, { timeoutMs: 12000, maxBytes: 512 * 1024, headers })
      const first = JSON.parse(searchText)?.results?.[0]
      if (!first?.id) return json(req, res, 200, { metadata: null })
      const detailText = await requestText(`https://api.themoviedb.org/3/movie/${encodeURIComponent(first.id)}?language=pt-BR${keyParam}`, { timeoutMs: 12000, maxBytes: 512 * 1024, headers })
      const details = JSON.parse(detailText)
      return json(req, res, 200, { metadata: {
        title: details.title || first.title || titleQuery, overview: details.overview || first.overview || '',
        backdrop: details.backdrop_path ? `https://image.tmdb.org/t/p/w1280${details.backdrop_path}` : '',
        poster: details.poster_path ? `https://image.tmdb.org/t/p/w500${details.poster_path}` : '',
        year: String(details.release_date || '').slice(0, 4), runtime: Number(details.runtime) || 0,
        rating: Number(details.vote_average) || 0,
        genres: Array.isArray(details.genres) ? details.genres.map(genre => genre.name).join(' · ') : ''
      } })
    }

    if (req.method === 'GET' && u.pathname === '/api/radio/stations') {
      const text = await requestText('https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/BR?hidebroken=true&order=clickcount&reverse=true&limit=100', {
        timeoutMs: 20000,
        maxBytes: 2 * 1024 * 1024,
        headers: { 'User-Agent': `NEXA TV/${VERSION} (https://nexa-tv.onrender.com)` }
      })
      let stations
      try { stations = JSON.parse(text) } catch { throw new ApiError('O diretório público de rádios retornou dados inválidos.', 502) }
      if (!Array.isArray(stations)) throw new ApiError('O diretório público de rádios retornou dados inválidos.', 502)
      const safeStations = stations.filter(station => station && typeof station.stationuuid === 'string' && typeof station.name === 'string' && /^https?:\/\//i.test(station.url_resolved || station.url || '')).map(station => ({
        stationuuid: station.stationuuid,
        name: station.name.trim().slice(0, 160),
        url: station.url,
        url_resolved: station.url_resolved || station.url,
        favicon: /^https?:\/\//i.test(station.favicon || '') ? station.favicon : '',
        state: typeof station.state === 'string' ? station.state.slice(0, 100) : '',
        tags: typeof station.tags === 'string' ? station.tags.slice(0, 200) : ''
      }))
      return json(req, res, 200, { stations: safeStations })
    }

    const radioClickMatch = u.pathname.match(/^\/api\/radio\/click\/([a-f0-9-]{36})$/i)
    if (req.method === 'GET' && radioClickMatch) {
      const text = await requestText(`https://de1.api.radio-browser.info/json/url/${radioClickMatch[1]}`, {
        timeoutMs: 10000,
        maxBytes: 16 * 1024,
        headers: { 'User-Agent': `NEXA TV/${VERSION} (https://nexa-tv.onrender.com)` }
      })
      return json(req, res, 200, { ok: true, result: text.trim() })
    }

    if (req.method === 'GET' && u.pathname === '/api/proxy/live') {
      const target = u.searchParams.get('url')
      if (!target) return json(req, res, 400, { error: 'URL ausente.' })
      if (u.searchParams.get('transcode') === '1') return await streamTranscodedMedia(req, res, target)
      return await streamMedia(req, res, target, null)
    }

    if (req.method === 'GET' && u.pathname === '/api/proxy/m3u') {
      const target = u.searchParams.get('url')
      if (!target) return json(req, res, 400, { error: 'URL ausente.' })
      const text = await requestText(target, { timeoutMs: 120000, maxBytes: MAX_M3U_BYTES })
      const buf = Buffer.from(text, 'utf8')
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': buf.length, 'cache-control': 'no-store', ...corsHeaders(req) })
      res.end(buf)
      return
    }

    const mediaMatch = u.pathname.match(/^\/api\/media\/([a-f0-9]{48})\/(live|movie|series)\/([A-Za-z0-9_-]+)(?:\.([A-Za-z0-9]{1,8}))?$/)
    if (req.method === 'GET' && mediaMatch) {
      const [, sid, kind, id, ext] = mediaMatch
      const session = sessions.get(sid)
      if (!session) return json(req, res, 401, { error: 'Sessão Xtream expirada. Conecte novamente em Minhas listas.' })
      const safeExt = (ext || (kind === 'live' ? 'ts' : 'mp4')).toLowerCase()
      const base = `${session.server}/${kind}/${encodeURIComponent(session.username)}/${encodeURIComponent(session.password)}/${id}`
      if (u.searchParams.get('transcode') === '1') return await streamTranscodedMedia(req, res, `${base}.${safeExt}`)
      if (kind === 'live') {
        const fallbackExt = safeExt === 'm3u8' ? 'ts' : 'm3u8'
        return await streamMedia(req, res, `${base}.${safeExt}`, `${base}.${fallbackExt}`)
      }
      return await streamMedia(req, res, `${base}.${safeExt}`, null)
    }

    if (req.method === 'POST' && u.pathname === '/api/xtream/connect') {
      const b = await readJsonBody(req)
      if (typeof b.username !== 'string' || typeof b.password !== 'string' || !b.username.trim() || !b.password) {
        throw new ApiError('Preencha usuário e senha.')
      }
      const creds = { server: normalizeServer(b.server), username: b.username.trim(), password: b.password }

      console.info('[Xtream] connection started')
      const account = await xtreamApi(creds, '')
      if (!account || !account.user_info || String(account.user_info.auth) !== '1') {
        console.warn('[Xtream] provider rejected account authentication')
        return json(req, res, 401, { error: 'Autenticação recusada pelo provedor. Confira usuário e senha.' })
      }
      console.info('[Xtream] account authenticated')

      const loadCategories = async (action, label) => {
        const startedAt = Date.now()
        console.info(`[Xtream] loading ${label}`)
        try {
          const items = await xtreamList(creds, action, label)
          console.info(`[Xtream] loaded ${label}: ${items.length} items in ${Date.now() - startedAt}ms`)
          return items
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 'unknown'
          console.warn(`[Xtream] failed ${label} after ${Date.now() - startedAt}ms (status ${status})`)
          return []
        }
      }
      const categoryPromise = Promise.all([
        loadCategories('get_live_categories', 'categorias de canais'),
        loadCategories('get_vod_categories', 'categorias de filmes'),
        loadCategories('get_series_categories', 'categorias de séries')
      ])
      const catalogActions = [
        { action: 'get_live_streams', label: 'canais ao vivo' },
        { action: 'get_vod_streams', label: 'filmes' },
        { action: 'get_series', label: 'séries' }
      ]
      const results = await Promise.all(catalogActions.map(async ({ action, label }) => {
        const startedAt = Date.now()
        console.info(`[Xtream] loading ${label}`)
        try {
          const items = await xtreamList(creds, action, label)
          console.info(`[Xtream] loaded ${label}: ${items.length} items in ${Date.now() - startedAt}ms`)
          return { items, warning: '' }
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'falha desconhecida'
          const status = error instanceof ApiError ? error.status : 'unknown'
          console.warn(`[Xtream] failed ${label} after ${Date.now() - startedAt}ms (status ${status})`)
          return { items: [], warning: `${label}: ${detail}` }
        }
      }))
      const [lc, mc, sc] = await categoryPromise
      const warnings = results.map(result => result.warning).filter(Boolean)
      if (warnings.length === catalogActions.length) {
        throw new ApiError(`O provedor autenticou, mas não foi possível carregar o catálogo. ${warnings.join(' ')}`, 502)
      }
      const [live, movies, series] = results.map(result => result.items)
      if (!live.length && !movies.length && !series.length) {
        const detail = warnings.length ? ` Detalhes: ${warnings.join(' ')}` : ''
        throw new ApiError(`O acesso foi validado, mas o provedor retornou 0 canais, filmes e séries. Confira o endereço e a assinatura da conta.${detail}`, 422)
      }

      const sid = findOrCreateSession(creds)
      saveSessions()
      const catalog = buildXtreamCatalog(sid, live, movies, series, lc, mc, sc)
      if (b.paged === true) {
        xtreamCatalogs.set(sid, { items: catalog.items, createdAt: Date.now() })
        while (xtreamCatalogs.size > 3) xtreamCatalogs.delete(xtreamCatalogs.keys().next().value)
      }

      return json(req, res, 200, {
        sessionId: sid, items: b.paged === true ? [] : catalog.items, paged: b.paged === true,
        catalogCounts: b.paged === true ? catalog.catalogCounts : undefined,
        catalogCategories: b.paged === true ? catalog.catalogCategories : undefined,
        liveCount: catalog.catalogCounts.live, movieCount: catalog.catalogCounts.movie, seriesCount: catalog.catalogCounts.series,
        accountStatus: account.user_info.status || 'desconhecido',
        expiration: formatExpiration(account.user_info.exp_date),
        warnings
      })
    }

    const refreshMatch = u.pathname.match(/^\/api\/xtream\/session\/([a-f0-9]{48})\/refresh$/)
    if (req.method === 'POST' && refreshMatch) {
      const [, sid] = refreshMatch
      const session = sessions.get(sid)
      if (!session) return json(req, res, 401, { error: 'Sessão Xtream expirada. Reconecte a lista em Minhas listas.' })
      const body = await readJsonBody(req)
      const account = await xtreamApi(session, '')
      if (!account || !account.user_info || String(account.user_info.auth) !== '1') {
        return json(req, res, 401, { error: 'A conta Xtream não está mais autenticada. Reconecte a lista em Minhas listas.' })
      }

      const categoryActions = [
        ['get_live_categories', 'categorias de canais'],
        ['get_vod_categories', 'categorias de filmes'],
        ['get_series_categories', 'categorias de séries']
      ]
      const categoryResults = await Promise.all(categoryActions.map(async ([action, label]) => {
        try { return await xtreamList(session, action, label) } catch (error) {
          console.warn(`[Xtream] refresh failed ${label}: ${error instanceof Error ? error.message : 'falha desconhecida'}`)
          return []
        }
      }))
      const catalogActions = [
        ['get_live_streams', 'canais ao vivo'],
        ['get_vod_streams', 'filmes'],
        ['get_series', 'séries']
      ]
      const catalogResults = await Promise.all(catalogActions.map(async ([action, label]) => {
        try { return { items: await xtreamList(session, action, label), warning: '' } } catch (error) {
          const detail = error instanceof Error ? error.message : 'falha desconhecida'
          console.warn(`[Xtream] refresh failed ${label}: ${detail}`)
          return { items: [], warning: `${label}: ${detail}` }
        }
      }))
      const warnings = catalogResults.map(result => result.warning).filter(Boolean)
      if (warnings.length === catalogActions.length) {
        throw new ApiError(`Não foi possível atualizar o catálogo Xtream. ${warnings.join(' ')}`, 502)
      }
      const [live, movies, series] = catalogResults.map(result => result.items)
      if (!live.length && !movies.length && !series.length) {
        throw new ApiError('A conta autenticou, mas o provedor retornou um catálogo vazio.', 422)
      }

      const catalog = buildXtreamCatalog(
        sid, live, movies, series,
        categoryResults[0], categoryResults[1], categoryResults[2]
      )
      const paged = body.paged === true
      if (paged) {
        xtreamCatalogs.set(sid, { items: catalog.items, createdAt: Date.now() })
        while (xtreamCatalogs.size > 3) xtreamCatalogs.delete(xtreamCatalogs.keys().next().value)
      } else {
        xtreamCatalogs.delete(sid)
      }
      saveSessions()
      return json(req, res, 200, {
        sessionId: sid,
        items: paged ? [] : catalog.items,
        paged,
        catalogCounts: paged ? catalog.catalogCounts : undefined,
        catalogCategories: paged ? catalog.catalogCategories : undefined,
        liveCount: catalog.catalogCounts.live,
        movieCount: catalog.catalogCounts.movie,
        seriesCount: catalog.catalogCounts.series,
        accountStatus: account.user_info.status || 'desconhecido',
        expiration: formatExpiration(account.user_info.exp_date),
        warnings
      })
    }

    const catalogMatch = u.pathname.match(/^\/api\/xtream\/catalog\/([a-f0-9]{48})$/)
    if (req.method === 'GET' && catalogMatch) {
      const [, sid] = catalogMatch
      let cached = xtreamCatalogs.get(sid)
      if (!cached || Date.now() - cached.createdAt > 30 * 60 * 1000) {
        const session = sessions.get(sid)
        if (!session) return json(req, res, 401, { error: 'Sessão Xtream expirada no servidor. Reconecte a lista em Minhas listas.' })
        try {
          const [live, movies, series, liveCats, movieCats, seriesCats] = await Promise.all([
            xtreamList(session, 'get_live_streams', 'canais ao vivo'), xtreamList(session, 'get_vod_streams', 'filmes'), xtreamList(session, 'get_series', 'séries'),
            xtreamList(session, 'get_live_categories', 'categorias de canais').catch(() => []), xtreamList(session, 'get_vod_categories', 'categorias de filmes').catch(() => []), xtreamList(session, 'get_series_categories', 'categorias de séries').catch(() => [])
          ])
          const catalog = buildXtreamCatalog(sid, live, movies, series, liveCats, movieCats, seriesCats)
          cached = { items: catalog.items, createdAt: Date.now() }
          xtreamCatalogs.set(sid, cached)
        } catch (error) {
          return json(req, res, error instanceof ApiError ? error.status : 502, { error: `Não foi possível atualizar o catálogo. ${error instanceof Error ? error.message : ''}` })
        }
      }
      cached.createdAt = Date.now()

      const kind = u.searchParams.get('kind') || 'all'
      if (!['all', 'live', 'movie', 'series'].includes(kind)) {
        throw new ApiError('Tipo de catálogo inválido.')
      }
      const offset = Math.max(0, Number.parseInt(u.searchParams.get('offset') || '0', 10) || 0)
      const limit = Math.min(60, Math.max(1, Number.parseInt(u.searchParams.get('limit') || '24', 10) || 24))
      const query = (u.searchParams.get('q') || '').trim().toLocaleLowerCase()
      const group = u.searchParams.get('group') || ''
      const ids = (u.searchParams.get('ids') || '').split(',').filter(Boolean)
      const kids = u.searchParams.get('kids') === '1'
      let items = cached.items
      if (kind !== 'all') items = items.filter(item => item.kind === kind)
      if (query) items = items.filter(item => String(item.name || '').toLocaleLowerCase().includes(query))
      if (group) items = items.filter(item => item.group === group)
      if (ids.length) {
        const wanted = new Set(ids)
        items = items.filter(item => wanted.has(item.id))
      }
      if (kids) {
        items = items.filter(item => {
          const labels = `${item.name || ''} ${item.group || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
          const adult = /(?:^|[^\p{L}\p{N}])(?:adult(?:o|a|os|as)?|xxx|nsfw|porn(?:o|os|a|as)?|erotic(?:o|a|os|as)?|18\s*\+|\+\s*18|18\s*anos?)(?:$|[^\p{L}\p{N}])/iu.test(labels)
          return !adult && (item.kind === 'movie' || item.kind === 'series') &&
            item.rating && /^(?:l|livre|g|tv-y|tv-g|0\s*anos?|tv-y7(?:-fv)?|(?:10|12)\s*(?:anos?|years? old|\+)|\+(?:10|12)|tv-(?:10|12))$/i.test(String(item.rating).trim())
        })
      }
      return json(req, res, 200, {
        items: items.slice(offset, offset + limit),
        total: items.length,
        hasMore: offset + limit < items.length
      })
    }

    const seriesMatch = u.pathname.match(/^\/api\/xtream\/series\/([a-f0-9]{48})\/([A-Za-z0-9_-]+)$/)
    if (req.method === 'GET' && seriesMatch) {
      const [, sid, seriesId] = seriesMatch
      const session = sessions.get(sid)
      if (!session) return json(req, res, 401, { error: 'Sessão Xtream expirada. Conecte novamente em Minhas listas.' })
      return json(req, res, 200, await getReliableSeriesDetails(session, sid, seriesId))
    }

    const sessionMatch = u.pathname.match(/^\/api\/xtream\/session\/([a-f0-9]{48})$/)
    if (req.method === 'DELETE' && sessionMatch) {
      const removed = sessions.delete(sessionMatch[1])
      xtreamCatalogs.delete(sessionMatch[1])
      for (const key of seriesDetailsCache.keys()) if (key.startsWith(`${sessionMatch[1]}:`)) seriesDetailsCache.delete(key)
      if (removed) saveSessions()
      return json(req, res, 200, { ok: true, removed })
    }

    return json(req, res, 404, { error: 'Rota não encontrada.' })
  } catch (e) {
    if (!res.headersSent) json(req, res, e instanceof ApiError ? e.status : 500, { error: e.message || 'Erro interno.' })
    else res.destroy()
  }
})

const isDirectExecution = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false

server.on('error', err => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`❌ A porta ${PORT} já está em uso. Feche o outro processo ou defina API_PORT (ex.: API_PORT=8788).`)
    if (isDirectExecution) process.exit(1)
    return
  }
  console.error('Erro no servidor:', err)
})
process.on('uncaughtException', err => console.error('Erro não tratado:', err))
process.on('unhandledRejection', err => console.error('Promise rejeitada:', err))

if (isDirectExecution) {
  loadSessions()
  server.listen(PORT, HOST, () => {
    console.log(`✅ NEXA TV API v${VERSION} ON: http://${HOST}:${PORT}`)
    if (!STRICT_TLS) console.log('ℹ️  TLS permissivo (certificados inválidos de provedores são aceitos). Use STRICT_TLS=1 para exigir certificados válidos.')
  })
}

export { server, sessions, loadSessions }
