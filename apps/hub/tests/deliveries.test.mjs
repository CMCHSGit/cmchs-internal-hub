// Deliveries (apps/deliveries/src/model.js): a trip's day, where it stands, the reminders, a loan's trips, the list,
// the activity lines and the printed sheet. Lives with the hub's tests because the hub's test run is the one every
// pull request already runs (apps/deliveries has no package.json, as apps/qr). npm test -w apps/hub
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activityLine, addDays, blankTrip, daysBetween, fmtDate, fmtDay, isoDay, loanDay, loanFinished, loanTruckLine, movedSinceBooked, remindToday,
  safeLink, sheetHtml, tripDay, tripProblem, tripState, tripsByLoan, tripsFor, tripsForLoan, viewCounts,
} from '../../deliveries/src/model.js'

const me = { uid: 'u1', name: 'Ann Manager' }
const loan = { batchId: 'batch_1', loanTo: 'Grace Hospital', location: 'Ward 7', startDate: '2026-12-14', endDate: '2027-01-29', am: 'Ann Manager', email: 'ann@example.test', contact: '021 000', shipping: 'Ring before arriving', devices: ['100017 N1 TDS'] }

test('days: read as stored, counted and shown NZ style', () => {
  assert.deepEqual(['2026-12-14', '2026-12-14T09:00:00+13:00', '14/12/2026', '1/2/2027', '', 'TBA', undefined].map(isoDay),
    ['2026-12-14', '2026-12-14', '2026-12-14', '2027-02-01', '', '', ''])
  assert.equal(daysBetween('2026-12-10', '2026-12-17'), 7)
  assert.equal(daysBetween('2026-12-10', '2026-12-09'), -1)
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1)
  assert.equal(addDays('2026-12-28', 7), '2027-01-04')
  assert.equal(fmtDate('2026-12-18'), '18-Dec-2026')
  assert.equal(fmtDay('2026-12-18', '2026-12-10'), 'Fri 18-Dec')
  assert.equal(fmtDay('2027-01-04', '2026-12-10'), 'Mon 4-Jan-2027')
})

test('a trip from a loan follows the loan: its start for a delivery, its end for a collection, none while long term', () => {
  const d = { kind: 'deliver', batchId: 'batch_1', date: '2026-12-01' }, c = { kind: 'collect', batchId: 'batch_1', date: '2027-01-01' }
  assert.equal(tripDay(d, loan), '2026-12-14')
  assert.equal(tripDay(c, loan), '2027-01-29', 'extended: the collection moves with it')
  assert.equal(tripDay(c, { ...loan, longTerm: true }), '')
  assert.equal(tripDay(c, null), '2027-01-01', 'the loan can’t be read: the day it was asked for')
  assert.equal(tripDay({ kind: 'deliver', date: '2026-12-20' }, null), '2026-12-20', 'added by hand: its own day')
  assert.equal(loanDay(d, { ...loan, startDate: '14/12/2026' }), '2026-12-14')
})

test('where a trip stands: book now within a week, overdue once its day has passed, booked, done', () => {
  const t = (o) => ({ kind: 'deliver', status: 'to-book', date: '2026-12-20', ...o })
  assert.deepEqual(tripState(t(), null, '2026-12-10'), { day: '2026-12-20', days: 10, tone: 'purple', label: 'To book: in 10 days' })
  assert.equal(tripState(t(), null, '2026-12-13').label, 'Book now: in 7 days')
  assert.equal(tripState(t(), null, '2026-12-13').tone, 'orange')
  assert.equal(tripState(t(), null, '2026-12-19').label, 'Book now: tomorrow')
  assert.equal(tripState(t(), null, '2026-12-20').label, 'Book now: today')
  assert.equal(tripState(t(), null, '2026-12-22').tone, 'critical')
  assert.equal(tripState(t(), null, '2026-12-22').label, 'Not booked: its day was 2 days ago')
  assert.equal(tripState(t({ status: 'booked', booking: { day: '2026-12-19' } }), null, '2026-12-10').label, 'Booked for Sat 19-Dec')
  assert.equal(tripState(t({ status: 'done' }), null, '2026-12-10').tone, 'neutral')
  assert.equal(tripState({ kind: 'collect', status: 'to-book', batchId: 'batch_1' }, { ...loan, longTerm: true }, '2026-12-10').label, 'To book once the loan has an end date')
})

test('the morning reminder: from a week before its day until booked, once a day, never for a test loan', () => {
  const t = { kind: 'deliver', status: 'to-book', date: '2026-12-20' }
  assert.equal(remindToday(t, null, '2026-12-12'), false, '8 days before')
  assert.equal(remindToday(t, null, '2026-12-13'), true, '7 days before')
  assert.equal(remindToday(t, null, '2026-12-20'), true, 'on the day')
  assert.equal(remindToday(t, null, '2026-12-21'), false, 'the day has passed')
  assert.equal(remindToday({ ...t, remindedOn: '2026-12-15' }, null, '2026-12-15'), false, 'already told today')
  assert.equal(remindToday({ ...t, status: 'booked' }, null, '2026-12-15'), false)
  assert.equal(remindToday({ ...t, test: true }, null, '2026-12-15'), false)
  assert.equal(remindToday({ kind: 'collect', status: 'to-book', batchId: 'batch_1' }, loan, '2027-01-22'), true, 'a week before the loan ends')
  assert.equal(remindToday({ kind: 'collect', status: 'to-book', batchId: 'batch_1' }, { ...loan, status: 'closed' }, '2027-01-22'), false, 'the loan is closed: its devices are back')
})

test('a loan moved after its truck was booked; a loan returned with its trip still to book', () => {
  const booked = { kind: 'collect', status: 'booked', batchId: 'batch_1', dateWhenBooked: '2027-01-15' }
  assert.equal(movedSinceBooked(booked, loan), '2027-01-29')
  assert.equal(movedSinceBooked({ ...booked, dateWhenBooked: '2027-01-29' }, loan), '')
  assert.equal(movedSinceBooked({ ...booked, status: 'to-book' }, loan), '')
  assert.equal(loanFinished({ kind: 'collect', status: 'to-book', batchId: 'batch_1' }, { ...loan, status: 'closed' }), true)
  assert.equal(loanFinished({ kind: 'collect', status: 'booked', batchId: 'batch_1' }, { ...loan, status: 'closed' }), false)
})

test('a loan’s trips: a delivery at the start and a collection at the end, filled in from the loan', () => {
  const [d, c] = tripsForLoan(loan, { deliver: true, collect: true, customerContact: 'Jo, 09 123' }, me, 5)
  assert.equal(d.kind, 'deliver'); assert.equal(d.date, '2026-12-14')
  assert.equal(c.kind, 'collect'); assert.equal(c.date, '2027-01-29')
  assert.equal(d.deliverTo, 'Grace Hospital\nWard 7')
  assert.equal(d.repContact, 'Ann Manager, 021 000, ann@example.test')
  assert.equal(d.details, 'Ring before arriving', 'the loan’s shipping details')
  assert.equal(d.customerContact, 'Jo, 09 123')
  assert.deepEqual(d.devices, ['100017 N1 TDS'])
  assert.equal(d.status, 'to-book'); assert.equal(d.requestedBy, 'u1'); assert.equal(d.test, false); assert.equal(d.createdAt, 5)
  assert.deepEqual(tripsForLoan(loan, { collect: true }, me).map((t) => t.kind), ['collect'])
  assert.equal(tripsForLoan({ ...loan, longTerm: true }, { collect: true }, me)[0].date, '')
  assert.equal(tripsForLoan({ ...loan, batchId: 'testbatch_9' }, { deliver: true }, me)[0].test, true)
  assert.deepEqual(tripsForLoan(loan, {}, me), [])
})

test('the list: by view, in day order, test trips only in test mode, searched by words', () => {
  const trips = [
    { id: 'a', kind: 'deliver', status: 'to-book', date: '2026-12-20', customer: 'Grace' },
    { id: 'b', kind: 'collect', status: 'to-book', date: '2026-12-15', customer: 'Waikato' },
    { id: 'c', kind: 'deliver', status: 'booked', date: '2026-12-12', customer: 'Grace' },
    { id: 'd', kind: 'deliver', status: 'cancelled', date: '2026-12-01', customer: 'Nelson' },
    { id: 'e', kind: 'deliver', status: 'to-book', date: '2026-12-11', customer: 'Test', test: true },
    { id: 'f', kind: 'collect', status: 'to-book', batchId: 'batch_1', date: '' },
  ]
  const ids = (v, o) => tripsFor(v, trips, { batch_1: { ...loan, longTerm: true } }, o).map((t) => t.id)
  assert.deepEqual(ids('to-book'), ['b', 'a', 'f'], 'no day last')
  assert.deepEqual(ids('to-book', { testMode: true }), ['e', 'b', 'a', 'f'])
  assert.deepEqual(ids('booked'), ['c'])
  assert.deepEqual(ids('done'), ['d'])
  assert.deepEqual(ids('all', { q: 'grace' }), ['c', 'a'])
  assert.deepEqual(ids('all', { q: 'collection waik' }), ['b'])
  assert.deepEqual(viewCounts(trips, {}), { 'to-book': 3, booked: 1, done: 1, all: 5 })
})

test('a loan card’s line about its trucks', () => {
  const by = tripsByLoan([
    { kind: 'collect', status: 'to-book', batchId: 'b1' }, { kind: 'deliver', status: 'booked', batchId: 'b1' },
    { kind: 'deliver', status: 'cancelled', batchId: 'b2' }, { kind: 'deliver', status: 'to-book' },
  ])
  assert.deepEqual(Object.keys(by), ['b1'])
  assert.equal(loanTruckLine(by.b1), 'Truck: delivery booked, collection to book')
  assert.equal(loanTruckLine([]), '')
})

test('added by hand: what it needs; a new blank one', () => {
  const t = blankTrip(me, '2026-12-10', 1)
  assert.equal(tripProblem(t), 'Say who it’s for or where it goes.')
  assert.equal(tripProblem({ ...t, customer: 'Grace' }), '')
  assert.equal(tripProblem({ ...t, customer: 'Grace', date: '' }), 'Give it a day.')
  assert.equal(tripProblem({ ...t, kind: 'fly' }), 'Say whether it’s a delivery or a collection.')
  assert.equal(t.repContact, 'Ann Manager')
})

test('activity lines say what was done, never who it’s for', () => {
  const t = { kind: 'deliver', customer: 'Grace Hospital', batchId: 'batch_1' }
  assert.equal(activityLine('requested', [t, { ...t, kind: 'collect' }]), 'Asked for 2 truck trips for a demo loan')
  assert.equal(activityLine('booked', [t]), 'Marked a delivery booked')
  assert.equal(activityLine('cancelled', [{ kind: 'collect' }]), 'Cancelled a collection')
  assert.equal(activityLine('bookers', [1, 2]), 'Changed who books delivery trucks (2 people)')
  for (const type of ['requested', 'booked', 'done', 'cancelled', 'edited']) assert.ok(!activityLine(type, [t]).includes('Grace'))
})

test('links: only http(s) make a QR code', () => {
  assert.equal(safeLink(' https://maps.app.goo.gl/abc '), 'https://maps.app.goo.gl/abc')
  assert.equal(safeLink('javascript:alert(1)'), '')
  assert.equal(safeLink('maps.google.com'), '')
})

test('the printed sheet: two copies with a cut line, every field, text escaped', () => {
  const trip = { kind: 'deliver', customerContact: 'Jo <b>', repContact: 'Ann', deliverTo: 'Grace\nWard 7', routeLink: 'https://maps.example/x', details: 'Lift at back',
    checks: { assemble: true, crate: false }, devices: ['100017 N1 TDS'], booking: { day: '2026-12-14', time: '9am', driver: 'Sam', company: 'Mainfreight' } }
  const html = sheetHtml(trip, { day: '2026-12-14', qrSvg: '<svg id="qr"></svg>' })
  assert.equal(html.match(/class="sheet"/g).length, 2)
  assert.ok(html.includes('cut here'))
  assert.ok(html.includes('Jo &lt;b&gt;'))
  assert.ok(html.includes('Grace<br>Ward 7'))
  assert.ok(html.includes('14-Dec-2026 9am'))
  assert.ok(html.includes('Sam, Mainfreight'))
  assert.ok(html.includes('<svg id="qr"></svg>'))
  assert.equal(html.match(/&#10003;/g).length, 2, 'one tick, on each copy')
  assert.ok(sheetHtml({ ...trip, kind: 'collect' }).includes('Collection Process'))
})
