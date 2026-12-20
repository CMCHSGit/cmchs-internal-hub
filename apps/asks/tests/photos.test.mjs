// npm test -w apps/asks — pasting pictures into the comment box (src/photos.js):
// which files on a clipboard count as pictures, without adding one twice or touching text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { imagesFromClipboard } from '../src/photos.js'

const file = (name, type) => ({ name, type })
const item = (kind, type, f) => ({ kind, type, getAsFile: () => f })

test('a pasted screenshot (Chrome and Edge put it in items) is picked out', () => {
  const shot = file('image.png', 'image/png')
  assert.deepEqual(imagesFromClipboard({ items: [item('file', 'image/png', shot)], files: [shot], types: ['Files'] }), [shot])
})

test('it is not counted twice when it is in both items and files', () => {
  const shot = file('image.png', 'image/png')
  assert.equal(imagesFromClipboard({ items: [item('file', 'image/png', shot)], files: [shot] }).length, 1)
})

test('Firefox and Safari: no usable items, the pictures are in files', () => {
  const a = file('a.png', 'image/png')
  const b = file('b.jpg', 'image/jpeg')
  assert.deepEqual(imagesFromClipboard({ items: [], files: [a, b] }), [a, b])
  assert.deepEqual(imagesFromClipboard({ files: [a] }), [a])
})

test('several pictures are all returned, in order', () => {
  const a = file('a.png', 'image/png')
  const b = file('b.png', 'image/png')
  assert.deepEqual(imagesFromClipboard({ items: [item('file', 'image/png', a), item('file', 'image/png', b)] }), [a, b])
})

test('text alongside a picture: only the picture is returned, the text is left for the box', () => {
  const shot = file('image.png', 'image/png')
  const out = imagesFromClipboard({
    items: [item('string', 'text/plain', null), item('string', 'text/html', null), item('file', 'image/png', shot)],
    types: ['text/plain', 'text/html', 'Files'],
  })
  assert.deepEqual(out, [shot])
})

test('plain text, or nothing, gives no pictures', () => {
  assert.deepEqual(imagesFromClipboard({ items: [item('string', 'text/plain', null)], files: [], types: ['text/plain'] }), [])
  assert.deepEqual(imagesFromClipboard({}), [])
  assert.deepEqual(imagesFromClipboard(null), [])
  assert.deepEqual(imagesFromClipboard(undefined), [])
})

test('a file that is not a picture is not picked up as one', () => {
  const pdf = file('quote.pdf', 'application/pdf')
  assert.deepEqual(imagesFromClipboard({ items: [item('file', 'application/pdf', pdf)], files: [pdf] }), [])
})

test('an item that gives no file is skipped', () => {
  const shot = file('image.png', 'image/png')
  assert.deepEqual(imagesFromClipboard({ items: [item('file', 'image/png', null), item('file', 'image/png', shot)] }), [shot])
})
