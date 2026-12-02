import assert from 'node:assert/strict'
import test from 'node:test'
import { downloadMtPack } from '../src/mt-download.js'
import {
  MT_MODELS,
  MT_TOTAL_BYTES,
  ORT_RUNTIME_BYTES,
  downloadAdvice,
  formatByteSize,
  joinTranslation,
  mtByteTotal,
  mtFileUrl,
  offlineNeededMessage,
  packOfflineText,
  resolveTranslation,
  tidyOfflineTranslation,
} from '../src/mt-models.js'
import { translateText, translationDirection } from '../src/translate.js'

test('the offline pack is the measured OPUS-MT download', () => {
  assert.equal(mtByteTotal(), MT_TOTAL_BYTES)
  assert.equal(MT_TOTAL_BYTES, 452626194)
  assert.equal(mtByteTotal(MT_MODELS), 452626194)
  const label = formatByteSize(MT_TOTAL_BYTES)
  assert.match(label, /452,626,194 字节/)
  assert.match(label, /431\.7 MB/)
  assert.match(offlineNeededMessage(), /452,626,194/)
  assert.match(offlineNeededMessage(), /下载离线翻译/)
  for (const model of Object.values(MT_MODELS)) {
    assert.match(model.repo, /^Xenova\/opus-mt-/)
    assert.ok(model.files.some((file) => file.path.endsWith('_quantized.onnx')))
  }
})

test('direction stays automatic for Chinese and English and can force Japanese', () => {
  assert.deepEqual(translationDirection('你好'), {
    from: 'zh-CN',
    to: 'en',
    english: true,
    label: '中文 → 英文',
  })
  assert.equal(translationDirection('Hello').to, 'zh-CN')
  assert.equal(resolveTranslation('こんにちは').id, 'ja-zh')
  assert.equal(resolveTranslation('你好', 'zh-ja').to, 'ja')
  assert.deepEqual(resolveTranslation('东京站', 'ja-zh').route, ['ja-en', 'en-zh'])
  assert.equal(resolveTranslation('こんにちは').pivot, true)
  assert.equal(resolveTranslation('Hello').pivot, false)
})

test('offline text is split without eating the whole paragraph', () => {
  const chunks = packOfflineText('你好。再见。', 3)
  assert.ok(chunks.length >= 2)
  assert.equal(chunks.join(''), '你好。再见。')
  assert.equal(joinTranslation(['Hello', 'there'], 'en'), 'Hello there')
  assert.equal(joinTranslation(['你好', '世界'], 'zh'), '你好世界')
  assert.equal(tidyOfflineTranslation('你好 你好 你好 你好'), '你好')
  assert.equal(tidyOfflineTranslation('今天天气不错'), '今天天气不错')
  assert.equal(ORT_RUNTIME_BYTES, 14289219)
})

test('wifi advice is explicit and does not block an unknown network', () => {
  assert.match(downloadAdvice({ type: 'wifi' }), /Wi-Fi/)
  assert.match(downloadAdvice({ type: 'cellular' }), /移动网络/)
  assert.match(downloadAdvice(undefined), /建议使用 Wi-Fi/)
  assert.doesNotMatch(downloadAdvice(undefined), /不能下载/)
})

test('offline translation uses the on-device model and does not call the network', async () => {
  let calls = 0
  const missing = await translateText('Hello', {
    online: false,
    fetchImpl() {
      calls += 1
      throw new Error('network')
    },
  })
  assert.equal(missing.ok, false)
  assert.match(missing.error, /452,626,194/)
  assert.equal(calls, 0)

  let offlineCalls = 0
  const ready = await translateText('Hello', {
    online: false,
    offlineReady: async () => true,
    offlineTranslate(text, direction) {
      offlineCalls += 1
      assert.equal(text, 'Hello')
      assert.deepEqual(direction.route, ['en-zh'])
      return '你好'
    },
    fetchImpl() {
      calls += 1
      throw new Error('network')
    },
  })
  assert.equal(ready.ok, true)
  assert.equal(ready.text, '你好')
  assert.equal(ready.offline, true)
  assert.match(ready.direction.label, /离线/)
  assert.equal(offlineCalls, 1)
  assert.equal(calls, 0)
})

test('online translation still prefers MyMemory and can fall back after a network error', async () => {
  const calls = []
  const online = await translateText('你好', {
    offlineTranslate() {
      throw new Error('should stay online')
    },
    fetchImpl: async (url) => {
      calls.push(String(url))
      return {
        ok: true,
        json: async () => ({ responseStatus: 200, responseData: { translatedText: 'Hello' } }),
      }
    },
  })
  assert.equal(online.ok, true)
  assert.equal(online.text, 'Hello')
  assert.match(calls[0], /langpair=zh-CN%7Cen/)

  const japanese = await translateText('你好', {
    mode: 'zh-ja',
    fetchImpl: async (url) => {
      calls.push(String(url))
      return {
        ok: true,
        json: async () => ({ responseStatus: 200, responseData: { translatedText: 'こんにちは' } }),
      }
    },
  })
  assert.match(calls[1], /langpair=zh-CN%7Cja/)
  assert.equal(japanese.text, 'こんにちは')

  let usedOffline = false
  const fallback = await translateText('Hello', {
    offlineReady: async () => true,
    offlineTranslate() {
      usedOffline = true
      return '你好'
    },
    fetchImpl: async () => {
      throw new Error('socket')
    },
  })
  assert.equal(usedOffline, true)
  assert.equal(fallback.offline, true)
  assert.equal(fallback.text, '你好')
})

test('the model download is explicit, reports bytes, and can switch hosts', async () => {
  const store = new Map()
  const cache = {
    async match(url) {
      return store.has(url) ? new Response(store.get(url)) : undefined
    },
    async put(url, response) {
      store.set(url, await response.text())
    },
  }
  const cachesImpl = { async open() { return cache } }
  const models = {
    'en-zh': {
      repo: 'Xenova/opus-mt-en-zh',
      target: 'zh',
      files: [
        { path: 'config.json', bytes: 4 },
        { path: 'onnx/encoder_model_quantized.onnx', bytes: 5 },
      ],
    },
  }
  const seen = []
  let progress = null
  const result = await downloadMtPack({
    models,
    hosts: ['https://hf-mirror.com', 'https://huggingface.co'],
    cachesImpl,
    fetchImpl: async (url) => {
      seen.push(String(url))
      if (String(url).startsWith('https://hf-mirror.com')) return { ok: false, status: 404 }
      const path = new URL(url).pathname
      const body = path.endsWith('config.json') ? 'cfg!' : 'model'
      return new Response(body, { status: 200 })
    },
    onProgress(update) {
      progress = update
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.host, 'https://huggingface.co')
  assert.equal(progress.loaded, 9)
  assert.equal(progress.total, 9)
  assert.equal(store.get(mtFileUrl('https://huggingface.co', 'Xenova/opus-mt-en-zh', 'config.json')), 'cfg!')
  assert.equal(store.get(mtFileUrl('https://huggingface.co', 'Xenova/opus-mt-en-zh', 'onnx/encoder_model_quantized.onnx')), 'model')
  assert.ok(seen.some((url) => url.startsWith('https://hf-mirror.com')))
  assert.equal(seen.filter((url) => url.includes('encoder')).length, 1)
})
