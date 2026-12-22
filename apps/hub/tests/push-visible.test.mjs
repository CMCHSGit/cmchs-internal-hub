import test from 'node:test'
import assert from 'node:assert/strict'
import { showWhileOpen } from '../src/push-visible.js'

const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36'
const PHONE = 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile Safari/537.36'
const payload = { notification: { title: 'Ask', body: 'Picked up' }, data: { url: '/asks/#/mine?ask=1' } }
const shown = { visibilityState: 'visible', url: 'https://internal.chsnz.co.nz/' }
const hidden = { visibilityState: 'hidden', url: 'https://internal.chsnz.co.nz/' }

test('a computer with the hub showing gets the notification, linked to its screen', () => {
  const got = showWhileOpen(payload, [hidden, shown], PC)
  assert.equal(got.title, 'Ask')
  assert.equal(got.options.body, 'Picked up')
  assert.equal(got.options.data.url, '/asks/#/mine?ask=1')
})

test('nothing extra when no window is showing: the SDK shows it', () => {
  assert.equal(showWhileOpen(payload, [], PC), null)
  assert.equal(showWhileOpen(payload, [hidden], PC), null)
})

test('phones, and data-only messages, are left alone', () => {
  assert.equal(showWhileOpen(payload, [shown], PHONE), null)
  assert.equal(showWhileOpen({ data: { title: 'x' } }, [shown], PC), null)
})
