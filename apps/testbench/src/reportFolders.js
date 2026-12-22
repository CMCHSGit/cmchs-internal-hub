/* Where a customer's test reports are saved on this laptop. Each customer has a year folder (their 2026
   folder), chosen once here or the first time a test of theirs is attached. Each sale's PO number is a
   folder inside that, created when the reports are saved. The choice of year folder stays on this laptop:
   a folder handle, not a copy of the files. Which year folder follows the test's customer. Plain functions
   over a small store, so the tests run them with an in-memory one. */
import { norm } from './orders.js'
import { NO_CUSTOMER } from './reports.js'

export function folderKey(name) {
  return norm(name)
}

/** The saved folder for this customer: the same name, ignoring case and punctuation. A shorter name is not a match. */
export function savedFolder(rows, customer) {
  const k = folderKey(customer)
  if (!k || customer === NO_CUSTOMER) return null
  return (rows || []).find((r) => r.key === k) || null
}

/** The customers the ticked tests belong to, once each, in the order the tests come. A test with no customer is its own group. */
export function customersToFile(groups) {
  const seen = new Set(), out = []
  for (const g of groups || []) {
    const name = g?.customer || NO_CUSTOMER
    const k = name === NO_CUSTOMER ? NO_CUSTOMER : folderKey(name)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(name === NO_CUSTOMER ? NO_CUSTOMER : String(name).trim())
  }
  return out
}

export function memoryFolders() {
  const m = new Map()
  return {
    async list() { return [...m.values()] },
    async get(name) { return m.get(folderKey(name)) || null },
    async put(name, handle) {
      const row = { key: folderKey(name), name: String(name).trim(), handle }
      if (!row.key) throw new Error('A customer needs a name.')
      m.set(row.key, row)
      return row
    },
    async remove(name) { m.delete(folderKey(name)) },
  }
}

export function idbFolders(dbName = 'chs-bench-customer-folders') {
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('folders')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const run = async (mode, fn) => {
    const db = await open()
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('folders', mode)
        const r = fn(tx.objectStore('folders'))
        tx.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    } finally { db.close() }
  }
  return {
    list: async () => (await run('readonly', (s) => s.getAll())) || [],
    get: async (name) => (await run('readonly', (s) => s.get(folderKey(name)))) || null,
    put: (name, handle) => {
      const row = { key: folderKey(name), name: String(name).trim(), handle }
      if (!row.key) return Promise.reject(new Error('A customer needs a name.'))
      return run('readwrite', (s) => s.put(row, row.key)).then(() => row)
    },
    remove: (name) => run('readwrite', (s) => s.delete(folderKey(name))),
  }
}

/** Write access to a folder this laptop already chose. Ask only when the browser still ties the ask to the click. */
export async function canWrite(handle) {
  if (!handle || typeof handle.queryPermission !== 'function') return Boolean(handle)
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
}

/** The folder window's id for a customer, so Chrome reopens it where that customer's folder was last chosen. Chrome takes only letters,
    numbers, - and _, at most 32 characters: anything else throws before the window opens ("ID … contains invalid characters"), which
    stopped Attach for every customer with a space in their name. A long name is cut short and ends in a code made from the whole name. */
export function pickerId(customer) {
  if (customer === NO_CUSTOMER) return 'chs-bench-no-customer'
  const key = String(folderKey(customer) || ''), pre = 'chs-cust-'
  const slug = key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x'
  if (pre.length + slug.length <= 32) return pre + slug
  let n = 0; for (const c of key) n = (n * 31 + c.charCodeAt(0)) >>> 0
  const code = n.toString(36).padStart(7, '0').slice(-7)
  return `${pre}${slug.slice(0, 32 - pre.length - code.length - 1).replace(/-+$/, '')}-${code}`
}

/**
 * The folder for this customer's reports, decided from the click. A saved folder is used when it can still be
 * written. Otherwise the folder window opens (for a saved one, in that folder) and the choice is kept, except
 * for tests that have no customer: those ask every time and are not kept. Cancelling the window throws AbortError.
 */
export async function folderForCustomer(store, customer, picker) {
  const ask = picker || ((startIn, id) => window.showDirectoryPicker({ id, mode: 'readwrite', startIn: startIn || 'documents' }))
  if (customer !== NO_CUSTOMER) {
    const row = await store.get(customer)
    if (row?.handle && await canWrite(row.handle)) return { handle: row.handle, name: row.handle.name || row.name, remembered: true }
    const handle = await ask(row?.handle || 'documents', pickerId(customer))
    await store.put(customer, handle)
    return { handle, name: handle.name || customer, remembered: false }
  }
  const handle = await ask('documents', pickerId(customer))
  return { handle, name: handle.name || 'folder', remembered: false }
}

/** A folder name made safe for Windows. Blank stays blank. A job is not a name: the folder is the sale's PO number. */
export function jobFolderName(name) {
  const raw = typeof name === 'string' || typeof name === 'number' ? String(name) : ''
  return raw.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** Tests saved on this laptop that have no PO number to name a folder. A shared test is left out: its PO may only be in the full record. */
export function testsMissingPo(groups) {
  return (groups || []).filter((g) => !g?.shared && !jobFolderName(g?.po))
}

/** One customer's files, split by the PO folder each test names. A blank PO is its own group, under ''. */
export function filesByPo(copies) {
  const out = new Map()
  for (const c of copies || []) {
    const folder = jobFolderName(c?.po)
    if (!out.has(folder)) out.set(folder, [])
    out.get(folder).push(...(c.files || []))
  }
  return [...out.entries()]
}

/** The PO folder inside the customer's year folder. Created when it is not there yet; an existing folder is used as it is. */
export async function jobDirectory(yearHandle, name, { pause = (n) => new Promise((r) => setTimeout(r, n)) } = {}) {
  const folder = jobFolderName(name)
  if (!folder || typeof yearHandle?.getDirectoryHandle !== 'function') throw new Error('The PO folder needs a name.')
  let last
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt && pause) await pause(400 * attempt)
      return await yearHandle.getDirectoryHandle(folder, { create: true })
    } catch (e) { last = e }
  }
  throw last
}

/** Write these files into one folder. A file already there with the same bytes is left alone. One failure does not stop the rest. `each` is called after every file. */
export async function writeReports(dir, files, { same, write, each, pause = (n) => new Promise((r) => setTimeout(r, n)) } = {}) {
  let saved = 0, unchanged = 0
  const failed = []
  for (const f of files || []) {
    let why = ''
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (attempt && pause) await pause(400 * attempt)
        if (same && await same(dir, f)) { unchanged++; why = ''; break }
        await write(dir, f); saved++; why = ''; break
      } catch (e) { why = `${e?.name || 'Error'}: ${e?.message || e}` }
    }
    if (why) failed.push({ name: f.name, why })
    each?.()
  }
  return { saved, unchanged, failed }
}
