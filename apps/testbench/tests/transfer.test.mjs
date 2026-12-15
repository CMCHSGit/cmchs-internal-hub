// npm test --prefix apps/testbench — the Transfer tab: photos, pasted screenshots and text sent from one of a person's devices to the others
// (src/transfer.js, TransferSend.jsx, TransferInbox.jsx, transfer-firebase.js). It began as the Photos tab.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  DEFAULT_KEEP, DEFAULT_SIZE, KEEP, MAX_BYTES, MAX_FILE_BYTES, MAX_INBOX_BYTES, MAX_KEEP_DAYS, MAX_PARTS, MAX_PER_SEND, MAX_THUMB_CHARS, PART_CHARS, SIZES, TEXT_MAX, TYPES,
  bytesLabel, charsLabel, cleanName, cleanText, deviceOf, expiredItems, fileName, fileProblem, fitSize, fromLabel, isExpired, keepUntil, keepsLabel, kindOf, linkParts,
  nameForType, nameOf, noteFileName, overQuota, partsFor, previewOf, screenshotName, sendsAsFile, sentSummary, sharedKind, sizeOf, splitParts, textProblem, tooBig, totalBytes, transferLink, visibleItems, waitingBytes,
} from '../src/transfer.js'
import { shareText } from '../../../shared/share-queue.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const DAY = 24 * 60 * 60 * 1000

test('the sizes are as Outlook offers: Small, Medium, Large, Original; Medium is the default', () => {
  assert.deepEqual(SIZES.map((s) => [s.id, s.px]), [['small', 640], ['medium', 1024], ['large', 1600], ['original', 0]])
  assert.equal(DEFAULT_SIZE, 'medium')
  assert.equal(sizeOf('large').px, 1600)
  assert.equal(sizeOf('nonsense').id, 'medium', 'a bad saved choice is the default')
  assert.equal(sizeOf(undefined).id, 'medium')
})

test('a picture is fitted to the long side and never made bigger; Original is left alone', () => {
  assert.deepEqual(fitSize(4000, 3000, 1024), { w: 1024, h: 768, scaled: true })
  assert.deepEqual(fitSize(3000, 4000, 1024), { w: 768, h: 1024, scaled: true }, 'upright: the long side is the height')
  assert.deepEqual(fitSize(800, 600, 1024), { w: 800, h: 600, scaled: false }, 'smaller than the size: not enlarged')
  assert.deepEqual(fitSize(4000, 3000, 0), { w: 4000, h: 3000, scaled: false }, 'Original')
  assert.deepEqual(fitSize(3840, 2160, 1600), { w: 1600, h: 900, scaled: true }, 'a 4K screenshot')
  assert.deepEqual(fitSize(10000, 10, 640), { w: 640, h: 1, scaled: true }, 'a sliver keeps at least a pixel')
  assert.deepEqual(fitSize(0, 0, 640), { w: 0, h: 0, scaled: false })
})

test('the time to keep an item is chosen, with a week as the default, and can never be for ever', () => {
  assert.deepEqual(KEEP.map((k) => k.days), [1, 3, 7, 30])
  assert.equal(DEFAULT_KEEP, 7)
  assert.ok(KEEP.every((k) => k.days <= MAX_KEEP_DAYS) && MAX_KEEP_DAYS < 31, 'inside the rules’ 31 days')
  const now = Date.UTC(2026, 11, 1, 2, 0, 0)
  assert.equal(keepUntil(1, now), now + DAY)
  assert.equal(keepUntil(30, now), now + 30 * DAY)
  for (const bad of [0, -3, 31, 365, NaN, 'abc', undefined, null]) assert.equal(keepUntil(bad, now), now + DEFAULT_KEEP * DAY, `${bad} is the default`)
})

test('an item is expired from the moment it expires; expired ones are hidden and picked out for deleting', () => {
  const now = Date.UTC(2026, 11, 8, 0, 0, 0)
  const list = [
    { id: 'a', createdAt: 1, expiresAt: now + 1000 },
    { id: 'b', createdAt: 3, expiresAt: now },
    { id: 'c', createdAt: 2, expiresAt: now - 5 },
    { id: 'd', createdAt: 5, expiresAt: now + DAY, kind: 'text' },
  ]
  assert.equal(isExpired(list[0], now), false)
  assert.equal(isExpired(list[1], now), true, 'at the moment itself')
  assert.equal(isExpired(null, now), false)
  assert.deepEqual(visibleItems(list, now).map((p) => p.id), ['d', 'a'], 'newest first, expired gone, notes and pictures together')
  assert.deepEqual(expiredItems(list, now).map((p) => p.id), ['b', 'c'])
  assert.deepEqual(visibleItems(undefined, now), [])
})

test('the page says when an item goes: a date, or today with the time', () => {
  const now = Date.UTC(2026, 11, 1, 1, 0, 0) // 1 Dec 2026, 2pm in Auckland
  assert.equal(keepsLabel(now + 7 * DAY, now), 'Kept until 8 Dec')
  assert.match(keepsLabel(now + 2 * 60 * 60 * 1000, now), /^Kept until today, /)
  assert.equal(keepsLabel(0, now), '')
})

test('sizes are said in KB and MB, and a send’s total adds up', () => {
  assert.equal(bytesLabel(340 * 1024), '340 KB')
  assert.equal(bytesLabel(1.5 * 1024 * 1024), '1.5 MB')
  assert.equal(totalBytes([{ bytes: 100 }, { bytes: 250 }, {}, null]), 350)
  assert.equal(totalBytes(undefined), 0)
})

test('a picture is split into parts a Firestore document can hold, and the biggest fits the most parts', () => {
  assert.deepEqual(splitParts(''), [''])
  const parts = splitParts('b'.repeat(PART_CHARS * 2 + 5))
  assert.deepEqual(parts.map((p) => p.length), [PART_CHARS, PART_CHARS, 5])
  assert.ok(PART_CHARS <= 700000, 'the rules’ limit')
  assert.equal(partsFor(1), 1)
  assert.equal(partsFor(525000), 1)
  assert.equal(partsFor(525001), 2)
  assert.equal(partsFor(MAX_BYTES), 16)
  assert.ok(partsFor(MAX_BYTES) <= MAX_PARTS)
})

test('a picture that is empty or too big is turned away with a plain reason', () => {
  assert.equal(tooBig(180000, 'IMG_1.jpg'), '')
  assert.equal(tooBig(MAX_BYTES, 'IMG_1.jpg'), '')
  assert.match(tooBig(MAX_BYTES + 1, 'IMG_1.jpg'), /IMG_1\.jpg is 8\.0 MB\. Photos can be up to 8\.0 MB: choose a smaller size\./)
  assert.match(tooBig(0, 'IMG_1.jpg'), /is empty/)
})

test('names: dated for a photo, a screenshot or a note; a picture’s own name is made safe and given the ending it really has', () => {
  const at = Date.UTC(2026, 11, 1, 1, 32, 0) // 2:32pm on 1 Dec in Auckland
  assert.equal(fileName(at, 1), 'photo-2026-12-01-1432-1.jpg')
  assert.equal(fileName(at, 3, 'image/png'), 'photo-2026-12-01-1432-3.png')
  assert.equal(screenshotName(at, 2), 'screenshot-2026-12-01-1432-2.png')
  assert.equal(noteFileName(at, 4), 'note-2026-12-01-1432-4.txt')
  assert.equal(cleanName('IMG_2041.jpg'), 'IMG_2041.jpg')
  assert.equal(cleanName('a/b\\c:d*e?"f<g>h|i.jpg'), 'a b c d e f g h i.jpg')
  assert.equal(cleanName('x'.repeat(300)).length, 200)
  // a PNG made a JPEG (Small, Medium, Large) is not left called .png
  assert.equal(nameForType('screenshot-2026-12-01-1432-1.png', 'image/jpeg'), 'screenshot-2026-12-01-1432-1.jpg')
  assert.equal(nameForType('IMG_1.JPEG', 'image/jpeg'), 'IMG_1.JPEG', 'already a JPEG')
  assert.equal(nameForType('IMG_1.heic', 'image/jpeg'), 'IMG_1.jpg', 'a HEIC made a JPEG')
  assert.equal(nameForType('Rack 4', 'image/png'), 'Rack 4.png', 'no ending at all')
  assert.equal(nameForType('', 'image/png'), '')
  assert.equal(nameForType('photo.v2.PNG', 'image/png'), 'photo.v2.PNG')
  assert.equal(nameOf({ name: 'Rack 4.png', type: 'image/jpeg', createdAt: at }, 2), 'Rack 4.jpg')
  assert.equal(nameOf({ name: '', createdAt: at, type: 'image/jpeg' }, 2), 'photo-2026-12-01-1432-2.jpg')
  assert.equal(nameOf({ kind: 'text', text: 'hi', createdAt: at }, 5), 'note-2026-12-01-1432-5.txt', 'a note downloads as a text file')
})

test('text is kept as typed, with plain line ends and no control characters, and a note has a limit', () => {
  assert.equal(cleanText('  a\r\nb\rc\u0000d\u0007e\tf \n'), 'a\nb\ncde\tf')
  assert.equal(cleanText(null), '')
  assert.equal(cleanText('   \n  '), '')
  assert.equal(textProblem('hello'), '')
  assert.equal(textProblem('x'.repeat(TEXT_MAX)), '')
  assert.match(textProblem('x'.repeat(TEXT_MAX + 1)), /50,001 characters\. A note can be up to 50,000/)
  assert.match(textProblem('  '), /no text to send/)
  assert.equal(TEXT_MAX, 50000, 'the rules’ limit')
})

test('a note’s card shows its first lines, with … when there is more', () => {
  assert.equal(previewOf('one\ntwo\nthree'), 'one\ntwo\nthree')
  assert.equal(previewOf('1\n2\n3\n4\n5\n6\n7'), '1\n2\n3\n4\n5…')
  assert.equal(previewOf('x'.repeat(500), 5, 20), `${'x'.repeat(20)}…`)
  assert.equal(previewOf(''), '')
  assert.equal(charsLabel(1), '1 character')
  assert.equal(charsLabel(1234), '1,234 characters')
})

test('web addresses in a note become links, and only web addresses', () => {
  assert.deepEqual(linkParts('see https://example.com/a?b=1 now'), [{ text: 'see ' }, { text: 'https://example.com/a?b=1', url: 'https://example.com/a?b=1' }, { text: ' now' }])
  assert.deepEqual(linkParts('(http://x.co/path).'), [{ text: '(' }, { text: 'http://x.co/path', url: 'http://x.co/path' }, { text: ').' }], 'not the bracket and full stop after it')
  assert.deepEqual(linkParts('no links here'), [{ text: 'no links here' }])
  assert.deepEqual(linkParts(''), [])
  const bad = linkParts('javascript:alert(1) and data:text/html,<b>x</b> and ftp://x.org')
  assert.ok(bad.every((s) => !s.url), 'never javascript:, data: or other schemes')
  assert.equal(linkParts('https://a.co https://b.co').filter((s) => s.url).length, 2)
})

test('items are told apart: a note has kind text; a file stays a file; what was sent before notes was a picture; the device is kept', () => {
  assert.equal(kindOf({ kind: 'text' }), 'text')
  assert.equal(kindOf({ kind: 'image' }), 'image')
  assert.equal(kindOf({ kind: 'file' }), 'file')
  assert.equal(kindOf({}), 'image')
  assert.equal(kindOf(null), 'image')
  assert.equal(nameOf({ kind: 'file', name: 'label.pdf', createdAt: Date.UTC(2026, 11, 1, 1, 32) }, 1), 'label.pdf')
  assert.equal(deviceOf(true), 'phone')
  assert.equal(deviceOf(false), 'pc')
  assert.equal(fromLabel('phone'), 'from your phone')
  assert.equal(fromLabel('pc'), 'from your PC')
  assert.equal(fromLabel(''), '', 'older items do not say')
})

test('a phone opens Transfer, and the old Photos address still does', () => {
  assert.equal(transferLink('https://internal.chsnz.co.nz'), 'https://internal.chsnz.co.nz/transfer/')
  const section = read('../src/section.jsx')
  assert.ok(section.includes("t === 'transfer' || t === 'photos'"), '?tab=photos (QR codes already opened) is recognised')
  assert.ok(section.includes('location.replace(`/transfer/'), 'and it is sent to /transfer/')
  assert.ok(!section.includes("tab === 'transfer'"), 'the bench no longer has a Transfer tab')
})

test('a file can be 1 GB, and pictures and files waiting together can be 1 GB', () => {
  assert.equal(MAX_FILE_BYTES, 1024 * 1024 * 1024)
  assert.equal(MAX_INBOX_BYTES, MAX_FILE_BYTES)
  assert.equal(bytesLabel(MAX_FILE_BYTES), '1.0 GB')
  assert.equal(fileProblem(0, 'a.pdf'), 'a.pdf is empty.')
  assert.equal(fileProblem(MAX_FILE_BYTES, 'a.pdf'), '')
  assert.match(fileProblem(MAX_FILE_BYTES + 1, 'a.pdf'), /a\.pdf is 1\.0 GB\. A file can be up to 1\.0 GB\./)
  assert.equal(overQuota(0, MAX_INBOX_BYTES), '')
  assert.match(overQuota(1, MAX_INBOX_BYTES), /already holding/)
  assert.equal(waitingBytes([{ kind: 'image', bytes: 10 }, { kind: 'file', bytes: 20 }, { kind: 'text', bytes: 999 }, { kind: 'file', bytes: 5, expiresAt: 1 }], 100), 30)
  assert.equal(sendsAsFile({ type: 'image/jpeg', size: MAX_BYTES + 1 }, 'original'), true)
  assert.equal(sendsAsFile({ type: 'image/jpeg', size: MAX_BYTES }, 'original'), false)
  assert.equal(sendsAsFile({ type: 'image/jpeg', size: MAX_BYTES + 1 }, 'medium'), false)
  assert.equal(sharedKind({ type: 'application/pdf', size: 100 }, 'medium'), 'file')
  assert.equal(sharedKind({ type: 'image/jpeg', size: 100 }, 'medium'), 'photo')
  assert.equal(sharedKind({ type: 'image/jpeg', size: MAX_BYTES + 1 }, 'original'), 'file')
  assert.equal(sharedKind({ type: 'image/jpeg', size: 50 * 1024 * 1024 }, 'medium'), 'file', 'a picture too big to shrink on the phone is sent as a file')
  assert.equal(sentSummary({ photos: 1, files: 2, notes: 1 }), 'Sent 1 picture and 2 files and 1 note to the other devices')
  assert.equal(sentSummary({}), '')
})

test('a share’s words are joined once, and the Android share target posts them to Transfer', () => {
  assert.equal(shareText({ title: 'Hello', text: 'Hello', url: 'https://example.com' }), 'Hello\nhttps://example.com')
  assert.equal(shareText({ title: '  ', text: '', url: '' }), '')
  const manifest = read('../../../apps/hub/public/manifest.webmanifest')
  assert.ok(manifest.includes('"/share-target"') && manifest.includes('"method": "POST"') && manifest.includes('"name": "media"'))
  const sw = read('../../../apps/hub/src/sw.js')
  assert.ok(sw.includes("'/share-target'") && sw.includes('saveShare') && sw.includes("?shared=1") && sw.includes('|transfer|'))
  const page = read('../src/transfer-section.jsx')
  assert.ok(page.includes('drainShares') && page.includes('sharedKind') && page.includes("app: 'transfer'"))
})

test('the limits in the page are the limits in the rules', () => {
  const rules = read('../../../rules/firestore.rules')
  const block = rules.slice(rules.indexOf('match /photoInbox/{uid}/shots/{pid}'), rules.indexOf('match /benchTests/{id}'))
  assert.ok(block.includes(`d.bytes <= ${MAX_BYTES}`), 'bytes')
  assert.ok(block.includes(`d.parts <= ${MAX_PARTS}`), 'parts')
  assert.ok(block.includes(`d.data.size() <= ${PART_CHARS}`), 'characters in a part')
  assert.ok(block.includes(`d.thumb.size() <= ${MAX_THUMB_CHARS}`), 'thumbnail')
  assert.ok(block.includes(`d.text.size() <= ${TEXT_MAX}`), 'characters in a note')
  assert.ok(block.includes('duration.value(31') && MAX_KEEP_DAYS < 31, 'the longest time to keep')
  for (const t of TYPES) assert.ok(block.includes(`'${t}'`), `${t} is allowed`)
  assert.ok(!block.includes('svg') && !block.includes('html'), 'nothing that could run as a page')
  for (const s of SIZES) assert.ok(block.includes(`'${s.id}'`), `${s.id} is a size the rules know`)
  assert.ok(block.includes("d.kind == 'text'") && block.includes("d.kind == 'image'") && block.includes("['phone', 'pc']"), 'kinds and devices')
  assert.ok(block.includes('(isShot() || isNote() || isFile(uid, pid))'))
  assert.ok(block.includes('isSignedIn() && request.auth.uid == uid'), 'anyone signed in')
  assert.ok(!block.includes('canBench()'), 'not only a Bench team')
  assert.ok(block.includes('1073741824'), 'a file can be 1 GB')
  assert.ok(block.includes('request.auth.uid == uid'), 'only the person')
  assert.ok(MAX_PER_SEND >= 1 && MAX_PER_SEND <= 30)
  const fb = read('../src/transfer-firebase.js')
  for (const k of ['name', 'type', 'w', 'h', 'bytes', 'parts', 'thumb', 'size', 'by', 'createdAt', 'expiresAt', 'kind', 'from', 'text']) assert.ok(block.includes(`'${k}'`), `${k} is in the rules`)
  assert.ok(/name: String\(p\.name \|\| ''\)\.slice\(0, 200\) \|\| 'photo', type: p\.type, w: p\.w, h: p\.h, bytes: p\.bytes, parts: parts\.length, thumb: p\.thumb,/.test(fb), 'what is written for a picture is what the rule lists')
  assert.ok(fb.includes("kind: 'text', text: cleanText(text), from: thisDevice(), by:"), 'and for a note')
  assert.ok(fb.includes("kind: 'file'") && fb.includes('storagePath: path') && fb.includes('uploadBytesResumable') && fb.includes('deleteObject'), 'a file is stored, and removed again if the record is refused')
  assert.ok(fb.includes('overQuota'), 'pictures and files share the waiting total')
})

test('pictures keep working under the rules published before notes: the old shape is sent when the new one is refused', () => {
  const fb = read('../src/transfer-firebase.js')
  assert.ok(fb.includes("{ ...base, kind: 'image', from: thisDevice() }"), 'the new shape first')
  assert.ok(fb.includes("if (e?.code !== 'permission-denied') throw e") && fb.includes('await withTimeout(setDoc(doc(shots(uid), id), base), 30000)'), 'then the old one, only when refused')
})

test('every item carries an expiry, a picture’s parts go before it, and what has expired is deleted', () => {
  const fb = read('../src/transfer-firebase.js')
  assert.ok(fb.includes('{ data, expiresAt }'), 'a part carries the expiry (for the TTL policy)')
  assert.ok(fb.indexOf('batch.commit(), 90000') < fb.indexOf('await withTimeout(setDoc(doc(shots(uid), id)'), 'parts first, the picture last: one in the list is whole')
  assert.ok(fb.includes('expiresAt: Timestamp.fromMillis(keepUntil(keepDays))'), 'a note has one too')
  assert.ok(fb.includes('export async function purgeExpired') && fb.includes('expiredItems(list, now)'))
  assert.ok(fb.includes("if (kindOf(item) === 'image') for"), 'a note has no parts to remove')
  const inbox = read('../src/TransferInbox.jsx')
  assert.ok(inbox.includes('purgeExpired(uid, list)'), 'opening the tab deletes what has expired')
  assert.ok(inbox.includes('visibleItems(items, now)'), 'and it is hidden at once')
})

test('it is wired: Transfer is its own page, the panel is the person’s own, sends are logged without content', () => {
  const section = read('../src/transfer-section.jsx')
  assert.ok(section.includes('<TransferInbox user={user} onChanged={transferChanged} />') && section.includes('onSendPhoto={user ? sendOnePhoto : null}') && section.includes('onSendFile={user ? sendOneFile : null}') && section.includes('onSendText={user ? sendOneNote : null}'))
  assert.ok(section.includes('sentSummary'), 'counts only')
  assert.ok(!/logActivity\([^)]*\b(text|note\.text|file\.name)\b/.test(section.replace(/\/\/.*$/gm, '')), 'a note’s words and a file’s name are never logged')
  assert.ok(read('../src/TransferInbox.jsx').includes('watchItems(uid'))
  assert.ok(read('../src/TransferInbox.jsx').includes("kindOf(p) === 'file'"), 'a file is not opened as a picture')
  const fb = read('../src/transfer-firebase.js')
  assert.ok(fb.includes("collection(firestore(), 'photoInbox', String(uid), 'shots')"), 'under the person’s user id, in the collections the TTL policies cover')
  assert.ok(fb.includes('loadItem') && fb.includes('getBlob'), 'a file is downloaded from Storage')
  assert.ok(!/customer|serial/i.test(fb.replace(/\/\*[\s\S]*?\*\//g, '')), 'nothing about a customer or unit')
  const app = read('../../../apps/hub/src/App.jsx')
  assert.ok(app.includes("loadSection('transfer')") && app.includes("section === 'transfer'"))
})

test('the send page offers what was asked: take or choose pictures, paste a screenshot, drop files, type text, a size, how long to keep', () => {
  const send = read('../src/TransferSend.jsx')
  assert.ok(send.includes('capture="environment"'), 'take a photo')
  assert.ok(/accept="image\/\*" multiple/.test(send), 'choose many')
  assert.ok(send.includes('Choose files') && send.includes('onSendFile'), 'files as well as pictures')
  assert.ok(send.includes('acceptFiles'), 'a drop can be a file')
  assert.ok(send.includes("document.addEventListener('paste'") && send.includes('cd.files'), 'Ctrl+V a screenshot')
  assert.ok(send.includes("cd.getData('text/plain')"), 'Ctrl+V text')
  assert.ok(send.includes('onDrop='), 'drop files')
  assert.ok(send.includes('<textarea') && send.includes('Send text'), 'type text')
  assert.ok(send.includes('SIZES.map') && send.includes('KEEP.map') && send.includes('Keep for'), 'a size and how long to keep')
  assert.ok(send.includes('screenshotName('), 'a pasted screenshot is named, not "image.png"')
  assert.ok(send.includes('Keep patient details and passwords out of it'), 'the patient-information reminder')
  assert.ok(send.includes('touchDevice()') && send.includes('{touch && ('), 'Take a photo only where there is a camera to take it with')
})

test('a note’s links open safely: new tab, no opener', () => {
  const inbox = read('../src/TransferInbox.jsx')
  assert.ok(inbox.includes('target="_blank" rel="noopener noreferrer"'))
  assert.ok(inbox.includes('linkParts(item.text)'))
})
