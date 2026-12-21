import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ON_CALL_WINDOW_CHOICES, ON_CALL_WINDOW_DEFAULT, onCallWindow } from '../src/utils/onCallWindow.js'

test('the on-call page shows eight weeks unless a listed length was saved', () => {
  assert.equal(onCallWindow(null), ON_CALL_WINDOW_DEFAULT)
  assert.equal(onCallWindow(''), 8)
  assert.equal(onCallWindow('8'), 8)
  assert.equal(onCallWindow('52'), 52)
  assert.equal(onCallWindow('7'), 8)
  assert.equal(onCallWindow('100'), 8)
  assert.deepEqual(ON_CALL_WINDOW_CHOICES, [8, 12, 16, 26, 52])
})
