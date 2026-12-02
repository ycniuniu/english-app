import { createHash } from 'node:crypto'
import {
  classifyPublicPath,
  entryAssetsFromHtml,
  extractImports,
  isHeavyAsset,
  isOcrChunk,
  resolveSpecifier,
} from './shell-paths.js'

function pathnameOf(file) {
  return `/${String(file).replace(/^\//, '')}`
}

function skipInstall(name) {
  return /pdf(?:\.worker)?[-.]|worker-entry|offline-mt|ort-setup|ocr-runtime|\.(?:wasm|mjs)$/i.test(String(name || ''))
}

function allowedFile(name) {
  return !isHeavyAsset(pathnameOf(name)) && !isOcrChunk(name) && !skipInstall(name) && name !== 'sw.js'
}

function isLocalSpecifier(spec) {
  return (spec.startsWith('.') || spec.startsWith('/')) && /\.(?:js|css)$/.test(spec.split('?')[0])
}

export function buildPrecachePlan({ html, chunks, cssFiles = [], publicPaths = [] }) {
  const files = chunks instanceof Map ? chunks : new Map(chunks || [])
  const css = new Set(cssFiles)
  const { scripts, styles, preloads } = entryAssetsFromHtml(html)
  const entry = scripts[0]
  if (!entry) throw new Error('index.html has no script to precache')
  const entryName = entry.replace(/^\//, '').split('?')[0]
  if (!files.has(entryName)) throw new Error(`shell entry ${entryName} is not in the build`)

  const required = new Set()
  const warm = new Set()

  function walk(name, bucket) {
    if (!allowedFile(name)) return
    if (!files.has(name) && !css.has(name)) return
    if (required.has(name)) return
    if (bucket === 'warm' && warm.has(name)) return
    if (bucket === 'warm') warm.add(name)
    else required.add(name)
    const code = files.get(name) || ''
    const imports = extractImports(code)
    for (const spec of imports.linked) {
      if (!isLocalSpecifier(spec) || /ocr-runtime|offline-mt|ort-setup/i.test(spec)) continue
      walk(resolveSpecifier(name, spec), bucket)
    }
    for (const spec of imports.dynamic) {
      if (!isLocalSpecifier(spec) || /ocr-runtime|offline-mt|ort-setup/i.test(spec)) continue
      walk(resolveSpecifier(name, spec), 'warm')
    }
  }

  walk(entryName, 'required')
  for (const href of [...styles, ...preloads]) {
    const name = href.replace(/^\//, '').split('?')[0]
    if (css.has(name) || files.has(name)) walk(name, 'required')
  }
  for (const name of css) {
    if (allowedFile(name) && name.startsWith('assets/')) required.add(name)
  }

  for (const path of publicPaths) {
    const kind = classifyPublicPath(path)
    if (kind === 'required') required.add(String(path).replace(/^\//, ''))
    if (kind === 'warm') warm.add(String(path).replace(/^\//, ''))
  }

  for (const name of required) warm.delete(name)

  const precache = ['/', '/index.html', ...[...required].map(pathnameOf)]
    .filter((url, index, all) => all.indexOf(url) === index)
    .sort()
  const warmUrls = [...warm]
    .map(pathnameOf)
    .filter((url) => !precache.includes(url))
    .sort()
  const cacheName = `kaikou-shell-${createHash('sha256').update([...precache, ...warmUrls].join('\n')).digest('hex').slice(0, 10)}`
  return { precache, warm: warmUrls, cacheName }
}
