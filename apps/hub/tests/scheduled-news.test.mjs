// npm test -w apps/hub — scheduled announcements: hidden until their time (news.js), and the phone notification the
// proxy's timer sends then (sendScheduledNewsRun_, backend/apps-script/proxy/Code.js, run in a sandbox with Apps
// Script's services made up, so the test checks what's deployed).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { isUpcoming, manageList, scheduleMs, scheduleParts, whenLabel } from '../src/news.js'

const MIN = 60 * 1000, HOUR = 60 * MIN

// ── The hub's side ──

test('a post is hidden until its time, and an ordinary one never is', () => {
  const now = Date.now()
  assert.equal(isUpcoming({ publishAtMs: now + MIN }, now), true)
  assert.equal(isUpcoming({ publishAtMs: now }, now), false) // "Post now" on a scheduled one
  assert.equal(isUpcoming({ publishAtMs: now - MIN }, now), false)
  assert.equal(isUpcoming({}, now), false)
  assert.equal(isUpcoming(undefined, now), false)
})

test('Manage lists scheduled posts first, soonest first, only to who may edit them', () => {
  const now = Date.now()
  const list = [
    { id: 'live', authorUid: 'pat' },
    { id: 'late', authorUid: 'pat', publishAtMs: now + 2 * HOUR },
    { id: 'soon', authorUid: 'pat', publishAtMs: now + HOUR },
    { id: 'gone-out', authorUid: 'pat', publishAtMs: now - HOUR },
  ]
  const ids = me => manageList(list, me, now).map(a => a.id)
  assert.deepEqual(ids({ uid: 'pat', team: 'Sales' }), ['soon', 'late', 'live', 'gone-out'])
  assert.deepEqual(ids({ uid: 'boss', role: 'admin' }), ['soon', 'late', 'live', 'gone-out'])
  assert.deepEqual(ids({ uid: 'hr', hr: true }), ['soon', 'late', 'live', 'gone-out'])
  assert.deepEqual(ids({ uid: 'zed', team: 'Sales' }), ['live', 'gone-out'])
})

test('the day and time inputs become a moment and back, and read naturally', () => {
  const ms = scheduleMs('2026-12-24', '15:30')
  assert.equal(ms, new Date(2026, 11, 24, 15, 30).getTime())
  assert.deepEqual(scheduleParts(ms), { date: '2026-12-24', time: '15:30' })
  assert.equal(whenLabel(ms), 'Thu 24 Dec, 3:30 pm')
  assert.equal(whenLabel(scheduleMs('2026-12-25', '00:05')), 'Fri 25 Dec, 12:05 am')
  assert.equal(scheduleMs('', '15:30'), null)
  assert.equal(scheduleMs('2026-12-24', ''), null)
})

// ── The proxy's side ──

const code = readFileSync(new URL('../../../backend/apps-script/proxy/Code.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const grab = (name) => {
  const i = code.indexOf('function ' + name + '(')
  assert.ok(i >= 0, name + ' not found')
  return code.slice(i, code.indexOf('\n}\n', i) + 3)
}
const value = v => (typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: v })
const doc = (id, fields) => ({ document: {
  name: `projects/p/databases/(default)/documents/announcements/${id}`, updateTime: '2026-12-24T02:30:00.000000Z',
  fields: Object.fromEntries(Object.entries({ title: 'Merry Christmas', category: 'Announcements', body: 'See you next year', author: 'Pat Smith', authorUid: 'pat', ...fields }).map(([k, v]) => [k, value(v)])),
} })

function sandbox({ rows, mark = () => [200, ''], users }) {
  const pushed = [], marked = [], events = []
  const ctx = vm.createContext({
    Date, JSON, Math, Object, Number, String, Array, Error, encodeURIComponent,
    HUB_URL: 'https://example.test/',
    Logger: { log() {} },
    hubAccessToken_: () => 'tok',
    fsAuth_: () => ({}),
    fsBase_: () => 'https://fs.test/documents/',
    trackJob_: (id, fn) => fn(),
    loadAskUsers_: users || (() => [
      { uid: 'pat', name: 'Pat Smith', pending: false, tokens: ['t-pat'] },
      { uid: 'zed', name: 'Zed', pending: false, tokens: ['t-zed'] },
      { uid: 'nophone', name: 'No Phone', pending: false, tokens: [] },
      { uid: 'new', name: 'Not Here Yet', pending: true, tokens: ['t-new'] },
    ]),
    sendHubPush_: (tokens, title, body, url) => { events.push('push'); pushed.push({ to: tokens.join(), title, body, url }); return tokens.map(() => ({ ok: true })) },
    UrlFetchApp: { fetch: (url, o) => {
      if (url.endsWith('documents:runQuery')) return { getResponseCode: () => 200, getContentText: () => JSON.stringify(rows) }
      events.push('mark'); marked.push(url)
      const [status, text] = mark(url, o)
      return { getResponseCode: () => status, getContentText: () => text }
    } },
  })
  vm.runInContext(['fsPlain_', 'fsFields_', 'newsMessage_', 'pushNews_', 'scheduledNewsDue_', 'sendScheduledNews', 'sendScheduledNewsRun_'].map(grab).join('\n'), ctx)
  return { ctx, pushed, marked, events }
}

test('its time has come: everyone with a phone but the author is told once, marked before it is sent', () => {
  const { ctx, pushed, marked, events } = sandbox({ rows: [doc('xmas01', { notifyTeam: true, publishAtMs: Date.now() - 2 * MIN })] })
  ctx.sendScheduledNews()
  assert.deepEqual(pushed.map(p => p.to), ['t-zed'])
  assert.equal(pushed[0].title, '📣 Merry Christmas')
  assert.equal(pushed[0].body, 'Pat: See you next year')
  assert.equal(pushed[0].url, 'https://example.test/#/news/xmas01')
  assert.deepEqual(events, ['mark', 'push'])
  assert.match(marked[0], /announcements\/xmas01\?updateMask\.fieldPaths=notifiedAtMs&currentDocument\.updateTime=2026-12-24T02/)
})

test('nothing goes for one still to come, already told, not ticked, deleted, or hours past its time', () => {
  const { ctx } = sandbox({ rows: [] })
  const now = Date.now()
  const post = { notifyTeam: true, publishAtMs: now - MIN }
  assert.equal(ctx.scheduledNewsDue_(post, now), true)
  assert.equal(ctx.scheduledNewsDue_({ ...post, publishAtMs: now + MIN }, now), false)
  assert.equal(ctx.scheduledNewsDue_({ ...post, notifiedAtMs: now - 1000 }, now), false)
  assert.equal(ctx.scheduledNewsDue_({ ...post, notifyTeam: false }, now), false)
  assert.equal(ctx.scheduledNewsDue_({ ...post, deleted: true }, now), false)
  assert.equal(ctx.scheduledNewsDue_({ ...post, publishAtMs: now - 7 * HOUR }, now), false)
  assert.equal(ctx.scheduledNewsDue_({ notifyTeam: true }, now), false) // an ordinary post
})

test('changed since it was read: not sent, left for the next run; a real refusal fails the job', () => {
  const rows = [doc('xmas01', { notifyTeam: true, publishAtMs: Date.now() - MIN })]
  const changed = sandbox({ rows, mark: () => [400, '{"error":{"status":"FAILED_PRECONDITION"}}'] })
  changed.ctx.sendScheduledNews()
  assert.equal(changed.pushed.length, 0)
  const refused = sandbox({ rows, mark: () => [403, '{}'] })
  assert.throws(() => refused.ctx.sendScheduledNews(), /Could not mark 1/)
  assert.equal(refused.pushed.length, 0)
})

test('the people list can’t be read: nothing is marked, so the next run tries again', () => {
  const s = sandbox({ rows: [doc('xmas01', { notifyTeam: true, publishAtMs: Date.now() - MIN })], users: () => { throw new Error('refused') } })
  assert.throws(() => s.ctx.sendScheduledNews(), /refused/)
  assert.equal(s.marked.length, 0)
})
