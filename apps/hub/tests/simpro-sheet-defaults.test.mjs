// npm test -w apps/hub — which sheets Simpro Asset Sync ticks when a workbook is opened, and the asset type each starts on
// (apps/simprosync/core.js: sheetTicked, sheetTypeNames). Sheet names only; nothing identifying.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SyncCore as C } from '../../simprosync/core.js'

test('a monitor asset list: Monitors and IT ticked, the rest not; IT goes in as Mindray IT', () => {
  const tabs = ['Monitors', 'IT', 'Retired Assets', 'Summary', 'Notes']
  assert.deepEqual(tabs.filter(C.sheetTicked), ['Monitors', 'IT'])
  assert.ok(['Monitor', 'monitors ', 'IT Assets'].every(C.sheetTicked))
  assert.deepEqual(C.sheetTypeNames('IT'), ['mindray it'])
  assert.deepEqual(C.sheetTypeNames('Monitors'), ['mindray'])
  assert.deepEqual(C.sheetTypeNames('IT Assets'), ['mindray'])   // only a sheet called exactly IT is Mindray IT, as before
})

test('the AED Device List: only its main tab is ticked, and it starts on the AEDs type', () => {
  const tabs = ['AED Device List', 'Tested - Not Installed', 'Demo AEDs', 'Device Config', 'Reference', 'Faulty_Retired units', 'AED recall list 2026']
  assert.deepEqual(tabs.filter(C.sheetTicked), ['AED Device List'])
  assert.deepEqual(C.sheetTypeNames('AED Device List'), ['aeds', 'aed'])
  assert.deepEqual(C.sheetTypeNames(' aed device list '), ['aeds', 'aed'])
  assert.deepEqual(C.sheetTypeNames('AEDs List'), ['aeds', 'aed'])
  assert.deepEqual(C.sheetTypeNames('AED recall list 2026'), ['mindray'])
  assert.equal(C.sheetTicked(''), false)
  assert.equal(C.sheetTicked(undefined), false)
})
