import { useState } from 'react'
import { applyBackup, browserStorage, buildBackup, describeBackup, downloadName, parseBackupText, undoLastImport } from './backup.js'
import { adoptRecoveryCode, ensureDeviceCode, syncWithCode } from './cloud-sync.js'
import { SNAPSHOT_KEY, SYNC_CODE_KEY, SYNC_LAST_KEY, SYNC_STATUS_KEY } from './storage-keys.js'
import { readStorageEntry } from './storage.js'
import { lastSyncLabel, normalizeCode, syncResultText, syncStatusText } from './sync-protocol.js'

function readLocal(key) {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function saveBlob(filename, text) {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DataBackup({ onClose }) {
  const [message, setMessage] = useState(() => syncStatusText(readLocal(SYNC_STATUS_KEY)))
  const [parsed, setParsed] = useState(null)
  const [mode, setMode] = useState('merge')
  const [allowReplace, setAllowReplace] = useState(false)
  const [undoReady, setUndoReady] = useState(() => readStorageEntry(SNAPSHOT_KEY).status === 'ok')
  const [code, setCode] = useState(() => ensureDeviceCode(browserStorage()).code)
  const [draft, setDraft] = useState('')
  const [lastSync, setLastSync] = useState(() => readLocal(SYNC_LAST_KEY))
  const [busy, setBusy] = useState(false)

  function applySyncResult(result) {
    if (result?.savedAt) setLastSync(result.savedAt)
    else setLastSync(readLocal(SYNC_LAST_KEY))
    const nextCode = normalizeCode(readLocal(SYNC_CODE_KEY))
    if (nextCode) setCode(nextCode)
    setMessage(syncResultText(result))
    if (result?.changed) window.location.reload()
  }

  async function syncNow() {
    if (busy) return
    setBusy(true)
    const result = await syncWithCode({ storage: browserStorage(), code, forceUpload: true })
    setBusy(false)
    applySyncResult(result)
  }

  async function pullCode() {
    if (busy) return
    setBusy(true)
    const result = await adoptRecoveryCode(draft, { storage: browserStorage() })
    setBusy(false)
    applySyncResult(result)
  }

  async function copyCode() {
    if (!code) {
      setMessage('还没有恢复码。')
      return
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code)
        setMessage('恢复码已复制。请只保存在你自己的地方，不要发给别人。')
        return
      }
    } catch {
      // The code stays on screen so it can be copied by hand.
    }
    setMessage('没有复制成功。请长按上面的恢复码，手动复制。')
  }

  function exportData() {
    let built
    try {
      built = buildBackup((key) => localStorage.getItem(key), new Date().toISOString())
    } catch {
      setMessage('浏览器没有允许读取。没有改动任何记录。')
      return
    }
    if (!built.ok) {
      setMessage(built.error)
      return
    }
    try {
      saveBlob(downloadName(built.backup.exportedAt), JSON.stringify(built.backup, null, 2))
      setMessage('已开始下载。文件在这台设备上，预览网站读不到另一域名里的记录。')
    } catch {
      setMessage('下载没有开始。记录没有改。')
    }
  }

  function onFile(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const next = parseBackupText(String(reader.result || ''))
      if (!next.ok) {
        setParsed(null)
        setMessage(next.error)
        return
      }
      setParsed(next.parsed)
      setAllowReplace(false)
      setMessage('先看下面的条数。还没有写入。')
    }
    reader.onerror = () => {
      setParsed(null)
      setMessage('文件没有读出来。本机记录没有改。')
    }
    reader.readAsText(file)
  }

  function confirmImport() {
    if (!parsed) return
    if (mode === 'replace' && !allowReplace) {
      setMessage('覆盖要再勾一次确认。现在没有写入。')
      return
    }
    const storage = browserStorage()
    const result = applyBackup({ mode, parsed, getItem: storage.getItem, setItem: storage.setItem, removeItem: storage.removeItem })
    if (!result.ok) {
      setMessage(result.error)
      return
    }
    setUndoReady(readStorageEntry(SNAPSHOT_KEY).status === 'ok')
    setParsed(null)
    if (result.changed) {
      window.location.reload()
      return
    }
    setMessage('没有需要写入的新内容。本机记录保持原样。')
  }

  function undo() {
    const storage = browserStorage()
    const result = undoLastImport(storage.getItem, storage.setItem, storage.removeItem)
    if (!result.ok) {
      setMessage(result.error)
      return
    }
    window.location.reload()
  }

  return (
    <section className="backup-sheet" role="dialog" aria-modal="true" aria-labelledby="backup-title">
      <div className="backup-bar">
        <h2 id="backup-title">学习数据</h2>
        <button type="button" onClick={onClose}>
          关闭
        </button>
      </div>
      <div className="backup-body">
        <p className="lead">
          这里导出的是 localStorage。英语单词、日语单词、阅读进度、翻译草稿、语速、上次打开的页，以及内置刷题和语法，都在里面。不会清空记录。写入之后页面会重新打开，免得正在看的内容把刚导入的进度盖掉。个人官方资料在另一个本地数据库里，这份备份不含原卷、音频和那份进度。
        </p>
        <p className="meta">
          预览网址和 english-app-woad-ten.vercel.app 不是同一个网站，打不开彼此的本地记录。请在平时背单词的那个入口里导出：Safari 里打开的，就在 Safari 导出；主屏幕图标里用的，就在那个图标里导出。不要删除图标，也不要清除网站数据。
        </p>
        <p className="lead">
          联网打开时会先向云端要备份。云端有、本机没有的学习记录会补进来；同一条记录两边不一样时，保留这台设备上的。合并之后，按北京时间每天上传一次当天的备份。不靠后台定时。
        </p>
        <p className="meta">
          没有账号。恢复码就是这台设备和云备份之间的钥匙，知道恢复码的人可以读取并更新这份云备份。请只自己保存。
        </p>
        <p className="meta">{lastSyncLabel(lastSync)}</p>
        <p className="fact-label">恢复码</p>
        <p className="sync-code" aria-label="恢复码">
          {code || '还没有恢复码'}
        </p>
        <div className="sync-actions">
          <button type="button" className="ghost" onClick={copyCode} disabled={busy || !code}>
            复制恢复码
          </button>
          <label className="file-pick">
            用另一台设备的恢复码拉取
            <input
              type="text"
              value={draft}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button type="button" className="ghost" onClick={pullCode} disabled={busy}>
            拉取云备份
          </button>
          <button type="button" className="ghost" onClick={syncNow} disabled={busy}>
            {busy ? '正在同步…' : '现在同步'}
          </button>
        </div>
        {message ? (
          <p className="speech-note" role="status">
            {message}
          </p>
        ) : null}
        <button type="button" className="go" onClick={exportData}>
          下载备份
        </button>
        <label className="file-pick">
          选择备份文件
          <input type="file" accept="application/json,.json" onChange={onFile} />
        </label>
        {parsed ? (
          <div className="backup-preview">
            <p className="fact-label">文件里有</p>
            <ul>
              {describeBackup(parsed).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="choice-stack" role="radiogroup" aria-label="导入方式">
              <button type="button" aria-checked={mode === 'merge'} role="radio" onClick={() => setMode('merge')}>
                合并：本机已有的词条和作答保持不变，只补文件里多出来的
              </button>
              <button type="button" aria-checked={mode === 'replace'} role="radio" onClick={() => setMode('replace')}>
                覆盖：只替换文件里有的那几项，不删除文件里没有的记录
              </button>
            </div>
            {mode === 'replace' ? (
              <label className="check-line">
                <input type="checkbox" checked={allowReplace} onChange={(event) => setAllowReplace(event.target.checked)} />
                我确认用文件覆盖这些项，而不是只补缺失
              </label>
            ) : null}
            <button type="button" className="go" onClick={confirmImport}>
              确认写入
            </button>
          </div>
        ) : null}
        {undoReady ? (
          <button type="button" className="ghost" onClick={undo}>
            撤销刚才的导入
          </button>
        ) : null}
      </div>
    </section>
  )
}
