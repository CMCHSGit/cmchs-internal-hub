// Putting a technician on a job from the Dashboard: the plan, run against a pretend Simpro. Invented jobs and people only.
// Run: cd apps/simprojobs && npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssignPlan, describeChange } from '../src/manage.js'
import { runPlan } from '../src/plan.js'
import { dashRow, readTechnicians } from '../src/dashboard.js'
import { makeCall } from '../../testbench/src/simpro-api.js'

const P5 = { ID: 5, Name: 'Peter Lin' }
const A6 = { ID: 6, Name: 'Alex Admin' }
const row = (extra = {}) => dashRow({ ID: 77, Name: 'Monitor repair', Customer: { CompanyName: 'Example Hospital' }, Site: { Name: 'Ward 4' }, Stage: 'Progress', Technicians: [P5], ...extra })

/** A pretend Simpro with one job (as Simpro holds it) that records every write. `onGet` can change the job between the page loading and the write. */
function fakeSimpro(job, { refuse = 0 } = {}) {
  const sent = []
  const fetchFn = async (_u, init) => {
    const { requests } = JSON.parse(init.body)
    const { method, path, body } = requests[0]
    const reply = (status, data) => ({ status: 200, json: async () => ({ success: true, results: [{ status, data }] }) })
    if (method === 'GET') return reply(200, job.current)
    sent.push({ method, path, body })
    if (refuse) return reply(refuse, { errors: [{ message: 'Simpro said no' }] })
    if (Array.isArray(body.Technicians)) job.current = { ...job.current, Technicians: body.Technicians.map((id) => ({ ID: id, Name: id === 5 ? 'Peter Lin' : id === 6 ? 'Alex Admin' : `Staff ${id}` })) }
    return reply(204, null)
  }
  return { call: makeCall({ proxyUrl: 'https://relay.invalid', getToken: async () => 'token', fetchFn }), sent }
}
const runIt = (call, plan) => runPlan(call, plan, {}, () => {}, {})

test('the plan says exactly who will be on the job, and refuses what makes no sense', () => {
  const plan = buildAssignPlan({ job: row(), person: { id: 6, name: 'Alex Admin' }, companyId: 3 })
  assert.equal(plan.length, 1)
  assert.deepEqual(plan[0].facts, [['Technicians', 'Peter Lin → Peter Lin, Alex Admin']])
  assert.deepEqual(buildAssignPlan({ job: row({ Technicians: [] }), person: { id: 6, name: 'Alex Admin' }, companyId: 3 })[0].facts, [['Technicians', 'nobody → Alex Admin']])
  assert.throws(() => buildAssignPlan({ job: row(), person: { id: 5, name: 'Peter Lin' }, companyId: 3 }), /already on job 77/)
  assert.throws(() => buildAssignPlan({ job: row({ Stage: 'Invoiced' }), person: { id: 6, name: 'A' }, companyId: 3 }), /Invoiced/)
  assert.throws(() => buildAssignPlan({ job: row({ Stage: 'Archived' }), person: { id: 6, name: 'A' }, companyId: 3 }), /Archived/)
  assert.throws(() => buildAssignPlan({ job: row(), person: null, companyId: 3 }), /Choose a technician/)
  assert.throws(() => buildAssignPlan({ job: row(), person: { id: 'x', name: 'A' }, companyId: 3 }), /Choose a technician/)
})

test('it adds the person to whoever is on the job NOW, not who was there when the page loaded', async () => {
  // The page loaded when Peter was the only technician; since then someone put Alex on it in Simpro. Adding Sam must keep both.
  const job = { current: { ID: 77, Stage: 'Progress', Technicians: [P5, A6] } }
  const { call, sent } = fakeSimpro(job)
  const plan = buildAssignPlan({ job: row({ Technicians: [P5] }), person: { id: 9, name: 'Sam Lee' }, companyId: 3 })
  const run = await runIt(call, plan)
  assert.deepEqual(run.done, ['technician'])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].method, 'PATCH')
  assert.equal(sent[0].path, '/companies/3/jobs/77')
  assert.deepEqual(sent[0].body, { Technicians: [5, 6, 9] }, 'nothing but the technicians, and no one dropped')
  assert.equal(describeChange(plan, run).state, 'done')
  assert.deepEqual(await readTechnicians(call, 3, 77), [5, 6, 9])
})

test('nothing is sent when the job moved on, or when Simpro does not show its technicians', async () => {
  for (const [current, why] of [
    [{ ID: 77, Stage: 'Invoiced', Technicians: [P5] }, /Invoiced now/],
    [{ ID: 77, Stage: 'Progress' }, /doesn’t show who is on this job/],
    [{ ID: 77, Stage: 'Progress', Technicians: [P5, { ID: 9, Name: 'Sam Lee' }] }, /already on the job/],
  ]) {
    const { call, sent } = fakeSimpro({ current })
    const plan = buildAssignPlan({ job: row(), person: { id: 9, name: 'Sam Lee' }, companyId: 3 })
    const run = await runIt(call, plan)
    assert.deepEqual(sent, [], 'no write at all')
    assert.match(run.failed.message, why)
    assert.equal(describeChange(plan, run).state, 'refused')
  }
})

test('when Simpro refuses the change it says so, and nothing is claimed done', async () => {
  const { call, sent } = fakeSimpro({ current: { ID: 77, Stage: 'Pending', Technicians: [] } }, { refuse: 422 })
  const plan = buildAssignPlan({ job: row({ Stage: 'Pending', Technicians: [] }), person: { id: 6, name: 'Alex Admin' }, companyId: 3 })
  const run = await runIt(call, plan)
  assert.equal(sent.length, 1)
  assert.deepEqual(run.done, [])
  const d = describeChange(plan, run)
  assert.equal(d.state, 'refused')
  assert.match(d.text, /Simpro said no/)
})
