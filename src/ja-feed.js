import { articles as gradedArticles } from './data/ja-feed-data.js'
import { wikinewsArticles } from './data/ja-wikinews-data.js'

const articles = [...wikinewsArticles, ...gradedArticles]

export const PAGE_SIZE = 10

export const CATEGORIES = [
  {
    id: 'life',
    name: '生活娱乐',
    blurb: '前面几篇是维基新闻原文。点「更多」还能看到开口原来的日常短文。',
  },
  {
    id: 'town',
    name: '身边见闻',
    blurb: '前面几篇是维基新闻的社会新闻原文。点「更多」还有原来的见闻短文。',
  },
  {
    id: 'work',
    name: '商务日语',
    blurb: '前面几篇是维基新闻里的公司和市场报道原文。点「更多」还有开口写的商务短文。',
  },
  {
    id: 'graded',
    name: '分级阅读',
    blurb: '「原文」是维基新闻。N5 到 N1 仍是原来的分级短文，等级是编辑估计，不是官方试题。',
  },
  {
    id: 'lit',
    name: '日本文学',
    blurb: '维基新闻对2007年诺贝尔文学奖的报道，以及青空文库里版权已过期的节选。',
  },
  {
    id: 'tale',
    name: '童话',
    blurb: '维基新闻对童话作家福永令三的讣告。原来的民间故事简写还在这一栏。',
  },
]

const PREVIEW = {
  life: ['wn-01', 'wn-02', 'wn-03'],
  town: ['wn-04', 'wn-05', 'wn-06'],
  work: ['wn-07', 'wn-08', 'wn-09'],
  graded: ['wn-11', 'wn-12', 'wn-13'],
  lit: ['wn-14', 'lit-01', 'lit-02'],
  tale: ['wn-15', 'tale-01', 'tale-02'],
}

const byId = new Map(articles.map((article) => [article.id, article]))

export function articleById(id) {
  return byId.get(id) || null
}

export function listArticles(categoryId, level) {
  return articles
    .filter((article) => article.categories.includes(categoryId))
    .filter((article) => {
      if (categoryId !== 'graded' || !level) return true
      return article.level === level
    })
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

function byLatest(a, b) {
  const da = a.firstPublished || ''
  const db = b.firstPublished || ''
  if (da !== db) return db.localeCompare(da)
  return (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)
}

export function latestArticles(categoryId, count = 3) {
  return articles
    .filter((article) => article.categories.includes(categoryId))
    .slice()
    .sort(byLatest)
    .slice(0, count)
}

export function searchByTitle(query) {
  const q = String(query || '').trim()
  if (!q) return []
  return articles.filter((article) => article.title.includes(q) || (article.titleZh || '').includes(q))
}

export function previewArticles(categoryId) {
  const latest = latestArticles(categoryId, 3)
  if (latest.length) return latest
  const wanted = PREVIEW[categoryId] || []
  return wanted.map((id) => byId.get(id)).filter(Boolean).slice(0, 3)
}

export function homeBlocks() {
  return CATEGORIES.map((category) => ({
    ...category,
    articles: previewArticles(category.id),
  })).filter((block) => block.articles.length > 0)
}

export { articles }
