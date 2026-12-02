import { useEffect, useState } from 'react'
import { downloadMtPack } from './mt-download.js'
import {
  MT_TOTAL_BYTES,
  ORT_RUNTIME_BYTES,
  downloadAdvice,
  downloadFailureMessage,
  findReadyHost,
  formatByteSize,
} from './mt-models.js'

export function OfflinePack() {
  const [phase, setPhase] = useState('checking')
  const [loaded, setLoaded] = useState(0)
  const [total, setTotal] = useState(MT_TOTAL_BYTES)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState('')
  const advice = downloadAdvice(typeof navigator === 'undefined' ? undefined : navigator.connection)

  useEffect(() => {
    let alive = true
    findReadyHost(globalThis.caches).then((host) => {
      if (!alive) return
      setPhase(host ? 'ready' : 'missing')
    })
    return () => {
      alive = false
    }
  }, [])

  async function start() {
    if (phase === 'downloading') return
    setPhase('downloading')
    setError('')
    setLoaded(0)
    setTotal(MT_TOTAL_BYTES)
    setDetail('正在准备推理组件…')
    try {
      const { cacheOrtAssets } = await import('./ort-setup.js')
      const runtimeReady = await cacheOrtAssets()
      if (!runtimeReady) {
        setPhase('missing')
        setError('离线推理组件没有下完，请检查网络后再试。')
        return
      }
      setDetail('')
      const result = await downloadMtPack({
        onProgress(progress) {
          setLoaded(progress.loaded)
          setTotal(progress.total)
        },
      })
      if (!result.ok) {
        setPhase('missing')
        setError(result.error || downloadFailureMessage())
        return
      }
      setPhase('ready')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setPhase('missing')
      setError(downloadFailureMessage(err))
    }
  }

  return (
    <div className="mt-box">
      <p className="kicker">离线翻译</p>
      <p className="meta">
        有网时仍用现在的在线翻译。没网时用手机里的 OPUS-MT 模型，共 {formatByteSize(MT_TOTAL_BYTES)}，另加推理组件 {formatByteSize(ORT_RUNTIME_BYTES)}。下载时背单词、语法和阅读都能继续用。{advice}
        日文和中文离线互译会先经过英文。模型许可是 CC BY 4.0。
      </p>
      {phase === 'ready' ? <p className="meta">离线翻译已下载，没有网络时会用它。</p> : null}
      {phase === 'downloading' ? (
        <p className="meta" role="status">
          {detail || `正在下载… ${formatByteSize(loaded)} / ${formatByteSize(total)}`}
        </p>
      ) : null}
      {error ? (
        <p className="hint" role="alert">
          {error}
        </p>
      ) : null}
      {phase === 'ready' ? null : (
        <button type="button" className="ghost" disabled={phase === 'downloading' || phase === 'checking'} onClick={start}>
          {phase === 'downloading' ? '正在下载…' : phase === 'checking' ? '正在检查离线模型…' : '下载离线翻译'}
        </button>
      )}
    </div>
  )
}
