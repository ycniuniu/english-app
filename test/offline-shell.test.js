import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { featureCacheMissMessage, PHOTO_OFFLINE_MESSAGE, TRANSLATE_OFFLINE_MESSAGE } from '../src/offline.js'
import { translatePhotoLines } from '../src/photo-translate.js'
import { buildPrecachePlan } from '../src/precache-manifest.js'
import { registerAppShell } from '../src/register-shell.js'
import { activateShell, installShell, planRequest, startFetch } from '../src/shell-cache.js'
import { isHeavyAsset } from '../src/shell-paths.js'
import { translateText } from '../src/translate.js'

const origin = 'https://learn.example'

function request(url, extra = {}) {
  return {
    url,
    method: extra.method || 'GET',
    mode: extra.mode || 'cors',
    destination: extra.destination || '',
    headers: { get: (name) => extra.headers?.[name.toLowerCase()] || null },
  }
}

function memoryCaches() {
  const stores = new Map()
  return {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)
      return {
        async put(url, response) {
          store.set(String(url), await response.text())
        },
        async match(candidate, options = {}) {
          const raw = typeof candidate === 'string' ? candidate : candidate.url
          const url = new URL(raw, origin)
          let key = null
          if (options.ignoreSearch) {
            key = [...store.keys()].find((item) => {
              const stored = new URL(item)
              return stored.origin === url.origin && stored.pathname === url.pathname
            })
          } else if (store.has(url.href)) key = url.href
          if (!key) return undefined
          return new Response(store.get(key), { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        },
      }
    },
    async keys() {
      return [...stores.keys()]
    },
    async delete(name) {
      return stores.delete(name)
    },
    stores,
  }
}

test('google fonts are not linked and the reading faces are system fonts', () => {
  const html = readFileSync('index.html', 'utf8')
  const css = readFileSync('src/styles.css', 'utf8')
  assert.equal(html.includes('fonts.googleapis.com'), false)
  assert.equal(html.includes('fonts.gstatic.com'), false)
  assert.equal(html.includes('Playfair'), false)
  assert.equal(html.includes('Noto Serif'), false)
  assert.equal(css.includes('Playfair'), false)
  assert.equal(css.includes('fonts.googleapis.com'), false)
  assert.match(css, /Songti SC/)
  assert.match(css, /Iowan Old Style/)
  assert.match(css, /Palatino/)
  assert.match(html, /PingFang SC/)
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/)
  assert.equal(html.includes('serviceWorker'), false)
  assert.equal(html.includes('service-worker'), false)
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
  assert.equal(manifest.name, '开口')
  assert.equal(manifest.short_name, '开口')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  const tip = readFileSync('src/IosInstallTip.jsx', 'utf8')
  assert.match(tip, /添加到主屏幕/)
  assert.match(tip, /知道了/)
})

test('translation and photo translation stop before the network when offline', async () => {
  let calls = 0
  const translated = await translateText('Hello', {
    online: false,
    fetchImpl() {
      calls += 1
      return Promise.reject(new Error('should not fetch'))
    },
  })
  assert.equal(translated.ok, false)
  assert.equal(translated.error, TRANSLATE_OFFLINE_MESSAGE)
  assert.match(translated.error, /没有网络/)
  assert.equal(calls, 0)

  const empty = await translateText('   ', { online: false })
  assert.match(empty.error, /请先输入/)

  let photoCalls = 0
  const photo = await translatePhotoLines(['Hello'], {
    online: false,
    translateImpl() {
      photoCalls += 1
      return Promise.resolve({ ok: true, text: '你好' })
    },
  })
  assert.equal(photo.ok, false)
  assert.equal(photo.error, PHOTO_OFFLINE_MESSAGE)
  assert.equal(photo.rows.length, 0)
  assert.equal(photoCalls, 0)
  assert.match(featureCacheMissMessage('词表', { offline: true }), /词表还没缓存/)
  assert.equal(featureCacheMissMessage('词表', { offline: false, onlineMessage: '词表没有载入。' }), '词表没有载入。')
})

test('the shell cache keeps the app and study files, not fonts or OCR models', () => {
  const chunks = new Map([
    [
      'assets/index-aaa.js',
      'import "./chunk-bbb.js"; import("./ielts-words-ccc.js"); import("./GrammarPanel-ddd.js"); import("./QuizPanel-hhh.js"); import("./ocr-runtime-eee.js");',
    ],
    ['assets/chunk-bbb.js', 'export const ready = true'],
    ['assets/ielts-words-ccc.js', 'export const words = []'],
    ['assets/GrammarPanel-ddd.js', 'import "./study-fff.js"; export const GrammarPanel = 1'],
    ['assets/QuizPanel-hhh.js', 'import("./pdf-iii.js"); import("./study-fff.js");'],
    ['assets/pdf-iii.js', 'export const pdf = 1'],
    ['assets/study-fff.js', 'export const points = []'],
    ['assets/ocr-runtime-eee.js', 'import "./ort-wasm-ggg.js"'],
    ['assets/ort-wasm-ggg.js', 'export const wasm = 1'],
  ])
  const html = '<link rel="stylesheet" href="/assets/index-aaa.css"><script type="module" src="/assets/index-aaa.js"></script>'
  const plan = buildPrecachePlan({
    html,
    chunks,
    cssFiles: ['assets/index-aaa.css', 'ja-reading/css/style.css'],
    publicPaths: [
      'manifest.webmanifest',
      'favicon.ico',
      'niu-badge.jpg',
      'icon-192.png',
      'apple-touch-icon.png',
      'ocr/PP-OCRv5_mobile_det_onnx_infer.tar',
      'ja-reading/fonts/KleeOne-Regular.ttf',
      'ja-reading/articles/n5-01.html',
      'ja-reading/data/articles.json',
      'ja-reading/css/style.css',
      'ja-reading/js/player.js',
      'ja-reading/index.html',
    ],
  })
  assert.ok(plan.precache.includes('/'))
  assert.ok(plan.precache.includes('/index.html'))
  assert.ok(plan.precache.includes('/assets/index-aaa.js'))
  assert.ok(plan.precache.includes('/assets/chunk-bbb.js'))
  assert.ok(plan.precache.includes('/assets/index-aaa.css'))
  assert.ok(plan.precache.includes('/manifest.webmanifest'))
  assert.ok(plan.precache.includes('/icon-192.png'))
  assert.ok(plan.precache.includes('/apple-touch-icon.png'))
  assert.ok(plan.precache.includes('/niu-badge.jpg'))
  assert.ok(plan.warm.includes('/assets/ielts-words-ccc.js'))
  assert.ok(plan.warm.includes('/assets/GrammarPanel-ddd.js'))
  assert.ok(plan.warm.includes('/assets/QuizPanel-hhh.js'))
  assert.ok(plan.warm.includes('/assets/study-fff.js'))
  assert.equal(plan.warm.includes('/assets/pdf-iii.js'), false)
  assert.equal(plan.precache.includes('/assets/pdf-iii.js'), false)
  assert.ok(plan.warm.includes('/ja-reading/css/style.css'))
  assert.equal(plan.precache.includes('/ja-reading/css/style.css'), false)
  assert.ok(plan.warm.includes('/ja-reading/articles/n5-01.html'))
  assert.ok(plan.warm.includes('/ja-reading/data/articles.json'))
  const joined = [...plan.precache, ...plan.warm].join('\n')
  assert.equal(joined.includes('ocr-runtime'), false)
  assert.equal(joined.includes('ort-wasm'), false)
  assert.equal(joined.includes('KleeOne'), false)
  assert.equal(joined.includes('.tar'), false)
  assert.equal(joined.includes('/sw.js'), false)
  assert.equal(isHeavyAsset('/ja-reading/fonts/KleeOne-Regular.ttf'), true)
  assert.match(plan.cacheName, /^kaikou-shell-[0-9a-f]{10}$/)
})

test('an offline visit opens the cached shell and does not answer translation calls', async () => {
  const caches = memoryCaches()
  const files = new Map()
  const fetchImpl = async (url) => {
    files.set(url, (files.get(url) || 0) + 1)
    if (String(url).endsWith('/missing-warm.html')) throw new Error('missing')
    return new Response(`cached ${url}`, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  await installShell(caches, fetchImpl, {
    cacheName: 'kaikou-shell-test',
    origin,
    precache: ['/', '/index.html', '/assets/app.js', '/manifest.webmanifest'],
    warm: ['/ja-reading/articles/n5-01.html', '/missing-warm.html'],
  })

  const offlineFetch = async () => {
    throw new Error('offline')
  }
  const home = await startFetch(request(`${origin}/?source=home`, { mode: 'navigate', destination: 'document' }), {
    caches,
    fetchImpl: offlineFetch,
    cacheName: 'kaikou-shell-test',
    origin,
  }).response
  assert.equal(home.status, 200)
  assert.match(await home.text(), new RegExp(`cached ${origin}/`))

  const article = await startFetch(request(`${origin}/ja-reading/articles/n5-01.html`), {
    caches,
    fetchImpl: offlineFetch,
    cacheName: 'kaikou-shell-test',
    origin,
  }).response
  assert.match(await article.text(), /n5-01/)

  const missing = await startFetch(request(`${origin}/ja-reading/articles/missing.html`), {
    caches,
    fetchImpl: offlineFetch,
    cacheName: 'kaikou-shell-test',
    origin,
  }).response
  assert.equal(missing.status, 503)
  assert.match(await missing.text(), /没有网络/)

  assert.equal(planRequest(request('https://api.mymemory.translated.net/get?q=hi'), origin), null)
  assert.equal(planRequest(request(`${origin}/ocr/model.tar`), origin), null)
  assert.equal(planRequest(request(`${origin}/assets/ort.wasm`), origin), null)
  assert.equal(planRequest(request(`${origin}/ja-reading/fonts/KleeOne-Regular.ttf`), origin), null)
  assert.equal(planRequest(request(`${origin}/sw.js`), origin), null)
  assert.equal(startFetch(request('https://api.mymemory.translated.net/get?q=hi'), {
    caches,
    fetchImpl: offlineFetch,
    cacheName: 'kaikou-shell-test',
    origin,
  }), null)

  await activateShell(caches, 'kaikou-shell-test')
  caches.stores.set('kaikou-shell-old', new Map())
  caches.stores.set('opening-ocr-assets-v1', new Map())
  await activateShell(caches, 'kaikou-shell-test')
  const names = await caches.keys()
  assert.equal(names.includes('kaikou-shell-old'), false)
  assert.equal(names.includes('opening-ocr-assets-v1'), true)
  assert.equal(names.includes('kaikou-shell-test'), true)
  assert.equal(files.has(`${origin}/missing-warm.html`), true)
})

test('the service worker is registered only for a secure production visit', async () => {
  const calls = []
  const nav = {
    serviceWorker: {
      register(...args) {
        calls.push(args)
        if (args[1]?.updateViaCache) return Promise.reject(new Error('unsupported'))
        return Promise.resolve({ scope: args[1].scope })
      },
    },
  }
  const registered = await registerAppShell({
    prod: true,
    nav,
    location: { protocol: 'https:', hostname: 'learn.example' },
    isSecureContext: true,
  })
  assert.equal(registered, true)
  assert.equal(calls[0][0], '/sw.js')
  assert.equal(calls[0][1].scope, '/')
  assert.equal(calls[1][1].scope, '/')
  assert.equal(calls[1][1].updateViaCache, undefined)

  calls.length = 0
  assert.equal(await registerAppShell({ prod: false, nav, location: { protocol: 'https:', hostname: 'learn.example' }, isSecureContext: true }), false)
  assert.equal(calls.length, 0)
  assert.equal(
    await registerAppShell({
      prod: true,
      nav,
      location: { protocol: 'http:', hostname: 'example.test' },
      isSecureContext: false,
    }),
    false,
  )
  assert.equal(calls.length, 0)
})
