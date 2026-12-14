// Firestore rules tests — runs the REAL rules engine (the emulator), not a mock.
// Needs Java. From an empty folder:
//   npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
//   (it reads ../firestore.rules; see rules/README.md), then:
//   npx firebase emulators:exec --only firestore --project rules-test "node firestore-rules.test.mjs"
// (firebase.json: {"emulators":{"firestore":{"host":"127.0.0.1","port":8085}}})

// Runs the real Firestore rules engine (emulator) against every write the
// apps legitimately make, and every attack the new rules must stop.
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc, arrayUnion, serverTimestamp, writeBatch } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

// Seed with rules off: an admin, two settled users, and a placeholder.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore()
  await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Management' })
  await setDoc(doc(db, 'users/bob'), { displayName: 'Bob Sales', role: 'user', team: 'Sales' })
  await setDoc(doc(db, 'users/zed'), { displayName: 'Zed Target', role: 'user', team: 'Sales' })
  await setDoc(doc(db, 'users/notyet'), { displayName: 'Nat New', role: 'user', team: null })
  await setDoc(doc(db, 'users/pending-carl'), { displayName: 'Carl Pending', email: 'carl@cass.co.nz', role: 'user', team: 'Engineers', pending: true })
  await setDoc(doc(db, 'users/pending-gus'), { displayName: 'Gus Pending', role: 'user', team: 'Sales', pending: true })
  await setDoc(doc(db, 'users/pending-fay'), { displayName: 'Fay Pending', email: 'fay@cass.co.nz', role: 'user', team: 'Management', pending: true })
  await setDoc(doc(db, 'users/pending-dee'), { displayName: 'Dee Pending', role: 'user', team: 'Sales', pending: true })
})

// Signed in with a company account, as everyone really is (rules: isCompanyEmail).
const as = (uid, email = uid + '@cass.co.nz') => env.authenticatedContext(uid, { email, firebase: { sign_in_provider: 'microsoft.com' } }).firestore()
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

console.log('\nLegitimate writes the apps make — must keep working')
await check('new user creates own profile (AuthContext)', true, () =>
  setDoc(doc(as('newbie'), 'users/newbie'), { displayName: 'New Bee', email: 'n@cass.co.nz', team: null, role: 'user', createdAt: serverTimestamp() }))
// Claiming an HR-made placeholder (AuthContext claimPendingProfile): one write
// that removes it and creates the profile, with its team only on an exact email match.
const claim = (uid, email, fields, del = true, from = 'pending-carl') => () => {
  const db = as(uid, email)
  const b = writeBatch(db)
  if (del) b.delete(doc(db, 'users/' + from))
  b.set(doc(db, 'users/' + uid), { displayName: 'Carl P', email, role: 'user', excelName: 'Carl', createdAt: serverTimestamp(), ...fields })
  return b.commit()
}
await check('new user claims their placeholder by exact email (team carried over)', true,
  claim('carl', 'carl@cass.co.nz', { team: 'Engineers', claimedFrom: 'pending-carl' }))
await check('new user claims a placeholder by name only: no team comes with it', true,
  claim('gustav', 'gustav@cass.co.nz', { team: null, claimedFrom: 'pending-gus' }, true, 'pending-gus'))
await check('user can\'t pick their own team, even while it\'s empty (admins and HR set it)', false, () =>
  updateDoc(doc(as('notyet'), 'users/notyet'), { team: 'Engineers' }))
await check('@chsnz.co.nz is a company account too', true, () =>
  getDoc(doc(as('chs', 'someone@chsnz.co.nz'), 'users/bob')))
// An email address alone proves nothing: the email/password provider lets anyone
// register any address, so only a Microsoft sign-in counts.
const via = (provider, email = 'bob@cass.co.nz') => env.authenticatedContext('bob', { email, firebase: { sign_in_provider: provider } }).firestore()
await check('a company email registered with email/password is refused', false, () =>
  getDoc(doc(via('password'), 'users/bob')))
await check('a company email on a custom or Google sign-in is refused', false, () =>
  getDoc(doc(via('google.com'), 'users/bob')))
await check('a company email with no sign-in provider at all is refused', false, () =>
  getDoc(doc(env.authenticatedContext('bob', { email: 'bob@cass.co.nz' }).firestore(), 'users/bob')))
await check('the same person signing in with Microsoft is allowed', true, () =>
  getDoc(doc(via('microsoft.com'), 'users/bob')))
await check('user registers a phone for push (push.js)', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { fcmTokens: arrayUnion('tok-123') }))
await check('user turns their own schedule reminder off (Settings → Your notifications)', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { 'notifications.scheduleReminder': false }))
await check('user turns their own Asks summary back on', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { 'notifications.asksSummary': true }))
await check('user turns their own delivery truck notices off', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { 'notifications.deliveries': false }))
await check('user can\'t put anything else in their notifications', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { 'notifications.everything': true }))
await check('user can\'t set a reminder to something that isn\'t on or off', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { 'notifications.asksSummary': 'yes' }))
await check('anyone signed in reads the on-call history', true, () =>
  getDoc(doc(as('bob'), 'oncallHistory/2025')))
await check('an admin imports an on-call history sheet', true, () =>
  setDoc(doc(as('admin1'), 'oncallHistory/2025'), { name: '2025', year: 2025, weeks: [] }))
await check('a user can\'t write the on-call history', false, () =>
  setDoc(doc(as('bob'), 'oncallHistory/2025'), { name: '2025', year: 2025, weeks: [] }))
await check('user saves their own home page icon row', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { homeLayout: { quick: ['asks', { label: 'Intranet', url: 'https://example.co.nz' }] } }))
await check('user can\'t put anything else in their home layout', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { homeLayout: { quick: [], role: 'admin' } }))
await check('user can\'t save a home layout of 31 entries', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { homeLayout: { quick: Array.from({ length: 31 }, () => 'asks') } }))
await check('user can\'t change someone else\'s home layout', false, () =>
  updateDoc(doc(as('bob'), 'users/zed'), { homeLayout: { quick: [] } }))
await check('user saves their own toolbar, folders included', true, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { toolbarLayout: { items: ['home', { folder: 'Tools', items: ['qr', 'ansur'] }], search: 'icon', account: 'icon' } }))
await check('user can\'t put anything else in their toolbar', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { toolbarLayout: { items: [], role: 'admin' } }))
await check('user can\'t save a toolbar with a bad search setting', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { toolbarLayout: { items: [], search: 'huge' } }))
await check('user can\'t save a toolbar of 41 entries', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { toolbarLayout: { items: Array.from({ length: 41 }, () => 'asks') } }))
await check('user can\'t change someone else\'s toolbar', false, () =>
  updateDoc(doc(as('bob'), 'users/zed'), { toolbarLayout: { items: [] } }))
await check('user can\'t change someone else\'s notifications', false, () =>
  updateDoc(doc(as('bob'), 'users/zed'), { 'notifications.scheduleReminder': false }))
await check('first-time sign-in deletes the placeholder it claims', true, () =>
  deleteDoc(doc(as('brandnew'), 'users/pending-dee')))
await check('admin changes someone\'s role (Admin page)', true, () =>
  updateDoc(doc(as('admin1'), 'users/zed'), { role: 'admin' }))
await check('admin changes someone\'s team', true, () =>
  updateDoc(doc(as('admin1'), 'users/zed'), { team: 'Engineers' }))
await check('admin creates a placeholder', true, () =>
  setDoc(doc(as('admin1'), 'users/pending-eve'), { displayName: 'Eve', team: 'Sales', role: 'user', pending: true, createdAt: serverTimestamp() }))
await check('anyone signed in reads the roster', true, () => getDoc(doc(as('bob'), 'users/admin1')))

console.log('\nThe hole — must now be refused')
await check('a new user can\'t take a placeholder\'s team when its email isn\'t theirs', false,
  claim('carlos', 'carlos@cass.co.nz', { team: 'Management', claimedFrom: 'pending-fay' }, true, 'pending-fay'))
await check('...or give themselves a team with no placeholder at all', false, () =>
  setDoc(doc(as('newbie2'), 'users/newbie2'), { displayName: 'New', email: 'newbie2@cass.co.nz', team: 'Management', role: 'user', createdAt: serverTimestamp() }))
await check('...or take a placeholder\'s team and leave the placeholder there', false,
  claim('fay', 'fay@cass.co.nz', { team: 'Management', claimedFrom: 'pending-fay' }, false, 'pending-fay'))
await check('an account that isn\'t a company one reads nothing', false, () =>
  getDoc(doc(as('guest', 'guest@gmail.com'), 'users/bob')))
await check('...nor a lookalike domain', false, () =>
  getDoc(doc(as('guest2', 'x@cass.co.nz.evil.com'), 'users/bob')))
await check('user makes themselves admin', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { role: 'admin' }))
await check('user grants themselves simproAccess', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { simproAccess: true }))
await check('user changes a team already set (Sales -> Engineers)', false, () =>
  updateDoc(doc(as('bob'), 'users/bob'), { team: 'Engineers' }))
await check('new user creates own profile as admin', false, () =>
  setDoc(doc(as('sneak'), 'users/sneak'), { displayName: 'S', role: 'admin', createdAt: serverTimestamp() }))
await check('new user creates own profile with simproAccess', false, () =>
  setDoc(doc(as('sneak2'), 'users/sneak2'), { displayName: 'S', role: 'user', simproAccess: true }))
await check('user overwrites own profile whole (setDoc) to admin', false, () =>
  setDoc(doc(as('bob'), 'users/bob'), { displayName: 'Bob', role: 'admin', team: 'Sales' }))
await check('settled user deletes someone else\'s placeholder', false, () =>
  deleteDoc(doc(as('bob'), 'users/pending-carl')))
await check('user edits someone else\'s record', false, () =>
  updateDoc(doc(as('bob'), 'users/notyet'), { team: 'Sales' }))
await check('signed-out read of the roster', false, () => getDoc(doc(anon, 'users/bob')))

// The hub's activity log (shared/activity.js)
const line = (uid, extra = {}) => ({ uid, name: 'Bob Sales', email: uid + '@cass.co.nz', summary: 'Moved a job later', app: 'projects', at: serverTimestamp(), ...extra })
console.log('\nActivity log: anyone adds a line about themselves; only admins read; nobody changes one')
await check('a user logs their own action', true, () => setDoc(doc(as('bob'), 'activity/a1'), line('bob')))
await check('...from an older copy of the apps (no app field)', true, () => {
  const { app: _app, ...old } = line('bob'); return setDoc(doc(as('bob'), 'activity/a2'), old)
})
await check('a user logs an action as someone else', false, () => setDoc(doc(as('bob'), 'activity/a3'), line('zed')))
await check('a user backdates a line', false, () => setDoc(doc(as('bob'), 'activity/a4'), line('bob', { at: new Date('2020-01-01') })))
await check('a line with an extra field', false, () => setDoc(doc(as('bob'), 'activity/a5'), line('bob', { sneaky: true })))
await check('a line with no words', false, () => setDoc(doc(as('bob'), 'activity/a6'), line('bob', { summary: '' })))
await check('a line that is not text', false, () => setDoc(doc(as('bob'), 'activity/a7'), line('bob', { summary: 42 })))
await check('a line that is far too long', false, () => setDoc(doc(as('bob'), 'activity/a8'), line('bob', { summary: 'x'.repeat(501) })))
await check('signed out adds a line', false, () => setDoc(doc(anon, 'activity/a9'), line('bob')))
await check('an admin reads the log', true, () => getDoc(doc(as('admin1'), 'activity/a1')))
await check('a user reads the log', false, () => getDoc(doc(as('bob'), 'activity/a1')))
await check('an admin edits a line', false, () => updateDoc(doc(as('admin1'), 'activity/a1'), { summary: 'Nothing happened' }))
await check('an admin deletes a line', false, () => deleteDoc(doc(as('admin1'), 'activity/a1')))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
