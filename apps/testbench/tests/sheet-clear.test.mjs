// npm test --prefix apps/testbench — the asset list's fields for one device are emptied when the next number isn't that device's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const cut = (a, b) => { const i = html.indexOf(a); assert.ok(i > 0, a); return html.slice(i, html.indexOf(b, i)) }

test('a number that is not in the list empties what the last device filled in, and keeps what was typed', () => {
  const input = (k, value) => ({ dataset: { k }, value })
  const serial = input('Serial number', 'NEW1'), ward = input('Ward/Location', 'ICU'), room = input('Room', 'typed'), model = input('Model', 'N15')
  const S = vm.runInNewContext(`({ ${cut('  ownField(field) {', "  /** Puts a device's details")} })`, { $$: () => [serial, ward, room, model] })
  const col = { 'Serial number': 'Serial Number', 'Ward/Location': 'Ward/Location', Room: 'Room', Model: 'Device Model' }
  S.colForField = (k) => col[k]; S.valueFor = (k, row) => row[col[k]] || ''
  S.last = { 'Serial Number': 'OLD1', 'Ward/Location': 'ICU', Room: '4', 'Device Model': 'N15' }
  S.clearLast(serial)
  assert.deepEqual([serial.value, ward.value, room.value, model.value], ['NEW1', '', 'typed', 'N15'])
  assert.equal(S.last, null)
  assert.ok(cut('  fill(row) {', 'log(').includes('this.clearLast(); this.last = row;'))
})
