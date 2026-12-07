// npm test -w apps/equipment — the camera on Add assets and the item form: what a scan puts in the asset number and
// serial number boxes (model.js readGs1, assetNoFromLabel, serialFromScan, scanFill), and a photo of the network screen
// into the Device ID and MAC boxes (networkFill).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ADD_FIELDS, assetNoFromLabel, gtinOk, labelUrl, networkFill, readGs1, scanFill, serialFromScan } from '../src/model.js'
import { readScreenText } from '../../../shared/macRead.js'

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
