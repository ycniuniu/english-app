// Local segmentation for the Japanese reader.
// Ruby markup and a small grammar list do the work. A dictionary, when
// provided, only adds part of speech and a short gloss. It is optional.

const PUNCT = /^[。、．，,.！？!?「」『』【】（）()［］\[\]…・：:；;〜～\-―—]/

const GRAMMAR = [
  ['ませんでした', 'u'],
  ['ましょう', 'u'],
  ['しました', 'u'],
  ['したい', 'v'],
  ['ました', 'u'],
  ['ません', 'u'],
  ['ました', 'u'],
  ['でした', 'u'],
  ['でしょう', 'u'],
  ['だろう', 'u'],
  ['ください', 'u'],
  ['ています', 'u'],
  ['ていた', 'u'],
  ['ておく', 'u'],
  ['なかった', 'u'],
  ['きます', 'u'],
  ['きました', 'u'],
  ['しました', 'u'],
  ['します', 'u'],
  ['いました', 'u'],
  ['います', 'u'],
  ['いて', 'u'],
  ['いた', 'u'],
  ['って', 'u'],
  ['った', 'u'],
  ['して', 'u'],
  ['した', 'u'],
  ['きて', 'u'],
  ['きた', 'u'],
  ['ない', 'u'],
  ['しい', 'a'],
  ['るい', 'a'],
  ['たい', 'a'],
  ['ので', 'p'],
  ['のに', 'p'],
  ['から', 'p'],
  ['まで', 'p'],
  ['より', 'p'],
  ['では', 'p'],
  ['には', 'p'],
  ['とは', 'p'],
  ['ても', 'p'],
  ['でも', 'p'],
  ['という', 'p'],
  ['ます', 'u'],
  ['です', 'u'],
  ['て', 'u'],
  ['た', 'u'],
  ['だ', 'u'],
  ['は', 'p'],
  ['が', 'p'],
  ['を', 'p'],
  ['に', 'p'],
  ['へ', 'p'],
  ['で', 'p'],
  ['と', 'p'],
  ['も', 'p'],
  ['の', 'p'],
  ['や', 'p'],
  ['ね', 'p'],
  ['よ', 'p'],
  ['か', 'p'],
  ['な', 'p'],
  ['わ', 'p'],
  ['ぞ', 'p'],
].sort((a, b) => b[0].length - a[0].length)

const PARTICLE_GLOSS = {
  は: '提示话题',
  が: '表示主语，或强调对象',
  を: '表示动作的对象',
  に: '表示时间、地点或对象',
  へ: '表示方向',
  で: '表示场所、手段或原因',
  と: '表示“和”，或引出一句话',
  も: '表示“也”',
  の: '表示所属，或把前面的词接到后面',
  や: '列举若干事物',
  ね: '向对方确认',
  よ: '加强语气，告诉对方',
  か: '表示疑问',
  な: '接在形容动词后面，或表示轻微的语气',
  わ: '轻微的语气',
  ぞ: '较强的语气',
  から: '表示起点或原因',
  まで: '表示终点',
  より: '表示比较',
  ので: '表示原因',
  のに: '表示转折',
  では: '表示“在……的话”或场所加话题',
  には: '表示“对于……”',
  とは: '表示“所谓”',
  ても: '表示“即使”',
  でも: '表示“即使”或“……也好”',
  という: '表示“叫做……”',
}

const POS_LABEL = {
  n: '名词',
  v: '动词',
  a: '形容词',
  j: '形容动词',
  d: '副词',
  p: '助词',
  u: '助动词',
  r: '代词',
  m: '数词',
  c: '连词',
  e: '其他',
  s: '标点',
}

export function posLabel(code) {
  return POS_LABEL[code] || '其他'
}

function decode(text) {
  return String(text || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
}

function isKana(text) {
  return /^[\u3040-\u30ffー]+$/.test(text)
}

function isKatakana(text) {
  return /^[\u30a0-\u30ffー]+$/.test(text)
}

function isHira(text) {
  return /^[\u3040-\u309fー]+$/.test(text)
}

function glossOf(entry, surface) {
  if (PARTICLE_GLOSS[surface]) return PARTICLE_GLOSS[surface]
  return entry?.g || ''
}

export function pickEntry(entries, reading) {
  if (!entries) return null
  const list = Array.isArray(entries) ? entries : [entries]
  if (!list.length) return null
  if (reading) {
    const exact = list.find((entry) => entry.r === reading)
    if (exact) return exact
    const prefix = list.find((entry) => entry.r && (entry.r.startsWith(reading) || reading.startsWith(entry.r)))
    if (prefix) return prefix
  }
  return list.find((entry) => entry.p === 'n') || list[0]
}

function lookup(dict, surface, reading) {
  if (!dict || typeof dict.get !== 'function') return null
  return pickEntry(dict.get(surface), reading)
}

function longestDict(dict, text, index) {
  if (!dict) return null
  const max = Math.min(12, text.length - index)
  for (let size = max; size >= 2; size -= 1) {
    const slice = text.slice(index, index + size)
    const hit = lookup(dict, slice)
    if (hit) return { s: slice, hit }
  }
  const one = text.slice(index, index + 1)
  const hit = lookup(dict, one)
  if (hit && hit.p !== 'p') return { s: one, hit }
  return null
}

function longestGrammar(text, index) {
  for (const [word, pos] of GRAMMAR) {
    if (text.startsWith(word, index)) return { s: word, p: pos }
  }
  return null
}

const INFLECTED = /(ます|ました|ません|ませんでした|て|た|ない|なかった|たい|です|でした|でしょう)$/
const HARD_BREAK = /[をへでとも]/

const EXTRA = new Map([
  ['ごはん', { p: 'n', g: '米饭', r: '' }],
  ['ゆっくり', { p: 'd', g: '慢慢地', r: '' }],
  ['いっしょに', { p: 'd', g: '一起', r: '' }],
  ['いっしょ', { p: 'd', g: '一起', r: '' }],
  ['じゅんび', { p: 'n', g: '准备', r: '' }],
  ['おはよう', { p: 'e', g: '早上好', r: '' }],
  ['ありがとうございます', { p: 'e', g: '谢谢', r: '' }],
  ['ありがとう', { p: 'e', g: '谢谢', r: '' }],
  ['あたたかくて', { p: 'a', g: '暖和', r: '' }],
  ['あたたかく', { p: 'a', g: '暖和', r: '' }],
  ['あたたかい', { p: 'a', g: '暖和', r: '' }],
  ['したい', { p: 'v', g: '想做', r: '' }],
  ['さん', { p: 'n', g: '接在人名后面，表示尊敬', r: '' }],
  ['それから', { p: 'c', g: '然后', r: '' }],
  ['きれい', { p: 'j', g: '漂亮', r: '' }],
])

function longestExtra(text, index) {
  const max = Math.min(12, text.length - index)
  for (let size = max; size >= 2; size -= 1) {
    const slice = text.slice(index, index + size)
    const hit = EXTRA.get(slice)
    if (hit) return { s: slice, hit }
  }
  return null
}

function hasHardBreak(run) {
  return HARD_BREAK.test(run.slice(1, -1))
}

function emitWord(tokens, s, hit, pos) {
  tokens.push({
    s,
    r: hit?.r && hit.r !== s ? hit.r : '',
    p: pos || hit?.p || 'e',
    g: glossOf(hit, s),
    ruby: false,
  })
}

export function splitPlain(text, dict) {
  const tokens = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (PUNCT.test(ch)) {
      tokens.push({ s: ch, r: '', p: 's', g: '', ruby: false })
      i += 1
      continue
    }
    if (isKatakana(ch)) {
      let j = i + 1
      while (j < text.length && isKatakana(text[j])) j += 1
      const s = text.slice(i, j)
      const hit = lookup(dict, s)
      const pos = !hit?.p || hit.p === 'v' ? 'n' : hit.p
      emitWord(tokens, s, hit, pos)
      i = j
      continue
    }
    if (isHira(ch)) {
      let j = i + 1
      while (j < text.length && isHira(text[j])) j += 1
      const run = text.slice(i, j)
      const extra = longestExtra(text, i)
      if (extra) {
        emitWord(tokens, extra.s, extra.hit, extra.hit.p)
        i += extra.s.length
        continue
      }
      const word = longestDict(dict, text, i)
      const misleading =
        word &&
        word.s.length <= 2 &&
        'はがをにへでとも'.includes(word.s[0]) &&
        run.length > word.s.length
      if (word && isHira(word.s) && word.s.length >= 2 && !misleading) {
        emitWord(tokens, word.s, word.hit, word.hit.p)
        i += word.s.length
        continue
      }
      const gram = longestGrammar(text, i)
      if (gram && gram.s.length >= 2) {
        tokens.push({ s: gram.s, r: '', p: gram.p, g: glossOf(null, gram.s), ruby: false })
        i += gram.s.length
        continue
      }
      if (gram && gram.p === 'p' && run.length > gram.s.length) {
        tokens.push({ s: gram.s, r: '', p: 'p', g: glossOf(null, gram.s), ruby: false })
        i += gram.s.length
        continue
      }
      if (run.length <= 12 && INFLECTED.test(run) && !hasHardBreak(run)) {
        const pos = /です|でした|でしょう$/.test(run) ? 'u' : 'v'
        emitWord(tokens, run, lookup(dict, run), pos)
        i = j
        continue
      }
      if (gram && run.length === gram.s.length) {
        tokens.push({ s: gram.s, r: '', p: gram.p, g: glossOf(null, gram.s), ruby: false })
        i += gram.s.length
        continue
      }
      let k = i + 1
      while (k < j && !longestExtra(text, k) && !longestGrammar(text, k) && !(longestDict(dict, text, k)?.s.length >= 2)) k += 1
      const chunk = text.slice(i, k)
      emitWord(tokens, chunk, lookup(dict, chunk), lookup(dict, chunk)?.p || 'e')
      i = k
      continue
    }
    const gram = longestGrammar(text, i)
    const word = longestDict(dict, text, i)
    if (word && (!gram || word.s.length > gram.s.length)) {
      emitWord(tokens, word.s, word.hit, word.hit.p)
      i += word.s.length
      continue
    }
    if (gram) {
      tokens.push({ s: gram.s, r: '', p: gram.p, g: glossOf(null, gram.s), ruby: false })
      i += gram.s.length
      continue
    }
    tokens.push({ s: ch, r: '', p: 'e', g: '', ruby: false })
    i += 1
  }
  return tokens
}

const COPULA = /^(です|でした|でしょう|だろう|だ)$/

function gluey(token) {
  if (!token || token.p === 'p' || token.p === 's') return false
  if (COPULA.test(token.s)) return false
  if (!isKana(token.s)) return false
  if (token.p === 'u' || token.p === 'a' || token.p === 'v') return true
  return token.p === 'e' && token.s.length <= 2
}

function mergedPos(parts) {
  const surface = parts.map((part) => part.s).join('')
  if (/(しい|るい|たい|ない|い)$/.test(surface) && !/ます|ました|ません/.test(surface)) return 'a'
  if (parts[0].p === 'j') return 'j'
  return 'v'
}

export function isStemReading(surface, reading, dict) {
  const found = dict?.get?.(surface)
  const list = Array.isArray(found) ? found : found ? [found] : []
  if (!reading) return false
  if (list.some((entry) => entry.r === reading)) return false
  if ([...reading].length <= 2) return true
  if (!list.length) return false
  return list.some((entry) => entry.r && entry.r.startsWith(reading) && [...entry.r].length > [...reading].length)
}

function absorb(tokens) {
  const out = []
  for (const token of tokens) {
    const prev = out[out.length - 1]
    if (prev?.ruby && prev.stem && gluey(token)) {
      const parts = prev.parts ? [...prev.parts, token] : [prev, token]
      const s = parts.map((part) => part.s).join('')
      const r = parts.map((part) => part.r || (part.ruby ? '' : part.s)).join('')
      out[out.length - 1] = {
        s,
        r,
        p: mergedPos(parts),
        g: prev.g || '',
        ruby: true,
        stem: true,
        parts,
      }
      continue
    }
    out.push({ ...token })
  }
  return out.map(({ parts, ...token }) => token)
}

function withDictGloss(tokens, dict) {
  return tokens.map((token) => {
    if (token.p === 's') return token
    const hit = lookup(dict, token.s, token.r)
    const g = glossOf(hit, token.s) || token.g || ''
    let p = token.p
    if (hit?.p && isKatakana(token.s) && hit.p === 'v') {
      p = 'n'
    } else if (hit?.p && (p === 'e' || p === 'n' || p === 'v' || p === 'a')) {
      p = hit.p
    }
    const r = token.r || (hit?.r && hit.r !== token.s ? hit.r : '')
    return { s: token.s, r, p, g }
  })
}

export function tokensFromPieces(pieces, dict) {
  const flat = []
  for (const piece of pieces) {
    if (piece.ruby) {
      const hit = lookup(dict, piece.s, piece.r)
      flat.push({
        s: piece.s,
        r: piece.r || hit?.r || '',
        p: hit?.p && hit.p !== 'p' ? hit.p : 'n',
        g: glossOf(hit, piece.s),
        ruby: true,
        stem: isStemReading(piece.s, piece.r || hit?.r || '', dict),
      })
    } else if (piece.s) {
      flat.push(...splitPlain(piece.s, dict))
    }
  }
  return withDictGloss(absorb(flat), dict)
}

export function parseRubyHtml(html) {
  const pieces = []
  const re = /<ruby>([\s\S]*?)<rt>([\s\S]*?)<\/rt>\s*<\/ruby>|([^<]+)/g
  let match
  const source = decode(html)
  while ((match = re.exec(source))) {
    if (match[1] != null) {
      const s = match[1].replace(/<[^>]+>/g, '').trim()
      const r = match[2].replace(/<[^>]+>/g, '').trim()
      if (s) pieces.push({ s, r, ruby: true })
    } else if (match[3]) {
      pieces.push({ s: match[3], r: '', ruby: false })
    }
  }
  return pieces
}

export function parseMarkup(text) {
  const pieces = []
  let i = 0
  const source = String(text || '')
  while (i < source.length) {
    const bracket = source.indexOf('[', i)
    if (bracket < 0) {
      pieces.push({ s: source.slice(i), r: '', ruby: false })
      break
    }
    const end = source.indexOf(']', bracket + 1)
    if (end < 0) {
      pieces.push({ s: source.slice(i), r: '', ruby: false })
      break
    }
    const plain = source.slice(i, bracket)
    const reading = source.slice(bracket + 1, end)
    const split = plain.match(/^(.*?)([\u4e00-\u9fff々〆ヵヶ]+[\u3040-\u309fー]*)$/)
    if (split) {
      if (split[1]) pieces.push({ s: split[1], r: '', ruby: false })
      pieces.push({ s: split[2], r: reading, ruby: true })
    } else if (plain) {
      pieces.push({ s: plain, r: reading, ruby: true })
    }
    i = end + 1
  }
  return pieces
}

export function segmentHtml(html, dict) {
  return tokensFromPieces(parseRubyHtml(html), dict)
}

export function segmentMarkup(text, dict) {
  return tokensFromPieces(parseMarkup(text), dict)
}

export function sentenceText(tokens) {
  return tokens.map((token) => token.s).join('')
}

export function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[。！？!?])/)
    .map((part) => part.trim())
    .filter(Boolean)
}

export function distributeSentences(sentences, translations) {
  const groups = Array.isArray(translations) && translations.length ? translations : ['']
  const rows = sentences.filter(Boolean)
  if (!rows.length) return []
  if (groups.length === 1) return [{ zh: groups[0] || '', sentences: rows }]
  const base = Math.floor(rows.length / groups.length)
  const extra = rows.length % groups.length
  const startExtra = groups.length - extra
  const out = []
  let index = 0
  for (let i = 0; i < groups.length; i += 1) {
    const take = i === groups.length - 1 ? rows.length - index : base + (i >= startExtra ? 1 : 0)
    const slice = rows.slice(index, index + take)
    index += slice.length
    if (!slice.length) continue
    out.push({ zh: groups[i] || '', sentences: slice })
  }
  return out
}
