import { createHmac } from 'node:crypto'
import { BACKUP_MAX_CHARS, parseBackupText } from './backup.js'
import { normalizeCode, shanghaiDate } from './sync-protocol.js'

const BODY_LIMIT = 4_500_000
const buckets = new Map()

export function resetSyncRateLimit() {
  buckets.clear()
}

function allowRequest(ip) {
  const now = Date.now()
  const windowMs = 10 * 60 * 1000
  const recent = (buckets.get(ip) || []).filter((stamp) => now - stamp < windowMs)
  if (recent.length >= 40) {
    buckets.set(ip, recent)
    return false
  }
  recent.push(now)
  buckets.set(ip, recent)
  return true
}

export function backupDigest(code, pepper) {
  return createHmac('sha256', pepper).update(code).digest('hex')
}

export function latestPath(code, pepper) {
  return `kaikou-sync/v1/${backupDigest(code, pepper)}/latest.json`
}

export function dayPath(code, pepper, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('day')
  return `kaikou-sync/v1/${backupDigest(code, pepper)}/days/${day}.json`
}

export function backupProblem(backup, maxChars = BACKUP_MAX_CHARS) {
  let text = ''
  try {
    text = JSON.stringify(backup)
  } catch {
    return 'bad_backup'
  }
  if (typeof text !== 'string') return 'bad_backup'
  if (text.length > maxChars) return 'too_large'
  const parsed = parseBackupText(text)
  return parsed.ok ? '' : 'bad_backup'
}

function pepperReady(pepper) {
  return typeof pepper === 'string' && pepper.trim().length >= 16
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for') || ''
  return forwarded.split(',')[0].trim() || 'unknown'
}

async function readBody(request, limit) {
  const declared = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > limit) {
    const error = new Error('too_large')
    error.code = 'too_large'
    throw error
  }
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const step = await reader.read()
    if (step.done) break
    size += step.value.byteLength
    if (size > limit) {
      await reader.cancel()
      const error = new Error('too_large')
      error.code = 'too_large'
      throw error
    }
    chunks.push(step.value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}

function parseStored(text) {
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || typeof value.savedAt !== 'string' || typeof value.day !== 'string') return null
    if (backupProblem(value.backup)) return null
    return value
  } catch {
    return null
  }
}

export function createMemoryStore() {
  const files = new Map()
  return {
    files,
    async get(pathname) {
      return files.has(pathname) ? files.get(pathname) : null
    },
    async put(pathname, text) {
      files.set(pathname, String(text))
    },
  }
}

export async function handleSyncRequest(request, options) {
  const limit = options.bodyLimit || BODY_LIMIT
  try {
    if (request.method !== 'POST') return json(405, { ok: false, error: 'method' })
    const type = request.headers.get('content-type') || ''
    if (!type.includes('application/json')) return json(415, { ok: false, error: 'type' })
    if (!pepperReady(options.pepper) || !options.store) return json(503, { ok: false, error: 'not_configured' })
    const limitIp = options.rateLimit || allowRequest
    if (!limitIp(clientIp(request))) return json(429, { ok: false, error: 'busy' })
    const raw = await readBody(request, limit)
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return json(400, { ok: false, error: 'bad_json' })
    }
    const code = normalizeCode(body?.code)
    if (!code) return json(400, { ok: false, error: 'bad_code' })
    if (body?.op !== 'pull' && body?.op !== 'push') return json(400, { ok: false, error: 'bad_op' })
    const now = options.now ? options.now() : new Date()
    const day = shanghaiDate(now)
    const latest = latestPath(code, options.pepper)
    if (body.op === 'pull') {
      const text = await options.store.get(latest)
      if (text == null) return json(200, { ok: true, found: false })
      const saved = parseStored(text)
      if (!saved) return json(200, { ok: false, error: 'bad_backup' })
      return json(200, { ok: true, found: true, savedAt: saved.savedAt, day: saved.day, backup: saved.backup })
    }
    const problem = backupProblem(body.backup, options.maxChars || undefined)
    if (problem) return json(problem === 'too_large' ? 413 : 400, { ok: false, error: problem })
    const currentText = await options.store.get(latest)
    const current = currentText == null ? null : parseStored(currentText)
    if (currentText != null && !current) return json(409, { ok: false, error: 'bad_backup' })
    const base = body.baseSavedAt == null ? null : body.baseSavedAt
    if (base !== null && typeof base !== 'string') return json(400, { ok: false, error: 'bad_backup' })
    const currentSavedAt = current ? current.savedAt : null
    if (currentSavedAt !== base) {
      return json(409, {
        ok: false,
        error: 'conflict',
        savedAt: currentSavedAt,
        day: current ? current.day : '',
        backup: current ? current.backup : null,
      })
    }
    const savedAt = now.toISOString()
    const record = JSON.stringify({ savedAt, day, backup: body.backup })
    await options.store.put(dayPath(code, options.pepper, day), record)
    await options.store.put(latest, record)
    return json(200, { ok: true, savedAt, day })
  } catch (error) {
    const tooLarge = error && error.code === 'too_large'
    return json(tooLarge ? 413 : 500, { ok: false, error: tooLarge ? 'too_large' : 'store' })
  }
}
