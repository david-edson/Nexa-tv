export type SeriesEpisode = {
  id: string
  season: number
  episodeNum: number
  title: string
  plot?: string
  duration?: string
  rating?: string
  airDate?: string
  cover?: string
  extension: string
  url: string
}

export type SeriesSeason = {
  seasonNumber: number
  name: string
  overview?: string
  cover?: string
  episodeCount: number
  airDate?: string
}

export type SeriesDetails = {
  seriesId: string
  name: string
  cover?: string
  backdrop?: string
  plot?: string
  genre?: string
  cast?: string
  director?: string
  releaseDate?: string
  rating?: string
  seasons: SeriesSeason[]
  episodesBySeason: Record<string, SeriesEpisode[]>
}

export type MediaItem = {
  id: string
  name: string
  url: string
  group: string
  logo?: string
  backdrop?: string
  kind: 'live' | 'movie' | 'series'
  tvgId?: string
  streamId?: string
  sessionId?: string
  categoryId?: string
  extension?: string
  plot?: string
  rating?: string
  year?: string
  genre?: string
  cast?: string
  director?: string
  embeddedSeries?: SeriesDetails
}

export type Playlist = {
  id: string
  name: string
  source: string
  addedAt: number
  sessionId?: string
  catalogCounts?: { live: number; movie: number; series: number }
  catalogCategories?: { live: string[]; movie: string[]; series: string[] }
  items: MediaItem[]
}
