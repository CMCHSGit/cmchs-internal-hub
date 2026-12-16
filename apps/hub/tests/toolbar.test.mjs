import test from 'node:test'
import assert from 'node:assert/strict'
import { addId, applyDrop, cleanLayout, defaultLayout, idsIn, nudge, removeAt, renameFolder, takeOut, ungroup, MAX_ENTRIES } from '../src/toolbar-ops.js'

const KNOWN = new Set(['home', 'schedule', 'people', 'asks', 'service', 'qr', 'ansur', 'teams'])
const clean = raw => cleanLayout(raw, KNOWN)

test('cleanLayout keeps known ids once, drops unknown ones and falls back to box / full', () => {
  const out = clean({ items: ['home', 'home', 'nope', 7, 'asks'], search: 'x', account: 'y' })
  assert.deepEqual(out, { items: ['home', 'asks'], search: 'box', account: 'full' })
  assert.deepEqual(clean(null), { items: [], search: 'box', account: 'full' })
  assert.equal(clean({ items: [], search: 'icon', account: 'icon' }).search, 'icon')
})

test('cleanLayout: folders need two tools, are named, and never hold the Service menu or repeat a tool', () => {
  const out = clean({ items: ['home', { folder: '  My   tools ', items: ['qr', 'ansur', 'service', 'home'] }, { folder: 'Lonely', items: ['teams'] }, { folder: 'Empty', items: [] }] })
  assert.deepEqual(out.items, ['home', { folder: 'My tools', items: ['qr', 'ansur'] }, 'teams'])
  assert.equal(clean({ items: [{ folder: '', items: ['qr', 'ansur'] }] }).items[0].folder, 'Folder')
  assert.equal(clean({ items: [{ folder: 'x'.repeat(60), items: ['qr', 'ansur'] }] }).items[0].folder.length, 24)
})

test('cleanLayout caps the number of entries', () => {
  const big = new Set(Array.from({ length: 80 }, (_, i) => 't' + i))
  assert.equal(cleanLayout({ items: [...big] }, big).items.length, MAX_ENTRIES)
})

test('dropping before / after reorders', () => {
  const items = ['home', 'schedule', 'people', 'asks']
  assert.deepEqual(applyDrop(items, { i: 0 }, 2, 'after'), ['schedule', 'people', 'home', 'asks'])
  assert.deepEqual(applyDrop(items, { i: 3 }, 0, 'before'), ['asks', 'home', 'schedule', 'people'])
  assert.deepEqual(applyDrop(items, { i: 1 }, 1, 'into'), items) // onto itself: nothing
  assert.deepEqual(items, ['home', 'schedule', 'people', 'asks']) // the input is never changed
})

test('dropping onto a tab\'s middle makes a folder of the two; onto a folder adds to it', () => {
  const made = applyDrop(['home', 'qr', 'ansur'], { i: 2 }, 1, 'into')
  assert.deepEqual(made, ['home', { folder: 'Folder', items: ['qr', 'ansur'] }])
  // the order they already had on the toolbar is kept: dragging the earlier one onto the later one
  assert.deepEqual(applyDrop(['home', 'qr', 'ansur'], { i: 1 }, 2, 'into'), ['home', { folder: 'Folder', items: ['qr', 'ansur'] }])
  const added = applyDrop(['home', { folder: 'Tools', items: ['qr', 'ansur'] }, 'teams'], { i: 2 }, 1, 'into')
  assert.deepEqual(added, ['home', { folder: 'Tools', items: ['qr', 'ansur', 'teams'] }])
  assert.deepEqual(idsIn(added).sort(), ['ansur', 'home', 'qr', 'teams'])
})

test('the Service menu and folders cannot go into a folder: a drop "into" becomes a reorder', () => {
  assert.deepEqual(applyDrop(['home', 'service', 'qr'], { i: 1 }, 2, 'into'), ['home', 'service', 'qr'])
  assert.deepEqual(applyDrop(['home', 'qr', 'service'], { i: 1 }, 2, 'into'), ['home', 'qr', 'service'])
  const f = { folder: 'A', items: ['qr', 'ansur'] }
  assert.deepEqual(applyDrop([f, 'home', { folder: 'B', items: ['teams', 'asks'] }], { i: 0 }, 2, 'into').map(e => e.folder || e), ['home', 'A', 'B'])
})

test('dragging a tool out of a folder onto a tab\'s edge takes it out; a folder left with one tool is just that tool', () => {
  const items = ['home', { folder: 'Tools', items: ['qr', 'ansur'] }, 'asks']
  assert.deepEqual(applyDrop(items, { i: 1, j: 0 }, 2, 'after'), ['home', 'ansur', 'asks', 'qr'])
  assert.deepEqual(takeOut(items, { i: 1, j: 1 }), ['home', 'qr', 'ansur', 'asks'])
  assert.deepEqual(removeAt(items, { i: 1, j: 0 }), ['home', 'ansur', 'asks'])
  assert.deepEqual(removeAt(items, { i: 0 }), [items[1], 'asks'])
})

test('a tool dragged into its own folder stays in it', () => {
  const items = [{ folder: 'Tools', items: ['qr', 'ansur'] }]
  assert.deepEqual(applyDrop(items, { i: 0, j: 0 }, 0, 'into'), [{ folder: 'Tools', items: ['ansur', 'qr'] }])
})

test('addId adds once and stops at the cap', () => {
  assert.deepEqual(addId(['home'], 'qr'), ['home', 'qr'])
  assert.deepEqual(addId(['home', { folder: 'A', items: ['qr', 'ansur'] }], 'qr').length, 2)
  const full = Array.from({ length: MAX_ENTRIES }, (_, i) => 't' + i)
  assert.equal(addId(full, 'qr'), full)
})

test('ungroup, rename and nudge', () => {
  const items = ['home', { folder: 'Tools', items: ['qr', 'ansur'] }, 'asks']
  assert.deepEqual(ungroup(items, 1), ['home', 'qr', 'ansur', 'asks'])
  assert.equal(renameFolder(items, 1, 'Daily').at(1).folder, 'Daily')
  assert.deepEqual(nudge(items, { i: 0 }, 1).map(e => e.folder || e), ['Tools', 'home', 'asks'])
  assert.equal(nudge(items, { i: 0 }, -1), items)
  assert.deepEqual(nudge(items, { i: 1, j: 0 }, 1)[1].items, ['ansur', 'qr'])
})

test('defaultLayout copies the list', () => {
  const base = ['home']
  const d = defaultLayout(base)
  d.items.push('x')
  assert.deepEqual(base, ['home'])
  assert.deepEqual(defaultLayout(['home']), { items: ['home'], search: 'box', account: 'full' })
})
