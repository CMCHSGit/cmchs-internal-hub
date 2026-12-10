// Website enquiries (the Enquiries tab): what customers send through the
// contact form on the public CHS website.
//
//   webEnquiries/{id}                          name, organisation, email, phone, topic,
//                                              message, product, page, journey (the pages viewed in
//                                              that visit), fileCount, createdAt
//                                              status 'new' | 'picked' | 'done', note,
//                                              handledBy, handledByUid, updatedAt
//   webEnquiries/{id}/files/{n}                { name, type, bytes, parts }
//   webEnquiries/{id}/files/{n}/parts/{k}      { data }  base64, the way Asks keeps files
//
// The enquiry is written by the web-enquiries Apps Script (backend/apps-script/
// web-enquiries), not by anyone's browser. The Sales and Management teams and the
// admins read it and work it here: pick it up, note what happened, mark it done.
// The Engineers team sees and works the "Service request" ones only.
// firestore.rules enforces who sees and changes what. The activity log gets a line
// when one is worked, never the customer's details.
import { canView, sizeLabel, toBlob } from '../../asks/src/files.js'
import { log } from './log.js'

export { canView, sizeLabel }

export const STATUSES = [
  { id: 'new', label: 'New', tone: 'purple' },
  { id: 'picked', label: 'Being handled', tone: 'orange' },
  { id: 'done', label: 'Done', tone: 'green-solid' },
]
export const statusOf = id => STATUSES.find(s => s.id === id) || STATUSES[0]

/** Teams (besides admins) who see enquiries. The same list as isEnquiryTeam() in firestore.rules. */
export const ENQUIRY_TEAMS = ['Sales', 'Management']
export const isEnquiryTeam = me => !!me && (me.role === 'admin' || ENQUIRY_TEAMS.includes(me.team))

/** The Engineers team sees the "Service request" enquiries only (firestore.rules: isServiceTeam, canSeeEnquiry). */
export const SERVICE_TOPIC = 'Service request'
export const SERVICE_TEAMS = ['Engineers']
export const isServiceTeam = me => !!me && SERVICE_TEAMS.includes(me.team)
/** What a person sees: 'all' (admins, Sales, Management), 'service' (Engineers), or null (nothing). */
export const enquiryScope = me => (isEnquiryTeam(me) ? 'all' : isServiceTeam(me) ? 'service' : null)
/** An Engineer's list and count must ask for the service requests, or the rules refuse them. */
const scopedQuery = (f, db, scope, ...filters) => {
  const rules = scope === 'service' ? [...filters, f.where('topic', '==', SERVICE_TOPIC)] : filters
  return rules.length ? f.query(f.collection(db, 'webEnquiries'), ...rules) : f.collection(db, 'webEnquiries')
}

export const MAX_NOTE = 2000

/** New ones first, then being handled, then done; newest first within each. */
export function sortEnquiries(list) {
  const rank = e => ({ new: 0, picked: 1, done: 2 }[e.status] ?? 0)
  return [...list].sort((a, b) => rank(a) - rank(b) || (b.createdMs || 0) - (a.createdMs || 0))
}

export const newCount = list => list.filter(e => (e.status || 'new') === 'new').length

/** "name <email>" style line the team can copy into a reply. */
export const replyTo = e => `${e.name || ''} <${e.email || ''}>`.trim()

// ── Backend ───────────────────────────────────────────────────────────────

const devMode = import.meta.env?.DEV && !import.meta.env?.VITE_FIREBASE_API_KEY
const local = new Map()
let fsPromise = null
async function fs() {
  if (!fsPromise) {
    fsPromise = Promise.all([import('firebase/app'), import('firebase/firestore'), import('../../../shared/firestore.js')]).then(([{ getApp }, f, s]) => ({ f, db: s.firestore(getApp()) }))
  }
  return fsPromise
}
const withMs = d => ({ id: d.id, ...d.data(), createdMs: d.data().createdAt?.toMillis?.() || Date.now() })

/** Every enquiry this person may see, ready sorted: all of them, or for an Engineer the service requests (the rules refuse anyone else). */
export async function loadEnquiries(me) {
  const scope = enquiryScope(me)
  if (devMode) {
    if (!local.size) seedLocal()
    const all = [...local.values()]
    return sortEnquiries(scope === 'service' ? all.filter(e => e.topic === SERVICE_TOPIC) : all)
  }
  const { f, db } = await fs()
  return sortEnquiries((await f.getDocs(scopedQuery(f, db, scope))).docs.map(withMs))
}

/** The team member takes it on, so the others can see it's looked after. */
export async function pickUp(user, e) {
  const data = { status: 'picked', handledBy: user.displayName || user.email || '', handledByUid: user.uid }
  await write(e, data)
  log('Picked up a website enquiry')
  return data
}

/** Status and a private note (the customer never sees it). */
export async function saveWork(user, e, { status, note }) {
  const data = { status: statusOf(status).id, note: String(note ?? '').trim().slice(0, MAX_NOTE) }
  if (data.status !== 'new' && !e.handledByUid) Object.assign(data, { handledBy: user.displayName || user.email || '', handledByUid: user.uid })
  await write(e, data)
  if (data.status !== (e.status || 'new')) log(`Set a website enquiry to "${statusOf(data.status).label}"`)
  return data
}

async function write(e, data) {
  if (devMode) { Object.assign(local.get(e.id), data); return }
  const { f, db } = await fs()
  await f.updateDoc(f.doc(db, 'webEnquiries', e.id), { ...data, updatedAt: f.serverTimestamp() })
}

/** Admins only. Removes the attachments' parts, then their records, then the enquiry. */
export async function deleteEnquiry(e) {
  if (devMode) { local.delete(e.id); return }
  const { f, db } = await fs()
  const files = await f.getDocs(f.collection(db, 'webEnquiries', e.id, 'files'))
  for (const file of files.docs) {
    const parts = await f.getDocs(f.collection(db, 'webEnquiries', e.id, 'files', file.id, 'parts'))
    await Promise.all(parts.docs.map(p => f.deleteDoc(p.ref)))
    await f.deleteDoc(file.ref)
  }
  await f.deleteDoc(f.doc(db, 'webEnquiries', e.id))
  log('Deleted a website enquiry')
}

/** The attachments' names, types and sizes (small; the contents are read only when one is opened). */
export async function loadFiles(e) {
  if (!(e.fileCount > 0)) return []
  if (devMode) return []
  const { f, db } = await fs()
  const snap = await f.getDocs(f.collection(db, 'webEnquiries', e.id, 'files'))
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(a.id) - Number(b.id))
}

/** An attachment's contents as a Blob. */
export async function loadFileBlob(e, file) {
  const { f, db } = await fs()
  const snap = await f.getDocs(f.collection(db, 'webEnquiries', e.id, 'files', file.id, 'parts'))
  const parts = snap.docs.sort((a, b) => Number(a.id) - Number(b.id)).map(d => d.data().data)
  return toBlob(parts, file.type)
}

function seedLocal() {
  const now = Date.now()
  const base = { organisation: '', phone: '', product: '', page: '', journey: [], fileCount: 0, note: '' }
  const rows = [
    { name: 'Test Customer', email: 'test@example.nz', topic: 'Sales enquiry', message: 'Dummy enquiry for development.', status: 'new', createdMs: now - 3600e3, organisation: 'Example Hospital', product: 'BeneVision N1', journey: ['/', '/products/benevision-n1/', '/contact/'] },
    { name: 'Another Test', email: 'another@example.nz', topic: 'Demonstration', message: 'Could we see the monitor in action?', status: 'picked', handledBy: 'Dev User', handledByUid: 'dev', createdMs: now - 86400e3 },
  ]
  rows.forEach((r, i) => local.set('dev' + i, { id: 'dev' + i, ...base, ...r }))
}

// ── The header's red count ────────────────────────────────────────────────

/**
 * What this person sees (enquiryScope), read from their own user record: the header shows the Enquiries
 * tab only to them. 'all', 'service' or null.
 */
export async function enquiryAccess(uid) {
  if (devMode) return 'all'
  const { f, db } = await fs()
  const snap = await f.getDoc(f.doc(db, 'users', uid))
  return snap.exists() ? enquiryScope(snap.data()) : null
}

/**
 * Calls onCount(n) now and whenever the number of enquiries nobody has picked up yet changes,
 * as it happens. Returns the function that stops it. onError if the rules refuse (not the team).
 */
export async function watchNewEnquiries(onCount, onError = () => {}, scope = 'all') {
  if (devMode) { if (!local.size) seedLocal(); onCount(newCount([...local.values()].filter(e => scope !== 'service' || e.topic === SERVICE_TOPIC))); return () => {} }
  const { f, db } = await fs()
  return f.onSnapshot(scopedQuery(f, db, scope, f.where('status', '==', 'new')), s => onCount(s.size), onError)
}
