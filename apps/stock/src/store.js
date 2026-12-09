/* The stock take's data (rules/firestore.rules, "Stock take"):
     stocktakes/{id}              name, status, areas, scope, how many products: everyone with a stock role reads it
     stocktakes/{id}/items/{n}    what is counted, CHUNK products a document, no quantities or costs
     stocktakes/{id}/expected/{n} MoneyWorks' quantity and cost, same chunks: stock admins and approvers only
   (counts/ and stockCodes/ come with counting, build step 2.)
   With no database (`npm run dev` without a .env) it all runs in memory, starting empty.

   Every change logs one line to the activity log, in words and counts: never quantities, costs or product names. */
import { collection, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { auth, db } from '../../schedule/src/firebase.js'
import { logActivity } from '../../../shared/activity.js'
import { fmtNum } from './model.js'

const log = (text) => logActivity(null, text, { app: 'stock' })
const me = () => auth?.currentUser?.uid || 'local'
const plural = (n, one, many = one + 's') => `${fmtNum(n)} ${n === 1 ? one : many}`

/* In memory, for `npm run dev` without a database. */
const local = { list: [], items: {}, expected: {} }
const listeners = new Set()
const tell = () => listeners.forEach((cb) => cb([...local.list]))
const nowStamp = () => ({ toMillis: () => Date.now(), toDate: () => new Date() })

/** Every stock take, newest first: cb gets the list now and on every change. Returns the stop function. */
export function watchStocktakes(cb, onError) {
  if (!db) {
    listeners.add(cb)
    queueMicrotask(() => cb([...local.list]))
    return () => listeners.delete(cb)
  }
  const q = query(collection(db, 'stocktakes'), orderBy('createdAt', 'desc'))
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError)
}

/**
 * Saves a new stock take (model.js buildStocktake) in one go: the record, its items and its expected chunks. A few
 * thousand products are a dozen or so documents, well inside one batch. Returns the new id.
 */
export async function createStocktake(built, byName) {
  const who = { createdBy: me(), createdByName: String(byName || '').slice(0, 120) }
  if (!db) {
    const id = 'local-' + Date.now().toString(36)
    local.list.unshift({ id, ...built.doc, ...who, createdAt: nowStamp(), updatedAt: nowStamp(), updatedBy: me() })
    local.items[id] = built.items
    local.expected[id] = built.expected
    tell()
    return id
  }
  const ref = doc(collection(db, 'stocktakes'))
  const batch = writeBatch(db)
  batch.set(ref, { ...built.doc, ...who, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me() })
  built.items.forEach((rows, n) => batch.set(doc(ref, 'items', String(n)), { n, rows }))
  built.expected.forEach((rows, n) => batch.set(doc(ref, 'expected', String(n)), { n, rows }))
  await batch.commit()
  log(`Set up a stock take of ${plural(built.doc.productCount, 'product')} in ${plural(built.doc.areas.length, 'area')}`)
  return ref.id
}

const STATUS_WORDS = { counting: 'Opened counting on', review: 'Closed counting on', cancelled: 'Cancelled' }

/** Moves a stock take on (or cancels it). The rules say who may make which move. */
export async function setStatus(t, status, byName) {
  const change = { status, statusBy: me(), statusByName: String(byName || '').slice(0, 120) }
  if (!db) {
    Object.assign(local.list.find((x) => x.id === t.id) || {}, change, { statusAt: nowStamp(), updatedAt: nowStamp(), updatedBy: me() })
    tell()
    return
  }
  await updateDoc(doc(db, 'stocktakes', t.id), { ...change, statusAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me() })
  log(`${STATUS_WORDS[status] || 'Changed'} a stock take`)
}

async function readChunks(id, part) {
  if (!db) return (local[part][id] || []).flat()
  const snap = await getDocs(collection(db, 'stocktakes', id, part))
  return snap.docs.map((d) => d.data()).sort((a, b) => a.n - b.n).flatMap((d) => d.rows || [])
}

/** What is being counted (every product of the stock take). */
export const loadItems = (id) => readChunks(id, 'items')
/** What MoneyWorks expects, and costs. Refused for counters by the rules. */
export const loadExpected = (id) => readChunks(id, 'expected')

/** Whether there is a database; without one (dev) the page offers a made-up export. */
export const hasDatabase = () => !!db
