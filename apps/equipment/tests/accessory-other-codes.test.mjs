// npm test -w apps/equipment — an accessory known by more than one code: the CHS code it's sold under and the
// Mindray P/N on its bag (MoneyWorks: "040-005973-00 Masimo Cable Mindray RD SET -order under this code -Sell under
// CODE CHS100293"). The list keeps the others as `alts`; the picker, the Stock tab and recording on a loan treat
// them as the same accessory (model.js cleanAccessoryItem, accessoryByCode, foldAccessoryCodes, matchAccessory,
// stockItemFrom, stockOnLoan, newListItems, accessoryChoices).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  accessoryByCode, accessoryCatalogue, accessoryChoices, accessoryListFromRows, cleanAccessoryItem, foldAccessoryCodes, listedAccessory,
  matchAccessory, mergeAccessoryList, newListItems, stockItemFrom, stockOnLoan,
} from '../src/model.js'

const RD = { code: 'CHS100293', name: 'Masimo RD SET SpO2 Trunk Cable', group: 'SpO2', models: [], alts: ['040-005973-00'] }
const LIST = [RD, { code: '040-000968-00', name: 'CM1300 Bladderless cuff, Small infant', group: 'NIBP', models: [] }]

test('an item keeps its other codes: each once, never its own, none left off', () => {
  assert.deepEqual(cleanAccessoryItem({ code: 'CHS100293', name: 'x', alts: '040-005973-00, 040 005973 00; CHS100293' }).alts, ['040-005973-00'])
  assert.equal('alts' in cleanAccessoryItem({ code: 'CHS100293', name: 'x', alts: '' }), false)
})

test('a code is found by any code the item goes by', () => {
  assert.equal(accessoryByCode('040-005973-00', LIST).code, 'CHS100293')
  assert.equal(accessoryByCode('chs100293', LIST).code, 'CHS100293')
  assert.equal(accessoryByCode('040-000999-00', LIST), null)
  assert.equal(listedAccessory({ code: '040 005973 00' }, LIST).code, 'CHS100293')
  // Typed on a loan, another code for a listed one isn't new to the list.
  assert.deepEqual(newListItems([{ code: '040-005973-00', name: 'Masimo cable', qty: 1 }], LIST), [])
  // The picker finds it by the other code, and a loan line under it counts as the item's.
  const cat = accessoryCatalogue({ a: { accessories: [{ code: '040-005973-00', name: 'Masimo cable', qty: 2 }] } }, LIST)
  assert.equal(cat.find((a) => a.code === 'CHS100293').uses, 1)
  assert.equal(cat.filter((a) => !a.listed).length, 0)
  assert.deepEqual(accessoryChoices(cat, '005973').flatMap((s) => s.items.map((a) => a.code)), ['CHS100293'])
})

test('the Stock tab: the bag\'s P/N is on the list as the CHS item, and the form keeps the bag\'s code', () => {
  const m = matchAccessory('040-005973-00', LIST)
  assert.equal(m.status, 'exact')
  assert.equal(m.item.code, 'CHS100293')
  assert.equal(m.code, '040-005973-00')
  const row = stockItemFrom({ pn: '040-005973-00', desc: 'Masimo cable', read: '040-005973-00' }, 2, LIST, 'x')
  assert.equal(row.pn, '040-005973-00')
  assert.equal(row.desc, 'Masimo RD SET SpO2 Trunk Cable')
  assert.equal(row.check, false)
  // A digit short of the other code: offered as that code, to check.
  const near = matchAccessory('040-00597-00', LIST)
  assert.equal(near.status, 'near')
  assert.deepEqual([near.candidates[0].code, near.candidates[0].of], ['040-005973-00', 'CHS100293'])
})

test('recording on a loan: the bag\'s code and the CHS code are one line, never two', () => {
  const loan = [{ code: 'CHS100293', name: 'Masimo RD SET SpO2 Trunk Cable', qty: 3 }]
  const plan = stockOnLoan(loan, [{ pn: '040-005973-00', desc: 'Masimo cable', qty: 4 }], { list: LIST })
  assert.equal(plan.problems.length, 0)
  assert.deepEqual(plan.lines.map((l) => [l.code, l.qty, l.stock]), [['CHS100293', 4, 4]])
  // Not on the loan yet: added under the list's own code.
  const fresh = stockOnLoan([], [{ pn: '040-005973-00', desc: 'Masimo cable', qty: 2 }], { list: LIST })
  assert.deepEqual(fresh.lines.map((l) => [l.code, l.qty, l.stock]), [['CHS100293', 2, 2]])
})

test('a MoneyWorks export imported: "use code" and "sell under code" rows become the other codes of the CHS item', () => {
  const rows = [
    { Code: 'CHS101037', Description: 'Masimo LNCS SET Spo2 Trunk Cable *** Replaces part number : 040-000332-00', 'Unit Price': 450 },
    { Code: '040-000332-00', Description: 'Masimo SpO2 LNCS 3M Trunk Cable ** Replaces Part Number 101037 (8 pin) -USE CODE CHS101037', 'Unit Price': 450 },
    { Code: 'CHS100293', Description: 'Masimo Cable Mindray RD' },
    { Code: '040-005973-00', Description: 'Masimo Cable Mindray RD SET -order under this code -Sell under  CODE CHS100293' },
    { Code: '040-000968-00', Description: 'CM1300 Bladderless cuff, Small infant' },
  ]
  const read = accessoryListFromRows(rows)
  const r = mergeAccessoryList([], read.items)
  assert.equal(r.folded, 2)
  const byCode = Object.fromEntries(r.items.map((a) => [a.code, a]))
  assert.deepEqual(Object.keys(byCode).sort(), ['040-000968-00', 'CHS100293', 'CHS101037'])
  assert.deepEqual(byCode.CHS101037.alts, ['040-000332-00'])
  assert.equal(byCode.CHS101037.name, 'Masimo LNCS SET Spo2 Trunk Cable', 'the note comes off')
  assert.deepEqual(byCode.CHS100293.alts, ['040-005973-00'])
  assert.equal(byCode.CHS100293.name, 'Masimo Cable Mindray RD')
  // An Other codes column too.
  const col = accessoryListFromRows([{ Code: 'CHS4050', Name: 'Masimo DCI', 'Other codes': '040-001234-00' }])
  assert.deepEqual(col.items[0].alts, ['040-001234-00'])
  // A note naming a code the list hasn't got leaves the row alone; "replaces" an unlisted code keeps it as another code.
  const alone = foldAccessoryCodes([{ code: '040-1', name: 'Cable -USE CODE CHS999999' }, { code: 'CHS5', name: 'Cuff *** Replaces part number : 040-777777-00' }])
  assert.equal(alone.folded, 0)
  assert.deepEqual(alone.items.find((a) => a.code === 'CHS5').alts, ['040-777777-00'])
})
