// The patient folder: Refresh and Import (src/folder.js), with made-up files and an in-memory folder.
// Run: npm test --prefix apps/monitordata
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { findPatients } from '../src/umec/export.js'
import { itemsFromHandle, readItem } from '../src/files.js'
import { allow, freeName, importPatient, refreshPatients, refreshText, sameExport, signature } from '../src/folder.js'

/** An in-memory folder with the parts of the browser's folder handle this page uses. */
class Dir {
  constructor(name) { this.name = name; this.kind = 'directory'; this.kids = new Map() }
  async* entries() { yield* [...this.kids] }
  async getDirectoryHandle(n, { create } = {}) { if (!this.kids.has(n) && create) this.kids.set(n, new Dir(n)); return this.kids.get(n) }
  async getFileHandle(n, { create } = {}) { if (!this.kids.has(n) && create) this.kids.set(n, new Fil(n)); return this.kids.get(n) }
  async removeEntry(n) { this.kids.delete(n) }
  put(path, text, at = 1) {
    const [a, ...rest] = path.split('/')
    if (!rest.length) { this.kids.set(a, new Fil(a, text, at)); return this }
    if (!this.kids.has(a)) this.kids.set(a, new Dir(a))
    this.kids.get(a).put(rest.join('/'), text, at)
    return this
  }
}
let failOn = null, written = []
class Fil {
  constructor(name, text = '', at = 1) { this.name = name; this.kind = 'file'; this.text = text; this.at = at }
  async getFile() { return new File([this.text], this.name, { lastModified: this.at }) }
  async createWritable() {
    let buf = ''
    return { write: async (d) => { if (this.name === failOn) throw new Error('disk full'); buf += typeof d === 'string' ? d : await d.text() }, close: async () => { this.text = buf; written.push(this.name) } }
  }
}
const patient = (dir, id, text, at) => ['info', 'infoDesp', 'module', 'alarm'].forEach(n => dir.put(`${id}/${n}`, `${n} ${text}`, at))
const listOf = async (dir) => findPatients((await itemsFromHandle(dir)).items)

test('Refresh: a new patient is added, the others keep their ids, changed and removed ones are noticed', async () => {
  const home = new Dir('Monitor exports')
  patient(home, '0000000002', 'a'); patient(home, '0000000005', 'b'); patient(home, '0000000007', 'c')
  const old = await listOf(home)
  assert.deepEqual(old.map(p => p.id), [0, 1, 2])
  patient(home, '0000000003', 'new') // sorts between the others: its place must not take their ids
  patient(home, '0000000005', 'another patient’s export copied over it', 2)
  home.kids.delete('0000000007')
  home.put('0000000002/edited-details.json', '{}', 9) // saving details is not a change to the export
  const r = refreshPatients(old, await listOf(home), 3)
  assert.deepEqual(r.list.map(p => [p.folder, p.id]), [['0000000002', 0], ['0000000003', 3], ['0000000005', 4]])
  assert.deepEqual([...r.kept], [0])
  assert.deepEqual([r.added, r.changed, r.gone].map(l => l.map(p => p.folder)), [['0000000003'], ['0000000005'], ['0000000007']])
  assert.equal(r.nextId, 5)
  assert.ok(r.list[0].files.has('edited-details.json')) // the kept patient's files are the ones there now
  const text = refreshText(r, 'Monitor exports')
  assert.match(text, /^1 new patient found\. 1 folder had different files/)
  assert.match(text, /1 patient is no longer in the folder/)
})

test('Refresh with nothing new says so, and reminds where new exports go', async () => {
  const home = new Dir('Monitor exports'); patient(home, '0000000002', 'a')
  const list = await listOf(home)
  assert.match(refreshText(refreshPatients(list, await listOf(home)), 'Monitor exports'), /^No new patients in “Monitor exports”\. Copy the new export/)
  assert.equal(refreshPatients([], list).added.length, 1) // an empty patient folder that has just had its first
})

test('Import knows an export that is already there, by its content', async () => {
  const home = new Dir('home'), usb = new Dir('PAT')
  patient(home, '0000000002', 'same'); patient(home, '0000000003', 'x1')
  home.put('0000000002/edited-details.json', '{}')
  patient(usb, '0000000002/0000000002', 'same', 5); patient(usb, '0000000003/0000000003', 'x2')
  const [h2, h3] = await listOf(home), [u2, u3] = await listOf(usb)
  assert.equal(await sameExport(u2, h2, readItem), true) // another date on the stick, and saved details here: still the same export
  assert.equal(await sameExport(u3, h3, readItem), false) // same number and sizes, other contents
  assert.notEqual(signature(u2), signature(h2))
})

test('Import never writes over a patient: a number already used gets another whole number, as Mindray’s software needs', async () => {
  const has = (...n) => new Set(n)
  assert.equal(freeName('0000000019', has()), '0000000019')
  assert.equal(freeName('0000000019', has('0000000019')), '1000000019')
  assert.equal(freeName('0000000019', has('0000000019', '1000000019')), '2000000019')
  assert.ok(Number(freeName('2000000019', has('2000000019'))) <= 2147483647)
  assert.equal(freeName('PAT', has('pat')), 'PAT-2')

  const home = new Dir('home'), usb = new Dir('PAT')
  patient(home, '0000000003', 'first'); patient(usb, '0000000003', 'second')
  written = []
  assert.equal(await importPatient((await listOf(usb))[0], home), '1000000003')
  assert.equal(written.at(-1), 'info') // last, so a copy cut short is never listed
  assert.deepEqual([...home.kids.get('1000000003').kids.keys()].sort(), ['alarm', 'info', 'infoDesp', 'module'])
  assert.equal(home.kids.get('1000000003').kids.get('alarm').text, 'alarm second')
  assert.equal(home.kids.get('0000000003').kids.get('alarm').text, 'alarm first')
})

test('an Import that fails takes away only the folder it had just made', async () => {
  const home = new Dir('home'), usb = new Dir('PAT')
  patient(home, '0000000003', 'first'); patient(usb, '0000000003', 'second')
  failOn = 'module'
  await assert.rejects(importPatient((await listOf(usb))[0], home), /disk full/)
  failOn = null
  assert.deepEqual([...home.kids.keys()], ['0000000003'])
})

test('the browser is asked only when it has not already allowed the folder', async () => {
  let asked = 0
  const h = (now, answer) => ({ queryPermission: async () => now, requestPermission: async () => { asked++; return answer } })
  assert.equal(await allow(h('granted')), true); assert.equal(asked, 0)
  assert.equal(await allow(h('prompt', 'granted')), true)
  assert.equal(await allow(h('prompt', 'denied')), false)
  assert.equal(await allow(null), false)
})

test('nothing about a patient is stored in the browser: only the folder’s handle and the Setup preferences', () => {
  const src = ['App.jsx', 'Folder.jsx', 'Tables.jsx', 'PatientForm.jsx', 'files.js', 'save.js', 'patient.js'].map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB\.|caches\./)
  const folder = readFileSync(new URL('../src/folder.js', import.meta.url), 'utf8')
  assert.equal((folder.match(/\.put\(/g) || []).length, 1)
  assert.match(folder, /s\.put\(handle, KEY\)/)
})
