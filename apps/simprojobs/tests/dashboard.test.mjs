// The Dashboard's rules: what needs a look, what is stale, how the list is filtered, sorted and pinned, and how the open jobs are read from
// Simpro (paging, a refused column). Invented jobs and people only. Run: cd apps/simprojobs && npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COLUMN_SETS, NEW_JOB_DAYS, PAGE, STALE_DAYS, ageLabel, annotate, arrange, dashRow, daysSince, filterRows, fmtDate, inPeopleView, loadDashboardJobs, parseWhen, readPeopleView, sortRows, stageSince, summarise, writePeopleView,
} from '../src/dashboard.js'
import { makeCall } from '../../testbench/src/simpro-api.js'

const NOW = new Date(2026, 11, 14, 10, 0).getTime() // 14-Dec-2026, mid-morning
const ago = (days) => { const d = new Date(NOW); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const T5 = { ID: 5, Name: 'Peter Lin', Type: 'employee' }
const T6 = { ID: 6, Name: 'Alex Admin', Type: 'employee' }
const raw = (ID, extra = {}) => ({ ID, Name: `Job ${ID}`, Customer: { ID: 1, CompanyName: 'Example Hospital' }, Site: { ID: 7, Name: 'Ward 4' }, Stage: 'Pending', Status: { ID: 1, Name: 'Job : Pending' }, DateIssued: ago(2), DueDate: '', DateModified: `${ago(1)}T09:00:00+13:00`, Technicians: [], ...extra })
const rows = (list) => list.map(dashRow)

test('dates: bare days are local days, counted in calendar days, shown the hub way', () => {
  assert.equal(parseWhen('2026-12-14'), new Date(2026, 11, 14).getTime())
  assert.equal(parseWhen(''), null)
  assert.equal(parseWhen('not a date'), null)
  assert.ok(parseWhen('2026-12-01T09:30:00+13:00') > 0)
  assert.equal(daysSince(parseWhen(ago(0)), NOW), 0)
  assert.equal(daysSince(parseWhen(ago(7)), NOW), 7)
  assert.equal(daysSince(parseWhen(ago(-3)), NOW), 0, 'a date in the future is today, never negative')
  assert.equal(daysSince(null, NOW), null)
  assert.equal(fmtDate(new Date(2026, 9, 6).getTime()), '6-Oct-2026')
  assert.deepEqual([0, 1, 12, 59, 60, 200].map(ageLabel), ['Today', '1 day', '12 days', '59 days', '2 months', '7 months'])
})

test('a job row reads Simpro’s shapes: technicians as objects or bare ids, a missing title, no technicians column', () => {
  const r = dashRow(raw(1, { Technicians: [T5, 6, { ID: 5, Name: 'Peter Lin' }, null, { ID: 'x' }] }))
  assert.deepEqual(r.techs, [{ id: 5, name: 'Peter Lin' }, { id: 6, name: '' }], 'a duplicate, a null and a non-id are dropped')
  assert.equal(r.customer, 'Example Hospital')
  assert.equal(r.hasTechs, true)
  const noCol = dashRow({ ...raw(2), Technicians: undefined })
  delete noCol.Technicians
  const bare = raw(3); delete bare.Technicians
  assert.equal(dashRow(bare).hasTechs, false, 'a Simpro that does not list technicians is not "unassigned"')
  assert.equal(annotate([dashRow(bare)], { now: NOW })[0].unassigned, false)
})

test('needs a look: Pending, a week old, nobody has marked it read — and only then', () => {
  const list = rows([
    raw(1, { DateIssued: ago(NEW_JOB_DAYS) }),                       // exactly a week: yes
    raw(2, { DateIssued: ago(NEW_JOB_DAYS - 1) }),                   // six days: not yet
    raw(3, { DateIssued: ago(30) }),                                 // old but already read
    raw(4, { DateIssued: ago(30), Stage: 'Progress' }),              // started by someone: never "unopened"
    raw(5, { DateIssued: ago(30), Stage: 'Complete' }),
  ])
  const reads = { '9-3': { readAt: NOW, byName: 'Peter Lin' } }
  const a = annotate(list, { now: NOW, reads, companyId: 9 })
  assert.deepEqual(a.map((r) => r.look), [true, false, false, false, false])
  assert.equal(a[2].unread, false)
  assert.equal(a[2].read.byName, 'Peter Lin')
  assert.equal(annotate(list, { now: NOW, reads, companyId: 8 })[2].look, true, 'a read mark belongs to its Simpro company')
})

test('stale: a month in the stage, by what the timer saw, else by the dates Simpro gives', () => {
  const pending = dashRow(raw(1, { DateIssued: ago(STALE_DAYS) }))
  const progress = dashRow(raw(2, { Stage: 'Progress', DateIssued: ago(200), DateModified: `${ago(STALE_DAYS)}T09:00:00+13:00` }))
  const freshProgress = dashRow(raw(3, { Stage: 'Progress', DateIssued: ago(200), DateModified: `${ago(2)}T09:00:00+13:00` }))
  assert.deepEqual(stageSince(pending, null), { at: parseWhen(ago(STALE_DAYS)), from: 'issued' })
  assert.equal(stageSince(progress, null).from, 'modified')
  const a = annotate([pending, progress, freshProgress], { now: NOW })
  assert.deepEqual(a.map((r) => r.stale), [true, true, false])
  // What the timer saw wins, but only for the stage the job is in now: a job that has moved on is judged afresh.
  const seen = { '0-3': { stage: 'Progress', since: parseWhen(ago(45)) }, '0-1': { stage: 'Progress', since: parseWhen(ago(90)) } }
  const b = annotate([pending, progress, freshProgress], { now: NOW, watch: seen })
  assert.equal(b[2].stale, true, 'first seen in Progress 45 days ago')
  assert.equal(b[2].since.from, 'seen')
  assert.equal(b[0].since.from, 'issued', 'the timer saw it as Progress, but it is Pending now')
  assert.equal(annotate(rows([raw(4, { Stage: 'Complete', DateIssued: ago(500) })]), { now: NOW })[0].stale, false, 'a finished job is never stale')
})

test('filtering: words, stages, technician (anyone / nobody / one person), and the flags', () => {
  const list = annotate(rows([
    raw(10, { Name: 'Monitor repair', Technicians: [T5], DateIssued: ago(20) }),
    raw(11, { Name: 'Annual service', Customer: { ID: 2, CompanyName: 'Harbour Clinic' }, Site: { ID: 8, Name: 'Main building' }, Stage: 'Progress', Technicians: [T5, T6] }),
    raw(12, { Name: 'Ventilator check', Technicians: [] }),
    raw(13, { Name: 'Old one', Stage: 'Complete', Technicians: [T6] }),
  ]), { now: NOW })
  const ids = (f) => filterRows(list, f).map((r) => r.id)
  assert.deepEqual(ids({}), [10, 11, 12, 13])
  assert.deepEqual(ids({ q: 'harbour annual' }), [11], 'every word must be there, in any place')
  assert.deepEqual(ids({ q: '#12' }), [12], 'a job number, with or without the #')
  assert.deepEqual(ids({ q: 'peter' }), [10, 11], 'a technician’s name is searched')
  assert.deepEqual(ids({ stages: ['Pending', 'Progress'] }), [10, 11, 12])
  assert.deepEqual(ids({ tech: '5' }), [10, 11])
  assert.deepEqual(ids({ tech: '6' }), [11, 13])
  assert.deepEqual(ids({ tech: 'none' }), [12])
  assert.deepEqual(ids({ flag: 'unassigned' }), [12])
  assert.deepEqual(ids({ flag: 'look' }), [10])
  assert.deepEqual(ids({ flag: 'look', q: 'ventilator' }), [])
})

test('sorting: by text, date or number, either way; a missing value last; ties newest first', () => {
  const list = annotate(rows([
    raw(1, { Customer: { CompanyName: 'beta' }, DateIssued: ago(5), DueDate: ago(-3) }),
    raw(2, { Customer: { CompanyName: 'Alpha' }, DateIssued: ago(9), DueDate: '' }),
    raw(3, { Customer: { CompanyName: 'alpha' }, DateIssued: ago(9), DueDate: ago(-9) }),
    raw(4, { Customer: { CompanyName: 'Gamma' }, DateIssued: ago(1) }),
  ]), { now: NOW })
  const ids = (k, d) => sortRows(list, k, d).map((r) => r.id)
  assert.deepEqual(ids('customer', 'asc'), [3, 2, 1, 4], 'case ignored; a tie (Alpha, alpha) puts the newer job first')
  assert.deepEqual(ids('customer', 'desc'), [4, 1, 3, 2])
  assert.deepEqual(ids('issued', 'desc'), [4, 1, 3, 2])
  assert.deepEqual(ids('issued', 'asc'), [3, 2, 1, 4])
  assert.deepEqual(ids('due', 'asc'), [1, 3, 4, 2], 'soonest first; no due date goes last, newest first among them')
  assert.deepEqual(ids('due', 'desc'), [3, 1, 4, 2])
  assert.deepEqual(ids('id', 'desc'), [4, 3, 2, 1])
  assert.deepEqual(ids('nonsense', 'desc'), ids('issued', 'desc'), 'an unknown key falls back to created')
})

test('arrange: jobs that need a look are lifted to the top, longest waiting first, whatever the sort; off, nothing is lifted', () => {
  const list = annotate(rows([
    raw(1, { DateIssued: ago(3) }),            // too new
    raw(2, { DateIssued: ago(40) }),           // needs a look
    raw(3, { DateIssued: ago(12) }),           // needs a look
    raw(4, { DateIssued: ago(60), Stage: 'Progress' }),
  ]), { now: NOW })
  const a = arrange(list, { sort: 'customer', dir: 'asc' })
  assert.deepEqual(a.pinned.map((r) => r.id), [2, 3])
  assert.deepEqual(a.rest.map((r) => r.id).sort(), [1, 4])
  assert.equal(a.pinned.length + a.rest.length, list.length, 'nothing lost or doubled')
  assert.deepEqual(arrange(list, { pin: false }).pinned, [])
  assert.equal(arrange(list, { pin: false }).rest.length, 4)
})

test('summary counts', () => {
  const list = annotate(rows([
    raw(1, { DateIssued: ago(40) }),
    raw(2, { Stage: 'Progress', Technicians: [T5], DateModified: `${ago(50)}T09:00:00+13:00` }),
    raw(3, { Stage: 'Progress', Technicians: [T5] }),
  ]), { now: NOW })
  assert.deepEqual(summarise(list), { total: 3, look: 1, pending: 1, progress: 2, stale: 2, unassigned: 1 })
})

// ── Reading from Simpro ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A pretend Simpro: `all` is its jobs; opts.refuse is a column it refuses; opts.fail makes every call fail with that status. Records each path. */
function fakeSimpro(all, opts = {}) {
  const seen = []
  const fetchFn = async (_u, init) => {
    const { requests } = JSON.parse(init.body)
    const { method, path } = requests[0]
    seen.push({ method, path })
    const reply = (status, data) => ({ status: 200, json: async () => ({ success: true, results: [{ status, data }] }) })
    if (method !== 'GET') throw new Error('a write was attempted')
    if (opts.fail) return reply(opts.fail, { errors: [{ message: 'down' }] })
    const [, query = ''] = path.split('?')
    const p = Object.fromEntries(query.split('&').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), decodeURIComponent(kv.slice(i + 1))] }))
    if (opts.refuse && p.columns.split(',').includes(opts.refuse)) return reply(400, { errors: [{ message: `no such column ${opts.refuse}` }] })
    const size = +p.pageSize, page = +(p.page || 1)
    let found = all.filter((j) => j.Stage === p.Stage)
    if (p.orderby === '-ID') found = [...found].sort((a, b) => b.ID - a.ID)
    return reply(200, found.slice((page - 1) * size, page * size))
  }
  return { call: makeCall({ proxyUrl: 'https://relay.invalid', getToken: async () => 'token', fetchFn }), seen }
}

test('loads every open job across pages and stages, and reads only', async () => {
  const all = [
    ...Array.from({ length: PAGE + 40 }, (_, i) => raw(1000 + i)),            // 290 Pending: two pages
    ...Array.from({ length: 5 }, (_, i) => raw(5000 + i, { Stage: 'Progress' })),
    raw(9000, { Stage: 'Complete' }),
  ]
  const { call, seen } = fakeSimpro(all)
  const r = await loadDashboardJobs(call, 1)
  assert.equal(r.rows.length, PAGE + 40 + 5, 'Complete is not read unless asked for')
  assert.equal(r.capped, false)
  assert.equal(r.columns, COLUMN_SETS[0])
  assert.deepEqual(seen.map((s) => /Stage=(\w+)/.exec(s.path)[1] + ':' + (/page=(\d+)/.exec(s.path)?.[1] || '1')), ['Pending:1', 'Pending:2', 'Progress:1'])
  assert.ok(seen.every((s) => s.method === 'GET'))
})

test('a column this Simpro refuses is dropped and the page is told what it lost', async () => {
  const all = [raw(1), raw(2, { Stage: 'Progress' })]
  const noMod = fakeSimpro(all, { refuse: 'DateModified' })
  const a = await loadDashboardJobs(noMod.call, 1)
  assert.equal(a.rows.length, 2)
  assert.deepEqual([a.columns.technicians, a.columns.modified], [true, false])
  const noTech = fakeSimpro(all, { refuse: 'Technicians' })
  const b = await loadDashboardJobs(noTech.call, 1)
  assert.equal(b.rows.length, 2)
  assert.deepEqual([b.columns.technicians, b.columns.modified], [false, false])
  assert.equal(noTech.seen.filter((s) => /Stage=Pending/.test(s.path)).length, 3, 'two refusals, then the answer; the second stage reuses what worked')
})

test('the newest Complete jobs are read, capped, newest first; a Simpro that is down says so', async () => {
  const all = Array.from({ length: PAGE + 10 }, (_, i) => raw(100 + i, { Stage: 'Complete' }))
  const { call } = fakeSimpro(all)
  const r = await loadDashboardJobs(call, 1, ['Complete'])
  assert.equal(r.rows.length, PAGE)
  assert.equal(r.capped, true)
  assert.equal(r.rows[0].id, 100 + PAGE + 9, 'the newest')
  await assert.rejects(() => loadDashboardJobs(fakeSimpro([], { fail: 500 }).call, 1), /Jobs:/)
})

test('my people: the chosen people’s jobs, and jobs nobody is on, while it is switched on', () => {
  const list = annotate(rows([
    raw(1, { Technicians: [T5] }), raw(2, { Technicians: [T6] }), raw(3, { Technicians: [T5, T6] }), raw(4, { Technicians: [] }), raw(5, { Technicians: [7] }),
  ]), { now: NOW })
  const ids = (people, more = {}) => filterRows(list, { people, ...more }).map((r) => r.id).sort()
  assert.deepEqual(ids({ on: true, ids: [5], unassigned: true }), [1, 3, 4], 'Peter, and the job nobody is on')
  assert.deepEqual(ids({ on: true, ids: [5], unassigned: false }), [1, 3], 'Peter only')
  assert.deepEqual(ids({ on: true, ids: [5, 6], unassigned: false }), [1, 2, 3], 'two people: a job with either of them')
  assert.deepEqual(ids({ on: true, ids: [], unassigned: true }), [4], 'no one chosen yet: only the unassigned jobs')
  assert.deepEqual(ids({ on: true, ids: [], unassigned: false }), [], 'nothing chosen, nothing asked for')
  assert.deepEqual(ids({ on: false, ids: [5], unassigned: false }), [1, 2, 3, 4, 5], 'switched off: every job, the choice is kept but not used')
  assert.deepEqual(ids(null), [1, 2, 3, 4, 5])
  assert.deepEqual(ids({ on: true, ids: [5, 6], unassigned: true }, { q: 'alex' }), [2, 3], 'it works together with the other filters')
  assert.deepEqual(ids({ on: true, ids: ['5'], unassigned: false }), [1, 3], 'ids kept as text still match')
})

test('my people: a Simpro that doesn’t list technicians has no unassigned jobs to include', () => {
  const none = rows([{ ...raw(1), Technicians: undefined }]).map((r) => ({ ...r, hasTechs: false }))
  assert.equal(inPeopleView(none[0], { on: true, ids: [5], unassigned: true }), false)
  assert.equal(inPeopleView(none[0], { on: false, ids: [5], unassigned: true }), true)
})

test('my people: what is kept is read back safely', () => {
  assert.deepEqual(readPeopleView(writePeopleView({ on: true, ids: [5, 6], unassigned: false })), { on: true, ids: [5, 6], unassigned: false })
  assert.deepEqual(readPeopleView(null), { on: false, ids: [], unassigned: true }, 'nothing kept yet: off, and jobs nobody is on included once it is on')
  assert.deepEqual(readPeopleView('not json {'), { on: false, ids: [], unassigned: true })
  assert.deepEqual(readPeopleView('42'), { on: false, ids: [], unassigned: true })
  assert.deepEqual(readPeopleView({ on: 'yes', ids: [5, '5', 0, -1, 2.5, 'x', null, 6], unassigned: 0 }), { on: false, ids: [5, 6], unassigned: true }, 'only a real true switches it on; bad and repeated ids are dropped')
  assert.deepEqual(readPeopleView({ ids: 'nope' }), { on: false, ids: [], unassigned: true })
  assert.equal(readPeopleView({ on: true, unassigned: false }).unassigned, false)
})
