import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { capOrtWasmGlue, ORT_WASM_MEMORY_MARKER } from './src/ort-wasm-cap.js'

function assetText(source) {
  if (typeof source === 'string') return source
  if (source instanceof Uint8Array) return Buffer.from(source).toString('utf8')
  return ''
}

// The ?url import copies the stock glue through as a static asset, so the
// cap has to land on the emitted file. A load() hook would turn ?url into
// a module and break wasmPaths.
function capOrtWasmMemory() {
  return {
    name: 'cap-ort-wasm-memory',
    generateBundle(_options, bundle) {
      let patched = 0
      for (const item of Object.values(bundle)) {
        if (item.type !== 'asset' || !String(item.fileName || '').endsWith('.mjs')) continue
        const source = assetText(item.source)
        if (!source.includes(ORT_WASM_MEMORY_MARKER) && !source.includes('ortWasmThreaded')) continue
        item.source = capOrtWasmGlue(source)
        patched += 1
      }
      if (!patched) {
        throw new Error('onnxruntime threaded wasm glue was not in the build, so the Safari memory cap was not applied')
      }
    },
  }
}

function cloudSyncDevApi() {
  const pepperFile = fileURLToPath(new URL('./.data/dev-pepper', import.meta.url))
  const storeDir = fileURLToPath(new URL('./.data/sync', import.meta.url))
  return {
    name: 'cloud-sync-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = String(req.url || '').split('?')[0]
        if (path !== '/api/sync') return next()
        try {
          const { handleNodeSync } = await import('./src/sync-node.js')
          const { createFileStore, readDevPepper } = await import('./src/sync-dev-store.js')
          const pepper = await readDevPepper(pepperFile)
          await handleNodeSync(req, res, { pepper, store: createFileStore(storeDir) })
        } catch {
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json; charset=utf-8')
            res.setHeader('cache-control', 'no-store')
            res.end(JSON.stringify({ ok: false, error: 'store' }))
          }
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), capOrtWasmMemory(), cloudSyncDevApi()],
  resolve: {
    alias: [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }],
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
})
