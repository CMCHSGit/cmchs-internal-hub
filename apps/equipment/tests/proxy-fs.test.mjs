// npm test -w apps/equipment — the proxy's side of step 5's cutover: which Firestore place each old
// database path is, and the value conversions (read straight out of backend/apps-script/proxy/Code.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../../../backend/apps-script/proxy/Code.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const grab = (name) => { const i = code.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return code.slice(i, code.indexOf('\n}\n', i) + 3) }
const ctx = vm.createContext({})
vm.runInContext(['trackerFsPlace_', 'trackerMarkerId_', 'fsUnpack_', 'fsValue_'].map(grab).join('\n'), ctx)

test('old database paths map to their Firestore places', () => {
  const p = (path) => JSON.parse(JSON.stringify(ctx.trackerFsPlace_(path)))
  assert.deepEqual(p('/data/equipment.json'), { kind: 'equipment' })
  assert.deepEqual(p('/upcomingLoans.json'), { kind: 'bookings' })
  assert.deepEqual(p('/loanDocs/' + encodeURIComponent('loandoc_Hutt%7C%7C%7C2026-10-30') + '.json'), { kind: 'form', key: 'loandoc_Hutt%7C%7C%7C2026-10-30' })
  assert.deepEqual(p('/loanDocs/batch_1/simproJobId.json'), { kind: 'jobId', key: 'batch_1' })
  assert.deepEqual(p('/simproConfig.json'), { kind: 'simproConfig' })
  assert.deepEqual(p('/returnDueSoonReminders/' + encodeURIComponent('Hutt|||2026-10-30') + '.json'), { kind: 'marker', mark: 'returnDueSoonReminders', key: 'Hutt|||2026-10-30' })
  assert.equal(ctx.trackerMarkerId_('stuckLoanReminders', 'a/b c'), 'stuckLoanReminders__a%2Fb%20c')
})

test('values: arrays in arrays unpacked as fs-shape.js packs them; plain values to REST values', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fsUnpack_({ savedRows: [{ _a: ['A1', 'M'] }, { _a: ['A2'] }], n: 1 }))), { savedRows: [['A1', 'M'], ['A2']], n: 1 })
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fsValue_({ id: 209677, x: null, ok: true, f: 1.5, a: ['s'] }))), { mapValue: { fields: {
    id: { integerValue: '209677' }, x: { nullValue: null }, ok: { booleanValue: true }, f: { doubleValue: 1.5 }, a: { arrayValue: { values: [{ stringValue: 's' }] } } } } })
})

test('the team (step 5A): hub people with a tracker role, signed in only; a role other than service counts as account manager', () => {
  const c = vm.createContext({ fsList_: () => [
    { __id: 'a', displayName: 'Kiri Moana', email: 'kiri@x.nz', trackerRole: 'service' },
    { __id: 'b', displayName: 'Tama Brown', email: 'tama@x.nz', trackerRole: 'am' },
    { __id: 'c', displayName: 'Waiting', email: 'w@x.nz', trackerRole: 'am', pending: true },
    { __id: 'd', displayName: 'No Role', email: 'n@x.nz' },
    { email: 'nameless@x.nz', trackerRole: 'am' },
  ] })
  vm.runInContext('let trackerTeam__ = null;\n' + ['trackerTeam_', 'amEffectiveRole_'].map(grab).join('\n'), c)
  const team = JSON.parse(JSON.stringify(c.trackerTeam_()))
  assert.deepEqual(team, [
    { name: 'Kiri Moana', email: 'kiri@x.nz', role: 'service' },
    { name: 'Tama Brown', email: 'tama@x.nz', role: 'am' },
    { name: 'nameless@x.nz', email: 'nameless@x.nz', role: 'am' },
  ])
  assert.equal(c.amEffectiveRole_(team[0]), 'service')
  assert.equal(c.amEffectiveRole_({ name: 'Peter Lin' }), 'am', 'no hard-coded service names any more')
})

// ── Tile arrivals: a loaned device's Tile shows it back at the office ──────────────────────────
const arrivalCtx = (over = {}) => {
  const log = { pushes: [], markers: [] }
  const c = vm.createContext({
    Logger: { log() {} }, Date, Number, Object, Array, String, isNaN, encodeURIComponent,
    Utilities: { formatDate: () => '10', base64Encode: (s) => Buffer.from(s).toString('base64') },
    TRACKER_URL: 'https://demo.chsnz.co.nz/',
    today: () => '2026-12-02',
    loanReturnToken_: (loanTo, end) => Buffer.from(encodeURIComponent(loanTo + '|||' + end)).toString('base64').replace(/=/g, ''),
    amEffectiveRole_: (a) => (a.role === 'service' ? 'service' : 'am'),
    amFor_: (ams, name) => ams.find((a) => a.name === name) || null,
    trackerTeam_: () => [{ name: 'Tama Brown', email: 'tama@x.nz', role: 'am' }, { name: 'Kiri Moana', email: 'kiri@x.nz', role: 'service' }],
    sendPushToPerson_: (p, title, body, url) => { if (over.pushFails) throw new Error('boom'); log.pushes.push({ to: p.name, title, body, url }) },
    putFirebaseJson: (path) => log.markers.push(path),
    fetchFirebaseJson: (path) => {
      if (path === '/tileLocations.json') return over.tiles
      if (path === '/data/equipment.json') return over.equipment
      if (path.startsWith('/loanDocs/')) return { accountManager: 'Tama Brown' }
      if (path.startsWith('/tileArrivalNotices/')) return (over.noticed || []).some((k) => path.includes(encodeURIComponent(k))) ? { sentAt: 'x' } : null
      return null
    },
  })
  vm.runInContext('const TILE_ARRIVAL_MAX_AGE_MS = 12 * 60 * 60 * 1000, TILE_ARRIVAL_FROM_HOUR = 7, TILE_ARRIVAL_TO_HOUR = 19;\n'
    + ['tileArrivals_', 'tileArrivalGroups_', 'tileArrivalMessage_', 'tileArrivalMarkerPath_', 'sendTileArrivalNoticesRun_'].map(grab).join('\n'), c)
  return { c, log }
}
const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
const out = (no, tile, extra = {}) => ({ CHSAssetNo: no, Model: 'A9', TileNo: tile, OnLoanTo: 'Hutt Hospital', LoanStartDate: '2026-11-20', LoanEndDate: '2026-12-10', BatchID: 'b1', Returned: 'No', ...extra })

test('tile arrivals: only recent arrivals at the office count; the old database may hand tiles back as an array', () => {
  const { c } = arrivalCtx()
  const tiles = [null, { atOffice: true, arrivedAt: hoursAgo(1) }, { atOffice: true, arrivedAt: hoursAgo(13) }, { atOffice: false, arrivedAt: hoursAgo(1) }, { atOffice: true }]
  assert.deepEqual(Array.from(c.tileArrivals_(tiles, Date.now()).map((a) => a.no)), ['1'])
  assert.deepEqual(Array.from(c.tileArrivals_({ 56: { atOffice: true, arrivedAt: hoursAgo(2) } }, Date.now()).map((a) => a.no)), ['56'])
  assert.equal(c.tileArrivals_(undefined, Date.now()).length, 0)
})

test('tile arrivals: the loan a device is out on, started and real only; the message says what to do and links to Return with it ticked', () => {
  const { c } = arrivalCtx()
  const arrivals = [{ no: '7' }, { no: '8' }, { no: '9' }, { no: '10' }]
  const g = JSON.parse(JSON.stringify(c.tileArrivalGroups_(arrivals, [
    out('100201', 7), out('100202', '8'),
    out('100300', 9, { Returned: 'Yes' }), // already back
    out('100301', 10, { LoanStartDate: '2026-12-20' }), // a booking, not out yet
    out('100302', 7, { BatchID: 'testbatch_1' }),
    { CHSAssetNo: '100400', TileNo: 7 }, // on the shelf
    out('100500', 99),
  ], '2026-12-02')))
  assert.equal(g.length, 1)
  assert.deepEqual(g[0].items.map((i) => i.no), ['100201', '100202'])
  const m = c.tileArrivalMessage_(g[0])
  assert.equal(m.title, 'Back at the office: Hutt Hospital')
  assert.match(m.body, /2 items back at the office \(100201 A9, 100202 A9\)\. Tap to return them\./)
  const u = new URL(m.url)
  assert.equal(u.searchParams.get('nos'), '100201,100202')
  assert.deepEqual(decodeURIComponent(Buffer.from(u.searchParams.get('return'), 'base64').toString()).split('|||'), ['Hutt Hospital', '2026-12-10'])
  assert.match(c.tileArrivalMessage_({ loanTo: 'Hutt', endDate: '', items: [{ no: '1', model: '' }] }).body, /^Its Tile shows 1 back at the office\. Tap to return it\.$/)
  assert.match(c.tileArrivalMessage_({ loanTo: 'H', endDate: '', items: ['1', '2', '3', '4', '5', '6'].map((no) => ({ no, model: '' })) }).body, /and 2 more/)
})

test('tile arrivals: the loan\'s account manager and the Service team are told once each, then the arrival is marked', () => {
  const tiles = { 7: { atOffice: true, arrivedAt: hoursAgo(1) }, 8: { atOffice: true, arrivedAt: hoursAgo(1) } }
  const { c, log } = arrivalCtx({ tiles, equipment: [out('100201', 7), out('100202', 8)] })
  c.sendTileArrivalNoticesRun_()
  assert.deepEqual(log.pushes.map((p) => p.to).sort(), ['Kiri Moana', 'Tama Brown'])
  assert.equal(log.markers.length, 2)
  assert.ok(log.markers.every((p) => p.startsWith('/tileArrivalNotices/')))
})

test('tile arrivals: nothing is sent overnight, for an arrival already told, or marked when a push failed', () => {
  const tiles = { 7: { atOffice: true, arrivedAt: hoursAgo(1) } }
  const equipment = [out('100201', 7)]
  const night = arrivalCtx({ tiles, equipment }); night.c.Utilities.formatDate = () => '3'
  night.c.sendTileArrivalNoticesRun_()
  assert.equal(night.log.pushes.length + night.log.markers.length, 0)
  const key = '7_' + tiles[7].arrivedAt
  const told = arrivalCtx({ tiles, equipment, noticed: [key] }); told.c.sendTileArrivalNoticesRun_()
  assert.equal(told.log.pushes.length + told.log.markers.length, 0)
  const bad = arrivalCtx({ tiles, equipment, pushFails: true }); bad.c.sendTileArrivalNoticesRun_()
  assert.equal(bad.log.markers.length, 0, 'left open to try again')
  const free = arrivalCtx({ tiles, equipment: [{ CHSAssetNo: '100201', TileNo: 7 }] }); free.c.sendTileArrivalNoticesRun_()
  assert.equal(free.log.pushes.length, 0)
  assert.equal(free.log.markers.length, 1, 'nothing out on it: marked so a later loan is not told about an old arrival')
})

test('the paths: tile places and the arrival marker are Firestore\'s', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.trackerFsPlace_('/tileLocations.json'))), { kind: 'tiles' })
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.trackerFsPlace_('/tileArrivalNotices/' + encodeURIComponent('7_2026-12-02T01:00:00Z') + '.json'))), { kind: 'marker', mark: 'tileArrivalNotices', key: '7_2026-12-02T01:00:00Z' })
})
