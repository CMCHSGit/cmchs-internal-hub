// npm test --prefix apps/testbench — the bench's own copy of the PC path rules (bench/index.html, between "PcPath begin" and "PcPath end")
// accepts and refuses exactly what the hub's shared/pc-folder.js does, and the folder-missing states are wired in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanPcPath } from '../../../shared/pc-folder.js'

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
  store.set(pc.BASE, 'C:\\Users\\x\\Lib'); assert.equal(pc.suggestion(), 'C:\\Users\\x\\Lib\\', 'with no saved folder, the library path to add the rest to')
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
