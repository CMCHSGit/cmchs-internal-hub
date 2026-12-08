// npm test -w apps/equipment — kits offered by model (model.js kitFor): any device of a trigger's model starts
// the kit; each accessory model offers every unit of it, the kit's own ticked first when free.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AUDIT_LABELS, auditTone, filterAudit, kitAddedAudit, kitDeviceChoices, kitFor, kitHas, kitMatchesInKit, modelKey, unitsOfModel } from '../src/model.js'

const unit = (no, Model, o = {}) => ({ id: 'id' + no, CHSAssetNo: no, Model, Returned: 'Yes', OnLoanTo: '', ...o })
const out = (to, start, end) => ({ OnLoanTo: to, Returned: 'No', LoanStartDate: start, LoanEndDate: end })
const when = { startDate: '2026-11-24', endDate: '2026-11-30', today: '2026-11-24' }

// Three EP30s, each in its own kit with its own ES30 and charger; one EP30 in no kit.
const eq = [
  unit('131', 'EP30'), unit('132', 'ES30'), unit('130', 'mWear Charger'),
  unit('446', 'EP30'), unit('447', 'ES30', out('Hutt', '2026-11-01', '2026-12-05')), unit('445', 'mWear Charger'),
  unit('124', 'EP30'), unit('122', 'ES30'), unit('121', 'mWear Charger'),
  unit('900', 'EP30'),
  unit('176', 'A9'), unit('419', 'A9'), unit('071', 'A9 V90 Sevoflurane'), unit('178', 'A9 V90 Sevoflurane', out('Grace', '2026-12-10', '2026-12-20')),
  unit('356', 'A9 V90 Sevoflurane', out('Grace', '2026-11-26', '2026-12-20')),
]
const kits = {
  ep1: { label: 'EP30 #1', triggers: ['131'], accessories: [{ assetNo: '132', model: 'ES30' }, { assetNo: '130', model: 'mWear Charger' }] },
  ep2: { label: 'EP30 #2', triggers: ['446'], accessories: [{ assetNo: '447', model: 'ES30' }, { assetNo: '445', model: 'mWear Charger' }] },
  ep3: { label: 'EP30 #3', triggers: ['124'], accessories: [{ assetNo: '122', model: 'ES30' }, { assetNo: '121', model: 'mWear Charger' }] },
  a9: { label: 'A9 Anesthesia Machine', triggers: ['176'], accessories: [{ assetNo: '071', model: 'A9 V90 Sevoflurane' }] },
}
const rows = (k) => Object.fromEntries(k.models.map((m) => [m.model, { need: m.need, units: m.units.map((u) => `${u.no}:${u.status}${u.own ? '*' : ''}`), pick: m.pick }]))

test('models compare ignoring case, spaces and dashes', () => {
  assert.equal(modelKey('SP5-1S'), modelKey('sp5 1s'))
  assert.notEqual(modelKey('L18-6m'), modelKey('Mindray L18-6m'))
  assert.deepEqual(unitsOfModel(eq, 'ep30').map((e) => e.CHSAssetNo), ['131', '446', '124', '900'])
})

test('a device in its own kit: every unit of each accessory model, its own ticked when free', () => {
  const k = kitFor(kits, eq, '131', ['131'], when)
  assert.equal(k.label, 'EP30 #1')
  assert.equal(k.own, true)
  assert.deepEqual(rows(k), {
    ES30: { need: 1, units: ['132:free*', '122:free', '447:out'], pick: ['132'] },
    'mWear Charger': { need: 1, units: ['130:free*', '121:free', '445:free'], pick: ['130'] },
  })
})

test('its own unit out: another unit of the model is offered, none ticked for the person', () => {
  const k = kitFor(kits, eq, '446', ['446'], when)
  assert.deepEqual(rows(k).ES30, { need: 1, units: ['122:free', '132:free', '447:out*'], pick: [] })
  assert.deepEqual(rows(k)['mWear Charger'].pick, ['445'])
})

test('a device of a trigger model in no kit gets what those kits have, nothing ticked', () => {
  const k = kitFor(kits, eq, '900', ['900'], when)
  assert.equal(k.own, false)
  assert.equal(k.label, 'EP30', 'several kits matched: named by the model')
  assert.deepEqual(Object.keys(rows(k)), ['ES30', 'mWear Charger'])
  assert.ok(k.models.every((m) => m.need === 1 && m.pick.length === 0))
  // The second A9 starts the A9 kit too, under the kit's own name.
  const a9 = kitFor(kits, eq, '419', ['419'], when)
  assert.equal(a9.label, 'A9 Anesthesia Machine')
  assert.deepEqual(rows(a9)['A9 V90 Sevoflurane'], { need: 1, units: ['071:free', '178:free', '356:out'], pick: [] })
  assert.equal(kitFor(kits, eq, '071', ['071'], when), null, 'an accessory starts nothing')
})

test('booked after this loan is free for it; one already waited for on these dates is a clash', () => {
  const a9 = kitFor(kits, eq, '176', ['176'], when)
  const sevo = a9.models[0].units
  assert.deepEqual(sevo.map((u) => [u.no, u.status, u.will]), [['071', 'free', 'now'], ['178', 'free', 'reclaim'], ['356', 'out', 'follow']])
  const upcoming = [{ id: 'batch_1', loanTo: 'Wakefield', startDate: '2026-11-25', endDate: '2026-11-27', items: [{ id: 'id071', CHSAssetNo: '071' }] }]
  const k = kitFor(kits, eq, '176', ['176'], { ...when, upcoming })
  assert.deepEqual(k.models[0].units.map((u) => [u.no, u.status]), [['178', 'free'], ['071', 'clash'], ['356', 'out']])
  assert.deepEqual(k.models[0].pick, [], 'its own unit has a clash: not ticked')
})

test('how many are still wanted: one set per trigger of the model on the loan, less those already on it', () => {
  // Two EP30s on the loan and one ES30 already: one more ES30 and two chargers wanted.
  const k = kitFor(kits, eq, '446', ['131', '132', '446'], when)
  assert.deepEqual(k.models.map((m) => [m.model, m.need]), [['ES30', 1], ['mWear Charger', 2]])
  assert.ok(!k.models[0].units.some((u) => u.no === '132'), 'one already picked is not offered again')
  // An ES30 already on it for the one EP30: nothing more of that model.
  assert.equal(kitFor(kits, eq, '131', ['122', '131'], when).models[0].need, 0)
})

test('a kit counts the same model twice; a lost accessory with no units says so', () => {
  const k2 = { two: { label: 'Two vaporisers', triggers: ['176'], accessories: [{ assetNo: '071' }, { assetNo: '178' }, { assetNo: 'x1', model: 'Old probe' }] } }
  const k = kitFor(k2, eq, '176', ['176'], when)
  assert.deepEqual(k.models.map((m) => [m.model, m.qty, m.need, m.pick]), [['A9 V90 Sevoflurane', 2, 2, ['071', '178']], ['Old probe', 1, 1, []]])
  assert.deepEqual(k.models[1].units, [])
})

// Manage, Kits: the trigger and accessory boxes search as they're typed into (kitDeviceChoices).
const fleet = [
  unit('200568', 'ViCare U7R', { Description: 'Veterinary patient monitor', SerialNo: 'VU-0001' }),
  unit('200569', 'ViCare U7R', { Description: 'Veterinary patient monitor', SerialNo: 'VU-0002' }),
  unit('200571', 'C25', { Description: 'Capnography module' }),
  unit('200574', 'EP30', { Description: 'Wearable SpO2 patch' }),
  unit('200570', 'Dell Latitude 3410', { Description: 'Laptop' }),
]
const vet = {
  icu: { label: 'Vet ICU cabin', triggers: ['200568'], accessories: [{ assetNo: '200571', model: 'C25' }] },
  clinic: { label: 'Vet clinic', triggers: [' 200569 '], accessories: [{ assetNo: '200570' }] },
}
const nos = (r) => r.map((c) => c.item.CHSAssetNo)

test('kit boxes: nothing offered until two characters are typed', () => {
  assert.deepEqual(kitDeviceChoices(fleet, vet, 'icu', ''), [])
  assert.deepEqual(kitDeviceChoices(fleet, vet, 'icu', ' v '), [])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'vi')), ['200569'])
})

test('kit boxes: found by model, description or serial, leaving out what is in this kit either way', () => {
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'vicare')), ['200569'], 'the kit’s own trigger is not offered again')
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'capnography')), [], 'nor its accessory')
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'patient monitor')), ['200569'])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'vu-0002')), ['200569'])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'spo2 patch')), ['200574'])
  // Asset numbers in a kit compare as kits do: the padded ' 200569 ' is the clinic's trigger.
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'clinic', 'vicare')), ['200568'])
  // A new kit, nothing in it yet: every match.
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'kit_new', 'vicare')), ['200568', '200569'])
})

test('kit boxes: a slip is forgiven in words, never in a number', () => {
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', 'vetrinary')), ['200569'])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', '200579')), [])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'icu', '200574')), ['200574'])
})

test('kit boxes: each match names the other kits it is in; at most `limit`, best first', () => {
  const r = kitDeviceChoices(fleet, vet, 'icu', 'laptop')
  assert.deepEqual(r.map((c) => [c.item.CHSAssetNo, c.kits]), [['200570', ['Vet clinic']]])
  assert.deepEqual(kitDeviceChoices(fleet, vet, 'clinic', 'vicare')[0].kits, ['Vet ICU cabin'])
  assert.deepEqual(kitDeviceChoices(fleet, vet, 'icu', 'ep30')[0].kits, [])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'kit_new', '2005')), ['200568', '200569', '200570', '200571', '200574'])
  assert.deepEqual(nos(kitDeviceChoices(fleet, vet, 'kit_new', '2005', { limit: 2 })), ['200568', '200569'])
  assert.deepEqual(kitDeviceChoices(fleet, null, 'icu', 'vicare').length, 2, 'no kits yet')
})

test('kit boxes: a device typed that is already in the kit, either way, is said to be', () => {
  assert.equal(kitHas(vet.icu, '200568'), true, 'a trigger')
  assert.equal(kitHas(vet.icu, ' 200571'), true, 'an accessory, however typed')
  assert.equal(kitHas(vet.clinic, '200569'), true, 'a padded trigger')
  assert.equal(kitHas(vet.icu, '200569'), false)
  assert.equal(kitHas(undefined, '200569'), false)
  assert.equal(kitHas(vet.icu, ''), false)
})

test('a device added to a kit: one audit entry, its summary (the activity line) in words only', () => {
  const [type, summary, detail] = kitAddedAudit('trigger', 'kit_123', ' 200568 ')
  assert.equal(type, 'kit_trigger_added')
  assert.equal(summary, 'Trigger device added to a kit')
  assert.deepEqual(detail, { kit: 'kit_123', assetNo: '200568' })
  const acc = kitAddedAudit('accessory', 'kit_123', '200571')
  assert.deepEqual(acc.slice(0, 2), ['kit_accessory_added', 'Accessory added to a kit'])
  for (const [, words] of [kitAddedAudit('trigger', 'Vet ICU cabin', '200568'), acc]) assert.doesNotMatch(words, /\d|Vet|kit_/, 'no asset number or kit in the activity line')
  // The tracker's own audit log labels them, and still finds them by asset number.
  assert.equal(AUDIT_LABELS.kit_trigger_added, 'Kit trigger added')
  assert.equal(AUDIT_LABELS.kit_accessory_added, 'Kit accessory added')
  assert.equal(auditTone('kit_accessory_added'), 'green')
  const entries = [{ type, summary, detail }, { type: acc[0], summary: acc[1], detail: acc[2] }]
  assert.deepEqual(filterAudit(entries, { q: '200571' }).map((e) => e.type), ['kit_accessory_added'])
})

test('kit boxes: matches all in the kit already are counted, so the box can say so', () => {
  assert.equal(kitMatchesInKit(fleet, vet, 'icu', 'capnography'), 1, 'its accessory')
  assert.deepEqual(kitDeviceChoices(fleet, vet, 'icu', 'capnography'), [])
  const both = { two: { label: 'Two monitors', triggers: ['200568'], accessories: [{ assetNo: '200569' }] } }
  assert.equal(kitMatchesInKit(fleet, both, 'two', 'vicare'), 2)
  assert.deepEqual(kitDeviceChoices(fleet, both, 'two', 'vicare'), [])
  assert.equal(kitMatchesInKit(fleet, vet, 'icu', 'nothing like it'), 0)
  assert.equal(kitMatchesInKit(fleet, vet, 'icu', 'c'), 0, 'under two characters')
  assert.equal(kitMatchesInKit(fleet, vet, 'kit_new', 'vicare'), 0, 'an empty kit')
})
