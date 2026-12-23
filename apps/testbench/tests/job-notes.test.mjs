// npm test --prefix apps/testbench — notes are only added to a job whose own notes could be read.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { updateJob } from '../src/simpro-api.js'

test('the job could not be read: nothing is written over its notes', async () => {
  for (const reply of [{ status: 503, data: 'busy' }, { status: 200, data: null }]) {
    const sent = []
    const r = await updateJob(async (method, path, body) => { sent.push([method, body]); return method === 'GET' ? reply : { status: 204, data: null } }, { companyId: 1, jobId: 2, notes: 'All tested' })
    assert.deepEqual(r.done, [])
    assert.match(r.failed[0], /^Notes: not added/)
    assert.equal(sent.filter(([m]) => m === 'PATCH').length, 0)
  }
})
