import { test } from 'node:test'
import assert from 'node:assert/strict'
// router.js listens for popstate on load, so give it a window to listen on.
globalThis.window ??= { addEventListener() {}, location: { pathname: '/', hash: '', search: '' } }
const { movedTo } = await import('../src/router.js')

test('the activity log has its own Settings page; old links to it forward there', () => {
  assert.equal(movedTo('/admin/', '#activity'), '/settings/activity')
  assert.equal(movedTo('/schedule/settings', '#activity'), '/settings/activity')
  assert.equal(movedTo('/schedule/settings/', '#activity'), '/settings/activity')
})

test('Simpro Deep Search is part of Simpro Jobs; its old addresses forward, a job page keeping its number', () => {
  assert.equal(movedTo('/simprosearch/', '#/job/206775'), '/simprojobs/#/job/206775')
  assert.equal(movedTo('/simprosearch', '#/job/206775'), '/simprojobs/#/job/206775')
  assert.equal(movedTo('/simprosearch/', ''), '/simprojobs/#/find')
  assert.equal(movedTo('/simprosearch/', '#/something-else'), '/simprojobs/#/find')
  assert.equal(movedTo('/simprojobs/', '#/find'), null) // the new home is not forwarded again
})

test('the schedule settings tabs that stayed still forward to the schedule settings', () => {
  assert.equal(movedTo('/admin/', '#excel'), '/settings/schedule#excel')
  assert.equal(movedTo('/admin/', '#locations'), '/settings/schedule')
  assert.equal(movedTo('/schedule/settings', '#excel'), '/settings/schedule#excel')
  assert.equal(movedTo('/schedule/settings', ''), '/settings/schedule')
  assert.equal(movedTo('/admin/', '#notifications'), '/settings/notifications')
  assert.equal(movedTo('/admin/', ''), '/settings/people')
  assert.equal(movedTo('/schedule/my', ''), null)
})

test('uMEC12 Patient Data moved into the Log Viewer: its old address opens that block', () => {
  assert.equal(movedTo('/monitordata/', ''), '/logreader/#umec12')
  assert.equal(movedTo('/monitordata', ''), '/logreader/#umec12')
  assert.equal(movedTo('/logreader/', ''), null)
  assert.equal(movedTo('/monitor-review/', ''), null) // the customer page stays its own page
})
