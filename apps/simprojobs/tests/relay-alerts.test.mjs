// The morning alert for Simpro jobs left a month in Pending or In progress (backend/apps-script/proxy/Code.js, loaded as it is, with Simpro,
// Firestore and the push service stood in for): what it writes down, who it tells, and when it stays quiet.
// Run: cd apps/simprojobs && npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../../backend/apps-script/proxy/Code.js', import.meta.url), 'utf8')
const DAY = 86400000
const NOW = Date.parse('2026-12-14T00:00:00Z')
const ago = (days) => NOW - days * DAY
const J = JSON.stringify

function load(extra = {}) {
  const sandbox = vm.createContext({
    console, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'test-key' }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    UrlFetchApp: { fetch() { throw new Error('the network is stood in for') } },
    ...extra,
  })
  vm.runInContext(source, sandbox)
  return (code) => vm.runInContext(code, sandbox)
}

const plan = (() => {
  const run = load()
  return (jobs, watch = {}, complete = true) => J2(run(`JSON.stringify(simproJobAlertPlan_(3, ${J(jobs)}, ${J(watch)}, ${NOW}, ${complete}))`))
})()
function J2(s) { return JSON.parse(s) }

test('a job never seen before is judged by Simpro’s dates: Pending from when it was made, In progress from when it was last changed', () => {
  const p = plan([
    { id: 1, stage: 'Pending', issued: ago(45), modified: ago(2) },
    { id: 2, stage: 'Progress', issued: ago(90), modified: ago(40) },
    { id: 3, stage: 'Progress', issued: ago(90), modified: ago(3) },
    { id: 4, stage: 'Pending', issued: ago(5), modified: null },
  ])
  assert.deepEqual(p.dueKeys, ['3-1', '3-2'])
  assert.deepEqual(p.due, { Pending: 1, Progress: 1 })
  assert.equal(p.writes.length, 4)
  assert.equal(p.writes.find((w) => w.id === 2).since, ago(40))
})

test('a job with no dates at all counts from today, never as old', () => {
  const p = plan([{ id: 9, stage: 'Pending', issued: null, modified: null }])
  assert.deepEqual(p.dueKeys, [])
  assert.equal(p.writes[0].since, NOW)
})

test('it counts from the day the timer first saw the job in the stage, and a job already told is not told again', () => {
  const watch = {
    '3-1': { stage: 'Pending', since: ago(31) },
    '3-2': { stage: 'Pending', since: ago(31), alertedAt: ago(1) },
    '3-3': { stage: 'Pending', since: ago(29) },
  }
  const p = plan([1, 2, 3].map((id) => ({ id, stage: 'Pending', issued: ago(100), modified: ago(100) })), watch)
  assert.deepEqual(p.dueKeys, ['3-1'])
  assert.deepEqual(p.writes, [], 'nothing changed, so nothing is written')
})

test('a job that has moved to another stage counts from today, and its new record starts unalerted', () => {
  const watch = { '3-1': { stage: 'Pending', since: ago(60), alertedAt: ago(30) } }
  const p = plan([{ id: 1, stage: 'Progress', issued: ago(90), modified: ago(80) }], watch)
  assert.deepEqual(p.dueKeys, [])
  assert.deepEqual(p.writes, [{ key: '3-1', id: 1, stage: 'Progress', since: NOW }])
})

test('jobs no longer open are removed only when the list was complete', () => {
  const watch = { '3-7': { stage: 'Pending', since: ago(5) }, '4-7': { stage: 'Pending', since: ago(5) } }
  assert.deepEqual(plan([], watch, true).deletes, ['3-7'], 'only this company’s own records')
  assert.deepEqual(plan([], watch, false).deletes, [])
})

test('a list that suddenly lacks most of what was recorded does not wipe the records', () => {
  const watch = {}
  for (let i = 1; i <= 40; i++) watch['3-' + i] = { stage: 'Pending', since: ago(5) }
  const wiped = plan([], watch, true)
  assert.deepEqual(wiped.deletes, [], 'an empty answer from Simpro is not 40 jobs closing at once')
  const few = plan([...Array(35).keys()].map((i) => ({ id: i + 1, stage: 'Pending', issued: ago(5) })), watch, true)
  assert.equal(few.deletes.length, 5, 'a handful closing is real')
})

test('stages other than Pending and In progress are ignored', () => {
  const p = plan([{ id: 1, stage: 'Complete', issued: ago(400), modified: ago(400) }, { id: 2, stage: 'Invoiced', issued: ago(400) }])
  assert.deepEqual(p.writes, [])
  assert.deepEqual(p.dueKeys, [])
})

test('the message is counts only, and singular or plural as it should be', () => {
  const run = load()
  const msg = (due) => J2(run(`JSON.stringify(simproJobAlertMessage_(${J(due)}))`))
  assert.equal(msg({ Pending: 0, Progress: 0 }), null)
  assert.equal(msg({ Pending: 1, Progress: 0 }).body, '1 Pending job has been there for over a month.')
  assert.equal(msg({ Pending: 3, Progress: 2 }).body, '3 Pending jobs and 2 In progress jobs have been there for over a month.')
  assert.equal(msg({ Pending: 0, Progress: 1 }).body, '1 In progress job has been there for over a month.')
  assert.equal(msg({ Pending: 1, Progress: 1 }).title, 'Simpro jobs need chasing')
})

// ── the whole run, with the outside stood in for ──
function runDay({ weekday = 2, open = {}, users, watch = [], pushOk = true, refuse = null }) {
  const writes = [], deletes = [], pushes = []
  const t = {}
  const run = load({
    Utilities: { formatDate: () => String(weekday) },
    ScriptApp: {},
    __t: t,
  })
  const jobsFor = (stage) => (open[stage] || []).map((j) => ({ ID: j.id, Stage: stage, DateIssued: new Date(j.issued).toISOString().slice(0, 10), DateModified: new Date(j.modified ?? j.issued).toISOString() }))
  Object.assign(t, {
    simproFetch: (path) => {
      const stage = /Stage=(\w+)/.exec(path)[1]
      if (refuse === stage) return { ok: false, code: 403, json: null }
      return { ok: true, code: 200, json: jobsFor(stage) }
    },
    fsList: () => watch.map((w) => ({ ...w })),
    fsPatch: (path, values) => writes.push({ path, values }),
    fsDelete: (path) => deletes.push(path),
    users: () => users,
    push: (tokens, title, body, url) => { pushes.push({ tokens, title, body, url }); return tokens.map(() => ({ ok: pushOk })) },
  })
  run(`
    simproFetch = (p, m) => __t.simproFetch(p, m);
    fsList_ = (c) => __t.fsList(c);
    fsPatch_ = (p, v) => __t.fsPatch(p, v);
    fsDelete_ = (p) => __t.fsDelete(p);
    loadHubUsers_ = () => __t.users();
    sendHubPush_ = (a, b, c, d) => __t.push(a, b, c, d);
    trackJob_ = (id, fn) => fn();
  `)
  // Date.now inside the vm is the real clock; the jobs' dates are relative to the real clock too.
  return { go: () => run('simproJobAlertRun_()'), writes, deletes, pushes }
}
const real = Date.now()
const rago = (days) => real - days * DAY
const team = [
  { uid: 'a', tokens: ['tok-a'], simpro: true, simproJobsOff: false },
  { uid: 'b', tokens: ['tok-b'], simpro: true, simproJobsOff: true },
  { uid: 'c', tokens: ['tok-c'], simpro: false, simproJobsOff: false },
  { uid: 'd', tokens: ['tok-d1', 'tok-d2'], simpro: true, simproJobsOff: false },
]

test('a run tells only people with Simpro who have not switched it off, once, with counts only, and marks the jobs told', () => {
  const d = runDay({ open: { Pending: [{ id: 1, issued: rago(40) }, { id: 2, issued: rago(2) }], Progress: [{ id: 3, issued: rago(100), modified: rago(35) }] }, users: team })
  d.go()
  assert.equal(d.pushes.length, 2, 'a and d only')
  assert.deepEqual(d.pushes.map((p) => p.tokens).sort(), [['tok-a'], ['tok-d1', 'tok-d2']])
  assert.equal(d.pushes[0].body, '1 Pending job and 1 In progress job have been there for over a month.')
  assert.match(d.pushes[0].url, /simprojobs\/#\/dashboard\?show=stale$/)
  assert.doesNotMatch(J(d.pushes), /"(1|2|3)"|job 1|#1/)
  const told = d.writes.filter((w) => w.values.alertedAt && w.values.alertedAt !== null).map((w) => w.path).sort()
  assert.deepEqual(told, ['simproJobWatch/3-1', 'simproJobWatch/3-3'])
  assert.equal(d.writes.filter((w) => w.values.alertedAt === null).length, 3, 'each newly seen job is written unalerted')
})

test('on a Saturday or Sunday nothing is sent and nothing is marked told, so Monday still has it', () => {
  for (const weekday of [6, 7]) {
    const d = runDay({ weekday, open: { Pending: [{ id: 1, issued: rago(40) }] }, users: team })
    d.go()
    assert.equal(d.pushes.length, 0)
    assert.equal(d.writes.filter((w) => w.values.alertedAt).length, 0)
    assert.equal(d.writes.length, 1, 'the job is still written down')
  }
})

test('if no phone is reached the jobs are not marked told, so tomorrow tries again', () => {
  const d = runDay({ open: { Pending: [{ id: 1, issued: rago(40) }] }, users: team, pushOk: false })
  d.go()
  assert.equal(d.pushes.length, 2)
  assert.equal(d.writes.filter((w) => w.values.alertedAt).length, 0)
  const nobody = runDay({ open: { Pending: [{ id: 1, issued: rago(40) }] }, users: [] })
  nobody.go()
  assert.equal(nobody.writes.filter((w) => w.values.alertedAt).length, 0)
})

test('a quiet day sends nothing, and jobs that closed are taken off the list', () => {
  const d = runDay({
    open: { Pending: [{ id: 1, issued: rago(40) }] }, users: team,
    watch: [{ __id: '3-1', stage: 'Pending', since: rago(40), alertedAt: rago(1) }, { __id: '3-8', stage: 'Pending', since: rago(50), alertedAt: rago(20) }],
  })
  d.go()
  assert.equal(d.pushes.length, 0)
  assert.deepEqual(d.deletes, ['simproJobWatch/3-8'])
  assert.deepEqual(d.writes, [])
})

test('when Simpro refuses a list the run fails loudly and changes nothing', () => {
  const d = runDay({ open: { Pending: [{ id: 1, issued: rago(40) }] }, users: team, refuse: 'Progress' })
  assert.throws(() => d.go(), /refused the Progress job list/)
  assert.equal(d.writes.length + d.deletes.length + d.pushes.length, 0)
})
