// npm test -w apps/hub — the tool usage counters' plain parts (shared/usage-core.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planVisit, summariseUsage, summariseTeams, teamSlug, teamUsageId, MIN_TEAM_SIZE, usageToCsv, usageId, weekStart, monthStart, shiftDay, rangeDays, nzDay, toolLabel, VISIT_GAP_MS } from '../../../shared/usage-core.js'
// router.js listens for popstate on load, so give it a window to listen on.
globalThis.window ??= { addEventListener() {}, location: { pathname: '/', hash: '', search: '' } }
const { SECTIONS } = await import('../src/router.js')

// 11 Dec 2026 is a Friday in New Zealand (the week starts Monday 7 Dec).
const FRI = Date.parse('2026-12-11T02:00:00Z') // 3pm in Auckland
const MIN = 60 * 1000

test('days, weeks and months are New Zealand ones', () => {
  assert.equal(nzDay(new Date('2026-12-10T12:30:00Z')), '2026-12-11', 'already tomorrow in Auckland')
  assert.equal(weekStart('2026-12-11'), '2026-12-07')
  assert.equal(weekStart('2026-12-07'), '2026-12-07', 'a Monday starts its own week')
  assert.equal(weekStart('2026-12-13'), '2026-12-07', 'a Sunday ends the week before the next Monday')
  assert.equal(monthStart('2026-12-31'), '2026-12-01')
  assert.equal(shiftDay('2026-12-01', 1), '2026-11-30')
  assert.deepEqual(rangeDays(3, '2026-12-11'), ['2026-12-09', '2026-12-10', '2026-12-11'])
  assert.equal(usageId('2026-12-11', 'asks'), '2026-12-11_asks')
})

test('a first visit counts as a visit and as a person for the day, week and month', () => {
  const p = planVisit({ app: 'asks', now: FRI, state: {} })
  assert.equal(p.id, '2026-12-11_asks')
  assert.deepEqual(p.add, { n: 1, ph: 0, pw: 0, u: 1, uw: 1, um: 1 })
  assert.deepEqual(p.next.asks, { t: FRI, d: '2026-12-11', w: '2026-12-07', m: '2026-12-01' })
})

test('the same tool again within half an hour is the same visit', () => {
  const first = planVisit({ app: 'asks', now: FRI, state: {} })
  assert.equal(planVisit({ app: 'asks', now: FRI + 5 * MIN, state: first.next }), null)
  assert.equal(planVisit({ app: 'asks', now: FRI + VISIT_GAP_MS - 1, state: first.next }), null)
  assert.ok(planVisit({ app: 'asks', now: FRI + VISIT_GAP_MS, state: first.next }), 'half an hour on is a new visit')
})

test('another tool is its own visit, and a later visit the same day is not a new person', () => {
  const a = planVisit({ app: 'asks', now: FRI, state: {} })
  const b = planVisit({ app: 'schedule', now: FRI + MIN, state: a.next })
  assert.deepEqual(b.add, { n: 1, ph: 0, pw: 0, u: 1, uw: 1, um: 1 }, 'first time in this tool')
  assert.deepEqual(b.next.asks, a.next.asks, 'the other tool is remembered as it was')
  const again = planVisit({ app: 'asks', now: FRI + 3 * 60 * MIN, state: b.next })
  assert.deepEqual(again.add, { n: 1, ph: 0, pw: 0, u: 0, uw: 0, um: 0 }, 'a visit, not a new person')
})

test('the next day is a new person-day but the same week; the next week is a new week; the next month a new month', () => {
  const mon = Date.parse('2026-12-07T20:00:00Z') // Tuesday 8 Dec 9am NZ
  const s = planVisit({ app: 'asks', now: mon, state: {} }).next
  const wed = planVisit({ app: 'asks', now: mon + 24 * 60 * MIN, state: s })
  assert.deepEqual(wed.add, { n: 1, ph: 0, pw: 0, u: 1, uw: 0, um: 0 })
  const nextWeek = planVisit({ app: 'asks', now: Date.parse('2026-12-14T20:00:00Z'), state: s })
  assert.deepEqual([nextWeek.add.u, nextWeek.add.uw, nextWeek.add.um], [1, 1, 0])
  const nextMonth = planVisit({ app: 'asks', now: Date.parse('2027-01-05T02:00:00Z'), state: s })
  assert.deepEqual([nextMonth.add.u, nextMonth.add.uw, nextMonth.add.um], [1, 1, 1])
})

test('phone and installed-app visits are flagged; nothing without a tool; a damaged memory counts as a new browser', () => {
  assert.deepEqual(planVisit({ app: 'oncall', now: FRI, state: {}, phone: true, installed: true }).add, { n: 1, ph: 1, pw: 1, u: 1, uw: 1, um: 1 })
  assert.equal(planVisit({ app: '', now: FRI, state: {} }), null)
  assert.equal(planVisit({ app: null, now: FRI, state: {} }), null)
  assert.ok(planVisit({ app: 'asks', now: FRI, state: null }))
  assert.ok(planVisit({ app: 'asks', now: FRI, state: { asks: { t: 'soon' } } }), 'a bad time is ignored')
  assert.ok(planVisit({ app: 'asks', now: FRI, state: { asks: { t: FRI + 10 * MIN } } }), 'a time in the future (clock changed) is ignored')
})

test('every document the rules would accept has only whole, small counters', () => {
  const add = planVisit({ app: 'asks', now: FRI, state: {} }).add
  assert.equal(add.n, 1)
  for (const v of Object.values(add)) assert.ok(v === 0 || v === 1)
})

const rows = [
  { day: '2026-12-11', app: 'asks', n: 6, ph: 3, pw: 1, u: 4, uw: 2, um: 1 },
  { day: '2026-12-10', app: 'asks', n: 2, ph: 0, pw: 0, u: 2, uw: 1, um: 0 },
  { day: '2026-12-04', app: 'asks', n: 5, ph: 5, pw: 5, u: 3, uw: 3, um: 0 }, // last week, this month
  { day: '2026-11-20', app: 'asks', n: 9, ph: 0, pw: 0, u: 9, uw: 4, um: 3 }, // last month
  { day: '2026-12-11', app: 'schedule', n: 10, ph: 0, pw: 0, u: 7, uw: 5, um: 2 },
  { day: '2026-12-09', app: 'zzz-new-tool', n: 1, ph: 0, pw: 0, u: 1, uw: 1, um: 1 },
  { day: '2026-12-12', app: 'asks', n: 99, ph: 0, pw: 0, u: 99, uw: 99, um: 99 }, // a day that has not happened (a wrong clock)
]

test('the summary: visits in the range, people this week and month, last use, most visits first', () => {
  const s = summariseUsage(rows, 7, '2026-12-11')
  const asks = s.tools.find((t) => t.app === 'asks')
  assert.equal(asks.n, 8, 'only the 7 days to today: 6 + 2')
  assert.equal(asks.ph, 3)
  assert.equal(asks.today, 4)
  assert.equal(asks.week, 3, 'since Monday 7 Dec: 2 + 1')
  assert.equal(asks.month, 1, 'since 1 Dec: 1 + 0 + 0')
  assert.equal(asks.lastDay, '2026-12-11')
  assert.equal(s.tools[0].app, 'schedule', 'most visits first')
  assert.equal(s.totals.visits, 8 + 10 + 1)
  assert.equal(s.daily.length, 7)
  assert.equal(s.daily.find((d) => d.day === '2026-12-11').n, 16)
  const wide = summariseUsage(rows, 30, '2026-12-11').tools.find((t) => t.app === 'asks')
  assert.equal(wide.n, 8 + 5 + 9, '30 days reaches 20 Nov')
  assert.equal(wide.month, 1, 'this month does not depend on the range')
})

test('a tool nobody opened still has a row, and is named in the unused list; a tool we do not know is shown by its id', () => {
  const s = summariseUsage(rows, 7, '2026-12-11')
  const idle = s.tools.find((t) => t.app === 'oncall')
  assert.deepEqual([idle.n, idle.lastDay], [0, ''])
  assert.ok(s.unused.includes('On call'))
  assert.ok(!s.unused.includes('Asks'))
  assert.ok(!s.unused.includes('Home page'), 'the home page is not a tool to retire')
  assert.equal(toolLabel('equipment'), 'Demo tracker', 'the demo tracker is called what the header calls it')
  assert.equal(toolLabel('hub-people'), 'People')
  assert.ok(!s.tools.some((t) => t.app === 'admin'), 'the old admin page is counted as Settings, so it is not a row of its own')
  assert.ok(s.tools.find((t) => t.app === 'zzz-new-tool'))
  assert.equal(toolLabel('zzz-new-tool'), 'zzz-new-tool')
  assert.equal(toolLabel('logreader'), 'Log Viewer')
  assert.equal(toolLabel('asks'), 'Asks')
})

test('nothing counted gives no shares rather than a divide by zero', () => {
  const s = summariseUsage([], 7, '2026-12-11')
  assert.equal(s.totals.visits, 0)
  assert.equal(s.totals.phoneShare, null)
})

test('the CSV has a line a tool, with the figures', () => {
  const csv = usageToCsv(summariseUsage(rows, 7, '2026-12-11'))
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n')
  assert.equal(lines[0], 'Tool,Visits,From a phone or tablet,From the installed app,People today,People this week,People this month,Last used')
  assert.ok(lines.includes('Asks,8,3,1,4,3,1,2026-12-11'))
})

test('every section of the hub has a name in the usage view (a new section must be added to the labels)', () => {
  // The hub's own pages are counted as 'hub-<page>' (hubRouteOf in App.jsx: people, manage, enquiries, news; home is 'hub').
  const missing = SECTIONS.map((s) => s.id).concat('hub', 'hub-people', 'hub-manage', 'hub-enquiries', 'hub-news').filter((id) => toolLabel(id) === id)
  assert.deepEqual(missing, [])
})

test('a team is named in a document id without spaces or symbols', () => {
  assert.equal(teamSlug('Sales'), 'sales')
  assert.equal(teamSlug('Service & Projects'), 'service-projects')
  assert.equal(teamSlug('  /odd/ '), 'odd')
  assert.equal(teamSlug(''), '')
  assert.equal(teamUsageId('2026-12-11', 'asks', 'Service & Projects'), '2026-12-11_asks_service-projects')
})

const teamRows = [
  { day: '2026-12-11', app: 'asks', team: 'Sales', n: 6 },
  { day: '2026-12-10', app: 'asks', team: 'Engineers', n: 4 },
  { day: '2026-12-11', app: 'schedule', team: 'Sales', n: 3 },
  { day: '2026-12-11', app: 'schedule', team: 'Management', n: 5 }, // a team of 2: folded in
  { day: '2026-12-11', app: 'asks', team: 'Admin', n: 1 },        // a team of 1: folded in
  { day: '2026-12-11', app: 'asks', team: 'Gone', n: 2 },         // a team no longer on the staff list: folded in
  { day: '2026-11-01', app: 'asks', team: 'Sales', n: 50 },       // outside the range
]
const sizes = { Sales: 6, Engineers: 4, Management: 2, Admin: 1 }

test('visits by team: teams under the minimum size are added together, never shown alone', () => {
  assert.equal(MIN_TEAM_SIZE, 3)
  const t = summariseTeams(teamRows, 7, sizes, '2026-12-11')
  assert.deepEqual(t.teams.map((c) => c.key), ['Sales', 'Engineers', '*'], 'biggest first, smaller teams last')
  assert.equal(t.teams[2].label, 'Smaller teams')
  assert.equal(t.teams[2].size, 3, 'their people added up (2 + 1)')
  assert.equal(t.teams[2].n, 5 + 1 + 2)
  assert.ok(!t.teams.some((c) => ['Management', 'Admin', 'Gone'].includes(c.key)), 'no small team has a column of its own')
  assert.equal(t.teams[0].n, 9, 'Sales in range only')
  assert.equal(t.teams[0].perPerson, 1.5)
  const asks = t.tools.find((r) => r.app === 'asks')
  assert.deepEqual(asks.byTeam, { Sales: 6, Engineers: 4, '*': 3 })
  assert.equal(t.tools[0].app, 'asks', 'most visits first')
  assert.ok(t.hasData)
})

test('no team counts gives an empty view, not a crash', () => {
  const t = summariseTeams([], 7, sizes, '2026-12-11')
  assert.equal(t.hasData, false)
  assert.deepEqual(t.tools, [])
  assert.equal(summariseTeams([], 7, {}, '2026-12-11').teams.length, 0)
})
