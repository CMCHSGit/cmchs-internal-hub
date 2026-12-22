/* The patient folder (PDMR's Storing Directory) and what goes with it: opening it again next time, Refresh and Import.

   The person chooses one folder on their own computer to keep exports in. This browser remembers WHICH folder (a
   handle, in IndexedDB), never what is in it: no file, patient name or ID is stored. The browser asks before the page
   may read the folder again on a later visit. Chrome and Edge only; other browsers have no such handle, so there the
   page works by dropping or choosing files each time.

   Refresh reads a folder again and says what is new. Import copies exports from a USB stick into the patient folder,
   when the person asks for it: it only ever adds folders, and never writes over one that is there. */
import { DETAILS_FILE } from './patient.js'

const DB = 'umec12-folder', STORE = 'handles', KEY = 'patients'

const openDb = () => new Promise((resolve, reject) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => r.result.createObjectStore(STORE)
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
const run = async (mode, fn) => {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(tx.error || req.error)
    })
  } finally { db.close() }
}

/** Whether this browser can hand over a folder and remember it. */
export const canKeepFolder = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined'
export const keptFolder = () => run('readonly', s => s.get(KEY)).then(h => h || null).catch(() => null)
export const keepFolder = (handle) => run('readwrite', s => s.put(handle, KEY))
export const forgetFolder = () => run('readwrite', s => s.delete(KEY)).catch(() => {})

/** The browser's folder chooser: the folder's handle, or null when the person cancelled. */
export async function pickFolder(id = 'umec12-patients') {
  try { return await window.showDirectoryPicker({ id, mode: 'read' }) } catch (e) {
    if (e?.name === 'AbortError') return null
    throw e
  }
}

/** Whether the page may read (or write to) a folder, asking when the browser needs it. Call from a click. */
export async function allow(handle, mode = 'read') {
  if (typeof handle?.queryPermission !== 'function') return !!handle
  if ((await handle.queryPermission({ mode })) === 'granted') return true
  return (await handle.requestPermission({ mode })) === 'granted'
}

/** Why a folder couldn't be read, in words. */
export const folderProblem = (e, name) => e?.name === 'NotFoundError'
  ? `The folder “${name}” isn’t there any more: it was moved, renamed or deleted, or its drive isn’t connected. Connect the drive and try again, or choose the folder again in Setup.`
  : `The folder “${name}” couldn’t be read: ${e?.message || e}`

/* ---- Refresh ---- */

const sizeOf = (it) => (it.file ? it.file.size : it.bytes.length)
const exportFiles = (p) => [...p.files].filter(([n]) => n !== DETAILS_FILE).sort((a, b) => (a[0] < b[0] ? -1 : 1))

/** What a patient's export files look like from outside (names, sizes, dates), without the saved details file. */
export const signature = (p) => exportFiles(p).map(([n, it]) => `${n}:${sizeOf(it)}:${it.file?.lastModified ?? ''}`).join('|')

/**
 * The list after reading the folder again. A patient whose folder and files are as they were keeps its id (so its
 * edits, and the patient being open, carry on); one that is new, or whose files have changed (another export copied
 * over it, perhaps another patient's), gets a new id. `{ list, kept: Set(id), added, changed, gone, nextId }`.
 */
export function refreshPatients(old, now, nextId = Math.max(-1, ...old.map(p => p.id)) + 1) {
  const before = new Map(old.map(p => [p.dir, p]))
  const kept = new Set(), added = [], changed = []
  const list = now.map(p => {
    const was = before.get(p.dir)
    if (was && signature(was) === signature(p)) { kept.add(was.id); return { ...p, id: was.id } }
    const q = { ...p, id: nextId++ }
    ;(was ? changed : added).push(q)
    return q
  })
  const dirs = new Set(now.map(p => p.dir))
  return { list, kept, added, changed, gone: old.filter(p => !dirs.has(p.dir)), nextId }
}

const some = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** What Refresh found, in words. */
export function refreshText({ added, changed, gone }, name) {
  const out = [added.length ? `${some(added.length, 'new patient')} found.` : `No new patients in “${name}”.`]
  if (changed.length) out.push(`${some(changed.length, 'folder')} had different files from last time and ${changed.length === 1 ? 'was' : 'were'} read again.`)
  if (gone.length) out.push(`${some(gone.length, 'patient')} ${gone.length === 1 ? 'is' : 'are'} no longer in the folder.`)
  if (!added.length && !changed.length) out.push('Copy the new export from the USB stick into this folder first, then choose Refresh.')
  return out.join(' ')
}

/* ---- Import ---- */

/** Whether two patient folders hold the same export, byte for byte (the saved details file is left out of it). */
export async function sameExport(a, b, read) {
  const fa = exportFiles(a), fb = exportFiles(b)
  if (fa.length !== fb.length || fa.some(([n, it], i) => n !== fb[i][0] || sizeOf(it) !== sizeOf(fb[i][1]))) return false
  for (let i = 0; i < fa.length; i++) {
    const x = await read(fa[i][1]), y = await read(fb[i][1])
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return false
  }
  return true
}

const MAX_ID = 2147483647 // Mindray's software reads a patient folder only when its name is a whole number up to this

/**
 * A folder name not yet taken. Monitors start their numbers again, so two patients can come with the same one: the
 * second is numbered 1 000 000 000 on (0000000019 → 1000000019), which PDMR can still read; other names get "-2".
 */
export function freeName(folder, taken) {
  const has = (n) => taken.has(n.toLowerCase())
  if (!has(folder)) return folder
  if (/^\d{1,10}$/.test(folder)) {
    for (let n = Number(folder) + 1e9; n <= MAX_ID; n += 1e9) if (!has(String(n).padStart(10, '0'))) return String(n).padStart(10, '0')
    for (let n = 1e9; n <= MAX_ID; n++) if (!has(String(n))) return String(n)
  }
  for (let k = 2; ; k++) if (!has(`${folder}-${k}`)) return `${folder}-${k}`
}

/**
 * Copies one patient's files into a new folder in `root`; returns the folder's name. "info" goes last, so a copy that
 * was cut short is never listed as a patient; and when the copy fails, the folder just made is taken away again.
 */
export async function importPatient(p, root) {
  const taken = new Set()
  for await (const [name] of root.entries()) taken.add(name.toLowerCase())
  const name = freeName(p.folder, taken)
  const dir = await root.getDirectoryHandle(name, { create: true })
  try {
    const files = [...p.files].sort((a, b) => (a[0] === 'info') - (b[0] === 'info'))
    for (const [, it] of files) {
      const fh = await dir.getFileHandle(it.path.replace(/\\/g, '/').split('/').pop(), { create: true })
      const w = await fh.createWritable()
      await w.write(it.file || it.bytes)
      await w.close()
    }
  } catch (e) {
    await root.removeEntry(name, { recursive: true }).catch(() => {})
    throw e
  }
  return name
}
