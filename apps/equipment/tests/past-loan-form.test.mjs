// npm test -w apps/equipment — a loan's form kept for History as its devices come back (21 Dec 2026: returning
// the last device deleted the form, so a trial's accessories couldn't be checked against it afterwards).
// model.js keepPastForm, pastFormDoc; kept in the loan's meta (pastForm); store.jsx returnItems; History.jsx.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { diffDocs, fromDocs, toDocs, unpack } from '../src/fs-shape.js'
import { historyFormKey, keepPastForm, loanFormHtml, pastFormDoc, planAddItems, returnEquipment, returnFollowUps } from '../src/model.js'

const src = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')

// A trial's form as the loan has it: two machines, accessories, a checklist tick and a mounting answer.
const FORM = {
  loanTo: 'Test Hospital', location: 'Theatre 1', startDate: '2026-11-01', endDate: '2026-12-15', accountManager: 'Sam',
  demoType: 'Clinical Trial', savedRows: [['A2', 'A7', 'Anaesthesia machine', 'S2', ''], ['A3', 'N17', 'Monitor', 'S3', 'With rack']],
  items: [{ CHSAssetNo: 'A2', Model: 'A7' }, { CHSAssetNo: 'A3', Model: 'N17' }],
  accessories: [{ code: 'C1', name: 'Breathing circuit', qty: 4 }, { code: 'C2', name: 'SpO2 sensor', qty: 2 }],
  checks: ['anaes/hoses'], mounts: [{ family: 'N17', how: 'roll' }], notesCell: 'Trial notes',
}
// The form after the first return took A2 off it (store.jsx returnItems' prune).
const PRUNED = { ...FORM, savedRows: [FORM.savedRows[1]], items: [FORM.items[1]] }

test('the first device back: the copy is the whole form, with the day it came back', () => {
  const c = keepPastForm(null, FORM, { returned: ['A2'], today: '2026-12-20' })
  assert.deepEqual(c.savedRows, FORM.savedRows)
  assert.deepEqual(c.items, FORM.items)
  assert.deepEqual(c.accessories, FORM.accessories)
  assert.deepEqual(c.back, [{ no: 'A2', on: '2026-12-20' }])
  assert.equal(c.returnedOn, undefined, 'still out')
})

test('the last one back: every device that went out stays on the copy, each with its day, and it says when it was all back', () => {
  const first = keepPastForm(null, FORM, { returned: ['A2'], today: '2026-12-20' })
  const c = keepPastForm(first, PRUNED, { returned: ['A3'], today: '2026-12-21', closed: true })
  assert.deepEqual(c.savedRows.map((r) => r[0]), ['A2', 'A3'])
  assert.deepEqual(c.items.map((i) => i.CHSAssetNo), ['A2', 'A3'])
  assert.deepEqual(c.back, [{ no: 'A2', on: '2026-12-20' }, { no: 'A3', on: '2026-12-21' }])
  assert.equal(c.returnedOn, '2026-12-21')
  assert.deepEqual(c.accessories, FORM.accessories, 'the accessories, to check what came back')
})

test('a change to the form between returns is kept; a row typed twice is one row', () => {
  const first = keepPastForm(null, FORM, { returned: ['A2'], today: '2026-12-20' })
  const edited = { ...PRUNED, savedRows: [['a3 ', 'N17', 'Monitor', 'S3', 'Rack left on site']], accessories: [{ code: 'C1', name: 'Breathing circuit', qty: 5 }] }
  const c = keepPastForm(first, edited, { returned: ['A3'], today: '2026-12-21', closed: true })
  assert.equal(c.savedRows.length, 2)
  assert.equal(c.savedRows[1][4], 'Rack left on site')
  assert.deepEqual(c.accessories, [{ code: 'C1', name: 'Breathing circuit', qty: 5 }])
})

test('a form that never listed its devices (never saved) gets each returned one from its record', () => {
  const bare = { loanTo: 'Test Hospital', accessories: FORM.accessories }
  const dev = (no, Model, SerialNo) => ({ id: 'id' + no, CHSAssetNo: no, Model, Description: Model + ' machine', SerialNo })
  const info = { loanTo: 'From the devices', location: 'Ward 2', startDate: '2026-11-01', endDate: '2026-12-15', accountManager: 'Sam' }
  const first = keepPastForm(null, bare, { returned: ['A2'], devices: [dev('A2', 'A7', 'S2')], info, today: '2026-12-20' })
  assert.equal(first.loanTo, 'Test Hospital', 'what the form says stays')
  assert.equal(first.location, 'Ward 2', 'a blank is filled from the loan')
  assert.equal(first.accountManager, 'Sam')
  const c = keepPastForm(first, bare, { returned: ['A3'], devices: [dev('A3', 'A7', 'S3')], today: '2026-12-21', closed: true })
  assert.deepEqual(c.items.map((i) => [i.CHSAssetNo, i.SerialNo]), [['A2', 'S2'], ['A3', 'S3']])
  const d = pastFormDoc(c)
  assert.deepEqual(d.rows, [['A2', 'A7', 'A7 machine', 'S2', 'Back 20-Dec-2026'], ['A3', 'A7', 'A7 machine', 'S3', 'Back 21-Dec-2026']])
  // One on its saved rows already isn't added twice; one missing from them is added as a row.
  const withRows = keepPastForm(null, FORM, { returned: ['A2', 'A9'], devices: [dev('A2', 'A7', 'S2'), dev('A9', 'N17', 'S9')], today: '2026-12-20' })
  assert.deepEqual(withRows.savedRows.map((r) => r[0]), ['A2', 'A3', 'A9'])
})

test('nothing to keep is nothing; a form already gone keeps the copy it had', () => {
  assert.equal(keepPastForm(null, null, { returned: ['A2'] }), null)
  const first = keepPastForm(null, FORM, { returned: ['A2'], today: '2026-12-20' })
  const c = keepPastForm(first, null, { returned: ['A3'], today: '2026-12-21', closed: true })
  assert.deepEqual(c.savedRows, FORM.savedRows)
  assert.equal(c.returnedOn, '2026-12-21')
})

test('the kept copy prints as the loan form: every device with "Back <date>", the accessories, ticks and mounting', () => {
  const first = keepPastForm(null, FORM, { returned: ['A2'], today: '2026-12-20' })
  const past = keepPastForm(first, PRUNED, { returned: ['A3'], today: '2026-12-21', closed: true })
  const checklists = [{ id: 'anaes', name: 'Anaesthetic machine', demoType: 'Clinical Trial', items: [{ id: 'hoses', text: 'Hoses (A7)', models: ['A7'] }, { id: 'suction', text: 'Suction (A7)', models: ['A7'] }] }]
  const d = pastFormDoc(past, { checklists })
  assert.equal(d.loanTo, 'Test Hospital')
  assert.deepEqual(d.rows.map((r) => [r[0], r[4]]), [['A2', 'Back 20-Dec-2026'], ['A3', 'With rack · Back 21-Dec-2026']])
  assert.deepEqual(d.accessories.map((a) => a.code), ['C1', 'C2'])
  assert.deepEqual(d.checklists[0].items.map((i) => [i.id, i.ticked]), [['hoses', true], ['suction', false]])
  assert.equal(d.mounting[0].family, 'N17')
  assert.equal(d.returnedOn, '2026-12-21')
  const html = loanFormHtml(d)
  assert.ok(html.includes('Back 20-Dec-2026') && html.includes('Breathing circuit') && html.includes('Anaesthetic machine'))
  assert.equal(pastFormDoc(null), null)
})

// Stored: the copy is meta.pastForm on the loan's document. Meta stays when the form goes, and copies of the tracker
// from before this keep it whole (a field of its own on the document they would drop: they rebuild every loan's
// document from meta, form and booking, and write it whole).
const item = (id, o = {}) => ({ id, CHSAssetNo: 'A' + id, Model: 'M', Returned: 'Yes', OnLoanTo: '', Location: '', LoanStartDate: '', LoanEndDate: '', BatchID: '', ...o })
const out = (id, o = {}) => item(id, { Returned: 'No', OnLoanTo: 'Test Hospital', Location: 'Theatre 1', LoanStartDate: '2026-11-01', LoanEndDate: '2026-12-15', BatchID: 'b1', ...o })
const today = '2026-12-21'
const base = () => ({ equipment: [out('2'), out('3')], history: [], loanMeta: { b1: { accountManager: 'Sam' } }, loanDocs: { b1: FORM }, upcoming: [], retired: [], kits: {}, simproConfig: {}, demoTypes: [] })

test('a fully returned loan keeps its copy in its meta: closed, no form, and the copy comes back from its document', () => {
  const s = base()
  const before = toDocs(s, { today })
  const r = returnEquipment(s.equipment, s.history, ['2', '3'], { today, ts: 'T', operator: 'Kiri' })
  const { close } = returnFollowUps(r.equipment, r.returned)
  assert.deepEqual(close.map((c) => c.key), ['b1'])
  const past = keepPastForm(null, FORM, { returned: ['A2', 'A3'], today, closed: true })
  const loanMeta = { b1: { ...s.loanMeta.b1, pastForm: past } }
  const after = toDocs({ ...s, equipment: r.equipment, history: r.history, loanDocs: {}, loanMeta }, { prev: before, today })
  const b1 = after.loans.get('b1')
  assert.equal(b1.status, 'closed')
  assert.equal(b1.form, undefined, 'the loan has no form, as before')
  assert.ok(!JSON.stringify(b1).includes('[['), 'the rows (arrays in an array) are stored as Firestore takes them')
  const back = fromDocs(after)
  assert.equal(back.loanDocs.b1, undefined, 'the tracker sees the loan’s own form gone, as now')
  assert.deepEqual(back.loanMeta.b1, loanMeta.b1, 'its account manager and the copy, as they were')
  assert.ok(!diffDocs(before, after).some((w) => w.data === null), 'no deletes')
  // Saved again (any later change, by this copy of the tracker or an older one): the copy stays, nothing changes.
  assert.deepEqual(diffDocs(after, toDocs(fromDocs(after), { prev: after, today })), [])
})

test('the return keeps the copy before it takes the form away, and History opens it', () => {
  const store = src('store.jsx')
  const ret = store.slice(store.indexOf('const returnItems = useCallback'), store.indexOf('const makeLongTerm'))
  assert.ok(ret.indexOf('keepPastForm(') > 0 && ret.indexOf('keepPastForm(') < ret.indexOf("write('loanDocs/' + enc(c.key), null, { method: 'DELETE' })"), 'copied before the form is deleted')
  assert.ok(ret.indexOf('keepPastForm(') < ret.indexOf('for (const p of prune)'), 'and before a partial return prunes it')
  assert.match(ret, /patchMeta\(x\.key, \{ pastForm: copy \}\)/, 'kept in the loan’s meta, merged with what is there')
  const hist = src('History.jsx')
  assert.match(hist, /s\.loanMeta\?\.\[metaKey\(docKey\)\]\?\.pastForm/)
  assert.match(hist, /<PastLoanForm /)
  // Only to read: the kept copy has no Save or Email.
  const view = src('PastLoanForm.jsx')
  assert.ok(!/saveForm|emailForm|[^.]\bwrite\(/.test(view))
})

test('History links every loaned-out entry to its loan’s form: made on New loan, added later, or booked', () => {
  assert.equal(historyFormKey({ action: 'Loan', _pdfKey: 'b1', batchId: 'b1' }), 'b1')
  assert.equal(historyFormKey({ action: 'Loan', notes: 'Added to existing loan', batchId: 'b1' }), 'b1')
  assert.equal(historyFormKey({ action: 'Loan', loanTo: 'Old loan from before BatchIDs' }), '', 'no loan named, no link')
  assert.equal(historyFormKey({ action: 'Return', batchId: 'b1' }), '', 'only loaned-out entries')
  assert.equal(historyFormKey(null), '')
  // A device added to a loan: its entry names the loan, so the link opens that loan's form.
  const equipment = [out('2'), out('3'), item('7')]
  const p = planAddItems({ equipment, history: [], upcoming: [], loanMeta: {} },
    { batchId: 'b1', loanTo: 'Test Hospital', location: 'Theatre 1', startDate: '2026-11-01', endDate: '2026-12-15' }, ['A7'], { batchId: 'b1', today, ts: 'T', operator: 'Sam' })
  const added = p.history.find((h) => h.chsAssetNo === 'A7' && h.action === 'Loan')
  assert.equal(historyFormKey(added), 'b1')
  assert.match(src('History.jsx'), /historyFormKey\(h\) && <button/)
})
