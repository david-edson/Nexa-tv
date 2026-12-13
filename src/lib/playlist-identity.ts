import type { MediaItem } from '../types'

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function takeMatch(queue: MediaItem[] | undefined, usedIds: Set<string>): MediaItem | undefined {
  while (queue?.length) {
    const match = queue.shift()
    if (match && !usedIds.has(match.id)) return match
  }
  return undefined
}

export function preservePlaylistItemIds(previous: MediaItem[], refreshed: MediaItem[]): MediaItem[] {
  const byUrl = new Map<string, MediaItem[]>()
  const byMetadata = new Map<string, MediaItem[]>()
  for (const item of previous) {
    const urlKey = normalize(item.url)
    const metadataKey = `${item.kind}|${normalize(item.name)}|${normalize(item.group)}`
    if (!byUrl.has(urlKey)) byUrl.set(urlKey, [])
    if (!byMetadata.has(metadataKey)) byMetadata.set(metadataKey, [])
    byUrl.get(urlKey)!.push(item)
    byMetadata.get(metadataKey)!.push(item)
  }

  const usedIds = new Set<string>()
  return refreshed.map(item => {
    const urlKey = normalize(item.url)
    const metadataKey = `${item.kind}|${normalize(item.name)}|${normalize(item.group)}`
    const match = takeMatch(byUrl.get(urlKey), usedIds) || takeMatch(byMetadata.get(metadataKey), usedIds)
    if (!match) {
      usedIds.add(item.id)
      return item
    }
    usedIds.add(match.id)
    return { ...item, id: match.id }
  })
}
