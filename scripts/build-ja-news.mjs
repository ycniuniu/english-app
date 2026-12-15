import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { words } from '../src/data/jlpt-words.js'
import { splitPlain } from '../src/ja-segment.js'

const LICENSE = 'https://creativecommons.org/licenses/by/4.0/'

const META = [
  ['wn-01', 'life', '', 1, '东京晴空塔电梯停运，20名乘客被困'],
  ['wn-02', 'life', '', 2, '2026大阪马拉松成绩'],
  ['wn-03', 'life', '', 3, '中国春节假期开始，赴日旅客减少'],
  ['wn-04', 'town', '', 1, '维基新闻二十一年的历史落下帷幕'],
  ['wn-05', 'town', '', 2, '东京高裁下令解散原统一教会，开始清算教团财产'],
  ['wn-06', 'town', '', 3, '第二次高市内阁起步'],
  ['wn-07', 'work', '', 1, '南海电铁退出渡轮业务'],
  ['wn-08', 'work', '', 2, 'JR东海公开超导磁悬浮设备检查机器人'],
  ['wn-09', 'work', '', 3, '众院选举次日日经平均收于56363日元，再创历史新高'],
  ['wn-10', 'work', '', 4, '乐天利将公司名改为Burger One，店名统一为Zetteria'],
  ['wn-11', 'graded', '原文', 1, '载有猎户座飞船的火箭发射成功'],
  ['wn-12', 'graded', '原文', 2, '自民党大胜获得316席，2026年众院选举'],
  ['wn-13', 'graded', '原文', 3, '拉赫曼就任孟加拉国新总理'],
  ['wn-14', 'lit', '', 0, '多丽丝·莱辛将获得2007年诺贝尔文学奖'],
  ['wn-15', 'tale', '', 0, '讣告：童话作家福永令三去世，《蜡笔王国》系列作者'],
]

function mapPos(word) {
  const pos = word.pos || []
  const surface = String(word.word || '')
  if (pos.includes('助词')) return 'p'
  if (pos.includes('动词')) return /^[\u30a0-\u30ffー]+$/.test(surface) ? 'n' : 'v'
  if (pos.includes('形容词')) return surface === 'きれい' || !surface.endsWith('い') ? 'j' : 'a'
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

const dict = new Map()
for (const word of words) {
  if (!word.word) continue
  const list = dict.get(word.word) || []
  list.push({ p: mapPos(word), g: gloss(word), r: word.reading || '' })
  dict.set(word.word, list)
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

function segmentParagraph(text) {
  const compact = text.replace(/\s+/g, '')
  const tokens = splitPlain(compact, dict).map((token) => ({
    s: token.s,
    r: token.r || '',
    p: token.p,
    g: token.g || '',
  }))
  const joined = tokens.map((token) => token.s).join('')
  if (joined !== compact) {
    return [{ text: compact, tokens: [{ s: compact, r: '', p: 'e', g: '' }] }]
  }
  return burst(tokens).map((group) => ({
    text: group.map((token) => token.s).join(''),
    tokens: group,
  }))
}

const translations = JSON.parse(readFileSync(new URL('../src/data/ja-wikinews-zh.json', import.meta.url), 'utf8'))

function translate(line) {
  if (translations[line]) return translations[line]
  if (/^【\d+年\d+月\d+日】$/.test(line)) {
    const found = line.match(/(\d+)年(\d+)月(\d+)日/)
    return `【${found[1]}年${found[2]}月${found[3]}日】`
  }
  if (/^(情報源|出典|注釈|関連リンク)$/.test(line)) return '消息来源（以下是维基新闻原文里的条目，开口没有改写）'
  if (line.startsWith('↑') || line.includes('—') || line.includes('『')) {
    return '维基新闻列出的消息来源，日文照录。开口没有复制这些媒体自己的报道正文。'
  }
  if (/票$/.test(line) || /無効票/.test(line)) return line.replace(/\(/g, '（').replace(/\)/g, '）')
  if (/^[A-Za-z]/.test(line)) return '这是维基新闻附在日文后面的英文原文，开口没有改写。'
  if (/^\d+$/.test(line) || /^[+\-−]?\d+$/.test(line) || line === '-' || line === '0') return '表中的原始数字，开口没有改写。'
  if (!/[。！？]/.test(line)) return `原文照录：${line}`
  return ''
}

function headerOf(file) {
  const raw = readFileSync(new URL(`../src/data/wikinews/${file}.txt`, import.meta.url), 'utf8').trim()
  const paras = raw.split(/\n\n+/).map((item) => item.trim()).filter(Boolean)
  return paras
}

const missing = []
const articles = META.map(([id, category, level, order, titleZh]) => {
  const header = readFileSync(new URL(`../src/data/wikinews/${id}.meta.txt`, import.meta.url), 'utf8')
  const title = header.match(/^TITLE: (.*)$/m)[1]
  const url = header.match(/^URL: (.*)$/m)[1]
  const first = header.match(/^FIRST: (.*)$/m)[1]
  const paras = headerOf(id)
  const paragraphs = paras.map((ja) => {
    const zh = translate(ja)
    if (!zh) missing.push(`${id}\t${ja}`)
    return { ja, zh: zh || '这一段是维基新闻原文。开口加了注音，没有改写日文。', sentences: segmentParagraph(ja) }
  })
  const chars = paragraphs.reduce((sum, para) => sum + para.ja.replace(/\s+/g, '').length, 0)
  return {
    id,
    title,
    titleZh,
    level,
    categories: [category],
    order,
    origin: 'wikinews',
    url,
    firstPublished: first,
    chars,
    source: `来源：维基新闻《${title}》。原文于 ${first.slice(0, 10)} 发布，在 2005年9月25日之后，按知识共享 署名 4.0（CC BY 4.0）收录。文章：${url} 许可：${LICENSE} 。假名、分词和中文译文是开口加的，日文原文没有改写。`,
    paragraphs,
  }
})

if (missing.length) {
  writeFileSync('/tmp/wikinews-missing.txt', missing.join('\n\n'))
  throw new Error(`${missing.length} paragraphs have no translation; see /tmp/wikinews-missing.txt`)
}

const body = `/* Generated by scripts/build-ja-news.mjs from src/data/wikinews. Do not edit by hand. */\nexport const wikinewsArticles = ${JSON.stringify(articles)}\n`
writeFileSync(new URL('../src/data/ja-wikinews-data.js', import.meta.url), body)
console.log(`wrote ${articles.length} wikinews articles, ${body.length} bytes`)
console.log(readdirSync(new URL('../src/data/wikinews/', import.meta.url)).length, 'source files')
