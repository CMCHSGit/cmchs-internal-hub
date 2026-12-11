// Firestore rules tests for the tool usage counters (shared/usage.js, Settings → Admin → Tool usage):
// anyone signed in adds one visit at a time to a tool's counter for the day, only admins read them.
// Runs the REAL rules engine (the emulator). Needs Java; `npm test` in rules/ runs it with the other
// files (rules/README.md).
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, increment } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

const DAY = '2026-12-11'
async function seed() {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Admin' })
    await setDoc(doc(db, 'users/sam'), { displayName: 'Sam Sales', role: 'user', team: 'Sales' })
    await setDoc(doc(db, `toolUsage/${DAY}_asks`), { day: DAY, app: 'asks', n: 4, ph: 1, pw: 0, u: 3, uw: 2, um: 1 })
  })
}

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@cass.co.nz', firebase: { sign_in_provider: 'microsoft.com' } }).firestore()
const anon = env.unauthenticatedContext().firestore()
let pass = 0, fail = 0
async function check(label, expectAllowed, fn) {
  await seed()
  try {
    await (expectAllowed ? assertSucceeds(fn()) : assertFails(fn()))
    pass++; console.log(`  ok    ${expectAllowed ? 'allow' : 'deny '}  ${label}`)
  } catch (e) {
    fail++; console.log(`  FAIL  expected ${expectAllowed ? 'allow' : 'deny'}: ${label}\n        ${String(e.message).split('\n')[0]}`)
  }
}

// Exactly what shared/usage.js sends: every counter, by an increment.
const visit = (app, add = {}, day = DAY) => ({
  day, app,
  n: increment(add.n ?? 1), ph: increment(add.ph ?? 0), pw: increment(add.pw ?? 0),
  u: increment(add.u ?? 0), uw: increment(add.uw ?? 0), um: increment(add.um ?? 0),
})
const send = (db, app, add, day) => setDoc(doc(db, 'toolUsage', `${day || DAY}_${app}`), visit(app, add, day), { merge: true })

console.log('\nAdding a visit')
await check('the first visit of a tool today creates its counter', true, () => send(as('sam'), 'schedule', { u: 1, uw: 1, um: 1, ph: 1 }))
await check('a later visit adds to the counter', true, () => send(as('sam'), 'asks', { u: 1 }))
await check('a visit from the installed app', true, () => send(as('sam'), 'asks', { pw: 1 }))
await check('a visit to a tool whose id has a dash', true, () => send(as('sam'), 'service-orders', { u: 1 }))
await check('nobody signed out can', false, () => send(anon, 'asks'))

console.log('\nOnly one at a time, only the counters')
await check('a visit cannot add more than one', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { ...visit('asks'), n: increment(5) }, { merge: true }))
await check('a new counter cannot start above 1', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_oncall`), { ...visit('oncall'), n: increment(9) }, { merge: true }))
await check('a people counter cannot jump', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { ...visit('asks'), u: increment(10) }, { merge: true }))
await check('a counter cannot go down', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { ...visit('asks'), ph: increment(-1) }, { merge: true }))
await check('a visit must count itself (n up by 1)', false, () => updateDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { u: increment(1) }))
await check('the tool cannot be changed', false, () => updateDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { n: increment(1), app: 'schedule' }))
await check('the day cannot be changed', false, () => updateDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { n: increment(1), day: '2026-01-01' }))
await check('no extra field', false, () => updateDoc(doc(as('sam'), `toolUsage/${DAY}_asks`), { n: increment(1), who: 'sam' }))
await check('no extra field on a new counter', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_oncall`), { ...visit('oncall'), who: 'sam' }))
await check('the id must be the day and the tool', false, () => setDoc(doc(as('sam'), 'toolUsage/anything'), visit('oncall')))
await check('the day must look like a day', false, () => setDoc(doc(as('sam'), 'toolUsage/today_oncall'), visit('oncall', {}, 'today')))
await check('a counter cannot be set to a number outright', false, () => setDoc(doc(as('sam'), `toolUsage/${DAY}_oncall`), { day: DAY, app: 'oncall', n: 1, ph: 0, pw: 0, u: 1, uw: 1, um: 1000 }))

console.log('\nWho reads and removes')
await check('an admin reads a counter', true, () => getDoc(doc(as('admin1'), `toolUsage/${DAY}_asks`)))
await check('an admin lists them', true, () => getDocs(collection(as('admin1'), 'toolUsage')))
await check('an ordinary person does not read one', false, () => getDoc(doc(as('sam'), `toolUsage/${DAY}_asks`)))
await check('an ordinary person does not list them', false, () => getDocs(collection(as('sam'), 'toolUsage')))
await check('nobody signed out reads', false, () => getDoc(doc(anon, `toolUsage/${DAY}_asks`)))
await check('an ordinary person cannot delete one', false, () => deleteDoc(doc(as('sam'), `toolUsage/${DAY}_asks`)))
await check('an admin can delete one', true, () => deleteDoc(doc(as('admin1'), `toolUsage/${DAY}_asks`)))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
