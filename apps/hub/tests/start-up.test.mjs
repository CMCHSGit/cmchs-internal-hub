import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forgetRoster, loadRoster } from '../src/roster.js'
import { profileKnown, rememberProfile } from '../src/profile-gate.js'

// A stand-in for Firestore's functions: counts how many times the users collection is read.
function fakeFirestore({ fail = false } = {}) {
  const f = {
    reads: 0,
    collection: (_db, name) => ({ name }),
    getDocs: (q) => { f.reads++; return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ docs: [], of: q.name }) },
  }
  return f
}
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) } }

test('roster: the home page and the Asks panel asking together read the staff list once', async () => {
  forgetRoster()
  const fs = fakeFirestore()
  const [a, b] = await Promise.all([loadRoster(fs, 'db', 1000), loadRoster(fs, 'db', 1005)])
  assert.equal(fs.reads, 1)
  assert.equal(a, b)
  assert.equal(a.of, 'users')
})

test('roster: shared for half a minute, then read again', async () => {
  forgetRoster()
  const fs = fakeFirestore()
  await loadRoster(fs, 'db', 1000)
  await loadRoster(fs, 'db', 1000 + 29_000)
  assert.equal(fs.reads, 1)
  await loadRoster(fs, 'db', 1000 + 31_000)
  assert.equal(fs.reads, 2)
})

test('roster: a failed read is not handed to the next caller', async () => {
  forgetRoster()
  const bad = fakeFirestore({ fail: true })
  await assert.rejects(loadRoster(bad, 'db', 1000), /offline/)
  await new Promise(r => setImmediate(r)) // let the forget-on-failure run
  const good = fakeFirestore()
  await loadRoster(good, 'db', 1001)
  assert.equal(good.reads, 1)
})

test('profile gate: a device knows nobody until someone with a team has been settled', () => {
  const s = memory()
  assert.equal(profileKnown('u1', s), false)
  assert.equal(rememberProfile('u1', { team: '' }, s), false)
  assert.equal(rememberProfile('u1', { team: '   ' }, s), false)
  assert.equal(rememberProfile('u1', null, s), false)
  assert.equal(profileKnown('u1', s), false)
  assert.equal(rememberProfile('u1', { team: 'Sales' }, s), true)
  assert.equal(profileKnown('u1', s), true)
})

test('profile gate: another person on the same device still waits', () => {
  const s = memory()
  rememberProfile('u1', { team: 'Sales' }, s)
  assert.equal(profileKnown('u2', s), false)
  rememberProfile('u2', { team: 'Service' }, s)
  assert.equal(profileKnown('u2', s), true)
  assert.equal(profileKnown('u1', s), false)
})

test('profile gate: no uid or no storage (private mode) never counts as known and never throws', () => {
  assert.equal(profileKnown('', memory()), false)
  assert.equal(profileKnown('u1', null), false)
  assert.equal(rememberProfile('u1', { team: 'Sales' }, null), false)
  const blocked = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(profileKnown('u1', blocked), false)
  assert.equal(rememberProfile('u1', { team: 'Sales' }, blocked), false)
})
