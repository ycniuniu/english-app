import { useEffect, useMemo, useRef, useState } from 'react'
import { OfflinePack } from './OfflinePack.jsx'
import { SpeakButton } from './SpeakButton.jsx'
import { TRANSLATION_MODES, resolveTranslation } from './mt-models.js'
import { readJson, writeJson } from './storage.js'
import { pronounceText, translateText } from './translate.js'

const MAX = 4000
const STORAGE_KEY = 'kaikou.translate.v1'

function loadDraft() {
  const saved = readJson(STORAGE_KEY, null)
  const mode = TRANSLATION_MODES.some((item) => item.id === saved?.mode) ? saved.mode : 'auto'
  if (!saved || typeof saved !== 'object') return { source: '', result: '', label: '', english: false, mode }
  return {
    source: typeof saved.source === 'string' ? saved.source.slice(0, MAX) : '',
    result: typeof saved.result === 'string' ? saved.result : '',
    label: typeof saved.label === 'string' ? saved.label : '',
    english: Boolean(saved.english),
    mode,
  }
}

export function TranslatePanel({ rate }) {
  const initial = useRef(loadDraft())
  const [source, setSource] = useState(initial.current.source)
  const [result, setResult] = useState(initial.current.result)
  const [label, setLabel] = useState(initial.current.label)
  const [english, setEnglish] = useState(initial.current.english)
  const [mode, setMode] = useState(initial.current.mode)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const abortRef = useRef(null)
  const sourceRef = useRef(null)
  const direction = useMemo(() => (source.trim() || mode !== 'auto' ? resolveTranslation(source, mode) : null), [source, mode])

  useEffect(() => {
    const field = sourceRef.current
    if (!field) return
    field.style.height = '0px'
    const max = Number.parseFloat(getComputedStyle(field).maxHeight) || 220
    const next = Math.min(Math.max(field.scrollHeight, 76), max)
    field.style.height = `${next}px`
  }, [source, result])

  useEffect(() => {
    writeJson(STORAGE_KEY, { source, result, label, english, mode })
  }, [source, result, label, english, mode])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function submit() {
    const text = source.trim()
    if (!text || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError('')
    try {
      const next = await translateText(text, { signal: controller.signal, mode })
      if (controller.signal.aborted) return
      if (!next.ok) {
        setError(next.error)
        return
      }
      setResult(next.text)
      setLabel(next.direction.label)
      setEnglish(next.direction.english)
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError('翻译没有连上，请检查网络后再试。')
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
  }

  const spoken = result ? pronounceText(source, result, english) : ''
  const spokenLabel = direction?.to === 'en' ? '朗读译文' : direction?.from === 'en' ? '朗读英文' : '朗读原文'

  return (
    <section className={result ? 'panel translate has-result' : 'panel translate'}>
      <label className="sr" htmlFor="source">
        要翻译的文字
      </label>
      <textarea
        id="source"
        ref={sourceRef}
        value={source}
        rows={2}
        maxLength={MAX}
        placeholder="输入中文、英文或日文，点翻译。"
        spellCheck="true"
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => {
          const next = event.target.value.slice(0, MAX)
          const pasted = next.length - source.length > 80
          setSource(next)
          if (pasted) event.target.scrollTop = 0
        }}
      />
      <div className="dir-switch" role="radiogroup" aria-label="翻译方向">
        {TRANSLATION_MODES.map((item) => (
          <button key={item.id} type="button" role="radio" aria-checked={mode === item.id} onClick={() => setMode(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <p className="meta">{direction ? direction.label : '输入中文、英文或日文。有网时用在线翻译。'}</p>
      <OfflinePack />
      <button type="button" className="go" disabled={loading || !source.trim()} onClick={submit}>
        {loading ? '正在翻译…' : '翻译'}
      </button>
      {error ? (
        <p className="hint" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="translate-result">
          <p className="kicker">{label || '译文'}</p>
          <div className="word-en-row">
            <p className={english ? 'en' : 'zh'} lang={english ? 'en' : direction?.to === 'ja' ? 'ja' : 'zh-CN'}>
              {result}
            </p>
            <SpeakButton
              text={spoken}
              id="translate"
              rate={rate}
              label={spokenLabel}
              caption="发音"
            />
          </div>
        </div>
      ) : null}
    </section>
  )
}
