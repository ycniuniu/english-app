import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { CATEGORIES, articleById, articles, homeBlocks, latestArticles, listArticles, previewArticles, searchByTitle } from '../src/ja-feed.js'
import { JA_READER_KEY, loadJaReader, serializeJaReader } from '../src/ja-reader-store.js'
import { distributeSentences, segmentHtml, segmentMarkup } from '../src/ja-segment.js'
import { BACKUP_KEYS } from '../src/storage-keys.js'

const FORBIDDEN_URLS = ['easyjapanese', 'hukumusume', 'nhk.or.jp', 'news.web.nhk', 'mainichi.jp']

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
    assert.equal(block.articles.length, Math.min(3, listArticles(block.id).length || latestArticles(block.id).length))
    assert.equal(block.articles.length <= 3, true)
  }
  assert.deepEqual(searchByTitle('スカイツリー').map((article) => article.id), ['wn-01'])
  assert.equal(searchByTitle('不存在的标题xyz').length, 0)
  assert.equal(listArticles('graded', 'N5').length, 20)
  assert.equal(listArticles('life').length > 20, true)
  assert.equal(listArticles('work').some((article) => article.id === 'biz-01'), true)
  assert.equal(articleById('n5-01').paragraphs[0].sentences[0].text.startsWith('今日は六時'), true)
  assert.equal(previewArticles('lit').some((article) => article.id === 'wn-14'), true)
  assert.equal(previewArticles('tale').some((article) => article.id === 'tale-01'), true)
  const sky = articleById('wn-01')
  assert.match(sky.source, /维基新闻/)
  assert.match(sky.source, /https:\/\/creativecommons.org\/licenses\/by\/4.0\//)
  assert.match(sky.source, /https:\/\/ja\.wikinews\.org\/wiki\//)
  assert.match(sky.paragraphs.map((para) => para.ja).join(''), /東京スカイツリーのエレベータが一時停止/)
  assert.equal(listArticles('lit').some((article) => article.id === 'lit-01'), true)
  assert.equal(listArticles('tale').some((article) => article.id === 'tale-01'), true)
  assert.equal(listArticles('graded', '原文').every((article) => article.origin === 'wikinews'), true)
  assert.equal(listArticles('graded', 'N5').some((article) => article.origin === 'wikinews'), false)
  for (const article of articles.filter((item) => item.origin === 'wikinews')) {
    assert.ok(article.firstPublished >= '2005-09-25', article.id)
    assert.equal(article.paragraphs.every((para) => para.sentences.map((sentence) => sentence.text).join('') === para.ja.replace(/\s+/g, '')), true)
  }
  const bodies = articles
    .filter((article) => article.origin === 'wikinews')
    .flatMap((article) => article.paragraphs.map((para) => para.ja))
    .join('\n')
  for (const word of FORBIDDEN_URLS) assert.equal(bodies.includes(word), false, word)
  assert.equal(articles.filter((article) => article.origin === 'wikinews').length, 15)
  const lit = articleById('lit-01')
  assert.match(lit.source, /青空文库/)
  assert.match(lit.paragraphs[0].sentences[0].text, /ある日の事でございます/)
  const css = readFileSync('src/styles.css', 'utf8')
  assert.match(css, /ja-read \{[^}]*Hiragino Sans/)
  assert.equal(css.includes('fonts.googleapis'), false)
  assert.equal(readFileSync('src/ReadingPanel.jsx', 'utf8').includes('fetch('), false)
})
