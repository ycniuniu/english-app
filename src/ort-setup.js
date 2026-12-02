import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import { RUNTIME_CACHE } from './shell-paths.js'

if (ort.env?.wasm) {
  ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl }
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
}

export async function cacheOrtAssets(fetchImpl = fetch, cachesImpl = globalThis.caches) {
  if (!cachesImpl?.open || !globalThis.location) return false
  const cache = await cachesImpl.open(RUNTIME_CACHE)
  for (const url of [wasmUrl, mjsUrl]) {
    const absolute = new URL(url, globalThis.location.href).href
    if (await cache.match(absolute)) continue
    const response = await fetchImpl(absolute)
    if (!response?.ok) return false
    await cache.put(absolute, response.clone())
  }
  return true
}
