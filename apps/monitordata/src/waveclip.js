/* The arithmetic behind the Waveforms view (WaveformsView.jsx), kept apart so it can be tested: the extent of a clip,
   the window shown, the sample range inside a window, the vertical range for a strip, and a two-click measure.
   A wave is { label, rate (samples a second), samples, start (seconds from the event) }. */

/** Where a clip starts and ends, in seconds from the event, over all its channels. */
export function clipExtent(waves) {
  if (!waves.length) return { lo: 0, hi: 0 }
  return { lo: Math.min(...waves.map(w => w.start)), hi: Math.max(...waves.map(w => w.start + w.samples.length / w.rate)) }
}

/** Mindray's Alarm Review draws each clip from 5 s before the event to 3 s after (its screen, 21-Dec-2026). */
export const MINDRAY_WINDOW = { w0: -5, w1: 3 }

/** The time every channel of a clip covers (their overlap), so the strips line up; the whole extent if they don't overlap. */
export function commonSpan(waves) {
  if (!waves.length) return { w0: 0, w1: 0 }
  const w0 = Math.max(...waves.map(w => w.start)), w1 = Math.min(...waves.map(w => w.start + w.samples.length / w.rate))
  if (w1 > w0) return { w0, w1 }
  const e = clipExtent(waves)
  return { w0: e.lo, w1: e.hi }
}

/** The part of a channel between two times (seconds from the event), as a wave of its own. */
export function cutWave(w, w0, w1) {
  const n = w.samples.length
  const a = Math.min(n, Math.max(0, Math.floor((w0 - w.start) * w.rate))), z = Math.max(a, Math.min(n, Math.ceil((w1 - w.start) * w.rate)))
  return { ...w, samples: w.samples.subarray ? w.samples.subarray(a, z) : w.samples.slice(a, z), start: w.start + a / w.rate }
}

/**
 * An SVG path for a channel drawn between times t0 and t1 across `width` pixels, `yOf` turning a sample into a y.
 * One low/high pair a pixel column when there are more samples than pixels, so the path stays small.
 */
export function wavePath(w, t0, t1, width, yOf) {
  const n = w.samples.length, span = t1 - t0
  if (!n || !(span > 0)) return ''
  const xOf = (s) => ((s - t0) / span) * width
  const idx = (t) => Math.floor((t - w.start) * w.rate)
  let d = ''
  if ((span * w.rate) / width <= 1) {
    for (let k = Math.max(0, idx(t0)); k < Math.min(n, idx(t1) + 2); k++) d += (d ? 'L' : 'M') + xOf(w.start + k / w.rate).toFixed(1) + ',' + yOf(w.samples[k]).toFixed(1)
    return d
  }
  for (let c = 0; c < width; c++) {
    const a = Math.max(0, idx(t0 + (c / width) * span)), z = Math.min(n, idx(t0 + ((c + 1) / width) * span))
    let lo = Infinity, hi = -Infinity
    for (let k = a; k < z; k++) { const v = w.samples[k]; if (v < lo) lo = v; if (v > hi) hi = v }
    if (lo !== Infinity) d += (d ? 'L' : 'M') + c + ',' + yOf(hi).toFixed(1) + 'L' + c + ',' + yOf(lo).toFixed(1)
  }
  return d
}

/** The window shown: the whole clip, or `span` seconds starting at `from`, kept inside the clip. */
export function windowOf(ext, span, from) {
  const full = ext.hi - ext.lo
  if (!span || span >= full) return { w0: ext.lo, w1: ext.hi }
  const w0 = Math.min(Math.max(from, ext.lo), ext.hi - span)
  return { w0, w1: w0 + span }
}

/** Lowest and highest sample between two times (seconds from the event); null if none fall inside. */
export function rangeOf(w, a, z) {
  const n = w.samples.length
  const i0 = Math.max(0, Math.floor((a - w.start) * w.rate)), i1 = Math.min(n, Math.ceil((z - w.start) * w.rate) + 1)
  let lo = Infinity, hi = -Infinity
  for (let k = i0; k < i1; k++) { const v = w.samples[k]; if (v < lo) lo = v; if (v > hi) hi = v }
  return lo === Infinity ? null : { lo, hi }
}

/** The vertical range for a strip: fitted to the clip or the window, then narrowed around its middle by a zoom. */
export function yRange(w, mode, a, z) {
  let r = rangeOf(w, mode === 'window' ? a : w.start, mode === 'window' ? z : w.start + w.samples.length / w.rate) || { lo: 0, hi: 1 }
  let { lo, hi } = r
  if (hi - lo < 1) { lo -= 1; hi += 1 }
  const gain = mode === '2' ? 2 : mode === '4' ? 4 : 1
  const mid = (lo + hi) / 2, half = ((hi - lo) / 2) / gain
  const pad = half * 0.08
  return { lo: mid - half - pad, hi: mid + half + pad }
}

/** The measure between two clicks: milliseconds, and the rate that interval would make per minute. */
export function measure(marks) {
  if (marks.length < 2) return null
  const d = Math.abs(marks[1] - marks[0])
  return d > 0 ? { ms: Math.round(d * 1000), perMin: Math.round(60 / d) } : null
}
