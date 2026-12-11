// npm test -w apps/hub — the white margin finder behind the Enquiries picture viewer (pictureTrim.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contentRect, scaleRect, worthTrimming } from '../src/pictureTrim.js'

/** A w x h picture, white, with a dark block at (bx, by) of bw x bh. */
function picture(w, h, bx, by, bw, bh, grey = 40) {
  const d = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = grey }
  return d
}

test('the content is found inside a white margin, with a little margin kept', () => {
  const r = contentRect(picture(100, 100, 20, 10, 50, 40), 100, 100, 0)
  assert.deepEqual(r, { x: 20, y: 10, w: 50, h: 40 })
  const padded = contentRect(picture(100, 100, 20, 10, 50, 40), 100, 100, 0.02)
  assert.deepEqual(padded, { x: 18, y: 8, w: 54, h: 44 })
})

test('a white band under the page (a screenshot with blank space) is cut away', () => {
  const r = contentRect(picture(100, 150, 0, 0, 100, 70), 100, 150, 0)
  assert.deepEqual(r, { x: 0, y: 0, w: 100, h: 70 })
  assert.equal(worthTrimming(r, 100, 150), true)
})

test('a light grey page (not white) counts as content, so it is not cut off', () => {
  assert.deepEqual(contentRect(picture(10, 10, 0, 0, 10, 10, 244), 10, 10, 0), { x: 0, y: 0, w: 10, h: 10 })
})

test('see-through pixels count as background', () => {
  const d = new Uint8ClampedArray(4 * 4 * 4) // all zero: fully transparent
  assert.equal(contentRect(d, 4, 4), null)
})

test('a blank picture has no content', () => {
  assert.equal(contentRect(new Uint8ClampedArray(25 * 4).fill(255), 5, 5), null)
  assert.equal(worthTrimming(null, 5, 5), false)
})

test('a picture that is nearly all content is left alone', () => {
  const r = contentRect(picture(100, 100, 1, 1, 98, 98), 100, 100, 0.02)
  assert.equal(worthTrimming(r, 100, 100), false)
})

test('a rectangle from a small copy scales back to the full picture and never leaves it', () => {
  assert.deepEqual(scaleRect({ x: 10, y: 20, w: 100, h: 50 }, 0.25, 4000, 3000), { x: 40, y: 80, w: 400, h: 200 })
  assert.deepEqual(scaleRect({ x: 0, y: 0, w: 320, h: 200 }, 0.08, 4000, 2500), { x: 0, y: 0, w: 4000, h: 2500 })
})
