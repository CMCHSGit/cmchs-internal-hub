// The Log Viewer's "drop anything here" (src/detect.js): each kind of file goes to the reader that opens it.
// Made-up file names only; nothing is read. Run: npm test -w apps/logreader
import test from 'node:test'
import assert from 'node:assert/strict'
import { sortByKind } from '../src/detect.js'

const item = (path, size = 100) => ({ path, size, file: { size } })
const UMEC = ['module', 'info', 'infoDesp', 'trend_1s', 'alarm', 'almdesp', 'files.txt']

test('a uMEC12 PAT folder goes to the uMEC12 block, and none of its files to the log reader', () => {
  const items = UMEC.map(n => item('PAT/0000000019/0000000019/' + n))
  const k = sortByKind(items)
  assert.equal(k.umec12.count, 1)
  assert.equal(k.umec12.items.length, UMEC.length)
  assert.equal(k.mindray, null) // its files.txt is the patient folder's, not a loose log
})

test('a Mindray log export goes to the log reader', () => {
  const k = sortByKind([item('A5 service/log.tar', 5000), item('A5 service/readme.pdf')])
  assert.equal(k.umec12, null)
  assert.equal(k.mindray.count, 1)
})

test('a folder holding both kinds gives each block its share', () => {
  const items = [
    ...UMEC.map(n => item('USB/PAT/0000000002/' + n)),
    ...UMEC.map(n => item('USB/PAT/0000000006/' + n)),
    item('USB/defib/DefibBackendLog.log'),
    item('USB/defib/PrintServerLog.log'),
  ]
  const k = sortByKind(items)
  assert.equal(k.umec12.count, 2)
  assert.equal(k.umec12.items.length, UMEC.length * 2)
  assert.equal(k.mindray.count, 1)
  assert.ok(k.mindray.items.every(it => !it.path.includes('/PAT/')))
})

test('nothing readable: both empty', () => {
  const k = sortByKind([item('photos/IMG_0001.jpg'), item('notes.docx')])
  assert.deepEqual(k, { umec12: null, mindray: null })
})
