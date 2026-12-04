import { handleSyncRequest } from './sync-handler.js'

const BODY_LIMIT = 4_500_000

function isWebRequest(value) {
  return typeof Request !== 'undefined' && value instanceof Request
}

function isNodeResponse(value) {
  return Boolean(value && typeof value.setHeader === 'function' && typeof value.end === 'function')
}

async function readStream(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > limit) {
      const error = new Error('too_large')
      error.code = 'too_large'
      throw error
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function nodeToWeb(req) {
  const host = req.headers?.host || 'localhost'
  const forwarded = req.headers?.['x-forwarded-proto']
  const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded || 'http'
  const url = `${proto}://${host}${req.url || '/api/sync'}`
  const method = req.method || 'GET'
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (value == null) continue
    headers.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  if (method === 'GET' || method === 'HEAD') return new Request(url, { method, headers })
  let body = ''
  if (typeof req.body === 'string') body = req.body
  else if (Buffer.isBuffer(req.body)) body = req.body.toString('utf8')
  else if (req.body && typeof req.body === 'object') body = JSON.stringify(req.body)
  else body = await readStream(req, BODY_LIMIT)
  if (body.length > BODY_LIMIT) {
    const error = new Error('too_large')
    error.code = 'too_large'
    throw error
  }
  return new Request(url, { method, headers, body })
}

function send(res, response) {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    res.setHeader(key, value)
  })
  return response.text().then((text) => {
    res.end(text)
  })
}

export async function handleNodeSync(req, res, options) {
  const nodeRes = isNodeResponse(res)
  try {
    if (isWebRequest(req) && !nodeRes) return handleSyncRequest(req, options)
    const request = isWebRequest(req) ? req : await nodeToWeb(req)
    const response = await handleSyncRequest(request, options)
    if (!nodeRes) return response
    await send(res, response)
    return undefined
  } catch (error) {
    const tooLarge = error && error.code === 'too_large'
    const status = tooLarge ? 413 : 500
    const body = JSON.stringify({ ok: false, error: tooLarge ? 'too_large' : 'store' })
    if (!nodeRes) {
      return new Response(body, {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      })
    }
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(body)
    return undefined
  }
}
