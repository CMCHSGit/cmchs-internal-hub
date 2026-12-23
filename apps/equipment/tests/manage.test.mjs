// npm test -w apps/equipment — equipment records, retired items, import/export, kits, Simpro job health (model.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { RETIRED_COLUMNS, applyImport, filterRetired, importDate, importRetiredRows, importRow, isSale, itemProblem, kitFor, loansMissingJobs, restoreRetired, retireEquipment, retireProblem, saveItemEquipment, toCsv } from '../src/model.js'

const item = (id, o) => ({ id, CHSAssetNo: 'A' + id, Model: 'M', Returned: 'Yes', OnLoanTo: '', ...o })

test('items: an asset number is needed and can’t be someone else’s; an edit to loan fields is recorded', () => {
  const eq = [item('1'), item('2')]
  assert.match(itemProblem(eq, { CHSAssetNo: ' ' }), /needed/)
  assert.match(itemProblem(eq, { CHSAssetNo: 'a2' }), /already/)
  assert.equal(itemProblem(eq, { CHSAssetNo: 'A2' }, '2'), '', 'editing itself')
  const add = saveItemEquipment(eq, [], { CHSAssetNo: ' A3 ', Model: 'X' })
  assert.deepEqual([add.equipment.length, add.equipment[0].CHSAssetNo], [3, 'A3'])
  const ed = saveItemEquipment(eq, [], { CHSAssetNo: 'A1', Model: 'M2', OnLoanTo: 'Hutt' }, { editingId: '1', ts: 'T', operator: 'Ann' })
  assert.deepEqual([ed.equipment[0].Model, ed.history[0].action, ed.history[0].notes], ['M2', 'Edited', "On Loan To: '—' → 'Hutt'"])
  assert.equal(saveItemEquipment(eq, [], { CHSAssetNo: 'A1', Model: 'M3' }, { editingId: '1' }).history.length, 0, 'no loan field changed, no entry')
})

test('retire and bring back', () => {
  const r = retireEquipment([item('1'), item('2')], '1', { reason: 'Sold', notes: 'n', today: '2026-10-16' })
  assert.deepEqual([r.equipment.length, r.retired.RetiredDate, r.retired.RetiredReason], [1, '2026-10-16', 'Sold'])
  const b = restoreRetired([r.retired, item('9', { RetiredDate: 'x' })], ['1'])
  assert.deepEqual([b.retired.length, b.back[0].CHSAssetNo, 'RetiredDate' in b.back[0]], [1, 'A1', false])
  assert.deepEqual(filterRetired([item('1', { RetiredDate: '2026-01-01' }), item('2', { RetiredDate: '2026-05-01' })]).map((x) => x.id), ['2', '1'])
})

test('retiring needs why and the date, and a sale who bought it and the invoice (18 Dec 2026)', () => {
  const today = '2026-12-18'
  const sale = { reason: 'Sold', date: '2026-12-10', soldTo: 'Hutt Day Surgery', invoice: 'INV 101' }
  assert.equal(retireProblem(sale, { today }), '')
  assert.match(retireProblem({ ...sale, reason: '' }, { today }), /why/)
  assert.match(retireProblem({ ...sale, date: '' }, { today }), /date it was sold/)
  assert.match(retireProblem({ reason: 'Lost', date: '' }, { today }), /date it was retired/)
  assert.match(retireProblem({ ...sale, date: '10/12/2026' }, { today }), /date/, 'only YYYY-MM-DD, as a date box gives')
  assert.match(retireProblem({ ...sale, date: '2026-12-19' }, { today }), /after today/)
  assert.match(retireProblem({ ...sale, soldTo: ' ' }, { today }), /sold to/)
  assert.match(retireProblem({ ...sale, invoice: '' }, { today }), /invoice/)
  assert.equal(retireProblem({ reason: 'Lost', date: today }, { today }), '', 'no buyer or invoice for anything but a sale')
  assert.equal(retireProblem({ reason: 'sold ', date: today, soldTo: 'X', invoice: '1' }, { today }), '', 'Sold however it is spelt')
  assert.equal(isSale(' SOLD'), true)
  // Editing an older record: only a good date is needed.
  assert.equal(retireProblem({ reason: 'Sold', date: '2026-04-02' }, { today, editing: true }), '')
  assert.equal(retireProblem({ reason: '', date: '2026-04-02' }, { today, editing: true }), '')
  assert.match(retireProblem({ reason: 'Sold', date: '' }, { today, editing: true }), /date/)
})

test('a retired item keeps the date given, and buyer and invoice only for a sale; bringing it back drops them', () => {
  const r = retireEquipment([item('1')], '1', { reason: 'Sold', date: '2026-12-10', soldTo: ' Hutt Day Surgery ', invoice: ' INV 101 ', notes: ' n ', today: '2026-12-18' })
  assert.deepEqual([r.retired.RetiredDate, r.retired.RetiredSoldTo, r.retired.RetiredInvoice, r.retired.RetiredNotes], ['2026-12-10', 'Hutt Day Surgery', 'INV 101', 'n'])
  const lost = retireEquipment([item('1')], '1', { reason: 'Lost', soldTo: 'typed then changed', invoice: '9', today: '2026-12-18' })
  assert.deepEqual([lost.retired.RetiredDate, 'RetiredSoldTo' in lost.retired, 'RetiredInvoice' in lost.retired], ['2026-12-18', false, false], 'no date given is today')
  const b = restoreRetired([r.retired], ['1'])
  assert.deepEqual(Object.keys(b.back[0]).filter((k) => k.startsWith('Retired')), [])
  // Export has them; an import reads them, and a sheet's DD/MM/YYYY date as YYYY-MM-DD.
  assert.deepEqual(RETIRED_COLUMNS.map(([k]) => k).filter((k) => /SoldTo|Invoice/.test(k)), ['RetiredSoldTo', 'RetiredInvoice'])
  const im = importRetiredRows([], [{ 'CHS Asset No.': 'A5', Reason: 'Sold', 'Sold to': 'Hutt', 'Invoice No.': '101', 'Retired Date': '2/4/2026' }, { 'CHS Asset No.': 'A6', 'INV#': '102' }], { today: '2026-12-18', makeId: () => 'x' })
  assert.deepEqual(im.retired.map((e) => [e.CHSAssetNo, e.RetiredSoldTo || '', e.RetiredInvoice, e.RetiredDate]), [['A6', '', '102', '2026-12-18'], ['A5', 'Hutt', '101', '2026-04-02']])
})

test('import: column names, dates, update or add; export as quoted CSV', () => {
  assert.deepEqual(importRow({ 'CHS Asset Number': 'A1', 'Serial No': 'S', 'Purchase date': '5/3/2026', 'Mfg Date': '45580', Junk: 'x' }), { CHSAssetNo: 'A1', SerialNo: 'S', PurchaseDate: '2026-03-05', MfgDate: '2024-10-15' })
  // Excel's day numbers, as Excel shows them: 1-Jun-2020, 29-Feb-2024, 31-Dec-2026; a year alone stays a year
  assert.deepEqual(['43983', '45351', 46387, ' 2024 ', '2024-05-01', 'TBA', ''].map(importDate), ['2020-06-01', '2024-02-29', '2026-12-31', '2024', '2024-05-01', 'TBA', ''])
  const r = applyImport([item('1')], [{ 'asset no': 'a1', model: 'New' }, { 'asset no': 'B7' }, { model: 'no number' }])
  assert.deepEqual([r.added, r.updated, r.equipment.find((e) => e.id === '1').Model, r.equipment[0].CHSAssetNo], [1, 1, 'New', 'B7'])
  assert.equal(toCsv([{ a: 'x"y', b: 1 }], [['a', 'A'], ['b', 'B']]), 'A,B\n"x""y","1"')
})

test('kits: a trigger offers its accessories by model, each unit with its state (more in kits.test.mjs)', () => {
  const kits = { k: { label: 'Kit', triggers: [' A1 '], accessories: [{ assetNo: 'A2' }, { assetNo: 'A3' }, { assetNo: 'A9', model: 'Gone' }] } }
  const eq = [item('1', { Model: 'T' }), item('2', { Model: 'P' }), item('3', { Model: 'Q', OnLoanTo: 'Hutt', Returned: 'No', LoanStartDate: '2026-11-01' })]
  const k = kitFor(kits, eq, 'A1', ['A1'], { startDate: '2026-11-20', endDate: '2026-11-28', today: '2026-11-20' })
  assert.deepEqual(k.models.map((m) => [m.model, m.units.map((u) => [u.no, u.status]), m.pick]), [['P', [['A2', 'free']], ['A2']], ['Q', [['A3', 'out']], []], ['Gone', [], []]])
  assert.equal(kitFor(kits, eq, 'A2'), null)
})

test('Simpro job health: loans with no job, only ones before job creation stopped (unless it’s on)', () => {
  const g = (o) => ({ kind: 'loan', key: o.batchId, loanTo: 'X', startDate: '2026-09-01', endDate: '2026-10-30', items: [], longTerm: false, ...o })
  const sections = { needsReassign: [], longTerm: [], upcoming: [], current: [
    g({ batchId: 'batch_' + Date.parse('2026-09-01') }), g({ batchId: 'batch_' + Date.parse('2026-10-10') }), g({ batchId: 'b_job' }), g({ batchId: 'b_lt', longTerm: true }),
  ] }
  const docs = { b_job: { simproJobId: 1 } }
  assert.equal(loansMissingJobs(sections, docs, { createJobs: false, windDownFrom: '2026-10-01' }).length, 1)
  assert.equal(loansMissingJobs(sections, docs, { createJobs: true }).length, 2)
})

test('an edit saves only what was changed on the form: a return made while it was open stands', () => {
  const opened = { id: '1', CHSAssetNo: 'A1', Model: 'M1', OnLoanTo: 'Hutt', Returned: 'No', Notes: '' }
  const now = [{ ...opened, OnLoanTo: '', Returned: 'Yes' }]
  const r = saveItemEquipment(now, [], { ...opened, Notes: 'new battery' }, { editingId: '1', base: opened })
  assert.deepEqual(r.item, { ...now[0], Notes: 'new battery' })
  assert.equal(r.history.length, 0)
  assert.equal(saveItemEquipment(now, [], { ...opened, Model: '' }, { editingId: '1', base: opened }).item.Model, '', 'a box cleared on purpose is saved')
})

test('the same box changed by two people is refused, unless they agree', () => {
  const base = { id: '1', CHSAssetNo: 'A1', Model: 'M1', Notes: 'x' }
  const now = { ...base, Notes: 'theirs' }
  assert.throws(() => saveItemEquipment([now], [], { ...base, Notes: 'mine' }, { editingId: '1', base }), /Someone else has changed .*Notes/)
  assert.equal(saveItemEquipment([now], [], { ...base, Notes: 'theirs' }, { editingId: '1', base }).item.Notes, 'theirs')
})
