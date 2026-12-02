import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as esbuild } from 'esbuild'
import { buildPrecachePlan } from './precache-manifest.js'

const root = fileURLToPath(new URL('..', import.meta.url))

function walkFiles(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) walkFiles(abs, base, out)
    else out.push(relative(base, abs).split('\\').join('/'))
  }
  return out
}

export function emitShellWorker() {
  return {
    name: 'emit-shell-worker',
    apply: 'build',
    async closeBundle() {
      const dist = join(root, 'dist')
      const html = readFileSync(join(dist, 'index.html'), 'utf8')
      const chunks = new Map()
      const cssFiles = []
      for (const rel of walkFiles(dist)) {
        if (rel.endsWith('.js') && rel.startsWith('assets/')) chunks.set(rel, readFileSync(join(dist, rel), 'utf8'))
        else if (rel.endsWith('.css')) cssFiles.push(rel)
      }
      const publicPaths = walkFiles(join(root, 'public'))
      const plan = buildPrecachePlan({ html, chunks, cssFiles, publicPaths })
      const result = await esbuild({
        absWorkingDir: root,
        entryPoints: [join(root, 'src/sw.js')],
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        target: 'es2018',
        legalComments: 'none',
        define: {
          __KAICOU_CACHE__: JSON.stringify(plan.cacheName),
          __KAICOU_PRECACHE__: JSON.stringify(plan.precache),
          __KAICOU_WARM__: JSON.stringify(plan.warm),
        },
      })
      const source = result.outputFiles[0].text
      if (!source.includes(plan.cacheName) || source.includes('fonts.googleapis.com')) {
        throw new Error('service worker was emitted without the app shell manifest')
      }
      writeFileSync(join(dist, 'sw.js'), source)
    },
  }
}
