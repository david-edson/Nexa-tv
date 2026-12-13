import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Clock3, Film, Heart, Play, Star } from 'lucide-react'
import { apiUrl } from '../lib/api'
import { getResumableProgress, PLAYBACK_PROGRESS_EVENT, readPlaybackProgress } from '../lib/playback-progress'
import type { MediaItem } from '../types'

type MovieMetadata = { title?: string; overview?: string; backdrop?: string; poster?: string; year?: string; runtime?: number; rating?: number; genres?: string }
type Props = { movie: MediaItem; isFavorite: boolean; onFavorite: (item: MediaItem) => void; onPlay: () => void; onClose: () => void }

export default function MovieDetails({ movie, isFavorite, onFavorite, onPlay, onClose }: Props) {
  const [metadata, setMetadata] = useState<MovieMetadata | null>(null)
  const [progress, setProgress] = useState(() => {
    try { return getResumableProgress(readPlaybackProgress(movie.id)) } catch { return null }
  })

  useEffect(() => {
    let active = true
    fetch(apiUrl(`/api/discovery/title?query=${encodeURIComponent(movie.name)}`))
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (active) setMetadata(result?.metadata || null) })
      .catch(() => { if (active) setMetadata(null) })
    return () => { active = false }
  }, [movie.name])

  useEffect(() => {
    const update = () => {
      try { setProgress(getResumableProgress(readPlaybackProgress(movie.id))) } catch { setProgress(null) }
    }
    window.addEventListener(PLAYBACK_PROGRESS_EVENT, update)
    return () => window.removeEventListener(PLAYBACK_PROGRESS_EVENT, update)
  }, [movie.id])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const title = metadata?.title || movie.name
  const overview = metadata?.overview || movie.plot || 'Sinopse não disponível para este título.'
  const poster = metadata?.poster || movie.logo
  const backdrop = metadata?.backdrop || movie.backdrop || poster
  const year = metadata?.year || movie.year
  const rating = metadata?.rating || 0
  const genres = metadata?.genres || movie.genre || movie.group
  const runtime = metadata?.runtime ? `${Math.floor(metadata.runtime / 60)}h ${metadata.runtime % 60}min` : ''
  const progressPercent = progress ? Math.min(100, Math.round(progress.time / progress.duration * 100)) : 0
  return (
    <section className="movie-details" aria-label={`Detalhes de ${title}`}>
      <div className="movie-details-backdrop" style={backdrop ? { backgroundImage: `url("${backdrop}")` } : undefined} />
      <div className="movie-details-shade" />
      <button className="movie-details-back icon-btn" onClick={onClose} aria-label="Voltar"><ArrowLeft /></button>
      <div className="movie-details-content">
        <div className="movie-details-poster">{poster ? <img src={poster} alt={`Pôster de ${title}`} /> : <Film size={40} />}</div>
        <div className="movie-details-info">
          <div className="eyebrow"><Film size={14} /> FILME</div>
          <h1>{title}</h1>
          <div className="movie-details-badges">
            {rating > 0 && <span><Star size={14} fill="currentColor" /> {rating.toFixed(1)}</span>}
            {year && <span><CalendarDays size={14} /> {year}</span>}
            {runtime && <span><Clock3 size={14} /> {runtime}</span>}
            {movie.rating && <span>{movie.rating}</span>}
          </div>
          {genres && <p className="movie-details-genres">{genres}</p>}
          <div className="movie-details-actions">
            <button className="primary-btn" onClick={onPlay}><Play size={17} fill="currentColor" /> {progress ? `Continuar assistindo · ${progressPercent}%` : 'Assistir / Play'}</button>
            <button className="secondary-btn" onClick={() => onFavorite(movie)}><Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} /> {isFavorite ? 'Nos favoritos' : 'Favoritar'}</button>
          </div>
          <p className="movie-details-overview">{overview}</p>
          {movie.cast && <p className="movie-details-meta"><b>Elenco:</b> {movie.cast}</p>}
          {movie.director && <p className="movie-details-meta"><b>Direção:</b> {movie.director}</p>}
        </div>
      </div>
    </section>
  )
}
