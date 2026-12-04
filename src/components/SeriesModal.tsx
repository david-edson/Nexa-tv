import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Calendar,
  Clapperboard,
  Clock,
  Film,
  Heart,
  Loader2,
  Play,
  RefreshCw,
  Settings,
  Star,
  AlertCircle
} from 'lucide-react'
import { fetchSeriesDetails } from '../lib/xtream'
import { getPlaybackStatus, PLAYBACK_PROGRESS_EVENT, readPlaybackProgress } from '../lib/playback-progress'
import type { MediaItem, SeriesDetails, SeriesEpisode } from '../types'

type Props = {
  series: MediaItem
  sessionId?: string
  isFavorite: boolean
  onToggleFavorite: (item: MediaItem) => void
  onPlayEpisode: (episodeItem: MediaItem, seriesContext: { details: SeriesDetails; episode: SeriesEpisode }) => void
  onGoToSettings: () => void
  onClose: () => void
}

export default function SeriesModal({
  series,
  sessionId,
  isFavorite,
  onToggleFavorite,
  onPlayEpisode,
  onGoToSettings,
  onClose
}: Props) {
  const [details, setDetails] = useState<SeriesDetails | null>(series.embeddedSeries || null)
  const [selectedSeason, setSelectedSeason] = useState<number>(1)
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>('')
  const [loading, setLoading] = useState<boolean>(!series.embeddedSeries)
  const [error, setError] = useState<string>('')
  const [reloadKey, setReloadKey] = useState<number>(0)
  const [progressRevision, setProgressRevision] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.player-overlay')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    // Se a série veio agrupada de uma lista M3U, os episódios já estão prontos localmente!
    if (series.embeddedSeries) {
      const data = series.embeddedSeries
      setDetails(data)
      setLoading(false)
      setError('')
      if (data.seasons.length > 0) {
        const firstSeason = data.seasons[0].seasonNumber
        setSelectedSeason(firstSeason)
        const firstEp = data.episodesBySeason[String(firstSeason)]?.[0]
        setSelectedEpisodeId(firstEp ? firstEp.id : '')
      }
      return
    }

    let active = true
    setLoading(true)
    setError('')

    const resolvedSessionId = series.sessionId || sessionId
    const seriesId = series.streamId

    if (!resolvedSessionId || !seriesId) {
      setLoading(false)
      setError('Esta série não possui uma sessão Xtream ativa vinculada. Reconecte a lista em Minhas listas.')
      return
    }

    fetchSeriesDetails(resolvedSessionId, seriesId)
      .then(data => {
        if (!active) return
        setDetails(data)
        if (data.seasons.length > 0) {
          const firstSeason = data.seasons[0].seasonNumber
          setSelectedSeason(firstSeason)
          const firstEp = data.episodesBySeason[String(firstSeason)]?.[0]
          setSelectedEpisodeId(firstEp ? firstEp.id : '')
        }
      })
      .catch(err => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Erro inesperado ao carregar episódios.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [series, sessionId, reloadKey])

  const title = details?.name || series.name
  const cover = details?.cover || series.logo
  const backdrop = details?.backdrop || series.backdrop || cover
  const plot = details?.plot || series.plot
  const rating = details?.rating || series.rating
  const year = details?.releaseDate || series.year
  const genre = details?.genre || series.genre
  const cast = details?.cast || series.cast
  const director = details?.director || series.director

  const episodes = details?.episodesBySeason[String(selectedSeason)] || []
  const episodeStatuses = useMemo(() => new Map(episodes.map(episode => {
    try {
      return [episode.id, getPlaybackStatus(readPlaybackProgress(`xt-ep-${episode.id}`))] as const
    } catch (error) {
      console.error(`Não foi possível carregar o progresso do episódio ${episode.id}:`, error)
      return [episode.id, 'unwatched'] as const
    }
  })), [episodes, progressRevision])

  useEffect(() => {
    const updateProgress = () => setProgressRevision(revision => revision + 1)
    window.addEventListener(PLAYBACK_PROGRESS_EVENT, updateProgress)
    window.addEventListener('storage', updateProgress)
    return () => {
      window.removeEventListener(PLAYBACK_PROGRESS_EVENT, updateProgress)
      window.removeEventListener('storage', updateProgress)
    }
  }, [])

  function handleChangeSeason(seasonNumber: number) {
    setSelectedSeason(seasonNumber)
    const firstEp = details?.episodesBySeason[String(seasonNumber)]?.[0]
    setSelectedEpisodeId(firstEp ? firstEp.id : '')
  }

  function handleSelectEpisode(ep: SeriesEpisode) {
    if (!details) return
    setSelectedEpisodeId(ep.id)
    const playable: MediaItem = {
      id: `xt-ep-${ep.id}`,
      streamId: ep.id,
      sessionId: series.sessionId || sessionId,
      name: `${title} — T${String(ep.season).padStart(2, '0')}E${String(ep.episodeNum).padStart(2, '0')} · ${ep.title}`,
      url: ep.url,
      group: `${series.group} · Temporada ${ep.season}`,
      logo: ep.cover || cover,
      kind: 'movie',
      extension: ep.extension,
      plot: ep.plot
    }
    onPlayEpisode(playable, { details, episode: ep })
  }

  function handleQuickPlaySelected() {
    const target = episodes.find(e => e.id === selectedEpisodeId) || episodes[0]
    if (target) handleSelectEpisode(target)
  }

  return (
    <div className="series-view">
      <div className="series-topbar">
        <button className="secondary-btn" onClick={onClose}>
          <ArrowLeft size={16} /> Voltar para Séries
        </button>
        <div className="series-topbar-actions">
          <button
            className={`secondary-btn ${isFavorite ? 'fav-active-btn' : ''}`}
            onClick={() => onToggleFavorite(series)}
          >
            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} />
            {isFavorite ? 'Nos favoritos' : 'Favoritar série'}
          </button>
        </div>
      </div>

      <div className="series-hero">
        {backdrop && (
          <div
            className="series-backdrop"
            style={{ backgroundImage: `url(${backdrop})` }}
            aria-hidden="true"
          />
        )}
        <div className="series-hero-overlay" />

        <div className="series-hero-body">
          <div className="series-poster-box">
            {cover ? (
              <img
                src={cover}
                alt={title}
                onError={e => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            ) : (
              <div className="poster-placeholder">
                <Clapperboard />
                <span>NEXA TV</span>
              </div>
            )}
          </div>

          <div className="series-info">
            <div className="eyebrow">
              <Clapperboard size={13} /> SÉRIE · {series.group.toUpperCase()}
            </div>
            <h1>{title}</h1>

            <div className="series-badges">
              {rating && rating !== '0' && (
                <span className="series-badge highlight">
                  <Star size={13} fill="currentColor" /> {rating}
                </span>
              )}
              {year && (
                <span className="series-badge">
                  <Calendar size={13} /> {year}
                </span>
              )}
              {genre && (
                <span className="series-badge">
                  <Film size={13} /> {genre}
                </span>
              )}
              {details && (
                <span className="series-badge">
                  {details.seasons.length} temporada(s)
                </span>
              )}
            </div>

            {plot && <p className="series-plot">{plot}</p>}

            {(cast || director) && (
              <div className="series-credits">
                {director && (
                  <div>
                    <b>Direção:</b> <span>{director}</span>
                  </div>
                )}
                {cast && (
                  <div>
                    <b>Elenco:</b> <span>{cast}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {loading && (
        <div className="series-state-box">
          <Loader2 size={28} className="spin" />
          <h3>Carregando temporadas e episódios...</h3>
          <p>Consultando informações da série no provedor via backend seguro.</p>
        </div>
      )}

      {!loading && error && (
        <div className="series-state-box is-error">
          <AlertCircle size={30} />
          <h3>Não foi possível carregar os episódios</h3>
          <p>{error}</p>
          <div className="series-error-actions">
            <button className="primary-btn" onClick={() => setReloadKey(k => k + 1)}>
              <RefreshCw size={15} /> Tentar novamente
            </button>
            <button className="secondary-btn" onClick={onGoToSettings}>
              <Settings size={15} /> Ir para Minhas listas
            </button>
          </div>
        </div>
      )}

      {!loading && !error && details && (
        <div className="series-episodes-section">
          <div className="series-quick-picker">
            <div className="picker-group">
              <label htmlFor="season-select">Temporada</label>
              <select
                id="season-select"
                className="series-select"
                value={selectedSeason}
                onChange={e => handleChangeSeason(Number(e.target.value))}
              >
                {details.seasons.map(season => (
                  <option key={season.seasonNumber} value={season.seasonNumber}>
                    {season.name} ({season.episodeCount} capítulos)
                  </option>
                ))}
              </select>
            </div>

            <div className="picker-group">
              <label htmlFor="episode-select">Capítulo / Episódio</label>
              <select
                id="episode-select"
                className="series-select"
                value={selectedEpisodeId}
                onChange={e => setSelectedEpisodeId(e.target.value)}
              >
                {episodes.map(ep => (
                  <option key={ep.id} value={ep.id}>
                    Capítulo {String(ep.episodeNum).padStart(2, '0')} — {ep.title}
                  </option>
                ))}
              </select>
            </div>

            <button className="primary-btn picker-play-btn" onClick={handleQuickPlaySelected}>
              <Play size={16} fill="currentColor" /> Assistir capítulo
            </button>
          </div>

          <div className="season-tabs" role="tablist" aria-label="Temporadas">
            {details.seasons.map(season => (
              <button
                key={season.seasonNumber}
                role="tab"
                aria-selected={selectedSeason === season.seasonNumber}
                className={`season-tab ${selectedSeason === season.seasonNumber ? 'active' : ''}`}
                onClick={() => handleChangeSeason(season.seasonNumber)}
              >
                <span>{season.name}</span>
                <small>{season.episodeCount} cap.</small>
              </button>
            ))}
          </div>

          <div className="episodes-list">
            {episodes.map(ep => (
              <button
                key={ep.id}
                className={`episode-card ${selectedEpisodeId === ep.id ? 'is-selected' : ''}`}
                onClick={() => handleSelectEpisode(ep)}
              >
                <div className="episode-thumb">
                  {ep.cover || cover ? (
                    <img
                      src={ep.cover || cover}
                      alt=""
                      loading="lazy"
                      onError={e => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  ) : (
                    <Clapperboard size={24} />
                  )}
                  <span className="episode-play-badge">
                    <Play size={18} fill="currentColor" />
                  </span>
                  <span className="episode-num-tag">
                    CAP {String(ep.episodeNum).padStart(2, '0')}
                  </span>
                </div>

                <div className="episode-body">
                  <div className="episode-header">
                    <span
                      className={`episode-progress-dot episode-progress-dot--${episodeStatuses.get(ep.id) || 'unwatched'}`}
                      role="img"
                      aria-label={episodeStatuses.get(ep.id) === 'completed'
                        ? 'Episódio concluído'
                        : episodeStatuses.get(ep.id) === 'in-progress'
                          ? 'Episódio em andamento'
                          : 'Episódio não assistido'}
                      title={episodeStatuses.get(ep.id) === 'completed'
                        ? 'Concluído'
                        : episodeStatuses.get(ep.id) === 'in-progress'
                          ? 'Em andamento'
                          : 'Não assistido'}
                    />
                    <strong>
                      Capítulo {ep.episodeNum} — {ep.title}
                    </strong>
                    <div className="episode-meta-tags">
                      {ep.duration && (
                        <span>
                          <Clock size={12} /> {ep.duration}
                        </span>
                      )}
                      {ep.rating && ep.rating !== '0' && (
                        <span>
                          <Star size={12} fill="currentColor" /> {ep.rating}
                        </span>
                      )}
                      <span className="ext-pill">{ep.extension.toUpperCase()}</span>
                    </div>
                  </div>
                  {ep.plot && <p className="episode-plot">{ep.plot}</p>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
