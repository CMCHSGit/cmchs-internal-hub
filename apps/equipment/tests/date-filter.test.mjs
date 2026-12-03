// npm test -w apps/equipment — the Equipment tab's Filters: model, hospital, shelf, Tile, and by manufacture, purchase or count date.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateFilterOf, equipmentFilterOf, filterChips, filterChoices, matchesDate, matchesFilters, storedDate } from '../src/model.js'

test('a stored date read however it was kept: ISO, DD/MM/YYYY, an Excel day number, a year alone; anything else is none', () => {
  assert.deepEqual(
    ['2021-04-01', '29/05/2025', '1/2/2020', '43983', 45580, '2024', ' 2013 ', 'TBA', 'N/A', '-', ' ', '', undefined, '1234', 'Counted 01/10/2026', 'Counted', 'Yes'].map(storedDate),
    ['2021-04-01', '2025-05-29', '2020-02-01', '2020-06-01', '2024-10-15', '2024', '2013', '', '', '', '', '', '', '', '2026-10-01', '', ''])
})

test('the filter from the hash: which date, from and to, or none recorded; anything unknown is no filter', () => {
  assert.deepEqual(dateFilterOf({ date: 'made', from: '2015-01-01', to: 'soon' }), { key: 'made', field: 'MfgDate', label: 'Manufactured', has: 'Has a manufacture date', hasNot: 'No manufacture date', from: '2015-01-01', to: '', none: false })
  assert.deepEqual(dateFilterOf({ date: 'bought', none: '1' }), { key: 'bought', field: 'PurchaseDate', label: 'Purchased', has: 'Has a purchase date', hasNot: 'No purchase date', from: '', to: '', none: true })
  assert.equal(dateFilterOf({ date: 'counted', to: '2026-09-30' }).field, 'Counted')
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

test('Filters: model, hospital it’s on loan or booked to, shelf and Tile, case and end spaces aside, with the date filter', () => {
  const rows = [
    { e: { n: 'a', Model: 'N1 ', ShelfLocation: 'Shelf 2', TileNo: 'T7', MfgDate: '2018-01-01', Counted: 'Counted 01/10/2026' }, st: { key: 'available' } },
    { e: { n: 'b', Model: 'n1', ShelfLocation: 'Shelf 3', MfgDate: '2024-05-01' }, st: { key: 'on-loan', loanTo: 'Grace Hospital' } },
    { e: { n: 'c', Model: 'A9', ShelfLocation: 'shelf 2', TileNo: ' ' }, st: { key: 'booked', loanTo: 'grace hospital ' } },
  ]
  const pick = (params) => { const f = equipmentFilterOf(params); return rows.filter((x) => matchesFilters(x.e, x.st, f)).map((x) => x.e.n) }
  assert.deepEqual(pick({}), ['a', 'b', 'c'])
  assert.deepEqual(pick({ model: 'N1' }), ['a', 'b'])
  assert.deepEqual(pick({ at: 'Grace Hospital' }), ['b', 'c'], 'on loan or booked there')
  assert.deepEqual(pick({ shelf: 'Shelf 2' }), ['a', 'c'])
  assert.deepEqual(pick({ tile: 'yes' }), ['a'])
  assert.deepEqual(pick({ tile: 'no' }), ['b', 'c'], 'a blank Tile number is none')
  assert.deepEqual(pick({ tile: 'maybe' }), ['a', 'b', 'c'], 'an unknown value is no filter')
  assert.deepEqual(pick({ model: 'n1', date: 'made', to: '2019-12-31' }), ['a'])
  assert.deepEqual(pick({ date: 'counted', none: '1' }), ['b', 'c'], 'never counted')
  assert.deepEqual(filterChoices(rows), { models: ['A9', 'N1'], places: ['Grace Hospital'], shelves: ['Shelf 2', 'Shelf 3'] })
})

test('the Filters that are on, as chips that each take themselves off', () => {
  assert.deepEqual(filterChips(equipmentFilterOf({})), [])
  const chips = filterChips(equipmentFilterOf({ model: 'N1', at: 'Grace Hospital', shelf: '2', tile: 'no', date: 'made', from: '2015-01-01', to: '2019-12-31' }))
  assert.deepEqual(chips.map((c) => c.label), ['Model: N1', 'At: Grace Hospital', 'Shelf: 2', 'No Tile', 'Manufactured 1-Jan-2015 to 31-Dec-2019'])
  assert.deepEqual(chips.at(-1).clear, { date: undefined, from: undefined, to: undefined, none: undefined })
  const one = (params) => filterChips(equipmentFilterOf(params))[0].label
  assert.equal(one({ date: 'bought', from: '2020-01-01' }), 'Purchased from 1-Jan-2020')
  assert.equal(one({ date: 'counted', to: '2026-09-30' }), 'Last counted up to 30-Sep-2026')
  assert.equal(one({ date: 'made', none: '1', to: '2026-09-30' }), 'No manufacture date')
  assert.equal(one({ date: 'counted', none: '1' }), 'No count date')
  assert.equal(one({ date: 'made' }), 'Has a manufacture date')
  assert.equal(one({ tile: 'yes' }), 'Has a Tile')
})
