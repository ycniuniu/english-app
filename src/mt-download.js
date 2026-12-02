import { MT_CACHE, MT_HOSTS, MT_MODELS, downloadFailureMessage, mtByteTotal, mtFileList, mtFileUrl } from './mt-models.js'

function abortError() {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}

async function readBody(response, onBytes, signal) {
  const reader = response.body?.getReader?.()
  if (!reader) {
    const buffer = await response.arrayBuffer()
    onBytes(buffer.byteLength)
    return buffer
  }
  const parts = []
  let size = 0
  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
      throw abortError()
    }
    const step = await reader.read()
    if (step.done) break
    parts.push(step.value)
    size += step.value.byteLength
    onBytes(step.value.byteLength)
  }
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out.buffer
}

async function fetchFirst(fetchImpl, file, hosts, signal) {
  let last = null
  for (const host of hosts) {
    if (signal?.aborted) throw abortError()
    try {
      const response = await fetchImpl(mtFileUrl(host, file.repo, file.path), { signal })
      if (response?.ok) return { response, host }
      last = new Error(`HTTP ${response?.status || 0}`)
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      last = error
    }
  }
  throw last || new Error('download failed')
}

async function chooseHost(fetchImpl, files, hosts, signal) {
  const probe = files[0]
  for (const host of hosts) {
    if (signal?.aborted) throw abortError()
    try {
      const response = await fetchImpl(mtFileUrl(host, probe.repo, probe.path), { method: 'GET', signal })
      if (response?.ok) {
        await response.arrayBuffer().catch(() => {})
        return host
      }
    } catch (error) {
      if (error?.name === 'AbortError') throw error
    }
  }
  return null
}

export async function downloadMtPack({
  fetchImpl = fetch,
  cachesImpl = globalThis.caches,
  hosts = MT_HOSTS,
  models = MT_MODELS,
  onProgress,
  signal,
} = {}) {
  if (!cachesImpl?.open) return { ok: false, error: downloadFailureMessage(new Error('no cache')) }
  let cache
  try {
    cache = await cachesImpl.open(MT_CACHE)
  } catch (error) {
    return { ok: false, error: downloadFailureMessage(error) }
  }
  const files = mtFileList(models)
  const total = mtByteTotal(models)
  let loaded = 0
  const report = (host) => onProgress?.({ loaded, total, host })
  try {
    const host = await chooseHost(fetchImpl, files, hosts, signal)
    if (!host) return { ok: false, error: downloadFailureMessage(new Error('download failed')), loaded, total }
    report(host)
    for (const file of files) {
      if (signal?.aborted) throw abortError()
      const storedUrl = mtFileUrl(host, file.repo, file.path)
      if (await cache.match(storedUrl)) {
        loaded += file.bytes
        report(host)
        continue
      }
      const fetched = await fetchFirst(fetchImpl, file, [host, ...hosts.filter((item) => item !== host)], signal)
      let received = 0
      const buffer = await readBody(
        fetched.response,
        (count) => {
          received += count
          onProgress?.({ loaded: loaded + received, total, host })
        },
        signal,
      )
      await cache.put(storedUrl, new Response(buffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } }))
      loaded += buffer.byteLength
      report(host)
    }
    return { ok: true, loaded, total, host }
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    return { ok: false, error: downloadFailureMessage(error), loaded, total }
  }
}
