/* The Photos tab: photos taken or chosen on a phone, shrunk if the person wants, and sent to their own place on the PC for a time they pick.
   Like the MAC reader's inbox (macInbox.js) it is the signed-in person's own: whoever is signed in on the phone sees the photos on the
   PC where they are signed in, nobody else does.

   Stored in Firestore like Asks' photos and files (apps/asks/src/photos.js, files.js): no Firebase Storage, by design.

     photoInbox/{uid}/shots/{id}              what it is, a small thumbnail, when it was sent and when it expires
     photoInbox/{uid}/shots/{id}/shotParts/{0..15}  { data, expiresAt }  the picture as base64, PART_CHARS at most each

   The list on the PC reads only the small first documents (with their thumbnails); the parts are read when a photo is opened or downloaded.
   Every photo has an `expiresAt`: the page hides what has expired and deletes it, and a Firestore TTL policy on `expiresAt` (collection groups
   `shots` and `shotParts`, set up in the Firebase console: rules/README.md) removes anything nobody opened again.
   Pure (no React, no Firebase, no DOM), so the tests run it; the browser work is photoPrep.js, the Firestore side photoInbox-firebase.js. */

/** The sizes offered, as Outlook does: a long side in pixels, or the photo as the camera took it. */
export const SIZES = [
  { id: 'small', label: 'Small', px: 640, note: 'a quick look, the smallest to send' },
  { id: 'medium', label: 'Medium', px: 1024, note: 'reads a label or a screen' },
  { id: 'large', label: 'Large', px: 1600, note: 'more detail, bigger' },
  { id: 'original', label: 'Original size', px: 0, note: 'as the camera took it (keeps where it was taken)' },
]
export const DEFAULT_SIZE = 'medium'

/** How long a photo stays on the PC after it is sent: the person picks. Never longer than MAX_KEEP_DAYS (the rules allow 31). */
export const KEEP = [
  { days: 1, label: '1 day' },
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 30, label: '30 days' },
]
export const DEFAULT_KEEP = 7
export const MAX_KEEP_DAYS = 30

export const MAX_BYTES = 8 * 1024 * 1024 // one photo, as sent (the rules hold the same limit)
export const MAX_PER_SEND = 20
export const PART_CHARS = 700000 // base64 characters in one part: under the 1 MB a Firestore document holds
export const MAX_PARTS = 16 // 8 MB is 11,184,812 base64 characters
export const THUMB_PX = 240
export const MAX_THUMB_CHARS = 30000
export const TYPES = ['image/jpeg', 'image/png', 'image/webp'] // what can be sent as it is; anything else (HEIC…) is made a JPEG first

const DAY = 24 * 60 * 60 * 1000
const known = (id) => SIZES.find((s) => s.id === id) || SIZES.find((s) => s.id === DEFAULT_SIZE)

/** The size choice (a bad or missing one is the default). */
export const sizeOf = (id) => known(id)

/** What size the photo is sent at: { w, h, scaled }. `px` is the long side to fit in; 0 (Original) or a photo already smaller is left alone: never made bigger. */
export function fitSize(w, h, px) {
  const long = Math.max(w, h)
  if (!px || !long || long <= px) return { w, h, scaled: false }
  const k = px / long
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), scaled: true }
}

/** When a photo sent `now` expires, in ms. Days outside 1–MAX_KEEP_DAYS (or not a number) are the default. */
export function keepUntil(days, now = Date.now()) {
  const d = Number.isFinite(+days) && +days >= 1 && +days <= MAX_KEEP_DAYS ? Math.floor(+days) : DEFAULT_KEEP
  return now + d * DAY
}

export const isExpired = (photo, now = Date.now()) => !!photo && photo.expiresAt > 0 && photo.expiresAt <= now

const nzDate = (ms, opts) => new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', ...opts }).format(new Date(ms))
/** "Kept until 8 Dec" / "Kept until today, 3:40 pm": what the PC says under a photo. */
export function keepsLabel(expiresAt, now = Date.now()) {
  if (!expiresAt) return ''
  const sameDay = nzDate(expiresAt, { dateStyle: 'short' }) === nzDate(now, { dateStyle: 'short' })
  return sameDay ? `Kept until today, ${nzDate(expiresAt, { hour: 'numeric', minute: '2-digit' })}` : `Kept until ${nzDate(expiresAt, { day: 'numeric', month: 'short' })}`
}
/** "1 Dec, 2:32 pm": when it was sent. */
export const sentLabel = (ms) => (ms ? nzDate(ms, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')

/** "1.2 MB", "340 KB". */
export function bytesLabel(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
export const totalBytes = (list) => (list || []).reduce((n, x) => n + (x?.bytes || 0), 0)

/** Base64 in parts small enough for one Firestore document each. */
export function splitParts(b64) {
  const out = []
  for (let i = 0; i < b64.length; i += PART_CHARS) out.push(b64.slice(i, i + PART_CHARS))
  return out.length ? out : ['']
}
/** How many parts a photo of this many bytes needs (base64 is 4 characters for every 3 bytes). */
export const partsFor = (bytes) => Math.max(1, Math.ceil((4 * Math.ceil(bytes / 3)) / PART_CHARS))

/** Whether a photo of this size can be sent: '' when it can, else a plain reason. */
export function tooBig(bytes, name = 'That photo') {
  if (!bytes) return `${name} is empty.`
  if (bytes > MAX_BYTES) return `${name} is ${bytesLabel(bytes)}. Photos can be up to ${bytesLabel(MAX_BYTES)}: choose a smaller size.`
  return ''
}

/** A safe file name for a photo that came off the phone: "photo-2026-12-01-1432-1.jpg". `n` is its place in the send. */
export function fileName(sentMs, n, type = 'image/jpeg') {
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
  const p = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(sentMs || Date.now())).reduce((o, x) => ({ ...o, [x.type]: x.value }), {})
  return `photo-${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}-${n}.${ext}`
}

/** A name from the phone made safe to keep and to download as: no folders, nothing odd, at most 200 characters; empty when nothing is left. */
export const cleanName = (name) => String(name || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)

/** A photo's name on the PC: the one it came with, else the dated one. */
export const nameOf = (photo, n = 1) => cleanName(photo?.name) || fileName(photo?.createdAt, n, photo?.type)

/** What is shown for photos, newest first, with what has expired left out. */
export function visiblePhotos(list, now = Date.now()) {
  return (list || []).filter((p) => !isExpired(p, now)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}
/** What has expired and can be deleted. */
export const expiredPhotos = (list, now = Date.now()) => (list || []).filter((p) => isExpired(p, now))

/** The address the phone opens: this tab. */
export const photosLink = (origin = '') => `${origin}/testbench/?tab=photos`
