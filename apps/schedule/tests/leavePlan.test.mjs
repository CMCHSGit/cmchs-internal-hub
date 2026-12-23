import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyLeave, planLeave } from '../src/utils/leavePlan.js'

const week = (...locs) => locs.map(location => ({ location, onCall: false }))
const locs = days => days.map(d => d.location)

test('leave moved within one week: one save that sets the new days and clears the old', () => {
  const plan = planLeave({ book: { from: '2026-09-10', to: '2026-09-11' }, drop: { from: '2026-09-07', to: '2026-09-08' } })
  assert.deepEqual(plan, [{ weekStart: '2026-09-07', set: [3, 4], clear: [0, 1] }])
  assert.deepEqual(locs(applyLeave(week('Annual Leave', 'Annual Leave', 'Office', '', ''), plan[0], 'Annual Leave')), ['', '', 'Office', 'Annual Leave', 'Annual Leave'])
})

test('a booking shortened keeps the days in both, and one removed clears them all', () => {
  assert.deepEqual(planLeave({ book: { from: '2026-09-07', to: '2026-09-08' }, drop: { from: '2026-09-07', to: '2026-09-09' } }), [{ weekStart: '2026-09-07', set: [0, 1], clear: [2] }])
  assert.deepEqual(planLeave({ drop: { from: '2026-09-07', to: '2026-09-08' } }), [{ weekStart: '2026-09-07', set: [], clear: [0, 1] }])
})

test('moved to a later week: the new week is saved first', () => {
  const plan = planLeave({ book: { from: '2026-09-14', to: '2026-09-14' }, drop: { from: '2026-09-07', to: '2026-09-07' } })
  assert.deepEqual(plan.map(w => w.weekStart), ['2026-09-14', '2026-09-07'])
})

test('a day to clear that has since been changed to something else is kept', () => {
  assert.deepEqual(locs(applyLeave(week('Hamilton', 'Annual Leave', '', '', ''), { set: [], clear: [0, 1] }, '')), ['Hamilton', '', '', '', ''])
})
