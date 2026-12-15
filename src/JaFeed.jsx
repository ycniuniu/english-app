import { useEffect, useMemo, useRef, useState } from 'react'
import { articleById, homeBlocks, listArticles, PAGE_SIZE, searchByTitle } from './ja-feed.js'
import { JA_READER_KEY, loadJaReader, serializeJaReader } from './ja-reader-store.js'
import { posLabel } from './ja-segment.js'
import { readString, writeString } from './storage.js'
import { stopSpeech } from './speech.js'

const GRADED = /^n[1-5]-\d{2}$/
const LEVELS = ['原文', 'N5', 'N4', 'N3', 'N2', 'N1']
const COLOR = new Set(['n', 'v', 'a', 'j', 'd', 'p', 'r', 'm'])

function badge(article) {
  if (article.origin === 'wikinews') return '维基新闻'
  if (article.level) return article.level
  if (article.categories.includes('lit')) return '节选'
  return '原创'
}

function statusOf(article, progress, prefs) {
  if (GRADED.test(article.id)) {
    const row = progress.articles[article.id]
    if (row?.read) return '已读'
    if (row?.openedAt) return '打开过'
    return '未读'
  }
  if (prefs.done[article.id] === true) return '已读'
  if (prefs.seen[article.id]) return '打开过'
  return '未读'
}

function whenOf(article) {
  if (article.firstPublished) return article.firstPublished.slice(0, 10)
  if (article.level) return article.level
  return ''
}

function Highlight({ text, query }) {
  const q = String(query || '').trim()
  const index = q ? text.indexOf(q) : -1
  if (index < 0) return text
  return (
    <>
      {text.slice(0, index)}
      <mark className="ja-hit">{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  )
}

function Card({ article, progress, prefs, onOpen, query }) {
  const when = whenOf(article)
  return (
    <button type="button" className="hub-card" onClick={() => onOpen(article.id)}>
      <span className="hub-title" lang="ja">
        <Highlight text={article.title} query={query} />
      </span>
      <span className="meta">
        {when ? `${when} · ` : ''}
        <Highlight text={article.titleZh || ''} query={query} />
        {` · ${badge(article)} · ${article.chars}字 · ${statusOf(article, progress, prefs)}`}
      </span>
    </button>
  )
}

function TitleSearch({ query, onQuery }) {
  return (
    <label className="ja-search-label">
      <span className="sr">按标题搜索</span>
      <input
        className="ja-search"
        type="search"
        value={query}
        placeholder="搜索标题"
        enterKeyHint="search"
        onChange={(event) => onQuery(event.target.value)}
      />
    </label>
  )
}

function Home({ prefs, progress, query, onQuery, onOpen, onCategory }) {
  const blocks = homeBlocks()
  const found = searchByTitle(query)
  return (
    <section className="panel ja-feed">
      <div className="hub-body">
        <p className="kicker">阅读 · 日语</p>
        <h2>按栏目读</h2>
        <p className="lead">每栏是这一栏最新的 3 篇。标题旁边的「更多」进入该栏全部列表。</p>
        <TitleSearch query={query} onQuery={onQuery} />
        {query.trim() ? (
          <SearchList query={query} articles={found} progress={progress} prefs={prefs} onOpen={onOpen} />
        ) : null}
        {query.trim() ? null : blocks.map((block) => (
          <section key={block.id} className="ja-block" aria-label={block.name}>
            <div className="ja-block-head">
              <h3>{block.name}</h3>
              <button type="button" className="ghost ja-more" onClick={() => onCategory(block.id)}>
                更多
              </button>
            </div>
            <p className="meta">{block.blurb}</p>
            <ul className="reading-list">
              {block.articles.map((article) => (
                <li key={article.id}>
                  <Card article={article} progress={progress} prefs={prefs} onOpen={onOpen} query={query} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  )
}

function SearchList({ query, articles, progress, prefs, onOpen }) {
  return (
    <div>
      <p className="meta">{articles.length ? `标题里有「${query.trim()}」的 ${articles.length} 篇` : `没有标题包含「${query.trim()}」的文章`}</p>
      <ul className="reading-list">
        {articles.map((article) => (
          <li key={article.id}>
            <Card article={article} progress={progress} prefs={prefs} onOpen={onOpen} query={query} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function List({ category, prefs, progress, query, onQuery, onOpen, onCategory, onLevel, onHome }) {
  const rows = listArticles(category.id, category.id === 'graded' ? prefs.level : '')
  const found = query.trim() ? rows.filter((article) => article.title.includes(query.trim()) || (article.titleZh || '').includes(query.trim())) : null
  const [count, setCount] = useState(PAGE_SIZE)
  const scroller = useRef(null)
  const sentinel = useRef(null)
  const shown = rows.slice(0, count)

  useEffect(() => {
    setCount(PAGE_SIZE)
  }, [category.id, prefs.level])

  useEffect(() => {
    const root = scroller.current
    const node = sentinel.current
    if (!root || !node || shown.length >= rows.length) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setCount((value) => Math.min(rows.length, value + PAGE_SIZE))
        }
      },
      { root, rootMargin: '240px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [shown.length, rows.length, category.id, prefs.level])

  return (
    <section className="panel ja-feed">
      <div className="reading-bar">
        <button type="button" className="ghost" onClick={onHome}>
          返回首页
        </button>
        <p className="meta">{category.name}</p>
      </div>
      <div className="ja-tabs" role="tablist" aria-label="栏目">
        {homeBlocks().map((block) => (
          <button
            key={block.id}
            type="button"
            role="tab"
            aria-selected={block.id === category.id}
            onClick={() => onCategory(block.id)}
          >
            {block.name}
          </button>
        ))}
      </div>
      {category.id === 'graded' ? (
        <div className="level-row ja-levels" role="tablist" aria-label="等级">
          {LEVELS.map((level) => (
            <button key={level} type="button" role="tab" aria-selected={prefs.level === level} onClick={() => onLevel(level)}>
              {level}
            </button>
          ))}
        </div>
      ) : null}
      <div className="hub-body" ref={scroller}>
        <TitleSearch query={query} onQuery={onQuery} />
        {found ? (
          <SearchList query={query} articles={found} progress={progress} prefs={prefs} onOpen={onOpen} />
        ) : (
          <>
            <p className="meta">
              {rows.length} 篇
              {shown.length < rows.length ? `，已显示 ${shown.length} 篇` : ''}
            </p>
            <ul className="reading-list">
              {shown.map((article) => (
                <li key={article.id}>
                  <Card article={article} progress={progress} prefs={prefs} onOpen={onOpen} query={query} />
                </li>
              ))}
            </ul>
            <div ref={sentinel} className="ja-sentinel" />
          </>
        )}
      </div>
    </section>
  )
}

function TokenButton({ token, furigana, onPick }) {
  if (token.p === 's') return <span className="ja-punct">{token.s}</span>
  const showRuby = furigana && token.r && token.r !== token.s
  return (
    <button
      type="button"
      className={COLOR.has(token.p) ? `tok ${token.p}` : 'tok'}
      onClick={(event) => {
        event.stopPropagation()
        onPick(token)
      }}
    >
      {showRuby ? (
        <ruby>
          {token.s}
          <rt>{token.r}</rt>
        </ruby>
      ) : (
        token.s
      )}
    </button>
  )
}

function ArticleView({ article, progress, prefs, rate, onBack, onPrefs, onMarkRead }) {
  const read = GRADED.test(article.id) ? progress.articles[article.id]?.read === true : prefs.done[article.id] === true
  const sentences = useMemo(
    () => article.paragraphs.flatMap((para, paraIndex) => para.sentences.map((sentence, sentenceIndex) => ({ ...sentence, paraIndex, sentenceIndex }))),
    [article],
  )
  const [pick, setPick] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [index, setIndex] = useState(0)
  const [voiceNote, setVoiceNote] = useState('')
  const generation = useRef(0)
  const activeRef = useRef(null)
  const loopRef = useRef(prefs.loop)
  const rateRef = useRef(rate)
  loopRef.current = prefs.loop
  rateRef.current = rate

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [index, playing])

  useEffect(() => {
    return () => {
      generation.current += 1
      stopSpeech()
    }
  }, [])

  function halt(reset) {
    generation.current += 1
    setPlaying(false)
    if (reset) setIndex(0)
    stopSpeech()
  }

  function speakFrom(start) {
    const synth = window.speechSynthesis
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      setVoiceNote('这个浏览器不能朗读。')
      setPlaying(false)
      return
    }
    const voices = synth.getVoices()
    const japanese = voices.some((voice) => String(voice.lang || '').toLowerCase().startsWith('ja'))
    if (voices.length && !japanese) setVoiceNote('没有找到日语语音。系统里装了日语语音后才能朗读。')
    else setVoiceNote('')
    const ticket = generation.current + 1
    generation.current = ticket
    setPlaying(true)
    setIndex(start)
    const step = (at) => {
      if (generation.current !== ticket) return
      if (at >= sentences.length) {
        if (loopRef.current) {
          step(0)
          return
        }
        setPlaying(false)
        return
      }
      setIndex(at)
      const utter = new SpeechSynthesisUtterance(sentences[at].text)
      utter.lang = 'ja-JP'
      utter.rate = rateRef.current
      const finish = (next) => {
        if (generation.current !== ticket) return
        step(next)
      }
      utter.onend = () => finish(at + 1)
      utter.onerror = (event) => {
        if (generation.current !== ticket) return
        const reason = event?.error || ''
        if (reason === 'interrupted' || reason === 'canceled' || reason === 'cancelled') return
        setPlaying(false)
      }
      window.setTimeout(() => {
        if (generation.current !== ticket) return
        synth.cancel()
        synth.speak(utter)
      }, 40)
    }
    stopSpeech()
    step(start)
  }

  function toggleRead() {
    if (GRADED.test(article.id)) onMarkRead(article.id, !read)
    else onPrefs((prev) => ({ ...prev, done: { ...prev.done, [article.id]: !read } }))
  }

  let cursor = 0
  return (
    <section className="panel reading-article ja-article">
      <div className="reading-bar">
        <button type="button" className="ghost" onClick={() => { halt(true); onBack() }}>
          返回
        </button>
        <p className="meta">{article.titleZh}</p>
        <button type="button" className="ghost" onClick={toggleRead}>
          {read ? '取消已读' : '标为已读'}
        </button>
      </div>
      <div className="ja-switches">
        <button type="button" aria-pressed={prefs.furigana} onClick={() => onPrefs((prev) => ({ ...prev, furigana: !prev.furigana }))}>
          假名
        </button>
        <button type="button" aria-pressed={prefs.translation} onClick={() => onPrefs((prev) => ({ ...prev, translation: !prev.translation }))}>
          译文
        </button>
        <button type="button" aria-pressed={prefs.loop} onClick={() => onPrefs((prev) => ({ ...prev, loop: !prev.loop }))}>
          单篇循环
        </button>
      </div>
      <p className="ja-legend">
        <span className="tok n">名词</span>
        <span className="tok v">动词</span>
        <span className="tok a">形容词</span>
        <span className="tok j">形容动词</span>
        <span className="tok d">副词</span>
        <span className="tok p">助词</span>
        <span className="meta">点词看释义。助动词和标点不画线。</span>
      </p>
      <div className="hub-body ja-read" lang="ja" data-furigana={prefs.furigana ? 'on' : 'off'}>
        <h2 lang="ja">{article.title}</h2>
        <p className="meta ja-source">{article.source}</p>
        {article.paragraphs.map((para, paraIndex) => (
          <div key={paraIndex} className="ja-para">
            {para.sentences.map((sentence) => {
              const sentenceAt = cursor
              cursor += 1
              const active = playing && index === sentenceAt
              return (
                <p
                  key={`${paraIndex}-${sentenceAt}`}
                  className={active ? 'ja-sent active' : 'ja-sent'}
                  ref={active ? activeRef : null}
                  onClick={() => speakFrom(sentenceAt)}
                >
                  <button
                    type="button"
                    className="ja-sent-play"
                    aria-label="朗读这一句"
                    onClick={(event) => {
                      event.stopPropagation()
                      speakFrom(sentenceAt)
                    }}
                  >
                    读
                  </button>
                  {sentence.tokens.map((token, tokenAt) => (
                    <TokenButton key={`${sentenceAt}-${tokenAt}`} token={token} furigana={prefs.furigana} onPick={setPick} />
                  ))}
                </p>
              )
            })}
            {prefs.translation ? (
              <p className="ja-zh" lang="zh-CN">
                {para.zh}
              </p>
            ) : null}
          </div>
        ))}
      </div>
      {pick ? (
        <div className="ja-sheet" role="dialog" aria-label="词条">
          <p className="ja-sheet-word" lang="ja">
            {pick.s}
          </p>
          {pick.r ? (
            <p className="meta" lang="ja">
              {pick.r}
            </p>
          ) : null}
          <p>{posLabel(pick.p)}</p>
          <p>{pick.g || '这本词表里没有短释义。'}</p>
          <button type="button" className="ghost" onClick={() => setPick(null)}>
            关闭
          </button>
        </div>
      ) : null}
      <div className="ja-player">
        <button type="button" onClick={() => speakFrom(Math.max(0, index - 1))} disabled={!sentences.length}>
          上一句
        </button>
        <button type="button" onClick={() => (playing ? halt(false) : speakFrom(index))} disabled={!sentences.length}>
          {playing ? '暂停' : '播放'}
        </button>
        <button type="button" onClick={() => speakFrom(Math.min(sentences.length - 1, index + 1))} disabled={!sentences.length}>
          下一句
        </button>
        <button type="button" onClick={() => halt(true)}>
          停止
        </button>
      </div>
      {voiceNote ? <p className="meta ja-voice-note">{voiceNote}</p> : null}
    </section>
  )
}

export function JaFeed({ articleId, progress, rate, onOpen, onBack, onMarkRead }) {
  const [prefs, setPrefs] = useState(() => loadJaReader(readString(JA_READER_KEY, '')))
  const [query, setQuery] = useState('')
  const blocks = homeBlocks()
  const category = blocks.find((block) => block.id === prefs.category) || null

  useEffect(() => {
    writeString(JA_READER_KEY, serializeJaReader(prefs))
  }, [prefs])

  useEffect(() => {
    const extra = articleId && !GRADED.test(articleId) ? articleId : ''
    setPrefs((prev) => {
      const seen = { ...prev.seen }
      let changed = prev.article !== extra
      if (extra && !seen[extra]) {
        seen[extra] = new Date().toISOString()
        changed = true
      }
      if (!changed) return prev
      return { ...prev, article: extra, seen }
    })
  }, [articleId])

  const article = articleId ? articleById(articleId) : null
  if (articleId) {
    if (!article) {
      return (
        <section className="panel ja-feed">
          <div className="reading-bar">
            <button type="button" className="ghost" onClick={onBack}>
              返回
            </button>
          </div>
          <p className="meta">这篇没有打开。</p>
        </section>
      )
    }
    return (
      <ArticleView
        article={article}
        progress={progress}
        prefs={prefs}
        rate={rate}
        onBack={onBack}
        onPrefs={setPrefs}
        onMarkRead={onMarkRead}
      />
    )
  }

  if (category) {
    return (
      <List
        category={category}
        prefs={prefs}
        progress={progress}
        query={query}
        onQuery={setQuery}
        onOpen={onOpen}
        onCategory={(id) => setPrefs((prev) => ({ ...prev, category: id, level: id === 'graded' ? '原文' : prev.level }))}
        onLevel={(level) => setPrefs((prev) => ({ ...prev, level }))}
        onHome={() => setPrefs((prev) => ({ ...prev, category: '' }))}
      />
    )
  }

  return (
    <Home
      prefs={prefs}
      progress={progress}
      query={query}
      onQuery={setQuery}
      onOpen={onOpen}
      onCategory={(id) => setPrefs((prev) => ({ ...prev, category: id, level: id === 'graded' ? '原文' : prev.level }))}
    />
  )
}
