import type { MediaItem } from '../types'
import { loadFavorites } from './storage'

const PROFILE_STORE_KEY = 'nexa-tv-profiles-v1'
export const MAX_PROFILES = 10

export type Profile = {
  id: string
  name: string
  avatar: string
  isKids: boolean
  favorites: string[]
  recent: string[]
}

export type ProfileStore = {
  profiles: Profile[]
  activeProfileId: string
  askOnStartup: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function defaultProfileStore(): ProfileStore {
  return {
    profiles: [{
      id: 'principal',
      name: 'Principal',
      avatar: '🐱',
      isKids: false,
      favorites: loadFavorites(),
      recent: []
    }],
    activeProfileId: 'principal',
    askOnStartup: true
  }
}

export function loadProfileStore(): ProfileStore {
  try {
    const raw = localStorage.getItem(PROFILE_STORE_KEY)
    if (!raw) return defaultProfileStore()

    const saved: unknown = JSON.parse(raw)
    if (!isRecord(saved) || !Array.isArray(saved.profiles)) return defaultProfileStore()

    const ids = new Set<string>()
    const profiles = saved.profiles
      .filter(isRecord)
      .map((item): Profile | null => {
        const id = typeof item.id === 'string' ? item.id.trim() : ''
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!id || !name || ids.has(id)) return null
        ids.add(id)
        return {
          id,
          name: name.slice(0, 24),
          avatar: typeof item.avatar === 'string' ? item.avatar : '🙂',
          isKids: item.isKids === true,
          favorites: stringArray(item.favorites),
          recent: stringArray(item.recent).slice(0, 24)
        }
      })
      .filter((item): item is Profile => item !== null)
      .slice(0, MAX_PROFILES)

    if (!profiles.length) return defaultProfileStore()

    const activeProfileId = typeof saved.activeProfileId === 'string' &&
      profiles.some(profile => profile.id === saved.activeProfileId)
      ? saved.activeProfileId
      : profiles[0].id

    return {
      profiles,
      activeProfileId,
      askOnStartup: typeof saved.askOnStartup === 'boolean' ? saved.askOnStartup : true
    }
  } catch (error) {
    console.error('Não foi possível carregar os perfis salvos:', error)
    return defaultProfileStore()
  }
}

export function saveProfileStore(store: ProfileStore): void {
  localStorage.setItem(PROFILE_STORE_KEY, JSON.stringify(store))
}

export function getAgeClassification(rating?: string): number | null {
  const value = rating?.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ')
  if (!value) return null
  if (/^(?:l|livre|g|tv-y|tv-g|0\s*anos?)$/.test(value)) return 0
  if (/^tv-y7(?:-fv)?$/.test(value)) return 7

  const match = value.match(/^tv-(10|12|14|16|18)$/i) ||
    value.match(/^(10|12|14|16|18)\s*(?:anos?|years? old|\+)$/i) ||
    value.match(/^\+(10|12|14|16|18)$/i)
  return match ? Number(match[1]) : null
}

export function isAdultContent(item: Pick<MediaItem, 'name' | 'group'>): boolean {
  const labels = `${item.name} ${item.group}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
  return /(?:^|[^\p{L}\p{N}])(?:adult(?:o|a|os|as)?|xxx|nsfw|porn(?:o|os|a|as)?|erotic(?:o|a|os|as)?|18\s*\+|\+\s*18|18\s*anos?)(?:$|[^\p{L}\p{N}])/iu.test(labels)
}

export function isKidAppropriate(item: Pick<MediaItem, 'kind' | 'rating' | 'name' | 'group'>): boolean {
  if (item.kind !== 'movie' && item.kind !== 'series') return false
  if (isAdultContent(item)) return false
  if (/\b(adulto|adult|xxx|porn[oô]?|er[oó]tic[oa])\b/i.test(`${item.name} ${item.group}`)) return false
  const age = getAgeClassification(item.rating)
  return age !== null && age <= 12
}
