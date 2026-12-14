// Run: npm test --prefix apps/simprojobs   (a pretend Simpro with invented jobs and assets)
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ASSETS, hasAssetJobs, lookupAssets, looksLikeId, wantsAssets } from '../src/search/assetLookup.js'
import { makeBatchGet } from '../src/search/bulk.js'
import { makeCall } from '../../testbench/src/simpro-api.js'
import { findJobs, groupResults } from '../src/manage.js'

const cf = (serial, chs) => [{ CustomField: { Name: 'Serial Number' }, Value: serial }, { CustomField: { Name: 'CHS Asset Number' }, Value: chs }, { CustomField: { Name: 'Device Model' }, Value: 'A9' }]
const ASSETS = Array.from({ length: 13 }, (_, i) => ({ ID: 24100 + i, Site: { ID: 7, Name: 'Waitemata Clinic' }, AssetType: { Name: 'Mindray' }, CustomFields: cf(i === 5 ? 'AG4-34001182' : `ZZ9-${1000 + i}`, String(6500 + i)) }))
const JOBS = [
  { ID: 206775, Name: 'End-of-warranty PMV check', Description: '<p>PMV.</p>', Notes: '', Stage: 'Complete', Site: { ID: 7, Name: 'Waitemata Clinic' }, Customer: { CompanyName: 'Example Hospital' } },
  { ID: 206000, Name: 'Other job', Description: 'x', Notes: 'AG4-34001182 in the notes', Stage: 'Complete', Site: { ID: 7, Name: 'Waitemata Clinic' }, Customer: { CompanyName: 'Example Hospital' } },
]
const ATTACH = { 206775: [24105, 24106], 206000: [24106] }

function fake(opts = {}) {
  const seen = []
  const run = (method, path) => {
    seen.push({ method, path })
    const [p, query = ''] = path.split('?')
    const params = Object.fromEntries(query.split('&').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), decodeURIComponent(kv.slice(i + 1))] }))
    let m
    if (/\/jobs\/$/.test(p)) {
      let rows = JOBS
      if (params['Site.ID']) rows = rows.filter((j) => j.Site.ID === +params['Site.ID'])
      const f = Object.keys(params).find((k) => ['Description', 'Notes', 'Name', 'Site.Name', 'Customer.CompanyName'].includes(k))
      if (f) { const t = params[f].replace(/^%|%$/g, '').toLowerCase(); rows = rows.filter((j) => String(f.split('.').reduce((o, k) => o?.[k], j)).toLowerCase().includes(t)) }
      return { status: 200, data: rows }
    }
    if (/\/sections\/$/.test(p)) return { status: 200, data: [{ ID: 1 }] }
    if (/\/costCenters\/$/.test(p)) return { status: 200, data: [{ ID: 5 }] }
    if ((m = p.match(/\/jobs\/(\d+)\/sections\/1\/costCenters\/5\/assets\/$/))) return { status: 200, data: (ATTACH[m[1]] || []).map((id) => ({ ID: 9e5 + id, Asset: { ID: id } })) }
    if (/customerAssets\/$/.test(p)) {
      const f = Object.keys(params).find((k) => ['Serial', 'SerialNumber', 'CustomFields.Value'].includes(k))
      if (f) { if (opts.refuseFilters) return { status: 400, data: {} }; const t = params[f].replace(/^%|%$/g, '').toLowerCase(); return { status: 200, data: ASSETS.filter((a) => a.CustomFields.some((c) => c.Value.toLowerCase().includes(t))) } }
      const size = +params.pageSize, page = +params.page || 1
      return { status: 200, data: ASSETS.slice((page - 1) * size, page * size) }
    }
    return { status: 404, data: {} }
  }
  const fetchFn = async (_u, init) => {
    const { requests } = JSON.parse(init.body)
    return { status: 200, json: async () => ({ success: true, results: requests.map((r) => run(r.method, r.path)) }) }
  }
  const t = { getToken: async () => 't', proxyUrl: 'x', fetchFn }
  return { call: makeCall(t), batchGet: makeBatchGet(t), seen }
}

test('only a word that could be a serial or asset number starts the lookup by itself', () => {
  assert.equal(looksLikeId('AG4-34001182'), true)
  assert.equal(looksLikeId('6540'), true)
  assert.equal(looksLikeId('654'), false)
  assert.equal(looksLikeId('Waitemata'), false)
  assert.equal(wantsAssets('A9 Waitemata'), false)
  assert.equal(wantsAssets('A9 AG4-34001182'), true)
  assert.equal(wantsAssets(''), false)
})

test('a serial finds the asset, then the job it is attached to, ready to merge into Find', async () => {
  const s = fake()
  const lookup = await lookupAssets({ ...s, companyId: 3, text: 'AG4-34001182' })
  assert.deepEqual(lookup.assets.map((a) => a.id), [24105])
  assert.equal(lookup.attached.scanned, 2)
  assert.equal(hasAssetJobs(lookup), true)
  const r = await findJobs(s.call, 3, 'AG4-34001182', { extra: lookup.extra })
  // 206000 has it in its notes; 206775 only through the asset attached to it.
  assert.deepEqual(r.groups.notes.map((x) => x.row.id), [206000])
  assert.deepEqual(r.groups.assets.map((x) => x.row.id), [206775])
  assert.deepEqual(r.groups.assets[0].viaAssets, ['AG4-34001182 · A9'])
  assert.equal(r.groups.assets[0].job.ID, 206775) // Simpro's own row travels with it, for exporting
  assert.equal(r.total, 2)
  assert.ok(s.seen.every((x) => x.method === 'GET'))
})

test('an asset number finds it too', async () => {
  const s = fake()
  const lookup = await lookupAssets({ ...s, companyId: 3, text: '6505' })
  assert.deepEqual(lookup.assets.map((a) => a.id), [24105])
})

test('nothing found is said plainly, with no job lookup at all', async () => {
  const s = fake()
  const lookup = await lookupAssets({ ...s, companyId: 3, text: 'NO-SUCH-1234' })
  assert.deepEqual(lookup.assets, [])
  assert.equal(lookup.attached, null)
  assert.equal(lookup.extra, null)
  assert.equal(hasAssetJobs(lookup), false)
  assert.ok(!s.seen.some((x) => /sections/.test(x.path)))
})

test('when Simpro won’t search assets, a scan finds them', async () => {
  const s = fake({ refuseFilters: true })
  const direct = await lookupAssets({ ...s, companyId: 3, text: 'AG4-34001182' })
  assert.deepEqual(direct.assets, [])
  assert.ok(direct.filters.every((f) => f.status !== 'ok'))
  const scanned = await lookupAssets({ ...s, companyId: 3, text: 'AG4-34001182', scan: true })
  assert.deepEqual(scanned.assets.map((a) => a.id), [24105])
  assert.equal(scanned.scanned, true)
  assert.equal(hasAssetJobs(scanned), true)
})

test('many matching assets: only the first few are looked up, and it says how many were not', async () => {
  const s = fake()
  const lookup = await lookupAssets({ ...s, companyId: 3, text: 'ZZ9' })
  assert.equal(lookup.assets.length, 12)
  assert.equal(lookup.assetsCut, 12 - MAX_ASSETS)
})

test('a newer search cancels the lookup before it reads jobs', async () => {
  const s = fake()
  const lookup = await lookupAssets({ ...s, companyId: 3, text: 'AG4-34001182', isCancelled: () => true })
  assert.equal(lookup.attached, null)
  assert.ok(!s.seen.some((x) => /sections/.test(x.path)))
})

test('groupResults keeps a job found by text and by asset in its text section, with the asset noted', () => {
  const g = groupResults({ jobs: [{ job: JOBS[1], found: ['Notes', 'Attached asset'], assets: ['AG4-34001182 · A9'] }], terms: ['AG4-34001182'] })
  assert.deepEqual(g.groups.notes.map((x) => x.row.id), [206000])
  assert.deepEqual(g.groups.notes[0].viaAssets, ['AG4-34001182 · A9'])
  assert.deepEqual(g.groups.assets, [])
})
