// npm test -w apps/equipment — the camera on Add assets and the item form: what a scan puts in the asset number and
// serial number boxes (model.js readGs1, assetNoFromLabel, serialFromScan, scanFill), and a photo of the network screen
// into the Device ID and MAC boxes (networkFill); and where the camera reader looks (scan-area.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ADD_FIELDS, assetNoFromLabel, gtinOk, labelUrl, networkFill, readGs1, scanFill, serialFromScan } from '../src/model.js'
import { readScreenText } from '../../../shared/macRead.js'
import { GUIDE, guideArea, middleIn, photoPieces, visibleArea } from '../src/scan-area.js'

const GS = '\x1D'
const GTIN = '06936074300002' // check digit right
// A maker's UDI as the scanner gives it: ZXing reads the leading FNC1 as a GS too, and GS ends each variable part.
const UDI = `${GS}01${GTIN}11260722${GS}21FC8-67000024A`

test('a GTIN\'s check digit is checked', () => {
  assert.equal(gtinOk(GTIN), true)
  assert.equal(gtinOk('06936074300003'), false)
  assert.equal(gtinOk('0693607430000'), false)
})

test('a maker\'s GS1 barcode is read into its parts, however it comes', () => {
  const want = { gtin: GTIN, serial: 'FC8-67000024A', lot: '', made: '2026-07-22', expiry: '' }
  assert.deepEqual(readGs1(UDI), want)
  assert.deepEqual(readGs1(`01${GTIN}1126072221FC8-67000024A`), want, 'no GS: the serial runs to the end')
  assert.deepEqual(readGs1(`]d201${GTIN}11260722${GS}21FC8-67000024A`), want, 'a symbology prefix')
  assert.deepEqual(readGs1(`(01)${GTIN}(11)260722(21)FC8-67000024A`), want, 'as printed')
  assert.deepEqual(readGs1(`https://id.example.com/01/${GTIN}/21/FC8-67000024A?11=260722`), want, 'a Digital Link address')
  // a lot before the serial, ended by GS; an expiry; a month-only date (day 00) is the 1st
  assert.deepEqual(readGs1(`01${GTIN}17280100${GS}10LOT7${GS}21AB12`), { gtin: GTIN, serial: 'AB12', lot: 'LOT7', made: '', expiry: '2028-01-01' })
  assert.equal(readGs1(`01${GTIN}11261399`).made, '', 'no 13th month')
})

test('a plain code isn\'t taken for a GS1 one', () => {
  assert.equal(readGs1('FC8-67000024A'), null)
  assert.equal(readGs1('0112345678901234XYZ'), null, 'starts 01 but the GTIN doesn\'t check')
  assert.equal(readGs1('100568'), null)
  assert.equal(readGs1(labelUrl('100568')), null)
  assert.equal(readGs1(''), null)
})

test('the asset number box: a CHS label\'s link, or the number an older label holds', () => {
  assert.deepEqual(assetNoFromLabel(labelUrl('100568')), { no: '100568' })
  assert.deepEqual(assetNoFromLabel('100568'), { no: '100568' })
  assert.deepEqual(assetNoFromLabel(['FC8-67000024A', labelUrl('100568')]), { no: '100568' }, 'the label\'s link wins')
  assert.deepEqual(assetNoFromLabel(['FC8-67000024A', '100568']), { no: '100568' }, 'then a code shaped like an asset number')
  assert.match(assetNoFromLabel(UDI).problem, /maker’s barcode/)
  assert.match(assetNoFromLabel('https://www.mindray.com/x').problem, /web address/)
})

test('the serial number box: the serial from a maker\'s barcode, or a plain code less an SN in front', () => {
  assert.deepEqual(serialFromScan(UDI), { serial: 'FC8-67000024A', made: '2026-07-22' })
  assert.deepEqual(serialFromScan(['115-090792-00', UDI]), { serial: 'FC8-67000024A', made: '2026-07-22' }, 'a GS1 serial wins')
  assert.deepEqual(serialFromScan('FC8-67000024A'), { serial: 'FC8-67000024A' })
  assert.deepEqual(serialFromScan('SN: FC8-67000024A'), { serial: 'FC8-67000024A' })
  assert.deepEqual(serialFromScan('S/N FC8-67000024A'), { serial: 'FC8-67000024A' })
  assert.deepEqual(serialFromScan('SN1234'), { serial: 'SN1234' }, 'SN with nothing after it is part of the serial')
  assert.deepEqual(serialFromScan(['FC8-67000024A', labelUrl('100568')]), { serial: 'FC8-67000024A' }, 'the CHS label beside it is passed over')
  assert.deepEqual(serialFromScan(['FC8-67000024A', '115-090792-00', 'FC8-67000024A']), { choices: ['FC8-67000024A', '115-090792-00'] }, 'two plain codes: which?')
  assert.match(serialFromScan(labelUrl('100568')).problem, /CHS asset label/)
  assert.match(serialFromScan(`01${GTIN}10LOT7`).problem, /no serial number/)
  assert.match(serialFromScan('https://www.mindray.com/x').problem, /web address/)
})

test('a scan fills the boxes: Manufactured from the barcode only when empty, never the asset number as a serial', () => {
  assert.deepEqual(scanFill('CHSAssetNo', [labelUrl('100568')], {}), { set: { CHSAssetNo: '100568' } })
  assert.deepEqual(scanFill('SerialNo', [UDI], { MfgDate: '' }), { set: { SerialNo: 'FC8-67000024A', MfgDate: '2026-07-22' } })
  assert.deepEqual(scanFill('SerialNo', [UDI], { MfgDate: '2026-07-01' }), { set: { SerialNo: 'FC8-67000024A' } }, 'a date already there stays')
  assert.deepEqual(scanFill('BatterySerialNo', [UDI], {}), { set: { BatterySerialNo: 'FC8-67000024A' } }, 'a battery\'s date isn\'t the device\'s')
  assert.match(scanFill('SerialNo', ['100568'], { CHSAssetNo: '100568' }).problem, /CHS asset number/)
  assert.deepEqual(scanFill('SerialNo', ['100568', 'FC8-67000024A'], { CHSAssetNo: '100568' }), { set: { SerialNo: 'FC8-67000024A' } }, 'an older barcode label beside the serial: no question')
  assert.deepEqual(scanFill('SerialNo', ['100568', 'FC8-67000024A', '115-090792-00'], { CHSAssetNo: '100568' }), { choices: ['FC8-67000024A', '115-090792-00'] })
  assert.match(scanFill('SerialNo', [labelUrl('100568')], { CHSAssetNo: '100568' }).problem, /CHS asset label/)
})

// A photo of a Mindray's Maintenance › Device Location screen, as the text recognition gives it (shared/macRead.js).
const SCREEN = `| | Device Location | Waveform Setup 0 RG
DeviceID ~~ 00-0F-14-04-CC-54-95-D4 LL nn il
Device Name | | i EL
| WLAN MAC  08:9B:27:69:71:BA Le E . . a
| LANMAC  00:0F:14:54:95:D4 LL ili i`

test('a photo of the network screen fills the empty Device ID and MAC boxes', () => {
  const r = networkFill(readScreenText(SCREEN), {})
  assert.deepEqual(r.set, { DeviceID: '00-0F-14-04-CC-54-95-D4', LanMAC: '00:0F:14:54:95:D4', WlanMAC: '08:9B:27:69:71:BA' })
  assert.deepEqual(r.rows.map((x) => [x.field, x.status, x.fixed]), [['DeviceID', 'in', false], ['LanMAC', 'in', false], ['WlanMAC', 'in', false]])
  assert.equal(r.lanMatches, true)
  assert.deepEqual(r.others, [])
})

test('a box that already holds something else keeps it and is offered the read value; the same value written another way is the same', () => {
  const r = networkFill(readScreenText(SCREEN), { DeviceID: '000f1404cc5495d4', LanMAC: '00:0F:14:54:95:D8', WlanMAC: '' })
  assert.deepEqual(r.set, { WlanMAC: '08:9B:27:69:71:BA' })
  assert.deepEqual(r.rows.map((x) => [x.field, x.status, x.was]), [['DeviceID', 'same', '000f1404cc5495d4'], ['LanMAC', 'offer', '00:0F:14:54:95:D8'], ['WlanMAC', 'in', '']])
})

test('one MAC with no label of its own is taken as the LAN MAC, marked to check; nothing read fills nothing', () => {
  const r = networkFill(readScreenText('Network\n08:9B:27:69:71:BA'), {})
  assert.deepEqual(r.set, { LanMAC: '08:9B:27:69:71:BA' })
  assert.equal(r.rows[0].fixed, true)
  assert.deepEqual(networkFill(readScreenText('nothing here'), {}), { set: {}, rows: [], others: [], lanMatches: null })
  assert.deepEqual(networkFill(null), { set: {}, rows: [], others: [], lanMatches: null })
})

test('Add assets has the LAN and WLAN MAC boxes, after the Device ID', () => {
  assert.deepEqual(ADD_FIELDS.slice(ADD_FIELDS.indexOf('DeviceID'), ADD_FIELDS.indexOf('DeviceID') + 3), ['DeviceID', 'LanMAC', 'WlanMAC'])
})

// Where the camera reader looks (scan-area.js, used by Scanner.jsx with barcodes).
test('the guide box is the middle of what the view shows of the camera\'s picture', () => {
  // a 1080p picture in a 4:3 view 400 wide: the view shows the middle 1440 of the 1920 width
  assert.deepEqual(visibleArea(1920, 1080, 400, 300), { x: 240, y: 0, w: 1440, h: 1080 })
  assert.deepEqual(guideArea(1920, 1080, 400, 300), { x: 384, y: 243, w: 1152, h: 594 })
  // an iPhone held upright gives the picture upright: the view shows a band across its middle
  assert.deepEqual(visibleArea(1080, 1920, 400, 300), { x: 0, y: 555, w: 1080, h: 810 })
  assert.deepEqual(guideArea(1080, 1920, 400, 300, GUIDE), { x: 108, y: 737, w: 864, h: 446 })
  assert.deepEqual(visibleArea(1280, 720, 0, 0), { x: 0, y: 0, w: 1280, h: 720 }, 'no view size yet: the whole picture')
})

test('a code read by the browser counts only when its middle is in the box', () => {
  const box = { x: 384, y: 243, w: 1152, h: 594 }
  assert.equal(middleIn({ x: 800, y: 500, width: 300, height: 60 }, box), true)
  assert.equal(middleIn({ x: 100, y: 500, width: 300, height: 60 }, box), false, 'off to the side')
  assert.equal(middleIn({ x: 800, y: 900, width: 300, height: 60 }, box), false, 'below the box')
  assert.equal(middleIn({ x: 100, y: 100, width: 10, height: 10 }, null), true, 'no box (the Scan page): every code')
})

test('a photo is read in pieces at full detail that cover all of it', () => {
  const pieces = photoPieces(3024, 4032)
  assert.equal(pieces.length, 7)
  assert.deepEqual(pieces[0], { x: 605, y: 1210, w: 1814, h: 1613, scale: 1 }, 'the middle first')
  const bands = pieces.slice(1, 6)
  assert.equal(bands[0].y, 0)
  assert.equal(bands.at(-1).y + bands.at(-1).h, 4032, 'down to the bottom')
  for (let i = 1; i < bands.length; i++) assert.ok(bands[i].y <= bands[i - 1].y + bands[i - 1].h - 4032 / 8 + 1, 'each overlaps the last by an eighth')
  assert.ok(bands.every((b) => b.w === 3024 && b.scale === 1), 'whole width, full detail')
  assert.equal(Math.round(pieces[6].h * pieces[6].scale), 1200, 'last, the whole photo smaller')
  assert.equal(pieces[6].whole, true)
  assert.ok(photoPieces(8000, 6000).every((p) => p.w * p.h * p.scale ** 2 <= 4e6 + 1), 'a big photo is read no bigger than the cap')
  assert.deepEqual(photoPieces(0, 0), [])
})
