// Firestore rules tests for the stock take (apps/stock): stocktakes, their items, expected and counts, and stockCodes.
// Runs the REAL rules engine (the emulator); see rules/README.md. Who: admins and users.stockRole (counter, admin, approver),
// which nobody gives themselves. Blind counts: counters never read expected/. Made-up products only.
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch, Timestamp } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'rules-test',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
})

const base = (status, o = {}) => ({
  name: 'Example stock take', status, areas: ['Store room'], scope: { which: 'stocked', categories: null },
  source: { fileName: 'export.txt', products: 3, snapshot: true }, productCount: 2, chunkCount: 1,
  createdBy: 'sa', createdByName: 'Sam', createdAt: Timestamp.now(), updatedBy: 'sa', updatedAt: Timestamp.now(), ...o,
})
const ROWS = [{ code: 'EX-1', desc: 'Example cuff' }, { code: 'EX-2', desc: 'Example lead' }]
const EXP = [{ code: 'EX-1', qty: 4, cost: 2.5 }, { code: 'EX-2', qty: 1, cost: 90 }]

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore()
  await setDoc(doc(db, 'users/admin1'), { displayName: 'Ann Admin', role: 'admin', team: 'Management' })
  await setDoc(doc(db, 'users/sa'), { displayName: 'Sam', role: 'user', team: 'Engineers', stockRole: 'admin' })
  await setDoc(doc(db, 'users/ctr'), { displayName: 'Cara', role: 'user', team: 'Engineers', stockRole: 'counter' })
  await setDoc(doc(db, 'users/ctr2'), { displayName: 'Cole', role: 'user', team: 'Engineers', stockRole: 'counter' })
  await setDoc(doc(db, 'users/apr'), { displayName: 'Mere', role: 'user', team: 'Management', stockRole: 'approver' })
  await setDoc(doc(db, 'users/eng'), { displayName: 'Kiri', role: 'user', team: 'Engineers' })
  await setDoc(doc(db, 'users/hr'), { displayName: 'Hana', role: 'user', team: 'Management', hr: true })
  for (const [id, status] of [['t-count', 'counting'], ['t-setup', 'setup'], ['t-signoff', 'signoff'], ['t-signed', 'signedoff'], ['t-review', 'review']]) {
    await setDoc(doc(db, `stocktakes/${id}`), base(status))
    await setDoc(doc(db, `stocktakes/${id}/items/0`), { n: 0, rows: ROWS })
    await setDoc(doc(db, `stocktakes/${id}/expected/0`), { n: 0, rows: EXP })
  }
  await setDoc(doc(db, 'stocktakes/t-count/counts/c-ctr'), { code: 'EX-1', qty: 3, area: 'Store room', by: 'ctr', byName: 'Cara', at: Timestamp.now() })
  await setDoc(doc(db, 'stocktakes/t-count/counts/c-ctr2'), { code: 'EX-2', qty: 1, area: 'Store room', by: 'ctr2', byName: 'Cole', at: Timestamp.now() })
  await setDoc(doc(db, 'stocktakes/t-signoff/counts/c-old'), { code: 'EX-1', qty: 3, area: 'Store room', by: 'ctr', byName: 'Cara', at: Timestamp.now() })
  await setDoc(doc(db, 'stockCodes/09400000000017'), { code: 'EX-1', by: 'ctr', byName: 'Cara', at: Timestamp.now() })
})

const as = (uid, provider = 'microsoft.com', email = uid + '@cass.co.nz') => env.authenticatedContext(uid, { email, firebase: { sign_in_provider: provider } }).firestore()
let pass = 0, fail = 0
async function check(label, expectAllowed, fn) {
  try {
    await (expectAllowed ? assertSucceeds(fn()) : assertFails(fn()))
    pass++; console.log(`  ok    ${expectAllowed ? 'allow' : 'deny '}  ${label}`)
  } catch (e) {
    fail++; console.log(`  FAIL  expected ${expectAllowed ? 'allow' : 'deny'}: ${label}\n        ${String(e.message).split('\n')[0]}`)
  }
}

const stampNew = (uid, name) => ({ createdBy: uid, createdByName: name, createdAt: serverTimestamp(), updatedBy: uid, updatedAt: serverTimestamp() })
const move = (uid, name, status, o = {}) => ({ status, statusBy: uid, statusByName: name, statusAt: serverTimestamp(), updatedBy: uid, updatedAt: serverTimestamp(), ...o })
const count = (uid, o = {}) => ({ code: 'EX-1', qty: 2, area: 'Store room', by: uid, byName: uid, at: serverTimestamp(), ...o })
function setUp(uid, id, o = {}, chunk = {}) {
  const db = as(uid)
  const b = writeBatch(db)
  const { createdAt, ...rest } = base('setup')
  b.set(doc(db, `stocktakes/${id}`), { ...rest, ...stampNew(uid, uid), ...o })
  b.set(doc(db, `stocktakes/${id}/items/0`), { n: 0, rows: ROWS, ...chunk })
  b.set(doc(db, `stocktakes/${id}/expected/0`), { n: 0, rows: EXP, ...chunk })
  return b.commit()
}

console.log('\nWho gets a stock role')
await check('nobody gives themselves a stock role', false, () => updateDoc(doc(as('eng'), 'users/eng'), { stockRole: 'admin' }))
await check('a counter can’t make themselves a stock admin', false, () => updateDoc(doc(as('ctr'), 'users/ctr'), { stockRole: 'admin' }))
await check('HR can’t give one either', false, () => updateDoc(doc(as('hr'), 'users/eng'), { stockRole: 'counter' }))
await check('an admin gives one', true, () => updateDoc(doc(as('admin1'), 'users/eng'), { stockRole: 'counter' }))
await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users/eng'), { stockRole: null }))

console.log('\nWho reads')
await check('a counter reads a stock take', true, () => getDoc(doc(as('ctr'), 'stocktakes/t-count')))
await check('and lists them', true, () => getDocs(collection(as('ctr'), 'stocktakes')))
await check('and reads what is counted', true, () => getDoc(doc(as('ctr'), 'stocktakes/t-count/items/0')))
await check('but never what MoneyWorks expects (blind count)', false, () => getDoc(doc(as('ctr'), 'stocktakes/t-count/expected/0')))
await check('a stock admin reads what MoneyWorks expects', true, () => getDoc(doc(as('sa'), 'stocktakes/t-count/expected/0')))
await check('an approver does too', true, () => getDoc(doc(as('apr'), 'stocktakes/t-count/expected/0')))
await check('an admin does too', true, () => getDoc(doc(as('admin1'), 'stocktakes/t-count/expected/0')))
await check('someone with no stock role reads nothing', false, () => getDoc(doc(as('eng'), 'stocktakes/t-count')))
await check('nor its items', false, () => getDoc(doc(as('eng'), 'stocktakes/t-count/items/0')))
await check('an email/password account with a company address reads nothing', false, () => getDoc(doc(as('sa', 'password'), 'stocktakes/t-count')))
await check('nobody signed out reads', false, () => getDoc(doc(env.unauthenticatedContext().firestore(), 'stocktakes/t-count')))
await check('a counter reads the counts', true, () => getDocs(collection(as('ctr'), 'stocktakes/t-count/counts')))
await check('and learned barcodes', true, () => getDoc(doc(as('ctr'), 'stockCodes/09400000000017')))

console.log('\nSetting one up')
await check('a stock admin sets one up: the stock take and its chunks in one batch', true, () => setUp('sa', 'new-sa'))
await check('an admin does too', true, () => setUp('admin1', 'new-admin'))
await check('a counter can’t', false, () => setUp('ctr', 'new-ctr'))
await check('an approver can’t', false, () => setUp('apr', 'new-apr'))
await check('it starts in set-up, not counting', false, () => setUp('sa', 'new-x1', { status: 'counting' }))
await check('in someone else’s name it is refused', false, () => setUp('sa', 'new-x2', { createdBy: 'admin1' }))
await check('quantities can’t go on the stock take itself', false, () => setUp('sa', 'new-x3', { totalQty: 120 }))
await check('nor already signed off', false, () => setUp('sa', 'new-x4', { signedOffBy: 'sa' }))
await check('a chunk with other fields is refused', false, () => setUp('sa', 'new-x5', {}, { costs: 1 }))
await check('a chunk whose number isn’t its name is refused', false, () => setUp('sa', 'new-x6', {}, { n: 3 }))
await check('with no areas it is refused', false, () => setUp('sa', 'new-x7', { areas: [] }))
await check('items can’t change once counting is open', false, () => setDoc(doc(as('sa'), 'stocktakes/t-count/items/0'), { n: 0, rows: [] }))
await check('nor expected', false, () => setDoc(doc(as('sa'), 'stocktakes/t-count/expected/0'), { n: 0, rows: [] }))
await check('nor added to a stock take that doesn’t exist', false, () => setDoc(doc(as('sa'), 'stocktakes/nope/items/0'), { n: 0, rows: [] }))
await check('a stock admin can replace a chunk while it is set up', true, () => setDoc(doc(as('sa'), 'stocktakes/t-setup/items/0'), { n: 0, rows: ROWS }))
await check('nobody deletes a stock take', false, () => deleteDoc(doc(as('admin1'), 'stocktakes/t-setup')))

console.log('\nMoving it along')
await check('a counter can’t open counting', false, () => updateDoc(doc(as('ctr'), 'stocktakes/t-setup'), move('ctr', 'Cara', 'counting')))
await check('a stock admin opens counting', true, () => updateDoc(doc(as('sa'), 'stocktakes/t-setup'), move('sa', 'Sam', 'counting')))
await check('a move says who made it', false, () => updateDoc(doc(as('sa'), 'stocktakes/t-setup'), { status: 'review', updatedBy: 'sa', updatedAt: serverTimestamp() }))
await check('a stock admin closes counting for review', true, () => updateDoc(doc(as('sa'), 'stocktakes/t-setup'), move('sa', 'Sam', 'review')))
await check('a stock admin renames one while it runs', true, () => updateDoc(doc(as('sa'), 'stocktakes/t-review'), { name: 'Renamed', updatedBy: 'sa', updatedAt: serverTimestamp() }))
await check('but not its product count', false, () => updateDoc(doc(as('sa'), 'stocktakes/t-review'), { productCount: 9, updatedBy: 'sa', updatedAt: serverTimestamp() }))
await check('a stock admin sends it for sign-off', true, () => updateDoc(doc(as('sa'), 'stocktakes/t-review'), move('sa', 'Sam', 'signoff')))
await check('a stock admin can’t sign it off', false, () => updateDoc(doc(as('sa'), 'stocktakes/t-signoff'), move('sa', 'Sam', 'signedoff', { signedOffBy: 'sa', signedOffByName: 'Sam', signedOffAt: serverTimestamp() })))
await check('an approver can’t sign off as someone else', false, () => updateDoc(doc(as('apr'), 'stocktakes/t-signoff'), move('apr', 'Mere', 'signedoff', { signedOffBy: 'admin1', signedOffByName: 'Ann', signedOffAt: serverTimestamp() })))
await check('an approver can’t cancel it', false, () => updateDoc(doc(as('apr'), 'stocktakes/t-signoff'), move('apr', 'Mere', 'cancelled')))
await check('an approver can’t move a running count on', false, () => updateDoc(doc(as('apr'), 'stocktakes/t-count'), move('apr', 'Mere', 'review')))
await check('an approver sends it back for review', true, () => updateDoc(doc(as('apr'), 'stocktakes/t-review'), move('apr', 'Mere', 'review')))
await check('an approver signs it off, as themselves', true, () => updateDoc(doc(as('apr'), 'stocktakes/t-signoff'), move('apr', 'Mere', 'signedoff', { signedOffBy: 'apr', signedOffByName: 'Mere', signedOffAt: serverTimestamp() })))
await check('once signed off a stock admin can’t cancel it', false, () => updateDoc(doc(as('sa'), 'stocktakes/t-signed'), move('sa', 'Sam', 'cancelled')))
await check('nor take it back to review', false, () => updateDoc(doc(as('sa'), 'stocktakes/t-signed'), move('sa', 'Sam', 'review')))
await check('a counter can’t mark it entered', false, () => updateDoc(doc(as('ctr'), 'stocktakes/t-signed'), move('ctr', 'Cara', 'entered', { enteredBy: 'ctr', enteredByName: 'Cara', enteredAt: serverTimestamp() })))
await check('a stock admin marks it entered in MoneyWorks', true, () => updateDoc(doc(as('sa'), 'stocktakes/t-signed'), move('sa', 'Sam', 'entered', { enteredBy: 'sa', enteredByName: 'Sam', enteredAt: serverTimestamp() })))
await check('once entered, nothing moves', false, () => updateDoc(doc(as('admin1'), 'stocktakes/t-signed'), move('admin1', 'Ann', 'review')))
await check('a stock admin cancels one being set up', true, () => updateDoc(doc(as('sa'), 'stocktakes/new-sa'), move('sa', 'Sam', 'cancelled')))

console.log('\nCounting')
await check('a counter adds their own count while counting is open', true, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a1'), count('ctr')))
await check('a stock admin and an approver count too', true, () => setDoc(doc(as('apr'), 'stocktakes/t-count/counts/a2'), count('apr')))
await check('not in someone else’s name', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a3'), count('ctr2')))
await check('not without a stock role', false, () => setDoc(doc(as('eng'), 'stocktakes/t-count/counts/a4'), count('eng')))
await check('not a negative quantity', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a5'), count('ctr', { qty: -1 })))
await check('not without an area', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a6'), count('ctr', { area: '' })))
await check('not with other fields', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a7'), count('ctr', { cost: 3 })))
await check('something not on the list: no code, a description', true, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a8'), count('ctr', { code: '', desc: 'Box of example leads' })))
await check('but not with neither', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a9'), count('ctr', { code: '' })))
await check('a GS1 code’s lot and expiry go with it', true, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/a10'), count('ctr', { barcode: '09400000000017', lot: 'P2405', expiry: '2028-05-31' })))
await check('not before counting opens', false, () => setDoc(doc(as('sa'), 'stocktakes/new-admin/counts/b1'), count('sa')))
await check('not once it is sent for sign-off', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-signoff/counts/b2'), count('ctr')))
await check('a recount during review', true, () => setDoc(doc(as('ctr2'), 'stocktakes/t-review/counts/b3'), count('ctr2', { recheckOf: 'c-ctr' })))
await check('a counter changes their own count', true, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/c-ctr'), count('ctr', { qty: 4 })))
await check('but not someone else’s', false, () => setDoc(doc(as('ctr'), 'stocktakes/t-count/counts/c-ctr2'), count('ctr2', { qty: 9 })))
await check('a stock admin changes anyone’s, who counted it stays', true, () => setDoc(doc(as('sa'), 'stocktakes/t-count/counts/c-ctr2'), count('ctr2', { qty: 2 })))
await check('and can’t make it someone else’s', false, () => setDoc(doc(as('sa'), 'stocktakes/t-count/counts/c-ctr2'), count('sa', { qty: 2 })))
await check('a counter can’t remove someone else’s', false, () => deleteDoc(doc(as('ctr'), 'stocktakes/t-count/counts/c-ctr2')))
await check('a counter removes their own (Undo)', true, () => deleteDoc(doc(as('ctr'), 'stocktakes/t-count/counts/c-ctr')))
await check('after it is sent for sign-off, no changes', false, () => deleteDoc(doc(as('ctr'), 'stocktakes/t-signoff/counts/c-old')))

console.log('\nLearned barcodes')
await check('a counter teaches the hub a barcode', true, () => setDoc(doc(as('ctr'), 'stockCodes/09506000117690'), { code: 'EX-2', by: 'ctr', byName: 'Cara', at: serverTimestamp() }))
await check('not in someone else’s name', false, () => setDoc(doc(as('ctr'), 'stockCodes/09506000117691'), { code: 'EX-2', by: 'sa', byName: 'Sam', at: serverTimestamp() }))
await check('a counter can’t change one', false, () => setDoc(doc(as('ctr2'), 'stockCodes/09400000000017'), { code: 'EX-2', by: 'ctr2', byName: 'Cole', at: serverTimestamp() }))
await check('a stock admin corrects one', true, () => setDoc(doc(as('sa'), 'stockCodes/09400000000017'), { code: 'EX-2', by: 'sa', byName: 'Sam', at: serverTimestamp() }))
await check('a stock admin removes one', true, () => deleteDoc(doc(as('sa'), 'stockCodes/09506000117690')))
await check('someone with no stock role can’t add one', false, () => setDoc(doc(as('eng'), 'stockCodes/123'), { code: 'EX-1', by: 'eng', byName: 'Kiri', at: serverTimestamp() }))

console.log(`\n${pass} passed, ${fail} failed`)
await env.cleanup()
process.exit(fail ? 1 : 0)
