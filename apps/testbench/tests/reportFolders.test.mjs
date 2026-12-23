// npm test --prefix apps/testbench — customer report folders on this laptop (src/reportFolders.js). Made-up customers only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NO_CUSTOMER } from '../src/reports.js'
import { customersToFile, filesByPo, folderForCustomer, folderKey, jobDirectory, jobFolderName, memoryFolders, pickerId, savedFolder, testsMissingPo, writeReports } from '../src/reportFolders.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('a customer folder is remembered by the name, whatever the capitals and punctuation', async () => {
  const store = memoryFolders()
  await store.put('Hutt Hospital', { name: 'Hutt reports' })
  assert.equal(folderKey('Hutt Hospital'), folderKey('hutt  hospital'))
  assert.equal(savedFolder(await store.list(), 'Hutt Hospital').handle.name, 'Hutt reports')
  assert.equal(savedFolder(await store.list(), 'HUTT-HOSPITAL').handle.name, 'Hutt reports')
  assert.equal(savedFolder(await store.list(), 'Hutt'), null, 'a shorter name is a different customer')
  assert.equal(savedFolder(await store.list(), NO_CUSTOMER), null)
  await store.remove('hutt hospital')
  assert.equal(await store.get('Hutt Hospital'), null)
})

test('the tests being attached name their own customers, once each, and a test with none is its own group', () => {
  const groups = [
    { customer: 'Hutt Hospital' },
    { customer: 'hutt hospital' },
    { customer: 'Waikato DHB' },
    { customer: '' },
    { customer: 'Waikato DHB' },
  ]
  assert.deepEqual(customersToFile(groups), ['Hutt Hospital', 'Waikato DHB', NO_CUSTOMER])
})

test('a saved folder is used; otherwise the window opens and the choice is kept. No customer always asks and is not kept', async () => {
  const store = memoryFolders()
  const hutt = { name: 'Hutt reports', queryPermission: async () => 'granted' }
  await store.put('Hutt Hospital', hutt)
  const again = await folderForCustomer(store, 'Hutt Hospital', () => { throw new Error('should not ask') })
  assert.equal(again.handle, hutt)
  assert.equal(again.remembered, true)

  let asked = 0
  const picked = { name: 'Waikato reports' }
  const first = await folderForCustomer(store, 'Waikato DHB', () => { asked++; return picked })
  assert.equal(asked, 1)
  assert.equal(first.remembered, false)
  assert.equal((await store.get('Waikato DHB')).handle, picked)

  await folderForCustomer(store, NO_CUSTOMER, () => ({ name: 'Somewhere' }))
  assert.equal(await store.get(NO_CUSTOMER), null)
})

test('a folder write leaves a file that is already there, and one failure does not stop the rest', async () => {
  const files = [{ name: 'a.pdf' }, { name: 'b.mtr' }, { name: 'c.pdf' }]
  const r = await writeReports({}, files, {
    same: async (_dir, f) => f.name === 'b.mtr',
    write: async (_dir, f) => { if (f.name === 'c.pdf') throw new Error('busy') },
    pause: async () => {},
  })
  assert.equal(r.saved, 1)
  assert.equal(r.unchanged, 1)
  assert.equal(r.failed.length, 1)
  assert.equal(r.failed[0].name, 'c.pdf')
})

test('the folder inside the year folder is the sale’s PO number, and a test with none is refused', async () => {
  assert.equal(jobFolderName('PO-4481 / ICU: monitors'), 'PO-4481 ICU monitors')
  assert.equal(jobFolderName({ id: '209676', label: '#209676 Some Hospital · ICU' }), '', 'a job is not a folder name')
  assert.equal(jobFolderName('   '), '')
  assert.deepEqual(testsMissingPo([{ po: 'PO-1', serial: 'A' }, { po: '  ', serial: 'B' }, { shared: true, po: '', serial: 'C' }, { serial: 'D' }]).map((g) => g.serial), ['B', 'D'])
  assert.deepEqual(filesByPo([
    { po: 'PO-1', files: [{ name: 'a.pdf' }] },
    { po: 'PO-2', files: [{ name: 'b.mtr' }] },
    { po: 'PO-1 / x', files: [{ name: 'c.pdf' }] },
  ]).map(([name, files]) => [name, files.map((f) => f.name)]), [['PO-1', ['a.pdf']], ['PO-2', ['b.mtr']], ['PO-1 x', ['c.pdf']]])
  const made = []
  const year = { name: '2026', getDirectoryHandle: async (name, opts) => { made.push([name, opts]); return { name } } }
  const dir = await jobDirectory(year, 'PO-4481', { pause: async () => {} })
  assert.deepEqual(made, [['PO-4481', { create: true }]])
  assert.equal(dir.name, 'PO-4481')
  const again = await jobDirectory(year, 'PO-4481', { pause: async () => {} })
  assert.equal(again.name, 'PO-4481', 'an existing folder is the one used')
  await assert.rejects(jobDirectory(year, '   '), /needs a name/)
})

test('Attach saves into the PO folder inside the customer’s year folder before it sends', () => {
  const ui = read('../src/Reports.jsx')
  const attach = ui.slice(ui.indexOf('async function attach()'), ui.indexOf('/** One test\'s Ansur record'))
  const save = ui.slice(ui.indexOf('async function save()'), ui.indexOf('/** The PDF of each ticked test'))
  const shared = ui.slice(ui.indexOf('async function yearFolders('), ui.indexOf('async function save()'))
  assert.ok(shared.includes('customersToFile(') && shared.includes('folderForCustomer(') && shared.includes('jobDirectory(') && shared.includes('filesByPo(') && shared.includes('writeReports('), 'the year folder, then a folder for the PO')
  for (const fn of [attach, save]) assert.ok(fn.includes('yearFolders(') && fn.includes('fileInFolders(') && fn.includes('testsMissingPo('), 'Save and Attach file in the same place, the same way')
  assert.ok(!save.includes('onAttach'), 'Save sends nothing')
  assert.ok(save.indexOf('testsMissingPo(') < save.indexOf('yearFolders(') && save.indexOf('yearFolders(') < save.indexOf('setBusy(true)'), 'Save: PO first, then the folder window while the click counts')
  assert.ok(attach.includes('pickedPdfs()') && !attach.includes('withMtr()'), 'the job still gets the PDFs only')
  assert.ok(!(attach + shared + save).includes('PDF_FOLDER') && !(attach + shared + save).includes('getDirectoryHandle'), 'the PO folder is inside the year folder, not a PDF reports subfolder')
  assert.ok(attach.indexOf('testsMissingPo(') < attach.indexOf('yearFolders('), 'a test with no PO is refused before the folder window')
  assert.ok(!attach.includes('rememberJobFolder') && !attach.includes('setJobDir'), 'the folder name is the PO on the test')
  assert.ok(attach.indexOf('yearFolders(') < attach.indexOf('setBusy(true)'), 'the folder window opens while the click still counts')
  assert.ok(shared.includes("e?.name === 'AbortError'") && shared.includes('Nothing was sent'), 'closing the window does not attach')
  assert.ok(attach.includes('attachCount && canPickFolder'), 'updating the job only does not ask for a folder')
  assert.ok(shared.includes('Saved ${filed.saved} test file') && !/logActivity\([^\n]*plan\.name/.test(shared), 'the activity line is a count')
  assert.ok(ui.split('showDirectoryPicker').length <= 5, 'Attach does not open the folder window itself')
  const section = read('../src/section.jsx')
  assert.ok(section.includes("import ReportFolders from './ReportFolders.jsx'") && section.includes("t === 'folders'") && section.includes('>Report folders</button>') && section.includes("{tab === 'folders' && <ReportFolders />}"))
  assert.ok(section.includes('poOf(run.dut)'), 'a shared test keeps the PO from the test itself')
  const bench = read('../bench/index.html')
  assert.ok(bench.includes('function withPo(') && bench.includes('withPo(t.dut || [])') && bench.includes('Enter the PO number first'), 'the start form asks for the PO and will not start without it')
})

test('the folder window’s id is one Chrome accepts, whatever the customer is called', () => {
  const ok = (id) => /^[A-Za-z0-9_-]{1,32}$/.test(id)
  for (const name of ['Animal Care Vet', 'A&B Vets (Ōtaki) Ltd.', 'Hutt', 'Te Whatu Ora – Health New Zealand Capital, Coast and Hutt Valley', '!!!', NO_CUSTOMER]) assert.ok(ok(pickerId(name)), `${name}: ${pickerId(name)}`)
  assert.equal(pickerId('Animal Care Vet'), 'chs-cust-animal-care-vet')
  assert.equal(pickerId('animal care vet'), pickerId('Animal Care Vet'), 'the same customer, however it is written')
  const a = pickerId('Te Whatu Ora – Health New Zealand Capital, Coast and Hutt Valley'), b = pickerId('Te Whatu Ora – Health New Zealand Waikato')
  assert.notEqual(a, b, 'two long names that start the same still get their own')
  assert.ok(!read('../src/ReportFolders.jsx').includes('chs-bench-cust-') && read('../src/ReportFolders.jsx').includes('id: pickerId(called)'), 'the Report folders tab uses the same id')
})

test('the pages import every report-folder helper they use (a missing one stopped the Report folders tab, 21 to 23 Dec 2026)', () => {
  const helpers = [...read('../src/reportFolders.js').matchAll(/export (?:async )?function (\w+)/g)].map((m) => m[1])
  assert.ok(helpers.includes('folderKey') && helpers.length > 8)
  for (const page of ['../src/ReportFolders.jsx', '../src/Reports.jsx']) {
    const src = read(page), from = (src.match(/import \{([^}]*)\} from '\.\/reportFolders\.js'/) || [])[1] || ''
    const have = from.split(',').map((x) => x.trim())
    for (const name of helpers) if (new RegExp(`(?<![\\w.])${name}\\(`).test(src)) assert.ok(have.includes(name), `${page} uses ${name} without importing it`)
  }
})

test('writing the files counts every one, the refused ones too', async () => {
  let n = 0
  const r = await writeReports({}, [{ name: 'a.pdf' }, { name: 'b.pdf' }, { name: 'c.mtr' }], { same: async (d, f) => f.name === 'a.pdf', write: async (d, f) => { if (f.name === 'b.pdf') throw new Error('refused') }, each: () => n++, pause: async () => {} })
  assert.equal(n, 3); assert.equal(r.saved, 1); assert.equal(r.unchanged, 1); assert.deepEqual(r.failed.map((x) => x.name), ['b.pdf'])
})
