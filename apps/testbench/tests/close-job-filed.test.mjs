// Before a Simpro job is closed (stage Complete or Archived, or a closing status) the bar asks to save the tests on it in the customer's
// OneDrive folder first: the ones never saved to a folder or downloaded, other than those the same Attach is filing (17 Dec 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { closesJob, unfiledOnJob } from '../src/reports.js'

const bar = readFileSync(new URL('../src/Reports.jsx', import.meta.url), 'utf8')
const hub = readFileSync(new URL('../src/section.jsx', import.meta.url), 'utf8')
const bench = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8')

test('closing a job: stage Complete or Archived, or a status that says so', () => {
  assert.equal(closesJob('Complete'), true); assert.equal(closesJob('Archived'), true)
  assert.equal(closesJob('Progress'), false); assert.equal(closesJob(''), false)
  assert.equal(closesJob('', 'Job Completed'), true); assert.equal(closesJob('', 'Closed - invoiced'), true); assert.equal(closesJob('', 'Waiting on parts'), false)
})

test('the tests on the job not yet saved to a folder, less those this attach files', () => {
  const g = (base, downloadedAt = 0, sentTo = []) => ({ base, serial: base, downloadedAt, sentTo })
  const groups = [g('A'), g('B', 5), g('C', 0, ['12345']), g('D'), g('E')]
  const onJob = (x) => x.sentTo.includes('12345') || x.base === 'E'
  assert.deepEqual(unfiledOnJob(groups, { chosen: new Set(['A', 'B']), onJob }).map((x) => x.base), ['A', 'C', 'E'], 'ticked or on the job, never downloaded; D is neither')
  assert.deepEqual(unfiledOnJob(groups, { chosen: new Set(['A', 'B']), onJob, filingNow: true }).map((x) => x.base), ['C', 'E'], 'A is filed by this attach')
  assert.deepEqual(unfiledOnJob([g('Z', 9)], { chosen: new Set(['Z']) }), [])
})

test('the bar asks before closing, and Cancel changes nothing; the bench’s Download counts as saved', () => {
  assert.ok(bar.includes('if (closesJob(stage, statusLabel)) {') && bar.includes('window.confirm(`Save the test files in the OneDrive folder before closing ${jobNo}.'))
  assert.ok(bar.indexOf('if (closesJob(stage, statusLabel))') < bar.indexOf('setBusy(true); setAttachResult(null)'), 'asked before anything is sent')
  assert.ok(bar.indexOf('plans = next') < bar.indexOf('if (closesJob(stage, statusLabel))'), 'after the customer folders are chosen, so the folder window still opens from the click')
  assert.ok(bar.includes('Nothing was sent or changed.'))
  assert.ok(bench.includes("window.parent.postMessage({ type: 'chs-bench:downloaded', names: files.map((f) => f[0]) }, location.origin)"))
  assert.ok(hub.includes("m?.type === 'chs-bench:downloaded' && Array.isArray(m.names)") && hub.includes('await markDownloaded(reportStore, m.names.filter('))
})
