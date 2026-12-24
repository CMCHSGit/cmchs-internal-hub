// One Microsoft sign-in for every app on internal.chsnz.co.nz.
//
// All apps live on the same origin and use the same Firebase project (the
// staff schedule's), so Firebase's saved session (IndexedDB, keyed by the API
// key) is shared: sign in once at the hub and /service, /demo, /schedule all
// see you as signed in. The session survives browser restarts until you sign
// out. No React here, so plain pages (the /service tools' gate) can use it too.
import { OAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut } from 'firebase/auth'
// The site's one Firebase start-up (shared with every tool's apps/schedule/src/firebase.js)
import { auth, configured, emulators, microsoftProvider } from './firebase.js'
import { clearBadges } from './badges.js'

export { configured, emulators }

// `npm run dev` without a .env: pretend someone is signed in so the UI can be
// worked on. Never happens in a real build (scripts/build.mjs refuses to build
// for CI without the config).
const devMock = !configured && import.meta.env.DEV
const DEV_USER = { uid: 'dev', displayName: 'Dev User', email: 'dev.user@cass.co.nz' }

const provider = microsoftProvider

/** Calls back with the signed-in user, or null. Returns an unsubscribe function. */
export function watchUser(callback) {
  if (devMock) { callback(DEV_USER); return () => {} }
  if (!auth) { callback(null); return () => {} }
  return onAuthStateChanged(auth, callback)
}

export async function signIn() {
  if (!auth) throw new Error('Sign-in is not configured for this build.')
  await signInWithPopup(auth, provider)
  import('./activity.js').then((m) => m.logSignedIn()).catch(() => {}) // the hub's activity log; loaded after, so sign-in isn't slower
}

/** The test copy only: sign in as one of shared/test-accounts.js's made-up staff (they exist only in the local emulator). */
export async function signInAsTest(account) {
  if (!emulators || !auth) throw new Error('Test sign-in is only for the test copy.')
  // Through the emulator's fake Microsoft provider, not email and password: the
  // rules only accept a Microsoft sign-in (firestore.rules viaMicrosoft), and the
  // emulator reads this "token" as who the made-up person is.
  const idToken = JSON.stringify({ sub: account.uid, email: account.email, email_verified: true, name: account.name })
  await signInWithCredential(auth, new OAuthProvider('microsoft.com').credential({ idToken }))
}

export async function signOutUser() {
  clearBadges() // the counts were this person's (shared/badges.js)
  if (!auth) return
  try { await (await import('./activity.js')).logSignedOut() } catch { /* never stops a sign-out */ }
  await signOut(auth)
  // This person's data kept on the device (shared/firestore.js) goes with
  // them. Loaded only now, so plain pages that never use Firestore don't
  // download it. Firestore can't restart in this page afterwards: start afresh.
  try {
    const { clearFirestoreCache } = await import('./firestore.js')
    await clearFirestoreCache()
  } catch (e) { console.warn('[session] device copy not cleared', e) }
  // Kept by the service worker until 24 Dec 2026 (apps/hub/src/sw.js); a device still on that version has it.
  try { await globalThis.caches?.delete('firestore-cache') } catch { /* storage blocked */ }
  location.replace('/')
}

/** "Peter Lin" -> "PL"; falls back to the email's first letters. */
export function initialsOf(user) {
  const name = (user?.displayName || '').trim()
  if (name) {
    const parts = name.split(/\s+/)
    return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
  }
  return (user?.email || '?').slice(0, 2).toUpperCase()
}

export function firstNameOf(user) {
  const name = (user?.displayName || '').trim()
  if (name) return name.split(/\s+/)[0]
  return (user?.email || '').split(/[.@]/)[0].replace(/^./, c => c.toUpperCase())
}

/** Sends a signed-out visitor to the hub's sign-in, then back to where they were. */
export function goToSignIn() {
  const here = location.pathname + location.search + location.hash
  location.replace('/?next=' + encodeURIComponent(here))
}

/** The ?next= target after sign-in, if it's a safe same-site path. */
export function nextPath() {
  const next = new URLSearchParams(location.search).get('next')
  if (!next || !next.startsWith('/')) return null
  // Parsed the way the browser will go there: "/\evil.com" and "/<tab>/evil.com"
  // both mean //evil.com, which a startsWith('//') check lets through.
  try {
    const u = new URL(next, location.origin)
    return u.origin === location.origin ? u.pathname + u.search + u.hash : null
  } catch { return null }
}
