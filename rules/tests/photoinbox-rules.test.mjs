// Firestore rules tests for the Test Bench's Photos tab (photoInbox): photos a person took or chose on their phone, waiting in their Photos tab on the PC
// until they expire or are removed. Each person's own, under their user id. Runs the REAL rules engine (the emulator), like macinbox-rules.test.mjs;
// see rules/README.md for how to run these. Invented data only.
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp, Timestamp, setLogLevel } from 'firebase/firestore'

setLogLevel('error')
const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

const DAY = 24 * 60 * 60 * 1000
const in_ = (days) => Timestamp.fromMillis(Date.now() + days * DAY)
const THUMB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/'
const shot = (by, over = {}) => ({ name: 'photo-2026-12-01-1432-1.jpg', type: 'image/jpeg', w: 1024, h: 768, bytes: 180000, parts: 1, thumb: THUMB, size: 'medium', by, createdAt: serverTimestamp(), expiresAt: in_(7), ...over })
const part = (over = {}) => ({ data: '/9j/4AAQSkZJRgABAQ', expiresAt: in_(7), ...over })

async function seed() {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Management' })
    await setDoc(doc(db, 'users/eve'), { displayName: 'Eve', role: 'user', team: 'Engineers' })
    await setDoc(doc(db, 'users/bob'), { displayName: 'Bob', role: 'user', team: 'Engineers' })
    await setDoc(doc(db, 'users/sally'), { displayName: 'Sally', role: 'user', team: 'Sales' })
    await setDoc(doc(db, 'users/nina'), { displayName: 'Nina', role: 'user', team: '' })
    await setDoc(doc(db, 'photoInbox/eve/shots/s1'), { ...shot('eve@cass.co.nz'), createdAt: new Date() })
    await setDoc(doc(db, 'photoInbox/eve/shots/s1/shotParts/0'), part())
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
const send = (uid, over, id = 's2', who = uid) => setDoc(doc(as(who), `photoInbox/${uid}/shots/${id}`), shot(uid + '@cass.co.nz', over))
const sendPart = (uid, over, n = '0', who = uid) => setDoc(doc(as(who), `photoInbox/${uid}/shots/s1/shotParts/${n}`), part(over))

console.log('\nPhotos from the phone: the photo')
await check('a person reads their own', true, () => getDoc(doc(as('eve'), 'photoInbox/eve/shots/s1')))
await check('not someone else’s (an engineer)', false, () => getDoc(doc(as('bob'), 'photoInbox/eve/shots/s1')))
await check('not someone else’s (an admin)', false, () => getDoc(doc(as('admin1'), 'photoInbox/eve/shots/s1')))
await check('sales reads their own', true, () => getDoc(doc(as('sally'), 'photoInbox/sally/shots/s1')))
await check('someone with no team reads their own', true, () => getDoc(doc(as('nina'), 'photoInbox/nina/shots/s1')))
await check('not someone signed out', false, () => getDoc(doc(anon, 'photoInbox/eve/shots/s1')))

await check('an engineer sends a photo to their own inbox', true, () => send('bob'))
await check('an admin sends to their own', true, () => send('admin1'))
await check('a PNG and a WebP, and an original size', true, () => send('bob', { type: 'image/png', size: 'original' }))
await check('kept for 30 days', true, () => send('bob', { expiresAt: in_(30) }))
await check('not into someone else’s inbox', false, () => send('eve', {}, 's2', 'bob'))
await check('not under someone else’s email', false, () => setDoc(doc(as('bob'), 'photoInbox/bob/shots/s2'), shot('eve@cass.co.nz')))
await check('sales sends to their own', true, () => send('sally'))
await check('someone with no team sends to their own', true, () => send('nina'))
await check('not signed out', false, () => setDoc(doc(anon, 'photoInbox/bob/shots/s2'), shot('bob@cass.co.nz')))
await check('not kept for ever (no expiry)', false, () => { const d = shot('bob@cass.co.nz'); delete d.expiresAt; return setDoc(doc(as('bob'), 'photoInbox/bob/shots/s2'), d) })
await check('not kept for more than 31 days', false, () => send('bob', { expiresAt: in_(40) }))
await check('not already expired', false, () => send('bob', { expiresAt: in_(-1) }))
await check('not with an expiry that is not a time', false, () => send('bob', { expiresAt: '2027-01-01' }))
await check('not with a made-up sent time', false, () => send('bob', { createdAt: new Date('2020-01-01') }))
await check('not a type that could run as a page (SVG)', false, () => send('bob', { type: 'image/svg+xml' }))
await check('not a type that could run as a page (HTML)', false, () => send('bob', { type: 'text/html' }))
await check('not over 8 MB', false, () => send('bob', { bytes: 8388609 }))
await check('not with no bytes', false, () => send('bob', { bytes: 0 }))
await check('not with more than 16 parts', false, () => send('bob', { parts: 17 }))
await check('not with no parts', false, () => send('bob', { parts: 0 }))
await check('not with a thumbnail that is not a JPEG data URL', false, () => send('bob', { thumb: 'https://example.com/x.jpg' }))
await check('not with a thumbnail over 30,000 characters', false, () => send('bob', { thumb: 'data:image/jpeg;base64,' + 'A'.repeat(30001) }))
await check('not with a size that is not one offered', false, () => send('bob', { size: 'huge' }))
await check('not with no name', false, () => send('bob', { name: '' }))
await check('not with a name over 200 characters', false, () => send('bob', { name: 'x'.repeat(201) }))
await check('not with extra fields', false, () => send('bob', { notes: 'x' }))
await check('not a width that is not a number', false, () => send('bob', { w: '1024' }))
await check('a photo is never changed once sent', false, () => setDoc(doc(as('eve'), 'photoInbox/eve/shots/s1'), shot('eve@cass.co.nz', { name: 'other.jpg' })))
await check('a person removes their own', true, () => deleteDoc(doc(as('eve'), 'photoInbox/eve/shots/s1')))
await check('not someone else’s', false, () => deleteDoc(doc(as('bob'), 'photoInbox/eve/shots/s1')))
await check('not someone else’s (an admin)', false, () => deleteDoc(doc(as('admin1'), 'photoInbox/eve/shots/s1')))
await check('not signed out', false, () => deleteDoc(doc(anon, 'photoInbox/eve/shots/s1')))

console.log('\nTransfer: which device it was sent from')
await check('a picture says it was sent from the phone', true, () => send('bob', { kind: 'image', from: 'phone' }))
await check('or from the PC', true, () => send('bob', { kind: 'image', from: 'pc' }))
await check('not from a device that is not one', false, () => send('bob', { kind: 'image', from: 'tablet' }))
await check('a picture can’t say it is text', false, () => send('bob', { kind: 'text' }))

console.log('\nTransfer: notes (text)')
const note = (by, over = {}) => ({ kind: 'text', text: 'https://example.com/a-link to open on the phone', from: 'pc', by, createdAt: serverTimestamp(), expiresAt: in_(7), ...over })
const sendNote = (uid, over, who = uid, id = 'n1') => setDoc(doc(as(who), `photoInbox/${uid}/shots/${id}`), note(uid + '@cass.co.nz', over))
await check('an engineer sends a note to their own inbox', true, () => sendNote('bob'))
await check('from the phone', true, () => sendNote('bob', { from: 'phone' }))
await check('with no device named', true, () => { const d = note('bob@cass.co.nz'); delete d.from; return setDoc(doc(as('bob'), 'photoInbox/bob/shots/n1'), d) })
await check('a note of 50,000 characters is the most', true, () => sendNote('bob', { text: 'x'.repeat(50000) }))
await check('not over 50,000 characters', false, () => sendNote('bob', { text: 'x'.repeat(50001) }))
await check('not empty', false, () => sendNote('bob', { text: '' }))
await check('not text that is not text', false, () => sendNote('bob', { text: 5 }))
await check('not into someone else’s inbox', false, () => sendNote('eve', {}, 'bob'))
await check('not under someone else’s email', false, () => setDoc(doc(as('bob'), 'photoInbox/bob/shots/n1'), note('eve@cass.co.nz')))
await check('sales sends a note to their own', true, () => sendNote('sally'))
await check('someone with no team sends a note to their own', true, () => sendNote('nina'))
await check('not signed out', false, () => setDoc(doc(anon, 'photoInbox/bob/shots/n1'), note('bob@cass.co.nz')))
await check('not kept for ever (no expiry)', false, () => { const d = note('bob@cass.co.nz'); delete d.expiresAt; return setDoc(doc(as('bob'), 'photoInbox/bob/shots/n1'), d) })
await check('not kept for more than 31 days', false, () => sendNote('bob', { expiresAt: in_(40) }))
await check('not already expired', false, () => sendNote('bob', { expiresAt: in_(-1) }))
await check('not with a made-up sent time', false, () => sendNote('bob', { createdAt: new Date('2020-01-01') }))
await check('not with a device that is not one', false, () => sendNote('bob', { from: 'tablet' }))
await check('not with picture fields mixed in', false, () => sendNote('bob', { thumb: THUMB }))
await check('not with extra fields', false, () => sendNote('bob', { notes: 'x' }))
await check('a note says kind text, nothing else', false, () => sendNote('bob', { kind: 'html' }))
await check('a person reads their own note', true, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/n1'), { ...note('eve@cass.co.nz'), createdAt: new Date() })); return getDoc(doc(as('eve'), 'photoInbox/eve/shots/n1')) })
await check('not someone else’s note', false, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/n1'), { ...note('eve@cass.co.nz'), createdAt: new Date() })); return getDoc(doc(as('bob'), 'photoInbox/eve/shots/n1')) })
await check('a person removes their own note', true, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/n1'), { ...note('eve@cass.co.nz'), createdAt: new Date() })); return deleteDoc(doc(as('eve'), 'photoInbox/eve/shots/n1')) })
await check('not someone else’s note', false, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/n1'), { ...note('eve@cass.co.nz'), createdAt: new Date() })); return deleteDoc(doc(as('bob'), 'photoInbox/eve/shots/n1')) })

console.log('\nPhotos from the phone: the picture in parts')
await check('a person reads their own parts', true, () => getDoc(doc(as('eve'), 'photoInbox/eve/shots/s1/shotParts/0')))
await check('not someone else’s', false, () => getDoc(doc(as('bob'), 'photoInbox/eve/shots/s1/shotParts/0')))
await check('not signed out', false, () => getDoc(doc(anon, 'photoInbox/eve/shots/s1/shotParts/0')))
await check('a person adds a part to their own photo', true, () => sendPart('eve', {}, '1'))
await check('up to part 15', true, () => sendPart('eve', {}, '15'))
await check('not part 16', false, () => sendPart('eve', {}, '16'))
await check('not a part that is not a number', false, () => sendPart('eve', {}, 'x'))
await check('not into someone else’s inbox', false, () => setDoc(doc(as('bob'), 'photoInbox/eve/shots/s1/shotParts/1'), part()))
await check('sales adds a part to their own photo', true, () => sendPart('sally', {}, '0'))
await check('not with no expiry', false, () => { const d = part(); delete d.expiresAt; return setDoc(doc(as('eve'), 'photoInbox/eve/shots/s1/shotParts/1'), d) })
await check('not kept for more than 31 days', false, () => sendPart('eve', { expiresAt: in_(40) }, '1'))
await check('not already expired', false, () => sendPart('eve', { expiresAt: in_(-1) }, '1'))
await check('not over 700,000 characters', false, () => sendPart('eve', { data: 'A'.repeat(700001) }, '1'))
await check('700,000 characters is the most', true, () => sendPart('eve', { data: 'A'.repeat(700000) }, '1'))
await check('not empty', false, () => sendPart('eve', { data: '' }, '1'))
await check('not data that is not text', false, () => sendPart('eve', { data: 5 }, '1'))
await check('not with extra fields', false, () => sendPart('eve', { extra: 1 }, '1'))
await check('a person removes their own part', true, () => deleteDoc(doc(as('eve'), 'photoInbox/eve/shots/s1/shotParts/0')))
await check('not someone else’s part', false, () => deleteDoc(doc(as('bob'), 'photoInbox/eve/shots/s1/shotParts/0')))

console.log('\nTransfer: files (the record; the bytes are in Cloud Storage)')
const fileDoc = (by, id, over = {}) => ({
  kind: 'file', name: 'label.pdf', type: 'application/pdf', bytes: 200000,
  storagePath: `photoInbox/${by.split('@')[0]}/${id}`, from: 'phone', by,
  createdAt: serverTimestamp(), expiresAt: in_(7), ...over,
})
const sendFileDoc = (uid, over = {}, id = 'file1', who = uid) => setDoc(doc(as(who), `photoInbox/${uid}/shots/${id}`), fileDoc(uid + '@cass.co.nz', id, over))
await check('sales sends a file to their own', true, () => sendFileDoc('sally'))
await check('an engineer sends a file', true, () => sendFileDoc('bob'))
await check('a file of 1 GB is the most', true, () => sendFileDoc('bob', { bytes: 1073741824 }, 'big'))
await check('not over 1 GB', false, () => sendFileDoc('bob', { bytes: 1073741825 }, 'bigger'))
await check('not an empty file', false, () => sendFileDoc('bob', { bytes: 0 }))
await check('not a storage path for another item', false, () => sendFileDoc('bob', { storagePath: 'photoInbox/bob/other' }))
await check('not a storage path under someone else', false, () => sendFileDoc('bob', { storagePath: 'photoInbox/eve/file1' }))
await check('not into someone else’s inbox', false, () => sendFileDoc('eve', {}, 'file1', 'bob'))
await check('not with extra fields', false, () => sendFileDoc('bob', { notes: 'x' }))
await check('not with no expiry', false, () => { const d = fileDoc('bob@cass.co.nz', 'file1'); delete d.expiresAt; return setDoc(doc(as('bob'), 'photoInbox/bob/shots/file1'), d) })
await check('not from a device that is not one', false, () => sendFileDoc('bob', { from: 'tablet' }))
await check('an engineer reads their own file', true, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/file1'), { ...fileDoc('eve@cass.co.nz', 'file1'), createdAt: new Date() })); return getDoc(doc(as('eve'), 'photoInbox/eve/shots/file1')) })
await check('not someone else’s file', false, async () => { await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'photoInbox/eve/shots/file1'), { ...fileDoc('eve@cass.co.nz', 'file1'), createdAt: new Date() })); return getDoc(doc(as('bob'), 'photoInbox/eve/shots/file1')) })

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
