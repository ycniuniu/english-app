import { JaFeed } from './JaFeed.jsx'

export function ReadingPanel({ lang, articleId, progress, rate, onOpen, onBack, onMarkRead }) {
  if (lang !== 'ja') {
    return (
      <section className="panel reading">
        <div className="hub-body">
          <p className="kicker">阅读 · 英语</p>
          <h2>还没有英语短文</h2>
          <p className="lead">这里不提供英语分级阅读，也不把日语短文当成英语课。要读日语短文，请切换到日语。</p>
        </div>
      </section>
    )
  }

  return (
    <JaFeed
      articleId={articleId}
      progress={progress}
      rate={rate}
      onOpen={onOpen}
      onBack={onBack}
      onMarkRead={onMarkRead}
    />
  )
}
