// npm test --prefix apps/testbench — the bench's own copy of the PC path rules (bench/index.html, between "PcPath begin" and "PcPath end")
// accepts and refuses exactly what the hub's shared/pc-folder.js does, and the folder-missing states are wired in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanPcPath, BENCH_REL, CUSTOMERS_REL } from '../../../shared/pc-folder.js'

const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function benchPcPath() {
  const a = html.indexOf('/* PcPath begin */'), b = html.indexOf('/* PcPath end */')
  assert.ok(a > 0 && b > a, 'the PcPath block is marked')
  const store = new Map()
  const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }
  const esc = s => String(s)
  const code = html.slice(a, b).replace('const PcPath', 'globalThis.__pc')
  new Function('localStorage', 'esc', '$', 'toast', 'navigator', code)(localStorage, esc, () => null, () => {}, {})
  return { pc: globalThis.__pc, store }
}

test('the bench takes and refuses the same pasted paths as the hub', () => {
  const { pc } = benchPcPath()
  const cases = ['C:\\Users\\Alex Ng\\Cass Medical Limited\\Cass & CHS SharePoint - Documents (1)\\Service', '"C:\\a\\b"', 'c:/a/b/', '\\\\server\\share\\x', 'C:\\', 'D:\\a\\..\\b', 'C:\\a\\b|c', 'C:\\a\\nul', 'C:\\a\\x.', 'Documents', '', 'C:\\a\\"b" & calc']
  for (const c of cases) {
    const a = pc.clean(c), b = cleanPcPath(c)
    assert.equal(!!a.error, !!b.error, `same verdict: ${JSON.stringify(c)}`)
    if (!a.error) assert.equal(a.path, b.path, `same path: ${JSON.stringify(c)}`)
  }
})

test('the bench keeps the folder’s path under the key the hub names, forgets it when emptied, and ignores a tampered value', () => {
  const { pc, store } = benchPcPath()
  assert.equal(pc.KEY, 'hub:pc-folder-testbench')
  assert.equal(pc.BASE, 'hub:pc-folder-base', 'the library path the hub saved is offered as a start')
  assert.ok(pc.set('C:\\a|b').error)
  assert.equal(store.size, 0)
  assert.equal(pc.set('"C:\\Users\\x\\Service\\CHS Test Bench"').path, 'C:\\Users\\x\\Service\\CHS Test Bench')
  assert.equal(pc.get(), 'C:\\Users\\x\\Service\\CHS Test Bench')
  store.set(pc.KEY, '\\\\evil\\share'); assert.equal(pc.get(), '')
  pc.set('C:\\a\\b'); pc.set(''); assert.equal(pc.get(), '')
  store.set(pc.BASE, 'C:\\Users\\x\\Lib'); pc.set(''); assert.equal(pc.suggestion(), 'C:\\Users\\x\\Lib\\CMCHS Files\\Service\\Test Software\\CHS Test Bench', 'with no saved folder, where it is expected to be in the library')
  pc.set('C:\\Other\\Bench'); assert.equal(pc.suggestion(), 'C:\\Other\\Bench', 'a saved path wins')
  pc.last = 'C:\\Users\\x\\Lib\\Somewhere'; pc.commit(); assert.equal(pc.get(), 'C:\\Users\\x\\Lib\\Somewhere', 'what was in the box when the folder was chosen is kept'); pc.last = 'C:\\a|b'; pc.commit(); assert.equal(pc.get(), 'C:\\Users\\x\\Lib\\Somewhere', 'a bad one is not')
})

test('a Test Bench folder that has gone is noticed when loading and when saving, and offered to be chosen again', () => {
  assert.match(html, /e\.name === 'NotFoundError' \|\| e\.name === 'TypeMismatchError'\) \? 'missing'/, 'loading the shared folder: missing is its own state')
  assert.ok(html.includes("this.state === 'missing' ? `Shared folder"), 'the status line says so')
  assert.ok(html.includes('id="sharedRechoose"') && html.includes("$('#sharedRechoose')?.addEventListener('click', () => this.choose())"), 'a banner offers Choose it again')
  assert.ok(html.includes('id="sharedCopyOld"'), 'and to copy where it was')
  assert.ok(html.includes('isGone(e)') && html.includes('async lost()'), 'saving to Results notices a missing folder')
  assert.match(html, /NotFoundError'\) DB\.delKV\('saveDir'\)/, 'a Download folder that has gone is forgotten, so it asks next time')
  assert.ok(html.includes('PcPath.field()') && html.includes('onOpen: (ov) => PcPath.wire(ov)'), 'the choose-a-folder dialog asks for and offers to copy the path')
})

test('the bench and the hub agree where the library’s folders are', () => {
  const { pc } = benchPcPath()
  assert.deepEqual(pc.BENCH_REL, BENCH_REL)
  assert.deepEqual(pc.CUSTOMERS_REL, CUSTOMERS_REL)
})

test('a customer typed is matched to a folder name the way a person would: exact, then contained, closest first', () => {
  const { pc } = benchPcPath()
  const names = ['Auckland', 'Waikato Hospital', 'Waikato', 'Thames Hospital', 'Hutt Valley DHB', 'Remote Access for All Sites']
  assert.deepEqual(pc.rank(names, 'waikato hospital'), ['Waikato Hospital'])
  assert.deepEqual(pc.rank(names, 'Waikato Hospital - ICU'), ['Waikato Hospital', 'Waikato'], 'the customer typed is longer than the folder: closest name first')
  assert.deepEqual(pc.rank(names, 'Hutt Valley'), ['Hutt Valley DHB'])
  assert.deepEqual(pc.rank(['R&D', 'Research and Development'], 'R & D'), ['R&D'], '& and spacing do not matter')
  assert.deepEqual(pc.rank(names, 'Gis'), [], 'under 4 letters never matches by part')
  assert.deepEqual(pc.rank(names, ''), [])
})

// A folder tree as the File System Access API shows it: { name: { sub: {} } }.
function tree(t, name = 'Library') {
  return { name, kind: 'directory', async *entries() { for (const k of Object.keys(t)) yield [k, tree(t[k], k)] } }
}
const LIB = { 'CMCHS Files': { Service: { 'Customer Data': {
  Human: { Public: { Waikato: { 'Waikato Hospital': { 'EST Reports': {}, 'Asset list': {} }, 'Thames Hospital': {} }, Auckland: { 'Auckland City Hospital': {} }, 'MOH Samoa': {} }, Private: { 'Ascot Hospital': {} } },
  Vet: { Public: {}, Private: { 'Vet Clinic': {} } } } } } }

test('the customer’s folder is found under Human or Vet, Public or Private, in the region folders, then directly under it', async () => {
  const { pc } = benchPcPath()
  const rel = f => f.rel.slice(3).join('\\')
  assert.deepEqual((await pc.findCustomer(tree(LIB), 'Human', 'Public', 'Waikato Hospital')).found.map(rel), ['Human\\Public\\Waikato\\Waikato Hospital'])
  assert.deepEqual((await pc.findCustomer(tree(LIB), 'Human', 'Private', 'Ascot Hospital')).found.map(rel), ['Human\\Private\\Ascot Hospital'], 'a customer directly under Private')
  assert.deepEqual((await pc.findCustomer(tree(LIB), 'Vet', 'Private', 'vet clinic')).found.map(rel), ['Vet\\Private\\Vet Clinic'])
  assert.deepEqual((await pc.findCustomer(tree(LIB), 'Human', 'Public', 'MOH Samoa')).found.map(rel), ['Human\\Public\\MOH Samoa'])
  assert.deepEqual((await pc.findCustomer(tree(LIB), 'Human', 'Public', 'Nowhere Clinic')).found, [], 'nothing fits: the caller copies the Public folder’s path instead')
  const two = await pc.findCustomer(tree(LIB), 'Human', 'Public', 'Hospital')
  assert.equal(two.found.length, 3, 'a name that fits several is offered as a choice')
})

test('a library whose folders have moved is reported with the name that was not found', async () => {
  const { pc } = benchPcPath()
  await assert.rejects(pc.findCustomer(tree({ 'CMCHS Files': { Service: {} } }), 'Human', 'Public', 'X'), e => e.name === 'NotFoundError' && e.seg === 'Customer Data')
  await assert.rejects(pc.findCustomer(tree({}), 'Human', 'Public', 'X'), e => e.seg === 'CMCHS Files')
})

test('the customer folder button is on the start screen and asks which of Human/Vet and Public/Private', () => {
  assert.ok(html.includes('id="custFolder"') && html.includes("$('#custFolder').addEventListener('click', () => CustomerFolder.copy())"))
  assert.ok(html.includes("['Human', 'Vet']") && html.includes("['Public', 'Private']"))
  assert.ok(/est/.test(html) && html.includes('/report/i.test(n)'), 'the EST reports folder is offered too')
})
