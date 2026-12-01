/* The Firestore side of the Photos tab (see photoInbox.js). Rules: rules/firestore.rules, `photoInbox/{uid}/shots`: the person's own, while
   on one of the Bench's teams; a photo is never changed once sent, only removed. A photo's parts are written first and its own document last,
   so a photo that shows in the list is always complete. */
import { collection, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore'
import { auth } from '../../../shared/firebase.js'
import { firestore } from '../../../shared/firestore.js'
import { DEFAULT_KEEP, expiredPhotos, keepUntil, splitParts, tooBig } from './photoInbox.js'
import { blobToBase64, partsToBlob } from './photoPrep.js'

const shots = (uid) => collection(firestore(), 'photoInbox', String(uid), 'shots')
const partRef = (uid, id, n) => doc(firestore(), 'photoInbox', String(uid), 'shots', String(id), 'shotParts', String(n))
const PER_BATCH = 4 // 4 parts of 700,000 characters is under 3 MB: well inside a request

const shape = (d) => {
  const x = d.data({ serverTimestamps: 'estimate' })
  return {
    id: d.id, name: x.name || '', type: x.type || 'image/jpeg', w: x.w || 0, h: x.h || 0, bytes: x.bytes || 0, parts: x.parts || 0,
    thumb: x.thumb || '', size: x.size || '', createdAt: x.createdAt?.toMillis?.() || Date.now(), expiresAt: x.expiresAt?.toMillis?.() || 0,
  }
}

/** Calls `onList` with the person's photos (newest first, each { id, name, type, w, h, bytes, parts, thumb, createdAt, expiresAt }) now and whenever they change. Returns a function that stops it. */
export function watchPhotos(uid, onList, onError) {
  return onSnapshot(query(shots(uid), orderBy('createdAt', 'desc')), (snap) => onList(snap.docs.map(shape)), (e) => onError && onError(e))
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))])
const plain = (e) => new Error(e?.code === 'permission-denied'
  ? 'This account can’t send photos to the PC (it needs to be on one of the Test Bench’s teams), or the database rules for Photos aren’t published yet.'
  : e?.code === 'timeout' ? 'That’s taking too long: check the connection and send again.'
    : (e?.message || 'It couldn’t be sent.'))

/**
 * Sends one prepared photo (from photoPrep.js preparePhoto) to the signed-in person's inbox, to be kept `keepDays` days. Needs a connection
 * (a photo is too big to leave waiting on a phone). Resolves { id }. If it fails part-way what was written is removed again.
 */
export async function sendPhoto(p, { keepDays = DEFAULT_KEEP } = {}) {
  const user = auth?.currentUser
  if (!user) throw new Error('Sign in to the hub to send photos to your PC.')
  if (navigator.onLine === false) throw new Error('There’s no connection. Connect, then send again.')
  const why = tooBig(p.bytes, p.name || 'That photo')
  if (why) throw new Error(why)
  const uid = user.uid
  const expiresAt = Timestamp.fromMillis(keepUntil(keepDays))
  const id = doc(shots(uid)).id
  const parts = splitParts(await blobToBase64(p.blob))
  try {
    for (let i = 0; i < parts.length; i += PER_BATCH) {
      const batch = writeBatch(firestore())
      parts.slice(i, i + PER_BATCH).forEach((data, j) => batch.set(partRef(uid, id, i + j), { data, expiresAt }))
      await withTimeout(batch.commit(), 90000)
    }
    await withTimeout(setDoc(doc(shots(uid), id), {
      name: String(p.name || '').slice(0, 200) || 'photo', type: p.type, w: p.w, h: p.h, bytes: p.bytes, parts: parts.length, thumb: p.thumb,
      size: p.size || 'medium', by: (user.email || '').toLowerCase(), createdAt: serverTimestamp(), expiresAt,
    }), 30000)
  } catch (e) {
    const b = writeBatch(firestore())
    parts.forEach((_, i) => b.delete(partRef(uid, id, i)))
    b.commit().catch(() => {}) // best effort: the parts carry an expiry too
    throw plain(e)
  }
  return { id }
}

/** A photo's picture, as a Blob (its parts, read and joined). */
export async function loadPhoto(uid, photo) {
  const snap = await getDocs(collection(firestore(), 'photoInbox', String(uid), 'shots', photo.id, 'shotParts'))
  if (snap.size < photo.parts) throw new Error('This photo hasn’t finished arriving yet. Try again in a moment.')
  const parts = snap.docs.sort((a, b) => Number(a.id) - Number(b.id)).map((d) => d.data().data || '')
  return partsToBlob(parts, photo.type)
}

/** A photo and its parts, removed together. */
export async function deletePhoto(uid, photo) {
  const b = writeBatch(firestore())
  for (let i = 0; i < Math.max(photo.parts || 0, 1); i++) b.delete(partRef(uid, photo.id, i))
  b.delete(doc(shots(uid), photo.id))
  await b.commit()
}

/** Removes what has expired, quietly (the person has nothing to do about it). Resolves how many went. */
export async function purgeExpired(uid, list, now = Date.now()) {
  const gone = expiredPhotos(list, now)
  const done = await Promise.allSettled(gone.map((p) => deletePhoto(uid, p)))
  return done.filter((r) => r.status === 'fulfilled').length
}
