import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { CATEGORIES, articleById, homeBlocks, listArticles, previewArticles } from '../src/ja-feed.js'
import { JA_READER_KEY, loadJaReader, serializeJaReader } from '../src/ja-reader-store.js'
import { distributeSentences, segmentHtml, segmentMarkup } from '../src/ja-segment.js'
import { BACKUP_KEYS } from '../src/storage-keys.js'

const FORBIDDEN = ['NHK', 'FNN', '每日新闻', 'easyjapanese', 'hukumusume', 'nhk.or.jp', 'mainichi.jp']

test('reader preferences use a new key and do not describe the old records', () => {
  assert.equal(BACKUP_KEYS.includes(JA_READER_KEY), false)
  const loaded = loadJaReader(JSON.stringify({
    furigana: false,
    translation: false,
    loop: true,
    category: 'tale',
    level: 'N3',
    article: 'n5-01',
    seen: { 'biz-01': '2026-12-15T00:00:00.000Z', 'n5-01': 'nope' },
    done: { 'tale-02': true, 'n4-01': true },
  }))
  assert.equal(loaded.furigana, false)
  assert.equal(loaded.article, '')
  assert.equal(loaded.seen['biz-01'], '2026-12-15T00:00:00.000Z')
  assert.equal(loaded.seen['n5-01'], undefined)
  assert.equal(loaded.done['n4-01'], undefined)
  assert.equal(loaded.done['tale-02'], true)
  const saved = serializeJaReader(loaded)
  assert.equal(saved.includes('n5-01'), false)
  assert.equal(saved.includes('kaikou.words'), false)
})

test('markup segmentation keeps particles, furigana, and a conjugated verb together', () => {
  const tokens = segmentMarkup('今日[きょう]は学校[がっこう]へ行[い]きます。', null)
  assert.deepEqual(tokens.map((token) => token.s), ['今日', 'は', '学校', 'へ', '行きます', '。'])
  assert.equal(tokens[0].r, 'きょう')
  assert.equal(tokens[1].p, 'p')
  assert.equal(tokens[4].p, 'v')
  assert.equal(tokens[4].r, 'いきます')
})

test('existing ruby html stays one sentence and can share a translation', () => {
  const html = '<ruby>今日<rt>きょう</rt></ruby>は<ruby>六時<rt>ろくじ</rt></ruby>に起きました。'
  const tokens = segmentHtml(html, null)
  assert.equal(tokens.map((token) => token.s).join(''), '今日は六時に起きました。')
  assert.equal(tokens[0].r, 'きょう')
  const groups = distributeSentences(
    [{ text: 'あ。' }, { text: 'い。' }, { text: 'う。' }, { text: 'え。' }],
    ['前两句。', '后两句。'],
  )
  assert.equal(groups.length, 2)
  assert.equal(groups[0].sentences.length, 2)
  assert.equal(groups[1].sentences.length, 2)
  assert.equal(groups[0].zh, '前两句。')
})

test('every category has legal articles and the home shows a short preview', () => {
  const blocks = homeBlocks()
  assert.deepEqual(blocks.map((block) => block.id), CATEGORIES.map((category) => category.id))
  for (const block of blocks) {
    assert.ok(block.articles.length >= 2 && block.articles.length <= 3)
    assert.equal(block.name.includes('NHK'), false)
    assert.equal(block.name.includes('FNN'), false)
    assert.equal(block.name.includes('每日新闻'), false)
  }
  assert.equal(listArticles('graded', 'N5').length, 20)
  assert.equal(listArticles('life').length > 20, true)
  assert.equal(listArticles('work').some((article) => article.id === 'biz-01'), true)
  assert.equal(articleById('n5-01').paragraphs[0].sentences[0].text.startsWith('今日は六時'), true)
  assert.equal(previewArticles('lit').length, 2)
  const blob = JSON.stringify(blocks) + readFileSync('src/data/ja-extra-src.js', 'utf8')
  for (const word of FORBIDDEN) assert.equal(blob.includes(word), false, word)
  const lit = articleById('lit-01')
  assert.match(lit.source, /青空文库/)
  assert.match(lit.paragraphs[0].sentences[0].text, /ある日の事でございます/)
  const css = readFileSync('src/styles.css', 'utf8')
  assert.match(css, /ja-read \{[^}]*Hiragino Sans/)
  assert.equal(css.includes('fonts.googleapis'), false)
  assert.equal(readFileSync('src/ReadingPanel.jsx', 'utf8').includes('fetch('), false)
})
