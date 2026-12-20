// npm test --prefix apps/monitordata: the arithmetic behind the Waveforms view (src/waveclip.js), on made-up samples.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MINDRAY_WINDOW, clipExtent, commonSpan, cutWave, measure, rangeOf, wavePath, windowOf, yRange } from '../src/waveclip.js'

const wave = (label, rate, samples, start = -(samples.length / rate) / 2) => ({ label, rate, samples: Int16Array.from(samples), start })
const ecg = wave('II', 256, Array.from({ length: 4096 }, (_, k) => (k % 256 === 128 ? 1000 : 0))) // 16 s, a beat every second
const pleth = wave('Pleth', 60, Array.from({ length: 960 }, (_, k) => 500 + (k % 60)))

test('a clip runs from the earliest start to the latest end over all its channels', () => {
  assert.deepEqual(clipExtent([ecg, pleth]), { lo: -8, hi: 8 })
  assert.deepEqual(clipExtent([wave('X', 100, [1, 2, 3], 1)]), { lo: 1, hi: 1.03 })
  assert.deepEqual(clipExtent([]), { lo: 0, hi: 0 })
})

test('the window is the whole clip, or a span kept inside it', () => {
  const ext = { lo: -8, hi: 8 }
  assert.deepEqual(windowOf(ext, 0, 3), { w0: -8, w1: 8 })
  assert.deepEqual(windowOf(ext, 16, 3), { w0: -8, w1: 8 })
  assert.deepEqual(windowOf(ext, 4, -2), { w0: -2, w1: 2 })
  assert.deepEqual(windowOf(ext, 4, -50), { w0: -8, w1: -4 })
  assert.deepEqual(windowOf(ext, 4, 50), { w0: 4, w1: 8 })
})

test('the range inside a window reads only the samples in it', () => {
  assert.deepEqual(rangeOf(ecg, -8, 8), { lo: 0, hi: 1000 })
  assert.deepEqual(rangeOf(ecg, -7.9, -7.6), { lo: 0, hi: 0 })        // between beats
  assert.deepEqual(rangeOf(wave('X', 10, [5, 6, 7], 0), 5, 6), null)   // outside the clip
  assert.deepEqual(rangeOf(pleth, -8, -7), { lo: 500, hi: 559 })
})

test('the vertical range fits the clip or the window, and zoom narrows it around the middle', () => {
  const clip = yRange(ecg, 'clip', -1, 1)
  assert.ok(clip.lo < 0 && clip.hi > 1000)
  const flat = yRange(ecg, 'window', -7.9, -7.6)          // flat between beats: never a zero-height range
  assert.ok(flat.hi - flat.lo >= 2)
  const z2 = yRange(ecg, '2', 0, 0), z4 = yRange(ecg, '4', 0, 0)
  assert.ok(Math.abs((z2.hi - z2.lo) - (clip.hi - clip.lo) / 2) < 1e-6)
  assert.ok(Math.abs((z4.hi - z4.lo) - (clip.hi - clip.lo) / 4) < 1e-6)
  assert.ok(Math.abs((z2.lo + z2.hi) / 2 - (clip.lo + clip.hi) / 2) < 1e-6, 'zoom keeps the middle')
})

test('two marks give the time between them and the rate that makes', () => {
  assert.equal(measure([]), null)
  assert.equal(measure([1]), null)
  assert.equal(measure([2, 2]), null)
  assert.deepEqual(measure([0, 1]), { ms: 1000, perMin: 60 })
  assert.deepEqual(measure([1.5, 0.5]), { ms: 1000, perMin: 60 })
  assert.deepEqual(measure([0, 0.8]), { ms: 800, perMin: 75 })
})

test('the alarm view: Mindray’s 5 s before to 3 s after, the span all channels share, and a channel cut to a window', () => {
  assert.deepEqual(MINDRAY_WINDOW, { w0: -5, w1: 3 })
  const long = wave('Resp', 256, Array.from({ length: 8192 }, () => 0)) // 32 s, -16 to +16
  assert.deepEqual(commonSpan([ecg, long, pleth]), { w0: -8, w1: 8 })
  assert.deepEqual(commonSpan([wave('A', 10, [1, 2], 0), wave('B', 10, [1, 2], 5)]), { w0: 0, w1: 5.2 }) // no overlap: the whole extent
  const cut = cutWave(ecg, -5, 3)
  assert.equal(cut.start, -5)
  assert.equal(cut.samples.length, 8 * 256)
  assert.equal(cut.samples[128], 1000) // the beat half a second in
  assert.equal(cutWave(ecg, 20, 30).samples.length, 0)
  assert.equal(cutWave({ ...ecg, samples: [...ecg.samples] }, -5, 3).samples.length, 8 * 256) // plain arrays too
})

test('a channel drawn over a window: one low/high pair a pixel column, points when samples are few', () => {
  const d = wavePath(ecg, -5, 3, 100, (v) => -v)
  assert.equal((d.match(/M|L/g) || []).length, 200) // 20 samples a column, a pair for each of 100 columns
  assert.ok(d.startsWith('M0,'))
  const few = wavePath(wave('X', 1, [1, 2, 3, 4], 0), 0, 4, 100, (v) => v)
  assert.equal(few, 'M0.0,1.0L25.0,2.0L50.0,3.0L75.0,4.0')
  assert.equal(wavePath(ecg, 3, 3, 100, (v) => v), '')
})
