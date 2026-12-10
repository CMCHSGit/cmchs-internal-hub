// One read of the whole `users` collection, shared by everything on the start-up path that wants it.
//
// Until this existed, the home page's "who's where" (today.js) and the Asks panel and header badge
// (asks.js) each downloaded the entire roster on their own, at the same moment, on every page load.
// Whoever asks first starts the read; anyone asking within the next half minute gets the same one.
// Callers only read the snapshot's docs, never change it.
//
// A failed read is forgotten at once, so the next caller tries again rather than inheriting the error.
// Takes Firestore's functions and database as arguments (as the callers already hold them), so this file
// imports nothing and can be tested without Firebase.

const SHARE_MS = 30_000
let shared = null // { at, promise }

/** The `users` collection's snapshot: one read, however many places ask within SHARE_MS. */
export function loadRoster(fs, db, now = Date.now()) {
  if (shared && now - shared.at < SHARE_MS) return shared.promise
  const mine = { at: now, promise: fs.getDocs(fs.collection(db, 'users')) }
  mine.promise.catch(() => { if (shared === mine) shared = null })
  shared = mine
  return mine.promise
}

/** Forgets the shared read (the tests; and anything that has just changed a user and wants a fresh roster). */
export function forgetRoster() { shared = null }
