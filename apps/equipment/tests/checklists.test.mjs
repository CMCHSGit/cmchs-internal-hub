// npm test -w apps/equipment — checklists on the loan form (Manage › Checklists): the items pasted from a
// spreadsheet, which loans show which, ticks kept on the form, and the printed form
// (model.js checklistItemsFromText, cleanChecklists, checklistsFor, checklistModelFits, formDoc, loanFormHtml).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checklistItemsFromText, checklistModelFits, checklistText, checklistsFor, cleanChecklists, formChanges, formDoc, formFromDoc, loanFormHtml, loanFormRtf, parseChecklistModels, shownChecks, tickAll, tickCheck } from '../src/model.js'

// The anaesthetic machine checklist as the team wrote it (a spreadsheet's two columns, and as typed).
const PASTED = [
  '☐\tScavenging unit\t(A3,A7)',
  'Hoses (O2 + Nitrous + Air + AGSS)\t(A9, A3, A7)',
  'Suction (A3, A7)',
  'Vaporiser(s) + Quick-Fil Adaptors (A9, A3, A7)',
  'Sodalime (A9, A3, A7)',
  'Nitrous Bottle Holder + Regulator House\t(For A3-A7)',
  'Ask the ward for a trolley',
].join('\n')
const anaes = () => cleanChecklists([{ id: 'cl_anaes', name: 'Anaesthetic Machine Checklist', demoType: 'Clinical Trial', items: checklistItemsFromText(PASTED) }])

test('items pasted from a spreadsheet or typed: text, models in brackets at the end, tick boxes dropped', () => {
  const items = checklistItemsFromText(PASTED)
  assert.deepEqual(items.map((i) => [i.text, i.models]), [
    ['Scavenging unit', ['A3', 'A7']],
    ['Hoses (O2 + Nitrous + Air + AGSS)', ['A9', 'A3', 'A7']], // brackets that aren't models stay in the text
    ['Suction', ['A3', 'A7']],
    ['Vaporiser(s) + Quick-Fil Adaptors', ['A9', 'A3', 'A7']],
    ['Sodalime', ['A9', 'A3', 'A7']],
    ['Nitrous Bottle Holder + Regulator House', ['A3-A7']],
    ['Ask the ward for a trolley', []],
  ])
  assert.equal(items[0].id, 'scavenging-unit')
  assert.deepEqual(parseChecklistModels('(O2 + Nitrous + Air + AGSS)'), [])
  // Shown in the editor as it's read back.
  assert.equal(checklistText({ items: items.slice(0, 1) }), 'Scavenging unit (A3, A7)')
  assert.deepEqual(checklistItemsFromText(checklistText({ items })).map((i) => i.id), items.map((i) => i.id), 'the same ids, so ticks stay')
})

test('models: the same one however written, the first word of a longer name, and ranges', () => {
  assert.ok(checklistModelFits('A9', 'A9'))
  assert.ok(checklistModelFits('A9', 'a 9'))
  assert.ok(checklistModelFits('A9', 'A9 Anaesthesia machine'))
  assert.ok(!checklistModelFits('A9', 'A90'))
  assert.ok(checklistModelFits('A3-A7', 'A5'))
  assert.ok(checklistModelFits('A3-A7', 'A7'))
  assert.ok(!checklistModelFits('A3-A7', 'A9'))
  assert.ok(!checklistModelFits('ePM 12M', 'ePM 10M'))
})

test('a loan shows a checklist for its demo type, with the items for its machines; not a monitoring trial', () => {
  const lists = anaes()
  const a9 = checklistsFor(lists, { demoType: 'Clinical Trial', models: ['A9', 'N17'] })
  assert.equal(a9.length, 1)
  assert.deepEqual(a9[0].items.map((i) => i.text), ['Hoses (O2 + Nitrous + Air + AGSS)', 'Vaporiser(s) + Quick-Fil Adaptors', 'Sodalime', 'Ask the ward for a trolley'])
  const a5 = checklistsFor(lists, { demoType: 'clinical trial', models: ['A5'] })
  assert.deepEqual(a5[0].items.map((i) => i.text), ['Nitrous Bottle Holder + Regulator House', 'Ask the ward for a trolley'])
  assert.deepEqual(checklistsFor(lists, { demoType: 'Clinical Trial', models: ['N17', 'TM80 II'] }), [], 'no anaesthetic machine: none')
  assert.deepEqual(checklistsFor(lists, { demoType: 'Hotswap', models: ['A9'] }), [], 'another demo type: none')
  // One with no demo type is for every loan.
  assert.equal(checklistsFor([{ name: 'Every loan', items: [{ text: 'ESC current' }] }], { demoType: '', models: [] }).length, 1)
})

test('ticks are kept on the form, said in the audit, and printed: Needed ticked, Packed and Back left blank', () => {
  const lists = anaes()
  const stored = { loanTo: 'Grace Hospital', savedRows: [['100201', 'A9', 'A9 Anaesthesia machine', 'FX7', '']], items: [] }
  const opened = formFromDoc(stored, {}, [], [])
  assert.deepEqual(opened.checks, [])
  const form = { ...opened, checks: ['cl_anaes/sodalime', 'cl_anaes/sodalime', 'not-a-key'] }
  const doc = formDoc(form, stored)
  assert.deepEqual(doc.checks, ['cl_anaes/sodalime'])
  assert.deepEqual(formChanges(stored, doc), ['checklist'])
  // A save that doesn't know about ticks keeps them.
  assert.deepEqual(formDoc({ ...opened, checks: undefined }, doc).checks, ['cl_anaes/sodalime'])
  const shown = checklistsFor(lists, { demoType: 'Clinical Trial', models: ['A9'] }, doc.checks)
  assert.equal(shown[0].done, 1)
  const html = loanFormHtml({ ...form, checklists: shown })
  assert.match(html, /Anaesthetic Machine Checklist/)
  assert.match(html, /Sodalime/)
  assert.equal((html.match(/&#10003;/g) || []).length, 1, 'one ticked')
  assert.match(html, />Needed<\/th>.*>Packed<\/th>.*>Back<\/th>/s, 'Needed from the form, then Packed and Back by hand')
  assert.doesNotMatch(loanFormHtml(form), /Checklist/, 'none on a loan without one')
  assert.match(loanFormRtf({ ...form, checklists: shown }).rtf, /\[x\] Sodalime/)
  assert.match(loanFormRtf({ ...form, checklists: shown }).rtf, /\[x\] = needed/)
})

test('New loan: an A7 picked shows the anaesthetic checklist; tick, Select all, Clear all; only shown ticks are kept', () => {
  const lists = cleanChecklists([{ ...anaes()[0], demoType: '' }, { id: 'cl_mon', name: 'Monitoring', demoType: '', items: [{ text: 'Mounts (N17)', models: ['N17'] }] }])
  assert.deepEqual(checklistsFor(lists, { demoType: '', models: [] }), [], 'nothing picked yet: none')
  let shown = checklistsFor(lists, { demoType: 'Evaluation', models: ['A7'] })
  assert.deepEqual(shown.map((c) => c.name), ['Anaesthetic Machine Checklist'], 'an every-loan checklist: any demo type, only with its machine')
  const a7 = shown[0]
  assert.ok(a7.items.some((i) => i.id === 'suction') && a7.items.some((i) => i.id === 'nitrous-bottle-holder-regulator-house'), 'A7 items, the A3-A7 range too')
  // Ticking one, then Select all, then Clear all; another checklist's ticks are left alone.
  let checks = tickCheck(['cl_mon/mounts'], 'cl_anaes/suction', true)
  assert.deepEqual(checks, ['cl_anaes/suction', 'cl_mon/mounts'])
  assert.deepEqual(tickCheck(checks, 'cl_anaes/suction', false), ['cl_mon/mounts'])
  checks = tickAll(checks, a7, true)
  shown = checklistsFor(lists, { demoType: '', models: ['A7'] }, checks)
  assert.equal(shown[0].done, shown[0].items.length, 'every item shown is ticked')
  assert.ok(checks.includes('cl_mon/mounts'))
  assert.deepEqual(tickAll(checks, a7, false), ['cl_mon/mounts'])
  // The loan keeps only the ticks for what's shown: the monitoring tick has no N17 picked, so it's dropped.
  assert.deepEqual(shownChecks(shown), shown[0].items.map((i) => 'cl_anaes/' + i.id).sort())
  // The A7 taken off and an A9 picked instead: the A7-only ticks aren't kept.
  const a9 = checklistsFor(lists, { demoType: '', models: ['A9'] }, checks)
  assert.ok(!shownChecks(a9).includes('cl_anaes/suction'), 'suction is A3 and A7 only')
  assert.ok(shownChecks(a9).includes('cl_anaes/sodalime'))
  assert.deepEqual(shownChecks([]), [])
})
