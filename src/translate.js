import { isDefinitelyOffline } from './offline.js'
import { findReadyHost, offlineNeededMessage, resolveTranslation } from './mt-models.js'
import { splitSentences } from './text.js'

const ENDPOINT = 'https://api.mymemory.translated.net/get'
const DEFAULT_MAX_BYTES = 450

export function pronounceText(source, result, english) {
  return String((english ? result : source) ?? '').trim()
}

export function translationDirection(text) {
  const direction = resolveTranslation(text, 'auto')
  return { from: direction.from, to: direction.to, english: direction.english, label: direction.label }
}

function utf8Bytes(value) {
  return new TextEncoder().encode(value).length
}

function breakByBytes(text, maxBytes) {
  const parts = []
  let buf = ''
  for (const ch of text) {
    if (buf && utf8Bytes(buf + ch) > maxBytes) {
      parts.push(buf)
      buf = ch
    } else {
      buf += ch
    }
  }
  if (buf.trim()) parts.push(buf.trim())
  return parts
}

export function packForTranslation(text, maxBytes = DEFAULT_MAX_BYTES) {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) return []
  const sentences = splitSentences(trimmed)
  const pieces = sentences.length ? sentences : [trimmed]
  const chunks = []
  let buf = ''
  const flush = () => {
    const next = buf.trim()
    if (next) chunks.push(next)
    buf = ''
  }

  for (const sentence of pieces) {
    if (utf8Bytes(sentence) > maxBytes) {
      flush()
      chunks.push(...breakByBytes(sentence, maxBytes))
      continue
    }
    const joined = buf ? `${buf} ${sentence}` : sentence
    if (utf8Bytes(joined) <= maxBytes) buf = joined
    else {
      flush()
      buf = sentence
    }
  }
  flush()
  return chunks
}

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

export function parseMyMemory(data) {
  const raw = data?.responseData?.translatedText
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: '没有得到翻译，请稍后再试。' }
  }
  const text = decodeEntities(raw).trim()
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(text)) {
    return { ok: false, error: '今天的免费翻译额度用完了，请明天再试。' }
  }
  const status = Number(data?.responseStatus)
  if (Number.isFinite(status) && status !== 200) {
    return { ok: false, error: '翻译暂时不可用，请稍后再试。' }
  }
  return { ok: true, text }
}

function resolveDirection(text, override, mode) {
  if (override && typeof override.from === 'string' && typeof override.to === 'string') {
    return {
      from: override.from,
      to: override.to,
      english: Boolean(override.english),
      label: typeof override.label === 'string' ? override.label : '',
      route: Array.isArray(override.route) ? override.route : resolveTranslation(text, mode).route,
      pivot: Boolean(override.pivot),
    }
  }
  return resolveTranslation(text, mode || 'auto')
}

async function offlineResult(trimmed, direction, options, assumeOffline = false) {
  const ready = options.offlineReady ? await options.offlineReady(direction) : Boolean(await findReadyHost(options.cachesImpl || globalThis.caches))
  if (!ready) {
    if (assumeOffline || options.online === false || isDefinitelyOffline()) return { ok: false, error: offlineNeededMessage() }
    return { ok: false, error: '翻译没有连上，请检查网络后再试。' }
  }
  try {
    const run = options.offlineTranslate || (await import('./offline-mt-runtime.js')).translateOffline
    const text = await run(trimmed, direction, { signal: options.signal })
    return { ok: true, text, direction: { ...direction, label: `${direction.label} · 离线` }, offline: true }
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    if (/out of memory|allocate memory|Maximum memory/i.test(`${error?.name || ''} ${error?.message || ''}`)) {
      return { ok: false, error: '这台手机内存不够，离线模型没有跑起来。' }
    }
    return { ok: false, error: '离线翻译没有完成，请再试一次。' }
  }
}

export async function translateText(text, options = {}) {
  const { fetchImpl = fetch, signal, maxBytes = DEFAULT_MAX_BYTES, direction: directionOverride, online, mode } = options
  const trimmed = String(text ?? '').trim()
  if (!trimmed) return { ok: false, error: '请先输入要翻译的内容。' }
  const direction = resolveDirection(trimmed, directionOverride, mode)
  const offline = online === false || (online !== true && isDefinitelyOffline())
  if (!offline) {
    const chunks = packForTranslation(trimmed, maxBytes)
    const pieces = []
    for (const chunk of chunks) {
      const url = new URL(ENDPOINT)
      url.searchParams.set('q', chunk)
      url.searchParams.set('langpair', `${direction.from}|${direction.to}`)
      let response
      try {
        response = await fetchImpl(url, { signal })
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        return offlineResult(trimmed, direction, options, isDefinitelyOffline())
      }
      if (!response.ok) return { ok: false, error: '翻译暂时不可用，请稍后再试。' }
      let data
      try {
        data = await response.json()
      } catch {
        return { ok: false, error: '翻译暂时不可用，请稍后再试。' }
      }
      const parsed = parseMyMemory(data)
      if (!parsed.ok) return parsed
      pieces.push(parsed.text)
    }
    const joiner = direction.english ? ' ' : ''
    return { ok: true, text: pieces.join(joiner).trim(), direction }
  }
  return offlineResult(trimmed, direction, options, true)
}
