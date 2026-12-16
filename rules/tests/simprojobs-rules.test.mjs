// Firestore rules for the Simpro Jobs dashboard: who may mark a job as read and read the marks and the timer's records, that a mark is
// the signed-in person's own with the server's time, that nobody signed in writes the timer's records, and the new personal switch
// for the morning alert. Runs the REAL rules engine (the emulator); see rules/README.md.
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, writeBatch, serverTimestamp, setLogLevel } from 'firebase/firestore'

setLogLevel('error')
const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

async function seed() {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Management' })
    await setDoc(doc(db, 'users/eng1'), { displayName: 'Peter Lin', role: 'user', team: 'Engineers', simproAccess: true })
    await setDoc(doc(db, 'users/eng2'), { displayName: 'Sam Lee', role: 'user', team: 'Engineers', simproAccess: true })
    await setDoc(doc(db, 'users/sales1'), { displayName: 'Sue Sales', role: 'user', team: 'Sales' })
    await setDoc(doc(db, 'users/off1'), { displayName: 'Off', role: 'user', team: 'Engineers', simproAccess: false })
    await setDoc(doc(db, 'simproJobReads/1-210001'), { companyId: 1, jobId: 210001, readAt: new Date(), by: 'eng2', byName: 'Sam Lee' })
    await setDoc(doc(db, 'simproJobWatch/1-210001'), { companyId: 1, jobId: 210001, stage: 'Pending', since: 1 })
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
const mark = (over = {}) => ({ companyId: 1, jobId: 210002, readAt: serverTimestamp(), by: 'eng1', byName: 'Peter Lin', ...over })

console.log('\nRead marks: who')
await check('someone with Simpro access marks a job as read', true, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark()))
await check('an admin marks a job as read', true, () => setDoc(doc(as('admin1'), 'simproJobReads/1-210002'), mark({ by: 'admin1', byName: 'Ann Admin' })))
await check('not someone without Simpro access', false, () => setDoc(doc(as('sales1'), 'simproJobReads/1-210002'), mark({ by: 'sales1' })))
await check('not someone whose access is switched off', false, () => setDoc(doc(as('off1'), 'simproJobReads/1-210002'), mark({ by: 'off1' })))
await check('not someone signed out', false, () => setDoc(doc(anon, 'simproJobReads/1-210002'), mark()))
await check('access reads a mark', true, () => getDoc(doc(as('eng1'), 'simproJobReads/1-210001')))
await check('and lists a company’s marks', true, () => getDocs(query(collection(as('eng1'), 'simproJobReads'), where('companyId', '==', 1))))
await check('no one without access reads a mark', false, () => getDoc(doc(as('sales1'), 'simproJobReads/1-210001')))
await check('no one signed out reads a mark', false, () => getDoc(doc(anon, 'simproJobReads/1-210001')))
await check('a colleague takes a mark off again', true, () => deleteDoc(doc(as('eng1'), 'simproJobReads/1-210001')))
await check('not someone without access', false, () => deleteDoc(doc(as('sales1'), 'simproJobReads/1-210001')))
await check('marking again (an update) by another person', true, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210001'), mark({ jobId: 210001 })))

console.log('\nRead marks: what')
await check('the mark must be the signer’s own', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ by: 'eng2' })))
await check('with the server’s time, not a backdated one', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ readAt: new Date('2020-01-01') })))
await check('the id must be company-job', false, () => setDoc(doc(as('eng1'), 'simproJobReads/whatever'), mark()))
await check('and the right company and job', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-999'), mark()))
await check('the job number must be a number', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ jobId: '210002' })))
await check('nothing extra', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ note: 'x' })))
await check('nothing missing', false, () => { const m = mark(); delete m.byName; return setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), m) })
await check('a name up to 80 characters', true, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ byName: 'x'.repeat(80) })))
await check('not a longer one', false, () => setDoc(doc(as('eng1'), 'simproJobReads/1-210002'), mark({ byName: 'x'.repeat(81) })))
await check('a whole page of jobs (400) marked in one batch', true, async () => {
  const db = as('eng1'); const b = writeBatch(db)
  for (let i = 0; i < 400; i++) b.set(doc(db, `simproJobReads/1-${300000 + i}`), mark({ jobId: 300000 + i }))
  return b.commit()
})

console.log('\nThe timer’s records')
await check('access reads them', true, () => getDoc(doc(as('eng1'), 'simproJobWatch/1-210001')))
await check('and lists them', true, () => getDocs(query(collection(as('eng1'), 'simproJobWatch'), where('companyId', '==', 1))))
await check('not someone without access', false, () => getDoc(doc(as('sales1'), 'simproJobWatch/1-210001')))
await check('not someone signed out', false, () => getDoc(doc(anon, 'simproJobWatch/1-210001')))
await check('nobody signed in writes one, an admin included', false, () => setDoc(doc(as('admin1'), 'simproJobWatch/1-210001'), { companyId: 1, jobId: 210001, stage: 'Progress', since: 5 }))
await check('nobody changes one', false, () => updateDoc(doc(as('eng1'), 'simproJobWatch/1-210001'), { since: 5 }))
await check('nobody removes one', false, () => deleteDoc(doc(as('admin1'), 'simproJobWatch/1-210001')))

console.log('\nThe morning alert’s switch (users/{uid}.notifications.simproJobs)')
await check('someone turns their own alert off', true, () => updateDoc(doc(as('eng1'), 'users/eng1'), { notifications: { simproJobs: false } }))
await check('and keeps their other switches', true, () => updateDoc(doc(as('eng1'), 'users/eng1'), { notifications: { simproJobs: false, deliveries: true } }))
await check('it must be on or off', false, () => updateDoc(doc(as('eng1'), 'users/eng1'), { notifications: { simproJobs: 'no' } }))
await check('not someone else’s', false, () => updateDoc(doc(as('eng2'), 'users/eng1'), { notifications: { simproJobs: false } }))
await check('and nothing else can be slipped in beside it', false, () => updateDoc(doc(as('eng1'), 'users/eng1'), { notifications: { simproJobs: false, somethingElse: true } }))

await env.cleanup()
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
