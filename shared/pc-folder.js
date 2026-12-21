/* Where a SharePoint folder lives on this PC, so a job's Project folder (and the Test Bench's folders) can be found
   in File Explorer.

   A web page can't open a folder on someone's PC (browsers block file:// links and have no call that opens File
   Explorer), so the hub works the path out and puts it on the clipboard to paste into Explorer's address bar.

   The address of the synced library differs per person (the Windows user name, the "(1)" OneDrive adds), so each
   person gives it once: "the SharePoint library on this PC". It is kept in this browser only: it holds the Windows user
   name, so it is never written to the database or the activity log. The rest of the path comes from the SharePoint
   link the job already has (its `id=` part is the folder's path in the library).

   Pasted text is checked as a plain folder path before it is kept or copied: Explorer's address bar also runs
   commands, and a link can be edited by anyone who can edit the job. No network paths, no "..", no quotes. */

export const BASE_KEY = 'hub:pc-folder-base'       // the SharePoint library on this PC
export const BENCH_KEY = 'hub:pc-folder-testbench' // the CHS Test Bench folder on this PC (used by the Test Bench)
/* Where things are in the SharePoint library ("Cass & CHS SharePoint - Documents"). The Test Bench keeps its own copy of these (a test keeps them equal). */
export const BENCH_REL = ['CMCHS Files', 'Service', 'Test Software', 'CHS Test Bench']
export const CUSTOMERS_REL = ['CMCHS Files', 'Service', 'Customer Data'] // then Human | Vet, then Public | Private, then the region or DHB, then the customer
export const MAX_PATH = 259                         // Windows stops opening folders past this many characters

const BAD_CHARS = /[<>:"|?*\u0000-\u001f]/
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/** Why a folder name can't be part of a Windows path, or '' when it can. */
function badName(s) {
  if (s === '.' || s === '..') return 'It has “.” or “..” in it.'
  if (BAD_CHARS.test(s)) return 'It has a character Windows doesn’t allow in folder names.'
  if (/[. ]$/.test(s)) return 'A folder name can’t end in a dot or a space.'
  if (RESERVED.test(s)) return 'It has a name Windows keeps for itself.'
  return ''
}

/**
 * A pasted Windows folder path, tidied: "C:\Users\…\Folder". Explorer's "Copy as path" wraps it in quotes and people
 * paste with forward slashes, so both are accepted. → { path } or { error }.
 */
export function cleanPcPath(input) {
  let t = String(input ?? '').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
  t = t.replace(/\//g, '\\')
  if (/^\\\\/.test(t)) return { error: 'That is a network address. Paste the folder’s path on this PC, which starts with the drive, like C:\\Users\\…' }
  if (!/^[A-Za-z]:\\/.test(t)) return { error: 'Paste the full path, starting with the drive, like C:\\Users\\…' }
  const segs = t.slice(3).split('\\').filter(Boolean)
  if (!segs.length) return { error: 'That is a whole drive. Paste the path of the SharePoint folder itself.' }
  for (const s of segs) { const why = badName(s); if (why) return { error: `“${s}”: ${why}` } }
  return { path: `${t.slice(0, 1).toUpperCase()}:\\${segs.join('\\')}` }
}

/** The path as folder names, after the drive: "C:\A\B" → ['A', 'B']. */
export const segmentsOf = path => String(path || '').slice(3).split('\\').filter(Boolean)

/**
 * Which folder a SharePoint link points at, inside its document library. The folder's address in the browser has its
 * path in `id=` ("/sites/Team/Shared Documents/Projects/Vocera"), and a plain library address has it in the path.
 * → { library, rel: ['Projects', 'Vocera'] }, or { error, why } when the link doesn't say.
 */
export function folderInLibrary(link) {
  let url
  try { url = new URL(String(link ?? '').trim()) } catch { return { error: 'none', why: 'There is no link to work from.' } }
  if (/^\/:[a-z]:\//i.test(url.pathname)) {
    return { error: 'sharing', why: 'This is a sharing link, which hides where the folder is. In SharePoint, open the folder and paste its address from the browser’s address bar instead.' }
  }
  let path = url.searchParams.get('id')
  if (path == null) {
    if (/\/Forms\//i.test(url.pathname)) return { error: 'nopath', why: 'This link opens a list of files but doesn’t say which folder. Open the folder in SharePoint and paste its address.' }
    try { path = decodeURIComponent(url.pathname) } catch { path = url.pathname }
  }
  const segs = path.split('/').filter(Boolean)
  const head = (segs[0] || '').toLowerCase()
  let library, rest
  if (head === 'sites' || head === 'teams') { library = segs[2]; rest = segs.slice(3) }
  else if (head === 'personal') return { error: 'personal', why: 'This folder is in someone’s personal OneDrive, not in the shared library, so it has no place in the library folder on this PC.' }
  else if (/^(shared documents|documents)$/i.test(head)) { library = segs[0]; rest = segs.slice(1) }
  else return { error: 'nopath', why: 'The link doesn’t say where in the library the folder is.' }
  if (!library || !rest.length) return { error: 'nopath', why: 'That link is the library itself, not a folder in it.' }
  return { library, rel: rest }
}

/** The full path on this PC: the library's folder plus the folder inside it. → { path, long } or { error }. */
export function joinPcPath(base, rel) {
  const b = cleanPcPath(base)
  if (b.error) return { error: b.error }
  for (const s of rel) { const why = badName(s); if (why) return { error: `“${s}”: ${why}` } }
  const path = [b.path, ...rel].join('\\')
  return { path, long: path.length > MAX_PATH }
}

// ── what this browser has been told ──
const store = storage => storage ?? (typeof localStorage === 'undefined' ? null : localStorage)

/** The saved path for a key, or '' (nothing saved, or storage blocked). */
export function readPcPath(key = BASE_KEY, storage) {
  try { return cleanPcPath(store(storage)?.getItem(key) || '').path || '' } catch { return '' }
}

/** Keeps a pasted path. → { path } or { error }. An empty one forgets it. */
export function savePcPath(input, key = BASE_KEY, storage) {
  if (!String(input ?? '').trim()) { forgetPcPath(key, storage); return { path: '' } }
  const c = cleanPcPath(input)
  if (c.error) return c
  try { store(storage)?.setItem(key, c.path) } catch { return { error: 'This browser wouldn’t keep it (private mode?).' } }
  return c
}

export function forgetPcPath(key = BASE_KEY, storage) {
  try { store(storage)?.removeItem(key) } catch { /* nothing kept */ }
}
