// Deliveries (apps/deliveries/src/model.js): a trip's day, where it stands, the reminders, a loan's trips, the list,
// the activity lines and the printed sheet. Lives with the hub's tests because the hub's test run is the one every
// pull request already runs (apps/deliveries has no package.json, as apps/qr). npm test -w apps/hub
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activityLine, addDays, blankTrip, daysBetween, fmtDate, fmtDay, isoDay, loanDay, loanFinished, loanTruckLine, movedSinceBooked, remindToday,
  safeLink, sheetHtml, tripDay, tripProblem, tripState, tripsByLoan, tripsFor, tripsForLoan, viewCounts,
  BRANDS, MAX_REPS, brandOf, repText, repsOf, simproJobNo, simproJobUrl, truckLine,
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
  assert.ok(html.includes('<span>Driver:</span><b>Sam</b>'))
  assert.ok(html.includes('<div class="truck"><span>Truck:</span> Mainfreight</div>'), 'the hire company on the truck line')
  assert.ok(html.includes('<svg id="qr"></svg>'))
  assert.equal(html.match(/&#10003;/g).length, 2, 'one tick, on each copy')
  assert.ok(sheetHtml({ ...trip, kind: 'collect' }).includes('Collection Process'))
})

test('the printed sheet fits one A4 page: two 148 mm halves, no page margin (so no browser header or footer)', () => {
  const html = sheetHtml({ kind: 'deliver', routeLink: 'https://maps.app.goo.gl/x' }, { qrSvg: '<svg></svg>' })
  assert.ok(html.includes('@page { size: A4 portrait; margin: 0; }'))
  assert.equal(html.match(/class="half"/g).length, 2)
  const half = +/\.half \{ height: ([\d.]+)mm/.exec(html)[1]
  assert.ok(half * 2 <= 297, 'two halves fit 297 mm')
  assert.equal(html.match(/Scan with your phone’s camera and open the route in Google Maps\./g).length, 2, 'beside each copy’s QR code')
  assert.ok(!sheetHtml({ kind: 'deliver', routeLink: '' }).includes('Google Maps'), 'no link, no QR, no instruction')
})

test('rep contacts: rows with who they are, read back from an older trip’s line, and the sheet’s line made from them', () => {
  const rows = [{ uid: 'u1', name: ' Jess C ', mobile: '021 639 418' }, { uid: '', name: '', mobile: '' }, { name: 'John G', mobile: '021 025 8957' }]
  assert.deepEqual(repsOf({ reps: rows }), [{ uid: 'u1', name: 'Jess C', mobile: '021 639 418' }, { uid: '', name: 'John G', mobile: '021 025 8957' }], 'empty rows dropped')
  assert.deepEqual(repsOf({ repContact: 'Jess C: 021 639 418 | John G: 021 025 8957' }).map((r) => [r.name, r.mobile]), [['Jess C', '021 639 418'], ['John G', '021 025 8957']])
  assert.deepEqual(repsOf({ repContact: 'Ann Manager, 021 000, ann@example.test' }).map((r) => r.name), ['Ann Manager, 021 000, ann@example.test'], 'a line that isn’t name: mobile is kept as one name')
  assert.deepEqual(repsOf({}), [])
  assert.equal(repsOf({ reps: Array.from({ length: 10 }, (_, i) => ({ name: 'P' + i })) }).length, MAX_REPS)
  assert.equal(repText(repsOf({ reps: rows })), 'Jess C: 021 639 418 | John G: 021 025 8957')
  const b = blankTrip({ uid: 'u1', name: 'Ann Manager', mobile: '021 1' }, '2026-12-10')
  assert.deepEqual(b.reps, [{ uid: 'u1', name: 'Ann Manager', mobile: '021 1' }], 'New delivery starts with whoever is filling it in')
  assert.equal(b.repContact, 'Ann Manager: 021 1')
  const [d] = tripsForLoan(loan, { deliver: true }, me)
  assert.deepEqual(d.reps, [{ uid: 'u1', name: 'Ann Manager', mobile: '021 000' }], 'a loan’s trip: its account manager, known when they asked for it')
})

test('company: Cass Medical unless it says Connected Healthcare, and the sheet carries that logo', () => {
  assert.equal(brandOf({}), 'cass')
  assert.equal(brandOf({ brand: 'chs' }), 'chs')
  assert.equal(brandOf({ brand: 'nonsense' }), 'cass')
  const cass = sheetHtml({ kind: 'deliver' }, { origin: 'https://internal.example' })
  assert.ok(cass.includes('<img src="https://internal.example/brand/cass-medical.jpg" alt="Cass Medical">'))
  const chs = sheetHtml({ kind: 'deliver', brand: 'chs' }, { origin: 'https://internal.example' })
  assert.ok(chs.includes(`<img src="https://internal.example${BRANDS.chs.logo}" alt="Connected Healthcare">`))
  assert.ok(!chs.includes('cass-medical.jpg'))
})

test('Simpro job: the number as typed, its page in Simpro, and on the sheet (the trip’s, else its loan’s)', () => {
  assert.equal(simproJobNo(' #209677 '), '209677')
  assert.equal(simproJobNo('job 209677'), '', 'just the number')
  assert.equal(simproJobNo(209306), '209306')
  assert.equal(simproJobUrl(''), '')
  const url = simproJobUrl('209677', Date.UTC(2026, 11, 10, 2, 0, 0, 123))
  assert.match(url, /^https:\/\/cass\.simprosuite\.com\/staff\/editProject\.php\?jobID=209677&openHash=[0-9a-f]{13}$/)
  assert.ok(sheetHtml({ kind: 'deliver', simproJob: '209677' }).includes('<span>Job:</span><b>Simpro 209677</b>'))
  assert.ok(sheetHtml({ kind: 'deliver' }, { job: 209306 }).includes('Simpro 209306'), 'a loan’s trip: the loan’s job')
  assert.ok(!sheetHtml({ kind: 'deliver' }).includes('Job:'), 'none, no line')
})

test('the hired truck: hire company, size and fuel in a few words, on the sheet’s Truck line', () => {
  assert.equal(truckLine({ company: 'Example Hire' }, { size: '17-20 cbm', fuel: 'ev' }), 'Example Hire, 17-20 cbm, Electric (EV)')
  assert.equal(truckLine({}, { fuel: 'diesel' }), 'Diesel')
  assert.equal(truckLine({}, { fuel: 'petrol' }), '', 'only the fuels the page offers')
  assert.equal(truckLine(), '')
  const html = sheetHtml({ kind: 'deliver', booking: { company: 'Example Hire', driver: 'Pat' }, truck: { size: '17-20 cbm', fuel: 'diesel' } })
  assert.ok(html.includes('<span>Truck:</span> Example Hire, 17-20 cbm, Diesel</div>'))
  assert.ok(!sheetHtml({ kind: 'deliver' }).includes('Truck:'), 'nothing booked, no truck line')
  assert.ok(sheetHtml({ kind: 'deliver', booking: { company: 'Example Hire' }, truck: { collectDay: '2026-12-14', collectTime: '7:30 am' } })
    .includes('<span>Truck:</span> Example Hire · collect it 14-Dec-2026 7:30 am</div>'), 'when the driver collects the hired truck')
  assert.equal(activityLine('rebooked', [{ kind: 'deliver' }]), 'Changed the booking of a delivery')
  assert.equal(activityLine('docket', [{ kind: 'collect' }]), 'Attached a delivery docket to a collection')
  assert.equal(activityLine('docket-removed', [{ kind: 'deliver' }]), 'Removed a delivery docket from a delivery')
})

test('the email trail is never printed', () => {
  const html = sheetHtml({ kind: 'deliver', emails: 'From: someone@example.test\nSubject: the truck' })
  assert.ok(!html.includes('someone@example.test'))
  assert.equal(blankTrip({ uid: 'u1', name: 'Ann' }, '2026-12-10').emails, '')
})
