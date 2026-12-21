/* Is the folder really on this PC? The path alone can't say: it is only text. So the person can, once, also point the
   browser at the SharePoint library folder (the folder picker, Chrome and Edge). The browser remembers that handle, and
   then a job's folder can be looked for inside it before the path is offered. Without it, or in another browser,
   the path is simply copied and Explorer says if it isn't there.

   Nothing is read except folder names, and nothing is written. The handle stays in this browser (IndexedDB). */
import { segmentsOf } from './pc-folder.js'

const DB = 'chs-pc-folder', STORE = 'handles', KEY = 'library'

const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => r.result.createObjectStore(STORE)
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
const run = async (mode, fn) => {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally { db.close() }
}

export const canCheck = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined'
export const savedLibrary = () => run('readonly', s => s.get(KEY)).then(h => h || null).catch(() => null)
export const forgetLibrary = () => run('readwrite', s => s.delete(KEY)).catch(() => {})

/** Ask for the library folder and keep it. `base` is the saved path: the folder picked should be the one it ends in. */
export async function pickLibrary(base) {
  const handle = await window.showDirectoryPicker({ id: 'chs-sharepoint-library', mode: 'read' })
  await run('readwrite', s => s.put(handle, KEY))
  const last = segmentsOf(base).pop() || ''
  return { handle, name: handle.name, matches: !last || handle.name.toLowerCase() === last.toLowerCase() }
}

/** Reads access for the handle, asking if need be (call from a click, or the browser refuses to ask). */
async function readable(handle) {
  let p = 'prompt'
  try { p = await handle.queryPermission({ mode: 'read' }) } catch { /* ask below */ }
  if (p === 'granted') return true
  try { return (await handle.requestPermission({ mode: 'read' })) === 'granted' } catch { return false }
}

const isGone = e => e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')

/**
 * Looks for `rel` (folder names) inside the saved library folder.
 *   'unlinked'     no library folder was ever picked here (or the browser can't)
 *   'no-access'    the browser wasn't allowed to look
 *   'library-gone' the library folder itself isn't there any more (moved, renamed, OneDrive relinked): pick it again
 *   'missing'      the library is there but not this folder: { at } is the first name not found
 *   'ok'
 */
export async function checkFolder(rel, handle) {
  try { handle = handle || await savedLibrary() } catch { handle = null }
  if (!handle) return { state: 'unlinked' }
  if (!(await readable(handle))) return { state: 'no-access' }
  try { for await (const _ of handle.entries()) break } catch (e) { return { state: isGone(e) ? 'library-gone' : 'no-access' } }
  let dir = handle
  for (const name of rel) {
    try { dir = await dir.getDirectoryHandle(name) } catch (e) {
      if (isGone(e)) return { state: 'missing', at: name }
      return { state: 'no-access' }
    }
  }
  return { state: 'ok' }
}
