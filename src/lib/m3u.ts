import type { MediaItem, SeriesDetails, SeriesEpisode } from '../types'

const ATTR_RE = /([\w-]+)="([^"]*)"/g

function parseAttrs(header: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  ATTR_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ATTR_RE.exec(header))) attrs[m[1].toLowerCase()] = m[2]
  return attrs
}

function getAgeRating(attrs: Record<string, string>): string | undefined {
  const explicitAge = attrs['age-rating'] || attrs['rating-age'] || attrs['content-rating'] || attrs['tvg-age']
  if (explicitAge) {
    const value = explicitAge.trim()
    return /^\d{1,2}$/.test(value) ? `${value} anos` : value
  }

  const tvgRating = attrs['tvg-rating']?.trim()
  if (tvgRating && (/^(?:l|livre|g|tv-y|tv-g|tv-y7(?:-fv)?|tv-(?:10|12|14|16|18))$/i.test(tvgRating) ||
    /^(?:10|12|14|16|18)\s*(?:anos?|years? old|\+)$/i.test(tvgRating) ||
    /^\+(?:10|12|14|16|18)$/i.test(tvgRating))) return tvgRating
  return undefined
}

// Separa "#EXTINF:-1 attrs...,Nome" na primeira vírgula FORA de aspas (nomes podem ter vírgula).
function splitExtinf(line: string): { header: string; name: string } {
  let inQuote = false
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i)
    if (c === 34) inQuote = !inQuote
    else if (c === 44 && !inQuote) return { header: line.slice(0, i), name: line.slice(i + 1).trim() }
  }
  return { header: line, name: '' }
}

const EPISODE_PATTERNS = [
  /^(.*?)\s*[-–:|]?\s*\bS(\d{1,2})\s*[-._ ]*\s*E(\d{1,4})\b(.*)$/i,
  /^(.*?)\s*[-–:|]?\s*\bT(\d{1,2})\s*[-._ ]*\s*(?:E|EP)\s*(\d{1,4})\b(.*)$/i,
  /^(.*?)\s*[-–:|]?\s*\b(\d{1,2})x(\d{1,4})\b(.*)$/i,
  /^(.*?)\s*[-–:|]?\s*Temp(?:orada)?\.?\s*(\d{1,2})\s*[-–:|]?\s*Ep(?:is[oó]dio)?\.?\s*(\d{1,4})\b(.*)$/i,
  /^(.*?)\s*[-–:|]\s*(?:Ep(?:is[oó]dio)?|Cap(?:[ií]tulo)?)\.?\s*(\d{1,4})\b(.*)$/i
]

function cleanSeriesTitle(raw: string): string {
  return raw.replace(/\s*[[(](?:HD|FHD|4K|SD|DUB|LEG|DUBLADO|LEGENDADO)[\])]\s*/gi, ' ').replace(/[-–:|]+$/, '').replace(/\s{2,}/g, ' ').trim()
}

export function parseEpisodeInfo(rawName: string): { seriesName: string; season: number; episodeNum: number; episodeTitle: string } | null {
  const cleaned = rawName.trim()
  if (!/\d/.test(cleaned)) return null // todos os padrões exigem número: evita 5 regex por canal
  for (let i = 0; i < EPISODE_PATTERNS.length; i++) {
    const m = cleaned.match(EPISODE_PATTERNS[i])
    if (!m) continue
    if (i === 4) {
      const base = cleanSeriesTitle(m[1] || '')
      const episodeNum = Math.max(1, Number(m[2]) || 1)
      const extraTitle = (m[3] || '').replace(/^[-–:|.\s]+/, '').trim()
      if (base.length >= 2) return { seriesName: base, season: 1, episodeNum, episodeTitle: extraTitle || `Capítulo ${episodeNum}` }
    } else {
      const base = cleanSeriesTitle(m[1] || '')
      const season = Math.max(1, Number(m[2]) || 1)
      const episodeNum = Math.max(1, Number(m[3]) || 1)
      const extraTitle = (m[4] || '').replace(/^[-–:|.\s]+/, '').trim()
      if (base.length >= 2) return { seriesName: base, season, episodeNum, episodeTitle: extraTitle || `Episódio ${episodeNum}` }
    }
  }
  return null
}

function getExtensionFromUrl(url: string): string {
  let clean = url
  if (url.includes('?url=')) {
    try { clean = decodeURIComponent(url.split('?url=')[1] || '') } catch { clean = url }
  }
  const m = clean.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)
  return m ? m[1].toLowerCase() : 'mp4'
}

// Grupos típicos de canais ao vivo (ex.: "CANAIS | FILMES E SÉRIES", "SERIES 24H", "ESPORTES").
const LIVE_GROUP_RE = /\b(canais?|ao vivo|live|24\s?h|24 horas|esportes?|sports?|not[ií]cias|news|abertos?|fechados?|r[aá]dios?)\b/i

export function detectMediaKind(name: string, group: string, url: string, originalKind?: string): MediaItem['kind'] {
  const lowerUrl = url.toLowerCase()
  const lowerGroup = group.toLowerCase()
  const lowerName = name.toLowerCase()

  if (/\bs[eé]rie\s*[a-d]\b/i.test(lowerName) || /\bbrasileir[aã]o\b/i.test(lowerName)) return 'live'

  if (originalKind === 'series') return 'series'

  // URLs no padrão Xtream são definitivas.
  if (/\/series\//.test(lowerUrl)) return 'series'
  if (/\/movie\//.test(lowerUrl)) return 'movie'
  if (/\/live\//.test(lowerUrl)) return 'live'

  if (parseEpisodeInfo(name) !== null) return 'series'

  if (LIVE_GROUP_RE.test(lowerGroup)) return 'live'
  if (/\bs[eé]ries?\b|\bnovelas?\b|\bdoramas?\b|\banimes?\b/i.test(lowerGroup)) return 'series'
  if (/\bfilmes?\b|\bmovies?\b|\bvod\b|\bcinema\b|\blan[cç]amentos?\b/i.test(lowerGroup)) return 'movie'
  if (/\.(mp4|mkv|avi|mov|wmv)(\?|$)/i.test(lowerUrl)) return 'movie'

  return 'live'
}

/**
 * Agrupa episódios soltos em séries. É idempotente: itens já agrupados (sem URL) e itens
 * vindos do Xtream (que já trazem o tipo correto do servidor) passam sem alteração.
 * `idPrefix` torna os ids de séries únicos entre listas diferentes.
 */
export function groupSeriesItems(items: MediaItem[], idPrefix = 'x'): MediaItem[] {
  const output: MediaItem[] = []
  const seriesBuckets = new Map<string, { representative: MediaItem; episodesBySeason: Record<string, SeriesEpisode[]> }>()

  for (const item of items) {
    if (item.sessionId || item.streamId || item.embeddedSeries || (item.kind === 'series' && !item.url)) {
      output.push(item)
      continue
    }

    const actualKind = detectMediaKind(item.name, item.group, item.url, item.kind)
    const normalizedItem = actualKind !== item.kind ? { ...item, kind: actualKind } : item

    if (normalizedItem.kind !== 'series') {
      output.push(normalizedItem)
      continue
    }

    const parsed = parseEpisodeInfo(normalizedItem.name)
    const seriesTitle = parsed ? parsed.seriesName : cleanSeriesTitle(normalizedItem.name) || 'Séries Diversas'
    const seasonNum = parsed ? parsed.season : 1
    const episodeNum = parsed ? parsed.episodeNum : 1
    const episodeTitle = parsed ? parsed.episodeTitle : normalizedItem.name
    const bucketKey = `${seriesTitle.toLocaleLowerCase()}::${(normalizedItem.group || 'Outros').toLocaleLowerCase()}`

    let bucket = seriesBuckets.get(bucketKey)
    if (!bucket) {
      const slug = seriesTitle.toLocaleLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)
      bucket = {
        representative: { ...normalizedItem, id: `m3u-series-${idPrefix}-${seriesBuckets.size}-${slug}`, name: seriesTitle, kind: 'series', url: '' },
        episodesBySeason: {}
      }
      seriesBuckets.set(bucketKey, bucket)
      output.push(bucket.representative)
    }

    if (!bucket.representative.logo && normalizedItem.logo) bucket.representative.logo = normalizedItem.logo

    const sKey = String(seasonNum)
    if (!bucket.episodesBySeason[sKey]) bucket.episodesBySeason[sKey] = []
    bucket.episodesBySeason[sKey].push({
      id: normalizedItem.id, season: seasonNum, episodeNum, title: episodeTitle,
      cover: normalizedItem.logo, extension: getExtensionFromUrl(normalizedItem.url), url: normalizedItem.url
    })
  }

  for (const bucket of seriesBuckets.values()) {
    const seasonNumbers = Object.keys(bucket.episodesBySeason).map(Number).sort((a, b) => a - b)
    for (const num of seasonNumbers) bucket.episodesBySeason[String(num)].sort((a, b) => a.episodeNum - b.episodeNum)

    const details: SeriesDetails = {
      seriesId: bucket.representative.id, name: bucket.representative.name, cover: bucket.representative.logo,
      seasons: seasonNumbers.map(num => ({ seasonNumber: num, name: `Temporada ${num}`, episodeCount: bucket.episodesBySeason[String(num)].length })),
      episodesBySeason: bucket.episodesBySeason
    }
    bucket.representative.embeddedSeries = details
  }

  return output
}

export function parseM3U(content: string, idPrefix = 'x'): MediaItem[] {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  const rawResult: MediaItem[] = []
  let pending: { name: string; group: string; logo: string; tvgId: string; rating?: string } | null = null
  const runId = Math.random().toString(36).slice(2, 6)

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    if (line.startsWith('#EXTINF')) {
      const { header, name } = splitExtinf(line)
      const attrs = parseAttrs(header)
      pending = {
        name: name || attrs['tvg-name'] || 'Canal sem nome',
        group: attrs['group-title'] || '',
        logo: attrs['tvg-logo'] || '',
        tvgId: attrs['tvg-id'] || '',
        rating: getAgeRating(attrs)
      }
    } else if (line.startsWith('#EXTGRP:') && pending && !pending.group) {
      pending.group = line.slice(8).trim()
    } else if (!line.startsWith('#') && pending) {
      const group = pending.group || 'Outros'
      rawResult.push({
        id: `${idPrefix}-${runId}-${rawResult.length}`,
        name: pending.name, group, logo: pending.logo, tvgId: pending.tvgId, rating: pending.rating, url: line,
        kind: detectMediaKind(pending.name, group, line)
      })
      pending = null
    }
  }
  return groupSeriesItems(rawResult, idPrefix)
}
