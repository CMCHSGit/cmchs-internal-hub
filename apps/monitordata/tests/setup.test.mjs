// Setup (units, colours, names, order: src/setup.js), the derived trend resolutions (src/resample.js) and the
// Excel writer (src/xlsx.js). Made-up values only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETUP, bodyUnit, cleanSetup, converter, inOrder } from '../src/setup.js'
import { resample } from '../src/resample.js'
import { colName, crc32, xlsx, zip } from '../src/xlsx.js'

const withUnits = (u) => cleanSetup({ units: { ...DEFAULT_SETUP.units, ...u } })

test('units convert only where Mindray’s Setup offers it, and back again', () => {
  const f = converter('°C', 'TEMP', withUnits({ temp: '°F' }), 1)
  assert.equal(f.unit, '°F'); assert.equal(f.f(37), 98.6); assert.ok(Math.abs(f.back(98.6) - 37) < 1e-9)
  const k = converter('mmHg', 'NIBP', withUnits({ nibp: 'kPa' }))
  assert.equal(k.unit, 'kPa'); assert.equal(k.f(120).toFixed(1), '16.0')
  assert.equal(converter('mmHg', 'IBP', withUnits({ nibp: 'kPa', ibp: 'mmHg' })).changed, false) // NIBP's unit isn't IBP's
  const pc = converter('mmHg', 'CO2', cleanSetup({ units: { co2: '%' }, atm: 760 }))
  assert.equal(pc.f(38).toFixed(1), '5.0')
  assert.equal(converter('bpm', 'ECG', withUnits({ temp: '°F' })).changed, false)
  assert.equal(bodyUnit('height', withUnits({ height: 'inch' })).f(254), 100)
  assert.equal(bodyUnit('weight', withUnits({ weight: 'lb' })).f(45.359237).toFixed(1), '100.0')
  assert.equal(bodyUnit('weight', DEFAULT_SETUP).unit, 'kg')
})

test('Mindray’s other units (IBP, gas, CCO SVR) convert the same way', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`)
  const ibp = converter('mmHg', 'IBP', withUnits({ ibp: 'cmH2O' }))
  assert.equal(ibp.unit, 'cmH2O'); near(ibp.f(100), 135.95); near(ibp.back(ibp.f(87)), 87)
  near(converter('%', 'AG O2', withUnits({ agO2: 'kPa' })).f(21), 21.28) // 21 % of 760 mmHg
  assert.equal(converter('%', 'AG CO2', withUnits({ agCo2: '%' })).changed, false)
  near(converter('Ds/cm5', 'CCO', withUnits({ svr: 'kPa·s/L' })).f(1200), 120)
  // a setup kept before these units existed gets their defaults, and other groups are left alone
  assert.equal(cleanSetup({ units: { nibp: 'kPa' } }).units.ibp, DEFAULT_SETUP.units.ibp)
  assert.equal(converter('mmHg', 'Other', withUnits({ nibp: 'kPa', ibp: 'kPa' })).changed, false)
})

test('a stored setup is cleaned: unknown units, colours and sizes fall back to the defaults', () => {
  const s = cleanSetup({ units: { temp: 'K', nibp: 'kPa' }, colours: { ecg: '#00ff00', resp: 'red', evil: '#000000' }, atm: 5, hospital: 'x'.repeat(500), order: ['HR', 3] })
  assert.equal(s.units.temp, '°C'); assert.equal(s.units.nibp, 'kPa')
  assert.deepEqual(s.colours, { ecg: '#00ff00' })
  assert.equal(s.atm, 760); assert.equal(s.hospital.length, 120); assert.deepEqual(s.order, ['HR'])
  assert.deepEqual(cleanSetup(null), DEFAULT_SETUP)
  assert.equal(s.monitor, 'human') // a human monitor unless the person chose vet
  assert.equal(cleanSetup({ monitor: 'vet' }).monitor, 'vet')
  assert.equal(cleanSetup({ monitor: 'horse' }).monitor, 'human')
})

test('trend parameters in the person’s order, the rest after in their own order', () => {
  const items = ['HR', 'PVCs', 'RR', 'SpO2'].map(key => ({ key }))
  assert.deepEqual(inOrder(items, ['SpO2', 'RR']).map(i => i.key), ['SpO2', 'RR', 'HR', 'PVCs'])
  assert.equal(inOrder(items, []), items)
})

test('a coarser resolution takes the latest reading at or before each step, on the clock, and leaves gaps empty', () => {
  const t0 = Date.UTC(2031, 2, 4, 9, 0, 30)
  // a reading every minute 09:00:30 to 09:11:30, the monitor off, then one at 09:20:00
  const secs = [...Array.from({ length: 12 }, (_, k) => k * 60), 1170]
  const times = Float64Array.from(secs.map(s => t0 + s * 1000))
  const hr = Float64Array.from(secs.map((s, k) => (k < 12 ? 60 + k : 80)))
  const flags = Uint8Array.from(secs.map(s => (s === 240 ? 1 : 0)))
  const r = resample({ interval: 60, times, values: { HR: hr }, flags: { HR: flags } }, 300)
  assert.deepEqual([...r.times].map(t => new Date(t).toISOString().slice(11, 16)), ['09:05', '09:10', '09:15', '09:20'])
  assert.deepEqual([...r.values.HR].map(v => (Number.isNaN(v) ? null : v)), [64, 69, null, 80]) // 09:15: monitor off
  assert.deepEqual([...r.flags.HR], [1, 0, 0, 0])
  assert.equal(resample({ times: new Float64Array(0), values: {}, flags: {} }, 300), null)
})

test('Excel: a stored zip with the sheet, numbers as numbers and text as text', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(colName(0), 'A'); assert.equal(colName(25), 'Z'); assert.equal(colName(26), 'AA'); assert.equal(colName(701), 'ZZ')
  const z = zip([{ name: 'a.txt', data: 'hello' }])
  const dv = new DataView(z.buffer, z.byteOffset, z.length)
  assert.equal(dv.getUint32(0, true), 0x04034b50)
  assert.equal(dv.getUint32(z.length - 22, true), 0x06054b50) // end of central directory
  const book = xlsx([['Time', 'HR'], ['09:00:00', '72'], ['09:01:00', '<b>']], 'Trends')
  const text = new TextDecoder().decode(book)
  for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) assert.ok(text.includes(part), part)
  assert.match(text, /<c r="B2"[^>]*><v>72<\/v><\/c>/)
  assert.ok(text.includes('&lt;b&gt;'))
  assert.ok(!text.includes('<b>'))
})
