/* Deliveries: the data, in Firestore (rules/firestore.rules, `deliveries` and `settings/deliveries`).

   deliveries/{id}: one truck trip (model.js says what's on it). settings/deliveries: { bookers: [uid], by, at }, who books
   the trucks and is told, changed here by an admin. The demo tracker asks for a loan's trips through addTrips and shows
   them on its loan cards through watchTrips.

   After a change someone should hear about (asked for, booked, cancelled), the trip carries an `event`
   ({ id, type, by, atMs }) and only its id goes to the proxy (notifyDelivery_), which reads it back, checks the change
   is the caller's and new, and picks who to tell itself: the bookers, or whoever asked for it. Test trips (a test-mode
   loan's) and `npm run dev` never tell anyone.

   With no .env (npm run dev) it keeps made-up trips in memory instead, so the screens can be tried. */
import { addDoc, collection, doc, getDocs, onSnapshot, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { auth, db } from '../../schedule/src/firebase.js'
import { PROXY_URL } from '../../../shared/proxy.js'
import { logActivity } from '../../../shared/activity.js'
import { activityLine, addDays } from './model.js'

export const COL = 'deliveries'
const SETTINGS = ['settings', 'deliveries']
const live = !!db
// npm run dev (even with a .env) tells nobody, as the tracker's dev server never sends Simpro, email or pushes.
const quiet = !!import.meta.env?.DEV

/** This device is in the demo tracker's test mode (its Manage, Test mode): test trips show, and tell nobody. */
export function testMode() {
  try { return localStorage.getItem('testMode') === '1' } catch { return false }
}

const newEventId = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4)
const eventOf = (type, me) => ({ id: newEventId(), type, by: me.uid, atMs: Date.now() })

// ── Made-up data for npm run dev ───────────────────────────────────────────────────────────────────

const local = { trips: null, settings: { bookers: ['dev-ops'] }, tripSubs: new Set(), setSubs: new Set() }
function localTrips() {
  if (local.trips) return local.trips
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date())
  const base = { checks: {}, routeLink: '', devices: [], booking: { day: '', time: '', company: '', driver: '', ref: '' }, dateWhenBooked: '', remindedOn: '', requestedBy: 'dev', requestedByName: 'Sam Lee', createdAt: Date.now(), updatedAt: Date.now(), updatedByName: 'Sam Lee', test: false }
  local.trips = [
    { ...base, id: 'dev1', kind: 'deliver', status: 'to-book', batchId: '', date: addDays(today, 4), customer: 'Waikato Hospital', deliverTo: 'Waikato Hospital\nLoading dock B, Pembroke Street', customerContact: 'Clinical engineering, 07 000 0000', repContact: 'Sam Lee', details: 'A9 anaesthesia machine on a pallet. Lift available.', devices: ['100201 A9 Anaesthesia'] },
    { ...base, id: 'dev2', kind: 'collect', status: 'to-book', batchId: '', date: addDays(today, 16), customer: 'Waikato Hospital', deliverTo: 'Waikato Hospital\nLoading dock B, Pembroke Street', details: 'Collect the A9 at the end of the trial.' },
    { ...base, id: 'dev3', kind: 'deliver', status: 'booked', batchId: '', date: addDays(today, 2), customer: 'Christchurch Hospital', deliverTo: 'Christchurch Hospital\nTheatre store', routeLink: 'https://maps.example.test/route', checks: { assemble: true, tools: true },
      booking: { day: addDays(today, 2), time: '9:00 am', company: 'Mainfreight', driver: 'Pita', ref: 'MF-1123' }, dateWhenBooked: addDays(today, 2) },
    { ...base, id: 'dev4', kind: 'deliver', status: 'done', batchId: '', date: addDays(today, -9), customer: 'Nelson Hospital', deliverTo: 'Nelson Hospital' },
  ]
  return local.trips
}
const tellLocal = () => { const all = localTrips().map((t) => ({ ...t })); local.tripSubs.forEach((cb) => cb(all)) }

// ── Reading ────────────────────────────────────────────────────────────────────────────────────────

/** Every trip, live: cb([{ id, ...fields }]). */
export function watchTrips(cb, onError) {
  if (!live) { local.tripSubs.add(cb); setTimeout(tellLocal, 0); return () => local.tripSubs.delete(cb) }
  return onSnapshot(collection(db, COL), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError)
}

/** Who books the trucks, live: cb({ bookers: [uid] }). */
export function watchSettings(cb, onError) {
  if (!live) { local.setSubs.add(cb); setTimeout(() => cb({ ...local.settings }), 0); return () => local.setSubs.delete(cb) }
  return onSnapshot(doc(db, ...SETTINGS), (snap) => cb(snap.exists() ? snap.data() : { bookers: [] }), onError)
}

/** The loans these trips come from, live: cb({ [batchId]: loan }). A loan that isn't there is left out. */
export function watchLoans(batchIds, cb) {
  const ids = [...new Set(batchIds.filter(Boolean))]
  if (!live || !ids.length) { setTimeout(() => cb({}), 0); return () => {} }
  const got = {}
  const unsubs = ids.map((id) => onSnapshot(doc(db, 'loans', id), (snap) => {
    if (snap.exists()) got[id] = snap.data(); else delete got[id]
    cb({ ...got })
  }, (e) => console.warn('[deliveries] a loan was not read', e?.code || e)))
  return () => unsubs.forEach((u) => u())
}

/** Everyone on the hub, for choosing who books: [{ uid, name, email }], by name. */
export async function loadPeople() {
  if (!live) return [{ uid: 'dev-ops', name: 'Kit Example', email: '', mobile: '021 000 0001' }, { uid: 'dev', name: 'Sam Lee', email: '', mobile: '021 000 0002' }, { uid: 'dev-new', name: 'Ann Newbie', email: '', mobile: '', pending: true }]
  const snap = await getDocs(collection(db, 'users'))
  // Everyone on the staff list, with their work mobile (rep contacts); `pending` ones haven't signed in yet.
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }))
    .filter((u) => u.displayName)
    .map((u) => ({ uid: u.uid, name: u.displayName, email: u.email || '', mobile: u.workMobile || '', pending: !!u.pending }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

// ── Changing ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Asks the proxy to tell whoever should hear about these trips' latest change. Sends only their ids. Never throws;
 * resolves to the proxy's answer ({ success, people, pushed, emailed }) or null.
 */
export async function notify(ids) {
  if (!live || quiet || !ids.length) return null
  try {
    const idToken = await auth.currentUser?.getIdToken()
    if (!idToken) return null
    // text/plain keeps it a simple request (no CORS preflight, which Apps Script can't answer).
    const res = await fetch(PROXY_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ action: 'notifyDelivery', idToken, ids }) })
    return await res.json()
  } catch (e) {
    console.warn('[deliveries] nobody told', e)
    return null
  }
}

/** New trips (from a loan, or one added by hand): saved together, the bookers told. Resolves to their ids. */
export async function addTrips(trips, me) {
  if (!trips.length) return []
  const event = eventOf('requested', me)
  let ids
  if (!live) {
    ids = trips.map((t) => { const id = 'dev' + newEventId(); localTrips().push({ ...t, id, event }); return id })
    tellLocal()
  } else if (trips.length === 1) {
    ids = [(await addDoc(collection(db, COL), { ...trips[0], event })).id]
  } else {
    const batch = writeBatch(db)
    ids = trips.map((t) => { const ref = doc(collection(db, COL)); batch.set(ref, { ...t, event }); return ref.id })
    await batch.commit()
  }
  logActivity(me, activityLine('requested', trips), { app: 'deliveries' })
  if (!trips.every((t) => t.test)) notify(ids)
  return ids
}

/**
 * A change to one trip. `type` names a change someone should hear about ('booked', 'cancelled'; told), one for the
 * activity log only ('done', 'unbooked'), or none (the details, saved as they're typed: logged once per trip and
 * screen visit by the screen, not on every save).
 */
export async function changeTrip(trip, patch, me, type = '') {
  const tell = type === 'booked' || type === 'rebooked' || type === 'cancelled'
  const fields = { ...patch, updatedAt: Date.now(), updatedByName: me.name, ...(tell ? { event: eventOf(type, me) } : {}) }
  if (!live) {
    const t = localTrips().find((x) => x.id === trip.id)
    if (t) Object.assign(t, fields)
    tellLocal()
  } else {
    await updateDoc(doc(db, COL, trip.id), fields)
  }
  if (type) logActivity(me, activityLine(type, [trip]), { app: 'deliveries' })
  if (tell && !trip.test) notify([trip.id])
}

/** Who books the trucks (admins). */
export async function saveBookers(uids, me) {
  const next = { bookers: [...new Set(uids)].slice(0, 20), by: me.name, at: Date.now() }
  if (!live) { local.settings = next; local.setSubs.forEach((cb) => cb({ ...next })) } else await setDoc(doc(db, ...SETTINGS), next)
  logActivity(me, activityLine('bookers', next.bookers), { app: 'deliveries' })
}
