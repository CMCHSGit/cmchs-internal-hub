// The uMec export decoder, on made-up files (tests/fixture.mjs). Run: npm test --prefix apps/monitordata
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDesp, readRecord } from '../src/umec/desp.js'
import { parseModules, trendLayout } from '../src/umec/modules.js'
import { trendColumns, parseTrend, combineTrends } from '../src/umec/trend.js'
import { parseEvents, eventSnapshot, eventWaves, levelName, limitOf, listedByMindray, priorityOf, typeOf, ARR_NAMES } from '../src/umec/events.js'
import { oleDate, parseNibp, parseInfo } from '../src/umec/records.js'
import { findPatients, openPatient, summarisePatient } from '../src/umec/export.js'
import { paramFor } from '../src/umec/labels.js'
import { desp, record, moduleFile, trendFile, eventFile, nibpFile, fileOf } from './fixture.mjs'

// A small monitor: ECG (HR, PVCs, one ST lead), RESP, TEMP (x10), SpO2 with a 32-bit PI (x1000) and two unused
// instances, PR, NIBP (S/M/D twice, its time in places 4 and 5), and a module nobody has named.
const NIBP = [12523, 12522, 12521, 12572, 12572, 12572, 12572, 12572, 12523, 12522, 12521].map(id => ({ id }))
NIBP[3] = { id: 12572, init: 0 }
const MODS = [
  { slot: 4, type: 11709, inst: [{ params: [{ id: 11718 }, { id: 11722 }, { id: 11751, init: -1000, scale: 100 }], waves: [{ id: 11788, rate: 256 }] }] },
  { slot: 5, type: 13122, inst: [{ params: [{ id: 13123 }], waves: [{ id: 13129, rate: 256 }] }] },
  { slot: 6, type: 13422, inst: [{ params: [{ id: 13423, scale: 10 }, { id: 13424, scale: 10 }, { id: 13426, scale: 10 }] }] },
  { slot: 7, type: 13300, inst: [
    { params: [{ id: 13303 }, { id: 13302 }, { id: 14760, type: 2, scale: 1000 }], waves: [{ id: 13323, rate: 60 }] },
    { params: [{ id: 13303 }, { id: 13302 }, { id: 14760, type: 2, scale: 1000 }] },
    { params: [{ id: 13303 }] },
  ] },
  { slot: 8, type: 12819, inst: [{ params: [{ id: 13302 }] }] },
  { slot: 9, type: 12520, inst: [{ params: NIBP }] },
  { slot: 11, type: 12148, inst: [{ params: [{ id: 12187 }, { id: 12185 }] }] },
]
const T0 = Date.UTC(2031, 2, 4, 9, 0, 0) / 1000 // made up: 4 Mar 2031 09:00 on the monitor's clock
const nibpAt = T0 + 30
const row = (t, extra = {}) => ({ t, v: { '4.0': 72, '4.1': 0, '5.0': 18, '6.0': 368, '6.1': 371, '7.0': 97, '7.1': 72, '7.2': 1350, '8.0': 72, '9.4': nibpAt & 0xffff, '9.5': nibpAt >>> 16, '9.8': 118, '9.9': 90, '9.10': 76, ...extra } })

test('a descriptor gives each field its size and place, and a record is read through it', () => {
  const d = desp([[1, 4], [2, 1], [16, 20], [80, 4], [80, 4, 1]])
  const p = parseDesp(d.file)
  assert.equal(p.length, 33)
  assert.deepEqual(p.fields.map(f => [f.id, f.off, f.idx]), [[1, 0, 0], [2, 4, 0], [16, 5, 0], [80, 25, 0], [80, 29, 1]])
  const r = readRecord(record(d, { 1: 1900000000, 2: 3, 16: 'HR Too Low', 80: 120, '80.1': -5 }), 0, p)
  assert.equal(r.unsigned(1), 1900000000)
  assert.equal(r.num(2), 3)
  assert.equal(r.text(16), 'HR Too Low')
  assert.equal(r.num(80, 1), -5)
  assert.equal(r.num(99), null)
  assert.throws(() => parseDesp(Buffer.alloc(600)), /not a Mindray/)
})

test('the module list: modules, every instance, parameters and waves', () => {
  const mods = parseModules(moduleFile(MODS))
  assert.equal(mods.length, 9) // SpO2 has three instances
  const spo2 = mods.filter(m => m.type === 13300)
  assert.deepEqual(spo2.map(m => m.params.length), [3, 3, 1])
  assert.deepEqual(spo2[0].params[2], { i: 2, id: 14760, type: 2, init: -100, scale: 1000 })
  assert.deepEqual(mods[0].waves, [{ i: 0, id: 11788, rate: 256, bytes: 2 }])
})

test('a trend record holds only the first instance of each module, a status byte before each', () => {
  const { entries, end } = trendLayout(parseModules(moduleFile(MODS)))
  const at = (slot, pos) => entries.find(e => e.mod.slot === slot && e.pos === pos).at
  assert.equal(at(4, 0), 10) // HR right after sequence, time, a spare byte and ECG's status byte
  assert.equal(at(5, 0), 10 + 9 + 1)
  assert.equal(at(8, 0), at(7, 2) + 5 + 1) // PI is 32-bit (5 bytes); SpO2's other two instances are not stored
  assert.equal(entries.filter(e => e.mod.type === 13300).length, 3)
  assert.equal(end, at(11, 1) + 3)
})

test('trend values come out in their units, and "no value" is NaN', () => {
  const mods = parseModules(moduleFile(MODS))
  const cols = trendColumns(mods)
  const t = parseTrend(trendFile(MODS, 1, [row(T0), row(T0 + 1, { '4.0': -100, '7.0': -100, '4.2': -12 })]), cols)
  assert.equal(t.interval, 1)
  assert.deepEqual([...t.times], [T0 * 1000, (T0 + 1) * 1000])
  assert.equal(t.values.HR[0], 72)
  assert.ok(isNaN(t.values.HR[1]))
  assert.equal(t.values.RR[0], 18)
  assert.equal(t.values.T1[0], 36.8)
  assert.equal(Math.round(t.values.T2[0] * 10), 371)
  assert.equal(t.values.SpO2[0], 97)
  assert.ok(isNaN(t.values.SpO2[1]))
  assert.equal(t.values.PI[0], 1.35)
  assert.equal(t.values.PR[0], 72)
  assert.ok(isNaN(t.values['ST-I'][0])) // its initial -1000
  assert.equal(t.values['ST-I'][1], -0.12) // -0.12 mV is a real ST value
  assert.equal(t.values['NIBP-S'][0], 118)
  assert.deepEqual(t.nibp.map(n => [n.t, n.S, n.M, n.D]), [[nibpAt * 1000, 118, 90, 76]]) // once, not once a record
  assert.ok(cols.cols.some(c => c.unnamed && c.label === 'Module 12148 · 12187'))
})

test('a trend whose record size does not match the module list is refused, not guessed', () => {
  const cols = trendColumns(parseModules(moduleFile(MODS)))
  assert.throws(() => parseTrend(trendFile(MODS, 1, [row(T0)], { spare: 12 }), cols), /don't match/)
})

test('resolutions combine: the finest where it exists, coarser ones only before it', () => {
  const cols = trendColumns(parseModules(moduleFile(MODS)))
  const m = parseTrend(trendFile(MODS, 60, [0, 1, 2, 3, 4].map(k => row(T0 + k * 60, { '4.0': 60 + k }))), cols)
  const s = parseTrend(trendFile(MODS, 1, [0, 1, 2].map(k => row(T0 + 180 + k, { '4.0': 90 }))), cols)
  const c = combineTrends([{ ...s }, { ...m }])
  assert.deepEqual([...c.times].map(x => x / 1000 - T0), [0, 60, 120, 180, 181, 182])
  assert.deepEqual([...c.values.HR], [60, 61, 62, 90, 90, 90])
  assert.deepEqual([...c.step], [60, 60, 60, 1, 1, 1])
})

const ALM = desp([[1, 4], [2, 1], [3, 4], [15, 4], [16, 64], [94, 4], [96, 4], [19, 4], [20, 4], [21, 4], [22, 1], [23, 1], [24, 1]])
const ARR = desp([[1, 4], [2, 1], [60, 4], [19, 4], [20, 4], [21, 4], [133, 4]])
const ecg = Array.from({ length: 4096 }, (_, k) => 2048 + (k % 256 < 8 ? 600 : 0))
const pleth = Array.from({ length: 960 }, (_, k) => 100 + Math.round(40 * Math.sin(k / 10)))

test('alarms: message, priority, limit, readings at that moment, and the waveform clip', () => {
  const mods = parseModules(moduleFile(MODS))
  const file = eventFile([
    { seq: 7, rec: record(ALM, { 1: T0 - 3600, 2: 3, 16: 'HR Too Low' }) }, // from an earlier patient: before admit
    { seq: 1, rec: record(ALM, { 1: T0 + 40, 2: 3, 15: 24, 16: 'NIBP-Dia Too High', 94: 70, 96: 1, 19: 118, 20: 90, 21: 76, 24: 3 }),
      snapshot: [[4, [[0, 72], [1, 0], [2, -1000]]], [6, [[0, 368]]], [9, []], [7, [[0, 97], [2, 1350]]]],
      waves: [{ slot: 4, idx: 0, label: 'II', rate: 256, samples: ecg }, { slot: 7, idx: 0, label: 'Pleth', rate: 60, samples: pleth }] },
  ], { admit: T0 - 10 })
  const list = parseEvents(file, parseDesp(ALM.file), 'alarm')
  assert.equal(list.length, 1)
  const ev = list[0]
  assert.equal(ev.text, 'NIBP-Dia Too High')
  assert.equal(levelName(ev.level), 'MED')
  assert.equal(levelName(1), 'Level 1')
  assert.equal(ev.limit, 70)
  assert.equal(ev.direction, 'high')
  assert.deepEqual(ev.nibp, [118, 90, 76])
  assert.deepEqual(ev.nibpFlags, [0, 0, 3])
  const snap = eventSnapshot(file, ev, mods)
  assert.deepEqual(snap.values.map(v => [v.label, v.value]), [['HR', 72], ['PVCs', 0], ['T1', 36.8], ['SpO2', 97], ['PI', 1.35]])
  const waves = eventWaves(file, ev, snap.end)
  assert.deepEqual(waves.map(w => [w.label, w.rate, w.samples.length, w.start]), [['II', 256, 4096, -8], ['Pleth', 60, 960, -8]])
  assert.equal(waves[0].samples[0], 2648)
})

test('the waveform clip is found whatever size the version gives its channel settings', () => {
  const file = eventFile([{ seq: 1, rec: record(ALM, { 1: T0, 2: 3, 16: 'RR Too High' }), waves: [{ slot: 5, idx: 0, label: 'Resp', rate: 256, samples: [1, 2, 3] }] }], { hdrLen: 40 })
  const ev = parseEvents(file, parseDesp(ALM.file), 'alarm')[0]
  const w = eventWaves(file, ev, eventSnapshot(file, ev, []).end)
  assert.deepEqual([...w[0].samples], [1, 2, 3])
})

test('arrhythmia events carry a code, not text', () => {
  const file = eventFile([{ seq: 1, rec: record(ARR, { 1: T0 + 5, 2: 3, 60: 23, 19: -100, 20: -100, 21: -100 }) }])
  const [ev] = parseEvents(file, parseDesp(ARR.file), 'arr')
  assert.equal(ev.code, 23)
  assert.equal(ev.text, '')
  assert.deepEqual(ev.nibp, [null, null, null])
})

test('levels: alarm field 2 = 3 is MED; an arrhythmia’s own priority is field 133, 6 and 7 = HIGH (ASYSTOLE, VFIB/VTAC)', () => {
  const file = eventFile([
    { seq: 1, rec: record(ARR, { 1: T0 + 5, 2: 3, 60: 1, 133: 6 }) },
    { seq: 2, rec: record(ARR, { 1: T0 + 9, 2: 3, 60: 22, 133: 3 }) },
    { seq: 3, rec: record(ARR, { 1: T0 + 12, 2: 3, 60: 2, 133: 7 }) },
  ])
  const [asys, other, vf] = parseEvents(file, parseDesp(ARR.file), 'arr')
  assert.equal(asys.level, 6); assert.equal(priorityOf(asys), 'HIGH'); assert.equal(levelName(asys), 'HIGH')
  assert.equal(ARR_NAMES[asys.code], 'ASYSTOLE')
  assert.equal(vf.level, 7); assert.equal(priorityOf(vf), 'HIGH'); assert.equal(ARR_NAMES[vf.code], 'VFIB/VTAC')
  assert.ok(listedByMindray(vf))
  assert.equal(priorityOf(other), ''); assert.equal(levelName(other), 'Level 3') // not matched on Mindray’s screen yet
  assert.equal(levelName({ kind: 'alarm', level: 3 }), 'MED')
  assert.equal(levelName(3), 'MED')
  assert.equal(levelName(1), 'Level 1')
  assert.equal(typeOf(asys), 'ARR Analysis')
  // Mindray's Alarm Review lists ASYSTOLE and every parameter alarm, but not arrhythmia events of a priority it doesn't know
  assert.ok(listedByMindray(asys)); assert.ok(!listedByMindray(other))
  assert.ok(listedByMindray({ kind: 'alarm', level: 9 }))
})

test('an alarm’s limit is in the monitor’s scale and read as its parameter’s readings are', () => {
  const mods = [{ type: 13422, params: [{ id: 13423, scale: 10 }, { id: 13424, scale: 10 }] }, { type: 11709, params: [{ id: 11718, scale: 1 }] }]
  assert.deepEqual(limitOf({ kind: 'alarm', text: 'T2 Too Low', limit: 360 }, mods), { value: 36, digits: 1, unit: '°C', group: 'TEMP' })
  assert.equal(limitOf({ kind: 'alarm', text: 'HR Too High', limit: 160 }, mods).value, 160)
  assert.equal(limitOf({ kind: 'alarm', text: 'Something new Too High', limit: 5 }, mods), null) // not a known parameter: no number shown
  assert.equal(limitOf({ kind: 'alarm', text: 'T1 Too High', limit: 390 }, []), null) // no module to read the scale from
  assert.equal(limitOf({ kind: 'arr', limit: null }, mods), null)
})

test('an alarm’s type, as Mindray’s Alarm Type list groups them, from its message', () => {
  const t = (text) => typeOf({ kind: 'alarm', text })
  assert.equal(t('HR Too High'), 'ECG')
  assert.equal(t('RR Too High'), 'RESP')
  assert.equal(t('SpO2 Too Low'), 'SpO2')
  assert.equal(t('NIBP-S Too High'), 'NIBP')
  assert.equal(t('T1 Too High'), 'TEMP')
  assert.equal(t('EtCO2 Too High'), 'CO2')
  assert.equal(t('Something new'), 'Other')
})

const NIBPD = desp([[1, 4], [80, 4], [81, 1], [80, 4, 1], [81, 1, 1], [80, 4, 2], [81, 1, 2], [80, 4, 3], [81, 1, 3]])
const nibpRec = (t, S, D, M, PR, dFlag = 0) => record(NIBPD, { 1: t, 80: S, '80.1': D, '81.1': dFlag, '80.2': M, '80.3': PR })

test('NIBP: systolic, diastolic, mean and pulse rate in that order, with alarm flags', () => {
  const list = parseNibp(nibpFile([nibpRec(T0 + 30, 118, 76, 90, 72, 1), nibpRec(T0 - 7200, 99, 60, 70, 50)]), parseDesp(NIBPD.file), T0 - 10)
  assert.deepEqual(list.map(n => [n.S, n.D, n.M, n.PR, n.flags.D]), [[118, 76, 90, 72, 1]]) // the second is older than admit
})

const INFO = desp([[28, 4], [29, 4], [49, 4], [31, 4], [33, 12], [35, 31], [36, 31], [37, 31], [43, 31], [47, 4], [48, 17], [53, 4], [54, 31]])
/** A made-up export date as Windows writes it: days since 30-Dec-1899. */
const OLE_EXPORTED = Date.UTC(2031, 2, 4, 20, 44, 42)
const oleDays = (ms) => (ms - Date.UTC(1899, 11, 30)) / 86400000

test('patient details as Mindray’s Patient Mgt. shows them; other filled-in text listed by number', () => {
  const p = parseInfo(fileOf(record(INFO, { 35: 'Testpatient', 36: 'Alex', 37: 'TEST-001', 54: 'Ward X', 31: { f32: 56 }, 29: { f32: 170 }, 28: 1, 49: 1, 43: { f64le: oleDays(OLE_EXPORTED) } })), parseDesp(INFO.file))
  assert.equal(p.name, 'TestpatientAlex') // Mindray runs the two name fields together
  assert.equal(p.medicalId, 'TEST-001')
  assert.equal(p.weight, 56)
  assert.equal(p.height, 170)
  assert.equal(p.gender, 'male')
  assert.equal(p.type, 'PED')
  assert.equal(p.exported, OLE_EXPORTED)
  assert.deepEqual(p.other, [{ id: 54, value: 'Ward X' }])
  // straight from the monitor: no export date; values not seen on Mindray's screen stay blank
  const q = parseInfo(fileOf(record(INFO, { 35: 'Testpatient', 28: 3, 49: 2 })), parseDesp(INFO.file))
  assert.equal(q.weight, null); assert.equal(q.height, null); assert.equal(q.exported, null)
  assert.equal(q.gender, ''); assert.equal(q.type, '')
  assert.equal(parseInfo(fileOf(record(INFO, { 28: 2 })), parseDesp(INFO.file)).gender, 'female')
})

test('PACE: fields 47 and 53 are 1 when Paced is on, 0 when off; the type number is kept for a vet monitor', () => {
  const info = (v) => parseInfo(fileOf(record(INFO, v)), parseDesp(INFO.file))
  assert.equal(info({ 47: 1, 53: 1 }).pace, 'on')
  assert.equal(info({ 47: 0, 53: 0 }).pace, 'off') // what Mindray's screen shows for every test patient not paced
  assert.equal(info({ 53: 2 }).pace, 'off')
  assert.equal(parseInfo(fileOf(record(desp([[35, 31]]), { 35: 'Testpatient' })), parseDesp(desp([[35, 31]]).file)).pace, '') // fields not in the export
  assert.equal(info({ 49: 1 }).typeCode, 1)
  assert.equal(info({}).typeCode, 0)
  assert.equal(info({ 47: 1, 53: 1 }).other.length, 0) // matched now: not listed by number
  assert.equal(parseInfo(fileOf(record(INFO, {})), parseDesp(INFO.file)).type, 'ADU')
})

test('Windows dates: days since 30-Dec-1899, nothing for empty or silly values', () => {
  assert.equal(oleDate(oleDays(OLE_EXPORTED)), OLE_EXPORTED)
  assert.equal(oleDate(0), null)
  assert.equal(oleDate(null), null)
  assert.equal(oleDate(NaN), null)
  assert.equal(oleDate(1e300), null)
})

test('the NIBP module is named by place, since its ids repeat', () => {
  assert.equal(paramFor(12520, 12523, 8).key, 'NIBP-S')
  assert.equal(paramFor(12520, 12523, 0), null)
  assert.equal(paramFor(13300, 13302).key, 'PR-SpO2')
  assert.equal(paramFor(12819, 13302).key, 'PR')
})

function exportItems(prefix) {
  const files = {
    module: moduleFile(MODS), info: fileOf(record(INFO, { 35: 'Testpatient', 36: 'Alex', 37: 'TEST-001', 43: { f64le: oleDays(OLE_EXPORTED) } })), infoDesp: INFO.file,
    trend_1s: trendFile(MODS, 1, [row(T0), row(T0 + 1)]), trend_1m: trendFile(MODS, 60, [row(T0 - 120), row(T0 - 60)]),
    alarm: eventFile([{ seq: 1, rec: record(ALM, { 1: T0 + 40, 2: 3, 16: 'HR Too High' }) }], { admit: T0 - 200 }), almdesp: ALM.file,
    nibp: nibpFile([nibpRec(nibpAt, 118, 76, 90, 72)]), nibpDesp: NIBPD.file,
    ecg12: eventFile([], { capacity: 2 }).subarray(0, 0x220), wave: Buffer.alloc(520),
  }
  return Object.entries(files).map(([n, bytes]) => ({ path: `${prefix}/${n}`, bytes }))
}
const read = async (it, a, z) => (a == null ? it.bytes : it.bytes.subarray(a, z))

test('patient folders are found however deep the export put them, and read in full', async () => {
  const items = [...exportItems('USB/PAT/0000000019/0000000019'), ...exportItems('DATA/PAT/0000000002'), { path: 'DATA/readme.txt', bytes: Buffer.from('x') }]
  const pats = findPatients(items)
  assert.deepEqual(pats.map(p => p.folder), ['0000000002', '0000000019'])
  const s = await summarisePatient(pats[0], read)
  assert.equal(s.name, 'TestpatientAlex')
  assert.equal(s.exported, OLE_EXPORTED) // the date in the export, not the file's date on this computer
  assert.equal(s.from, (T0 - 120) * 1000)
  assert.equal(s.to, (T0 + 1) * 1000)
  const x = await openPatient(pats[0], read)
  assert.equal(x.info.medicalId, 'TEST-001')
  assert.deepEqual(x.trends.map(t => t.name), ['trend_1s', 'trend_1m'])
  assert.equal(x.combined.times.length, 4)
  assert.deepEqual(x.alarms.map(a => a.text), ['HR Too High'])
  assert.deepEqual(x.nibp.map(n => [n.S, n.D, n.M, !!n.fromTrend]), [[118, 76, 90, false]]) // the trend's copy of it is not doubled
  assert.deepEqual(x.has, { ecg12: 0, oxy: 0, waves: 0 })
})
