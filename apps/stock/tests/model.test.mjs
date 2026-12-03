// npm test --prefix apps/stock — reading MoneyWorks' product export and what a new stock take saves (src/model.js).
// Made-up products only: never put real product data in the repo (it is public).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildStocktake, categoriesOf, chunk, cleanAreas, defaultName, expectedOf, hasSnapshot, isDoNotUse, itemRow, num,
  parseExport, readExport, scopeProducts, summarise, CHUNK,
} from '../src/model.js'

const HEAD = ['Code', 'Supplier', 'SuppliersCode', 'Description', 'Category1', 'SellUnit', 'Flags', 'BarCode', 'SOH/Count', 'CostPrice', 'StockTakeStartQty']
const row = (o) => HEAD.map((h) => o[h] ?? '').join('\t')
const file = (rows, head = HEAD) => [head.join('\t'), ...rows.map(row)].join('\r\n') + '\r\n'

// Flags 14 = stocked bit (8) plus two others; 6 = not stocked.
const ROWS = [
  { Code: 'EX-100', SuppliersCode: 'S-100', Description: 'Example cuff, adult', Category1: 'Consumables', SellUnit: 'ea', Flags: '14', BarCode: '09400000000017', 'SOH/Count': '12', CostPrice: '4.50', StockTakeStartQty: '12' },
  { Code: 'EX-101', Description: 'Example 12" lead', Category1: 'Consumables', Flags: '14', 'SOH/Count': '3', CostPrice: '1,200.00', StockTakeStartQty: '4' },
  { Code: 'EX-200', Description: 'Example fuse 2A', Category1: 'Spares', Flags: '14', 'SOH/Count': '0', CostPrice: '0.80', StockTakeStartQty: '0' },
  { Code: 'EX-201', Description: 'Example board DO NOT USE', Category1: 'Spares', Flags: '14', 'SOH/Count': '2', CostPrice: '90', StockTakeStartQty: '2' },
  { Code: 'EX-300', Description: 'Example sensor', Category1: 'Spares', Flags: '6', 'SOH/Count': '-2', CostPrice: '35', StockTakeStartQty: '-2' },
  { Code: 'EX-301', Description: 'Example old part', Category1: '', Flags: '6', 'SOH/Count': '0', CostPrice: '5', StockTakeStartQty: '0' },
  { Code: 'EX-302', Description: 'Example loose stock', Category1: 'Spares', Flags: '6', 'SOH/Count': '5', CostPrice: '', StockTakeStartQty: '5' },
]

test('numbers as MoneyWorks writes them', () => {
  assert.equal(num('1,200.50'), 1200.5)
  assert.equal(num('-3'), -3)
  assert.equal(num(''), 0)
  assert.equal(num('n/a'), 0)
})

test('the export is read by column name, whatever order the columns are in, and inch marks stay', () => {
  const { header, rows } = parseExport('﻿Description\tCode\r\nCable 12" long\tEX-1\r\n\r\n"Quoted"\tEX-2\n')
  assert.deepEqual(header, ['Description', 'Code'])
  assert.deepEqual(rows, [{ Description: 'Cable 12" long', Code: 'EX-1' }, { Description: 'Quoted', Code: 'EX-2' }])
})

test('a product export is read into products; the stocked flag and numbers are worked out', () => {
  const r = readExport(file(ROWS))
  assert.deepEqual(r.problems, [])
  assert.equal(r.products.length, 7)
  assert.deepEqual(r.missing.map((c) => c.col), [])
  const cuff = r.products[0]
  assert.deepEqual(cuff, { code: 'EX-100', desc: 'Example cuff, adult', cat: 'Consumables', barcode: '09400000000017', supplierCode: 'S-100', unit: 'ea', soh: 12, snap: 12, cost: 4.5, stocked: true })
  assert.equal(r.products[4].stocked, false)
  assert.equal(r.products[1].cost, 1200)
})

test('a file that isn’t a product export, or is empty, says why and gives no products', () => {
  assert.deepEqual(readExport('').problems, ['The file is empty.'])
  const r = readExport('Name\tEmail\r\nA\tb\r\n')
  assert.equal(r.products.length, 0)
  assert.match(r.problems[0], /no “Code”, “Description”, “SOH\/Count” column/)
  assert.match(readExport(file([])).problems[0], /no products/)
})

test('repeated product codes are a problem; missing useful columns are only reported', () => {
  const r = readExport(file([ROWS[0], ROWS[0]]))
  assert.match(r.problems[0], /1 product code appears twice/)
  const slim = readExport(['Code\tDescription\tSOH/Count', 'EX-1\tThing\t2'].join('\n'))
  assert.deepEqual(slim.problems, [])
  assert.ok(slim.missing.some((c) => c.col === 'StockTakeStartQty'))
  assert.equal(slim.products[0].stocked, false, 'no Flags column: nothing is marked stocked')
})

test('a snapshot from Start Stocktake is what the counts are compared with; without one, stock on hand', () => {
  const { products } = readExport(file(ROWS))
  assert.equal(hasSnapshot(products), true)
  assert.equal(expectedOf(products[1], true), 4)
  const before = products.map((p) => ({ ...p, snap: 0 }))
  assert.equal(hasSnapshot(before), false)
  assert.equal(expectedOf(before[1], false), 3)
})

test('scope: stocked or held, only held, and by category', () => {
  const { products } = readExport(file(ROWS))
  const codes = (list) => list.map((p) => p.code)
  assert.deepEqual(codes(scopeProducts(products)), ['EX-100', 'EX-101', 'EX-200', 'EX-201', 'EX-300', 'EX-302'], 'not EX-301: not stocked and none held')
  assert.deepEqual(codes(scopeProducts(products, { which: 'onHand' })), ['EX-100', 'EX-101', 'EX-201', 'EX-300', 'EX-302'])
  assert.deepEqual(codes(scopeProducts(products, { categories: ['Consumables'] })), ['EX-100', 'EX-101'])
  assert.deepEqual(categoriesOf(products), [{ name: 'Spares', count: 4 }, { name: 'Consumables', count: 2 }, { name: '', count: 1 }])
})

test('the preview: negatives, moved since the snapshot, do-not-use with stock, value at cost', () => {
  const { products } = readExport(file(ROWS))
  const s = summarise(products, scopeProducts(products))
  assert.equal(s.total, 7)
  assert.equal(s.stocked, 4)
  assert.equal(s.onHand, 5)
  assert.deepEqual(s.negative.map((p) => p.code), ['EX-300'])
  assert.deepEqual(s.moved.map((p) => p.code), ['EX-101'])
  assert.deepEqual(s.doNotUse.map((p) => p.code), ['EX-201'])
  assert.equal(s.noCost, 1, 'EX-302 has stock and no cost')
  assert.equal(s.barcodes, 1)
  assert.equal(s.count, 6)
  // 12 × 4.50 + 4 × 1,200 + 2 × 90 (the negative EX-300 adds nothing)
  assert.equal(s.value, 54 + 4800 + 180)
})

test('do not use, do not order', () => {
  for (const d of ['Board DO NOT USE', 'Lead - do not order', 'DONOT USE old', 'Probe (don\'t use)']) assert.equal(isDoNotUse({ desc: d }), true, d)
  assert.equal(isDoNotUse({ desc: 'Donut stand' }), false)
})

test('areas: one per line or by commas, tidied, no repeats', () => {
  assert.deepEqual(cleanAreas('Store room A\n store  room a \nVan, Workshop shelves,,\n'), ['Store room A', 'Van', 'Workshop shelves'])
  assert.equal(cleanAreas(Array.from({ length: 60 }, (_, i) => `Bay ${i}`).join('\n')).length, 40)
})

test('a new stock take: the record has no quantities or costs; items and expected line up chunk by chunk', () => {
  const { products } = readExport(file(ROWS))
  const t = buildStocktake({ products, areas: ['Store room'], name: '  Test count  ', fileName: 'Products export.txt' })
  assert.deepEqual(t.doc, {
    name: 'Test count', status: 'setup', areas: ['Store room'], scope: { which: 'stocked', categories: null },
    source: { fileName: 'Products export.txt', products: 7, snapshot: true }, productCount: 6, chunkCount: 1,
  })
  assert.ok(!JSON.stringify(t.doc).match(/qty|cost|soh/i))
  assert.deepEqual(t.items[0][0], { code: 'EX-100', desc: 'Example cuff, adult', cat: 'Consumables', barcode: '09400000000017', other: 'S-100', unit: 'ea' })
  assert.deepEqual(t.expected[0].map((e) => e.code), t.items[0].map((i) => i.code))
  assert.deepEqual(t.expected[0][1], { code: 'EX-101', qty: 4, cost: 1200 })
  assert.ok(t.items.flat().every((i) => !('qty' in i) && !('cost' in i)), 'counters never get quantities or costs')
})

test('big exports are split into chunks a phone can read a few of', () => {
  const many = Array.from({ length: CHUNK * 2 + 5 }, (_, i) => ({ code: 'X' + i, desc: 'd', cat: '', barcode: '', supplierCode: '', unit: '', soh: 1, snap: 1, cost: 1, stocked: true }))
  const t = buildStocktake({ products: many, areas: ['A'] })
  assert.equal(t.doc.chunkCount, 3)
  assert.deepEqual(t.items.map((c) => c.length), [CHUNK, CHUNK, 5])
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]])
})

test('item rows leave out what is empty or the same as the code', () => {
  assert.deepEqual(itemRow({ code: 'A', desc: 'x', cat: '', barcode: '', supplierCode: 'A', unit: '' }), { code: 'A', desc: 'x' })
})

test('the default name is the month and year', () => {
  assert.equal(defaultName(new Date(2026, 11, 3)), 'December 2026 stock take')
})
