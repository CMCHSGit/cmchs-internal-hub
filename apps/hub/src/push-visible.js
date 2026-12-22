// A push that arrives while a hub window is showing. The Firebase SDK hands it
// to the page and shows no notification, and only My week and Asks do anything
// with it, so on a computer with the hub open it was simply lost. Phones are
// left as they were.

/**
 * What the worker should show itself, as { title, options }, or null when the
 * SDK will show it (no window showing), on a phone, or with nothing to show.
 *
 *   payload  the push's JSON ({ notification, data })
 *   windows  clients.matchAll({ type: 'window', includeUncontrolled: true })
 *   ua       navigator.userAgent
 */
export function showWhileOpen(payload, windows = [], ua = '') {
  const n = payload?.notification
  if (!n?.title || /android|iphone|ipad|ipod/i.test(ua)) return null
  // The SDK's own test for "a window is showing".
  if (!windows.some(w => w.visibilityState === 'visible' && !w.url.startsWith('chrome-extension://'))) return null
  return {
    title: n.title,
    options: {
      body: n.body,
      icon: n.icon || '/icons/icon-192.png',
      badge: n.badge || '/icons/badge-96.png',
      data: { url: payload.data?.url || '/schedule/' }, // read by notificationclick
    },
  }
}
