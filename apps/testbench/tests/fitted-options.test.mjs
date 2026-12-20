// npm test --prefix apps/testbench: fitted options (21-Dec-2026). A template lists options a device may have (Sidestream CO2, Microstream CO2,
// IBP…) and a step can be tied to some of them; the tester ticks what is fitted at the start, or later under Device details. Runs the bench's
// own code (sliced from bench/index.html) in a sandbox, and checks the template checker and the ePM12 template.
import { test } from 'node:test'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { benchVocabulary, checkTemplate } from '../tools/template-lib.mjs'

const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n')   // a Windows checkout has CRLF
const epm = JSON.parse(readFileSync(new URL('../templates/Mindray ePM12 Patient Monitor - Test Bench template.json', import.meta.url), 'utf8'))
const clone = (x) => JSON.parse(JSON.stringify(x))

// the helpers: from "Model variants" to the model badge, plus esc
const a = html.indexOf('/* Model variants:'), b = html.indexOf('const modelBadge')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const L = vm.runInNewContext(html.slice(a, b) + '; ({ tplOptions, stepForOptions, optionBadge, runExtras, optionTicks, stepForModel })', { esc })

// Runner.applyOptions, run against a made-up test
const i = html.indexOf('  applyOptions(want) {'), j = html.indexOf('\n  },\n', i)
function runner(template, run) {
  const logs = []
  const ctx = { Store: { get: () => template, templates: [template] }, clone, log: (...x) => logs.push(x.join(' ')), tplOptions: L.tplOptions, stepForOptions: L.stepForOptions, stepForModel: L.stepForModel }
  const R = vm.runInNewContext(`({ run: null, ${html.slice(i + 2, j)}\n  } })`, ctx)
  R.run = run; return { R, logs }
}
const tpl = {
  id: 't', name: 'Monitor', options: ['Sidestream CO2', 'Microstream CO2', 'IBP'],
  steps: [{ id: 'vis', title: 'Visual' }, { id: 'ibp', title: 'IBP', options: ['IBP'] }, { id: 'side', title: 'Sidestream CO2', options: ['Sidestream CO2'] },
    { id: 'micro', title: 'Microstream CO2', options: ['Microstream CO2'] }, { id: 'co2', title: 'Either CO2', options: ['Sidestream CO2', 'Microstream CO2'] }, { id: 'net', title: 'Network' }],
}
const startWith = (fitted) => {   // what Runner.start does with the ticks
  const run = { templateId: 't', template: clone(tpl), results: {}, options: L.tplOptions(tpl).filter((o) => fitted.includes(o)) }
  run.template.steps = run.template.steps.filter((s) => L.stepForOptions(s, run.options))
  for (const s of run.template.steps) run.results[s.id] = { status: 'pending', rows: [] }
  return run
}
const ids = (run) => run.template.steps.map((s) => s.id).join(' ')

test('a step tied to options is done only when one of them is fitted; untied steps, old tests and templates without options keep every step', () => {
  assert.equal(ids(startWith([])), 'vis net')
  assert.equal(ids(startWith(['Microstream CO2'])), 'vis micro co2 net')
  assert.equal(ids(startWith(['IBP', 'Sidestream CO2'])), 'vis ibp side co2 net')
  assert.equal(L.stepForOptions({ options: ['IBP'] }, undefined), true, 'a test from before options (no run.options) keeps the step')
  assert.equal(L.stepForOptions({}, []), true, 'a step tied to nothing is always done')
  assert.deepEqual([...L.tplOptions({ options: [' IBP ', 'IBP', '', 'Sidestream CO2'] })], ['IBP', 'Sidestream CO2'])
  assert.deepEqual([...L.tplOptions({})], [])
  assert.equal(L.optionBadge(tpl, tpl.steps[4]), 'Sidestream CO2 or Microstream CO2 only'); assert.equal(L.optionBadge(tpl, tpl.steps[0]), '')
})

test('the summary and report say which options were fitted, beside the model', () => {
  const run = startWith(['IBP']); run.extra = [['Tests for model', 'D60']]
  assert.deepEqual(clone(L.runExtras(run)), [['Tests for model', 'D60'], ['Options fitted', 'IBP']])
  assert.deepEqual(clone(L.runExtras(startWith([]))), [['Options fitted', 'None']])
  assert.deepEqual(clone(L.runExtras({ template: { steps: [] } })), [], 'no options: no line')
  assert.match(L.optionTicks('xdOpt', ['IBP', 'A & B'], ['IBP']), /name="xdOpt" value="IBP" checked> IBP.*value="A &#38; B">/s)
})

test('changing the options during a test adds and puts aside steps, keeping every result', () => {
  const run = startWith(['Sidestream CO2'])
  run.results.vis = { status: 'pass', rows: [{ result: 'pass' }] }; run.results.side = { status: 'pass', rows: [{ result: 'pass', value: 6.1 }] }
  const { R, logs } = runner(tpl, run)
  // it was Microstream after all, and has IBP
  assert.equal(R.applyOptions(['Microstream CO2', 'IBP']), true)
  assert.equal(ids(run), 'vis ibp micro co2 net', 'added in the template order; the step for both CO2 options stays')
  assert.deepEqual(clone(run.options), ['Microstream CO2', 'IBP'])
  assert.equal(run.results.side, undefined, 'a step put aside has no result in the test, so it cannot fail it')
  assert.equal(run.results.vis.status, 'pass'); assert.equal(run.results.ibp.status, 'pending'); assert.equal(run.results.co2.status, 'pending')
  assert.equal(run.optParked.length, 1); assert.equal(run.optParked[0].step.id, 'side')
  assert.match(logs.at(-1), /Options fitted changed to Microstream CO2, IBP: 2 steps added, 1 put aside/)
  // ticked again: it comes back with its result, in its place
  run.results.co2 = { status: 'pass', rows: [] }
  assert.equal(R.applyOptions(['Sidestream CO2', 'Microstream CO2', 'IBP']), true)
  assert.equal(ids(run), 'vis ibp side micro co2 net'); assert.equal(run.results.side.rows[0].value, 6.1); assert.equal(run.results.co2.status, 'pass')
  assert.equal(run.optParked, undefined)
  assert.equal(R.applyOptions(['IBP', 'Microstream CO2', 'Sidestream CO2']), false, 'the same options in another order: nothing changes')
})

test('it is wired: start screen, Runner.start, Device details, reload, rerun, report, template editor and copying steps', () => {
  for (const s of [
    "this.opts = tplOptions(t); this.fitted = this.fitted.filter(o => this.opts.includes(o));",   // a template picked: its options offered
    "optionTicks('xdOpt', this.opts, this.fitted)",
    "const fitted = this.run.options = tplOptions(tpl).filter(o => Extras.fitted.includes(o));",
    "optsChanged = !!res.data.options && this.applyOptions(res.data.options)",
    "optionTicks('exOpt', tplOptions(run.template), run.options || [])",
    "steps = steps.filter(st => stepForOptions(st, run.options)); }   // the options ticked for this test",
    "if (Array.isArray(prev.options)) r.options = [...prev.options]; else delete r.options;",
    "for (const [k, v] of runExtras(run)) rows.push([k, v]);",
    "$('#sumBody').innerHTML = runExtras(run).length",
    'data-tploptions', 'data-stepopt',
    "options: Array.isArray(raw.options) && raw.options.length ? raw.options.map(String) : undefined",
    "options: Array.isArray(s.options) && s.options.length ? s.options.map(String) : undefined",
    "if (c.options) { c.options = c.options.filter(o => tplOptions(t).includes(o));",
  ]) assert.ok(html.includes(s), s)
  assert.equal((html.match(/\$\('#runDut'\)\.textContent = this\.headText\(\)/g) || []).length, 3, 'start, resume and Device details show the options')
})

test('the checker knows options: a step can only name the template’s own', () => {
  const vocab = benchVocabulary()
  const t = clone(epm)
  assert.deepEqual(checkTemplate(clone(t), 'x.json', vocab).errors, [])
  const bad = clone(t); bad.template.steps.find((s) => s.options).options = ['Mainstream CO2']
  assert.match(checkTemplate(bad, 'x.json', vocab).errors.join('\n'), /option "Mainstream CO2" is not in the template's options/)
  const twice = clone(t); twice.template.options = ['IBP', 'IBP']
  assert.match(checkTemplate(twice, 'x.json', vocab).errors.join('\n'), /same option twice/)
  const empty = clone(t); empty.template.steps[0].options = []
  assert.match(checkTemplate(empty, 'x.json', vocab).errors.join('\n'), /options must be a list/)
})

test('the ePM12 template asks for Sidestream CO2, Microstream CO2 and IBP', () => {
  const t = epm.template
  assert.deepEqual(t.options, ['Sidestream CO2', 'Microstream CO2', 'IBP'])
  const by = (o) => t.steps.filter((s) => (s.options || []).includes(o)).map((s) => s.title)
  assert.deepEqual(by('Sidestream CO2'), ['Sidestream CO2']); assert.deepEqual(by('Microstream CO2'), ['Microstream CO2'])
  assert.deepEqual(by('IBP'), ['IBP: zero', 'IBP: static pressure, both channels', 'IBP: ART wave', 'IBP: LV wave'])
  assert.ok(t.steps.every((s) => !/otherwise skip this step/i.test(s.instructions || '')), 'no more "skip if not fitted"')
})
