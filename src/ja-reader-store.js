export const JA_READER_KEY = 'kaikou.ja-reader.v1'

const CATEGORIES = new Set(['life', 'town', 'work', 'graded', 'lit', 'tale'])
const LEVELS = new Set(['原文', 'N5', 'N4', 'N3', 'N2', 'N1'])
const ID_RE = /^(?:n[1-5]-\d{2}|biz-\d{2}|tale-\d{2}|lit-\d{2}|wn-\d{2})$/
const GRADED_RE = /^n[1-5]-\d{2}$/

export function emptyJaReader() {
  return {
    furigana: true,
    translation: true,
    loop: false,
    category: '',
    level: 'N5',
    article: '',
    seen: {},
    done: {},
  }
}

function flagMap(value) {
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, row] of Object.entries(value)) {
    if (!ID_RE.test(id) || GRADED_RE.test(id)) continue
    if (row === true) out[id] = true
    else if (typeof row === 'string' && row) out[id] = row
  }
  return out
}

export function loadJaReader(raw) {
  const empty = emptyJaReader()
  if (typeof raw !== 'string' || !raw) return empty
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return empty
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty
  const article = typeof value.article === 'string' && ID_RE.test(value.article) && !GRADED_RE.test(value.article) ? value.article : ''
  return {
    furigana: value.furigana !== false,
    translation: value.translation !== false,
    loop: value.loop === true,
    category: CATEGORIES.has(value.category) ? value.category : '',
    level: LEVELS.has(value.level) ? value.level : 'N5',
    article,
    seen: flagMap(value.seen),
    done: flagMap(value.done),
  }
}

export function serializeJaReader(state) {
  const next = loadJaReader(JSON.stringify(state || {}))
  return JSON.stringify(next)
}
