export interface SeekableTimeRanges {
  readonly length: number
  start(index: number): number
  end(index: number): number
}

export function resolveSeekTarget(duration: number, seekable: SeekableTimeRanges, requestedTime: number): number | null {
  if (!Number.isFinite(requestedTime)) return null

  let nearestTime = 0
  let nearestDistance = Infinity
  for (let index = 0; index < seekable.length; index++) {
    const start = seekable.start(index)
    const end = seekable.end(index)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue
    const candidate = Math.max(start, Math.min(Math.max(start, end - 0.05), requestedTime))
    const distance = Math.abs(candidate - requestedTime)
    if (distance < nearestDistance) {
      nearestTime = candidate
      nearestDistance = distance
    }
  }
  if (nearestDistance < Infinity) return nearestTime

  if (!Number.isFinite(duration) || duration <= 0) return null
  return Math.max(0, Math.min(Math.max(0, duration - 0.05), requestedTime))
}
