/* The Dashboard's two small collections in the staff schedule's Firestore (rules/firestore.rules):

   simproJobReads/{companyId}-{jobId}  { companyId, jobId, readAt, by, byName }
     "Mark as read": someone has looked at this job. One mark for the whole team (not one each), so the first person to deal with a job
     clears it for everyone. Anyone with Simpro access marks or unmarks; the mark is theirs (`by` must be their own sign-in).
   simproJobWatch/{companyId}-{jobId}  { companyId, jobId, stage, since, alertedAt? }
     Written only by the morning timer in the proxy (simproJobAlertRun_): the day it first saw the job in its stage, and when it sent the
     "over a month" alert. The page only reads it, to show how long a job has really been in its stage.

   Nothing here touches Simpro: marking a job as read is the hub's own note, not a Simpro change. */
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, where, writeBatch } from 'firebase/firestore'
import { auth } from '../../schedule/src/firebase.js'
import { firestore } from '../../../shared/firestore.js'
import { logActivity } from '../../../shared/activity.js'
import { rowKey } from './dashboard.js'

const READS = 'simproJobReads'
const WATCH = 'simproJobWatch'
const BATCH = 400 // Firestore allows 500 writes to a batch

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : null)

/** Who has marked which job as read, live: cb({ [key]: { readAt, by, byName } }). `onError` gets the Firestore error (rules not published, offline). */
export function watchReads(companyId, cb, onError) {
  return onSnapshot(
    query(collection(firestore(), READS), where('companyId', '==', companyId)),
    (snap) => {
      const out = {}
      snap.docs.forEach((d) => {
        const v = d.data({ serverTimestamps: 'estimate' })
        out[d.id] = { readAt: ms(v.readAt) ?? Date.now(), by: v.by || '', byName: v.byName || '' }
      })
      cb(out)
    },
    onError,
  )
}

/** What the morning timer has seen, live: cb({ [key]: { stage, since, alertedAt } }). A page without it still works (it judges by Simpro's dates). */
export function watchStages(companyId, cb, onError) {
  return onSnapshot(
    query(collection(firestore(), WATCH), where('companyId', '==', companyId)),
    (snap) => {
      const out = {}
      snap.docs.forEach((d) => {
        const v = d.data()
        if (typeof v.stage === 'string' && Number.isFinite(v.since)) out[d.id] = { stage: v.stage, since: v.since, alertedAt: Number.isFinite(v.alertedAt) ? v.alertedAt : null }
      })
      cb(out)
    },
    onError,
  )
}

const words = (n) => (n === 1 ? 'job' : 'jobs')
const listed = (ids) => (ids.length <= 5 ? ids.join(', ') : `${ids.slice(0, 5).join(', ')} and ${ids.length - 5} more`)

/** Marks these jobs (ids) as read for the team. Throws if Firestore refuses; logs one line to the hub's activity log once it worked. */
export async function markRead(companyId, ids) {
  const user = auth?.currentUser
  if (!user) throw new Error('Sign in to the hub first.')
  const db = firestore()
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = writeBatch(db)
    ids.slice(i, i + BATCH).forEach((id) => batch.set(doc(db, READS, rowKey(companyId, id)), {
      companyId, jobId: Number(id), readAt: serverTimestamp(), by: user.uid, byName: String(user.displayName || user.email || '').slice(0, 80),
    }))
    await batch.commit()
  }
  logActivity(null, `Marked Simpro ${words(ids.length)} ${listed(ids)} as read`, { app: 'simprojobs' })
}

/** Takes the mark off a job (it needs a look again if it is still Pending and a week old). */
export async function markUnread(companyId, id) {
  await deleteDoc(doc(firestore(), READS, rowKey(companyId, id)))
  logActivity(null, `Marked Simpro job ${id} as unread`, { app: 'simprojobs' })
}
