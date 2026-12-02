import { RUNTIME_CACHE, isHeavyAsset, isOcrChunk } from './shell-paths.js'

const SHELL_CACHE_PREFIX = 'kaikou-shell-'

export function cacheable(response) {
  if (!response || response.ok !== true || response.status === 206) return false
  const type = response.type
  if (type === 'opaque' || type === 'opaqueredirect' || type === 'error') return false
  return true
}

export function isStaticPath(pathname) {
  if (isHeavyAsset(pathname)) return false
  if (pathname.startsWith('/assets/')) return true
  if (isOcrChunk(pathname)) return false
  if (pathname.startsWith('/ja-reading/')) return true
  return /\.(?:js|css|png|svg|ico|jpg|jpeg|webp|json|webmanifest)$/i.test(pathname)
}

export function planRequest(request, origin) {
  let url
  try {
    url = new URL(request.url, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  const method = request.method || 'GET'
  if (method !== 'GET') return null
  if (request.headers?.get?.('range')) return null
  const pathname = url.pathname
  if (pathname === '/sw.js' || isHeavyAsset(pathname)) return null
  const navigating = request.mode === 'navigate' || request.destination === 'document'
  if (navigating && (pathname === '/' || pathname === '/index.html')) {
    return { kind: 'shell', url, key: `${origin}/` }
  }
  if (isStaticPath(pathname)) return { kind: 'static', url, key: `${origin}${pathname}` }
  return null
}

export function offlineDocument() {
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>开口</title><p>当前没有网络，页面还没缓存好。联网打开一次后就能离线使用。</p></html>'
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export function offlineAsset(pathname) {
  const message = '当前没有网络，这个内容还没缓存。'
  const html = pathname.endsWith('.html')
  return new Response(html ? `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>开口</title><p>${message}</p></html>` : message, {
    status: 503,
    headers: {
      'Content-Type': html ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

async function storeResponse(cache, url, response) {
  if (!cacheable(response)) return false
  try {
    const body = response.redirected ? await response.blob() : null
    const stored = body
      ? new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
      : response.clone()
    await cache.put(url, stored)
    return true
  } catch {
    return false
  }
}

async function batches(items, size, task) {
  for (let index = 0; index < items.length; index += size) {
    await Promise.all(items.slice(index, index + size).map(task))
  }
}

export async function installShell(caches, fetchImpl, { cacheName, precache = [], warm = [], origin }) {
  const cache = await caches.open(cacheName)
  const missed = []
  await batches(precache, 6, async (path) => {
    const url = new URL(path, origin).href
    try {
      const response = await fetchImpl(url)
      const stored = await storeResponse(cache, url, response)
      if (!stored) missed.push(path)
    } catch {
      missed.push(path)
    }
  })
  if (missed.length) throw new Error(`shell cache failed: ${missed.join(' ')}`)
  await batches(warm, 6, async (path) => {
    const url = new URL(path, origin).href
    try {
      const response = await fetchImpl(url)
      await storeResponse(cache, url, response)
    } catch {
      // A missing article should not stop the app shell from installing.
    }
  })
}

export async function activateShell(caches, cacheName) {
  const keys = await caches.keys()
  await Promise.all(
    keys.filter((key) => key.startsWith(SHELL_CACHE_PREFIX) && key !== cacheName).map((key) => caches.delete(key)),
  )
}

async function matchCached(cache, request, key) {
  if (!cache?.match) return null
  const direct = await cache.match(request, { ignoreSearch: true })
  if (direct) return direct
  if (key) return cache.match(key)
  return null
}

export function startFetch(request, ctx) {
  const plan = planRequest(request, ctx.origin)
  if (!plan) return null
  let finishWait = () => {}
  const wait = new Promise((resolve) => {
    finishWait = resolve
  })
  const response = (async () => {
    try {
      let cache = null
      try {
        cache = await ctx.caches.open(ctx.cacheName)
      } catch {
        cache = null
      }
      const runtimeAsset = /\.(?:wasm|mjs)$/i.test(plan.url.pathname)
      let runtimeCache = null
      if (runtimeAsset) {
        try {
          runtimeCache = await ctx.caches.open(RUNTIME_CACHE)
        } catch {
          runtimeCache = null
        }
      }
      const cached = (cache ? await matchCached(cache, request, plan.key) : null) || (runtimeCache ? await runtimeCache.match(plan.key) : null)
      const update = (async () => {
        try {
          const fresh = await ctx.fetchImpl(plan.key)
          const store = runtimeAsset && runtimeCache ? runtimeCache : cache
          if (store && fresh && cacheable(fresh)) {
            const shellKey = new URL('/index.html', ctx.origin).href
            await storeResponse(store, plan.key, fresh.clone())
            if (plan.kind === 'shell' && cache && plan.key !== shellKey) await storeResponse(cache, shellKey, fresh.clone())
          }
          return fresh
        } catch {
          return null
        }
      })().finally(() => finishWait())
      if (cached) return cached
      const fresh = await update
      if (fresh && cacheable(fresh)) return fresh
      return plan.kind === 'shell' ? offlineDocument() : offlineAsset(plan.url.pathname)
    } catch {
      finishWait()
      return plan.kind === 'shell' ? offlineDocument() : offlineAsset(new URL(request.url, ctx.origin).pathname)
    }
  })()
  return { response, wait }
}

export function attachShellWorker(scope, options) {
  const origin = options.origin || scope.location.origin
  const ctx = () => ({
    caches: scope.caches,
    fetchImpl: (input, init) => scope.fetch(input, init),
    cacheName: options.cacheName,
    origin,
  })
  scope.addEventListener('install', (event) => {
    event.waitUntil(
      installShell(scope.caches, (input, init) => scope.fetch(input, init), { ...options, origin }).then(() => scope.skipWaiting?.()),
    )
  })
  scope.addEventListener('activate', (event) => {
    event.waitUntil(activateShell(scope.caches, options.cacheName))
  })
  scope.addEventListener('fetch', (event) => {
    const job = startFetch(event.request, ctx())
    if (!job) return
    event.respondWith(job.response)
    event.waitUntil(job.wait)
  })
}
