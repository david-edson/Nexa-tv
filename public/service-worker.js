const CACHE_NAME = 'nexa-tv-shell-v1'
const APP_SHELL = [
  './',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png',
  './icons/nexa-tv-logo.svg',
  './media/nexa-tv-opening.mp4'
]

self.addEventListener('install', event => {
  event.waitUntil(
    fetch('./')
      .then(response => {
        if (!response.ok) throw new Error(`Não foi possível carregar o shell do app (${response.status}).`)
        return response.text()
      })
      .then(html => {
        const scope = new URL(self.registration.scope)
        const bundles = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)]
          .map(([, path]) => new URL(path, scope))
          .filter(url => url.origin === scope.origin)
          .map(url => url.href)
        return caches.open(CACHE_NAME).then(cache => cache.addAll([...APP_SHELL, ...bundles]))
      })
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('nexa-tv-shell-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  const scope = new URL(self.registration.scope)

  if (
    request.method !== 'GET' ||
    url.origin !== scope.origin ||
    url.pathname === `${scope.pathname}api` ||
    url.pathname.startsWith(`${scope.pathname}api/`)
  ) {
    return
  }

  if (url.pathname === new URL('./media/nexa-tv-opening.mp4', scope).pathname) {
    event.respondWith((async () => {
      const cached = await caches.match(new URL('./media/nexa-tv-opening.mp4', scope))
      if (!cached) return fetch(request)

      const range = request.headers.get('range')
      if (!range) return cached

      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      const data = await cached.arrayBuffer()
      const size = data.byteLength
      const suffixLength = match && !match[1] ? Number(match[2]) : 0
      const start = match ? (match[1] ? Number(match[1]) : Math.max(size - suffixLength, 0)) : -1
      const requestedEnd = match && match[2] ? Number(match[2]) : size - 1
      if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start < 0 || start >= size || requestedEnd < start) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${size}` }
        })
      }

      const end = Math.min(requestedEnd, size - 1)
      const body = data.slice(start, end + 1)
      return new Response(body, {
        status: 206,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(body.byteLength),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Content-Type': 'video/mp4'
        }
      })
    })())
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .catch(async () => {
          const cachedPage = await caches.match(request)
          return cachedPage || caches.match(new URL('./', scope))
        })
    )
    return
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached
      return fetch(request).then(response => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy))
        }
        return response
      })
    })
  )
})
