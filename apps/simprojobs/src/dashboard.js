/* The Dashboard tab's logic: reading the open jobs, working out which need a look, sorting and filtering them. No React and no Firebase, so
   the tests run it as it is. `call(method, path, body)` is makeCall()'s result (apps/testbench/src/simpro-api.js). Reading only.

   Two rules the page and the morning alert (backend/apps-script/proxy/Code.js, simproJobAlertPlan_) share, kept equal on purpose:
   - NEEDS A LOOK: a Pending job made NEW_JOB_DAYS ago or more that nobody has marked as read. These sit at the top until someone does.
   - STALE: a Pending or Progress job that has been in that stage STALE_DAYS or more. Simpro doesn't say when a job entered its stage, so the
     alert timer writes down the day it first saw each job in each stage (`simproJobWatch`, `since`); a job it hasn't seen yet is judged by
     what Simpro does give: a Pending job by the day it was made, a Progress job by the day it was last changed (never later than it entered
     Progress, so this can only under-count, never raise a false alarm). */
import { customerName, statusName } from './search/search.js'
import { jobTitle, technicianIds } from './manage.js'
import { SendError, ok, simproErr } from '../../testbench/src/simpro-api.js'

export const NEW_JOB_DAYS = 7
export const STALE_DAYS = 30
/** The stages the dashboard lists by default, and the ones a job can be "stale" in. */
export const OPEN_STAGES = ['Pending', 'Progress']
/** A job only "needs a look" while nobody has started it: still Pending. (One in Progress has been opened by someone.) */
export const LOOK_STAGES = ['Pending']

const DAY = 86400000

// ── Dates ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Simpro's date or date-and-time text as milliseconds, or null. A bare date (2026-12-14) is that day, local time. */
export function parseWhen(s) {
  if (s == null || s === '') return null
  const text = String(s).trim()
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (day) return new Date(+day[1], +day[2] - 1, +day[3]).getTime()
  const t = Date.parse(text)
  return Number.isFinite(t) ? t : null
}

const startOfDay = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }

/** Whole calendar days from `ms` to `now` (0 for today or the future; null when there is no date). */
export function daysSince(ms, now) {
  if (ms == null || !Number.isFinite(ms)) return null
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(ms)) / DAY))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 14-Dec-2026, the hub's date style. */
export function fmtDate(ms) {
  if (ms == null || !Number.isFinite(ms)) return ''
  const d = new Date(ms)
  return `${d.getDate()}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`
}

/** "Today", "1 day", "12 days", "3 months": how long, in words a glance can take in. */
export function ageLabel(days) {
  if (days == null) return ''
  if (days === 0) return 'Today'
  if (days === 1) return '1 day'
  if (days < 60) return `${days} days`
  return `${Math.round(days / 30.4)} months`
}

// ── Rows ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const rowKey = (companyId, jobId) => `${companyId}-${jobId}`

/** The people a Simpro job row lists as its technicians: [{ id, name }] (a bare staff number has no name). */
export function techsOf(j) {
  const t = j?.Technicians
  const list = Array.isArray(t) ? t : t ? [t] : []
  const seen = new Set()
  return list
    .map((x) => (x && typeof x === 'object' ? { id: Number(x.ID), name: String(x.Name || '').trim() } : { id: Number(x), name: '' }))
    .filter((x) => Number.isInteger(x.id) && x.id > 0 && !seen.has(x.id) && seen.add(x.id))
}

/** A Simpro job row as the dashboard shows it. */
export function dashRow(j) {
  return {
    id: j.ID, title: jobTitle(j), customer: customerName(j), site: j.Site?.Name || '', stage: j.Stage || '', status: statusName(j),
    issued: parseWhen(j.DateIssued), due: parseWhen(j.DueDate), modified: parseWhen(j.DateModified),
    techs: techsOf(j), hasTechs: Object.prototype.hasOwnProperty.call(j, 'Technicians'),
  }
}

/** When the job is judged to have entered its stage, and how we know: { at, from: 'seen' | 'issued' | 'modified' } or null. */
export function stageSince(row, watch) {
  if (watch && watch.stage === row.stage && Number.isFinite(watch.since)) return { at: watch.since, from: 'seen' }
  if (row.stage === 'Pending' && row.issued != null) return { at: row.issued, from: 'issued' }
  if (row.stage === 'Progress' && (row.modified ?? row.issued) != null) return row.modified != null ? { at: row.modified, from: 'modified' } : { at: row.issued, from: 'issued' }
  return null
}

/**
 * The rows with what the dashboard needs to flag them. `reads` is { key: { readAt, byName } } (who marked which job as read) and `watch` is
 * { key: { stage, since } } (what the alert timer has seen); either may be empty. Adds: key, ageDays (since it was made), inStageDays,
 * since, read, unread, look (needs a look), stale, unassigned.
 */
export function annotate(rows, { now = Date.now(), reads = {}, watch = {}, companyId = 0 } = {}) {
  return rows.map((r) => {
    const key = rowKey(companyId, r.id)
    const read = reads[key] || null
    const since = stageSince(r, watch[key])
    const ageDays = daysSince(r.issued, now)
    const inStageDays = since ? daysSince(since.at, now) : null
    const unread = LOOK_STAGES.includes(r.stage) && !read
    return {
      ...r, key, read, since, ageDays, inStageDays, unread,
      look: unread && ageDays != null && ageDays >= NEW_JOB_DAYS,
      stale: OPEN_STAGES.includes(r.stage) && inStageDays != null && inStageDays >= STALE_DAYS,
      unassigned: r.hasTechs && r.techs.length === 0,
    }
  })
}

// ── Filtering and sorting ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The flags a person can narrow the list to. */
export const FLAGS = [
  ['', 'All jobs'],
  ['look', 'Needs a look'],
  ['stale', 'Over a month in its stage'],
  ['unassigned', 'No technician'],
]

// ── "My people": a view that is kept from one visit to the next ───────────────────────────────

/** Nothing chosen, switched off, and jobs nobody is on included once it is switched on. */
export const NO_PEOPLE = Object.freeze({ on: false, ids: Object.freeze([]), unassigned: true })

/** A people view from whatever was kept (text or an object): a bad or old one is the empty view, never an error. Ids are unique whole numbers. */
export function readPeopleView(kept) {
  let v = kept
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = null } }
  if (!v || typeof v !== 'object') return { on: false, ids: [], unassigned: true }
  const seen = new Set()
  const ids = (Array.isArray(v.ids) ? v.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && !seen.has(n) && seen.add(n))
  return { on: v.on === true, ids, unassigned: v.unassigned !== false }
}

/** The text that is kept for a people view. */
export const writePeopleView = (v) => JSON.stringify(readPeopleView(v))

/**
 * Does this job belong in the view? Always, while the view is off. On: a job with one of the chosen people on it, or (when asked for) a job
 * nobody is on. A Simpro that doesn't list technicians can't say who is on a job, so then no job counts as unassigned.
 */
export function inPeopleView(row, view) {
  if (!view?.on) return true
  const ids = new Set((view.ids || []).map(Number))
  if (row.techs.some((t) => ids.has(Number(t.id)))) return true
  return view.unassigned !== false && row.hasTechs !== false && row.techs.length === 0
}

/**
 * `q` words must all be in the job (number, title, customer, site, status, technicians); `stages` is a list of stage names ([] = any);
 * `tech` is '' (anyone), 'none' (nobody assigned) or a staff id; `flag` is one of FLAGS; `people` is a people view (readPeopleView), which
 * only narrows the list while it is switched on.
 */
export function filterRows(rows, { q = '', stages = [], tech = '', flag = '', people = null } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean)
  return rows.filter((r) => {
    if (stages.length && !stages.includes(r.stage)) return false
    if (people && !inPeopleView(r, people)) return false
    if (tech === 'none' ? r.techs.length > 0 : tech && !r.techs.some((t) => String(t.id) === String(tech))) return false
    if (flag === 'look' && !r.look) return false
    if (flag === 'stale' && !r.stale) return false
    if (flag === 'unassigned' && !r.unassigned) return false
    if (words.length) {
      const hay = `${r.id} ${r.title} ${r.customer} ${r.site} ${r.status} ${r.techs.map((t) => t.name).join(' ')}`.toLowerCase()
      if (!words.every((w) => hay.includes(w))) return false
    }
    return true
  })
}

/** What the table can be sorted by: key → [label, how to read a row, whether it is text]. A date sorts as a number, a missing one last. */
export const SORTS = {
  id: ['Job number', (r) => Number(r.id), false],
  issued: ['Created', (r) => r.issued, false],
  due: ['Due', (r) => r.due, false],
  customer: ['Customer', (r) => r.customer, true],
  site: ['Site', (r) => r.site, true],
  stage: ['Stage', (r) => r.stage, true],
  tech: ['Technician', (r) => r.techs[0]?.name || '', true],
  inStage: ['Time in stage', (r) => r.inStageDays, false],
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

/** A sorted copy. `dir` is 'asc' or 'desc'; a row with nothing to sort by goes last either way, and ties keep the newest job first. */
export function sortRows(rows, key = 'issued', dir = 'desc') {
  const [, get, text] = SORTS[key] || SORTS.issued
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b)
    const xe = x == null || x === '', ye = y == null || y === ''
    if (xe || ye) { if (xe && ye) return Number(b.id) - Number(a.id); return xe ? 1 : -1 }
    const c = text ? collator.compare(String(x), String(y)) : x - y
    return c ? c * sign : Number(b.id) - Number(a.id)
  })
}

/**
 * The list as the table shows it: the jobs that need a look first (the one waiting longest on top, whatever the sort), then the rest in the
 * chosen order. With `pin` off nothing is lifted. Returns { pinned, rest }.
 */
export function arrange(rows, { sort = 'issued', dir = 'desc', pin = true } = {}) {
  const pinned = pin ? rows.filter((r) => r.look).sort((a, b) => (a.issued ?? 0) - (b.issued ?? 0) || Number(a.id) - Number(b.id)) : []
  const lifted = new Set(pinned.map((r) => r.id))
  return { pinned, rest: sortRows(rows.filter((r) => !lifted.has(r.id)), sort, dir) }
}

/** The counts for the strip above the table. */
export function summarise(rows) {
  const n = { total: rows.length, look: 0, pending: 0, progress: 0, stale: 0, unassigned: 0 }
  for (const r of rows) {
    if (r.look) n.look++
    if (r.stage === 'Pending') n.pending++
    if (r.stage === 'Progress') n.progress++
    if (r.stale) n.stale++
    if (r.unassigned) n.unassigned++
  }
  return n
}

// ── Reading from Simpro ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const PAGE = 250
export const MAX_PAGES = 8
export const COMPLETE_SHOWN = 250
/** What to ask for, best first: a Simpro that refuses a column gets the next shorter list, and the page says what it couldn't show. */
export const COLUMN_SETS = [
  { columns: 'ID,Name,Customer,Site,Stage,Status,DateIssued,DueDate,DateModified,Technicians', technicians: true, modified: true },
  { columns: 'ID,Name,Customer,Site,Stage,Status,DateIssued,DueDate,Technicians', technicians: true, modified: false },
  { columns: 'ID,Name,Customer,Site,Stage,Status,DateIssued', technicians: false, modified: false },
]

const jobsPath = (companyId, columns, stage, page, newestFirst) =>
  `/companies/${companyId}/jobs/?columns=${columns}&pageSize=${PAGE}&Stage=${stage}${newestFirst ? '&orderby=-ID' : ''}${page > 1 ? `&page=${page}` : ''}`

/**
 * Every job in the given stages, as dashRow()s. `Complete` is only the newest COMPLETE_SHOWN (there are thousands); the open stages are read
 * whole, a page of 250 at a time. Returns { rows, capped, columns: the column set that worked } (`capped` is true when more jobs exist than
 * were read). Throws SendError when Simpro answered none of it.
 */
export async function loadDashboardJobs(call, companyId, stages = OPEN_STAGES) {
  let set = 0
  const rows = []
  let capped = false
  for (const stage of stages) {
    const newest = stage === 'Complete'
    for (let page = 1; page <= (newest ? 1 : MAX_PAGES); page++) {
      let r
      for (;;) {
        r = await call('GET', jobsPath(companyId, COLUMN_SETS[set].columns, stage, page, newest))
        // A refused way of asking (a column this Simpro hasn't got) is retried with fewer columns, once decided for the whole read.
        if (!ok(r) && r.status >= 400 && r.status < 500 && page === 1 && set < COLUMN_SETS.length - 1 && !rows.length) { set++; continue }
        break
      }
      if (!ok(r) || !Array.isArray(r.data)) throw new SendError(`Jobs: ${simproErr(r)}`, r.status >= 500 || r.status === 429)
      const got = r.data.filter((j) => j && j.ID)
      rows.push(...got.map(dashRow))
      if (r.data.length < PAGE) break
      if (newest || page === MAX_PAGES) { capped = true; break }
    }
  }
  const seen = new Set()
  return { rows: rows.filter((r) => !seen.has(r.id) && seen.add(r.id)), capped, columns: COLUMN_SETS[set] }
}

/** The jobs that have these staff on them, read fresh (used to check an assignment took). Returns the ids, or null if Simpro won't say. */
export async function readTechnicians(call, companyId, jobId) {
  const r = await call('GET', `/companies/${companyId}/jobs/${jobId}`)
  if (!ok(r) || !r.data || typeof r.data !== 'object') return null
  return technicianIds(r.data)
}
