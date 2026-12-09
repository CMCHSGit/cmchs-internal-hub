/* What the IMPAX reader works out from the lines (parse.js), for troubleshooting:
   - kinds: lines that say the same thing (same level, program, source and pattern), with how many, first and last seen;
   - activity: lines and errors per time step, for the chart;
   - quiet periods: stretches with no line at all (IMPAX writes all the time, so a long silence is worth a look);
   - start / stop lines: info, warning, error and A lines that say a thing started, stopped, restarted and so on.
     (Restarts can't be told from the number in brackets: the busy programs write under hundreds of them, so it is
     a thread, not a process.)
   Pure functions on the parsed lines, so they are tested without a browser. */
import { LEVEL_ORDER, patternOf } from './parse.js'

/** Groups lines into kinds. Each line gets `kind` (an index into the result). Kinds are sorted by count, most first. */
export function groupKinds(lines) {
  const by = new Map()
  const kinds = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const pattern = patternOf(l.msg)
    const key = l.lvl + '\u0001' + l.prog + '\u0001' + l.src + '\u0001' + pattern
    let k = by.get(key)
    if (k === undefined) {
      k = kinds.length
      by.set(key, k)
      kinds.push({ lvl: l.lvl, prog: l.prog, src: l.src, pattern, count: 0, first: l.t, last: l.t, idx: [] })
    }
    const kd = kinds[k]
    kd.count++
    kd.idx.push(i)
    if (l.t < kd.first) kd.first = l.t
    if (l.t > kd.last) kd.last = l.t
    l.kind = k
  }
  // sort by count (most first), keeping each line's `kind` pointing at the right one
  const order = kinds.map((_, i) => i).sort((a, b) => kinds[b].count - kinds[a].count || kinds[a].first - kinds[b].first)
  const newIndex = new Int32Array(kinds.length)
  order.forEach((old, i) => { newIndex[old] = i })
  for (const l of lines) l.kind = newIndex[l.kind]
  return order.map((old, i) => ({ ...kinds[old], id: i }))
}

const STEPS = [1, 5, 15, 30, 60, 180, 360, 720, 1440].map(m => m * 60e3)

/** A time step giving at most `max` bars over [from, to]. */
export function stepFor(from, to, max = 240) {
  const span = Math.max(1, to - from)
  return STEPS.find(s => span / s <= max) || Math.ceil(span / max / 864e5) * 864e5
}

/** Lines and errors per time step: `{ step, start, bars: [{ t, lines, errors }] }`. `pick` (optional) counts only some lines. */
export function activity(lines, from, to, step = stepFor(from, to), pick = null) {
  const start = Math.floor(from / step) * step
  const n = Math.max(1, Math.floor((to - start) / step) + 1)
  const total = new Uint32Array(n), errs = new Uint32Array(n)
  for (const l of lines) {
    if (!Number.isFinite(l.t) || (pick && !pick(l))) continue
    const b = Math.floor((l.t - start) / step)
    if (b < 0 || b >= n) continue
    total[b]++
    if (l.lvl === 'ERROR') errs[b]++
  }
  const bars = []
  for (let i = 0; i < n; i++) bars.push({ t: start + i * step, lines: total[i], errors: errs[i] })
  return { step, start, bars }
}

/** How many of one kind's lines fall in each of `n` equal parts of [from, to] (the little chart in the tables). */
export function spread(kind, lines, from, to, n = 24) {
  const out = new Uint32Array(n)
  const span = Math.max(1, to - from)
  for (const i of kind.idx) {
    const b = Math.min(n - 1, Math.max(0, Math.floor(((lines[i].t - from) / span) * n)))
    out[b]++
  }
  return out
}

/** Stretches of at least `minMs` with no line: `[{ from, to, ms, before, after }]` (before/after are line indexes). */
export function quietPeriods(lines, minMs) {
  const out = []
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1].t, b = lines[i].t
    if (Number.isFinite(a) && Number.isFinite(b) && b - a >= minMs) out.push({ from: a, to: b, ms: b - a, before: i - 1, after: i })
  }
  return out
}

/* Start and stop wording. Only lines above debug level count: debug lines say "starting" thousands of times a day
   (7,294 in the first log, against 65 info lines). */
const START_STOP = /\b(start(?:ing|ed|up)?|stop(?:ping|ped)?|shut ?down|shutting down|restart(?:ing|ed)?|initiali[sz](?:ing|ed)|terminat(?:ing|ed)|exit(?:ing|ed)?|launch(?:ing|ed)?)\b/i

/** Is this a start / stop line? (not debug, and says start, stop, shut down, restart, initialise, terminate, exit, launch) */
export const isStartStop = (l) => l.lvl !== 'DEBUG' && START_STOP.test(l.msg)

/** Indexes of the start / stop lines. */
export function startStops(lines) {
  const out = []
  for (let i = 0; i < lines.length; i++) if (isStartStop(lines[i])) out.push(i)
  return out
}

/** Lines, errors and the levels in use per program: `[{ name, lines, errors }]`, most lines first. */
export function programs(lines) {
  const m = new Map()
  for (const l of lines) {
    const name = l.prog || '(none)'
    let p = m.get(name)
    if (!p) m.set(name, (p = { name, lines: 0, errors: 0 }))
    p.lines++
    if (l.lvl === 'ERROR') p.errors++
  }
  return [...m.values()].sort((a, b) => b.lines - a.lines)
}

/** Lines per level, in the order the page shows them: `[{ lvl, count }]` (only levels that are there). */
export function levels(lines) {
  const m = new Map()
  for (const l of lines) m.set(l.lvl, (m.get(l.lvl) || 0) + 1)
  const known = LEVEL_ORDER.filter(lv => m.has(lv)).map(lv => ({ lvl: lv, count: m.get(lv) }))
  const other = [...m].filter(([lv]) => !LEVEL_ORDER.includes(lv)).map(([lvl, count]) => ({ lvl, count }))
  return [...known, ...other]
}

/** First and last time in the lines (they are in time order once merged). */
export function spanOf(lines) {
  let a = Infinity, b = -Infinity
  for (const l of lines) if (Number.isFinite(l.t)) { if (l.t < a) a = l.t; if (l.t > b) b = l.t }
  return a <= b ? { from: a, to: b } : null
}

/** "3 h 12 min", "45 s" */
export function fmtDuration(ms) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60), r = m % 60
  if (h < 48) return r ? `${h} h ${r} min` : `${h} h`
  const d = Math.floor(h / 24), rh = h % 24
  return rh ? `${d} d ${rh} h` : `${d} d`
}
