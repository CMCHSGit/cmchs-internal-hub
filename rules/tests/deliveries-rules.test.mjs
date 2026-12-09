// Firestore rules tests for Deliveries (apps/deliveries) — runs the REAL rules engine (the emulator), not a mock.
// Needs Java; see rules/README.md for the setup, then:
//   npx firebase emulators:exec --only firestore --project rules-test "node deliveries-rules.test.mjs"
// (firebase.json: {"emulators":{"firestore":{"host":"127.0.0.1","port":8085}}})
//
// Every staff member sees and changes the trips; nobody deletes one. Who asked for it and its loan never change.
// A change's `event` (what the proxy tells people about) is the caller's own. Only an admin chooses who books.
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

const trip = (o = {}) => ({
  kind: 'deliver', status: 'to-book', batchId: 'batch_1', test: false, date: '2026-12-14', customer: 'Grace Hospital', deliverTo: 'Grace Hospital\nWard 7',
  customerContact: 'Jo, 09 123', repContact: 'Sam', routeLink: '', checks: {}, details: 'Ring first', devices: ['100017 N1'],
  booking: { day: '', time: '', company: '', driver: '', ref: '' }, dateWhenBooked: '', remindedOn: '',
  requestedBy: 'sam', requestedByName: 'Sam', createdAt: 1, updatedAt: 1, updatedByName: 'Sam', ...o,
})

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore()
  await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin' })
  await setDoc(doc(db, 'users/sam'), { displayName: 'Sam', role: 'user' })
  await setDoc(doc(db, 'users/kit'), { displayName: 'Kit', role: 'user' })
  await setDoc(doc(db, 'users/newbie'), { displayName: 'New', role: 'user', pending: true })
  await setDoc(doc(db, 'deliveries/t1'), trip({ event: { id: 'e1', type: 'requested', by: 'sam', atMs: 1 } }))
  await setDoc(doc(db, 'settings/deliveries'), { bookers: ['kit'], by: 'Ann Admin', at: 1 })
})

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@cass.co.nz', firebase: { sign_in_provider: 'microsoft.com' } }).firestore()
const anon = env.unauthenticatedContext().firestore()
let pass = 0, fail = 0
async function check(label, expectAllowed, fn) {
  try {
    await (expectAllowed ? assertSucceeds(fn()) : assertFails(fn()))
    pass++; console.log(`  ok    ${expectAllowed ? 'allow' : 'deny '}  ${label}`)
  } catch (e) {
    fail++; console.log(`  FAIL  expected ${expectAllowed ? 'allow' : 'deny'}: ${label}\n        ${String(e.message).split('\n')[0]}`)
  }
}
const t1 = (db) => doc(db, 'deliveries/t1')
const ev = (by, type = 'booked') => ({ id: 'e' + Math.random(), type, by, atMs: 2 })

console.log('\nReading')
await check('Kit (staff) reads a trip', true, () => getDoc(t1(as('kit'))))
await check('Someone still waiting to be let in reads one', false, () => getDoc(t1(as('newbie'))))
await check('Nobody signed in reads one', false, () => getDoc(t1(anon)))
await check('Kit reads who books', true, () => getDoc(doc(as('kit'), 'settings/deliveries')))

console.log('\nAsking for a truck')
await check('Sam asks for one, in their own name', true, () => setDoc(doc(as('sam'), 'deliveries/t2'), trip({ event: ev('sam', 'requested') })))
await check('Sam asks for one in Kit’s name', false, () => setDoc(doc(as('sam'), 'deliveries/t3'), trip({ requestedBy: 'kit' })))
await check('Sam asks for one with someone else’s event', false, () => setDoc(doc(as('sam'), 'deliveries/t4'), trip({ event: ev('kit', 'requested') })))
await check('Sam asks for a flight', false, () => setDoc(doc(as('sam'), 'deliveries/t5'), trip({ kind: 'fly' })))
await check('Sam asks for one with no devices list', false, () => setDoc(doc(as('sam'), 'deliveries/t6'), trip({ devices: null })))
await check('Sam asks for one with a 5,000-character note', false, () => setDoc(doc(as('sam'), 'deliveries/t7'), trip({ details: 'x'.repeat(5000) })))
await check('A newcomer asks for one', false, () => setDoc(doc(as('newbie'), 'deliveries/t8'), trip({ requestedBy: 'newbie' })))
await check('A trip added by hand (no loan)', true, () => setDoc(doc(as('kit'), 'deliveries/t9'), trip({ batchId: '', requestedBy: 'kit', event: ev('kit', 'requested') })))

console.log('\nBooking and changing it')
await check('Kit books it (their own event)', true, () => updateDoc(t1(as('kit')), { status: 'booked', booking: { day: '2026-12-14', time: '9am', company: 'Mainfreight', driver: 'Pita', ref: 'X1' }, dateWhenBooked: '2026-12-14', event: ev('kit'), updatedAt: 3, updatedByName: 'Kit' }))
await check('Kit books it as Sam', false, () => updateDoc(t1(as('kit')), { status: 'booked', event: ev('sam') }))
await check('Sam types in the sheet (the event stays as it was)', true, () => updateDoc(t1(as('sam')), { routeLink: 'https://maps.example/x', updatedAt: 4, updatedByName: 'Sam' }))
await check('Sam ticks the sheet', true, () => updateDoc(t1(as('sam')), { checks: { assemble: true, crate: false } }))
await check('Sam marks it done', true, () => updateDoc(t1(as('sam')), { status: 'done' }))
await check('Sam gives it a made-up status', false, () => updateDoc(t1(as('sam')), { status: 'lost' }))
await check('Sam moves it onto another loan', false, () => updateDoc(t1(as('sam')), { batchId: 'batch_2' }))
await check('Kit says they asked for it', false, () => updateDoc(t1(as('kit')), { requestedBy: 'kit' }))
await check('Sam cancels it', true, () => updateDoc(t1(as('sam')), { status: 'cancelled', event: ev('sam', 'cancelled') }))
await check('Sam deletes it', false, () => deleteDoc(t1(as('sam'))))
await check('An admin deletes it', false, () => deleteDoc(t1(as('admin1'))))

console.log('\nWho books')
await check('An admin chooses who books', true, () => setDoc(doc(as('admin1'), 'settings/deliveries'), { bookers: ['kit', 'sam'], by: 'Ann Admin', at: 2 }))
await check('Kit makes themself the only booker', false, () => setDoc(doc(as('kit'), 'settings/deliveries'), { bookers: ['kit'], by: 'Kit', at: 3 }))
await check('An admin names 21 bookers', false, () => setDoc(doc(as('admin1'), 'settings/deliveries'), { bookers: Array.from({ length: 21 }, (_, i) => 'u' + i), by: 'Ann', at: 4 }))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
