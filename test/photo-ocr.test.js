import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { capOrtWasmGlue, ORT_SAFARI_WASM_PAGES, ORT_WASM_MEMORY_MARKER } from '../src/ort-wasm-cap.js'

test('the threaded wasm glue is capped below the iPhone shared-memory limit', () => {
  const glue = readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'utf8')
  assert.match(glue, /new WebAssembly\.Memory\(\{initial:256,maximum:65536,shared:!0\}\)/)
  const capped = capOrtWasmGlue(glue)
  assert.equal(capped.includes(ORT_WASM_MEMORY_MARKER), false)
  assert.match(capped, new RegExp(`new WebAssembly\\.Memory\\(\\{initial:256,maximum:${ORT_SAFARI_WASM_PAGES},shared:!0\\}\\)`))
  assert.match(capped, /maximum:0,shared:!0/)
  assert.equal(capOrtWasmGlue(capped), capped)
  assert.equal(ORT_SAFARI_WASM_PAGES * 65536, 201326592)
  assert.throws(() => capOrtWasmGlue('untouched glue'), /4 GiB/)
})

test('photo translation is gone and text translation keeps its storage key', () => {
  const app = readFileSync('src/App.jsx', 'utf8')
  const nav = app.slice(app.indexOf('<nav'), app.indexOf('</nav>'))
  assert.equal((nav.match(/<button/g) || []).length, 4)
  assert.match(nav, />\s*今日\s*</)
  assert.match(nav, />\s*背单词\s*</)
  assert.match(nav, />\s*学习\s*</)
  assert.match(nav, />\s*阅读\s*</)
  assert.doesNotMatch(nav, /拍照/)
  assert.match(app, /<TranslatePanel/)

  const panel = readFileSync('src/TranslatePanel.jsx', 'utf8')
  const pack = readFileSync('src/OfflinePack.jsx', 'utf8')
  const today = readFileSync('src/TodayPanel.jsx', 'utf8')
  assert.match(panel, /kaikou\.translate\.v1/)
  assert.match(panel, /<OfflinePack \/>/)
  assert.match(pack, /下载离线翻译/)
  assert.match(pack, /正在下载…/)
  assert.doesNotMatch(panel, /PhotoTranslate|拍照|选图/)
  assert.doesNotMatch(today, /拍照/)
  assert.doesNotMatch(panel, /localStorage/)
  assert.doesNotMatch(pack, /localStorage/)

  const vite = readFileSync('vite.config.js', 'utf8')
  assert.match(vite, /capOrtWasmMemory/)
  assert.match(vite, /capOrtWasmGlue/)
})

test('the old camera plan document is unchanged', () => {
  const plan = readFileSync('docs/camera-ocr-plan.md', 'utf8')
  assert.match(plan, /能离线就离线/)
  assert.match(plan, /AVFoundation/)
  assert.match(plan, /CameraX/)
  assert.match(plan, /20\.5/)
  assert.match(plan, /44\.6/)
  assert.match(plan, /37/)
  assert.match(plan, /\/api\/photo-translate/)
  assert.match(plan, /2MB|2M/)
})
