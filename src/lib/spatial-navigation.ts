export type SpatialDirection = 'up' | 'down' | 'left' | 'right'

export type SpatialRect = {
  left: number
  top: number
  right: number
  bottom: number
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd < bStart) return bStart - aEnd
  if (bEnd < aStart) return aStart - bEnd
  return 0
}

export function nearestSpatialIndex(
  current: SpatialRect,
  candidates: SpatialRect[],
  direction: SpatialDirection
): number | null {
  const currentX = (current.left + current.right) / 2
  const currentY = (current.top + current.bottom) / 2
  let bestIndex: number | null = null
  let bestScore = Infinity

  candidates.forEach((candidate, index) => {
    const centerX = (candidate.left + candidate.right) / 2
    const centerY = (candidate.top + candidate.bottom) / 2
    const primaryDelta = direction === 'up' ? currentY - centerY
      : direction === 'down' ? centerY - currentY
        : direction === 'left' ? currentX - centerX : centerX - currentX
    if (primaryDelta <= 0) return

    const primaryGap = direction === 'up' ? Math.max(0, current.top - candidate.bottom)
      : direction === 'down' ? Math.max(0, candidate.top - current.bottom)
        : direction === 'left' ? Math.max(0, current.left - candidate.right)
          : Math.max(0, candidate.left - current.right)
    const crossGap = direction === 'up' || direction === 'down'
      ? intervalGap(current.left, current.right, candidate.left, candidate.right)
      : intervalGap(current.top, current.bottom, candidate.top, candidate.bottom)
    const score = primaryGap + crossGap * 2 + primaryDelta * 0.05
    if (score < bestScore) {
      bestScore = score
      bestIndex = index
    }
  })

  return bestIndex
}
