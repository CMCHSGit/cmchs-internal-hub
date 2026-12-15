// The one Cloud Storage for internal.chsnz.co.nz. Transfer keeps a file's bytes
// here (photoInbox/{uid}/{id}); the inbox record, including when it expires,
// stays in Firestore. Pictures that fit the old 8 MB path do not come here.
//
// The test copy (npm run dev:emulators) points Storage at 127.0.0.1:9199.
// scripts/emulators.mjs starts Auth and Firestore only, so a file upload in
// that mode fails until the Storage emulator is started too. Pictures and
// notes still use Firestore.
import { getApp } from 'firebase/app'
import { connectStorageEmulator, getStorage } from 'firebase/storage'

const emulators = typeof import.meta.env !== 'undefined' && import.meta.env.DEV === true && import.meta.env.VITE_EMULATORS === 'true'

let storage = null

/** Cloud Storage for the site's one Firebase app. */
export function fileStorage(app = getApp()) {
  if (storage) return storage
  storage = getStorage(app)
  if (emulators) {
    try { connectStorageEmulator(storage, '127.0.0.1', 9199) } catch { /* already connected */ }
  }
  return storage
}
