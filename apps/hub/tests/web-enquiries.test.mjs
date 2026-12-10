// npm test -w apps/hub — website enquiries: what the public endpoint accepts and
// saves (backend/apps-script/web-enquiries/Code.js, read straight from the file so
// the test checks what's pushed) and what the Enquiries tab does with
// them (enquiries.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { ENQUIRY_TEAMS, STATUSES, isEnquiryTeam, newCount, replyTo, sortEnquiries, statusOf } from '../src/enquiries.js'
import { bySection, monthStart, nzDay, percent, rangeDays, sectionOf, shiftDay, summarise, top, weekStart } from '../src/webstats.js'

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

// ── Sending email: Microsoft 365 (Graph) when configured, Google otherwise ──
// The script is run again in a context with fake Google and Microsoft services, so nothing is sent.
function mailCtx(props = {}, { quota = 100, graph = [202] } = {}) {
  const calls = { fetch: [], mail: [], logs: [] }
  const cache = new Map()
  const replies = [...graph]
  const c = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => { cache.set(k, v) }, remove: (k) => { cache.delete(k) } }) },
    UrlFetchApp: {
      fetch: (url, opts) => {
        calls.fetch.push({ url, opts })
        if (url.includes('login.microsoftonline.com')) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ access_token: 'TOKEN-1' }) }
        const code = replies.length > 1 ? replies.shift() : replies[0]
        return { getResponseCode: () => code, getContentText: () => (code === 202 ? '' : JSON.stringify({ error: { code: 'ErrorAccessDenied', message: 'secret@example.nz was refused' } })) }
      },
    },
    MailApp: { sendEmail: (o) => { calls.mail.push(o) }, getRemainingDailyQuota: () => quota },
    Utilities: { base64EncodeWebSafe: (s) => Buffer.from(typeof s === 'string' ? s : Buffer.from(s)).toString('base64url'), computeDigest: (_a, s) => [...Buffer.from(s)], DigestAlgorithm: { SHA_256: 0 } },
    Logger: { log: (m) => { calls.logs.push(m) } },
    encodeURIComponent,
  })
  vm.runInContext(readFileSync(new URL('../../../backend/apps-script/web-enquiries/Code.js', import.meta.url), 'utf8'), c)
  return { c, calls }
}
const GRAPH = { GRAPH_TENANT_ID: 'tenant-1', GRAPH_CLIENT_ID: 'client-1', GRAPH_CLIENT_SECRET: 'SECRET-VALUE', GRAPH_SENDER: 'sales@cass.co.nz' }
const msg = { to: ['pat@example.nz'], subject: 'Hello', body: 'Body text', replyTo: 'team@cass.co.nz', name: 'Connected Healthcare Systems' }

test('Graph message: plain text, the recipients, Reply-To only when there is one, a copy kept in Sent Items', () => {
  const { c } = mailCtx()
  assert.deepEqual(plain(c.graphMessage_(msg)), {
    message: { subject: 'Hello', body: { contentType: 'Text', content: 'Body text' }, toRecipients: [{ emailAddress: { address: 'pat@example.nz' } }], replyTo: [{ emailAddress: { address: 'team@cass.co.nz' } }] },
    saveToSentItems: true,
  })
  assert.equal('replyTo' in plain(c.graphMessage_({ ...msg, replyTo: '' })).message, false)
})

test('with the four GRAPH_ properties set, email goes out through Microsoft 365 from the shared mailbox, not Google', () => {
  const { c, calls } = mailCtx(GRAPH)
  assert.equal(c.graphReady_(), true)
  assert.equal(c.sendMail_(msg), 'microsoft365')
  assert.equal(calls.mail.length, 0)
  const [token, send] = calls.fetch
  assert.equal(token.url, 'https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token')
  assert.equal(token.opts.payload.grant_type, 'client_credentials')
  assert.equal(token.opts.payload.scope, 'https://graph.microsoft.com/.default')
  assert.equal(send.url, 'https://graph.microsoft.com/v1.0/users/sales%40cass.co.nz/sendMail')
  assert.equal(send.opts.headers.Authorization, 'Bearer TOKEN-1')
})

test('the Graph token is reused: a second email does not sign in again', () => {
  const { c, calls } = mailCtx(GRAPH)
  c.sendMail_(msg); c.sendMail_(msg)
  assert.equal(calls.fetch.filter((f) => f.url.includes('login.microsoftonline.com')).length, 1)
  assert.equal(calls.fetch.filter((f) => f.url.includes('/sendMail')).length, 2)
})

test('a stale cached token (401) is replaced once and the email is sent', () => {
  const { c, calls } = mailCtx(GRAPH, { graph: [401, 202] })
  assert.equal(c.sendMail_(msg), 'microsoft365')
  assert.equal(calls.fetch.filter((f) => f.url.includes('login.microsoftonline.com')).length, 2)
})

test('without all four GRAPH_ properties it falls back to Google as before', () => {
  for (const missing of Object.keys(GRAPH)) {
    const props = { ...GRAPH }; delete props[missing]
    const { c, calls } = mailCtx(props)
    assert.equal(c.sendMail_(msg), 'google', missing)
    assert.equal(calls.fetch.length, 0)
    assert.deepEqual(plain(calls.mail[0]), { to: 'pat@example.nz', subject: 'Hello', body: 'Body text', name: 'Connected Healthcare Systems', replyTo: 'team@cass.co.nz' })
  }
})

test('when Microsoft 365 refuses, it throws with the status and error name only: no address, no secret', () => {
  const { c } = mailCtx(GRAPH, { graph: [403] })
  assert.throws(() => c.sendMail_(msg), (err) => {
    assert.match(err.message, /refused the email \(403 ErrorAccessDenied\)/)
    assert.doesNotMatch(err.message, /secret@example\.nz|SECRET-VALUE|TOKEN-1/)
    return true
  })
})

test('the automatic reply goes through Microsoft 365 when set, and Google\'s daily allowance does not stop it', () => {
  const { c, calls } = mailCtx({ ...GRAPH, AUTO_REPLY_REPLY_TO: 'sales@cass.co.nz' }, { quota: 0 })
  c.autoReply_({ name: 'Pat Customer', email: 'pat@example.nz', topic: 'Sales enquiry', message: 'Hello' })
  const send = calls.fetch.find((f) => f.url.includes('/sendMail'))
  const body = JSON.parse(send.opts.payload)
  assert.equal(body.message.toRecipients[0].emailAddress.address, 'pat@example.nz')
  assert.equal(body.message.replyTo[0].emailAddress.address, 'sales@cass.co.nz')
  assert.match(body.message.body.content, /^Kia ora Pat,/)
  assert.match(body.message.body.content, /Thank you for getting in touch\.\n/)
  assert.deepEqual(calls.mail, [])
})

test('on the Google route the automatic reply still stops when the daily allowance is nearly used', () => {
  const { c, calls } = mailCtx({}, { quota: 5 })
  c.autoReply_({ name: 'Pat', email: 'pat@example.nz', topic: 'Sales enquiry', message: 'Hello' })
  assert.deepEqual(calls.mail, [])
  assert.ok(calls.logs.some((l) => /allowance/.test(l)))
})

test('the team email carries the customer as Reply-To and goes through the same route', () => {
  const { c, calls } = mailCtx({ ...GRAPH, ENQUIRY_EMAIL_TO: 'a@cass.co.nz, b@cass.co.nz' })
  c.email_({ name: 'Pat', email: 'pat@example.nz', topic: 'Sales enquiry', message: 'Hello', organisation: '', phone: '', product: '', page: '' }, 0)
  const body = JSON.parse(calls.fetch.find((f) => f.url.includes('/sendMail')).opts.payload)
  assert.deepEqual(body.message.toRecipients.map((r) => r.emailAddress.address), ['a@cass.co.nz', 'b@cass.co.nz'])
  assert.equal(body.message.replyTo[0].emailAddress.address, 'pat@example.nz')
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
  assert.deepEqual(plain(c.hit), { kind: 'view', path: '/products/n1/', ref: 'google.com', device: 'mobile', newSession: true, newVisitorToday: true, returning: false, newWeek: false, newMonth: false, event: '', label: '' })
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
  const h = (o) => ({ kind: 'view', path: '/x/', ref: '', device: 'desktop', newSession: false, newVisitorToday: false, returning: false, newWeek: false, newMonth: false, event: '', label: '', ...o })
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
  assert.deepEqual(plain(s.pages), [{ key: '/a/', n: 8 }, { key: '/b/', n: 4 }])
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
