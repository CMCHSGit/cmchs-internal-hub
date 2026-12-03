// npm test -w apps/equipment — the Equipment tab's filter by manufacture or purchase date.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateFilterOf, matchesDate, storedDate } from '../src/model.js'

test('a stored date read however it was kept: ISO, DD/MM/YYYY, an Excel day number, a year alone; anything else is none', () => {
  assert.deepEqual(
    ['2021-04-01', '29/05/2025', '1/2/2020', '43983', 45580, '2024', ' 2013 ', 'TBA', 'N/A', '-', ' ', '', undefined, '1234'].map(storedDate),
    ['2021-04-01', '2025-05-29', '2020-02-01', '2020-06-01', '2024-10-15', '2024', '2013', '', '', '', '', '', '', ''])
})

test('the filter from the hash: which date, from and to, or none recorded; anything unknown is no filter', () => {
  assert.deepEqual(dateFilterOf({ date: 'made', from: '2015-01-01', to: 'soon' }), { key: 'made', field: 'MfgDate', label: 'Manufactured', from: '2015-01-01', to: '', none: false })
  assert.deepEqual(dateFilterOf({ date: 'bought', none: '1' }), { key: 'bought', field: 'PurchaseDate', label: 'Purchased', from: '', to: '', none: true })
  assert.equal(dateFilterOf({ date: 'loaned', from: '2015-01-01' }).field, '')
  assert.equal(dateFilterOf().field, '')
})

test('items by date: in range (both ends included), a year alone when any of it is in range, none recorded on its own', () => {
  const items = [
    { n: 'old', MfgDate: '2015-05-01' }, { n: 'day', MfgDate: '43983' }, { n: 'uk', MfgDate: '31/12/2019' },
    { n: 'year', MfgDate: '2020' }, { n: 'new', MfgDate: '2025-10-01', PurchaseDate: '2025-11-03' },
    { n: 'tba', MfgDate: 'TBA' }, { n: 'blank' },
  ]
  const pick = (f) => items.filter((e) => matchesDate(e, f)).map((e) => e.n)
  assert.deepEqual(pick({}), items.map((e) => e.n), 'no field: everything')
  assert.deepEqual(pick({ field: 'MfgDate' }), ['old', 'day', 'uk', 'year', 'new'], 'a field alone: the ones with that date')
  assert.deepEqual(pick({ field: 'MfgDate', to: '2019-12-31' }), ['old', 'uk'], 'made by the end of 2019')
  assert.deepEqual(pick({ field: 'MfgDate', from: '2020-06-01', to: '2020-06-01' }), ['day', 'year'], 'one day; the year 2020 includes it')
  assert.deepEqual(pick({ field: 'MfgDate', from: '2020-07-01' }), ['year', 'new'])
  assert.deepEqual(pick({ field: 'MfgDate', none: true, from: '2020-01-01' }), ['tba', 'blank'], 'none recorded ignores from and to')
  assert.deepEqual(pick({ field: 'PurchaseDate', from: '2025-01-01' }), ['new'])
})
