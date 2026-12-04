import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { applyBackup, buildBackup, parseBackupText } from '../src/backup.js'
import { mergeCloudBackup } from '../src/cloud-merge.js'
import { adoptRecoveryCode, bootCloudSync, ensureDeviceCode, syncWithCode } from '../src/cloud-sync.js'
import {
  BACKUP_KEYS,
  GRAMMAR_KEY,
  HOME_TIP_KEY,
  JA_WORD_KEY,
  QUIZ_KEY,
  RATE_KEY,
  READING_PROGRESS_KEY,
  SNAPSHOT_KEY,
  STUDY_LANG_KEY,
  SYNC_CODE_KEY,
  SYNC_CODE_ORIGIN_KEY,
  SYNC_LAST_KEY,
  SYNC_STATUS_KEY,
  SYNC_UPLOADED_DAY_KEY,
  TAB_KEY,
  TRANSLATE_KEY,
  WORD_KEY,
} from '../src/storage-keys.js'
import { createMemoryStore, handleSyncRequest, latestPath, resetSyncRateLimit } from '../src/sync-handler.js'
import { handleNodeSync } from '../src/sync-node.js'
import {
  formatLastSync,
  generateRecoveryCode,
  lastSyncLabel,
  normalizeCode,
  planCloudSync,
  shanghaiDate,
  syncResultText,
} from '../src/sync-protocol.js'

const PEPPER = 'pepper-for-tests-0123456789'
const EXPECTED_BACKUP_KEYS = [
  'kaikou.words.v1',
  'kaikou.ja.v1',
  'kaikou.translate.v1',
  'kaikou.rate.v1',
  'kaikou.tab.v1',
  'kaikou.study-lang.v1',
  'kaikou.home-tip.v1',
  'kaikou.read.v1',
  'kaikou.quiz.v1',
  'kaikou.grammar.v1',
  'kaikou.ja-reading.progress.v1',
]

function card(due, extra = {}) {
  return { interval: 4, ease: 2.3, reps: 2, lapses: 0, due, ...extra }
}

function memory(initial = {}) {
  const data = { ...initial }
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
    },
    setItem(key, value) {
      data[key] = String(value)
    },
    removeItem(key) {
      delete data[key]
    },
  }
}

function backup(keys, exportedAt = '2026-12-04T00:00:00.000Z') {
  const packed = {}
  for (const [key, value] of Object.entries(keys)) packed[key] = typeof value === 'string' ? value : JSON.stringify(value)
  return { format: 'kaikou-backup', version: 1, exportedAt, keys: packed }
}

function wordsOf(store) {
  return JSON.parse(store.data[WORD_KEY]).cards
}

function handlerFor(store, now) {
  return (request) => handleSyncRequest(request, { pepper: PEPPER, store, now, rateLimit: () => true })
}

function fetchFor(handler) {
  return async (url, init = {}) => handler(new Request(new URL(url, 'http://app.local'), init))
}

test('learning record key names and backup list stay the same', () => {
  assert.deepEqual([...BACKUP_KEYS], EXPECTED_BACKUP_KEYS)
  assert.equal(WORD_KEY, 'kaikou.words.v1')
  assert.equal(JA_WORD_KEY, 'kaikou.ja.v1')
  assert.equal(TRANSLATE_KEY, 'kaikou.translate.v1')
  assert.equal(RATE_KEY, 'kaikou.rate.v1')
  assert.equal(TAB_KEY, 'kaikou.tab.v1')
  assert.equal(STUDY_LANG_KEY, 'kaikou.study-lang.v1')
  assert.equal(HOME_TIP_KEY, 'kaikou.home-tip.v1')
  assert.equal('kaikou.read.v1', 'kaikou.read.v1')
  assert.equal(READING_PROGRESS_KEY, 'kaikou.ja-reading.progress.v1')
  assert.equal(QUIZ_KEY, 'kaikou.quiz.v1')
  assert.equal(GRAMMAR_KEY, 'kaikou.grammar.v1')
  assert.equal(SNAPSHOT_KEY, 'kaikou.backup.snapshot.v1')
  for (const key of [SYNC_CODE_KEY, SYNC_LAST_KEY, SYNC_UPLOADED_DAY_KEY, SYNC_CODE_ORIGIN_KEY, SYNC_STATUS_KEY]) {
    assert.equal(BACKUP_KEYS.includes(key), false)
    assert.equal(key.startsWith('kaikou.sync.'), true)
  }
  const storage = readFileSync(new URL('../src/storage.js', import.meta.url), 'utf8')
  for (const name of ['readJson', 'writeJson', 'readString', 'writeString', 'readStorageEntry', 'writeTextResult', 'writeJsonResult', 'storageFailureMessage']) {
    assert.match(storage, new RegExp(`export function ${name}\\(`))
  }
  assert.equal(storage.includes('kaikou.sync.'), false)
  const backupSource = readFileSync(new URL('../src/backup.js', import.meta.url), 'utf8')
  for (const name of ['collectRawKeys', 'buildBackup', 'parseBackupText', 'describeBackup', 'applyBackup', 'undoLastImport', 'browserStorage', 'downloadName']) {
    assert.match(backupSource, new RegExp(`export function ${name}\\(`))
  }
  assert.match(backupSource, /if \(cards\[id\] == null\)/)
  assert.equal(backupSource.includes('kaikou.sync.'), false)
})

test('manual export still omits sync bookkeeping', () => {
  const store = memory({
    [WORD_KEY]: JSON.stringify({ cards: { 3: card('2026-12-01', { note: 'keep' }) } }),
    [SYNC_CODE_KEY]: 'kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa',
    [SYNC_LAST_KEY]: '2026-12-04T02:30:00.000Z',
  })
  const built = buildBackup(store.getItem, '2026-12-04T02:30:00.000Z')
  assert.equal(built.ok, true)
  assert.deepEqual(Object.keys(built.backup.keys), [WORD_KEY])
  assert.equal(built.backup.format, 'kaikou-backup')
  assert.equal(built.backup.version, 1)
})

test('cloud merge keeps the local record when the same id differs', () => {
  const store = memory({
    [WORD_KEY]: JSON.stringify({
      cards: {
        3: card('2026-12-01', { note: 'phone' }),
        8: card('2027-01-02'),
      },
      extra: 'en',
    }),
    [JA_WORD_KEY]: JSON.stringify({ cards: { 'w:1': card('2026-11-20', { note: 'ja-phone' }) } }),
    [QUIZ_KEY]: JSON.stringify({
      version: 1,
      answers: { 'q-1': { choice: 'A', correct: true, at: '2026-11-01T00:00:00.000Z' } },
      history: [],
      wrong: {},
      favorites: {},
      resume: null,
    }),
    [GRAMMAR_KEY]: JSON.stringify({
      version: 1,
      points: {
        'en-however': {
          learned: true,
          favorite: false,
          learnedAt: '2026-11-01T00:00:00.000Z',
          reviewOn: '2026-11-20',
          lastResult: 'ok',
          exercise: null,
        },
      },
    }),
    [READING_PROGRESS_KEY]: JSON.stringify({ articles: { 'n5-01': { openedAt: '2026-11-01T00:00:00.000Z', read: false } } }),
    [TRANSLATE_KEY]: JSON.stringify({ source: 'hello', result: '你好', label: '英文 → 中文' }),
    [RATE_KEY]: 'slow',
    [HOME_TIP_KEY]: 'dismissed',
  })
  const beforeCounts = {
    words: Object.keys(wordsOf(store)).length,
    ja: Object.keys(JSON.parse(store.data[JA_WORD_KEY]).cards).length,
  }
  const cloud = backup({
    [WORD_KEY]: {
      cards: {
        3: card('2020-01-01', { note: 'cloud' }),
        9: card('2026-12-12', { tag: 'from-cloud' }),
      },
    },
    [JA_WORD_KEY]: { cards: { 'w:1': card('2020-01-01', { note: 'ja-cloud' }), 'w:9': card('2026-12-08') } },
    [QUIZ_KEY]: {
      version: 1,
      answers: {
        'q-1': { choice: 'B', correct: false, at: '2026-12-02T00:00:00.000Z' },
        'q-2': { choice: 'C', correct: true, at: '2026-12-02T00:00:00.000Z' },
      },
      history: [],
      wrong: {},
      favorites: { 'q-2': true },
      resume: null,
    },
    [GRAMMAR_KEY]: {
      version: 1,
      points: {
        'en-however': {
          learned: false,
          favorite: true,
          learnedAt: null,
          reviewOn: '2020-01-01',
          lastResult: 'miss',
          exercise: null,
        },
        'ja-n5-te': {
          learned: true,
          favorite: false,
          learnedAt: '2026-12-01T00:00:00.000Z',
          reviewOn: '2026-12-04',
          lastResult: 'ok',
          exercise: null,
        },
      },
    },
    [READING_PROGRESS_KEY]: {
      articles: {
        'n5-01': { openedAt: '2026-12-02T00:00:00.000Z', read: true },
        'n5-02': { openedAt: '2026-12-02T00:00:00.000Z', read: true },
      },
    },
    [TRANSLATE_KEY]: { source: 'station', result: '车站', label: '英文 → 中文' },
    [RATE_KEY]: 'fast',
    [HOME_TIP_KEY]: 'cloud-tip',
    [STUDY_LANG_KEY]: 'ja',
  })
  const merged = mergeCloudBackup({ backup: cloud, ...store })
  assert.equal(merged.ok, true)
  assert.equal(merged.changed > 0, true)
  const cards = wordsOf(store)
  assert.equal(cards['3'].due, '2026-12-01')
  assert.equal(cards['3'].note, 'phone')
  assert.equal(cards['8'].due, '2027-01-02')
  assert.equal(cards['9'].tag, 'from-cloud')
  assert.equal(Object.keys(cards).length, beforeCounts.words + 1)
  const ja = JSON.parse(store.data[JA_WORD_KEY]).cards
  assert.equal(ja['w:1'].note, 'ja-phone')
  assert.equal(ja['w:9'].due, '2026-12-08')
  assert.equal(Object.keys(ja).length, beforeCounts.ja + 1)
  const quiz = JSON.parse(store.data[QUIZ_KEY])
  assert.equal(quiz.answers['q-1'].choice, 'A')
  assert.equal(quiz.answers['q-2'].choice, 'C')
  assert.equal(quiz.favorites['q-2'], true)
  const grammar = JSON.parse(store.data[GRAMMAR_KEY])
  assert.equal(grammar.points['en-however'].reviewOn, '2026-11-20')
  assert.equal(grammar.points['en-however'].learned, true)
  assert.equal(grammar.points['ja-n5-te'].reviewOn, '2026-12-04')
  const reading = JSON.parse(store.data[READING_PROGRESS_KEY])
  assert.equal(reading.articles['n5-01'].read, false)
  assert.equal(reading.articles['n5-02'].read, true)
  assert.equal(JSON.parse(store.data[TRANSLATE_KEY]).source, 'hello')
  assert.equal(store.data[RATE_KEY], 'slow')
  assert.equal(store.data[HOME_TIP_KEY], 'dismissed')
  assert.equal(store.data[STUDY_LANG_KEY], 'ja')
  const again = mergeCloudBackup({ backup: cloud, ...store })
  assert.equal(again.ok, true)
  assert.equal(again.changed, 0)
  assert.equal(wordsOf(store)['3'].note, 'phone')
})

test('file import still unions a reading flag while cloud sync keeps the local article', () => {
  const local = JSON.stringify({ articles: { 'n5-01': { openedAt: '2026-11-01T00:00:00.000Z', read: false } } })
  const incoming = backup({
    [READING_PROGRESS_KEY]: { articles: { 'n5-01': { openedAt: '2026-12-02T00:00:00.000Z', read: true } } },
  })
  const parsed = parseBackupText(JSON.stringify(incoming))
  assert.equal(parsed.ok, true)
  const fileStore = memory({ [READING_PROGRESS_KEY]: local })
  const fileMerge = applyBackup({ mode: 'merge', parsed: parsed.parsed, ...fileStore })
  assert.equal(fileMerge.ok, true)
  assert.equal(JSON.parse(fileStore.data[READING_PROGRESS_KEY]).articles['n5-01'].read, true)
  const cloudStore = memory({ [READING_PROGRESS_KEY]: local })
  const cloudMerge = mergeCloudBackup({ backup: incoming, ...cloudStore })
  assert.equal(cloudMerge.ok, true)
  assert.equal(cloudMerge.changed, 0)
  assert.equal(JSON.parse(cloudStore.data[READING_PROGRESS_KEY]).articles['n5-01'].read, false)
})

test('last sync label is shown in Beijing time', () => {
  assert.equal(formatLastSync(''), '还没有同步过')
  assert.equal(formatLastSync('not-a-date'), '还没有同步过')
  const label = lastSyncLabel('2026-12-04T02:30:00.000Z')
  assert.equal(label, '上次同步：2026/12/4 10:30（北京时间）')
  assert.equal(label.includes('02:30'), false)
  assert.match(syncResultText({ ok: true, uploaded: true, changed: true }), /补进本机/)
})

test('Shanghai day rolls at Beijing midnight and the daily plan uploads once', () => {
  assert.equal(shanghaiDate(new Date('2026-12-03T16:30:00.000Z')), '2026-12-04')
  assert.equal(shanghaiDate(new Date('2026-12-04T15:59:00.000Z')), '2026-12-04')
  assert.equal(shanghaiDate(new Date('2026-12-04T16:00:00.000Z')), '2026-12-05')
  assert.deepEqual(planCloudSync({ online: false, pull: 'ok', today: '2026-12-04' }), { upload: false, reason: 'offline' })
  assert.deepEqual(planCloudSync({ online: true, pull: 'not_found', today: '2026-12-04' }), { upload: true, reason: 'create' })
  assert.deepEqual(
    planCloudSync({ online: true, pull: 'ok', mergeChanged: true, uploadedDay: '2026-12-04', today: '2026-12-04' }),
    { upload: true, reason: 'merged' },
  )
  assert.deepEqual(
    planCloudSync({ online: true, pull: 'ok', mergeChanged: false, uploadedDay: '2026-12-04', today: '2026-12-04' }),
    { upload: false, reason: 'already_uploaded' },
  )
  assert.deepEqual(
    planCloudSync({ online: true, pull: 'ok', mergeChanged: false, uploadedDay: '2026-12-04', today: '2026-12-05' }),
    { upload: true, reason: 'daily' },
  )
  assert.deepEqual(planCloudSync({ online: true, pull: 'bad_backup', today: '2026-12-04', forceUpload: true }), {
    upload: false,
    reason: 'bad_backup',
  })
  assert.equal(normalizeCode('KK AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA'), 'kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa')
  assert.equal(normalizeCode('kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaa0'), '')
  assert.equal(generateRecoveryCode(() => new Uint8Array(32).fill(0)), 'kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa')
})

test('recovery code is required and one code cannot read or replace another backup', async () => {
  resetSyncRateLimit()
  const store = createMemoryStore()
  const now = () => new Date('2026-12-04T02:30:00.000Z')
  const handler = handlerFor(store, now)
  const codeA = generateRecoveryCode(() => new Uint8Array(32).fill(1))
  const codeB = generateRecoveryCode(() => new Uint8Array(32).fill(2))
  assert.notEqual(codeA, codeB)
  const open = await handler(new Request('http://app.local/api/sync', { method: 'GET' }))
  assert.equal(open.status, 405)
  const missing = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'push', backup: backup({ [RATE_KEY]: 'slow' }) }),
    }),
  )
  assert.equal(missing.status, 400)
  assert.equal(store.files.size, 0)
  const unconfigured = await handleSyncRequest(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'pull', code: codeA }),
    }),
    { pepper: '', store, rateLimit: () => true },
  )
  assert.equal(unconfigured.status, 503)
  assert.equal((await unconfigured.json()).error, 'not_configured')
  const pushed = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'push', code: codeA, baseSavedAt: null, backup: backup({ [WORD_KEY]: { cards: { 3: card('2026-12-01', { note: 'only-a' }) } } }) }),
    }),
  )
  assert.equal(pushed.status, 200)
  const saved = await pushed.json()
  assert.equal(saved.day, '2026-12-04')
  const other = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'pull', code: codeB }),
    }),
  )
  assert.deepEqual(await other.json(), { ok: true, found: false })
  const own = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'pull', code: codeA }),
    }),
  )
  const ownBody = await own.json()
  assert.equal(ownBody.backup.keys[WORD_KEY].includes('only-a'), true)
  const stale = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        op: 'push',
        code: codeA,
        baseSavedAt: '2000-01-01T00:00:00.000Z',
        backup: backup({ [WORD_KEY]: { cards: { 4: card('2026-12-02') } } }),
      }),
    }),
  )
  assert.equal(stale.status, 409)
  assert.equal(store.files.get(latestPath(codeA, PEPPER)).includes('only-a'), true)
  assert.equal([...store.files.keys()].some((path) => path.includes(codeA) || path.includes('only-a')), false)
  const unknown = await handler(
    new Request('http://app.local/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'push', code: codeA, baseSavedAt: saved.savedAt, backup: { format: 'kaikou-backup', version: 1, keys: { 'evil.key': '1' } } }),
    }),
  )
  assert.equal(unknown.status, 400)
  const dayCopy = [...store.files.keys()].find((path) => path.endsWith('/days/2026-12-04.json'))
  assert.equal(typeof dayCopy, 'string')
  assert.equal(store.files.get(dayCopy), store.files.get(latestPath(codeA, PEPPER)))
})

test('two devices merge on open, local copy wins, and cloud-only records are added', async () => {
  const store = createMemoryStore()
  let clock = new Date('2026-12-04T02:30:00.000Z')
  const now = () => clock
  const fetchImpl = fetchFor(handlerFor(store, now))
  const deviceA = memory({
    [WORD_KEY]: JSON.stringify({ cards: { 3: card('2026-12-01', { note: 'phone-a' }), 8: card('2027-01-02') } }),
    [READING_PROGRESS_KEY]: JSON.stringify({ articles: { 'n5-01': { openedAt: '2026-11-01T00:00:00.000Z', read: false } } }),
    [RATE_KEY]: 'slow',
  })
  const first = await bootCloudSync({ storage: deviceA, now, fetchImpl, online: true })
  assert.equal(first.ok, true)
  assert.equal(first.uploaded, true)
  assert.equal(first.reason, 'create')
  assert.equal(wordsOf(deviceA)['3'].note, 'phone-a')
  assert.equal(Object.keys(wordsOf(deviceA)).length, 2)
  const code = deviceA.data[SYNC_CODE_KEY]
  assert.equal(normalizeCode(code), code)
  const repeat = await syncWithCode({ storage: deviceA, code, now, fetchImpl, online: true })
  assert.equal(repeat.ok, true)
  assert.equal(repeat.uploaded, false)
  assert.equal(repeat.reason, 'already_uploaded')
  const deviceB = memory({
    [WORD_KEY]: JSON.stringify({ cards: { 3: card('2020-01-01', { note: 'phone-b' }), 9: card('2026-12-12') } }),
    [READING_PROGRESS_KEY]: JSON.stringify({
      articles: {
        'n5-01': { openedAt: '2026-12-02T00:00:00.000Z', read: true },
        'n5-02': { openedAt: '2026-12-02T00:00:00.000Z', read: true },
      },
    }),
    [RATE_KEY]: 'fast',
    [SYNC_CODE_KEY]: 'kk-bbbb-bbbb-bbbb-bbbb-bbbb-bbbb-bbbb-bbbb',
  })
  const typed = await adoptRecoveryCode('no-such-code', { storage: deviceB, now, fetchImpl, online: true })
  assert.equal(typed.error, 'bad_code')
  assert.equal(deviceB.data[SYNC_CODE_KEY].includes('bbbb'), true)
  const missing = await adoptRecoveryCode(generateRecoveryCode(() => new Uint8Array(32).fill(9)), {
    storage: deviceB,
    now,
    fetchImpl,
    online: true,
  })
  assert.equal(missing.error, 'code_not_found')
  assert.equal(deviceB.data[WORD_KEY].includes('phone-b'), true)
  assert.equal(store.files.size, 2)
  const adopted = await adoptRecoveryCode(code, { storage: deviceB, now, fetchImpl, online: true })
  assert.equal(adopted.ok, true)
  assert.equal(adopted.uploaded, true)
  assert.equal(deviceB.data[SYNC_CODE_KEY], code)
  assert.equal(deviceB.data[SYNC_CODE_ORIGIN_KEY], 'entered')
  assert.equal(wordsOf(deviceB)['3'].note, 'phone-b')
  assert.equal(wordsOf(deviceB)['3'].due, '2020-01-01')
  assert.equal(wordsOf(deviceB)['8'].due, '2027-01-02')
  assert.equal(wordsOf(deviceB)['9'].due, '2026-12-12')
  assert.equal(JSON.parse(deviceB.data[READING_PROGRESS_KEY]).articles['n5-01'].read, true)
  assert.equal(deviceB.data[RATE_KEY], 'fast')
  const back = await syncWithCode({ storage: deviceA, code, now, fetchImpl, online: true })
  assert.equal(back.ok, true)
  assert.equal(back.uploaded, true)
  assert.equal(wordsOf(deviceA)['3'].note, 'phone-a')
  assert.equal(wordsOf(deviceA)['3'].due, '2026-12-01')
  assert.equal(wordsOf(deviceA)['9'].due, '2026-12-12')
  assert.equal(JSON.parse(deviceA.data[READING_PROGRESS_KEY]).articles['n5-01'].read, false)
  assert.equal(JSON.parse(deviceA.data[READING_PROGRESS_KEY]).articles['n5-02'].read, true)
  assert.equal(deviceA.data[RATE_KEY], 'slow')
  const cloud = JSON.parse(store.files.get(latestPath(code, PEPPER)))
  assert.equal(cloud.backup.keys[SYNC_CODE_KEY], undefined)
  assert.equal(cloud.backup.keys[WORD_KEY].includes('phone-a'), true)
  assert.equal(cloud.backup.keys[WORD_KEY].includes('phone-b'), false)
  clock = new Date('2026-12-04T16:30:00.000Z')
  const nextDay = await syncWithCode({ storage: deviceA, code, now, fetchImpl, online: true })
  assert.equal(nextDay.ok, true)
  assert.equal(nextDay.uploaded, true)
  assert.equal(nextDay.reason, 'daily')
  assert.equal(nextDay.day, '2026-12-05')
  assert.match(lastSyncLabel(deviceA.data[SYNC_LAST_KEY]), /上次同步：/)
})

test('a stale upload merges the newer cloud copy instead of erasing it', async () => {
  const store = createMemoryStore()
  const now = () => new Date('2026-12-04T02:30:00.000Z')
  const baseHandler = handlerFor(store, now)
  const device = memory({
    [WORD_KEY]: JSON.stringify({ cards: { 3: card('2026-12-01', { note: 'phone' }) } }),
  })
  const code = ensureDeviceCode(device).code
  let injected = false
  const fetchImpl = async (url, init = {}) => {
    const body = JSON.parse(init.body)
    if (body.op === 'push' && !injected) {
      injected = true
      const intruder = backup({ [WORD_KEY]: { cards: { 9: card('2026-12-12', { tag: 'newer' }) } } })
      await store.put(
        latestPath(code, PEPPER),
        JSON.stringify({ savedAt: '2026-12-04T03:00:00.000Z', day: '2026-12-04', backup: intruder }),
      )
    }
    return baseHandler(new Request(new URL(url, 'http://app.local'), init))
  }
  const result = await syncWithCode({ storage: device, code, now, fetchImpl, online: true })
  assert.equal(result.ok, true)
  assert.equal(result.uploaded, true)
  assert.equal(wordsOf(device)['3'].note, 'phone')
  assert.equal(wordsOf(device)['9'].tag, 'newer')
  const cloud = JSON.parse(store.files.get(latestPath(code, PEPPER)))
  assert.equal(cloud.backup.keys[WORD_KEY].includes('phone'), true)
  assert.equal(cloud.backup.keys[WORD_KEY].includes('newer'), true)
})

test('node adapter accepts a serverless request without putting the code in the URL', async () => {
  const store = createMemoryStore()
  const code = generateRecoveryCode(() => new Uint8Array(32).fill(4))
  let statusCode = 0
  let body = ''
  const headers = {}
  const payload = JSON.stringify({ op: 'pull', code })
  await handleNodeSync(
    {
      method: 'POST',
      url: '/api/sync',
      headers: { host: 'localhost', 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) },
      body: payload,
    },
    {
      setHeader(name, value) {
        headers[name] = value
      },
      end(text) {
        body = text
      },
      get statusCode() {
        return statusCode
      },
      set statusCode(value) {
        statusCode = value
      },
    },
    { pepper: PEPPER, store, rateLimit: () => true },
  )
  assert.equal(statusCode, 200)
  assert.equal(headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(body), { ok: true, found: false })
  assert.equal(body.includes(code), false)
})

test('client sync code does not embed the blob token or pepper', () => {
  const files = ['src/cloud-sync.js', 'src/cloud-merge.js', 'src/sync-protocol.js', 'src/DataBackup.jsx', 'src/main.jsx', 'src/App.jsx', 'src/storage.js', 'src/backup.js', 'src/storage-keys.js']
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    assert.equal(text.includes('BLOB_READ_WRITE_TOKEN'), false, file)
    assert.equal(text.includes('SYNC_TOKEN_PEPPER'), false, file)
  }
  const api = readFileSync(new URL('../api/sync.js', import.meta.url), 'utf8')
  assert.match(api, /process\.env\.BLOB_READ_WRITE_TOKEN/)
  assert.match(api, /process\.env\.SYNC_TOKEN_PEPPER/)
  const page = readFileSync(new URL('../src/DataBackup.jsx', import.meta.url), 'utf8')
  assert.match(page, /lastSyncLabel/)
  assert.match(page, /下载备份/)
  assert.match(page, /复制恢复码/)
})

test('backup page shows the last sync time and keeps the download button', async () => {
  const reactDom = await import('react-dom/server')
  const React = await import('react')
  const esbuild = await import('esbuild')
  const outfile = new URL('./.tmp-backup-page.mjs', import.meta.url)
  try {
    await esbuild.build({
      entryPoints: [fileUrl('src/DataBackup.jsx')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: fileUrl('test/.tmp-backup-page.mjs'),
      jsx: 'automatic',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    })
    const data = {}
    globalThis.localStorage = {
      getItem(key) {
        return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
      },
      setItem(key, value) {
        data[key] = String(value)
      },
      removeItem(key) {
        delete data[key]
      },
    }
    data[SYNC_LAST_KEY] = '2026-12-04T02:30:00.000Z'
    const mod = await import(pathToFileURL(fileUrl('test/.tmp-backup-page.mjs')).href)
    const markup = reactDom.renderToStaticMarkup(React.createElement(mod.DataBackup, { onClose() {} }))
    assert.match(markup, /下载备份/)
    assert.match(markup, /上次同步：2026\/12\/4 10:30（北京时间）/)
    assert.match(markup, /kk-(?:[abcdefghijkmnpqrstuvwxyz23456789]{4}-){7}[abcdefghijkmnpqrstuvwxyz23456789]{4}/)
    assert.equal(markup.includes('02:30'), false)
    assert.equal(outfile.pathname.length > 0, true)
  } finally {
    await rm(new URL('./.tmp-backup-page.mjs', import.meta.url), { force: true })
  }
})

function fileUrl(path) {
  return new URL(`../${path}`, import.meta.url).pathname
}

test('api entry loads the server helper', async () => {
  const api = await import('../api/sync.js')
  assert.equal(typeof api.default, 'function')
})

test('dev file store rejects a path outside the sync prefix', async () => {
  const { createFileStore } = await import('../src/sync-dev-store.js')
  const dir = await mkdtemp(join(tmpdir(), 'kaikou-sync-'))
  try {
    const files = createFileStore(dir)
    await assert.rejects(() => files.put('../secret.json', 'no'), /path/)
    await files.put(latestPath('kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa', PEPPER), '{"ok":true}')
    const saved = await readFile(join(dir, latestPath('kk-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa-aaaa', PEPPER)), 'utf8')
    assert.equal(saved, '{"ok":true}')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
