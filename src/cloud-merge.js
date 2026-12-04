import { applyBackup, parseBackupText } from './backup.js'
import { READING_PROGRESS_KEY } from './storage-keys.js'

function localReadingIds(getItem) {
  let raw = null
  try {
    raw = getItem(READING_PROGRESS_KEY)
  } catch {
    return { error: '本机阅读进度读不出来。合并已停止，没有覆盖。' }
  }
  if (typeof raw !== 'string' || !raw) return { ids: new Set() }
  try {
    const value = JSON.parse(raw)
    const articles = value && value.articles && typeof value.articles === 'object' && !Array.isArray(value.articles) ? value.articles : null
    if (!articles) return { error: '本机阅读进度读不出来。合并已停止，没有覆盖。' }
    return { ids: new Set(Object.keys(articles)) }
  } catch {
    return { error: '本机阅读进度读不出来。合并已停止，没有覆盖。' }
  }
}

function dropLocalReadingRecords(parsed, getItem) {
  const packed = parsed[READING_PROGRESS_KEY]
  if (!packed) return { parsed }
  const local = localReadingIds(getItem)
  if (local.error) return { error: local.error }
  const remote = packed.value && packed.value.articles && typeof packed.value.articles === 'object' ? { ...packed.value.articles } : {}
  for (const id of local.ids) delete remote[id]
  const value = { articles: remote }
  return {
    parsed: {
      ...parsed,
      [READING_PROGRESS_KEY]: { raw: JSON.stringify(value), value },
    },
  }
}

export function mergeCloudBackup({ backup, getItem, setItem, removeItem }) {
  let text = ''
  try {
    text = JSON.stringify(backup)
  } catch {
    return { ok: false, error: '云端备份读不出来。本机记录没有被覆盖。' }
  }
  const parsed = parseBackupText(text)
  if (!parsed.ok) return { ok: false, error: '云端备份读不出来。本机记录没有被覆盖。' }
  const adjusted = dropLocalReadingRecords(parsed.parsed, getItem)
  if (adjusted.error) return { ok: false, error: adjusted.error }
  return applyBackup({
    mode: 'merge',
    parsed: adjusted.parsed,
    getItem,
    setItem,
    removeItem,
  })
}
