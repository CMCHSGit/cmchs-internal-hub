// npm test -w apps/hub — Deliveries' notifications in the proxy (backend/apps-script/proxy/Code.js, the part between
// its two "Deliveries, pure" lines, read straight out of it so the test checks what's deployed): the trip's day and
// the morning reminder must agree with the page's own rules (apps/deliveries/src/model.js); who is told; the words.
// Names are made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { addDays, isoDay, remindToday, tripDay } from '../../deliveries/src/model.js'

const code = readFileSync(new URL('../../../backend/apps-script/proxy/Code.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const from = code.indexOf('// ── Deliveries, pure ──\n'), to = code.indexOf('// ── Deliveries, pure (end) ──')
assert.ok(from > 0 && to > from, 'the Deliveries pure block was not found in Code.js')
const ctx = vm.createContext({})
vm.runInContext(code.slice(from, to).replace(/^const /gm, 'var '), ctx)
const p = ctx

const loan = { startDate: '14/12/2026', endDate: '2027-01-29', longTerm: false, status: 'active' }
const trips = [
  { kind: 'deliver', status: 'to-book', batchId: 'b1', date: '2026-12-01' },
  { kind: 'collect', status: 'to-book', batchId: 'b1', date: '2027-01-01' },
  { kind: 'deliver', status: 'to-book', batchId: '', date: '2026-12-20' },
  { kind: 'collect', status: 'to-book', batchId: '', date: '' },
  { kind: 'deliver', status: 'booked', batchId: '', date: '2026-12-12' },
  { kind: 'deliver', status: 'to-book', batchId: '', date: '2026-12-12', test: true },
  { kind: 'deliver', status: 'to-book', batchId: '', date: '2026-12-12', remindedOn: '2026-12-10' },
]
const loans = [null, loan, { ...loan, longTerm: true }, { ...loan, status: 'closed' }, { ...loan, startDate: '2026-12-14T00:00:00+13:00' }]

test('days are read the same way as the page reads them', () => {
  for (const v of ['2026-12-14', '2026-12-14T09:00:00+13:00', '14/12/2026', '1/2/2027', '', 'TBA', undefined, null]) assert.equal(p.deliveryIsoDay_(v), isoDay(v), String(v))
  for (const t of trips) for (const l of loans) assert.equal(p.deliveryDay_(t, l), tripDay(t, l), JSON.stringify([t, l]))
})

test('the morning reminder goes on the same days as the page says, from a week before until the day', () => {
  for (let i = -3; i < 60; i++) {
    const today = addDays('2026-12-01', i)
    for (const t of trips) for (const l of loans) {
      assert.equal(p.deliveryRemindToday_(t, l, today), remindToday(t, l, today), JSON.stringify([today, t, l]))
    }
  }
})

test('who is told: the bookers about a new or cancelled truck, whoever asked once it’s booked, never whoever did it', () => {
  const t = { requestedBy: 'sam' }
  assert.deepEqual([...p.deliveryRecipients_('requested', t, ['kit', 'ann'], 'sam')], ['kit', 'ann'])
  assert.deepEqual([...p.deliveryRecipients_('requested', t, ['kit', 'sam'], 'sam')], ['kit'], 'a booker asking for one isn’t told about it')
  assert.deepEqual([...p.deliveryRecipients_('cancelled', t, ['kit'], 'sam')], ['kit'])
  assert.deepEqual([...p.deliveryRecipients_('booked', t, ['kit'], 'kit')], ['sam'])
  assert.deepEqual([...p.deliveryRecipients_('booked', t, ['kit'], 'sam')], [], 'booked it themself')
  assert.deepEqual([...p.deliveryRecipients_('done', t, ['kit'], 'kit')], [])
})

test('the words', () => {
  const t = { kind: 'deliver', customer: 'Grace Hospital', booking: { day: '2026-12-14', time: '9 am', company: 'Mainfreight' } }
  const c = { kind: 'collect', customer: '', deliverTo: 'Waikato Hospital\nDock B' }
  assert.deepEqual({ ...p.deliveryMessage_('requested', [{ t, day: '2026-12-14' }, { t: c, day: '2027-01-29' }], 'Sam') }, {
    title: 'Sam asked for 2 delivery trucks',
    body: 'Delivery to Grace Hospital, Mon 14-Dec; Collection from Waikato Hospital, Fri 29-Jan. Book it in Deliveries.',
  })
  assert.equal(p.deliveryMessage_('requested', [{ t, day: '' }], 'Sam').body, 'Delivery to Grace Hospital, no day yet. Book it in Deliveries.')
  assert.deepEqual({ ...p.deliveryMessage_('booked', [{ t, day: '2026-12-14' }], 'Kit') }, { title: 'Delivery truck booked', body: 'Delivery to Grace Hospital: Mainfreight, Mon 14-Dec, 9 am.' })
  assert.equal(p.deliveryMessage_('cancelled', [{ t: c, day: '2027-01-29' }], 'Sam').body, 'Collection from Waikato Hospital, Fri 29-Jan: no longer needed.')
  assert.equal(p.deliveryMessage_('cancelled', [{ t: { ...t, dateWhenBooked: '2026-12-14' }, day: '2026-12-14' }], 'Sam').body,
    'Delivery to Grace Hospital, Mon 14-Dec: no longer needed. It was booked with Mainfreight: cancel the truck.')
  assert.equal(p.deliveryMessage_('done', [{ t, day: '' }], 'Sam'), null)
  const one = p.deliveryReminder_([{ t: { ...t, __id: 'abc12345' }, day: '2026-12-14', n: 1 }])
  assert.deepEqual({ ...one }, { id: 'abc12345', title: 'Book a delivery truck: tomorrow', body: 'Delivery to Grace Hospital, Mon 14-Dec.' })
  const many = p.deliveryReminder_(Array.from({ length: 7 }, (_, i) => ({ t, day: addDays('2026-12-14', i), n: i })))
  assert.equal(many.title, '7 delivery trucks to book')
  assert.equal(many.id, '')
  assert.ok(many.body.startsWith('Mon 14-Dec: delivery, Grace Hospital; Tue 15-Dec'))
  assert.ok(many.body.endsWith('; and 2 more.'))
})
