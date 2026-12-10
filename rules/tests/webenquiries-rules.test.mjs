// Firestore rules tests for website enquiries (the Enquiries tab):
// what the contact form on the public site saves through the web-enquiries Apps
// Script (a service account, which rules don't apply to), and who may read and
// change it in the hub. Runs the REAL rules engine (the emulator). Needs Java;
// `npm test` in rules/ runs it with the other files (rules/README.md).
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

const enquiry = { name: 'Pat Customer', email: 'pat@example.nz', topic: 'Sales enquiry', message: 'Hello', status: 'new', note: '', fileCount: 1 }
async function seed() {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Admin' })
    await setDoc(doc(db, 'users/sam'), { displayName: 'Sam Sales', role: 'user', team: 'Sales' })
    await setDoc(doc(db, 'users/mia'), { displayName: 'Mia Manager', role: 'user', team: 'Management' })
    await setDoc(doc(db, 'users/bob'), { displayName: 'Bob Engineer', role: 'user', team: 'Engineers' })
    await setDoc(doc(db, 'webEnquiries/e1'), enquiry)
    await setDoc(doc(db, 'webEnquiries/s1'), { ...enquiry, topic: 'Service request' })
    await setDoc(doc(db, 'webEnquiries/s1/files/0'), { name: 's.pdf', type: 'application/pdf', bytes: 3, parts: 1 })
    await setDoc(doc(db, 'webEnquiries/s1/files/0/parts/0'), { data: 'QUJD' })
    await setDoc(doc(db, 'webEnquiries/e1/files/0'), { name: 'a.pdf', type: 'application/pdf', bytes: 3, parts: 1 })
    await setDoc(doc(db, 'webEnquiries/e1/files/0/parts/0'), { data: 'QUJD' })
    await setDoc(doc(db, 'webStats/2026-12-10_page_~2f~'), { day: '2026-12-10', dim: 'page', key: '/', n: 3 })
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
const e1 = (db) => doc(db, 'webEnquiries/e1')

console.log('\nWho reads')
await check('Sales reads an enquiry', true, () => getDoc(e1(as('sam'))))
await check('Management reads one', true, () => getDoc(e1(as('mia'))))
await check('an admin reads one', true, () => getDoc(e1(as('admin1'))))
await check('Sales reads its attachment', true, () => getDoc(doc(as('sam'), 'webEnquiries/e1/files/0/parts/0')))
await check('an engineer does not read a sales enquiry', false, () => getDoc(e1(as('bob'))))
await check('an engineer does not read a sales enquiry\'s attachment', false, () => getDoc(doc(as('bob'), 'webEnquiries/e1/files/0/parts/0')))
await check('an engineer does not read its attachment record either', false, () => getDoc(doc(as('bob'), 'webEnquiries/e1/files/0')))
await check('nobody signed out does', false, () => getDoc(e1(anon)))

console.log('\nThe Engineers team and service requests')
const s1 = (db) => doc(db, 'webEnquiries/s1')
await check('an engineer reads a service request', true, () => getDoc(s1(as('bob'))))
await check('an engineer reads its attachment record', true, () => getDoc(doc(as('bob'), 'webEnquiries/s1/files/0')))
await check('an engineer reads its attachment', true, () => getDoc(doc(as('bob'), 'webEnquiries/s1/files/0/parts/0')))
await check('an engineer lists only the service requests', true, () => getDocs(query(collection(as('bob'), 'webEnquiries'), where('topic', '==', 'Service request'))))
await check('an engineer cannot list them all', false, () => getDocs(collection(as('bob'), 'webEnquiries')))
await check('an engineer cannot ask for the new ones of every topic', false, () => getDocs(query(collection(as('bob'), 'webEnquiries'), where('status', '==', 'new'))))
await check('an engineer cannot list another topic', false, () => getDocs(query(collection(as('bob'), 'webEnquiries'), where('topic', '==', 'Sales enquiry'))))
await check('an engineer picks up a service request', true, () => updateDoc(s1(as('bob')), { status: 'picked', handledBy: 'Bob Engineer', handledByUid: 'bob', updatedAt: 1 }))
await check('an engineer adds a note to one', true, () => updateDoc(s1(as('bob')), { status: 'done', note: 'Fixed on site' }))
await check('an engineer cannot change a sales enquiry', false, () => updateDoc(e1(as('bob')), { status: 'picked' }))
await check('an engineer cannot change the customer\'s message', false, () => updateDoc(s1(as('bob')), { message: 'Changed' }))
await check('an engineer cannot change a service request\'s topic to move it', false, () => updateDoc(s1(as('bob')), { topic: 'Sales enquiry' }))
await check('an engineer cannot delete one', false, () => deleteDoc(s1(as('bob'))))
await check('an engineer cannot create one', false, () => setDoc(doc(as('bob'), 'webEnquiries/s2'), { ...enquiry, topic: 'Service request' }))
await check('Sales still reads a service request', true, () => getDoc(s1(as('sam'))))
await check('Sales still lists them all', true, () => getDocs(collection(as('sam'), 'webEnquiries')))
await check('an admin lists them all', true, () => getDocs(collection(as('admin1'), 'webEnquiries')))
await check('nobody signed out reads a service request', false, () => getDoc(s1(anon)))

console.log('\nNobody creates one from a browser')
await check('Sales cannot create an enquiry', false, () => setDoc(doc(as('sam'), 'webEnquiries/e2'), enquiry))
await check('an admin cannot either', false, () => setDoc(doc(as('admin1'), 'webEnquiries/e2'), enquiry))
await check('nor an attachment', false, () => setDoc(doc(as('sam'), 'webEnquiries/e1/files/1'), { name: 'b.pdf' }))
await check('nor a signed-out visitor', false, () => setDoc(doc(anon, 'webEnquiries/e2'), enquiry))

console.log('\nWorking an enquiry')
await check('Sales picks it up', true, () => updateDoc(e1(as('sam')), { status: 'picked', handledBy: 'Sam Sales', handledByUid: 'sam', updatedAt: 1 }))
await check('Management marks it done with a note', true, () => updateDoc(e1(as('mia')), { status: 'done', note: 'Quoted on 5-Dec' }))
await check('not a made-up status', false, () => updateDoc(e1(as('sam')), { status: 'spam' }))
await check('not a note over 2000 characters', false, () => updateDoc(e1(as('sam')), { note: 'x'.repeat(2001) }))
await check('not the customer\'s message', false, () => updateDoc(e1(as('sam')), { message: 'Changed' }))
await check('not the customer\'s email', false, () => updateDoc(e1(as('sam')), { email: 'me@example.nz' }))
await check('an engineer cannot change one', false, () => updateDoc(e1(as('bob')), { status: 'done' }))

console.log('\nDeleting')
await check('an admin deletes one', true, () => deleteDoc(e1(as('admin1'))))
await check('an admin deletes its attachment', true, () => deleteDoc(doc(as('admin1'), 'webEnquiries/e1/files/0/parts/0')))
await check('Sales cannot delete one', false, () => deleteDoc(e1(as('sam'))))

console.log('\nWebsite statistics (counters the Apps Script adds to)')
const stat = (db) => doc(db, 'webStats/2026-12-10_page_~2f~')
await check('Sales reads a counter', true, () => getDoc(stat(as('sam'))))
await check('Management reads one', true, () => getDoc(stat(as('mia'))))
await check('an admin reads one', true, () => getDoc(stat(as('admin1'))))
await check('an engineer does not', false, () => getDoc(stat(as('bob'))))
await check('nobody signed out does', false, () => getDoc(stat(anon)))
await check('Sales cannot change a count', false, () => updateDoc(stat(as('sam')), { n: 999 }))
await check('an admin cannot write one from a browser either', false, () => setDoc(doc(as('admin1'), 'webStats/x'), { day: '2026-12-10', dim: 'view', key: 'all', n: 1 }))
await check('a signed-out visitor cannot count a visit', false, () => setDoc(doc(anon, 'webStats/x'), { day: '2026-12-10', dim: 'view', key: 'all', n: 1 }))
await check('an admin can delete one', true, () => deleteDoc(doc(as('admin1'), 'webStats/anything')))
await check('Sales cannot delete one', false, () => deleteDoc(doc(as('sam'), 'webStats/anything')))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
