import './ort-setup.js'
import { env, pipeline } from '@huggingface/transformers'
import { MT_CACHE, MT_MODELS, findReadyHost, joinTranslation, packOfflineText, tidyOfflineTranslation } from './mt-models.js'

const pipes = new Map()
let configuredHost = ''

async function configure(host) {
  env.allowLocalModels = false
  env.useBrowserCache = true
  env.cacheKey = MT_CACHE
  env.remoteHost = host
  env.remotePathTemplate = '{model}/resolve/{revision}/'
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = 1
    env.backends.onnx.wasm.proxy = false
  }
  configuredHost = host
}

async function releaseOthers(repo) {
  for (const [id, translator] of pipes) {
    if (id === repo) continue
    await translator.dispose?.()
    pipes.delete(id)
  }
}

async function modelFor(model) {
  const cached = pipes.get(model.repo)
  if (cached) return cached
  const translator = await pipeline('translation', model.repo, { dtype: 'q8', device: 'wasm' })
  pipes.set(model.repo, translator)
  return translator
}

async function applyModel(model, text) {
  await releaseOthers(model.repo)
  const translator = await modelFor(model)
  const chunks = packOfflineText(text)
  const parts = []
  for (const chunk of chunks) {
    const output = await translator(chunk, { max_new_tokens: Math.min(96, Math.max(12, [...chunk].length + 8)) })
    const row = Array.isArray(output) ? output[0] : output
    const translated = tidyOfflineTranslation(row?.translation_text)
    if (!translated) throw new Error('空译文')
    parts.push(translated)
  }
  return joinTranslation(parts, model.target)
}

export async function translateOffline(text, direction, { cachesImpl = globalThis.caches, models } = {}) {
  const host = await findReadyHost(cachesImpl, models)
  if (!host) {
    const error = new Error('模型还没有下载')
    error.name = 'ModelMissingError'
    throw error
  }
  if (configuredHost !== host) await configure(host)
  let current = String(text ?? '').trim()
  const table = models || MT_MODELS
  for (const step of direction.route) {
    const model = table[step]
    if (!model) throw new Error(`缺少模型 ${step}`)
    current = await applyModel(model, current)
  }
  return current
}
