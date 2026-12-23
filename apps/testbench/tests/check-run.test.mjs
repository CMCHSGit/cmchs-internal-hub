// npm test --prefix apps/testbench — a test opened from a file, or shared by someone else, is checked before it is kept or shown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const from = (a, b) => { const i = html.indexOf(a); assert.ok(i > 0, a); return html.slice(i, html.indexOf(b, i)) }
const { checkRun, imgSrc } = vm.runInNewContext(`${from('const imgSrc', 'const uid')} ${from('const STATUS_LABEL', 'const STATUS_BADGE')} ({ checkRun, imgSrc })`, { TYPES: { info: {}, check: {} }, LEADS: ['RA', 'LA'] })
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const run = (over = {}) => ({ id: 'abc123', template: { name: 'T', steps: [{ id: 's1', type: 'check', hold: 0, images: [{ src: PNG }] }] }, results: { s1: { status: 'pass', rows: [{ label: 'x', result: 'pass' }, null] } }, ...over })

test('a test this bench wrote opens as it was', () => {
  assert.equal(checkRun(run()).template.steps[0].images.length, 1)
  assert.ok(checkRun(run({ results: {} })), 'nothing done yet')
  assert.ok(checkRun(run({ results: { s1: { status: 'pending', rows: [] } } })))
})

test('a status, result, step or id the bench never writes is refused', () => {
  const x = '<img src=x>'
  assert.throws(() => checkRun(run({ results: { s1: { status: x, rows: [] } } })), /can’t be opened/)
  assert.throws(() => checkRun(run({ results: { s1: { status: 'pass', rows: [{ result: x }] } } })), /can’t be opened/)
  assert.throws(() => checkRun(run({ results: { s1: { status: 'constructor', rows: [] } } })), /can’t be opened/)
  assert.throws(() => checkRun(run({ id: '"' + x })), /can’t be opened/)
  assert.throws(() => checkRun(run({ template: { steps: [{ id: 's1', type: 'nope' }] } })), /can’t be opened/)
  assert.throws(() => checkRun(run({ template: { steps: [], appliedParts: [{ apclass: x, leads: [] }] } })), /can’t be opened/)
  assert.throws(() => checkRun({}), /can’t be opened/)
})

test('only pictures held in the file are shown', () => {
  assert.equal(imgSrc(PNG), PNG)
  for (const bad of ['data:image/png;base64,AA" onerror="x', 'https://example.com/a.png', 'data:image/svg+xml;base64,AAAA', undefined]) assert.equal(imgSrc(bad), '')
  assert.ok(!/<img src="\$\{(im\.)?src\}"/.test(html), 'every photo goes through imgSrc')
})
