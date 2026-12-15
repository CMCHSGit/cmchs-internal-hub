// Files and text handed to the installed hub from another Android app (the
// manifest share target). The service worker catches the POST, because GitHub
// Pages has no server to receive it, and keeps the files here until Transfer
// is open and the person is signed in. Blobs stay blobs: a 1 GB file is never
// turned into a string. No Firebase and no DOM, so the worker and the page
// both import it, and shareText can be tested on its own.

const DB_NAME = 'cmchs-transfer-share'
const STORE = 'shares'

/** Title, text and url from a share, in that order, with blanks and repeats left out. */
export function shareText(fields) {
  const out = []
  const seen = new Set()
  for (const raw of [fields?.title, fields?.text, fields?.url]) {
    const t = String(raw ?? '').trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out.join('\n')
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onerror = () => reject(req.error || new Error('The share could not be kept on this device.'))
    req.onsuccess = () => resolve(req.result)
  })
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('The share could not be kept on this device.'))
    tx.onabort = () => reject(tx.error || new Error('The share could not be kept on this device.'))
  })
}

/** Keeps one share (its files as blobs). Resolves its id. An empty file is left out. */
export async function saveShare({ title = '', text = '', url = '', files = [] } = {}) {
  const kept = []
  for (const file of files) {
    if (!file || typeof file.arrayBuffer !== 'function' || !file.size) continue
    kept.push(file)
  }
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ id, title: String(title || ''), text: String(text || ''), url: String(url || ''), files: kept, createdAt: Date.now() })
    await txDone(tx)
  } finally { db.close() }
  return id
}

/** Every share still waiting, oldest first. */
export async function listShares() {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readonly')
    const finished = txDone(tx)
    const req = tx.objectStore(STORE).getAll()
    const rows = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || [])
      req.onerror = () => reject(req.error || new Error('The share could not be read on this device.'))
    })
    await finished
    return rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
  } finally { db.close() }
}

/** Replaces one share (used to drop a file once that file has been sent). */
export async function replaceShare(share) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(share)
    await txDone(tx)
  } finally { db.close() }
}

/** Forgets one share, once everything in it has been sent or the person skips it. */
export async function removeShare(id) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    await txDone(tx)
  } finally { db.close() }
}
