// npm test -w apps/equipment — "I have the devices": what a started loan or booking asks its account manager to
// confirm (handoverFor), and the ?handover= link (model.js). The moving itself is planTransfer, tested in transfer tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { handoverFor, linkTarget, loanSections, planTransfer } from '../src/model.js'

const today = '2026-10-16'
const dev = (id, o = {}) => ({ id, CHSAssetNo: 'A' + id, Model: 'D30', Returned: 'No', OnLoanTo: 'Hutt', Location: 'ED', LoanStartDate: '2026-10-01', LoanEndDate: '2026-10-30', BatchID: 'b1', ...o })
const equipment = [
  dev('P1'), dev('P2'),                                                    // held by Hutt (b1)
  dev('P3', { OnLoanTo: 'Nelson', BatchID: 'b2' }),                         // held by Nelson (b2)
  dev('P4', { OnLoanTo: 'Taupo', BatchID: 'b3', LoanStartDate: '2036-12-15', LoanEndDate: '2036-12-20' }), // booked from long after: holds nothing up
  dev('P5', { Returned: 'Yes', OnLoanTo: '' }),                             // already in the office
]
const wanted = (start) => [{ id: 'w1', loanTo: 'Waitakere', location: 'ICU', startDate: start, endDate: '2026-11-30',
  items: ['P1', 'P2', 'P3', 'P4', 'P5'].map((id) => ({ id, CHSAssetNo: 'A' + id })) }]
const loanMeta = { b1: { accountManager: 'Sam' }, b2: { accountManager: 'Theresa' }, w1: { accountManager: 'Theresa' } }
const build = (start) => {
  const upcoming = wanted(start)
  const sections = loanSections({ equipment, upcoming, loanMeta, today })
  const all = [...sections.needsReassign, ...sections.upcoming, ...sections.current, ...sections.longTerm]
  return { upcoming, sections, all, booking: all.find((g) => g.batchId === 'w1') }
}

test('a booking whose start has come lists each holder with its devices, and leaves out what is in the office or booked far ahead', () => {
  const { all, booking } = build('2026-10-16')
  assert.equal(booking.kind, 'booking')
  const h = handoverFor(booking, all, equipment, today)
  assert.equal(h.due, true)
  assert.equal(h.count, 3)
  assert.deepEqual(h.groups.map((x) => [x.key, x.items.map((e) => e.CHSAssetNo)]), [['loan:b1', ['AP1', 'AP2']], ['loan:b2', ['AP3']]])
  assert.equal(h.groups[0].from.am, 'Sam')
})

test('a loan that has started and still waits on devices (Needs reassigning) is asked the same', () => {
  const { all, booking } = build('2026-10-14')
  const started = all.find((g) => g.batchId === 'w1') || booking
  assert.equal(handoverFor(started, all, equipment, today).count, 3)
})

test('nothing is asked before the start date', () => {
  const { all, booking } = build('2026-10-20')
  const h = handoverFor(booking, all, equipment, today)
  assert.deepEqual([h.due, h.count, h.groups.length], [false, 0, 0])
})

test('nothing is asked when no device is held by another loan', () => {
  const free = equipment.map((e) => ({ ...e, Returned: 'Yes', OnLoanTo: '', BatchID: '' }))
  const upcoming = wanted('2026-10-16')
  const sections = loanSections({ equipment: free, upcoming, loanMeta, today })
  const all = [...sections.needsReassign, ...sections.upcoming, ...sections.current, ...sections.longTerm]
  assert.equal(handoverFor(all.find((g) => g.batchId === 'w1'), all, free, today).due, false)
})

test('confirming moves every ticked device onto the loan, holder after holder, with a history line each', () => {
  const { all, booking } = build('2026-10-16')
  const h = handoverFor(booking, all, equipment, today)
  let eq = equipment, history = []
  for (const x of h.groups) {
    const r = planTransfer({ equipment: eq, history }, x.from, x.nos, booking, { targetBatchId: 'w1', ts: '2026-10-16T09:00:00+13:00', operator: 'Theresa' })
    eq = r.equipment; history = r.history
  }
  for (const no of ['AP1', 'AP2', 'AP3']) {
    const e = eq.find((x) => x.CHSAssetNo === no)
    assert.deepEqual([e.OnLoanTo, e.BatchID], ['Waitakere', 'w1'])
  }
  assert.equal(eq.find((x) => x.CHSAssetNo === 'AP4').OnLoanTo, 'Taupo') // not part of it
  assert.equal(history.filter((x) => x.action === 'Transfer').length, 3)
})

test('?handover= opens the loan with the confirm ready; a gone or sorted booking says so', () => {
  const { sections, upcoming } = build('2026-10-16')
  assert.deepEqual(linkTarget('?handover=w1', sections, upcoming, equipment, today), { view: 'loans', params: { open: 'booking:w1', act: 'handover' } })
  assert.match(linkTarget('?handover=nope', sections, upcoming, equipment, today).note, /gone/)
  const early = build('2026-10-20')
  const t = linkTarget('?handover=w1', early.sections, early.upcoming, equipment, today)
  assert.equal(t.params.act, undefined)
  assert.match(t.note, /Nothing is holding up/)
})
