// Lets a returning person past the start-up spinner without waiting for the network.
//
// App.jsx shows nothing but a spinner until ensureProfile (apps/schedule/src/profile.js) has settled this
// person's users record, so no page reads the roster before they are on it. That is a real network round
// trip on every page load, after the sign-in check and the Firestore download, and for nearly everyone the
// record has existed for months.
//
// So the first time a person's record is read and they have a team, this device remembers that (their uid,
// nothing else). From then on App.jsx draws at once and runs ensureProfile in the background anyway, so a
// record an admin has since removed is still made again, as it always was. Someone with no team yet is never
// remembered: ensureProfile may still be matching them to one (withClaim), and the pages should wait for it.
//
// One uid, not a list: another person signing in on a shared device is not "known" and waits as before.
// Storage is passed in (default localStorage) so the tests can use a plain object.

const KEY = 'hub:profile-ok'

const local = () => { try { return globalThis.localStorage || null } catch { return null } }

/** True when this device has already settled this person's record (see above). */
export function profileKnown(uid, storage = local()) {
  if (!uid || !storage) return false
  try { return storage.getItem(KEY) === uid } catch { return false }
}

/** Remembers `uid` once its record is settled: only when it has a team. Returns whether it did. */
export function rememberProfile(uid, profile, storage = local()) {
  if (!uid || !storage || !String(profile?.team || '').trim()) return false
  try { storage.setItem(KEY, uid); return true } catch { return false } // private mode: just waits each load
}
