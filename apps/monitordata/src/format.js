/* Times, numbers and files for the Monitor Data Review pages.

   Times are milliseconds on the monitor's own clock: shown with UTC getters so no
   time zone or daylight saving is applied (the monitor's clock is what it is). */

/** On every box a person types patient details into: the browser and password managers (LastPass, 1Password, Bitwarden,
    Dashlane) are asked not to fill it, keep what was typed, or put their icon in it. */
export const NO_FILL = { autoComplete: 'off', 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const p2 = (n) => String(n).padStart(2, '0')

export const fmtDate = (ms) => { const d = new Date(ms); return `${p2(d.getUTCDate())}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}` }
export const fmtClock = (ms, secs = true) => { const d = new Date(ms); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${secs ? ':' + p2(d.getUTCSeconds()) : ''}` }
export const fmtTime = (ms, secs = true) => ms == null ? '' : `${fmtDate(ms)} ${fmtClock(ms, secs)}`

/** A `datetime-local` value for a time, and back (both on the monitor's clock). */
export const toInput = (ms) => new Date(ms).toISOString().slice(0, 19)
export const fromInput = (s) => { if (!s) return NaN; const t = Date.parse(s.length === 16 ? s + ':00Z' : s + 'Z'); return t }

export function fmtSpan(ms) {
  const s = Math.round(ms / 1000)
  if (s < 120) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 120) return `${m} min`
  const h = Math.floor(m / 60), mm = m % 60
  if (h < 48) return mm ? `${h} h ${p2(mm)} min` : `${h} h`
  const d = Math.floor(h / 24), hh = h % 24
  return hh ? `${d} days ${hh} h` : `${d} days`
}

export const fmtVal = (v, digits = 0) => (v == null || Number.isNaN(v) ? '' : Number(v).toFixed(digits))

export function csvCell(v) {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export const csv = (rows) => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'

/** Hands the person a file they asked for (an export of what they are looking at). */
export function download(name, text, type = 'text/csv', bom = true) {
  // The BOM keeps Excel reading accented letters as UTF-8.
  const blob = new Blob(bom ? ['﻿', text] : [text], { type: type + ';charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** A file name from the patient and what it holds, without characters Windows refuses. */
export const fileName = (who, what) => `${(who || 'Monitor export').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${what}.csv`

/** First index with times[i] >= t (times ascending). */
export function lowerBound(times, t) {
  let lo = 0, hi = times.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] < t) lo = mid + 1; else hi = mid }
  return lo
}

/** "Nice" tick steps for a time axis, in ms. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800].map(s => s * 1000)
export function timeTicks(from, to, maxTicks) {
  const span = to - from
  const step = STEPS.find(s => span / s <= maxTicks) || STEPS[STEPS.length - 1]
  const out = []
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t)
  return { step, ticks: out }
}

/** Round numbers for a value axis. */
export function niceTicks(min, max, count = 3) {
  const span = max - min || 1
  const raw = span / count
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= count) || 10 * mag
  const out = []
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10))
  return out
}
