import { browserStorage, buildBackup } from './backup.js'
import { mergeCloudBackup } from './cloud-merge.js'
import { SYNC_CODE_KEY, SYNC_CODE_ORIGIN_KEY, SYNC_LAST_KEY, SYNC_STATUS_KEY, SYNC_UPLOADED_DAY_KEY } from './storage-keys.js'
import { generateRecoveryCode, normalizeCode, planCloudSync, shanghaiDate } from './sync-protocol.js'

function deviceOnline(online) {
  if (typeof online === 'boolean') return online
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

export function ensureDeviceCode(storage) {
  try {
    const existing = storage.getItem(SYNC_CODE_KEY)
    const code = normalizeCode(typeof existing === 'string' ? existing : '')
    if (code) {
      if (existing !== code) storage.setItem(SYNC_CODE_KEY, code)
      const origin = storage.getItem(SYNC_CODE_ORIGIN_KEY) === 'entered' ? 'entered' : 'device'
      return { code, origin }
    }
    const generated = generateRecoveryCode()
    storage.setItem(SYNC_CODE_KEY, generated)
    storage.setItem(SYNC_CODE_ORIGIN_KEY, 'device')
    return { code: generated, origin: 'device' }
  } catch {
    return { code: '', origin: 'device' }
  }
}

function remember(storage, status, savedAt) {
  storage.setItem(SYNC_STATUS_KEY, status)
  if (savedAt) storage.setItem(SYNC_LAST_KEY, savedAt)
}

async function postSync(body, { fetchImpl, signal }) {
  const fetchFn = fetchImpl || globalThis.fetch
  let response
  try {
    response = await fetchFn('/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    if (error && error.name === 'AbortError') return { ok: false, error: 'aborted' }
    return { ok: false, error: 'pull_failed' }
  }
  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'pull_failed' }
  return { ok: true, data }
}

async function pushMerged({ storage, code, baseSavedAt, now, fetchImpl, signal, changed }) {
  let base = baseSavedAt
  let mergedChanged = changed === true
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) return { ok: false, error: 'aborted', changed: mergedChanged }
    const built = buildBackup((key) => storage.getItem(key), now().toISOString())
    if (!built.ok) return { ok: false, error: 'blocked', detail: built.error, changed: mergedChanged }
    const posted = await postSync(
      { op: 'push', code, backup: built.backup, baseSavedAt: base },
      { fetchImpl, signal },
    )
    if (!posted.ok) return { ok: false, error: posted.error === 'aborted' ? 'aborted' : 'push_failed', changed: mergedChanged }
    const data = posted.data
    if (data.ok) {
      const savedAt = data.savedAt || now().toISOString()
      storage.setItem(SYNC_UPLOADED_DAY_KEY, data.day || shanghaiDate(now()))
      remember(storage, 'ok', savedAt)
      return { ok: true, uploaded: true, changed: mergedChanged, savedAt, day: data.day }
    }
    if (data.error === 'conflict' && data.backup) {
      const merged = mergeCloudBackup({
        backup: data.backup,
        getItem: storage.getItem,
        setItem: storage.setItem,
        removeItem: storage.removeItem,
      })
      if (!merged.ok) return { ok: false, error: 'bad_backup', detail: merged.error, changed: mergedChanged }
      if (merged.changed > 0) mergedChanged = true
      base = typeof data.savedAt === 'string' ? data.savedAt : null
      continue
    }
    return { ok: false, error: data.error || 'push_failed', changed: mergedChanged }
  }
  return { ok: false, error: 'conflict', changed: mergedChanged }
}

export async function syncWithCode({ storage, code, signal, now = () => new Date(), fetchImpl, forceUpload = false, online }) {
  try {
    if (!deviceOnline(online)) return { ok: false, error: 'offline' }
    const normalized = normalizeCode(code)
    if (!normalized) return { ok: false, error: 'bad_code' }
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    const pulled = await postSync({ op: 'pull', code: normalized }, { fetchImpl, signal })
    if (!pulled.ok) {
      remember(storage, pulled.error, '')
      return { ok: false, error: pulled.error }
    }
    const data = pulled.data
    if (!data.ok) {
      const error = data.error || 'pull_failed'
      remember(storage, error, '')
      return { ok: false, error }
    }
    let pull = 'error'
    let mergeChanged = false
    let baseSavedAt = null
    if (data.found === false) {
      pull = 'not_found'
    } else if (data.found && data.backup) {
      const merged = mergeCloudBackup({
        backup: data.backup,
        getItem: storage.getItem,
        setItem: storage.setItem,
        removeItem: storage.removeItem,
      })
      if (!merged.ok) {
        remember(storage, 'bad_backup', '')
        return { ok: false, error: 'bad_backup', detail: merged.error }
      }
      pull = 'ok'
      mergeChanged = merged.changed > 0
      baseSavedAt = typeof data.savedAt === 'string' ? data.savedAt : null
    } else {
      remember(storage, 'pull_failed', '')
      return { ok: false, error: 'pull_failed' }
    }
    const today = shanghaiDate(now())
    const uploadedRaw = storage.getItem(SYNC_UPLOADED_DAY_KEY)
    const plan = planCloudSync({
      online: true,
      pull,
      mergeChanged,
      uploadedDay: typeof uploadedRaw === 'string' ? uploadedRaw : '',
      today,
      forceUpload,
    })
    if (!plan.upload) {
      const savedAt = now().toISOString()
      remember(storage, 'ok', savedAt)
      return { ok: true, uploaded: false, changed: mergeChanged, reason: plan.reason, savedAt }
    }
    const pushed = await pushMerged({
      storage,
      code: normalized,
      baseSavedAt,
      now,
      fetchImpl,
      signal,
      changed: mergeChanged,
    })
    if (!pushed.ok) {
      if (mergeChanged || plan.reason === 'create' || plan.reason === 'daily' || plan.reason === 'manual') {
        storage.removeItem(SYNC_UPLOADED_DAY_KEY)
      }
      remember(storage, pushed.error, '')
      return pushed
    }
    return { ...pushed, reason: plan.reason }
  } catch {
    return { ok: false, error: 'blocked' }
  }
}

export async function adoptRecoveryCode(input, { storage, signal, now = () => new Date(), fetchImpl, online } = {}) {
  const store = storage || browserStorage()
  try {
    if (!deviceOnline(online)) return { ok: false, error: 'offline' }
    const code = normalizeCode(input)
    if (!code) return { ok: false, error: 'bad_code' }
    const pulled = await postSync({ op: 'pull', code }, { fetchImpl, signal })
    if (!pulled.ok) return { ok: false, error: pulled.error }
    const data = pulled.data
    if (!data?.ok) return { ok: false, error: data?.error || 'pull_failed' }
    if (!data.found) return { ok: false, error: 'code_not_found' }
    const merged = mergeCloudBackup({
      backup: data.backup,
      getItem: store.getItem,
      setItem: store.setItem,
      removeItem: store.removeItem,
    })
    if (!merged.ok) return { ok: false, error: 'bad_backup', detail: merged.error }
    store.setItem(SYNC_CODE_KEY, code)
    store.setItem(SYNC_CODE_ORIGIN_KEY, 'entered')
    store.removeItem(SYNC_UPLOADED_DAY_KEY)
    const pushed = await pushMerged({
      storage: store,
      code,
      baseSavedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
      now,
      fetchImpl,
      signal,
      changed: merged.changed > 0,
    })
    if (!pushed.ok) {
      remember(store, pushed.error, '')
      return pushed
    }
    return { ...pushed, reason: 'merged' }
  } catch {
    return { ok: false, error: 'blocked' }
  }
}

export async function bootCloudSync({ timeoutMs = 12000, storage, now, fetchImpl, online } = {}) {
  const store = storage || browserStorage()
  if (!deviceOnline(online)) return { ok: true, skipped: 'offline' }
  if (typeof location !== 'undefined' && location.protocol === 'file:') return { ok: true, skipped: 'file' }
  const ensured = ensureDeviceCode(store)
  if (!ensured.code) return { ok: false, error: 'blocked' }
  const controller = typeof AbortController === 'undefined' ? null : new AbortController()
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    return await syncWithCode({
      storage: store,
      code: ensured.code,
      signal: controller ? controller.signal : undefined,
      now,
      fetchImpl,
      online: true,
    })
  } finally {
    if (timer) clearTimeout(timer)
  }
}
