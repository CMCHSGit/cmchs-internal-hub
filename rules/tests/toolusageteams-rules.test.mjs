// Firestore rules tests for the tool usage counters by team (shared/usage.js, Settings → Admin → Tool usage → By team):
// anyone signed in adds one visit at a time to their OWN team's counter for a tool and day, only admins read them.
// Runs the REAL rules engine (the emulator). Needs Java; `npm test` in rules/ runs it with the other files.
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
    await setDoc(doc(db, 'users/bob'), { displayName: 'Bob Engineer', role: 'user', team: 'Engineers' })
    await setDoc(doc(db, 'users/noa'), { displayName: 'Noa New', role: 'user' })
    await setDoc(doc(db, `toolUsageTeams/${DAY}_asks_sales`), { day: DAY, app: 'asks', team: 'Sales', n: 4, u: 3, uw: 2, um: 1 })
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
const visit = (app, team, add = {}, day = DAY) => ({
  day, app, team,
  n: increment(add.n ?? 1), u: increment(add.u ?? 0), uw: increment(add.uw ?? 0), um: increment(add.um ?? 0),
})
const send = (db, app, team, slug, add, day) => setDoc(doc(db, 'toolUsageTeams', `${day || DAY}_${app}_${slug}`), visit(app, team, add, day), { merge: true })

console.log('\nAdding a visit to your own team')
await check('the first visit of the day creates the team counter', true, () => send(as('sam'), 'schedule', 'Sales', 'sales', { u: 1, uw: 1, um: 1 }))
await check('a later visit adds to it', true, () => send(as('sam'), 'asks', 'Sales', 'sales', { u: 1 }))
await check('another team has its own counter', true, () => send(as('bob'), 'asks', 'Engineers', 'engineers'))
await check('a tool whose id has a dash', true, () => send(as('sam'), 'service-orders', 'Sales', 'sales'))
await check('nobody signed out can', false, () => send(anon, 'asks', 'Sales', 'sales'))

console.log('\nOnly your own team, only one at a time')
await check('cannot count against another team (new counter)', false, () => send(as('sam'), 'schedule', 'Engineers', 'engineers'))
await check('cannot add to another team\'s counter', false, () => updateDoc(doc(as('bob'), `toolUsageTeams/${DAY}_asks_sales`), { n: increment(1) }))
await check('a person with no team counts nowhere', false, () => send(as('noa'), 'asks', 'Sales', 'sales'))
await check('a visit cannot add more than one', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { ...visit('asks', 'Sales'), n: increment(5) }, { merge: true }))
await check('a new counter cannot start above 1', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_oncall_sales`), { ...visit('oncall', 'Sales'), n: increment(9) }, { merge: true }))
await check('a people counter cannot jump', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { ...visit('asks', 'Sales'), u: increment(10) }, { merge: true }))
await check('a counter cannot go down', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { ...visit('asks', 'Sales'), uw: increment(-1) }, { merge: true }))
await check('a visit must count itself (n up by 1)', false, () => updateDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { u: increment(1) }))
await check('the team cannot be changed', false, () => updateDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { n: increment(1), team: 'Engineers' }))
await check('no extra field', false, () => updateDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`), { n: increment(1), who: 'sam' }))
await check('no extra field on a new counter', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_oncall_sales`), { ...visit('oncall', 'Sales'), who: 'sam' }))
await check('the id must start with the day and the tool', false, () => setDoc(doc(as('sam'), 'toolUsageTeams/anything_sales'), visit('oncall', 'Sales')))
await check('the id must not be only the day and the tool', false, () => setDoc(doc(as('sam'), `toolUsageTeams/${DAY}_oncall_`), visit('oncall', 'Sales')))
await check('the day must look like a day', false, () => setDoc(doc(as('sam'), 'toolUsageTeams/today_oncall_sales'), visit('oncall', 'Sales', {}, 'today')))

console.log('\nWho reads and removes')
await check('an admin reads a counter', true, () => getDoc(doc(as('admin1'), `toolUsageTeams/${DAY}_asks_sales`)))
await check('an admin lists them', true, () => getDocs(collection(as('admin1'), 'toolUsageTeams')))
await check('an ordinary person does not read one', false, () => getDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`)))
await check('an ordinary person does not list them', false, () => getDocs(collection(as('sam'), 'toolUsageTeams')))
await check('nobody signed out reads', false, () => getDoc(doc(anon, `toolUsageTeams/${DAY}_asks_sales`)))
await check('an ordinary person cannot delete one', false, () => deleteDoc(doc(as('sam'), `toolUsageTeams/${DAY}_asks_sales`)))
await check('an admin can delete one', true, () => deleteDoc(doc(as('admin1'), `toolUsageTeams/${DAY}_asks_sales`)))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
