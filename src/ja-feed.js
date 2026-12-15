import { articles } from './data/ja-feed-data.js'

export const PAGE_SIZE = 10

export const CATEGORIES = [
  {
    id: 'life',
    name: '生活娱乐',
    blurb: '日常、学校、出门和家里的事。用的是开口原来的分级短文。',
  },
  {
    id: 'town',
    name: '身边见闻',
    blurb: '自己写的生活见闻。不是新闻，也不转载任何新闻社的稿件。',
  },
  {
    id: 'work',
    name: '商务日语',
    blurb: '开会、邮件、电话和出差。短文是开口写的，后面附了几篇原来的职场短文。',
  },
  {
    id: 'graded',
    name: '分级阅读',
    blurb: 'N5 到 N1 的原创短文。等级是编辑的估计，不是能力考试的官方试题。',
  },
  {
    id: 'lit',
    name: '日本文学',
    blurb: '版权已经过期的作品节选。注音和中文译文是开口加的。',
  },
  {
    id: 'tale',
    name: '童话',
    blurb: '公有领域民间故事的原创简写，不是某个童话网站的文本。',
  },
]

const PREVIEW = {
  life: ['n5-01', 'n5-02', 'n5-03'],
  town: ['n3-01', 'n3-02', 'n3-03'],
  work: ['biz-01', 'biz-02', 'biz-03'],
  graded: ['n4-11', 'n2-08', 'n1-04'],
  lit: ['lit-01', 'lit-02'],
  tale: ['tale-01', 'tale-02', 'tale-03'],
}

const byId = new Map(articles.map((article) => [article.id, article]))

export function articleById(id) {
  return byId.get(id) || null
}

export function listArticles(categoryId, level) {
  return articles
    .filter((article) => article.categories.includes(categoryId))
    .filter((article) => categoryId !== 'graded' || !level || article.level === level)
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export function previewArticles(categoryId) {
  const wanted = PREVIEW[categoryId] || []
  const picked = wanted.map((id) => byId.get(id)).filter(Boolean)
  if (picked.length) return picked
  return listArticles(categoryId).slice(0, 3)
}

export function homeBlocks() {
  return CATEGORIES.map((category) => ({
    ...category,
    articles: previewArticles(category.id),
  })).filter((block) => block.articles.length > 0)
}

export { articles }
