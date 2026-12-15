/* The Transfer tab (it began as Photos): photos, pasted screenshots and text sent from one of a person's devices to the others for a time they pick
   (a photo taken on the phone to read on the PC, a screenshot or a link pasted on the PC to open on the phone). Photos and screenshots are shrunk
   if the person wants. Like the MAC reader's inbox (macInbox.js) it is the signed-in person's own: whoever is signed in sees what was sent from
   any device where they are signed in, nobody else does.

   A picture that fits (JPEG, PNG or WebP, MAX_BYTES) is stored in Firestore like Asks' photos. A file, or an Original picture over that, is
   stored in Cloud Storage; the inbox record stays in Firestore and is what expires.

     photoInbox/{uid}/shots/{id}                     a picture (kind 'image': what it is, a small thumbnail, when it was sent and when it
                                                     expires), a note (kind 'text': the text itself, up to TEXT_MAX characters) or a file
                                                     (kind 'file': its name, type, size and storagePath)
     photoInbox/{uid}/shots/{id}/shotParts/{0..15}   a picture's { data, expiresAt }: the picture as base64, PART_CHARS at most each
     photoInbox/{uid}/{id}                           a file's bytes in Cloud Storage (the same id). The page deletes the object when the
                                                     record expires; a 31-day lifecycle on that prefix is the backstop (rules/README.md)

   (The names are from when it held only photos; they stay, so the Firestore TTL policies and the published rules still apply.) The list reads only
   the small first documents; a picture's parts, or a file's object, are read when it is opened or downloaded. Every item has an `expiresAt`: the
   page hides what has expired and deletes it (the stored file too), and a Firestore TTL policy on `expiresAt` (collection groups `shots` and
   `shotParts`, set up in the Google Cloud console: rules/README.md) removes a record nobody opened again.
   Pure (no React, no Firebase, no DOM), so the tests run it; the browser work is photoPrep.js, the Firestore side transfer-firebase.js. */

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

export const MAX_BYTES = 8 * 1024 * 1024 // one photo stored in Firestore, as sent (the rules hold the same limit)
export const MAX_FILE_BYTES = 1024 * 1024 * 1024 // one file in Cloud Storage (the storage rules hold the same limit)
export const MAX_INBOX_BYTES = 1024 * 1024 * 1024 // pictures and files waiting for one person, notes not counted
export const MAX_SHRINK_BYTES = 40 * 1024 * 1024 // above this, shrinking a picture on the phone is likely to run out of memory: send the file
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

/** "1.0 GB", "1.2 MB", "340 KB". */
export function bytesLabel(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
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

/** Whether a photo of this size can be stored as a picture: '' when it can, else a plain reason. */
export function tooBig(bytes, name = 'That photo') {
  if (!bytes) return `${name} is empty.`
  if (bytes > MAX_BYTES) return `${name} is ${bytesLabel(bytes)}. Photos can be up to ${bytesLabel(MAX_BYTES)}: choose a smaller size.`
  return ''
}

/** Whether a file of this size can be sent: '' when it can, else a plain reason. */
export function fileProblem(bytes, name = 'That file') {
  if (!bytes) return `${name} is empty.`
  if (bytes > MAX_FILE_BYTES) return `${name} is ${bytesLabel(bytes)}. A file can be up to ${bytesLabel(MAX_FILE_BYTES)}.`
  return ''
}

/** '' when `add` more bytes still fit under what is already waiting, else a plain reason. Notes are not part of `waiting`. */
export function overQuota(waiting, add) {
  const have = Number.isFinite(+waiting) && +waiting > 0 ? +waiting : 0
  const more = Number.isFinite(+add) && +add > 0 ? +add : 0
  if (have + more <= MAX_INBOX_BYTES) return ''
  return `Your other devices are already holding ${bytesLabel(have)}. Sending this would go past ${bytesLabel(MAX_INBOX_BYTES)} waiting: remove something, or wait until it expires.`
}

/** An Original JPEG, PNG or WebP over the photo limit is sent as a file, so the camera’s own bytes are kept. */
export function sendsAsFile(file, sizeId) {
  return sizeOf(sizeId).id === 'original' && TYPES.includes(file?.type) && (file?.size || 0) > MAX_BYTES
}

/** How a shared file is sent: 'photo' (shrunk into the picture store) or 'file' (Cloud Storage). A picture too big to shrink on the phone goes as a file. */
export function sharedKind(file, sizeId = DEFAULT_SIZE) {
  if (!/^image\//.test(file?.type || '')) return 'file'
  if ((file?.size || 0) > MAX_SHRINK_BYTES) return 'file'
  if (sendsAsFile(file, sizeId)) return 'file'
  return 'photo'
}

const EXT = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }
const stamp = (ms) => {
  const p = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms || Date.now())).reduce((o, x) => ({ ...o, [x.type]: x.value }), {})
  return `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}`
}

/** A safe dated file name: "photo-2026-12-01-1432-1.jpg" (`prefix` photo, screenshot or note). `n` is its place in the send. */
export const fileName = (sentMs, n, type = 'image/jpeg', prefix = 'photo') => `${prefix}-${stamp(sentMs)}-${n}.${EXT[type] || 'jpg'}`
/** What a screenshot pasted from the clipboard is called (the browser calls every one "image.png"). */
export const screenshotName = (ms, n) => fileName(ms, n, 'image/png', 'screenshot')
/** What a note is called when it is downloaded: "note-2026-12-01-1432-1.txt". */
export const noteFileName = (ms, n) => `note-${stamp(ms)}-${n}.txt`

/** A name from a device made safe to keep and to download as: no folders, nothing odd, at most 200 characters; empty when nothing is left. */
export const cleanName = (name) => String(name || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)

/** The name with the ending the picture really has: a PNG made a JPEG (Small, Medium, Large) is "….jpg", not "….png". */
export function nameForType(name, type) {
  const want = EXT[type] || 'jpg'
  const n = cleanName(name)
  if (!n) return ''
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(n)
  if (!m) return `${n}.${want}`
  const have = m[1].toLowerCase()
  if (have === want || (want === 'jpg' && have === 'jpeg')) return n
  return `${n.slice(0, -m[0].length)}.${want}`
}

/** 'text' for a note, 'file' for a stored file, else 'image' (what was sent before notes had no kind). */
export const kindOf = (item) => (item?.kind === 'text' ? 'text' : item?.kind === 'file' ? 'file' : 'image')

/** An item's name on the screen and when downloaded: a note's dated .txt, a file's own name, a picture's own name, else the dated one. */
export function nameOf(item, n = 1) {
  const kind = kindOf(item)
  if (kind === 'text') return noteFileName(item?.createdAt, n)
  if (kind === 'file') return cleanName(item?.name) || `file-${stamp(item?.createdAt)}-${n}`
  return nameForType(item?.name, item?.type) || fileName(item?.createdAt, n, item?.type)
}

/** Bytes of pictures and files still waiting (notes and what has expired do not count). */
export function waitingBytes(list, now = Date.now()) {
  return (list || []).reduce((n, item) => (item && kindOf(item) !== 'text' && !isExpired(item, now) ? n + (Number(item.bytes) || 0) : n), 0)
}

/** The activity-log line for a send: counts only, '' when nothing was sent. */
export function sentSummary({ photos = 0, files = 0, notes = 0 } = {}) {
  const parts = [
    photos && `${photos} picture${photos === 1 ? '' : 's'}`,
    files && `${files} file${files === 1 ? '' : 's'}`,
    notes && `${notes} note${notes === 1 ? '' : 's'}`,
  ].filter(Boolean)
  return parts.length ? `Sent ${parts.join(' and ')} to the other devices` : ''
}

export const TEXT_MAX = 50000 // characters in one note (the rules hold the same limit)
/** Text as it will be kept: line ends made plain, control characters (but not new lines and tabs) dropped, space trimmed off the ends. '' when nothing is left. */
export const cleanText = (text) => String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
/** Whether a note can be sent: '' when it can, else a plain reason. */
export function textProblem(text) {
  const t = cleanText(text)
  if (!t) return 'There is no text to send yet.'
  if (t.length > TEXT_MAX) return `That is ${t.length.toLocaleString('en-NZ')} characters. A note can be up to ${TEXT_MAX.toLocaleString('en-NZ')}: split it, or save it as a file.`
  return ''
}
/** The first lines of a note for its card: at most `lines` lines and `chars` characters, with … when there is more. */
export function previewOf(text, lines = 5, chars = 220) {
  const t = cleanText(text)
  const cut = t.split('\n').slice(0, lines).join('\n')
  const short = cut.length > chars ? cut.slice(0, chars).trimEnd() : cut
  return short.length < t.length ? `${short}…` : short
}
/** A note cut into pieces so web addresses can be links: [{ text }, { text, url }, …]. Only http and https addresses become links (never javascript: or anything
    else), without the full stop, comma or bracket that ended the sentence. */
export function linkParts(text) {
  const s = String(text ?? '')
  const out = []
  let last = 0
  for (const m of s.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    const url = m[0].replace(/[.,;:!?)\]}>'"]+$/, '')
    if (!url || url.length <= 8) continue
    if (m.index > last) out.push({ text: s.slice(last, m.index) })
    out.push({ text: url, url })
    last = m.index + url.length
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out
}
export const charsLabel = (n) => `${(n || 0).toLocaleString('en-NZ')} character${n === 1 ? '' : 's'}`

/** Which device an item was sent from: a touch screen is the phone. */
export const deviceOf = (coarse) => (coarse ? 'phone' : 'pc')
/** "from your phone" / "from your PC"; nothing for what was sent before the device was kept. */
export const fromLabel = (from) => (from === 'phone' ? 'from your phone' : from === 'pc' ? 'from your PC' : '')

/** What is shown, newest first, with what has expired left out. */
export function visibleItems(list, now = Date.now()) {
  return (list || []).filter((p) => !isExpired(p, now)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}
/** What has expired and can be deleted. */
export const expiredItems = (list, now = Date.now()) => (list || []).filter((p) => isExpired(p, now))

/** The address a phone opens. (An old Test Bench link or QR code with `?tab=transfer` or `?tab=photos` still lands here: section.jsx.) */
export const transferLink = (origin = '') => `${origin}/transfer/`
