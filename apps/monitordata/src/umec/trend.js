/* Trend files: trend_1s (the last hour), trend_5s (about 4 hours), trend_1m
   (about 5 days) and trend_10m (about 50 days). A 36-byte header (record count
   kept, record size at 0x10, seconds between records at 0x14), then records
   oldest first: sequence number, time, and every module's parameters (see
   modules.js). Values become numbers in their units; "no value" becomes NaN. */
import { i16, i32, u32, looksLikeTime } from './bin.js'
import { trendLayout } from './modules.js'
import { paramFor, INTERNAL_ID, NIBP_TIME } from './labels.js'

export const TREND_FILES = [['trend_1s', 1], ['trend_5s', 5], ['trend_1m', 60], ['trend_10m', 600]]
const HEADER = 36

/** The monitor writes these for "no value"; -100 is a real value only on a parameter with a scale of 100 or more (ST in mV x 100). */
export const noValue = (v, param) => v === param.init || v === -32768 || v === -1000 || (v === -100 && param.scale <= 10)

/** Every parameter a trend record holds that can be shown: the named ones, then any other with its own id. */
export function trendColumns(mods) {
  const layout = trendLayout(mods)
  const cols = []
  for (const e of layout.entries) {
    const p = paramFor(e.mod.type, e.param.id, e.pos)
    if (p) { if (!cols.some(c => c.key === p.key)) cols.push({ ...p, scale: e.param.scale, entry: e }) }
    else if (e.param.id !== INTERNAL_ID && e.mod.type !== INTERNAL_ID) {
      cols.push({ key: `m${e.mod.slot}-${e.pos}`, label: `Module ${e.mod.type} · ${e.param.id}`, unit: '', group: 'Other', unnamed: true, scale: e.param.scale, entry: e })
    }
  }
  const nibpTime = ['lo', 'hi'].map(k => layout.entries.find(e => e.mod.type === NIBP_TIME.type && e.pos === NIBP_TIME[k]))
  return { layout, cols, nibpTime: nibpTime.every(Boolean) ? nibpTime : null }
}

/**
 * One trend file → `{ interval, times: Float64Array (ms, monitor clock), values: { key: Float64Array }, flags: { key: Uint8Array }, nibp: [...] }`.
 * Throws when the record size does not match the module list: better no trend than numbers in the wrong columns.
 */
export function parseTrend(b, columns) {
  if (b.length < HEADER) return null
  const recSize = i32(b, 0x10), interval = i32(b, 0x14)
  const spare = recSize - columns.layout.end
  if (!(recSize > 0) || spare < 0 || spare > 8) throw new Error(`the trend records (${recSize} bytes) don't match this monitor's module list (${columns.layout.end} bytes)`)
  const total = Math.max(0, Math.floor((b.length - HEADER) / recSize))
  const times = new Float64Array(total)
  const values = {}, flags = {}
  for (const c of columns.cols) { values[c.key] = new Float64Array(total).fill(NaN); flags[c.key] = new Uint8Array(total) }
  const nibp = []
  let k = 0, lastNibp = 0
  for (let r = 0; r < total; r++) {
    const o = HEADER + r * recSize
    const t = u32(b, o + 4)
    if (!looksLikeTime(t)) continue
    times[k] = t * 1000
    for (const c of columns.cols) {
      const e = c.entry, p = o + e.at
      const v = e.width === 5 ? i32(b, p) : i16(b, p)
      values[c.key][k] = noValue(v, e.param) ? NaN : v / e.param.scale
      flags[c.key][k] = b[p + e.width - 1]
    }
    if (columns.nibpTime) {
      const [lo, hi] = columns.nibpTime.map(e => i16(b, o + e.at) & 0xffff)
      const nt = ((hi << 16) | lo) >>> 0
      if (looksLikeTime(nt) && nt !== lastNibp) {
        lastNibp = nt
        const get = (key) => values[key] ? values[key][k] : NaN
        const S = get('NIBP-S'), M = get('NIBP-M'), D = get('NIBP-D')
        if (!(isNaN(S) && isNaN(M) && isNaN(D))) nibp.push({ t: nt * 1000, S, M, D, flags: ['NIBP-S', 'NIBP-M', 'NIBP-D'].map(key => flags[key] ? flags[key][k] : 0) })
      }
    }
    k++
  }
  const cut = (a) => a.subarray(0, k)
  for (const key of Object.keys(values)) { values[key] = cut(values[key]); flags[key] = cut(flags[key]) }
  return { interval, times: cut(times), values, flags, nibp }
}

/**
 * Several resolutions as one timeline: the finest everywhere it exists, coarser
 * ones only before it starts (trend_1s holds the last hour, trend_1m the days before).
 */
export function combineTrends(trends) {
  const list = trends.filter(t => t && t.times.length).sort((a, b) => a.interval - b.interval)
  if (!list.length) return null
  const keys = Object.keys(list[0].values)
  const pick = [] // [trend, from, to) ranges, newest resolution first
  let before = Infinity
  for (const t of list) {
    let n = 0
    while (n < t.times.length && t.times[n] < before) n++
    if (n) pick.push([t, 0, n])
    before = Math.min(before, t.times[0])
  }
  pick.reverse() // oldest (coarsest) first
  const total = pick.reduce((s, [, a, z]) => s + z - a, 0)
  const times = new Float64Array(total), values = {}, flags = {}, step = new Float64Array(total)
  for (const key of keys) { values[key] = new Float64Array(total); flags[key] = new Uint8Array(total) }
  let at = 0
  for (const [t, a, z] of pick) {
    times.set(t.times.subarray(a, z), at)
    step.fill(t.interval, at, at + z - a)
    for (const key of keys) { values[key].set(t.values[key].subarray(a, z), at); flags[key].set(t.flags[key].subarray(a, z), at) }
    at += z - a
  }
  return { interval: 0, times, values, flags, step, nibp: list.flatMap(t => t.nibp) }
}
