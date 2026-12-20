// This device and notifications, as pure functions so they're tested
// (tests/push-prompt.test.mjs). PushPrompt.jsx and Settings → Your
// notifications read the device into `env` and ask these.
//
//   env = { ua, touchPoints, standalone (opened from the Home Screen or as an
//           installed app), notification ('Notification' in window),
//           serviceWorker, permission (Notification.permission), enabled
//           (this device's own "turned on here" flag, schedule:push_enabled) }

// iPads report themselves as Macs; the touch screen gives them away.
export const isIOS = ({ ua = '', touchPoints = 0 } = {}) => /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touchPoints > 1)
export const isPhone = (env = {}) => isIOS(env) || /android/i.test(env.ua || '')
/** "iPhone" or "iPad", for the words. */
export const iosDevice = env => (/ipad/i.test(env.ua || '') || /macintosh/i.test(env.ua || '') ? 'iPad' : 'iPhone')

/**
 * 'computer' (notifications are for phones), 'install' (an iPhone using the hub
 * in Safari: iOS only offers notifications once it's on the Home Screen and
 * opened from there), 'browser' (a phone browser that can't have them, e.g. an
 * app's built-in one), 'blocked' (turned off for the hub in the phone's
 * settings), 'on', or 'off' (can be turned on here).
 */
export function statusFor(env = {}) {
  if (!isPhone(env)) return 'computer'
  if (isIOS(env) && !env.standalone) return 'install'
  if (!env.notification || !env.serviceWorker) return 'browser'
  if (env.permission === 'denied') return 'blocked'
  return env.permission === 'granted' && env.enabled ? 'on' : 'off'
}

/**
 * Settings → Your notifications: the same as statusFor, but a computer can have
 * notifications too (it only receives them while its browser is running; the
 * prompt never asks one). 'browser' is a browser that can't show them.
 */
export function settingsStatusFor(env = {}) {
  if (isPhone(env)) return statusFor(env)
  if (!env.notification || !env.serviceWorker) return 'browser'
  if (env.permission === 'denied') return 'blocked'
  return env.permission === 'granted' && env.enabled ? 'on' : 'off'
}

/**
 * What the hub's prompt shows on this device: 'ask' ("Turn on"), 'install'
 * (how to add it to the Home Screen), 'blocked' (where to allow them), or null.
 */
export function promptFor(env) {
  return { off: 'ask', install: 'install', blocked: 'blocked' }[statusFor(env)] || null
}

/**
 * "Not now" (a time in ms) hides the prompt for the rest of that day, so it
 * asks again the next day the hub is opened or come back to on that phone.
 */
export function snoozedToday(at, now = Date.now()) {
  if (!Number(at)) return false
  const a = new Date(Number(at)), b = new Date(now)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}
