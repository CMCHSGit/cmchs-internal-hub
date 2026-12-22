// The patient's edited details and the details file kept beside the export (src/patient.js). Made-up values only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DETAILS_FILE, FIELDS, belongsTo, bsa, bsaMethod, detailsFileText, diffDetails, emptyEdits, fmtDay, fmtStamp, fromExport, isVetType, matchesSearch, typeFromCode, mergeDetails, readDetailsFile, sameEdits, showValue, whoOf } from '../src/patient.js'

const exported = fromExport({ name: 'Testpatient Alex', medicalId: 'TEST-001', weight: 56, height: null, gender: '', type: 'ADU' })

test('the form starts from what the export says, and keeps only what was changed', () => {
  assert.deepEqual(exported, { name: 'Testpatient Alex', medicalId: 'TEST-001', gender: '', type: 'ADU', pace: '', height: '', weight: '56.0' })
  assert.deepEqual(fromExport({ height: 170, weight: 70, gender: 'male', type: 'PED', pace: 'off' }), { name: '', medicalId: '', gender: 'male', type: 'PED', pace: 'off', height: '170.0', weight: '70.0' })
})

test('patient type from the export’s number: a vet uMEC12 uses ADU’s and PED’s numbers for Canine and Feline', () => {
  assert.equal(typeFromCode(0), 'ADU'); assert.equal(typeFromCode(1, 'human'), 'PED')
  assert.equal(typeFromCode(0, 'vet'), 'CANINE'); assert.equal(typeFromCode(1, 'vet'), 'FELINE')
  assert.equal(typeFromCode(2, 'vet'), ''); assert.equal(typeFromCode(2), '') // Other and NEO: not seen in an export yet
  assert.equal(typeFromCode(null, 'vet'), '')
  assert.equal(fromExport({ typeCode: 1, type: 'PED' }, 'vet').type, 'FELINE')
  assert.equal(fromExport({ typeCode: 1, type: 'PED' }).type, 'PED')
  assert.equal(fromExport(null).admitDate, undefined) // Mindray leaves the admit date blank, and so does this
  const merged = mergeDetails(exported, { office: 'ICU', weight: '57.5' })
  assert.equal(merged.name, 'Testpatient Alex')
  assert.equal(merged.office, 'ICU')
  assert.equal(merged.weight, '57.5')
  assert.equal(merged.comment, '')
  assert.deepEqual(Object.keys(merged), FIELDS.map(f => f.key))
  assert.deepEqual(diffDetails(exported, merged), { office: 'ICU', weight: '57.5' })
  // typing the export's value back takes the change away; clearing a field the export filled is a change
  assert.deepEqual(diffDetails(exported, { ...merged, weight: '56.0', office: '' }), {})
  assert.deepEqual(diffDetails(exported, { ...merged, name: '' }), { office: 'ICU', weight: '57.5', name: '' })
})

test('BSA by DuBois to six places, as Mindray shows it, only when both height and weight are given', () => {
  assert.equal(bsa('170', '70'), '1.809708') // the figure on Mindray's Patient Mgt. for 170 cm and 70 kg
  assert.equal(bsa(180, 80), '1.996421')
  assert.equal(bsa('', '70'), '')
  assert.equal(bsa('170', '0'), '')
  assert.equal(bsa('20', '3'), '0.100552') // as Mindray's screen shows it, DuBois even for an animal (21-Dec-2026)
})

test('BSA for vet patient types: Meeh from weight alone for dogs and cats, none for other animals', () => {
  assert.equal(bsa('', '10', 'CANINE'), '0.468800') // 10.1 × 10^(2/3) ÷ 100
  assert.equal(bsa('20', '3', 'CANINE'), '0.210088')
  assert.equal(bsa('', '4', 'FELINE'), '0.251984') // 10.0 × 4^(2/3) ÷ 100
  assert.equal(bsa('', '0', 'FELINE'), '')
  assert.equal(bsa('170', '70', 'OTHER'), '')
  assert.equal(bsa('170', '70', 'ADU'), '1.809708')
  assert.ok(isVetType('FELINE')); assert.ok(!isVetType('ADU')); assert.ok(!isVetType(''))
  assert.match(bsaMethod('CANINE'), /Meeh.*10\.1/); assert.match(bsaMethod('OTHER'), /other animals/); assert.match(bsaMethod(''), /DuBois/)
  const type = FIELDS.find(f => f.key === 'type')
  assert.equal(showValue(type, 'FELINE'), 'Feline')
  assert.deepEqual(type.options.map(o => o[2]), ['Human', 'Human', 'Human', 'Vet', 'Vet', 'Vet'])
})

test('names, dates and choices read as people write them', () => {
  assert.equal(whoOf({ name: ' ', medicalId: 'TEST-001' }, '0000000006'), 'TEST-001')
  assert.equal(whoOf({ name: '', medicalId: '' }, '0000000006'), 'Patient 0000000006')
  assert.equal(fmtDay('2031-03-04'), '04-Mar-2031')
  assert.equal(fmtDay('4/3/2031'), '')
  assert.equal(fmtStamp('2031-03-04T09:05:07'), '04-Mar-2031 09:05')
  const gender = FIELDS.find(f => f.key === 'gender')
  assert.equal(showValue(gender, 'female'), 'Female')
  assert.equal(showValue(FIELDS.find(f => f.key === 'birthday'), '1990-12-25'), '25-Dec-1990')
})

test('the details file holds the edits and which export they belong to, and reads back the same', () => {
  const edits = { details: { office: 'CCU', comment: 'Line one\nLine two' }, hidden: ['alarm:3:1957000000000'], names: { 'arr:2:1957000001000': 'Artefact' }, gone: false }
  const text = detailsFileText(edits, { folder: '0000000006', name: 'Testpatient Alex', medicalId: 'TEST-001' }, new Date(2031, 2, 4, 9, 5, 7))
  const j = JSON.parse(text)
  assert.equal(j.format, 'umec12-edited-details')
  assert.equal(j.saved, '2031-03-04T09:05:07')
  const back = readDetailsFile('﻿' + text)
  assert.ok(sameEdits(back.edits, edits))
  assert.deepEqual(back.about, { folder: '0000000006', name: 'Testpatient Alex', medicalId: 'TEST-001' })
  assert.equal(DETAILS_FILE, 'edited-details.json')
  assert.ok(sameEdits(emptyEdits(), { details: {}, hidden: [], names: {}, gone: false }))
  assert.ok(!sameEdits(emptyEdits(), { ...emptyEdits(), gone: true }))
})

test('a file that is not ours, or from a newer page, is refused; odd contents are dropped', () => {
  assert.throws(() => readDetailsFile('not json'), /could not be read/)
  assert.throws(() => readDetailsFile('{"format":"something-else","version":1}'), /not a saved details file/)
  assert.throws(() => readDetailsFile('{"format":"umec12-edited-details","version":9}'), /newer version/)
  const r = readDetailsFile(JSON.stringify({ format: 'umec12-edited-details', version: 1, details: { office: 'ICU', script: '<b>x</b>', weight: 70, comment: 'x'.repeat(9000) }, alarms: { deleted: ['a', 5], names: { k: ' ', j: 'Named' } } }))
  assert.deepEqual(Object.keys(r.edits.details), ['office', 'comment'])
  assert.equal(r.edits.details.comment.length, 4000)
  assert.deepEqual(r.edits.hidden, ['a'])
  assert.deepEqual(r.edits.names, { j: 'Named' })
})

test('a details file is used only with its own export: the folder or the medical ID must match', () => {
  const here = { folder: '0000000006', medicalId: 'TEST-001' }
  assert.ok(belongsTo({ folder: '0000000006', medicalId: '' }, here))
  assert.ok(belongsTo({ folder: 'renamed', medicalId: 'TEST-001' }, here))
  assert.ok(!belongsTo({ folder: '0000000002', medicalId: 'TEST-002' }, here))
  assert.ok(belongsTo({ folder: '', medicalId: '' }, here))
  // another patient's export copied over a folder with the same number: the old details file isn't used for them
  assert.ok(!belongsTo({ folder: '0000000006', medicalId: 'TEST-009' }, here))
  assert.ok(!belongsTo({ folder: '0000000006', medicalId: '', name: 'Someone Else' }, { ...here, name: 'Testpatient Alex' }))
  assert.ok(belongsTo({ folder: '0000000006', medicalId: 'TEST-001', name: 'Old Spelling' }, { ...here, name: 'Testpatient Alex' }))
})

test('All patients search: text anywhere ignoring case and spaces; dates as Mindray reads a range', () => {
  const row = { name: 'Testpatient Alex', medicalId: 'TEST-001', office: 'ICU', doctor: 'Dr Who', comment: 'Bed by the window', exported: Date.UTC(2031, 2, 4, 23, 30), admit: '2031-03-01' }
  assert.ok(matchesSearch(row, {}))
  assert.ok(matchesSearch(row, { name: 'patienta' }))
  assert.ok(matchesSearch(row, { medicalId: 'test-0', doctor: 'drwho', comment: 'WINDOW' }))
  assert.ok(!matchesSearch(row, { office: 'CCU' }))
  assert.ok(matchesSearch(row, { exportFrom: '2031-03-04', exportTo: '2031-03-04' }))
  assert.ok(matchesSearch(row, { exportFrom: '2031-03-01' }))
  assert.ok(!matchesSearch(row, { exportFrom: '2031-03-05' }))
  assert.ok(matchesSearch(row, { exportTo: '2031-03-04' }))
  assert.ok(!matchesSearch(row, { admitTo: '2031-02-28' }))
  assert.ok(!matchesSearch({ ...row, admit: '' }, { admitFrom: '2031-01-01' }))
  assert.ok(!matchesSearch({ ...row, exported: null }, { exportFrom: '2031-01-01' })) // no export date: not in any range
})
