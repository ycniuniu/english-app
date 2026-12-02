export const RUNTIME_CACHE = 'kaikou-runtime-v1'

export function isHeavyAsset(pathname) {
  const path = String(pathname || '').split('?')[0]
  if (/\/ocr\/|\.(?:tar|ttf|otf|woff2?)$|\/fonts\//i.test(path)) return true
  if (/\.(?:wasm|mjs)$/i.test(path) && !path.startsWith('/assets/')) return true
  return false
}

export function isOcrChunk(name) {
  return /ocr-runtime|onnxruntime|paddleocr|opencv|ort-wasm|@paddleocr/i.test(String(name || ''))
}

export function extractImports(code) {
  const text = String(code || '')
  const dynamic = []
  const linked = []
  const dynRe = /import\s*\(\s*["']([^"']+)["']\s*\)/g
  const linkRe = /(?:\bfrom|\bimport)\s*["']([^"']+)["']/g
  let match
  while ((match = dynRe.exec(text))) dynamic.push(match[1])
  while ((match = linkRe.exec(text))) linked.push(match[1])
  return { dynamic, linked }
}

export function resolveSpecifier(fromFile, spec) {
  const cleanFrom = String(fromFile || '').replace(/^\//, '').split('?')[0]
  const cleanSpec = String(spec || '').split('?')[0]
  if (cleanSpec.startsWith('/')) return cleanSpec.replace(/^\//, '')
  const out = cleanFrom.split('/').slice(0, -1)
  for (const part of cleanSpec.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

export function entryAssetsFromHtml(html) {
  const source = String(html || '')
  const scripts = []
  const styles = []
  const preloads = []
  const scriptRe = /<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi
  const linkRe = /<link\b[^>]*>/gi
  let match
  while ((match = scriptRe.exec(source))) {
    if (/\.js(?:\?|$)/.test(match[1])) scripts.push(match[1])
  }
  while ((match = linkRe.exec(source))) {
    const tag = match[0]
    const href = /href="([^"]+)"/i.exec(tag)?.[1]
    if (!href) continue
    if (/\.css(?:\?|$)/.test(href) && /stylesheet/i.test(tag)) styles.push(href)
    if (/\.js(?:\?|$)/.test(href) && /modulepreload|preload/i.test(tag)) preloads.push(href)
  }
  return { scripts, styles, preloads }
}

export function classifyPublicPath(path) {
  const normal = String(path || '').replace(/^\//, '').replace(/\\/g, '/')
  if (!normal || isHeavyAsset(`/${normal}`) || isOcrChunk(normal)) return null
  if (normal === 'manifest.webmanifest' || normal === 'favicon.ico' || normal === 'favicon.svg' || normal === 'niu-badge.jpg') {
    return 'required'
  }
  if (/^(?:apple-touch-icon|icon)[^/]*\.png$/.test(normal)) return 'required'
  if (
    normal === 'ja-reading/index.html' ||
    normal === 'ja-reading/data/articles.json' ||
    normal === 'ja-reading/css/style.css' ||
    normal === 'ja-reading/js/player.js'
  ) {
    return 'warm'
  }
  if (normal.startsWith('ja-reading/articles/') && normal.endsWith('.html')) return 'warm'
  return null
}
