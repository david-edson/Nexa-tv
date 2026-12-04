export type DisplayCapabilities = {
  userAgent: string
  screenWidth: number
  screenHeight: number
  viewportWidth: number
  viewportHeight: number
  devicePixelRatio: number
  maxTouchPoints?: number
  hasTouchEvent: boolean
  finePointer: boolean
}

export function shouldUseTvLayout(display: DisplayCapabilities): boolean {
  const tvUserAgent = /(?:android\s*tv|google\s*tv|googletv|smart[- ]?tv|tv\s*box|bravia|(?:^|[\s;(])aft(?:b|m|s|t|v)?(?:[\s;)]|$)|mitv|nvidia\s*shield|tigre[\s_-]*2)/i
  if (tvUserAgent.test(display.userAgent)) return true
  if (!/android/i.test(display.userAgent)) return false

  const screenSize = Math.max(display.screenWidth, display.screenHeight)
  const scaledScreenSize = screenSize * Math.max(display.devicePixelRatio || 1, 1)
  const isLargeDisplay = screenSize >= 960 || scaledScreenSize >= 1600
  const isLandscape = display.viewportWidth > display.viewportHeight
  if (!isLargeDisplay || !isLandscape) return false

  const mobileUserAgent = /(?:mobile|iphone|ipod)/i.test(display.userAgent)
  const noTouch = typeof display.maxTouchPoints === 'number'
    ? display.maxTouchPoints === 0
    : !display.hasTouchEvent
  return !mobileUserAgent || noTouch || display.finePointer || screenSize >= 1200
}
