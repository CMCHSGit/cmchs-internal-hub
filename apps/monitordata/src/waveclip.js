/* The arithmetic behind the Waveforms view (WaveformsView.jsx), kept apart so it can be tested: the extent of a clip,
   the window shown, the sample range inside a window, the vertical range for a strip, and a two-click measure.
   A wave is { label, rate (samples a second), samples, start (seconds from the event) }. */

/** Where a clip starts and ends, in seconds from the event, over all its channels. */
export function clipExtent(waves) {
  if (!waves.length) return { lo: 0, hi: 0 }
  return { lo: Math.min(...waves.map(w => w.start)), hi: Math.max(...waves.map(w => w.start + w.samples.length / w.rate)) }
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
