/* The Firestore side of Transfer (see transfer.js). Rules: rules/firestore.rules, `photoInbox/{uid}/shots`: the person's own, anyone signed in;
   an item is never changed once sent, only removed. A picture's parts are written first and its own document last, so a picture that shows in the
   list is always complete; a note is one small document. A file's bytes go to Cloud Storage first (rules/storage.rules, photoInbox/{uid}/{id}) and
   its document after, so a file in the list has its bytes; if the document is refused, the bytes are removed again. */
import { collection, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore'
import { deleteObject, getBlob, ref, uploadBytesResumable } from 'firebase/storage'
import { auth } from '../../../shared/firebase.js'
import { firestore } from '../../../shared/firestore.js'
import { fileStorage } from '../../../shared/storage.js'
import { DEFAULT_KEEP, cleanName, cleanText, deviceOf, expiredItems, fileProblem, keepUntil, kindOf, overQuota, splitParts, textProblem, tooBig, waitingBytes } from './transfer.js'
import { blobToBase64, partsToBlob } from './photoPrep.js'

const shots = (uid) => collection(firestore(), 'photoInbox', String(uid), 'shots')
const partRef = (uid, id, n) => doc(firestore(), 'photoInbox', String(uid), 'shots', String(id), 'shotParts', String(n))
const PER_BATCH = 4 // 4 parts of 700,000 characters is under 3 MB: well inside a request

const thisDevice = () => deviceOf(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)

const shape = (d) => {
  const x = d.data({ serverTimestamps: 'estimate' })
  const kind = x.kind === 'text' ? 'text' : x.kind === 'file' ? 'file' : 'image'
  return {
    id: d.id, kind, text: x.text || '', from: x.from || '', storagePath: x.storagePath || '',
    name: x.name || '', type: x.type || (kind === 'file' ? 'application/octet-stream' : 'image/jpeg'), w: x.w || 0, h: x.h || 0, bytes: x.bytes || 0, parts: x.parts || 0,
    thumb: x.thumb || '', size: x.size || '', createdAt: x.createdAt?.toMillis?.() || Date.now(), expiresAt: x.expiresAt?.toMillis?.() || 0,
  }
}

async function heldBytes(uid) {
  const snap = await getDocs(shots(uid))
  return waitingBytes(snap.docs.map(shape))
}

/** Calls `onList` with the person's items (newest first: a picture is { id, kind: 'image', name, type, w, h, bytes, parts, thumb, … }, a note { id, kind: 'text', text, … }; each has `from`, `createdAt`, `expiresAt`) now and whenever they change. Returns a function that stops it. */
export function watchItems(uid, onList, onError) {
  return onSnapshot(query(shots(uid), orderBy('createdAt', 'desc')), (snap) => onList(snap.docs.map(shape)), (e) => onError && onError(e))
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))])
const plain = (e, what = 'send to your other devices') => new Error(e?.code === 'permission-denied'
  ? `This account can’t ${what}, or the database rules for Transfer aren’t published yet.`
  : e?.code === 'timeout' ? 'That’s taking too long: check the connection and send again.'
    : (e?.message || 'It couldn’t be sent.'))

const storagePlain = (e) => {
  const code = String(e?.code || '')
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated' || code === 'storage/unknown') {
    return new Error('Pictures and notes still send. A file needs Cloud Storage turned on, and its rules published, before it can be sent.')
  }
  if (code === 'storage/canceled') return new Error('The send was cancelled.')
  if (code === 'storage/retry-limit-exceeded' || code === 'timeout') return new Error('That’s taking too long: check the connection and send again.')
  return new Error(e?.message || 'The file couldn’t be sent.')
}

/**
 * Sends one prepared picture (from photoPrep.js preparePhoto) to the signed-in person's inbox, to be kept `keepDays` days. Needs a connection
 * (a picture is too big to leave waiting on a phone). Resolves { id }. If it fails part-way what was written is removed again.
 */
export async function sendPhoto(p, { keepDays = DEFAULT_KEEP } = {}) {
  const user = auth?.currentUser
  if (!user) throw new Error('Sign in to the hub to send photos to your other devices.')
  if (navigator.onLine === false) throw new Error('There’s no connection. Connect, then send again.')
  const why = tooBig(p.bytes, p.name || 'That photo')
  if (why) throw new Error(why)
  const uid = user.uid
  let waiting = 0
  try { waiting = await heldBytes(uid) } catch (e) { throw plain(e) }
  const room = overQuota(waiting, p.bytes)
  if (room) throw new Error(room)
  const expiresAt = Timestamp.fromMillis(keepUntil(keepDays))
  const id = doc(shots(uid)).id
  const parts = splitParts(await blobToBase64(p.blob))
  const base = {
    name: String(p.name || '').slice(0, 200) || 'photo', type: p.type, w: p.w, h: p.h, bytes: p.bytes, parts: parts.length, thumb: p.thumb,
    size: p.size || 'medium', by: (user.email || '').toLowerCase(), createdAt: serverTimestamp(), expiresAt,
  }
  try {
    for (let i = 0; i < parts.length; i += PER_BATCH) {
      const batch = writeBatch(firestore())
      parts.slice(i, i + PER_BATCH).forEach((data, j) => batch.set(partRef(uid, id, i + j), { data, expiresAt }))
      await withTimeout(batch.commit(), 90000)
    }
    try {
      await withTimeout(setDoc(doc(shots(uid), id), { ...base, kind: 'image', from: thisDevice() }), 30000)
    } catch (e) {
      // The rules published before notes was added (the first Photos rules) don't know `kind` and `from`: send it as it was then, so photos
      // keep working until the new rules are published.
      if (e?.code !== 'permission-denied') throw e
      await withTimeout(setDoc(doc(shots(uid), id), base), 30000)
    }
  } catch (e) {
    const b = writeBatch(firestore())
    parts.forEach((_, i) => b.delete(partRef(uid, id, i)))
    b.commit().catch(() => {}) // best effort: the parts carry an expiry too
    throw plain(e)
  }
  return { id }
}

/** Sends a note (text) to the signed-in person's inbox, to be kept `keepDays` days. Resolves { id }. (Needs the rules that know notes.) */
export async function sendText(text, { keepDays = DEFAULT_KEEP } = {}) {
  const user = auth?.currentUser
  if (!user) throw new Error('Sign in to the hub to send text to your other devices.')
  if (navigator.onLine === false) throw new Error('There’s no connection. Connect, then send again.')
  const why = textProblem(text)
  if (why) throw new Error(why)
  const ref = doc(shots(user.uid))
  try {
    await withTimeout(setDoc(ref, {
      kind: 'text', text: cleanText(text), from: thisDevice(), by: (user.email || '').toLowerCase(), createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(keepUntil(keepDays)),
    }), 30000)
  } catch (e) { throw plain(e, 'send text to your other devices') }
  return { id: ref.id }
}

/**
 * Sends one file to Cloud Storage, then its inbox record, kept `keepDays` days. A file over the waiting total is refused before anything is
 * uploaded. If the record is refused, the uploaded bytes are removed. Resolves { id }.
 */
export async function sendFile(file, { keepDays = DEFAULT_KEEP } = {}) {
  const user = auth?.currentUser
  if (!user) throw new Error('Sign in to the hub to send files to your other devices.')
  if (navigator.onLine === false) throw new Error('There’s no connection. Connect, then send again.')
  const name = (cleanName(file?.name) || 'file').slice(0, 200)
  const why = fileProblem(file?.size, name)
  if (why) throw new Error(why)
  const uid = user.uid
  let waiting = 0
  try { waiting = await heldBytes(uid) } catch (e) { throw plain(e, 'send a file to your other devices') }
  const room = overQuota(waiting, file.size)
  if (room) throw new Error(room)
  const id = doc(shots(uid)).id
  const path = `photoInbox/${uid}/${id}`
  const storageRef = ref(fileStorage(), path)
  const expiresAtMs = keepUntil(keepDays)
  try {
    await new Promise((resolve, reject) => {
      uploadBytesResumable(storageRef, file, {
        contentType: (file.type || 'application/octet-stream').slice(0, 120),
        customMetadata: { expiresAt: String(expiresAtMs) },
      }).on('state_changed', () => {}, reject, resolve)
    })
  } catch (e) { throw storagePlain(e) }
  try {
    await withTimeout(setDoc(doc(shots(uid), id), {
      kind: 'file', name, type: (file.type || 'application/octet-stream').slice(0, 120), bytes: file.size, storagePath: path, from: thisDevice(),
      by: (user.email || '').toLowerCase(), createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(expiresAtMs),
    }), 30000)
  } catch (e) {
    deleteObject(storageRef).catch(() => {})
    throw plain(e, 'send a file to your other devices')
  }
  return { id }
}

/** A picture's contents, as a Blob (its parts, read and joined). */
export async function loadPhoto(uid, item) {
  const snap = await getDocs(collection(firestore(), 'photoInbox', String(uid), 'shots', item.id, 'shotParts'))
  if (snap.size < item.parts) throw new Error('This photo hasn’t finished arriving yet. Try again in a moment.')
  const parts = snap.docs.sort((a, b) => Number(a.id) - Number(b.id)).map((d) => d.data().data || '')
  return partsToBlob(parts, item.type)
}

/** A picture's or a file's contents, as a Blob. */
export async function loadItem(uid, item) {
  if (kindOf(item) !== 'file') return loadPhoto(uid, item)
  if (!item.storagePath) throw new Error('This file has no stored copy.')
  try { return await getBlob(ref(fileStorage(), item.storagePath)) } catch (e) { throw storagePlain(e) }
}

/** An item removed: a file's stored bytes, a picture with its parts, then the record. The record still goes if the bytes are already gone. */
export async function deleteItem(uid, item) {
  if (item.storagePath) {
    try { await deleteObject(ref(fileStorage(), item.storagePath)) } catch (e) { if (e?.code !== 'storage/object-not-found') throw e }
  }
  const b = writeBatch(firestore())
  if (kindOf(item) === 'image') for (let i = 0; i < Math.max(item.parts || 0, 1); i++) b.delete(partRef(uid, item.id, i))
  b.delete(doc(shots(uid), item.id))
  await b.commit()
}

/** Removes what has expired, quietly (the person has nothing to do about it). Resolves how many went. */
export async function purgeExpired(uid, list, now = Date.now()) {
  const gone = expiredItems(list, now)
  const done = await Promise.allSettled(gone.map((p) => deleteItem(uid, p)))
  return done.filter((r) => r.status === 'fulfilled').length
}
