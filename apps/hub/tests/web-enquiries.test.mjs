// npm test -w apps/hub — website enquiries: what the public endpoint accepts and
// saves (backend/apps-script/web-enquiries/Code.js, read straight from the file so
// the test checks what's pushed) and what the Enquiries tab does with
// them (enquiries.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { ENQUIRY_TEAMS, STATUSES, isEnquiryTeam, newCount, replyTo, sortEnquiries, statusOf } from '../src/enquiries.js'

const ctx = vm.createContext({})
vm.runInContext(readFileSync(new URL('../../../backend/apps-script/web-enquiries/Code.js', import.meta.url), 'utf8'), ctx)
const plain = (v) => JSON.parse(JSON.stringify(v))

const good = { name: '  Pat Customer ', organisation: 'Example Hospital', email: ' Pat@Example.NZ ', phone: '021 000 000', topic: 'Sales enquiry', message: 'Hello there', product: 'BeneVision N1', page: '/products/n1.html' }
const b64 = (n) => Buffer.alloc(n, 65).toString('base64')

// ── The endpoint ──────────────────────────────────────────────────────────

test('a good enquiry is cleaned: trimmed, the email lower-cased', () => {
  const c = ctx.cleanEnquiry_(good)
  assert.equal(c.ok, true)
  assert.deepEqual(plain(c.data), { ...good, name: 'Pat Customer', email: 'pat@example.nz' })
  assert.deepEqual(plain(c.files), [])
})

test('what is refused, with a reason the visitor can act on', () => {
  assert.match(ctx.cleanEnquiry_({ ...good, name: '   ' }).error, /name/i)
  assert.match(ctx.cleanEnquiry_({ ...good, email: 'not an email' }).error, /email/i)
  assert.match(ctx.cleanEnquiry_({ ...good, topic: 'Free money' }).error, /about/i)
  assert.equal(ctx.cleanEnquiry_(null).ok, false)
  assert.equal(ctx.cleanEnquiry_([]).ok, false)
  assert.equal(ctx.cleanEnquiry_('text').ok, false)
})

test('every topic the form offers is accepted', () => {
  for (const topic of ['Sales enquiry', 'Product enquiry', 'Demonstration', 'Education booking', 'Service request', 'Something else']) {
    assert.equal(ctx.cleanEnquiry_({ ...good, topic }).ok, true, topic)
  }
})

test('fields are cut to their own limits and control characters dropped', () => {
  const c = ctx.cleanEnquiry_({ ...good, message: 'a\u0000b\u0007c' + 'x'.repeat(6000), name: 'N'.repeat(500) })
  assert.equal(c.data.message.length, 5000)
  assert.ok(c.data.message.startsWith('abc'))
  assert.equal(c.data.name.length, 120)
  assert.equal(ctx.cleanEnquiry_({ ...good, message: 'line one\nline two' }).data.message, 'line one\nline two')
})

test('the honeypot: a filled hidden field is treated as spam and nothing is saved', () => {
  assert.deepEqual(plain(ctx.cleanEnquiry_({ ...good, website: 'http://spam.example' })), { ok: true, spam: true })
})

test('attachments: split into parts, sized, and limited', () => {
  const one = ctx.cleanEnquiry_({ ...good, files: [{ name: 'quote.PDF', type: 'application/pdf', data: b64(1000) }] })
  assert.equal(one.ok, true)
  assert.equal(one.files.length, 1)
  assert.equal(one.files[0].bytes, 1000)
  assert.equal(one.files[0].parts.length, 1)
  // 5 MB is under ten 700,000-character parts
  const big = ctx.cleanEnquiry_({ ...good, files: [{ name: 'scan.png', type: 'image/png', data: b64(5 * 1024 * 1024) }] })
  assert.equal(big.ok, true)
  assert.ok(big.files[0].parts.length > 1 && big.files[0].parts.length <= 10)
  assert.equal(big.files[0].parts.join('').length, b64(5 * 1024 * 1024).length)
})

test('attachments over the limits, of other types or unreadable are refused', () => {
  const f = (name, n) => ({ name, type: '', data: b64(n) })
  assert.match(ctx.cleanEnquiry_({ ...good, files: [f('big.pdf', 5 * 1024 * 1024 + 10)] }).error, /5 MB/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: [f('a.pdf', 4 * 1024 * 1024), f('b.pdf', 4 * 1024 * 1024), f('c.pdf', 4 * 1024 * 1024)] }).error, /10 MB/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: Array.from({ length: 6 }, (_, i) => f(`f${i}.pdf`, 10)) }).error, /no more than 5/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: [f('run.exe', 10)] }).error, /not a supported/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: [f('page.html', 10)] }).error, /not a supported/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: [{ name: 'a.pdf', data: '***not base64***' }] }).error, /could not be read/)
  assert.match(ctx.cleanEnquiry_({ ...good, files: [{ name: 'a.pdf', data: '' }] }).error, /could not be read/)
})

test('the saved fields: status new, no note yet, the attachment count and the time', () => {
  const f = plain(ctx.enquiryFields_({ ...good, name: 'Pat Customer', email: 'pat@example.nz' }, 2, 1763500000000))
  assert.deepEqual(f.status, { stringValue: 'new' })
  assert.deepEqual(f.note, { stringValue: '' })
  assert.deepEqual(f.fileCount, { integerValue: '2' })
  assert.deepEqual(f.email, { stringValue: 'pat@example.nz' })
  assert.deepEqual(f.createdAt, { timestampValue: new Date(1763500000000).toISOString() })
})

test('the push goes to Sales, Management and admins with a phone, once each, and never says what the message was', () => {
  const users = [
    { team: 'Sales', role: 'user', tokens: ['a', 'b'] },
    { team: 'Management', role: 'user', tokens: ['b', 'c'] },
    { team: 'Engineers', role: 'admin', tokens: ['d'] },
    { team: 'Engineers', role: 'user', tokens: ['e'] },
    { team: 'Sales', role: 'user', pending: true, tokens: ['f'] },
    { team: 'Sales', role: 'user' },
  ]
  assert.deepEqual(plain(ctx.enquiryTokens_(users)), ['a', 'b', 'c', 'd'])
  const t = ctx.pushText_({ name: 'Pat Customer', topic: 'Demonstration', message: 'my private details' })
  assert.deepEqual(plain(t), { title: 'New website enquiry', body: 'Demonstration from Pat' })
})

test('the teams the endpoint pushes are the teams the hub lets in', () => {
  assert.deepEqual(plain(vm.runInContext('ENQUIRY_TEAMS', ctx)), ENQUIRY_TEAMS)
  assert.match(readFileSync(new URL('../../../rules/firestore.rules', import.meta.url), 'utf8'), /get\('team', ''\) in \['Sales', 'Management'\]/)
})

// ── The Manage tab ────────────────────────────────────────────────────────

test('who sees the tab: Sales, Management and admins', () => {
  assert.equal(isEnquiryTeam({ role: 'user', team: 'Sales' }), true)
  assert.equal(isEnquiryTeam({ role: 'user', team: 'Management' }), true)
  assert.equal(isEnquiryTeam({ role: 'admin', team: 'Engineers' }), true)
  assert.equal(isEnquiryTeam({ role: 'user', team: 'Engineers' }), false)
  assert.equal(isEnquiryTeam({ role: 'user' }), false)
  assert.equal(isEnquiryTeam(null), false)
})

test('new ones first, then being handled, then done; newest first within each', () => {
  const list = [
    { id: 'd1', status: 'done', createdMs: 9 },
    { id: 'n1', status: 'new', createdMs: 1 },
    { id: 'p1', status: 'picked', createdMs: 5 },
    { id: 'n2', status: 'new', createdMs: 3 },
  ]
  assert.deepEqual(sortEnquiries(list).map(e => e.id), ['n2', 'n1', 'p1', 'd1'])
  assert.equal(newCount(list), 2)
  assert.equal(newCount([{ createdMs: 1 }]), 1) // no status counts as new
})

test('statuses match the rules, and an unknown one reads as new', () => {
  assert.deepEqual(STATUSES.map(s => s.id), ['new', 'picked', 'done'])
  assert.equal(statusOf('nonsense').id, 'new')
  assert.match(readFileSync(new URL('../../../rules/firestore.rules', import.meta.url), 'utf8'), /data\.status in \['new', 'picked', 'done'\]/)
})

test('a reply line for the customer', () => {
  assert.equal(replyTo({ name: 'Pat Customer', email: 'pat@example.nz' }), 'Pat Customer <pat@example.nz>')
})

// ── The email ─────────────────────────────────────────────────────────────

test('who is emailed: the valid addresses from the property, once each; nothing set means no email', () => {
  assert.deepEqual(plain(ctx.recipients_('Sales@Example.nz, ops@example.nz; sales@example.nz  not-an-address')), ['sales@example.nz', 'ops@example.nz'])
  assert.deepEqual(plain(ctx.recipients_('')), [])
  assert.deepEqual(plain(ctx.recipients_(null)), [])
})

test('the email: the details and a link to the hub, attachments only counted, a subject on one line', () => {
  const m = ctx.emailMessage_({ name: 'Pat\nCustomer', organisation: 'Example Hospital', email: 'pat@example.nz', phone: '021 000 000', topic: 'Demonstration', message: 'Could we see it?\nThanks', product: 'BeneVision N1' }, 2)
  assert.equal(m.subject, 'Website enquiry: Demonstration from Pat Customer')
  for (const part of ['Topic: Demonstration', 'Organisation: Example Hospital', 'Email: pat@example.nz', 'Phone: 021 000 000', 'Product: BeneVision N1', 'Could we see it?\nThanks', 'Attachments: 2', 'https://internal.chsnz.co.nz/#/enquiries']) {
    assert.ok(m.body.includes(part), part)
  }
  const bare = ctx.emailMessage_({ name: 'Pat', email: 'pat@example.nz', topic: 'Sales enquiry', message: 'Hi' }, 0)
  assert.ok(!/Organisation:|Phone:|Product:|Attachments:/.test(bare.body))
})

test('the greeting uses a first name only when it is plain letters; a link or sentence in the name field is never repeated', () => {
  assert.equal(ctx.firstName_('Pat Customer'), 'Pat')
  assert.equal(ctx.firstName_("  Siobhán O'Brien-Smith "), 'Siobhán')
  assert.equal(ctx.firstName_("D'Arcy"), "D'Arcy")
  assert.equal(ctx.firstName_('http://example.test/win-a-prize now'), '')
  assert.equal(ctx.firstName_('www.example.test'), '')
  assert.equal(ctx.firstName_('Pat123'), '')
  assert.equal(ctx.firstName_(''), '')
  assert.equal(ctx.firstName_(null), '')
  assert.equal(ctx.firstName_('A'.repeat(41)), '')
})

test('the automatic reply: fixed wording, within 1 working day, the topic and a safe first name, nothing else they typed', () => {
  const m = ctx.autoReplyMessage_({ name: 'Pat Customer', email: 'pat@example.nz', topic: 'Product enquiry', message: 'SECRET-WORDS and http://example.test', organisation: 'Example Hospital', phone: '021 000 000' })
  assert.equal(m.subject, 'We have received your message')
  for (const part of ['Kia ora Pat,', 'aim to reply within 1 working day', 'Your enquiry: Product enquiry', '0800 424 797', 'automatic reply']) {
    assert.ok(m.body.includes(part), part)
  }
  assert.ok(!/SECRET-WORDS|example\.test|Example Hospital|021 000 000|pat@example\.nz/.test(m.body))
  assert.ok(m.body.includes('Connected Healthcare Systems') && !m.body.includes('Cass Medical'))
  const anon = ctx.autoReplyMessage_({ name: 'http://example.test', email: 'x@example.nz', topic: 'Something else', message: 'Hi' })
  assert.ok(anon.body.startsWith('Kia ora,\n'))
  assert.ok(!anon.body.includes('example.test'))
})
