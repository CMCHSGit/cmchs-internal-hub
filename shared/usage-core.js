// Tool usage counts: which tools get opened, and by how many people. The plain parts (shared/usage.js writes
// them, Settings → Admin → Tool usage reads them). No Firebase here, so the tests run it outside Vite.
//
//   toolUsage/{day}_{app}   { day 'yyyy-mm-dd' (New Zealand), app, n, ph, pw, u, uw, um }
//
// Counters only, like the website's webStats: nothing says WHO opened a tool. A random browser-side memory (which
// day, week and month this browser last counted for this tool, kept in this browser only) is what lets a counter say
// "first open today / this week / this month", so adding `u`, `uw` and `um` up gives people, not opens.
//   n    visits: a tool opened, then not again within VISIT_GAP_MS in this browser
//   ph   visits from a touch screen (a phone or tablet)
//   pw   visits from the installed app (not a browser tab)
//   u    first visit of the day by a browser (adds up to people-days)
//   uw   first visit of the week (from Monday) by a browser (adds up to people that week)
//   um   first visit of the month by a browser (adds up to people that month)
// rules/firestore.rules lets anyone signed in add one at a time, and only admins read them.
import { APP_LABELS } from './activity-core.js'

export const USAGE_COLLECTION = 'toolUsage'

/** The same tool opened again inside this is the same visit (people keep a tab open and click about inside it). */
export const VISIT_GAP_MS = 30 * 60 * 1000

/**
 * Names here win over the activity log's (shared/activity-core.js), which only covers what logs changes. 'hub' is the home page;
 * the hub's other pages (People, Manage, Enquiries, a news post) are counted as 'hub-<page>' (hubUsageKey in apps/hub/src/App.jsx).
 */
const EXTRA_LABELS = {
  hub: 'Home page', 'hub-people': 'People', 'hub-manage': 'Manage', 'hub-enquiries': 'Enquiries (website)', 'hub-news': 'News posts',
  equipment: 'Demo tracker',
  service: 'Service', simprojobs: 'Simpro jobs', logreader: 'Log Viewer', qr: 'QR codes',
}
export const toolLabel = (app) => EXTRA_LABELS[app] || APP_LABELS[app] || app || 'Home page'

/** A date as yyyy-mm-dd in New Zealand, the way every other hub count keeps its days. */
export const nzDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(date)

/** The day n days before (or after, if negative) a yyyy-mm-dd day. */
export function shiftDay(day, n) {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}
/** The Monday of the week a yyyy-mm-dd day is in. */
export const weekStart = (day) => shiftDay(day, (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7)
/** The first of the month a yyyy-mm-dd day is in. */
export const monthStart = (day) => `${day.slice(0, 7)}-01`

/** The days of the range, oldest first, ending today: 7 days is today and the 6 before it. */
export const rangeDays = (days, today = nzDay()) => Array.from({ length: days }, (_, i) => shiftDay(today, days - 1 - i))

/** The tool's document: one per tool per day. */
export const usageId = (day, app) => `${day}_${app}`

export const TEAM_COLLECTION = 'toolUsageTeams'
/** A team as it goes in a document's id: "Service & Projects" -> "service-projects". */
export const teamSlug = (team) => String(team || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
/** The team's document for a tool on a day: `toolUsageTeams/{day}_{app}_{team}`. */
export const teamUsageId = (day, app, team) => `${usageId(day, app)}_${teamSlug(team)}`
/**
 * Teams smaller than this are shown together as "Smaller teams", so a team figure is never one or two people's.
 * Counted from the staff list when the page is read, not when a visit is saved.
 */
export const MIN_TEAM_SIZE = 3

/**
 * What to count for a tool being open now, or null when it is the same visit as one already counted.
 * `state` is this browser's memory for this person: { [app]: { t: when last counted (ms), d: day, w: week, m: month } }.
 * Returns the fields to add (`add`, every one 0 or 1, `n` always 1) and the memory to keep (`next`).
 */
export function planVisit({ app, now = Date.now(), state = {}, phone = false, installed = false }) {
  if (!app || typeof app !== 'string') return null
  const prev = state && typeof state === 'object' ? state[app] : null
  if (prev && Number.isFinite(prev.t) && now >= prev.t && now - prev.t < VISIT_GAP_MS) return null
  const day = nzDay(new Date(now))
  const week = weekStart(day), month = monthStart(day)
  return {
    id: usageId(day, app),
    day,
    app,
    add: { n: 1, ph: phone ? 1 : 0, pw: installed ? 1 : 0, u: prev?.d === day ? 0 : 1, uw: prev?.w === week ? 0 : 1, um: prev?.m === month ? 0 : 1 },
    next: { ...(state || {}), [app]: { t: now, d: day, w: week, m: month } },
  }
}

const num = (v) => Number(v) || 0

/**
 * What the admin view shows, from the counters read back. One row per tool that has a name here, so a tool
 * nobody opened in the period still shows (with 0): that is the useful row. Rows are most visits first, then by name.
 * `people` are the distinct people-ish counts (browsers; one person on two devices counts twice), today / this week / this month.
 */
export function summariseUsage(rows, days, today = nzDay()) {
  const list = rangeDays(days, today)
  const first = list[0], last = list[list.length - 1]
  const inRange = rows.filter((r) => r.day >= first && r.day <= last)
  const week = weekStart(today), month = monthStart(today)
  const byApp = new Map()
  const blank = (app) => ({ app, label: toolLabel(app), n: 0, ph: 0, pw: 0, today: 0, week: 0, month: 0, lastDay: '' })
  // 'admin' is in the activity log's names (the old /admin/ page) but the shell counts that as Settings, so it would only ever be a zero.
  for (const app of Object.keys(APP_LABELS).concat(Object.keys(EXTRA_LABELS))) if (app !== 'admin') byApp.set(app, blank(app))
  for (const r of rows) {
    if (!r.app || r.day > today) continue
    const t = byApp.get(r.app) || byApp.set(r.app, blank(r.app)).get(r.app)
    if (r.day >= first && r.day <= last) { t.n += num(r.n); t.ph += num(r.ph); t.pw += num(r.pw) }
    if (r.day === today) t.today += num(r.u)
    if (r.day >= week) t.week += num(r.uw)
    if (r.day >= month) t.month += num(r.um)
    if (num(r.n) > 0 && r.day > t.lastDay) t.lastDay = r.day
  }
  const byDay = new Map(list.map((day) => [day, { day, n: 0 }]))
  for (const r of inRange) byDay.get(r.day).n += num(r.n)
  const tools = [...byApp.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
  const visits = tools.reduce((s, t) => s + t.n, 0)
  const phone = tools.reduce((s, t) => s + t.ph, 0)
  const installed = tools.reduce((s, t) => s + t.pw, 0)
  return {
    tools,
    daily: [...byDay.values()],
    totals: { visits, phoneShare: visits ? phone / visits : null, installedShare: visits ? installed / visits : null },
    // The tools nobody opened in the period (the hub's home aside, which everyone passes through).
    unused: tools.filter((t) => !t.n && t.app !== 'hub').map((t) => t.label),
  }
}

/** The counters as a CSV (Tool, Visits, Phone, Installed app, People today / this week / this month, Last used). */
export function usageToCsv(summary) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const rows = [['Tool', 'Visits', 'From a phone or tablet', 'From the installed app', 'People today', 'People this week', 'People this month', 'Last used']]
    .concat(summary.tools.map((t) => [t.label, t.n, t.ph, t.pw, t.today, t.week, t.month, t.lastDay]))
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

/**
 * Visits by team, from `toolUsageTeams` rows { day, app, team, n } and the size of each team ({ [team]: people on the staff list }).
 * Teams with fewer than `minSize` people are added together as 'Smaller teams' (key '*'), whoever they are, so a figure is
 * never one or two people's. Columns are the teams (biggest first, smaller ones last); rows are the tools with visits in the range,
 * most visits first, each with its visits per team. `perPerson` is a team's visits divided by its size.
 */
export function summariseTeams(rows, days, sizes = {}, today = nzDay(), minSize = MIN_TEAM_SIZE) {
  const list = rangeDays(days, today)
  const first = list[0], last = list[list.length - 1]
  const bigEnough = (t) => num(sizes[t]) >= minSize
  const keyOf = (t) => (bigEnough(t) ? t : '*')
  const teamNames = Object.keys(sizes).filter(bigEnough)
  const smallNames = Object.keys(sizes).filter((t) => !bigEnough(t))
  const cols = new Map(teamNames.map((t) => [t, { key: t, label: t, size: num(sizes[t]), n: 0 }]))
  const small = { key: '*', label: 'Smaller teams', size: smallNames.reduce((s, t) => s + num(sizes[t]), 0), n: 0, teams: smallNames.length }
  const byApp = new Map()
  for (const r of rows) {
    if (!r.app || !r.team || r.day < first || r.day > last) continue
    const k = keyOf(r.team)
    const col = k === '*' ? small : (cols.get(k) || cols.set(k, { key: k, label: k, size: 0, n: 0 }).get(k))
    col.n += num(r.n)
    const t = byApp.get(r.app) || byApp.set(r.app, { app: r.app, label: toolLabel(r.app), n: 0, byTeam: {} }).get(r.app)
    t.n += num(r.n)
    t.byTeam[k] = (t.byTeam[k] || 0) + num(r.n)
  }
  const teams = [...cols.values()].sort((a, b) => b.size - a.size || a.label.localeCompare(b.label))
  if (small.size || small.n) teams.push(small)
  for (const c of teams) c.perPerson = c.size ? c.n / c.size : null
  const tools = [...byApp.values()].filter((t) => t.n > 0).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
  return { teams, tools, hasData: tools.length > 0 }
}
