// npm test --prefix apps/projects — the PC folder path (shared/pc-folder.js) and the check that it is there (shared/pc-folder-check.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanPcPath, folderInLibrary, joinPcPath, readPcPath, savePcPath, forgetPcPath, segmentsOf, BASE_KEY, MAX_PATH } from '../../../shared/pc-folder.js'
import { checkFolder } from '../../../shared/pc-folder-check.js'

const BASE = 'C:\\Users\\Alex Ng\\Cass Medical Limited\\Cass & CHS SharePoint - Documents (1)'

test('a pasted path is tidied: quotes from "Copy as path", forward slashes, a trailing slash, a lower-case drive', () => {
  assert.equal(cleanPcPath(`"${BASE}"`).path, BASE)
  assert.equal(cleanPcPath(BASE.replace(/\\/g, '/') + '/').path, BASE)
  assert.equal(cleanPcPath('  c:\\Users\\Alex Ng\\OneDrive  ').path, 'C:\\Users\\Alex Ng\\OneDrive')
})

test('anything that is not a plain folder path on a drive is refused', () => {
  for (const bad of ['', 'Documents', '\\\\server\\share\\folder', 'C:\\', 'C:\\Users\\..\\Windows', 'C:\\a\\.\\b', 'C:\\a\\b|c', 'C:\\a\\b?', 'C:\\a:b', 'C:\\a\\nul', 'C:\\a\\name.', 'C:\\a\\"b" & calc',
    'https://example.com', 'cmd /c calc', 'C:\\a\\b\u0007']) {
    assert.ok(cleanPcPath(bad).error, `refused: ${JSON.stringify(bad)}`)
  }
  assert.equal(cleanPcPath('C:\\Folders\\R&D (new)\\Mindray').path, 'C:\\Folders\\R&D (new)\\Mindray', '& and brackets are fine in names')
})

test('the folder inside the library is read from a SharePoint link, however it was copied', () => {
  const want = { library: 'Shared Documents', rel: ['CMCHS Files', 'Projects', 'CVICU Vocera'] }
  const id = '/sites/CassCHS/Shared Documents/CMCHS Files/Projects/CVICU Vocera'
  assert.deepEqual(folderInLibrary(`https://cassmedical.sharepoint.com/sites/CassCHS/Shared%20Documents/Forms/AllItems.aspx?id=${encodeURIComponent(id)}&viewid=abc`), want)
  assert.deepEqual(folderInLibrary(`https://cassmedical.sharepoint.com/shared?id=${encodeURIComponent(id)}`), want, 'the id= form from a folder link')
  assert.deepEqual(folderInLibrary('https://cassmedical.sharepoint.com/sites/CassCHS/Shared%20Documents/CMCHS%20Files/Projects/CVICU%20Vocera'), want, 'a plain path')
  assert.deepEqual(folderInLibrary('https://x.sharepoint.com/teams/Eng/Shared Documents/A/B').rel, ['A', 'B'])
})

test('links that do not say where the folder is are told apart, with a reason a person can act on', () => {
  assert.equal(folderInLibrary('https://x.sharepoint.com/:f:/s/CassCHS/EpAbCdEf123').error, 'sharing')
  assert.equal(folderInLibrary('https://x-my.sharepoint.com/personal/jo_cass_co_nz/Documents/Projects/X').error, 'personal')
  assert.equal(folderInLibrary('https://x.sharepoint.com/sites/CassCHS/Shared%20Documents/Forms/AllItems.aspx').error, 'nopath')
  assert.equal(folderInLibrary('https://x.sharepoint.com/sites/CassCHS/Shared%20Documents').error, 'nopath', 'the library itself')
  assert.equal(folderInLibrary('not a link').error, 'none')
  assert.equal(folderInLibrary('').error, 'none')
  assert.ok(folderInLibrary('https://x.sharepoint.com/:f:/s/a/b').why.length > 20)
})

test('the full path is the library folder plus the folder inside it; a name Windows would refuse stops it', () => {
  assert.deepEqual(joinPcPath(BASE, ['CMCHS Files', 'CVICU Vocera']), { path: `${BASE}\\CMCHS Files\\CVICU Vocera`, long: false })
  assert.ok(joinPcPath(BASE, ['..', 'Windows']).error, 'no climbing out of the library')
  assert.ok(joinPcPath(BASE, ['a|b']).error)
  assert.ok(joinPcPath('Documents', ['A']).error, 'a bad base is refused too')
  const deep = joinPcPath(BASE, ['x'.repeat(100), 'y'.repeat(100), 'z'.repeat(60)])
  assert.equal(deep.long, true, `over ${MAX_PATH} characters is flagged`)
})

test('what is saved is checked and kept per key, and emptying forgets it', () => {
  const mem = new Map()
  const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }
  assert.equal(readPcPath(BASE_KEY, storage), '')
  assert.ok(savePcPath('C:\\a|b', BASE_KEY, storage).error)
  assert.equal(mem.size, 0, 'a refused path is not kept')
  assert.equal(savePcPath(`"${BASE}"`, BASE_KEY, storage).path, BASE)
  assert.equal(readPcPath(BASE_KEY, storage), BASE)
  mem.set(BASE_KEY, '\\\\evil\\share') // tampered
  assert.equal(readPcPath(BASE_KEY, storage), '', 'a bad saved value is ignored, not trusted')
  savePcPath(BASE, BASE_KEY, storage); forgetPcPath(BASE_KEY, storage)
  assert.equal(readPcPath(BASE_KEY, storage), '')
  assert.deepEqual(segmentsOf(BASE), ['Users', 'Alex Ng', 'Cass Medical Limited', 'Cass & CHS SharePoint - Documents (1)'])
})

// A folder tree the browser could show: { name: { child: {} } }, as the File System Access handles do.
function handle(tree, { perm = 'granted', gone = false } = {}) {
  const make = (t, name) => ({
    name, kind: 'directory',
    queryPermission: async () => perm, requestPermission: async () => perm,
    async *entries() { if (gone) { const e = new Error('gone'); e.name = 'NotFoundError'; throw e } for (const k of Object.keys(t)) yield [k, make(t[k], k)] },
    async getDirectoryHandle(n) {
      const k = Object.keys(t).find(x => x.toLowerCase() === n.toLowerCase())
      if (!k) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e }
      return make(t[k], k)
    },
  })
  return make(tree, 'Library')
}

test('a job folder is looked for inside the library folder that was linked', async () => {
  const lib = { 'CMCHS Files': { Projects: { 'CVICU Vocera': {} } } }
  assert.deepEqual(await checkFolder(['CMCHS Files', 'Projects', 'CVICU Vocera'], handle(lib)), { state: 'ok' })
  assert.deepEqual(await checkFolder(['cmchs files', 'projects'], handle(lib)), { state: 'ok' }, 'names are not case sensitive, as on Windows')
})

test('a folder that has moved, been renamed or is not synced is reported with where the path stops', async () => {
  const lib = { 'CMCHS Files': { Projects: {} } }
  assert.deepEqual(await checkFolder(['CMCHS Files', 'Projects', 'CVICU Vocera'], handle(lib)), { state: 'missing', at: 'CVICU Vocera' })
  assert.deepEqual(await checkFolder(['Old name', 'Projects'], handle(lib)), { state: 'missing', at: 'Old name' })
})

test('the library folder itself going away is told apart: the address has changed, link it again', async () => {
  assert.deepEqual(await checkFolder(['A'], handle({ A: {} }, { gone: true })), { state: 'library-gone' })
})

test('no folder linked, or the browser not letting it look, never throws and never blocks the copy', async () => {
  assert.deepEqual(await checkFolder(['A'], handle({ A: {} }, { perm: 'denied' })), { state: 'no-access' })
  assert.deepEqual(await checkFolder(['A'], null), { state: 'unlinked' }, 'no handle and no IndexedDB here')
})
