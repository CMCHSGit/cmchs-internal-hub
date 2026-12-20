// npm test -w apps/hub — when the hub asks a phone to turn notifications on (push-prompt.js, used by PushPrompt.jsx
// and Settings → Your notifications).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { iosDevice, promptFor, settingsStatusFor, snoozedToday, statusFor } from '../src/push-prompt.js'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

// A browser that can have notifications, not turned on yet.
const able = { notification: true, serviceWorker: true, permission: 'default', enabled: false }

test('a computer is never asked: notifications are for phones', () => {
  assert.equal(statusFor({ ua: PC, ...able }), 'computer')
  assert.equal(promptFor({ ua: PC, ...able }), null)
  // A Mac without a touch screen is a computer, not an iPad
  assert.equal(promptFor({ ua: IPAD, touchPoints: 0, ...able }), null)
})

test('an Android phone not on yet is asked to turn them on, in the browser or the installed app', () => {
  assert.equal(promptFor({ ua: ANDROID, ...able }), 'ask')
  assert.equal(promptFor({ ua: ANDROID, standalone: true, ...able }), 'ask')
  // Allowed, but this phone never registered (the flag isn't set): still asked, so it gets saved
  assert.equal(promptFor({ ua: ANDROID, ...able, permission: 'granted' }), 'ask')
})

test('an iPhone in Safari is told how to add the hub to the Home Screen; from the Home Screen it is asked', () => {
  // Safari on iOS has no Notification at all outside the Home Screen app
  assert.equal(statusFor({ ua: IPHONE, notification: false, serviceWorker: true }), 'install')
  assert.equal(promptFor({ ua: IPHONE, notification: false, serviceWorker: true }), 'install')
  assert.equal(promptFor({ ua: IPHONE, standalone: true, ...able }), 'ask')
  // An iPad says it's a Mac; its touch screen gives it away
  assert.equal(promptFor({ ua: IPAD, touchPoints: 5, notification: false, serviceWorker: true }), 'install')
  assert.equal(iosDevice({ ua: IPAD }), 'iPad')
  assert.equal(iosDevice({ ua: IPHONE }), 'iPhone')
})

test('blocked in the phone’s settings: says where to allow them', () => {
  assert.equal(promptFor({ ua: ANDROID, ...able, permission: 'denied' }), 'blocked')
  assert.equal(promptFor({ ua: IPHONE, standalone: true, ...able, permission: 'denied' }), 'blocked')
})

test('a phone already on, or a browser that can’t have them, is left alone', () => {
  assert.equal(statusFor({ ua: ANDROID, ...able, permission: 'granted', enabled: true }), 'on')
  assert.equal(promptFor({ ua: ANDROID, ...able, permission: 'granted', enabled: true }), null)
  // An app's built-in browser (Teams, Outlook) on Android: no Notification
  assert.equal(statusFor({ ua: ANDROID, notification: false, serviceWorker: true }), 'browser')
  assert.equal(promptFor({ ua: ANDROID, notification: false, serviceWorker: true }), null)
})

test('"Not now" lasts the rest of that day: asked again the next day', () => {
  const at = new Date(2026, 11, 17, 9, 30).getTime()
  assert.equal(snoozedToday(at, new Date(2026, 11, 17, 23, 59).getTime()), true)
  assert.equal(snoozedToday(at, new Date(2026, 11, 18, 0, 1).getTime()), false)
  // A "Not now" from before this change (kept a week) counts only for its own day
  assert.equal(snoozedToday(new Date(2026, 11, 14, 8).getTime(), at), false)
  assert.equal(snoozedToday(null, at), false)
  assert.equal(snoozedToday('', at), false)
})

test('Settings lets a computer turn notifications on, though the prompt never asks one', () => {
  assert.equal(settingsStatusFor({ ua: PC, ...able }), 'off')
  assert.equal(settingsStatusFor({ ua: PC, ...able, permission: 'granted', enabled: true }), 'on')
  // allowed in the browser but this device was never registered: still off, so it can be turned on
  assert.equal(settingsStatusFor({ ua: PC, ...able, permission: 'granted', enabled: false }), 'off')
  assert.equal(settingsStatusFor({ ua: PC, ...able, permission: 'denied' }), 'blocked')
  assert.equal(settingsStatusFor({ ua: PC, ...able, serviceWorker: false }), 'browser')
  assert.equal(settingsStatusFor({ ua: PC, ...able, notification: false }), 'browser')
  // the prompt itself is still phones only
  assert.equal(promptFor({ ua: PC, ...able }), null)
  // phones are unchanged
  assert.equal(settingsStatusFor({ ua: IPHONE, standalone: false, ...able }), 'install')
  assert.equal(settingsStatusFor({ ua: ANDROID, ...able }), 'off')
})
