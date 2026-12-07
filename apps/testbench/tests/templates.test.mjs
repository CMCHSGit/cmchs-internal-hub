// npm test --prefix apps/testbench: every template in apps/testbench/templates loads the way the bench will use it (they are the same files as in the
// SharePoint Templates folder): known step types, stable unique step ids, one ESA612 block, applied parts where the leakage steps need them,
// model-only steps naming real models, and the AS/NZS 3551:2012+A2 limits the other CHS templates use.
import { test } from 'node:test'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../templates/', import.meta.url)
const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8')
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))

test('there are templates for the monitors, modules, vital signs monitors and BeneHeart defibrillators', () => {
  for (const want of ['R700', 'uMEC12', 'TM80', 'PM-60', 'VS8', 'VS-600', 'Exergen', 'BeneHeart D1', 'BeneHeart C', 'Sidestream CO2', 'Microstream CO2', 'AG + O2', 'NMT+', 'NMT, BIS', 'rSO2', 'C.O.', 'CCO-SvO2', 'CO2 + O2', 'EEG', 'IBP', 'PiCCO', 'BatteryFeed 20', 'Masimo Rad-97', 'Masimo Radical-7', 'Masimo Root', 'Masimo Root with Radical-7', 'Masimo Rad-G', 'N1 with N1 TDS and N1 Handle', 'Vetal 3', 'ePM12']) {
    assert.ok(files.some((f) => f.includes(want)), `a template for ${want}`)
  }
})

// Templates from the CHS Ansur library or made earlier (not by the generators here): checked for structure only. Their limits still
// follow the old Ansur template (e.g. earth leakage 500/1000 µA, see change-log.md); the bench gives every step a fresh id on loading.
const LEGACY = ['Medical power supply', 'A7 Anaesthetic', 'A9 Anaesthetic', 'D30-D60', 'Patient Monitor and OR Modules', 'Patient monitor.json', 'In-service test']   // 'Patient monitor.json': an engineer's own template (earth leakage 500/1000 µA); 'In-service test': AS/NZS 3760, not 3551, so its limits differ
for (const f of files) {
  const legacy = LEGACY.some((l) => f.includes(l))
  test(`template ${f} is ready for the bench${legacy ? ' (older template: structure only)' : ''}`, () => {
    const j = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), t = j.template
    assert.equal(j.format, 'chs-test-bench-template')
    assert.ok(t.name && t.desc && t.dut[0] === 'Serial number')
    const ids = t.steps.map((s) => s.id)
    if (!legacy) { assert.equal(new Set(ids).size, ids.length, 'step ids are unique'); assert.ok(ids.every(Boolean), 'every step has an id') }
    for (const s of t.steps) {
      assert.ok(s.type === 'check' || html.includes(`${s.type}:`), `bench knows ${s.type}`)
      if (s.type === 'check') assert.ok((s.params.items || []).length || (s.params.readings || []).length, `${s.id} has something to check`)
      // A probe test's readings are only recorded: their limits are per probe model, not per template (compared by the tester).
      if (!(s.params && s.params.perProbe)) for (const r of (s.params && s.params.readings) || []) assert.ok(r.lo !== '' || r.hi !== '', `${s.id}: “${r.label}” has a limit`)
      if (s.models) { assert.ok(t.models && t.models.length > 1); for (const m of s.models) assert.ok(t.models.includes(m), `${s.id}: model ${m}`) }
      if (legacy) continue
      if (s.type === 'esa_earthl') for (const c of s.params.conds) assert.equal(c.hi, { NC: 5000, ON: 10000 }[c.c], 'earth leakage 5000 / 10000 µA (B11.6)')
      if (s.type === 'esa_ins' && s.params.target === 'MAINS_AP') assert.equal(s.params.lo, 1, 'mains to applied parts over 1 MΩ (B9.3)')
      if (s.type === 'esa_pe') assert.ok(s.params.hi <= 0.2)
    }
    const esa = t.steps.map((s, i) => (s.type.startsWith('esa_') ? i : -1)).filter((i) => i >= 0)
    if (!legacy && esa.length > 1) assert.equal(esa[esa.length - 1] - esa[0], esa.length - 1, 'the ESA612 steps are one block')
    if (t.steps.some((s) => s.type === 'esa_pat' || s.type === 'esa_map')) assert.ok(t.appliedParts && t.appliedParts.length, 'applied parts for the leakage steps')
    const seen = new Set(t.steps.filter((s) => s.type === 'esa_ins').map((s) => s.params.target)); assert.equal(seen.size, t.steps.filter((s) => s.type === 'esa_ins').length, 'no insulation step twice')
  })
}

test('the BeneHeart templates: internally powered units have no mains, earth or insulation steps; the D1 has Pro-only steps', () => {
  const get = (n) => JSON.parse(readFileSync(new URL(files.find((f) => f.includes(n)), dir), 'utf8')).template
  for (const n of ['BeneHeart D1', 'BeneHeart C']) for (const s of get(n).steps) assert.ok(!['esa_mains', 'esa_pe', 'esa_ins', 'esa_earthl'].includes(s.type), `${n}: ${s.type}`)
  const d1 = get('BeneHeart D1')
  assert.deepEqual(d1.models, ['Pro', 'Public'])
  assert.ok(d1.steps.filter((s) => s.models && s.models.join() === 'Pro').length >= 4)
  const aed = d1.steps.find((s) => s.id === 'aed'); assert.equal(aed.models, undefined, 'the AED test is for both')
})

test('modules are in their own group, and the general patient monitors are highlighted', () => {
  const all = files.map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).template)
  for (const t of all.filter((x) => /\bModules?\b/.test(x.name) && !/Monitor/.test(x.name))) assert.equal(t.category, 'Modules', t.name)
  for (const n of ['R700', 'TM80', 'PM-60', 'VS8', 'VS-600']) assert.equal(all.find((t) => t.name.includes(n)).highlight, true, n)
  assert.ok(!all.some((t) => t.category === 'Modules' && t.highlight))
  assert.match(html, /const CATEGORIES = \['Anaesthesia', 'Monitoring', 'Modules'/)
  assert.match(html, /\.tpl-tile\.hl\{/)
  assert.match(html, /highlight: !!raw\.highlight/, 'the flag survives loading a template from a file')
})

test('the BatteryFeed 20 charger station template: Class I, no applied parts, earth and insulation then touch and earth leakage, then the charging checks', () => {
  const t = JSON.parse(readFileSync(new URL('Mindray BatteryFeed 20 Charger Station - Test Bench template.json', dir), 'utf8')).template
  assert.deepEqual(t.appliedParts, [])
  // By title: a template saved from the bench (a colour picked, say) gets fresh step ids.
  const T = { visual: 'Visual inspection', mains: 'Mains voltage', 'lead-pe': 'AC power cord: earth continuity', 'bond-inlet': 'Earth bond: AC socket', 'ins-mains-pe': 'Insulation: mains to protective earth', 'ins-mains-ne': 'Insulation: mains to accessible non-earthed parts', touch: 'Touch current', 'earth-leak': 'Earth leakage', 'power-on': 'Power-on test and indicators', 'bay-1': 'Charging bay 1', 'bay-2': 'Charging bay 2', finish: 'Finish' }
  const ids = t.steps.map((s) => Object.keys(T).find((k) => T[k] === s.title) || s.id)
  assert.deepEqual(ids.slice(0, 8), ['visual', 'mains', 'lead-pe', 'bond-inlet', 'ins-mains-pe', 'ins-mains-ne', 'touch', 'earth-leak'])
  assert.ok(!t.steps.some((s) => s.type === 'esa_pat' || s.type === 'esa_map'), 'nothing is applied to a patient')
  const by = (id) => t.steps.find((s) => s.title === T[id])
  assert.equal(by('lead-pe').params.hi, 0.2); assert.equal(by('bond-inlet').params.hi, 0.1)
  assert.equal(by('ins-mains-pe').params.lo, 1); assert.equal(by('ins-mains-ne').params.lo, 1)
  assert.deepEqual(by('touch').params.conds.map((c) => c.hi), [100, 500, 500])
  assert.deepEqual(by('earth-leak').params.conds.map((c) => c.hi), [5000, 10000])
  assert.deepEqual(ids.slice(8), ['power-on', 'bay-1', 'bay-2', 'finish'], 'the checks come after the electrical tests')
})

test('IBP is zeroed from the bench (ProSim channels at 0 mmHg) right before the static-pressure step', () => {
  for (const f of ['Patient Monitor and OR Modules', 'Mindray N1 with N1 TDS', 'Mindray D30-D60', 'Mindray IBP Module', 'Patient monitor.json', 'Mindray ePM12', 'Mindray uMEC12 Patient']) {
    const file = files.find((x) => x.includes(f)); assert.ok(file, f)
    const steps = JSON.parse(readFileSync(new URL(file, dir), 'utf8')).template.steps
    const z = steps.findIndex((s) => (s.params && s.params.text) === 'IBPS=1,+000\nIBPS=2,+000'); assert.ok(z >= 0, `${f} has the zero step`)   // by its commands: engineers rename steps
    assert.equal(steps[z].type, 'ps_custom'); assert.equal(steps[z].params.text, 'IBPS=1,+000\nIBPS=2,+000')
    assert.ok(/IBPS=1,\+200|IBP Performance Test/.test(JSON.stringify(steps[z + 1].params) + steps[z + 1].title), `${f}: the static pressure comes next`)
    if (f === 'Mindray D30-D60') assert.deepEqual(steps[z].models, ['D60'], 'D60 only, like its IBP steps')
  }
})

test('every template, the built-in samples and a new template ask for the testing company and engineer', () => {
  for (const f of files) {
    const dut = JSON.parse(readFileSync(new URL(f, dir), 'utf8')).template.dut || []
    assert.ok(dut.some((k) => /^testing engineer/i.test(k.trim())), `${f} has Testing engineer`)
  }
  const builtIn = [...html.matchAll(/dut: (\[[^\]]*\])/g)].map((m) => m[1])
  assert.ok(builtIn.length >= 4)
  for (const d of builtIn) assert.ok(d.includes("'Testing company'") && d.includes("'Testing engineer'"), d)
})

test('the Sidestream and Microstream CO2 modules have the electrical safety sequence: module in its monitor, CO2 type BF on RA', () => {
  for (const n of ['Sidestream CO2', 'Microstream CO2']) {
    const t = JSON.parse(readFileSync(new URL(files.find((f) => f.includes(n)), dir), 'utf8')).template
    assert.deepEqual(t.steps.filter((s) => s.type.startsWith('esa_')).map((s) => s.type), ['esa_mains', 'esa_pe', 'esa_ins', 'esa_ins', 'esa_ins', 'esa_encl', 'esa_earthl', 'esa_pat', 'esa_map'], n)
    assert.deepEqual(t.appliedParts.map((g) => [g.name, g.apclass, g.leads.join()]), [['CO2', 'BF', 'RA']], n)
    assert.equal(t.category, 'Modules', n)
    assert.match(t.steps.find((s) => s.type === 'esa_mains').instructions, /Fit the (sidestream|microstream) CO2 module in a monitor/, n)
    assert.ok(t.dut.includes('Testing company') && t.dut.includes('Testing engineer'), n)
  }
})

test('the Masimo Root with Radical-7 set: the Root’s electrical safety and limits, then the Radical-7 undocked, one report for both', () => {
  const read = (n) => JSON.parse(readFileSync(new URL(files.find((f) => f.startsWith(n + ' - ')), dir), 'utf8')).template
  const set = read('Masimo Root with Radical-7'), root = read('Masimo Root Patient Monitoring Platform')
  const lim = (t) => t.steps.filter((s) => s.type !== 'check' || s.params.readings).map((s) => [s.type, s.params.target, s.params.hi, s.params.lo, s.params.conds, s.params.readings])
  assert.deepEqual(lim(set), lim(root), 'the same limits as the Root template')
  assert.deepEqual(set.appliedParts.map((g) => [g.apclass, g.leads.join()]), [['BF', 'RA']])
  assert.match(set.desc, /Other devices in this test/)
  assert.deepEqual(set.steps.slice(-2).map((s) => s.title), ['Radical-7 undocked', 'Root battery'])
  assert.equal(new Set(set.steps.map((s) => s.id)).size, set.steps.length, 'step ids are unique')
  assert.ok(!JSON.stringify(set.steps).includes('the device’s mains lead'), 'every set-up names the Root')
})

test('vet templates are in product groups (ultrasound in its own, for vet and human), and vet reports carry the Cass Medical logo', () => {
  const groups = {}
  for (const f of files) { const t = JSON.parse(readFileSync(new URL(f, dir), 'utf8')).template; if (/\bvet|ultrasound/i.test(t.category || '')) (groups[t.category] ||= []).push(t.name) }
  assert.deepEqual(Object.keys(groups).sort(), ['Other vet', 'Ultrasound', 'Vet anaesthesia', 'Vet infusion pumps', 'Vet patient monitors'], 'none left in the old single "Vet" group; ultrasound is not only vet')
  assert.ok(groups.Ultrasound.length >= 19 && groups['Vet patient monitors'].includes('Mindray uMEC12 Vet Patient Monitor'))
  assert.ok(html.includes("const isVetTemplate = (t) => /\\bvet/i.test(String((t && t.category) || ''));"), 'a vet group is told by its name')
  assert.ok(html.includes("const CASS_LOGO = 'data:image/jpeg;base64,/9j/"), 'the Cass logo is in the page')
  assert.ok(html.includes('brand.jpg ? await pdf.embedJpg(logoBytes) : await pdf.embedPng(logoBytes)'), 'the PDF uses it for a vet template')
  assert.ok(html.includes('alt="${reportBrand(run).name}"'), 'so does the printed page')
})

test('an ultrasound test asks whose logo its report carries, and keeps the answer', () => {
  const a = html.indexOf('const isVetTemplate'), b = html.indexOf('/* How each engineer has arranged')
  const L = vm.runInNewContext(html.slice(a, b) + '; ({ asksBrand, brandOf })', { $: () => ({ src: 'data:image/png;base64,' }) })
  assert.equal(L.asksBrand({ category: 'Ultrasound' }), true); assert.equal(L.asksBrand({ category: 'Vet patient monitors' }), false)
  assert.equal(L.brandOf({ template: { category: 'Ultrasound' } }), 'chs', 'not chosen (an older test): CHS')
  assert.equal(L.brandOf({ template: { category: 'Ultrasound' }, brand: 'cass' }), 'cass')
  assert.equal(L.brandOf({ template: { category: 'Other vet' } }), 'cass', 'a vet group: Cass without asking')
  assert.equal(L.brandOf({ template: { category: 'Monitoring' } }), 'chs')
  assert.ok(html.includes("if (asksBrand(t) && !BRANDS[Extras.brand]) { toast('Choose the report logo first"), 'Start waits for the choice')
  assert.ok(html.includes('if (asksBrand(tpl) && BRANDS[Extras.brand]) this.run.brand = Extras.brand;') && html.includes('if (prev.brand) r.brand = prev.brand; else delete r.brand;'), 'the test keeps it, and so does a rerun')
  assert.ok(html.includes('name="exBrand"') && html.includes('if (BRANDS[res.data.brand]) run.brand = res.data.brand;'), 'Device details can change it')
})

test('the Templates tab list has a search: the same matching as Run a test, matching groups open, Enter opens the only match', () => {
  assert.ok(html.includes('id="tplLSearch"'), 'the box above the list')
  assert.ok(html.includes("l.filter(t => Layout.matches(t, q))]).filter(g => g[1].length) : groupTemplates(Store.templates);"), 'filters with Layout.matches')
  assert.ok(html.includes("shut = !q && folded.has(cat)"), 'a search shows folded groups open')
  assert.ok(html.includes("$('#tplLSearch').addEventListener('input', () => this.renderTplList());"))
})

test('a group nobody has coloured gets a colour automatically; a chosen colour or "no colour" still wins', () => {
  const a = html.indexOf('const HL_COLOURS'), b = html.indexOf('const blankLayout')
  const L = vm.runInNewContext(html.slice(a, b) + '; ({ autoGroupColor, GROUP_AUTO_COLOURS, HL_COLOURS })')
  for (const t of files.map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).template).filter((t) => t.category)) assert.ok(L.HL_COLOURS[L.autoGroupColor(t.category)], `${t.category} has a colour`)
  assert.equal(L.autoGroupColor('Vet infusion pumps'), 'orange'); assert.equal(L.autoGroupColor('ultrasound'), 'blue')
  assert.equal(L.autoGroupColor('Other'), ''); assert.equal(L.autoGroupColor(''), '')
  const c = L.autoGroupColor('Sterilisers'); assert.ok(L.HL_COLOURS[c] && !Object.values(L.GROUP_AUTO_COLOURS).includes(c), 'a new group: a colour the named groups don’t use')
  assert.equal(L.autoGroupColor('Sterilisers'), c, 'the same every time')
  assert.ok(html.includes("const c = name in d ? d[name] : name in tm ? tm[name] : autoGroupColor(name);"), 'only when neither this laptop nor the team has set one')
})

test('the Templates tab shows templates or the test library, one at a time, by two tabs (remembered on this laptop)', () => {
  assert.ok(html.includes('data-libtab="tpl"') && html.includes('data-libtab="lib"'), 'the two tabs')
  assert.ok(html.includes('<div id="libPaneLib" role="tabpanel" aria-label="Test library" hidden>') && html.includes('<div class="panel-body" id="palette"></div>'), 'the library is a pane of its own')
  assert.ok(html.includes("localStorage.setItem('chsBench.libTab', w)"))
})
