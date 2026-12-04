export const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
export const CODE_BODY_LENGTH = 32

const SHANGHAI = 'Asia/Shanghai'

export function shanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHANGHAI,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const pick = (type) => parts.find((part) => part.type === type)?.value || ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

export function formatLastSync(iso) {
  if (!iso) return '还没有同步过'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '还没有同步过'
  const formatted = new Intl.DateTimeFormat('zh-CN', {
    timeZone: SHANGHAI,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date)
  return `${formatted}（北京时间）`
}

export function lastSyncLabel(iso) {
  return `上次同步：${formatLastSync(iso)}`
}

export function syncStatusText(code) {
  switch (code) {
    case 'not_configured':
      return '云同步还没配好。本机记录都在，下载备份也可以用。'
    case 'bad_backup':
      return '云端备份读不出来。本机记录没有被覆盖。'
    case 'pull_failed':
      return '没有连上云端。本机记录没有改。'
    case 'push_failed':
      return '本机合并结果还在，但这次没有上传成功。'
    case 'store':
      return '云端没有保存成功。本机记录还在。'
    case 'busy':
      return '同步太频繁，请稍后再试。本机记录还在。'
    case 'aborted':
      return '同步超时。本机已有的记录还在。'
    case 'bad_code':
      return '这个恢复码格式不对。本机记录没有改。'
    case 'code_not_found':
      return '没有找到这个恢复码的云备份。本机记录没有改，也没有上传。'
    case 'blocked':
      return '浏览器没有允许保存。已经在本机的记录还在。'
    case 'conflict':
      return '云端刚被另一台设备更新，这次没有上传完成。请再同步一次。'
    case 'offline':
      return '现在离线。本机记录还在，联网后再同步。'
    case 'method':
    case 'type':
    case 'bad_json':
    case 'bad_op':
    case 'too_large':
      return '云端没有接受这次同步。本机记录还在。'
    default:
      return ''
  }
}

export function syncResultText(result) {
  if (!result) return '同步没有完成。本机记录还在。'
  if (result.ok && result.uploaded && result.changed) return '已把云端多出来的记录补进本机，并上传了合并后的备份。'
  if (result.ok && result.uploaded && result.reason === 'create') return '已上传今天的云备份。'
  if (result.ok && result.uploaded) return '已上传今天的云备份。同一条记录以本机为准。'
  if (result.ok && !result.uploaded) return '已核对云端。同一条记录以本机为准。'
  return syncStatusText(result.error) || '同步没有完成。本机记录还在。'
}

export function normalizeCode(value) {
  const compact = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/-/g, '')
  if (!compact.startsWith('kk')) return ''
  const body = compact.slice(2)
  if (body.length !== CODE_BODY_LENGTH) return ''
  for (const ch of body) {
    if (!CODE_ALPHABET.includes(ch)) return ''
  }
  return `kk-${body.match(/.{4}/g).join('-')}`
}

function defaultRandom(size) {
  const bytes = new Uint8Array(size)
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

export function generateRecoveryCode(random = defaultRandom) {
  const bytes = random(CODE_BODY_LENGTH)
  if (!bytes || bytes.length < CODE_BODY_LENGTH) throw new Error('short random')
  let body = ''
  for (let i = 0; i < CODE_BODY_LENGTH; i += 1) body += CODE_ALPHABET[bytes[i] & 31]
  return `kk-${body.match(/.{4}/g).join('-')}`
}

export function planCloudSync({ online, pull, mergeChanged = false, uploadedDay = '', today, forceUpload = false }) {
  if (!online) return { upload: false, reason: 'offline' }
  if (pull === 'not_configured') return { upload: false, reason: 'not_configured' }
  if (pull === 'bad_backup') return { upload: false, reason: 'bad_backup' }
  if (pull === 'error') return { upload: false, reason: 'pull_failed' }
  if (pull === 'not_found') return { upload: true, reason: 'create' }
  if (pull !== 'ok') return { upload: false, reason: 'pull_failed' }
  if (mergeChanged) return { upload: true, reason: 'merged' }
  if (forceUpload) return { upload: true, reason: 'manual' }
  if (uploadedDay !== today) return { upload: true, reason: 'daily' }
  return { upload: false, reason: 'already_uploaded' }
}
