// npm test -w apps/hub — who may do what (shared/can.js, step 5A).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { can } from '../../../shared/can.js'

test('the demo tracker’s admin actions: hub admins only', () => {
  assert.equal(can({ role: 'admin' }, 'equipment.admin'), true)
  assert.equal(can({ role: 'user', team: 'Management' }, 'equipment.admin'), false)
  assert.equal(can({ role: 'user', hr: true }, 'equipment.admin'), false, 'HR is not admin')
  assert.equal(can({ role: 'admin', pending: true }, 'equipment.admin'), false, 'a placeholder never can')
  assert.equal(can(null, 'equipment.admin'), false)
})

test('test mode: admins and the testers an admin marks', () => {
  assert.equal(can({ role: 'admin' }, 'equipment.testMode'), true)
  assert.equal(can({ role: 'user', trackerTester: true }, 'equipment.testMode'), true)
  assert.equal(can({ role: 'user' }, 'equipment.testMode'), false)
  assert.equal(can({ role: 'user', trackerTester: 'yes' }, 'equipment.testMode'), false)
})

test('stock take: hub admins do everything; a stock role gives its own part, and every role counts', () => {
  const who = { admin: { role: 'admin' }, counter: { role: 'user', stockRole: 'counter' }, stockAdmin: { role: 'user', stockRole: 'admin' },
    approver: { role: 'user', stockRole: 'approver' }, none: { role: 'user', team: 'Engineers' }, odd: { role: 'user', stockRole: 'boss' } }
  const table = (action) => Object.fromEntries(Object.entries(who).map(([k, p]) => [k, can(p, action)]))
  assert.deepEqual(table('stock.count'), { admin: true, counter: true, stockAdmin: true, approver: true, none: false, odd: false })
  assert.deepEqual(table('stock.manage'), { admin: true, counter: false, stockAdmin: true, approver: false, none: false, odd: false })
  assert.deepEqual(table('stock.signoff'), { admin: true, counter: false, stockAdmin: false, approver: true, none: false, odd: false })
  assert.equal(can({ role: 'user', stockRole: 'admin', pending: true }, 'stock.manage'), false, 'a placeholder never can')
})

test('an action that doesn’t exist is a mistake, not a no', () => {
  assert.throws(() => can({ role: 'admin' }, 'equipment.adminn'), /no such action/)
})
