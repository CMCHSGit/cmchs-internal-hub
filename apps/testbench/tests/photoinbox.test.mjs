// npm test --prefix apps/testbench — the Photos tab: photos sent from a phone to the PC (src/photoInbox.js, PhotoSend.jsx, PhotoInbox.jsx, photoInbox-firebase.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  DEFAULT_KEEP, DEFAULT_SIZE, KEEP, MAX_BYTES, MAX_KEEP_DAYS, MAX_PARTS, MAX_PER_SEND, MAX_THUMB_CHARS, PART_CHARS, SIZES, TYPES,
  bytesLabel, cleanName, expiredPhotos, fileName, fitSize, isExpired, keepUntil, keepsLabel, nameOf, partsFor, photosLink, sizeOf, splitParts, tooBig, totalBytes, visiblePhotos,
} from '../src/photoInbox.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const DAY = 24 * 60 * 60 * 1000

test('the sizes are as Outlook offers: Small, Medium, Large, Original; Medium is the default', () => {
  assert.deepEqual(SIZES.map((s) => [s.id, s.px]), [['small', 640], ['medium', 1024], ['large', 1600], ['original', 0]])
  assert.equal(DEFAULT_SIZE, 'medium')
  assert.equal(sizeOf('large').px, 1600)
  assert.equal(sizeOf('nonsense').id, 'medium', 'a bad saved choice is the default')
  assert.equal(sizeOf(undefined).id, 'medium')
})

test('a photo is fitted to the long side and never made bigger; Original is left alone', () => {
  assert.deepEqual(fitSize(4000, 3000, 1024), { w: 1024, h: 768, scaled: true })
  assert.deepEqual(fitSize(3000, 4000, 1024), { w: 768, h: 1024, scaled: true }, 'upright: the long side is the height')
  assert.deepEqual(fitSize(800, 600, 1024), { w: 800, h: 600, scaled: false }, 'smaller than the size: not enlarged')
  assert.deepEqual(fitSize(4000, 3000, 0), { w: 4000, h: 3000, scaled: false }, 'Original')
  assert.deepEqual(fitSize(4000, 3000, 640), { w: 640, h: 480, scaled: true })
  assert.deepEqual(fitSize(10000, 10, 640), { w: 640, h: 1, scaled: true }, 'a sliver keeps at least a pixel')
  assert.deepEqual(fitSize(0, 0, 640), { w: 0, h: 0, scaled: false })
})

test('the time to keep a photo is chosen, with a week as the default, and can never be for ever', () => {
  assert.deepEqual(KEEP.map((k) => k.days), [1, 3, 7, 30])
  assert.equal(DEFAULT_KEEP, 7)
  assert.ok(KEEP.every((k) => k.days <= MAX_KEEP_DAYS) && MAX_KEEP_DAYS < 31, 'inside the rules’ 31 days')
  const now = Date.UTC(2026, 11, 1, 2, 0, 0)
  assert.equal(keepUntil(1, now), now + DAY)
  assert.equal(keepUntil(30, now), now + 30 * DAY)
  assert.equal(keepUntil(7, now), now + 7 * DAY)
  for (const bad of [0, -3, 31, 365, NaN, 'abc', undefined, null]) assert.equal(keepUntil(bad, now), now + DEFAULT_KEEP * DAY, `${bad} is the default`)
})

test('a photo is expired from the moment it expires; expired ones are hidden and picked out for deleting', () => {
  const now = Date.UTC(2026, 11, 8, 0, 0, 0)
  const list = [
    { id: 'a', createdAt: 1, expiresAt: now + 1000 },
    { id: 'b', createdAt: 3, expiresAt: now },
    { id: 'c', createdAt: 2, expiresAt: now - 5 },
    { id: 'd', createdAt: 5, expiresAt: now + DAY },
  ]
  assert.equal(isExpired(list[0], now), false)
  assert.equal(isExpired(list[1], now), true, 'at the moment itself')
  assert.equal(isExpired(list[2], now), true)
  assert.equal(isExpired(null, now), false)
  assert.deepEqual(visiblePhotos(list, now).map((p) => p.id), ['d', 'a'], 'newest first, expired gone')
  assert.deepEqual(expiredPhotos(list, now).map((p) => p.id), ['b', 'c'])
  assert.deepEqual(visiblePhotos(undefined, now), [])
})

test('the PC says when a photo goes: a date, or today with the time', () => {
  const now = Date.UTC(2026, 11, 1, 1, 0, 0) // 1 Dec 2026, 2pm in Auckland
  assert.equal(keepsLabel(now + 7 * DAY, now), 'Kept until 8 Dec')
  assert.match(keepsLabel(now + 2 * 60 * 60 * 1000, now), /^Kept until today, /)
  assert.equal(keepsLabel(0, now), '')
})

test('sizes are said in KB and MB, and a send’s total adds up', () => {
  assert.equal(bytesLabel(340 * 1024), '340 KB')
  assert.equal(bytesLabel(1.5 * 1024 * 1024), '1.5 MB')
  assert.equal(bytesLabel(10), '1 KB')
  assert.equal(totalBytes([{ bytes: 100 }, { bytes: 250 }, {}, null]), 350)
  assert.equal(totalBytes(undefined), 0)
})

test('a picture is split into parts a Firestore document can hold, and put back together', () => {
  assert.deepEqual(splitParts(''), [''])
  assert.equal(splitParts('a'.repeat(PART_CHARS)).length, 1)
  const parts = splitParts('b'.repeat(PART_CHARS * 2 + 5))
  assert.deepEqual(parts.map((p) => p.length), [PART_CHARS, PART_CHARS, 5])
  assert.equal(parts.join(''), 'b'.repeat(PART_CHARS * 2 + 5))
  assert.ok(PART_CHARS <= 700000, 'the rules’ limit')
})

test('the parts a photo needs follow base64’s four characters to three bytes, and the biggest photo fits the most parts', () => {
  assert.equal(partsFor(1), 1)
  assert.equal(partsFor(500000), 1)
  assert.equal(partsFor(525000), 1) // 700,000 characters exactly
  assert.equal(partsFor(525001), 2)
  assert.equal(partsFor(2 * 1024 * 1024), 4)
  assert.ok(partsFor(MAX_BYTES) <= MAX_PARTS, `${partsFor(MAX_BYTES)} parts for the biggest photo`)
  assert.equal(partsFor(MAX_BYTES), 16)
})

test('a photo that is empty or too big is turned away with a plain reason', () => {
  assert.equal(tooBig(180000, 'IMG_1.jpg'), '')
  assert.equal(tooBig(MAX_BYTES, 'IMG_1.jpg'), '')
  assert.match(tooBig(MAX_BYTES + 1, 'IMG_1.jpg'), /IMG_1\.jpg is 8\.0 MB\. Photos can be up to 8\.0 MB: choose a smaller size\./)
  assert.match(tooBig(0, 'IMG_1.jpg'), /is empty/)
})

test('a photo’s name: its own, made safe, else a dated one', () => {
  assert.equal(cleanName('IMG_2041.jpg'), 'IMG_2041.jpg')
  assert.equal(cleanName('a/b\\c:d*e?"f<g>h|i.jpg'), 'a b c d e f g h i.jpg', 'nothing that is a folder or odd in a file name')
  assert.equal(cleanName('x'.repeat(300)).length, 200)
  assert.equal(cleanName(null), '')
  const at = Date.UTC(2026, 11, 1, 1, 32, 0) // 2:32pm on 1 Dec in Auckland
  assert.equal(fileName(at, 1), 'photo-2026-12-01-1432-1.jpg')
  assert.equal(fileName(at, 3, 'image/png'), 'photo-2026-12-01-1432-3.png')
  assert.equal(fileName(at, 2, 'image/webp'), 'photo-2026-12-01-1432-2.webp')
  assert.equal(nameOf({ name: 'Rack 4.jpg', createdAt: at }, 2), 'Rack 4.jpg')
  assert.equal(nameOf({ name: '', createdAt: at, type: 'image/jpeg' }, 2), 'photo-2026-12-01-1432-2.jpg')
})

test('the phone opens the Photos tab', () => {
  assert.equal(photosLink('https://internal.chsnz.co.nz'), 'https://internal.chsnz.co.nz/testbench/?tab=photos')
  assert.equal(new URLSearchParams(photosLink().split('?')[1]).get('tab'), 'photos')
})

test('the limits in the page are the limits in the rules', () => {
  const rules = read('../../../rules/firestore.rules')
  const block = rules.slice(rules.indexOf('match /photoInbox/{uid}/shots/{pid}'), rules.indexOf('match /benchTests/{id}'))
  assert.ok(block.includes(`d.bytes <= ${MAX_BYTES}`), 'bytes')
  assert.ok(block.includes(`d.parts <= ${MAX_PARTS}`), 'parts')
  assert.ok(block.includes(`d.data.size() <= ${PART_CHARS}`), 'characters in a part')
  assert.ok(block.includes(`d.thumb.size() <= ${MAX_THUMB_CHARS}`), 'thumbnail')
  assert.ok(block.includes('duration.value(31') && MAX_KEEP_DAYS < 31, 'the longest time to keep')
  for (const t of TYPES) assert.ok(block.includes(`'${t}'`), `${t} is allowed`)
  assert.ok(!block.includes('svg') && !block.includes('html'), 'nothing that could run as a page')
  for (const s of SIZES) assert.ok(block.includes(`'${s.id}'`), `${s.id} is a size the rules know`)
  assert.ok(block.includes('request.auth.uid == uid'), 'only the person')
  assert.ok(MAX_PER_SEND >= 1 && MAX_PER_SEND <= 30)
  const fb = read('../src/photoInbox-firebase.js')
  for (const k of ['name', 'type', 'w', 'h', 'bytes', 'parts', 'thumb', 'size', 'by', 'createdAt', 'expiresAt']) assert.ok(block.includes(`'${k}'`), `${k} is in the rule`)
  assert.ok(/name: String\(p\.name \|\| ''\)\.slice\(0, 200\) \|\| 'photo', type: p\.type, w: p\.w, h: p\.h, bytes: p\.bytes, parts: parts\.length, thumb: p\.thumb,/.test(fb), 'what is written is what the rule lists')
  assert.ok(fb.includes("createdAt: serverTimestamp(), expiresAt"), 'sent time from the server, expiry from the chosen days')
})

test('every photo and part carries an expiry, a photo’s parts go before it, and what has expired is deleted', () => {
  const fb = read('../src/photoInbox-firebase.js')
  assert.ok(fb.includes('{ data, expiresAt }'), 'a part carries the expiry (for the TTL policy)')
  assert.ok(fb.indexOf('batch.commit(), 90000') < fb.indexOf('await withTimeout(setDoc('), 'parts first, the photo last: one in the list is whole')
  assert.ok(fb.includes('export async function purgeExpired') && fb.includes('expiredPhotos(list, now)'))
  const inbox = read('../src/PhotoInbox.jsx')
  assert.ok(inbox.includes('purgeExpired(uid, list)'), 'opening the tab deletes what has expired')
  assert.ok(inbox.includes('visiblePhotos(photos, now)'), 'and it is hidden at once')
})

test('it is wired: the Photos tab (?tab=photos) on the PC and the phone, the panel is the person’s own, sends are logged without names', () => {
  const section = read('../src/section.jsx')
  assert.ok(section.includes("t === 'photos'") && section.includes("tab === 'photos' && ("))
  assert.ok(section.includes('<PhotoInbox user={user} onChanged={photosChanged} />') && section.includes('<PhotoSend onSend={user ? sendOnePhoto : null} onDone={photosSent} />'))
  assert.ok(section.includes("`Sent ${n} photo${n === 1 ? '' : 's'} to the PC`"), 'counts only')
  assert.ok(read('../src/PhotoInbox.jsx').includes('watchPhotos(uid'))
  const fb = read('../src/photoInbox-firebase.js')
  assert.ok(fb.includes("collection(firestore(), 'photoInbox', String(uid), 'shots')"), 'under the person’s user id')
  assert.ok(!/customer|serial/i.test(fb.replace(/\/\*[\s\S]*?\*\//g, '')), 'nothing about a customer or unit')
})

test('the phone page offers what was asked: take, choose several, a size, how long to keep, and sends to the PC', () => {
  const send = read('../src/PhotoSend.jsx')
  assert.ok(send.includes('capture="environment"'), 'take a photo')
  assert.ok(/accept="image\/\*" multiple/.test(send), 'choose many')
  assert.ok(send.includes('SIZES.map') && send.includes('KEEP.map'), 'a size and how long to keep them')
  assert.ok(send.includes('Keep on the PC for'))
  assert.ok(send.includes('Send to my PC') || send.includes('to my PC'))
  assert.ok(send.includes('Keep patient details out of the photos'), 'the patient-information reminder')
})
