import { splitSentences } from './text.js'

export const MT_CACHE = 'kaikou-mt-models-v1'
export const ORT_RUNTIME_BYTES = 14264838 + 24381
export const MT_HOSTS = ['https://hf-mirror.com', 'https://huggingface.co']
export const MT_TOTAL_BYTES = 452626194

const FILE = (path, bytes) => ({ path, bytes })

export const MT_MODELS = Object.freeze({
  'en-zh': Object.freeze({
    repo: 'Xenova/opus-mt-en-zh',
    target: 'zh',
    files: Object.freeze([
      FILE('config.json', 1503),
      FILE('generation_config.json', 293),
      FILE('tokenizer.json', 6380952),
      FILE('tokenizer_config.json', 282),
      FILE('onnx/encoder_model_quantized.onnx', 52899742),
      FILE('onnx/decoder_model_merged_quantized.onnx', 60212804),
    ]),
  }),
  'zh-en': Object.freeze({
    repo: 'Xenova/opus-mt-zh-en',
    target: 'en',
    files: Object.freeze([
      FILE('config.json', 1389),
      FILE('generation_config.json', 293),
      FILE('tokenizer.json', 6381339),
      FILE('tokenizer_config.json', 282),
      FILE('onnx/encoder_model_quantized.onnx', 52899742),
      FILE('onnx/decoder_model_merged_quantized.onnx', 60212804),
    ]),
  }),
  'ja-en': Object.freeze({
    repo: 'Xenova/opus-mt-ja-en',
    target: 'en',
    files: Object.freeze([
      FILE('config.json', 1376),
      FILE('generation_config.json', 293),
      FILE('tokenizer.json', 5991485),
      FILE('tokenizer_config.json', 280),
      FILE('onnx/encoder_model_quantized.onnx', 50705822),
      FILE('onnx/decoder_model_merged_quantized.onnx', 58001744),
    ]),
  }),
  'en-ja': Object.freeze({
    repo: 'Xenova/opus-mt-en-jap',
    target: 'ja',
    files: Object.freeze([
      FILE('config.json', 1377),
      FILE('generation_config.json', 293),
      FILE('tokenizer.json', 5068572),
      FILE('tokenizer_config.json', 281),
      FILE('onnx/encoder_model_quantized.onnx', 43312542),
      FILE('onnx/decoder_model_merged_quantized.onnx', 50550704),
    ]),
  }),
})

const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9d]/

const FIXED = Object.freeze({
  'en-zh': Object.freeze({
    from: 'en',
    to: 'zh-CN',
    english: false,
    label: '英文 → 中文',
    route: Object.freeze(['en-zh']),
    pivot: false,
  }),
  'zh-en': Object.freeze({
    from: 'zh-CN',
    to: 'en',
    english: true,
    label: '中文 → 英文',
    route: Object.freeze(['zh-en']),
    pivot: false,
  }),
  'ja-zh': Object.freeze({
    from: 'ja',
    to: 'zh-CN',
    english: false,
    label: '日文 → 中文',
    route: Object.freeze(['ja-en', 'en-zh']),
    pivot: true,
  }),
  'zh-ja': Object.freeze({
    from: 'zh-CN',
    to: 'ja',
    english: false,
    label: '中文 → 日文',
    route: Object.freeze(['zh-en', 'en-ja']),
    pivot: true,
  }),
})

export const TRANSLATION_MODES = Object.freeze([
  Object.freeze({ id: 'auto', label: '自动' }),
  Object.freeze({ id: 'en-zh', label: '英→中' }),
  Object.freeze({ id: 'zh-en', label: '中→英' }),
  Object.freeze({ id: 'ja-zh', label: '日→中' }),
  Object.freeze({ id: 'zh-ja', label: '中→日' }),
])

export function mtModelList() {
  return Object.entries(MT_MODELS).map(([id, model]) => ({ id, ...model }))
}

export function mtFileList(models = MT_MODELS) {
  const files = []
  for (const [id, model] of Object.entries(models)) {
    for (const file of model.files) files.push({ id, repo: model.repo, ...file })
  }
  return files
}

export function mtByteTotal(models = MT_MODELS) {
  return mtFileList(models).reduce((sum, file) => sum + file.bytes, 0)
}

export function formatByteSize(bytes) {
  const exact = Number(bytes).toLocaleString('zh-CN')
  const mb = (Number(bytes) / (1024 * 1024)).toFixed(1)
  return `${exact} 字节（${mb} MB）`
}

export function mtFileUrl(host, repo, path) {
  return `${String(host).replace(/\/$/, '')}/${repo}/resolve/main/${path}`
}

export function resolveTranslation(text, mode = 'auto') {
  if (mode !== 'auto' && FIXED[mode]) return { ...FIXED[mode], id: mode }
  const value = String(text ?? '')
  if (KANA.test(value)) return { ...FIXED['ja-zh'], id: 'ja-zh' }
  const cjk = (value.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (value.match(/[A-Za-z]/g) || []).length
  if (cjk > latin) return { ...FIXED['zh-en'], id: 'zh-en' }
  return { ...FIXED['en-zh'], id: 'en-zh' }
}

export function downloadAdvice(connection) {
  const type = connection?.type
  const effective = connection?.effectiveType
  if (type === 'wifi' || type === 'ethernet') return '当前是 Wi-Fi，可以下载。模型会留在这台手机里。'
  if (type === 'cellular' || effective === 'slow-2g' || effective === '2g' || effective === '3g') {
    return '当前像是移动网络。建议改用 Wi-Fi。模型会留在这台手机里，现在下载也可以。'
  }
  return '建议使用 Wi-Fi。手机浏览器往往看不出是不是 Wi-Fi，模型会留在这台手机里。'
}

export function offlineNeededMessage(bytes = MT_TOTAL_BYTES) {
  return `当前没有网络，在线翻译不可用。请联网后点「下载离线翻译」，大小是 ${formatByteSize(bytes)}。`
}

export function downloadFailureMessage(error) {
  const name = `${error?.name || ''} ${error?.message || ''}`
  if (/quota|QuotaExceeded/i.test(name)) return '这台手机的网站存储不够，离线模型没有下完。'
  if (/abort/i.test(name)) return ''
  return '离线模型没有下完，请检查网络后再试。'
}

export function packOfflineText(text, maxChars = 160) {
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
  const glue = (left, right) => {
    if (!left) return right
    if (/[\u4e00-\u9fff\u3040-\u30ff]$/.test(left) || /^[\u4e00-\u9fff\u3040-\u30ff]/.test(right)) return left + right
    return `${left} ${right}`
  }
  for (const sentence of pieces) {
    if ([...sentence].length > maxChars) {
      flush()
      const chars = [...sentence]
      for (let index = 0; index < chars.length; index += maxChars) chunks.push(chars.slice(index, index + maxChars).join(''))
      continue
    }
    const joined = glue(buf, sentence)
    if ([...joined].length <= maxChars) buf = joined
    else {
      flush()
      buf = sentence
    }
  }
  flush()
  return chunks
}

export function tidyOfflineTranslation(text) {
  const trimmed = String(text ?? '').replace(/\s+/g, ' ').trim()
  const parts = trimmed.split(' ').filter(Boolean)
  if (parts.length >= 3 && parts.every((part) => part === parts[0])) return parts[0]
  return trimmed
}

export function joinTranslation(parts, lang) {
  const list = (parts || []).map((part) => String(part ?? '').trim()).filter(Boolean)
  if (lang === 'en') return list.join(' ')
  return list.join('')
}

export async function findReadyHost(cachesImpl, models = MT_MODELS, hosts = MT_HOSTS) {
  if (!cachesImpl?.open) return null
  let cache
  try {
    cache = await cachesImpl.open(MT_CACHE)
  } catch {
    return null
  }
  for (const host of hosts) {
    let ready = true
    for (const model of Object.values(models)) {
      for (const file of model.files) {
        const hit = await cache.match(mtFileUrl(host, model.repo, file.path))
        if (!hit) {
          ready = false
          break
        }
      }
      if (!ready) break
    }
    if (ready) return host
  }
  return null
}
