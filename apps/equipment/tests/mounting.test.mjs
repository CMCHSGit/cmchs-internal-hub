// npm test -w apps/equipment — mounting on New loan and the loan form: which models are patient monitors, the
// answers (roll stand, or wall mount on GCX or Amico), kept on the form, and printed
// (model.js mountFamily, mountQuestions, setMount, shownMounts, cleanMounts, formDoc, loanFormHtml, loanFormRtf).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanMounts, formChanges, formDoc, formFromDoc, loanFormHtml, loanFormRtf, mountFamily, mountQuestions, setMount, shownMounts } from '../src/model.js'

test('patient monitors are asked about, once a model: N-series, ePM, VS and vet monitors; not N1, docks, modules or chargers', () => {
  const asked = ['N17', 'N22 Screen', 'N22 CPU', 'BeneVision N12', 'ePM 12M', 'ePM 12M Vet', 'VS9', 'VS900', 'Vetal 3', 'iPM 12', 'uMEC 12']
  assert.deepEqual(asked.map(mountFamily), ['N17', 'N22', 'N22', 'N12', 'ePM 12M', 'ePM 12M Vet', 'VS9', 'VS900', 'Vetal 3', 'iPM 12', 'uMEC 12'])
  for (const m of ['N1', 'N1 TDS', 'N1 Handle', 'NMT', 'ePM C10', 'ePM BP20', 'TM80 II', 'A7', 'BeneVision MRI', 'EP30', 'SV900', 'Sidestream CO2', '']) {
    assert.equal(mountFamily(m), '', m)
  }
  // An N22's screen and CPU are one question; nothing for an anaesthetic machine.
  assert.deepEqual(mountQuestions(['N22 Screen', 'N22 CPU', 'A7', 'ePM 12M']), [{ family: 'ePM 12M', value: '' }, { family: 'N22', value: '' }])
  assert.deepEqual(mountQuestions(['A7', 'TM80 II']), [])
})

test('answers: roll stand, wall mount, then GCX or Amico; one taken off; only the monitors on the loan are kept', () => {
  let m = setMount([], 'N17', 'roll')
  m = setMount(m, 'ePM 12M', 'wall')
  m = setMount(m, 'ePM 12M', 'gcx')
  assert.deepEqual(m, [{ family: 'ePM 12M', how: 'gcx' }, { family: 'N17', how: 'roll' }])
  assert.deepEqual(setMount(m, 'N17', ''), [{ family: 'ePM 12M', how: 'gcx' }])
  assert.deepEqual(cleanMounts([{ family: 'N17', how: 'ceiling' }, { family: '', how: 'roll' }, 'x', { family: 'VS9', how: 'amico' }]), [{ family: 'VS9', how: 'amico' }])
  // The N17 taken off New loan: its answer isn't kept.
  const qs = mountQuestions(['ePM 12M', 'TM80 II'], m)
  assert.deepEqual(qs, [{ family: 'ePM 12M', value: 'gcx' }])
  assert.deepEqual(shownMounts(qs), [{ family: 'ePM 12M', how: 'gcx' }])
  assert.deepEqual(shownMounts(mountQuestions(['N17'], [])), [], 'not answered: nothing kept (it is optional)')
})

test('kept on the form, said in the audit, printed and in the RTF', () => {
  const stored = { loanTo: 'Grace Hospital', savedRows: [['100401', 'N17', 'N17 Monitor', 'SN1', '']], items: [] }
  const opened = formFromDoc(stored, {}, [], [])
  assert.deepEqual(opened.mounts, [])
  const form = { ...opened, mounts: [{ family: 'N17', how: 'amico' }] }
  const doc = formDoc(form, stored)
  assert.deepEqual(doc.mounts, [{ family: 'N17', how: 'amico' }])
  assert.deepEqual(formChanges(stored, doc), ['mounting'])
  assert.deepEqual(formDoc({ ...opened, mounts: undefined }, doc).mounts, [{ family: 'N17', how: 'amico' }], 'a save that does not know about it keeps it')
  const mounting = mountQuestions(['N17', 'VS9'], doc.mounts)
  const html = loanFormHtml({ ...form, mounting })
  assert.match(html, />Mounting<\/th>/)
  assert.match(html, /N17<\/td><td[^>]*>Wall mount, Amico</)
  assert.match(html, /VS9<\/td><td[^>]*>Not said</)
  assert.doesNotMatch(loanFormHtml(form), /Mounting/, 'none on a loan without a monitor')
  const rtf = loanFormRtf({ ...form, mounting }).rtf
  assert.match(rtf, /MOUNTING/)
  assert.match(rtf, /N17:  Wall mount, Amico/)
})
