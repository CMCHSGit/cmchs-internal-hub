// npm test -w apps/hub — website enquiries: what the public endpoint accepts and
// saves (backend/apps-script/web-enquiries/Code.js, read straight from the file so
// the test checks what's pushed) and what the Enquiries tab does with
// them (enquiries.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { ENQUIRY_TEAMS, SERVICE_TEAMS, SERVICE_TOPIC, STATUSES, enquiryScope, isEnquiryTeam, isServiceTeam, newCount, replyTo, sortEnquiries, statusOf } from '../src/enquiries.js'
import { PRODUCT_AREAS, bySection, donutSegments, duration, monthStart, nzDay, pageName, percent, productAreas, rangeDays, sectionOf, shiftDay, summarise, top, weekStart } from '../src/webstats.js'

const ctx = vm.createContext({})
vm.runInContext(readFileSync(new URL('../../../backend/apps-script/web-enquiries/Code.js', import.meta.url), 'utf8'), ctx)
const plain = (v) => JSON.parse(JSON.stringify(v))

const good = { name: '  Pat Customer ', organisation: 'Example Hospital', email: ' Pat@Example.NZ ', phone: '021 000 000', topic: 'Sales enquiry', message: 'Hello there', product: 'BeneVision N1', page: '/products/n1.html' }
const b64 = (n) => Buffer.alloc(n, 65).toString('base64')

// ── The endpoint ──────────────────────────────────────────────────────────

test('a good enquiry is cleaned: trimmed, the email lower-cased', () => {
  const c = ctx.cleanEnquiry_(good)
  assert.equal(c.ok, true)
  assert.deepEqual(plain(c.data), { ...good, name: 'Pat Customer', email: 'pat@example.nz', journey: [] })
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
  assert.deepEqual(plain(ctx.cleanEnquiry_({ ...good, website: 'http://spam.example' })), { ok: true, spam: true, reason: 'honeypot' })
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

// ── Website statistics: what the tracker may count, and what the view shows ──

test('a page address is kept without its query or hash, in lower case, and only if it is plain', () => {
  assert.equal(ctx.cleanPath_('/Products/N1/?utm=x#top'), '/products/n1/')
  assert.equal(ctx.cleanPath_('/'), '/')
  for (const bad of ['products/n1', 'http://example.test/', '/a b', '/<script>', '', null, '/' + 'a'.repeat(100)]) assert.equal(ctx.cleanPath_(bad), '', String(bad))
})

test('the visit that ended in an enquiry: valid pages only, at most 15, and nothing if it is not a list', () => {
  const many = Array.from({ length: 20 }, (_, i) => '/p' + i + '/')
  const c = ctx.cleanEnquiry_({ ...good, journey: ['/', '/Products/N1/?x=1', 'http://evil.test', 'nope', ...many] })
  assert.equal(c.data.journey.length, 15)
  assert.deepEqual(plain(c.data.journey.slice(0, 2)), ['/', '/products/n1/'])
  assert.deepEqual(plain(ctx.cleanEnquiry_({ ...good, journey: 'not a list' }).data.journey), [])
  assert.deepEqual(plain(ctx.cleanEnquiry_(good).data.journey), [])
  const f = plain(ctx.enquiryFields_({ ...good, journey: ['/', '/contact/'] }, 0, 1763500000000))
  assert.deepEqual(f.journey, { arrayValue: { values: [{ stringValue: '/' }, { stringValue: '/contact/' }] } })
})

test('a hit: only from our own site, a valid page, a plain referrer and device; clicks need a plain name', () => {
  const view = { t: 'hit', k: 'view', h: 'cmchsgit.github.io', p: '/Products/N1/', r: 'Google.com', d: 'mobile', ns: 1, nv: 1, rv: 0 }
  const c = ctx.cleanHit_(view)
  assert.equal(c.ok, true)
  assert.deepEqual(plain(c.hit), { kind: 'view', path: '/products/n1/', title: '', ref: 'google.com', device: 'mobile', newSession: true, newVisitorToday: true, returning: false, newWeek: false, newMonth: false, event: '', label: '', seconds: 0, first: false })
  assert.deepEqual(plain(ctx.cleanHit_({ ...view, nw: 1, nm: true }).hit.newWeek), true)
  assert.deepEqual(plain(ctx.cleanHit_({ ...view, nw: 1, nm: true }).hit.newMonth), true)
  assert.equal(ctx.cleanHit_({ ...view, h: 'evil.example' }).ok, false)
  assert.equal(ctx.cleanHit_({ ...view, p: 'nope' }).ok, false)
  assert.equal(ctx.cleanHit_([]).ok, false)
  assert.equal(ctx.cleanHit_(null).ok, false)
  assert.equal(ctx.cleanHit_({ ...view, r: 'not a host!', d: 'toaster' }).hit.ref, '')
  assert.equal(ctx.cleanHit_({ ...view, d: 'toaster' }).hit.device, 'desktop')
  const click = ctx.cleanHit_({ ...view, k: 'event', e: 'ask', l: 'BeneVision N1 <x>' })
  assert.equal(click.hit.event, 'ask')
  assert.equal(click.hit.label, 'BeneVision N1 x')
  assert.equal(ctx.cleanHit_({ ...view, k: 'event', e: 'Phone-Tap' }).ok, false)
  assert.equal(ctx.cleanHit_({ ...view, k: 'event' }).ok, false)
  assert.ok(plain(vm.runInContext('STATS_HOSTS', ctx)).includes('chsnz.co.nz'))
})

test('what a hit counts: a view and its page; a new visit also its source and device; a first view of the day, new or returning', () => {
  const h = (o) => ({ kind: 'view', path: '/x/', title: '', ref: '', device: 'desktop', newSession: false, newVisitorToday: false, returning: false, newWeek: false, newMonth: false, event: '', label: '', seconds: 0, first: false, ...o })
  assert.deepEqual(plain(ctx.hitCounters_(h({}))), [['view', 'all'], ['page', '/x/']])
  assert.deepEqual(plain(ctx.hitCounters_(h({ newSession: true, newVisitorToday: true }))), [['view', 'all'], ['page', '/x/'], ['session', 'all'], ['ref', 'direct'], ['dev', 'desktop'], ['visitor', 'new']])
  assert.deepEqual(plain(ctx.hitCounters_(h({ newSession: true, ref: 'google.com', device: 'mobile', newVisitorToday: true, returning: true }))).slice(-3), [['ref', 'google.com'], ['dev', 'mobile'], ['visitor', 'returning']])
  assert.deepEqual(plain(ctx.hitCounters_(h({ newWeek: true, newMonth: true }))), [['view', 'all'], ['page', '/x/'], ['visitorw', 'all'], ['visitorm', 'all']])
  assert.deepEqual(plain(ctx.hitCounters_(h({ kind: 'event', event: 'phone' }))), [['event', 'phone']])
  assert.deepEqual(plain(ctx.hitCounters_(h({ kind: 'event', event: 'ask', label: 'BeneVision N1' }))), [['event', 'ask'], ['evlabel', 'ask: BeneVision N1']])
})

test('the counter writes: one document per day, kind and key; created if missing and added to atomically', () => {
  assert.equal(ctx.idPart_('/a.b c-d_E'), '~2f~a~2e~b~20~c-d_E')
  const base = 'projects/p/databases/(default)/documents/'
  const [w] = plain(ctx.counterWrites_([['page', '/products/n1/']], '2026-12-10', base))
  assert.equal(w.update.name, base + 'webStats/2026-12-10_page_~2f~products~2f~n1~2f~')
  assert.ok(!w.update.name.slice((base + 'webStats/').length).includes('/'))
  assert.deepEqual(w.update.fields, { day: { stringValue: '2026-12-10' }, dim: { stringValue: 'page' }, key: { stringValue: '/products/n1/' } })
  assert.deepEqual(w.updateMask, { fieldPaths: ['day', 'dim', 'key'] })
  assert.deepEqual(w.updateTransforms, [{ fieldPath: 'n', increment: { integerValue: '1' } }])
})

test('days: New Zealand time, and ranges that end today with no gaps', () => {
  assert.equal(nzDay(new Date('2026-12-10T12:30:00Z')), '2026-12-11') // 1:30 am on the 11th in NZ summer time
  assert.equal(shiftDay('2026-03-01', 1), '2026-02-28')
  assert.equal(shiftDay('2026-12-31', -1), '2027-01-01')
  assert.deepEqual(rangeDays(3, '2026-12-10'), ['2026-12-08', '2026-12-09', '2026-12-10'])
})

test('the stats view: totals, a zero-filled daily list, the biggest few, and only the chosen period', () => {
  const rows = [
    { day: '2026-12-09', dim: 'view', key: 'all', n: 10 }, { day: '2026-12-10', dim: 'view', key: 'all', n: 5 },
    { day: '2026-12-09', dim: 'session', key: 'all', n: 4 }, { day: '2026-12-10', dim: 'session', key: 'all', n: 1 },
    { day: '2026-12-09', dim: 'page', key: '/a/', n: 7 }, { day: '2026-12-10', dim: 'page', key: '/a/', n: 1 }, { day: '2026-12-10', dim: 'page', key: '/b/', n: 4 },
    { day: '2026-12-09', dim: 'visitor', key: 'new', n: 3 }, { day: '2026-12-09', dim: 'visitor', key: 'returning', n: 1 },
    { day: '2026-12-10', dim: 'event', key: 'form_sent', n: 1 }, { day: '2026-12-10', dim: 'event', key: 'phone', n: 2 },
    { day: '2026-11-01', dim: 'view', key: 'all', n: 999 }, // outside the period
  ]
  const s = summarise(rows, 3, '2026-12-10')
  assert.deepEqual(plain(s.totals), { views: 15, sessions: 5, newVisitors: 3, returning: 1, formSent: 1, phone: 2 })
  assert.equal(s.conversion, 0.2)
  assert.deepEqual(plain(s.daily), [{ day: '2026-12-08', views: 0, sessions: 0 }, { day: '2026-12-09', views: 10, sessions: 4 }, { day: '2026-12-10', views: 5, sessions: 1 }])
  assert.deepEqual(plain(s.pages), [{ key: '/a/', n: 8, avgSec: null, label: 'A' }, { key: '/b/', n: 4, avgSec: null, label: 'B' }])
  assert.deepEqual(plain(top(rows, 'page', 1)), [{ key: '/a/', n: 8 }])
  assert.equal(summarise([], 7, '2026-12-10').conversion, null)
  assert.equal(percent(1, 4), '25%')
  assert.equal(percent(1, 0), '–')
})

test('sections of the site, and the week and month a day is in', () => {
  assert.equal(sectionOf('/monitoring/benevision-v700/'), 'monitoring')
  assert.equal(sectionOf('/chs-website/monitoring/benevision-v700/'), 'monitoring') // the staging address
  assert.equal(sectionOf('/chs-website/'), 'home')
  assert.equal(sectionOf('/'), 'home')
  assert.equal(sectionOf('/contact.html'), 'contact')
  assert.deepEqual(plain(bySection([{ dim: 'page', key: '/monitoring/a/', n: 2 }, { dim: 'page', key: '/chs-website/monitoring/b/', n: 3 }, { dim: 'page', key: '/support/', n: 1 }, { dim: 'view', key: 'all', n: 99 }])), [{ key: 'monitoring', n: 5 }, { key: 'support', n: 1 }])
  assert.equal(weekStart('2026-12-10'), '2026-12-07') // a Thursday: its Monday
  assert.equal(weekStart('2026-12-07'), '2026-12-07')
  assert.equal(weekStart('2026-12-13'), '2026-12-07') // the Sunday ends the week
  assert.equal(monthStart('2026-12-10'), '2026-12-01')
})

test('unique visitors today, this week and this month, and the averages', () => {
  const rows = [
    { day: '2026-12-06', dim: 'visitorw', key: 'all', n: 50 }, // last week: not this week
    { day: '2026-12-07', dim: 'visitorw', key: 'all', n: 4 }, { day: '2026-12-09', dim: 'visitorw', key: 'all', n: 1 },
    { day: '2026-11-30', dim: 'visitorm', key: 'all', n: 50 }, // last month
    { day: '2026-12-02', dim: 'visitorm', key: 'all', n: 6 }, { day: '2026-12-09', dim: 'visitorm', key: 'all', n: 2 },
    { day: '2026-12-10', dim: 'visitor', key: 'new', n: 2 }, { day: '2026-12-10', dim: 'visitor', key: 'returning', n: 1 },
    { day: '2026-12-09', dim: 'visitor', key: 'new', n: 9 }, // yesterday's, not today
    { day: '2026-12-10', dim: 'view', key: 'all', n: 12 }, { day: '2026-12-10', dim: 'session', key: 'all', n: 4 },
  ]
  const s = summarise(rows, 7, '2026-12-10')
  assert.deepEqual(plain(s.unique), { today: 3, week: 5, month: 8 })
  assert.equal(s.perVisit, 3) // 12 views in 4 visits
  assert.equal(s.perVisitor, 12 / 12) // 12 views over 12 daily visitors (2 + 1 today, 9 yesterday)
  const none = summarise([], 7, '2026-12-10')
  assert.equal(none.perVisit, null)
  assert.equal(none.perVisitor, null)
  assert.deepEqual(plain(none.unique), { today: 0, week: 0, month: 0 })
})

test('time on a page: seconds from 1 to 300 only, counted once per page view, added to the page\'s total', () => {
  const t = { t: 'hit', k: 'time', h: 'cmchsgit.github.io', p: '/Monitoring/', s: 42, f: 1 }
  const c = ctx.cleanHit_(t)
  assert.equal(c.ok, true)
  assert.equal(c.hit.kind, 'time')
  assert.equal(c.hit.seconds, 42)
  assert.equal(c.hit.first, true)
  assert.deepEqual(plain(ctx.hitCounters_(c.hit)), [['dwell', '/monitoring/', 42], ['dwelln', '/monitoring/', 1]])
  // a later report for the same page view adds seconds but not another view
  assert.deepEqual(plain(ctx.hitCounters_(ctx.cleanHit_({ ...t, f: 0, s: 8 }).hit)), [['dwell', '/monitoring/', 8]])
  for (const bad of [0, -3, 301, 'abc', null, undefined]) assert.equal(ctx.cleanHit_({ ...t, s: bad }).ok, false, String(bad))
  assert.equal(ctx.cleanHit_({ ...t, s: 42.9 }).hit.seconds, 42)
  assert.equal(ctx.cleanHit_({ ...t, h: 'evil.example' }).ok, false)
  // the write adds the seconds, not one
  const [w] = plain(ctx.counterWrites_([['dwell', '/monitoring/', 42]], '2026-12-10', 'projects/p/databases/(default)/documents/'))
  assert.deepEqual(w.updateTransforms, [{ fieldPath: 'n', increment: { integerValue: '42' } }])
  const [one] = plain(ctx.counterWrites_([['view', 'all']], '2026-12-10', 'projects/p/databases/(default)/documents/'))
  assert.deepEqual(one.updateTransforms, [{ fieldPath: 'n', increment: { integerValue: '1' } }])
})

test('the average time on a page, per page and overall, and how it is written', () => {
  const rows = [
    { day: '2026-12-09', dim: 'page', key: '/a/', n: 4 }, { day: '2026-12-10', dim: 'page', key: '/b/', n: 2 },
    { day: '2026-12-09', dim: 'dwell', key: '/a/', n: 100 }, { day: '2026-12-10', dim: 'dwell', key: '/a/', n: 20 }, { day: '2026-12-10', dim: 'dwell', key: '/b/', n: 30 },
    { day: '2026-12-09', dim: 'dwelln', key: '/a/', n: 3 }, { day: '2026-12-10', dim: 'dwelln', key: '/a/', n: 1 }, { day: '2026-12-10', dim: 'dwelln', key: '/b/', n: 1 },
    { day: '2026-11-01', dim: 'dwell', key: '/a/', n: 9999 }, { day: '2026-11-01', dim: 'dwelln', key: '/a/', n: 1 }, // outside the period
  ]
  const s = summarise(rows, 7, '2026-12-10')
  assert.equal(s.pages.find(p => p.key === '/a/').avgSec, 30) // 120 s over 4 views
  assert.equal(s.pages.find(p => p.key === '/b/').avgSec, 30)
  assert.equal(s.timePerPage, 30) // 150 s over 5 views
  assert.equal(summarise([], 7, '2026-12-10').timePerPage, null)
  assert.equal(duration(45), '45s')
  assert.equal(duration(125), '2m 05s')
  assert.equal(duration(60), '1m 00s')
  assert.equal(duration(null), '–')
})

test('page titles: kept with the page counter, shown instead of the address, with a tidy fallback', () => {
  const view = { t: 'hit', k: 'view', h: 'cmchsgit.github.io', p: '/monitoring/benevision-v700/', ti: '  BeneVision V700\u0007 ' }
  const c = ctx.cleanHit_(view)
  assert.equal(c.hit.title, 'BeneVision V700') // control characters out, trimmed
  assert.equal(ctx.cleanHit_({ ...view, ti: 'x'.repeat(300) }).hit.title.length, 100)
  assert.equal(ctx.cleanHit_({ ...view, ti: undefined }).hit.title, '')
  assert.deepEqual(plain(ctx.hitCounters_(c.hit)).slice(0, 2), [['view', 'all'], ['page', '/monitoring/benevision-v700/', 1, 'BeneVision V700']])
  const base = 'projects/p/databases/(default)/documents/'
  const [withTitle] = plain(ctx.counterWrites_([['page', '/a/', 1, 'Page A']], '2026-12-10', base))
  assert.deepEqual(withTitle.update.fields.title, { stringValue: 'Page A' })
  assert.deepEqual(withTitle.updateMask.fieldPaths, ['day', 'dim', 'key', 'title'])
  const [noTitle] = plain(ctx.counterWrites_([['page', '/a/']], '2026-12-10', base))
  assert.equal(noTitle.update.fields.title, undefined)
  assert.deepEqual(noTitle.updateMask.fieldPaths, ['day', 'dim', 'key'])
  // the hub: the latest reported title wins; with none, the address is tidied
  const rows = [
    { day: '2026-12-08', dim: 'page', key: '/a/', n: 1, title: 'Old title' }, { day: '2026-12-10', dim: 'page', key: '/a/', n: 2, title: 'New title' },
    { day: '2026-12-09', dim: 'page', key: '/chs-website/monitoring/benevision-vmax/', n: 1 },
  ]
  const pages = plain(summarise(rows, 7, '2026-12-10').pages)
  assert.equal(pages.find(p => p.key === '/a/').label, 'New title')
  assert.equal(pages.find(p => p.key.includes('vmax')).label, 'Benevision vmax')
  assert.equal(pageName('/chs-website/'), 'Home')
  assert.equal(pageName('/'), 'Home')
  assert.equal(pageName('/support/index.html'), 'Support')
  assert.equal(pageName('/contact.html'), 'Contact')
  assert.equal(pageName('/x/', 'Given title'), 'Given title')
})

test('the product pie: fixed colours per area, the three left over grouped, other sections left out', () => {
  const sections = [
    { key: 'home', n: 50 }, { key: 'contact', n: 20 }, // not products: not in the pie
    { key: 'vocera', n: 8 }, { key: 'monitoring', n: 30 }, { key: 'surgical', n: 4 },
    { key: 'radiology', n: 3 }, { key: 'pendants', n: 2 }, // grouped as 'other-products'
  ]
  const p = plain(productAreas(sections))
  assert.deepEqual(p.slices.map(s => [s.key, s.slot, s.n]), [['monitoring', 0, 30], ['surgical', 6, 4], ['vocera', 7, 8], ['other-products', -1, 5]])
  assert.deepEqual(p.slices[3].parts, ['radiology', 'pendants'])
  assert.equal(p.total, 47)
  // an area's colour follows the area, never its rank: the same slot whatever else is there
  const alone = plain(productAreas([{ key: 'surgical', n: 9 }]))
  assert.equal(alone.slices[0].slot, p.slices.find(s => s.key === 'surgical').slot)
  assert.equal(alone.slices[0].slot, PRODUCT_AREAS.indexOf('surgical'))
  assert.deepEqual(plain(productAreas([{ key: 'home', n: 5 }])), { slices: [], total: 0 })
  assert.deepEqual(plain(productAreas([])), { slices: [], total: 0 })
  // it comes through summarise, from the page counters in range only
  const rows = [
    { day: '2026-12-10', dim: 'page', key: '/chs-website/monitoring/benevision-n1/', n: 3 },
    { day: '2026-12-10', dim: 'page', key: '/vocera/badge/', n: 1 },
    { day: '2026-10-01', dim: 'page', key: '/anaesthesia/a9/', n: 9 }, // outside the 7 days
  ]
  assert.deepEqual(plain(summarise(rows, 7, '2026-12-10').products.slices.map(s => [s.key, s.n])), [['monitoring', 3], ['vocera', 1]])
})

test('the ring: slices add up to the whole circle, each shortened by a gap, a lone slice has none', () => {
  const C = 100
  const segs = plain(donutSegments([{ key: 'a', n: 1 }, { key: 'b', n: 3 }], C, 2))
  assert.deepEqual(segs.map(s => [s.key, s.share]), [['a', 0.25], ['b', 0.75]])
  assert.deepEqual(segs.map(s => s.len), [23, 73]) // 25 - 2 and 75 - 2
  assert.deepEqual(segs.map(s => s.offset), [0, -25]) // each starts where the last ended
  assert.equal(segs.reduce((a, s) => a + s.share, 0), 1)
  assert.deepEqual(plain(donutSegments([{ key: 'a', n: 7 }], C, 2)).map(s => s.len), [100])
  assert.ok(donutSegments([{ key: 'a', n: 1 }, { key: 'b', n: 10000 }], C, 2)[0].len > 0) // a sliver still shows
  assert.deepEqual(donutSegments([], C), [])
  assert.deepEqual(donutSegments([{ key: 'a', n: 0 }], C), [])
})

// ── Spam, alerts, Engineers ───────────────────────────────────────────────

test('spam: a form sent in seconds is asked to be sent again, links in a name are dropped, a few in a message are fine', () => {
  assert.equal(ctx.cleanEnquiry_({ ...good, website: 'http://spam.example' }).spam, true)
  assert.equal(ctx.cleanEnquiry_({ ...good, website: 'x' }).reason, 'honeypot')
  // how long the form was open (the website says); a person needs more than a few seconds
  const quick = ctx.cleanEnquiry_({ ...good, took: 1 })
  assert.equal(quick.ok, false)
  assert.match(quick.error, /send it again/i)
  assert.equal(ctx.cleanEnquiry_({ ...good, took: 2 }).ok, false)
  assert.equal(ctx.cleanEnquiry_({ ...good, took: 3 }).ok, true)
  assert.equal(ctx.cleanEnquiry_({ ...good, took: 240 }).ok, true)
  assert.equal(ctx.cleanEnquiry_({ ...good, took: undefined }).ok, true) // an older page: not checked
  assert.equal(ctx.cleanEnquiry_({ ...good, took: 'soon' }).ok, true) // not a number: not checked
  // links
  assert.equal(ctx.linkCount_('see http://a.test and https://b.test and www.c.test'), 3)
  assert.equal(ctx.linkCount_('no links here'), 0)
  assert.equal(ctx.cleanEnquiry_({ ...good, name: 'Buy at www.cheap.test' }).spam, true)
  assert.equal(ctx.cleanEnquiry_({ ...good, organisation: 'https://x.test' }).spam, true)
  assert.equal(ctx.cleanEnquiry_({ ...good, message: 'a http://1.test b http://2.test c http://3.test' }).ok, true)
  const many = ctx.cleanEnquiry_({ ...good, message: 'http://1.test http://2.test http://3.test http://4.test' })
  assert.equal(many.ok, false)
  assert.match(many.error, /links/i)
})

test('Engineers hear about service requests only, and admins hear about problems', () => {
  const users = [
    { team: 'Sales', role: 'user', tokens: ['s'] },
    { team: 'Engineers', role: 'user', tokens: ['e1', 'e2'] },
    { team: 'Engineers', role: 'user', pending: true, tokens: ['ep'] },
    { team: 'Engineers', role: 'admin', tokens: ['ea'] },
    { team: 'Application', role: 'user', tokens: ['x'] },
  ]
  assert.deepEqual(plain(ctx.enquiryTokens_(users, 'Service request')), ['s', 'e1', 'e2', 'ea'])
  assert.deepEqual(plain(ctx.enquiryTokens_(users, 'Sales enquiry')), ['s', 'ea']) // an Engineer admin still hears everything
  assert.deepEqual(plain(ctx.enquiryTokens_(users)), ['s', 'ea'])
  assert.deepEqual(plain(ctx.adminTokens_(users)), ['ea'])
  // one list for the script, the hub and the rules
  assert.deepEqual(plain(vm.runInContext('SERVICE_TEAMS', ctx)), SERVICE_TEAMS)
  assert.equal(vm.runInContext('SERVICE_TOPIC', ctx), SERVICE_TOPIC)
  const rules = readFileSync(new URL('../../../rules/firestore.rules', import.meta.url), 'utf8')
  assert.match(rules, /get\('team', ''\) == 'Engineers'/)
  assert.match(rules, /topic == 'Service request'/)
})

test('who sees what in the hub: everyone, only the service requests, or nothing', () => {
  assert.equal(enquiryScope({ role: 'user', team: 'Sales' }), 'all')
  assert.equal(enquiryScope({ role: 'user', team: 'Management' }), 'all')
  assert.equal(enquiryScope({ role: 'admin', team: 'Engineers' }), 'all') // an admin sees everything, wherever they sit
  assert.equal(enquiryScope({ role: 'user', team: 'Engineers' }), 'service')
  assert.equal(enquiryScope({ role: 'user', team: 'Application' }), null)
  assert.equal(enquiryScope({ role: 'user' }), null)
  assert.equal(enquiryScope(null), null)
  assert.equal(isServiceTeam({ team: 'Engineers' }), true)
  assert.equal(isServiceTeam({ team: 'Sales' }), false)
})

test('service requests are also emailed to SERVICE_EMAIL_TO; problems to ENQUIRY_ALERT_TO, else the enquiry addresses', () => {
  const props = { ENQUIRY_EMAIL_TO: 'sales@example.nz', SERVICE_EMAIL_TO: 'service@example.nz, sales@example.nz' }
  vm.runInContext('var PropertiesService = { getScriptProperties: function() { return { getProperty: function(k) { return globalThis.__props[k] || null; } }; } };', ctx)
  ctx.__props = props
  assert.deepEqual(plain(ctx.recipientsFor_('Sales enquiry')), ['sales@example.nz'])
  assert.deepEqual(plain(ctx.recipientsFor_('Service request')), ['sales@example.nz', 'service@example.nz'])
  assert.deepEqual(plain(ctx.alertRecipients_()), ['sales@example.nz'])
  ctx.__props = { ...props, ENQUIRY_ALERT_TO: 'it@example.nz' }
  assert.deepEqual(plain(ctx.alertRecipients_()), ['it@example.nz'])
  ctx.__props = {}
  assert.deepEqual(plain(ctx.recipientsFor_('Service request')), [])
  assert.deepEqual(plain(ctx.alertRecipients_()), [])
})

test('the daily check: what counts as a problem, and what is only worth a mention', () => {
  const H = 3600000
  const base = { nowMs: Date.UTC(2026, 11, 10, 18, 30), weekday: 4, quotaLeft: 90, emailTo: 2, tokenOk: true, firestoreOk: true, error: '', unpicked: [], newestMs: Date.UTC(2026, 11, 9) }
  const ok = plain(ctx.healthReport_(base))
  assert.deepEqual(ok, { problems: [], notes: [] })
  // the key stopped working, or the database can't be read
  const noKey = plain(ctx.healthReport_({ ...base, tokenOk: false, error: 'token exchange failed (401)' }))
  assert.equal(noKey.problems.length, 1)
  assert.match(noKey.problems[0], /sign in to Firebase.*401/)
  assert.match(plain(ctx.healthReport_({ ...base, firestoreOk: false, error: 'refused (403)' })).problems[0], /read the hub database.*403/)
  // the mail allowance
  assert.match(plain(ctx.healthReport_({ ...base, quotaLeft: 12 })).problems[0], /Only 12 emails/)
  assert.equal(plain(ctx.healthReport_({ ...base, quotaLeft: 30 })).problems.length, 0)
  // enquiries nobody has taken: over a working day is a problem, with the topics and no names
  const waiting = (hoursAgo, topic = 'Sales enquiry') => ({ topic, createdMs: base.nowMs - hoursAgo * H })
  assert.equal(plain(ctx.healthReport_({ ...base, unpicked: [waiting(5), waiting(23)] })).problems.length, 0)
  const late = plain(ctx.healthReport_({ ...base, unpicked: [waiting(5), waiting(26), waiting(60, 'Service request'), waiting(70)] }))
  assert.equal(late.problems.length, 1)
  assert.match(late.problems[0], /3 website enquiries have not been taken/)
  assert.match(late.problems[0], /oldest is 2 days/)
  assert.match(late.problems[0], /Sales enquiry x2, Service request/)
  assert.match(plain(ctx.healthReport_({ ...base, unpicked: [waiting(30)] })).problems[0], /1 website enquiry has not been taken/)
  // the weekend is allowed for: nothing is chased on a Saturday or Sunday, and on a Monday only what is over three days old
  assert.equal(plain(ctx.healthReport_({ ...base, weekday: 6, unpicked: [waiting(90)] })).problems.length, 0)
  assert.equal(plain(ctx.healthReport_({ ...base, weekday: 7, unpicked: [waiting(90)] })).problems.length, 0)
  assert.equal(plain(ctx.healthReport_({ ...base, weekday: 1, unpicked: [waiting(60)] })).problems.length, 0)
  assert.equal(plain(ctx.healthReport_({ ...base, weekday: 1, unpicked: [waiting(80)] })).problems.length, 1)
  // worth a mention, not an alert
  const quiet = plain(ctx.healthReport_({ ...base, emailTo: 0, newestMs: base.nowMs - 20 * 24 * H }))
  assert.equal(quiet.problems.length, 0)
  assert.equal(quiet.notes.length, 2)
  assert.match(quiet.notes[0], /ENQUIRY_EMAIL_TO/)
  assert.match(quiet.notes[1], /No enquiry has arrived for 20 days/)
  assert.equal(plain(ctx.healthReport_({ ...base, newestMs: 0 })).notes.length, 0) // none ever: nothing to say
})

test('the daily check reads the enquiries back from Firestore, and says ages in plain words', () => {
  const rows = [
    { document: { fields: { topic: { stringValue: 'Service request' }, createdAt: { timestampValue: '2026-12-10T01:00:00Z' } } } },
    { readTime: '2026-12-10T02:00:00Z' }, // no document: an empty answer
    { document: { fields: {} } },
  ]
  assert.deepEqual(plain(ctx.queryDocs_(rows)), [{ topic: 'Service request', createdMs: Date.UTC(2026, 11, 10, 1) }, { topic: '', createdMs: 0 }])
  assert.deepEqual(plain(ctx.queryDocs_(undefined)), [])
  assert.equal(ctx.ageText_(3600000), '1 hour')
  assert.equal(ctx.ageText_(5 * 3600000), '5 hours')
  assert.equal(ctx.ageText_(47 * 3600000), '47 hours')
  assert.equal(ctx.ageText_(72 * 3600000), '3 days')
  assert.equal(ctx.topicsText_([{ topic: 'A' }, { topic: 'B' }, { topic: 'A' }, {}]), 'A x2, B, Other')
})

test('an alert says what is wrong and where to look, and never carries a name or a message', () => {
  const body = ctx.alertBody_(['The website form could not save an enquiry in the hub (refused).'])
  assert.match(body, /^Hello,/)
  assert.match(body, /- The website form could not save/)
  assert.match(body, /internal\.chsnz\.co\.nz/)
  assert.equal(ctx.shortError_(new Error('a\n  long   error')), 'a long error')
  assert.equal(ctx.shortError_('x'.repeat(500)).length, 160)
})
