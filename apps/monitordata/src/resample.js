/* Trend resolutions the export doesn't keep (Mindray's 5, 15, 30 and 60 minutes): a value every so many minutes on
   the monitor's clock (on the hour, :15, :30…), each the latest reading at or before that moment, as Mindray's
   tabular trends show it. A moment with no reading close enough before it (the monitor was off) stays empty. Tested
   in tests/setup.test.mjs. */
import { lowerBound } from './format.js'

export function resample(data, sec) {
  if (!data || !data.times.length) return null
  const step = sec * 1000, times = data.times
  const first = Math.ceil(times[0] / step) * step, last = times[times.length - 1]
  const n = Math.max(0, Math.floor((last - first) / step) + 1)
  const out = { interval: sec, times: new Float64Array(n), values: {}, flags: {}, nibp: data.nibp || [] }
  const idx = new Int32Array(n)
  for (let k = 0; k < n; k++) {
    const T = first + k * step
    out.times[k] = T
    const i = lowerBound(times, T + 1) - 1
    const own = i >= 0 ? (data.step ? data.step[i] : data.interval) || 1 : 1
    idx[k] = i >= 0 && T - times[i] <= Math.max(2 * own, 60) * 1000 ? i : -1
  }
  for (const key of Object.keys(data.values)) {
    const v = new Float64Array(n), f = new Uint8Array(n), src = data.values[key], fl = data.flags[key]
    for (let k = 0; k < n; k++) { const i = idx[k]; v[k] = i < 0 ? NaN : src[i]; f[k] = i < 0 || !fl ? 0 : fl[i] }
    out.values[key] = v; out.flags[key] = f
  }
  return out
}

const cache = new WeakMap()
/** `resample` kept per patient, so switching back to a resolution is instant. */
export function resampled(combined, sec) {
  if (!combined) return null
  let m = cache.get(combined)
  if (!m) { m = new Map(); cache.set(combined, m) }
  if (!m.has(sec)) m.set(sec, resample(combined, sec))
  return m.get(sec)
}
