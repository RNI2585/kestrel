/*
 * Kestrel runs entirely in the browser, so a thin cache is enough to make it
 * work offline. Navigations try the network first (so a new build is picked up
 * as soon as the phone is online and the cached copy is only the fallback);
 * hashed build assets are served from the cache and never change.
 */
const CACHE = 'kestrel-shell-v4'
const SCOPE_ROOT = new URL('./', self.registration.scope).pathname
const shellPath = (path) => new URL(path, self.registration.scope).pathname
const SHELL = [
  SCOPE_ROOT,
  shellPath('manifest.webmanifest'),
  shellPath('icons/icon-192.png'),
  shellPath('icons/icon-512.png'),
  shellPath('icons/icon-maskable-512.png'),
  shellPath('icons/apple-touch-icon.png'),
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('kestrel-shell-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === self.location.pathname) return
  // Market-data proxies must stay live; never serve them from the shell cache.
  if (url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match(SCOPE_ROOT))
            .then((cached) => cached || Response.error()),
        ),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      })
    }),
  )
})
