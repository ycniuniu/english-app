import { readFileSync, writeFileSync } from 'node:fs'
import { words } from '../src/data/jlpt-words.js'
import { extraArticles } from '../src/data/ja-extra-src.js'
import { distributeSentences, segmentHtml, segmentMarkup, splitSentences } from '../src/ja-segment.js'

function mapPos(word) {
  const pos = word.pos || []
  const surface = String(word.word || '')
  if (pos.includes('助词')) return 'p'
  if (pos.includes('动词')) return /^[\u30a0-\u30ffー]+$/.test(surface) ? 'n' : 'v'
  if (pos.includes('形容词')) {
    if (surface === 'きれい' || !surface.endsWith('い')) return 'j'
    return 'a'
  }
  if (pos.includes('代词')) return 'r'
  if (pos.includes('连词') || pos.includes('接续词')) return 'c'
  if (pos.includes('名词')) return 'n'
  if (pos.includes('量词') || pos.includes('数词')) return 'm'
  if (pos.includes('副词')) return 'd'
  return 'e'
}

function gloss(word) {
  for (const sense of word.senses || []) {
    const zh = String(sense.zh || '').trim()
    if (!zh || zh.includes('<') || zh.length > 18) continue
    if (/另一种|相关说法|非正/.test(zh)) continue
    return zh
  }
  return ''
}

function dictionary() {
  const dict = new Map()
  for (const word of words) {
    if (!word.word) continue
    const list = dict.get(word.word) || []
    list.push({ p: mapPos(word), g: gloss(word), r: word.reading || '' })
    dict.set(word.word, list)
  }
  return dict
}

function plainHtml(html) {
  return html
    .replace(/<rt>[\s\S]*?<\/rt>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, '')
}

function burst(tokens) {
  const groups = []
  let current = []
  for (const token of tokens) {
    current.push(token)
    if (token.p === 's' && /[。！？!?]/.test(token.s)) {
      groups.push(current)
      current = []
    }
  }
  if (current.length) groups.push(current)
  return groups
}

function pack(tokens) {
  return tokens.map((token) => ({
    s: token.s,
    r: token.r || '',
    p: token.p,
    g: token.g || '',
  }))
}

function sentencesFrom(tokens) {
  return burst(tokens).map((group) => ({
    text: group.map((token) => token.s).join(''),
    tokens: pack(group),
  }))
}

function htmlParagraphs(html, className) {
  const marker = `class="${className}"`
  const start = html.indexOf(marker)
  if (start < 0) throw new Error(`missing ${className}`)
  const slice = html.slice(start)
  const end = slice.indexOf('</div>')
  const block = slice.slice(0, end)
  return [...block.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((match) => match[1].trim())
}

const LIFE = new Set([
  'n5-01', 'n5-02', 'n5-03', 'n5-04', 'n5-05', 'n5-06', 'n5-07', 'n5-08', 'n5-09', 'n5-10',
  'n5-11', 'n5-12', 'n5-13', 'n5-14', 'n5-15', 'n5-16', 'n5-17', 'n5-18', 'n5-19', 'n5-20',
  'n4-02', 'n4-03', 'n4-05', 'n4-06', 'n4-07', 'n4-08', 'n4-10', 'n4-12', 'n4-16', 'n4-17', 'n4-19', 'n4-20',
])
const WORK = new Set(['n4-01', 'n2-02', 'n2-11', 'n1-08'])
const LEVEL_RANK = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5 }
const GRADED_SOURCE = '开口原创练习稿。等级是编辑的估计，不是日语能力考试的官方认定。'

const dict = dictionary()
const catalog = JSON.parse(readFileSync('public/ja-reading/data/articles.json', 'utf8'))
const built = []

for (const row of catalog) {
  const id = row.file.replace(/\.html$/, '')
  const html = readFileSync(`public/ja-reading/articles/${row.file}`, 'utf8')
  const jaParas = htmlParagraphs(html, 'body-ja')
  const zhParas = htmlParagraphs(html, 'body-zh').map((para) => plainHtml(para))
  const zhSentences = zhParas
    .join('')
    .split(/(?<=[。！？])/)
    .map((part) => part.trim())
    .filter(Boolean)
  const sentenceTokens = []
  for (const para of jaParas) {
    const tokens = segmentHtml(para, dict)
    const text = tokens.map((token) => token.s).join('')
    const expected = plainHtml(para)
    if (text !== expected) {
      throw new Error(`${id} text mismatch\n${expected}\n${text}`)
    }
    sentenceTokens.push(...burst(tokens))
  }
  const sentences = sentenceTokens.map((group) => ({
    text: group.map((token) => token.s).join(''),
    tokens: pack(group),
  }))
  const paragraphs = distributeSentences(sentences, zhSentences.length ? zhSentences : zhParas)
  const categories = ['graded']
  if (LIFE.has(id)) categories.push('life')
  if (id.startsWith('n3-')) categories.push('town')
  if (WORK.has(id)) categories.push('work')
  built.push({
    id,
    title: row.title_ja,
    titleZh: row.title_zh,
    level: row.level,
    categories,
    order: LEVEL_RANK[row.level] * 100 + row.no,
    source: GRADED_SOURCE,
    chars: row.chars,
    paragraphs,
  })
}

for (const article of extraArticles) {
  const paragraphs = article.paragraphs.map((para) => {
    const tokens = segmentMarkup(para.ja, dict)
    const sentences = sentencesFrom(tokens)
    const flat = sentences.map((sentence) => sentence.text).join('')
    const expected = para.ja.replace(/\[[^\]]+\]/g, '').replace(/\s+/g, '')
    if (flat !== expected) {
      throw new Error(`${article.id} markup mismatch\n${expected}\n${flat}`)
    }
    if (splitSentences(flat).length !== sentences.length) {
      throw new Error(`${article.id} sentence count ${sentences.length} vs ${splitSentences(flat).length}`)
    }
    return { zh: para.zh, sentences }
  })
  const chars = paragraphs.reduce(
    (sum, para) => sum + para.sentences.reduce((inner, sentence) => inner + sentence.text.length, 0),
    0,
  )
  built.push({
    id: article.id,
    title: article.title,
    titleZh: article.titleZh,
    level: article.level || '',
    categories: article.categories,
    order: article.order,
    source: article.source,
    chars,
    paragraphs,
  })
}

const body = `/* Generated by scripts/build-ja-feed.mjs. Do not edit by hand. */\nexport const articles = ${JSON.stringify(built)}\n`
writeFileSync('src/data/ja-feed-data.js', body)
console.log(`wrote ${built.length} articles, ${body.length} bytes`)
