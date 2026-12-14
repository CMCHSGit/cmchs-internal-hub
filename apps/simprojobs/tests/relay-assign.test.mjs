// What the Simpro relay lets through when the Dashboard puts a technician on a job (backend/apps-script/proxy/Code.js, loaded as it is, with
// Simpro stood in for): the list alone in the call, only ever added to, never a number on its own, never taking anyone off.
// Run: cd apps/simprojobs && npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../../backend/apps-script/proxy/Code.js', import.meta.url), 'utf8')
const J = JSON.stringify
const JOB = '/companies/3/jobs/'

function env(jobs = {}) {
  const calls = []
  const answer = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) })
  const sandbox = vm.createContext({
    console, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'test-key' }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    UrlFetchApp: {
      fetch(url) {
        const p = url.replace(/^.*\/api\/v1\.0/, '')
        calls.push(p)
        const m = p.match(/^\/companies\/\d+\/jobs\/(\d+)$/)
        return m && jobs[m[1]] ? answer(200, jobs[m[1]]) : answer(404, {})
      },
    },
  })
  vm.runInContext(source, sandbox)
  const run = (code) => vm.runInContext(code, sandbox)
  return {
    calls,
    patchError: (body) => run(`simproSyncJobPatchError_(${J(body)})`),
    scope: (path, body) => run(`simproJobsScopeError_('patch', ${J(path)}, {uid:'u1'}, ${J(body)})`),
    allowed: (method, path) => run(`simproSyncAllowed_(${J(method)}, ${J(path)})`),
  }
}

const P5 = { ID: 5, Name: 'Peter Lin' }
const A6 = { ID: 6, Name: 'Alex Admin' }

test('the body: a list of different staff ids, alone', () => {
  const e = env()
  assert.equal(e.patchError({ Technicians: [5] }), '')
  assert.equal(e.patchError({ Technicians: [5, 6, 7] }), '')
  assert.match(e.patchError({ Technicians: 5 }), /list of staff ids/, 'a bare number could mean "replace everyone with this person"')
  assert.match(e.patchError({ Technicians: [] }), /list of staff ids/)
  assert.match(e.patchError({ Technicians: [5, 5] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: [5, '6'] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: [5, 0] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: [5, 1.5] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: [5, null] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: [{ ID: 5 }] }), /different staff ids/)
  assert.match(e.patchError({ Technicians: Array.from({ length: 31 }, (_, i) => i + 1) }), /list of staff ids/)
  assert.equal(e.patchError({ Technicians: Array.from({ length: 30 }, (_, i) => i + 1) }), '')
  assert.match(e.patchError({ Technicians: [5], Stage: 'Complete' }), /its own change/, 'never together with another field')
  assert.match(e.patchError({ Technicians: [5], Notes: 'x' }), /its own change/)
})

test('the reach: only added to, on a job that is not invoiced or archived', () => {
  const e = env({
    1: { Stage: 'Pending', Technicians: [] },
    2: { Stage: 'Progress', Technicians: [P5] },
    3: { Stage: 'Complete', Technicians: [P5, A6] },
    4: { Stage: 'Invoiced', Technicians: [] },
    5: { Stage: 'Archived', Technicians: [] },
    6: { Stage: 'Pending' },                              // this Simpro doesn't show a job's technicians
    7: { Stage: 'Progress', Technicians: [5] },           // a bare id is read too
  })
  assert.equal(e.scope(JOB + '1', { Technicians: [5] }), '', 'the first technician')
  assert.equal(e.scope(JOB + '2', { Technicians: [5, 6] }), '', 'one more')
  assert.equal(e.scope(JOB + '2', { Technicians: [6, 5] }), '', 'order does not matter')
  assert.equal(e.scope(JOB + '3', { Technicians: [5, 6, 9] }), '')
  assert.equal(e.scope(JOB + '7', { Technicians: [5, 6] }), '')
  assert.match(e.scope(JOB + '2', { Technicians: [6] }), /take a technician off the job/, 'a list that leaves Peter out would replace him')
  assert.match(e.scope(JOB + '3', { Technicians: [9] }), /take 2 technicians off/)
  assert.match(e.scope(JOB + '2', { Technicians: [5] }), /adds no one/, 'the same list changes nothing')
  assert.match(e.scope(JOB + '4', { Technicians: [5] }), /Invoiced/)
  assert.match(e.scope(JOB + '5', { Technicians: [5] }), /Archived/)
  assert.match(e.scope(JOB + '6', { Technicians: [5] }), /does not show, so it cannot be checked/)
  assert.match(e.scope(JOB + '99', { Technicians: [5] }), /could not show \(404\)/)
})

test('technicians Simpro shows in a form that cannot be read are a reason to stop, never to carry on with fewer people to keep', () => {
  const e = env({
    1: { Stage: 'Pending', Technicians: null },
    2: { Stage: 'Pending', Technicians: [{ Name: 'No id' }, P5] },
    3: { Stage: 'Pending', Technicians: [null] },
    4: { Stage: 'Pending', Technicians: 5 },
  })
  for (const id of [1, 2, 3, 4]) assert.match(e.scope(JOB + id, { Technicians: [6] }), /cannot be checked/, 'job ' + id)
})

test('the address is the job’s own and nothing else gains a way to set technicians', () => {
  const e = env()
  assert.equal(e.allowed('patch', JOB + '1'), true)
  assert.equal(e.allowed('patch', JOB + '1/sections/'), false)
  // Making a job still takes a single technician, as before; that rule is unchanged.
  assert.equal(e.patchError({ Stage: 'Complete' }), '')
  assert.match(e.patchError({ Customer: 4 }), /not allowed/)
})
