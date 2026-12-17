// node --test apps/checklists/tests — reading the device export, and what the list does with it.
// Devices below are made up; the layout (tab-padded values, status text, a newest-first location log) is the
// central station's real export.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_STEPS, NO_DEPARTMENT, mainOf, departmentOf, exportRows, exportHeaders, latestTick, newStepId, progressLabel, progressOf, stateOf, stepsFromText, stepsOf, tickOf, filterItems, groupByDepartment, lastSeen, parseDevices, parseStatus,
  sharedSerials, sortItems, summarise, toCsv, fileSafe, niceStamp, newDevice, findBySerial, matchScan, bestMatches, suggestName, parseManualLines, newOnly,
  parseTaskLines, detailsOf, compactExport,
} from '../src/model.js'
import { NO_FILTER, normaliseView } from '../src/prefs.js'

const EXPORT_HEADERS = exportHeaders()

const HEADER = ['Device ID', 'Device Category', 'Device Model', 'Device Serial Number', 'Device Code', 'Asset Number', 'Device Name', 'Device Status', 'Location',
  'Facility', 'Department', 'Room No', 'Bed No', 'Error Information', 'IP Address', 'Wireless MAC address', 'Wired MAC address', 'Central Station IP Address',
  'Battery Healthy', 'Battery Cycle Number', 'Battery Full Capacity', 'Version', 'Version Detail Info', 'Location Detail Info', 'Alarm Detail Info']
const T = (v) => '\t' + v // the export pads every value with a tab
const row = (o) => HEADER.map((h) => T(o[h] ?? ''))
const dev = (o) => row({ 'Device Category': 'Transport Monitor', 'Device Model': 'BeneVision N1', Facility: 'NSH', Version: '02.41.00.01 273831', ...o })

const rows = [
  HEADER,
  dev({ 'Device ID': '00-0F-14-04-9B-3A-D1-9D', 'Device Serial Number': 'AA3-41084001', 'Device Name': 'N1-WHA304525', 'Device Status': 'Working', Location: 'TAHI C1', 'Location Detail Info': '2026-08-29 08:12:53  TAHI C1; 2026-08-28 23:46:18  TR-285; ' }),
  dev({ 'Device ID': '00-0F-14-04-9B-3A-5E-4D', 'Device Serial Number': 'AA3-3C082960', 'Device Name': 'N1-WHA301474', 'Device Status': 'Offline ( 2026-10-23  12:06:14 ) ', 'Location Detail Info': '2026-10-23 12:02:57  Transit 7; 2026-10-22 13:43:01  Transit 7; ' }),
  dev({ 'Device ID': '00-0F-14-04-9B-1B-33-68', 'Device Serial Number': 'AA3-05021195', 'Device Name': 'N1-WHA283495', 'Device Status': 'Shutdown ( 2026-10-26  16:46:15 ) ', Department: 'CCU', Location: 'CCU CC.3', Version: '02.39.00.01 231998' }),
  dev({ 'Device ID': '00-0F-14-04-9B-1A-F4-08', 'Device Serial Number': 'AA3-05021214', 'Device Name': 'N1-WHA283181', 'Device Status': 'Standby', Department: 'ED2', Location: 'ED2 Bed 4' }),
  dev({ 'Device ID': '00-0F-14-04-9B-47-8C-E0', 'Device Serial Number': 'AA3-05021214', 'Device Name': 'N1-WHA283182', 'Device Status': 'Working', Department: 'ED10', Location: 'ED10 Bed 1', 'Error Information': 'Error ( Battery2 Service Required ) ' }),
  dev({ 'Device ID': '00-0F-14-04-9B-1A-F4-08', 'Device Serial Number': 'AA3-05021214', 'Device Name': 'N1-WHA283181', 'Device Status': 'Working', Department: 'ED2', Location: 'ED2 Bed 5' }), // the same Device ID again
  row({}), // blank line
  dev({ 'Device Name': 'no id and no serial', 'Device Status': 'Working' }),
]

test('the status text becomes a status and the time it started', () => {
  assert.deepEqual(parseStatus('\tOffline ( 2026-10-27  11:43:00 ) '), { status: 'Offline', since: '2026-10-27 11:43' })
  assert.deepEqual(parseStatus('Shutdown ( 2026-10-26  16:46:15 )'), { status: 'Shutdown', since: '2026-10-26 16:46' })
  assert.deepEqual(parseStatus('Working'), { status: 'Working', since: '' })
  assert.deepEqual(parseStatus('standby'), { status: 'Standby', since: '' })
  assert.deepEqual(parseStatus(''), { status: 'Unknown', since: '' })
})

test('the last location is the newest entry in the location log', () => {
  assert.deepEqual(lastSeen('2026-10-23 12:02:57  Transit 7; 2026-10-22 13:43:01  Transit 7; '), { at: '2026-10-23 12:02', place: 'Transit 7' })
  assert.deepEqual(lastSeen('2026-10-24 09:45:00  EDN  N-ED ED09;'), { at: '2026-10-24 09:45', place: 'EDN N-ED ED09' })
  assert.deepEqual(lastSeen(''), { at: '', place: '' })
})

test('a department the export leaves blank is taken from the location, and marked as a guess', () => {
  assert.deepEqual(departmentOf({ department: 'CCU', location: 'CCU CC.3' }), { department: 'CCU', guessed: false })
  assert.deepEqual(departmentOf({ department: '', location: 'EDW W-ED RES02' }), { department: 'EDW', guessed: true })
  assert.deepEqual(departmentOf({ department: '', location: '', lastPlace: 'Transit 7' }), { department: 'Transit', guessed: true })
  assert.deepEqual(departmentOf({ department: '', location: '', lastPlace: '' }), { department: '', guessed: false })
})

test('the export is read by header: trimmed values, one device per Device ID', () => {
  const { devices, skipped, duplicates, error } = parseDevices(rows)
  assert.equal(error, null)
  assert.equal(devices.length, 5)
  assert.equal(skipped, 1, 'the row with no id and no serial')
  assert.equal(duplicates, 1, 'the repeated Device ID')

  const a = devices.find((d) => d.name === 'N1-WHA304525')
  assert.equal(a.id, '00-0F-14-04-9B-3A-D1-9D')
  assert.equal(a.serial, 'AA3-41084001')
  assert.equal(a.category, 'Transport Monitor')
  assert.equal(a.status, 'Working')
  assert.equal(a.department, 'TAHI')
  assert.equal(a.deptGuessed, true)
  assert.equal(a.location, 'TAHI C1')
  assert.equal(a.version, '02.41.00.01')
  assert.equal(a.versionFull, '02.41.00.01 273831')

  const off = devices.find((d) => d.name === 'N1-WHA301474')
  assert.equal(off.status, 'Offline')
  assert.equal(off.statusSince, '2026-10-23 12:06')
  assert.equal(off.location, 'Transit 7', 'with no Location, the last place it was seen')
  assert.equal(off.lastSeenAt, '2026-10-23 12:02')

  const dup = devices.filter((d) => d.name === 'N1-WHA283181')
  assert.equal(dup.length, 1)
  assert.equal(dup[0].location, 'ED2 Bed 5', 'the later row wins')
  assert.equal(devices.find((d) => d.name === 'N1-WHA283182').error, 'Battery2 Service Required')
})

test('a file with no recognisable header says so', () => {
  const out = parseDevices([['a', 'b'], ['1', '2']])
  assert.match(out.error, /No header row/)
  assert.deepEqual(out.devices, [])
})

test('other spellings of the columns are accepted, and the header need not be the first row', () => {
  const out = parseDevices([['Exported from the central station'], [], ['Serial No', 'Type', 'Status', 'Dept', 'Name'], ['S1', 'Monitor', 'Working', 'ICU', 'Bed 1']])
  assert.equal(out.error, null)
  assert.equal(out.devices[0].id, 'sn-S1')
  assert.equal(out.devices[0].department, 'ICU')
  assert.equal(out.devices[0].category, 'Monitor')
})

const items = [
  { id: 'a', name: 'N1-A', serial: 'S1', status: 'Working', department: 'TTHSU', version: '02.41.00.01', location: 'TTHSU 1', result: 'done', doneByName: 'Ann' },
  { id: 'b', name: 'N1-B', serial: 'S2', status: 'Offline', department: 'ED10', version: '02.39.00.01', location: 'ED10 2', result: '' },
  { id: 'c', name: 'N1-C', serial: 'S3', status: 'Offline', department: 'ED2', version: '02.39.00.01', location: 'ED2 1', result: 'notfound' },
  { id: 'd', name: 'N1-D', serial: 'S4', status: 'Shutdown', department: '', version: '02.39.00.01', location: '', result: '' },
  { id: 'e', name: 'N1-E', serial: 's2', status: 'Standby', department: 'TTHSU', version: '02.41.00.01', location: 'TTHSU 3', result: '', note: 'in the cupboard' },
]

test('sorting by department: numbers in order (ED2 before ED10), no department last, either way round', () => {
  assert.deepEqual(sortItems(items, 'department', 1).map((i) => i.id), ['c', 'b', 'a', 'e', 'd'])
  assert.deepEqual(sortItems(items, 'department', -1).map((i) => i.id), ['a', 'e', 'b', 'c', 'd'])
})

test('sorting by status follows the usual order, and by result puts what is left to do first', () => {
  assert.deepEqual(sortItems(items, 'status', 1).map((i) => i.status), ['Working', 'Standby', 'Offline', 'Offline', 'Shutdown'])
  assert.deepEqual(sortItems(items, 'result', 1).map((i) => i.id).slice(0, 3).sort(), ['b', 'd', 'e'])
  assert.equal(sortItems(items, 'result', 1).at(-1).id, 'a')
})

test('sorting leaves the list it was given alone', () => {
  const before = items.map((i) => i.id).join()
  sortItems(items, 'serial', -1)
  assert.equal(items.map((i) => i.id).join(), before)
})

test('filters: what is left to do, one department, no department, a search', () => {
  assert.deepEqual(filterItems(items, { show: 'todo' }).map((i) => i.id), ['b', 'd', 'e'])
  assert.deepEqual(filterItems(items, { show: 'done' }).map((i) => i.id), ['a'])
  assert.deepEqual(filterItems(items, { show: 'notfound' }).map((i) => i.id), ['c'])
  assert.deepEqual(filterItems(items, { department: 'TTHSU' }).map((i) => i.id), ['a', 'e'])
  assert.deepEqual(filterItems(items, { department: NO_DEPARTMENT }).map((i) => i.id), ['d'])
  assert.deepEqual(filterItems(items, { status: 'Offline', version: '02.39.00.01' }).map((i) => i.id), ['b', 'c'])
  assert.deepEqual(filterItems(items, { q: 'cupboard' }).map((i) => i.id), ['e'])
  assert.deepEqual(filterItems(items, { q: 'ann tthsu' }).map((i) => i.id), ['a'], 'every word must match, in any column')
  assert.equal(filterItems(items, { show: 'all' }).length, 5)
})

test('the counts: done, couldn’t find, to do, by department and by status', () => {
  const s = summarise(items)
  assert.equal(s.total, 5)
  assert.equal(s.done, 1)
  assert.equal(s.notfound, 1)
  assert.equal(s.todo, 3)
  assert.equal(s.uniqueSerials, 4, 'S2 and s2 are one serial number')
  assert.equal(s.sharedSerials, 1)
  assert.deepEqual(s.byStatus, { Working: 1, Offline: 2, Shutdown: 1, Standby: 1 })
  assert.deepEqual(s.departments.map((d) => [d.name, d.total, d.done]), [['ED2', 1, 0], ['ED10', 1, 0], ['TTHSU', 2, 1], ['', 1, 0]])
  assert.deepEqual(s.versions.map((v) => [v.name, v.count]), [['02.39.00.01', 3], ['02.41.00.01', 2]])
  assert.deepEqual([...sharedSerials(items)], ['s2'])
})

test('groups are the runs of one department in the sorted list', () => {
  const groups = groupByDepartment(sortItems(items, 'department', 1))
  assert.deepEqual(groups.map((g) => [g.department, g.items.length]), [['ED2', 1], ['ED10', 1], ['TTHSU', 2], ['', 1]])
})

test('the export has a column for each header, the result in words, and defuses formulas in the CSV', () => {
  const out = exportRows([{ ...items[0], doneAt: new Date(2026, 9, 27, 14, 5), lastSeenAt: '2026-10-27 09:15', name: '=SUM(A1)' }, items[1]])
  assert.equal(out.length, 2)
  assert.ok(out.every((r) => r.length === EXPORT_HEADERS.length))
  const col = (h) => EXPORT_HEADERS.indexOf(h)
  assert.equal(out[0][col('Progress')], 'Done')
  assert.equal(out[0][col('Done')], 'Yes')
  assert.equal(out[0][col('Done by')], 'Ann')
  assert.equal(out[0][col('Done at')], '27-Oct-2026 14:05')
  assert.equal(out[0][col('Last seen')], '27-Oct-2026 09:15')
  assert.equal(out[1][col('Progress')], '')
  const csv = toCsv(EXPORT_HEADERS, out)
  assert.ok(csv.startsWith('﻿"Department"'))
  assert.ok(csv.includes('"\'=SUM(A1)"'), 'a cell that starts with = is made text')
  assert.equal(csv.split('\r\n').length, 3)
  assert.equal(toCsv(['a'], [['say "hi", ok']]), '﻿"a"\r\n"say ""hi"", ok"')
})

test('a device found on site: needs a name or a serial, takes the list’s usual type, gets a found- id', () => {
  assert.match(newDevice({ name: '  ', serial: '' }).error, /name or a serial/)
  const out = newDevice({ name: ' N1-NEW ', serial: 'AA3-9', department: 'ED2', status: 'Offline', note: ' by the sink ' }, { category: 'Transport Monitor', model: 'BeneVision N1', now: 1793000000000, rand: 0.5 })
  assert.equal(out.error, undefined)
  assert.match(out.device.id, /^found-[a-z0-9]+-[a-z0-9]{4}$/)
  assert.equal(out.device.name, 'N1-NEW')
  assert.equal(out.device.category, 'Transport Monitor')
  assert.equal(out.device.model, 'BeneVision N1')
  assert.equal(out.device.status, 'Offline')
  assert.equal(out.device.department, 'ED2')
  assert.equal(out.note, 'by the sink')
  assert.equal(newDevice({ serial: 'x', status: 'Dancing' }).device.status, 'Unknown')
  assert.notEqual(newDevice({ serial: 'x' }, { now: 1, rand: 0.1 }).device.id, newDevice({ serial: 'x' }, { now: 2, rand: 0.1 }).device.id)
})

test('a serial already on the list is found whatever its case', () => {
  assert.equal(findBySerial(items, 's3').id, 'c')
  assert.equal(findBySerial(items, ' S4 ').id, 'd')
  assert.equal(findBySerial(items, 'nope'), null)
  assert.equal(findBySerial(items, ''), null)
})

test('the export says which devices were found on site, and by whom', () => {
  const [row] = exportRows([{ ...items[0], addedOnSite: true, addedByName: 'Peter' }])
  assert.equal(row[EXPORT_HEADERS.indexOf('Added on site')], 'Yes')
  assert.equal(row[EXPORT_HEADERS.indexOf('Added by')], 'Peter')
  assert.equal(exportRows([items[1]])[0][EXPORT_HEADERS.indexOf('Added on site')], '')
})

const STEPS = [{ id: 'sw', label: 'Software upgraded' }, { id: 'cfg', label: 'Changed config' }]
const at = new Date(2026, 9, 27, 14, 5)
const tick = (byName, when = at) => ({ by: byName.toLowerCase(), byName, at: when })
const mk = (o) => ({ id: 'x', name: 'N1-X', serial: 'SX', status: 'Working', department: 'CCU', ...o })

test('a list with no steps of its own has one, "Done"; a list can have its own', () => {
  assert.deepEqual(stepsOf(null), DEFAULT_STEPS)
  assert.deepEqual(stepsOf({ steps: [] }), DEFAULT_STEPS)
  assert.deepEqual(stepsOf({ steps: STEPS }), STEPS)
})

test('steps are typed one a line, with ids that are safe in a field path and never repeat', () => {
  const steps = stepsFromText('Software upgraded\n\n  Changed config  \nsoftware UPGRADED\nDone\nBattery tested\n')
  assert.deepEqual(steps.map((s) => s.label), ['Software upgraded', 'Changed config', 'Done', 'Battery tested'])
  assert.ok(steps.every((s) => /^[a-z0-9]+$/.test(s.id)))
  assert.equal(new Set(steps.map((s) => s.id)).size, 4)
  assert.equal(steps.find((s) => s.label === 'Done').id, 'done', 'a step called Done is the one older ticks belong to')
  assert.equal(stepsFromText('a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn').length, 12, 'twelve at most')
  assert.deepEqual(stepsFromText('  \n'), [])
  assert.notEqual(newStepId('Config', ['config'], 0.3), 'config')
})

test('a device is done when every step is ticked; partway is not done; a tick from before steps counts as Done', () => {
  assert.equal(stateOf(mk({}), STEPS), 'todo')
  assert.equal(stateOf(mk({ checks: { sw: tick('Ann') } }), STEPS), 'partial')
  assert.equal(stateOf(mk({ checks: { sw: tick('Ann'), cfg: tick('Ann') } }), STEPS), 'done')
  assert.equal(stateOf(mk({ result: 'notfound', checks: { sw: tick('Ann') } }), STEPS), 'lost')
  assert.equal(stateOf(mk({ result: 'done', doneByName: 'Old' })), 'done', 'the single step of an older list')
  assert.equal(tickOf(mk({ result: 'done', doneByName: 'Old' }), 'done').byName, 'Old')
  assert.equal(tickOf(mk({ result: 'done' }), 'sw'), null)
  assert.deepEqual(progressOf(mk({ checks: { cfg: tick('Ann') } }), STEPS), { ticked: 1, total: 2 })
  assert.equal(progressLabel(mk({ checks: { cfg: tick('Ann') } }), STEPS), '1 of 2')
  assert.equal(progressLabel(mk({ result: 'notfound' }), STEPS), 'Couldn’t find')
  assert.equal(latestTick(mk({ checks: { sw: tick('Ann', new Date(2026, 9, 27, 9)), cfg: tick('Ben', new Date(2026, 9, 27, 11)) } }), STEPS).byName, 'Ben')
  assert.equal(latestTick(mk({}), STEPS), null)
})

test('counts, filters and sorting follow the steps', () => {
  const list = [
    mk({ id: 'a', name: 'A', checks: { sw: tick('Ann'), cfg: tick('Ann') } }),
    mk({ id: 'b', name: 'B', checks: { sw: tick('Ben') } }),
    mk({ id: 'c', name: 'C' }),
    mk({ id: 'd', name: 'D', result: 'notfound' }),
  ]
  const s = summarise(list, STEPS)
  assert.equal(s.done, 1)
  assert.equal(s.notfound, 1)
  assert.equal(s.todo, 2, 'partway counts as still to do')
  assert.deepEqual(s.stepCounts, { sw: 2, cfg: 1 })
  assert.deepEqual(filterItems(list, { show: 'todo' }, STEPS).map((i) => i.id), ['b', 'c'])
  assert.deepEqual(filterItems(list, { show: 'done' }, STEPS).map((i) => i.id), ['a'])
  assert.deepEqual(filterItems(list, { missing: 'cfg' }, STEPS).map((i) => i.id), ['b', 'c'], 'a device nobody could find is not missing a step')
  assert.deepEqual(filterItems(list, { missing: 'sw' }, STEPS).map((i) => i.id), ['c'])
  assert.deepEqual(filterItems(list, { q: 'ben' }, STEPS).map((i) => i.id), ['b'], 'search finds who ticked')
  assert.deepEqual(sortItems(list, 'result', 1, STEPS).map((i) => i.id), ['c', 'b', 'd', 'a'])
})

test('the export has a column set for each step', () => {
  const heads = exportHeaders(STEPS)
  const [row] = exportRows([mk({ checks: { sw: tick('Ann') } })], STEPS)
  assert.equal(row.length, heads.length)
  const col = (h) => heads.indexOf(h)
  assert.equal(row[col('Progress')], '1 of 2')
  assert.equal(row[col('Software upgraded')], 'Yes')
  assert.equal(row[col('Software upgraded by')], 'Ann')
  assert.equal(row[col('Software upgraded at')], '27-Oct-2026 14:05')
  assert.equal(row[col('Changed config')], '')
  assert.equal(row[col('Changed config by')], '')
})

const onList = [
  { id: 'a', name: 'N1-WHA303756', serial: 'AA3-41084014', deviceId: '00-0F-14-04-9B-3A-79-7F', wirelessMac: '00:17:23:98:5A:02', wiredMac: '00:0F:14:3A:79:7F' },
  { id: 'b', name: 'N1-WHA304525', serial: 'AA3-41084001', deviceId: '00-0F-14-04-9B-3A-D1-9D', wirelessMac: '00:17:23:98:58:C4', wiredMac: '00:0F:14:3A:D1:9D' },
  { id: 'c', name: 'N1-WHA3037561', serial: 'AA3-00000001' },
  { id: 'd', name: 'N1-X1', serial: 'S1' },
]

test('a label that carries only the asset number finds the device the list calls N1-<number>', () => {
  assert.deepEqual(bestMatches(onList, 'WHA303756').map((i) => i.id), ['a'], 'the longer name that only contains it is a weaker match')
  assert.deepEqual(bestMatches(onList, ' wha-303756 ').map((i) => i.id), ['a'], 'case, spaces and dashes do not matter')
  assert.deepEqual(bestMatches(onList, 'WHA304525').map((i) => i.id), ['b'])
})

test('the whole name, the serial number, a MAC address or the Device ID find it too', () => {
  assert.deepEqual(bestMatches(onList, 'N1-WHA303756').map((i) => i.id), ['a'])
  assert.deepEqual(bestMatches(onList, 'AA3-41084001').map((i) => i.id), ['b'])
  assert.deepEqual(bestMatches(onList, '00:17:23:98:58:C4').map((i) => i.id), ['b'])
  assert.deepEqual(bestMatches(onList, '00-0F-14-04-9B-3A-79-7F').map((i) => i.id), ['a'])
  assert.equal(matchScan(onList, 'AA3-41084014')[0].score, 3)
})

test('a label that says more than the number still finds it', () => {
  assert.deepEqual(bestMatches(onList, 'ASSET: WHA304525 / MINDRAY BENEVISION N1').map((i) => i.id), ['b'])
  assert.deepEqual(bestMatches(onList, 'https://example.com/d?sn=AA3-41084014').map((i) => i.id), ['a'])
})

test('a code that is not on the list, or is too short to mean anything, finds nothing', () => {
  assert.deepEqual(matchScan(onList, 'WHA999999'), [])
  assert.deepEqual(matchScan(onList, 'N1'), [])
  assert.deepEqual(matchScan(onList, ''), [])
  assert.deepEqual(matchScan(onList, null), [])
  assert.deepEqual(matchScan([], 'WHA303756'), [])
})

test('two devices that fit equally are both offered', () => {
  const twin = [{ id: 'p', name: 'N1-WHA303756' }, { id: 'q', name: 'N2-WHA303756' }]
  assert.deepEqual(bestMatches(twin, 'WHA303756').map((i) => i.id).sort(), ['p', 'q'])
})

test('a device not on the list is named like the others', () => {
  assert.equal(suggestName(onList.slice(0, 3), 'WHA999999'), 'N1-WHA999999')
  assert.equal(suggestName(onList, 'AA3-555'), 'AA3-555', 'not an asset number: as scanned')
  assert.equal(suggestName([{ name: 'Bed 1' }, { name: 'Bed 2' }], 'WHA999999'), 'WHA999999', 'the list has no pattern to copy')
  assert.equal(suggestName([], ' WHA999999 '), 'WHA999999')
})

const WITH_MAIN = [{ id: 'sw', label: 'Software upgraded', main: true }, { id: 'cfg', label: 'Changed config' }, { id: 'bat', label: 'Battery tested' }]

test('with a main step, ticking it makes the device done whatever else is ticked', () => {
  assert.equal(mainOf(WITH_MAIN).id, 'sw')
  assert.equal(mainOf(STEPS), null)
  assert.equal(stateOf(mk({}), WITH_MAIN), 'todo')
  assert.equal(stateOf(mk({ checks: { sw: tick('Ann') } }), WITH_MAIN), 'done', 'only the main step')
  assert.equal(stateOf(mk({ checks: { cfg: tick('Ann'), bat: tick('Ann') } }), WITH_MAIN), 'partial', 'everything but the main step is not done')
  assert.equal(stateOf(mk({ result: 'notfound', checks: { sw: tick('Ann') } }), WITH_MAIN), 'lost')
  assert.equal(stateOf(mk({ checks: { sw: tick('Ann') } }), STEPS.map((s) => ({ ...s }))), 'partial', 'with no main step every step is needed, as before')
})

test('counts and filters follow the main step, and the other steps are still counted and exported', () => {
  const list = [
    mk({ id: 'a', name: 'A', checks: { sw: tick('Ann') } }),
    mk({ id: 'b', name: 'B', checks: { cfg: tick('Ben') } }),
    mk({ id: 'c', name: 'C', checks: { sw: tick('Cy'), cfg: tick('Cy'), bat: tick('Cy') } }),
  ]
  const s = summarise(list, WITH_MAIN)
  assert.equal(s.done, 2)
  assert.equal(s.todo, 1)
  assert.deepEqual(s.stepCounts, { sw: 2, cfg: 2, bat: 1 })
  assert.deepEqual(filterItems(list, { show: 'done' }, WITH_MAIN).map((i) => i.id), ['a', 'c'])
  assert.deepEqual(filterItems(list, { missing: 'cfg' }, WITH_MAIN).map((i) => i.id), ['a'])
  const heads = exportHeaders(WITH_MAIN)
  const [row] = exportRows([list[0]], WITH_MAIN)
  assert.equal(row[heads.indexOf('Progress')], 'Done')
  assert.equal(row[heads.indexOf('Changed config')], '')
  assert.equal(row[heads.indexOf('Software upgraded')], 'Yes')
})

test('items typed or pasted for a list made by hand: name, then serial, department, location', () => {
  const out = parseManualLines('Name\tSerial number\tDepartment\nBed 1 monitor\tS-100\tICU\tBay 2\nBed 2 monitor, S-101, ICU\n\nJust a name\n  ,  \n', { category: 'Monitor', model: 'N1', now: 1793000000000, rand: () => 0.5 })
  assert.equal(out.length, 3, 'the title row, the blank line and the empty line are skipped')
  assert.deepEqual(out.map((d) => d.name), ['Bed 1 monitor', 'Bed 2 monitor', 'Just a name'])
  assert.deepEqual(out.map((d) => d.serial), ['S-100', 'S-101', ''])
  assert.deepEqual(out.map((d) => d.department), ['ICU', 'ICU', ''])
  assert.equal(out[0].location, 'Bay 2')
  assert.equal(out[0].category, 'Monitor')
  assert.equal(out[0].status, '', 'an item made by hand has no status')
  assert.ok(out.every((d) => /^manual-/.test(d.id)), 'not found- ids: these are the owner’s, not found on site')
  assert.equal(new Set(out.map((d) => d.id)).size, 3)
  assert.deepEqual(parseManualLines(''), [])
  assert.equal(parseManualLines('x\n'.repeat(900)).length, 500, 'five hundred at most')
})

test('items already on the list are left out when more are added', () => {
  const have = [{ name: 'Bed 1 monitor', serial: 'S-100' }, { name: 'Spare' }]
  const add = [{ name: 'Bed 1 monitor', serial: 's-100' }, { name: 'spare' }, { name: 'New one', serial: 'S-200' }, { name: 'New one again', serial: 'S-200' }]
  assert.deepEqual(newOnly(add, have).map((d) => d.name), ['New one'], 'same serial, or with none the same name, ignoring case; repeats in the paste count once')
})

test('an item made by hand with its status left blank stays blank', () => {
  assert.equal(newDevice({ name: 'x', status: '' }).device.status, '')
  assert.equal(newDevice({ name: 'x' }).device.status, 'Unknown')
})

test('filtering by facility: counts, one facility, devices with none, and it is searchable and sortable', () => {
  const list = [
    mk({ id: 'a', name: 'A', facility: 'NSH' }), mk({ id: 'b', name: 'B', facility: 'NSH' }),
    mk({ id: 'c', name: 'C', facility: 'THM' }), mk({ id: 'd', name: 'D', facility: '' }),
  ]
  assert.deepEqual(summarise(list).facilities, [{ name: 'NSH', count: 2 }, { name: '', count: 1 }, { name: 'THM', count: 1 }])
  assert.deepEqual(filterItems(list, { facility: 'NSH' }).map((i) => i.id), ['a', 'b'])
  assert.deepEqual(filterItems(list, { facility: 'THM', show: 'todo' }).map((i) => i.id), ['c'])
  assert.deepEqual(filterItems(list, { facility: NO_DEPARTMENT }).map((i) => i.id), ['d'], 'devices with no facility')
  assert.deepEqual(filterItems(list, { q: 'thm' }).map((i) => i.id), ['c'])
  assert.deepEqual(sortItems(list, 'facility', 1).map((i) => i.id), ['a', 'b', 'c', 'd'], 'no facility last')
})

test('every filter takes several choices: any of them within a filter, all the filters together', () => {
  const list = [
    mk({ id: 'a', facility: 'NSH', department: 'ICU', status: 'Working', version: '1' }), mk({ id: 'b', facility: 'THM', department: 'ICU', status: 'Offline', version: '2' }),
    mk({ id: 'c', facility: 'WDHB', department: 'ED', status: 'Working', version: '2' }), mk({ id: 'd', facility: '', department: '', status: 'Shutdown', version: '' }),
    mk({ id: 'e', facility: 'NSH', department: 'ED', status: 'Standby', version: '1', checks: { sw: tick('Ann') } }),
  ]
  const ids = (f, steps) => filterItems(list, f, steps).map((i) => i.id)
  assert.deepEqual(ids({ facility: ['NSH', 'THM'] }), ['a', 'b', 'e'], 'NSH and THM')
  assert.deepEqual(ids({ facility: ['NSH', NO_DEPARTMENT] }), ['a', 'd', 'e'], 'a facility, or none')
  assert.deepEqual(ids({ facility: ['NSH', 'THM'], department: ['ICU'] }), ['a', 'b'], 'the filters together')
  assert.deepEqual(ids({ department: ['ICU', 'ED'], status: ['Working', 'Standby'] }), ['a', 'c', 'e'])
  assert.deepEqual(ids({ version: ['1', NO_DEPARTMENT] }), ['a', 'd', 'e'])
  assert.deepEqual(ids({ status: [] }), ['a', 'b', 'c', 'd', 'e'], 'nothing chosen is no filter')
  assert.deepEqual(ids({ status: 'Offline' }), ['b'], 'one value as a string still works')
  assert.deepEqual(ids({ missing: ['sw', 'cfg'] }, STEPS), ['a', 'b', 'c', 'd', 'e'], 'missing any of the chosen steps')
  assert.deepEqual(ids({ missing: ['sw'] }, STEPS), ['a', 'b', 'c', 'd'])
})

test('what was filtered and sorted is remembered: valid parts kept, anything bad falls back to none', () => {
  const keys = ['department', 'status', 'result']
  const kept = normaliseView({ f: { q: 'wha', facility: ['NSH', 'THM'], status: ['Offline'], show: 'todo' }, sort: { key: 'status', dir: -1 } }, keys)
  assert.deepEqual(kept.f, { q: 'wha', status: ['Offline'], department: [], facility: ['NSH', 'THM'], version: [], missing: [], show: 'todo' })
  assert.deepEqual(kept.sort, { key: 'status', dir: -1 })
  assert.deepEqual(normaliseView(null, keys), { f: NO_FILTER, sort: { key: 'department', dir: 1 } }, 'nothing stored: no filter, by department')
  const bad = normaliseView({ f: { q: 5, status: 'Offline', department: [1, 'ICU', null], show: 'everything' }, sort: { key: 'nonsense', dir: 7 } }, keys)
  assert.deepEqual(bad.f.department, ['ICU']); assert.deepEqual(bad.f.status, []); assert.equal(bad.f.q, ''); assert.equal(bad.f.show, 'all')
  assert.deepEqual(bad.sort, { key: 'department', dir: 1 })
})

test('dates and file names', () => {
  assert.equal(niceStamp('2026-10-27 11:43'), '27-Oct-2026 11:43')
  assert.equal(niceStamp('2026-10-27'), '27-Oct-2026')
  assert.equal(fileSafe('N1 software upgrade: North Shore / Oct'), 'N1-software-upgrade-North-Shore-Oct')
  assert.equal(fileSafe(''), 'checklist')
})

// ── A to-do list: plain tasks, no devices ─────────────────────────────────────────────────────────────

test('tasks typed or pasted are whole lines: commas stay in the title, bullets and boxes are dropped', () => {
  const out = parseTaskLines('Order cables, then email Bob\n- Book the van\n[ ] Print the checklist\n[x] Return the probe\n2) Call Waikato\n\n   \n* \n', { now: 1793000000000, rand: () => 0.5 })
  assert.deepEqual(out.map((d) => d.name), ['Order cables, then email Bob', 'Book the van', 'Print the checklist', 'Return the probe', 'Call Waikato'])
  assert.ok(out.every((d) => d.serial === '' && d.department === '' && d.status === '' && /^manual-/.test(d.id)))
  assert.equal(new Set(out.map((d) => d.id)).size, out.length)
  assert.deepEqual([...out.map((d) => d.id)].sort(), out.map((d) => d.id), 'the ids sort in the order they were typed')
  assert.deepEqual(parseTaskLines(''), [])
  assert.equal(parseTaskLines('x\n'.repeat(900)).length, 500, 'five hundred at most')
  assert.equal(parseTaskLines('y'.repeat(500))[0].name.length, 200, 'a title is 200 characters at most')
})

test('a pasted line with tabs is still read as columns, and a title row is skipped', () => {
  const out = parseTaskLines('Name\tSerial number\tDepartment\nBed 1 monitor\tS-100\tICU\tBay 2\nJust a task')
  assert.deepEqual(out.map((d) => d.name), ['Bed 1 monitor', 'Just a task'])
  assert.deepEqual([out[0].serial, out[0].department, out[0].location], ['S-100', 'ICU', 'Bay 2'])
})

test('a list of plain tasks has no device details or groups; a device or a department shows them', () => {
  const tasks = parseTaskLines('One\nTwo')
  assert.deepEqual(detailsOf(tasks), { device: false, groups: false })
  assert.deepEqual(detailsOf([...tasks, { id: 'x', name: 'N1', serial: 'S-1' }]), { device: true, groups: false })
  assert.deepEqual(detailsOf([...tasks, { id: 'y', name: 'Two', department: 'ICU' }]), { device: false, groups: true })
  assert.deepEqual(detailsOf([]), { device: false, groups: false })
})

test('sorting by date added keeps the order tasks were typed in, even when a batch shares one server time', () => {
  const same = { toMillis: () => 1793000000000 }
  const mk = (id, name, addedAt) => ({ id, name, addedAt })
  const batch = parseTaskLines('Zebra\nApple\nMango', { now: 1793000000000, rand: () => 0.5 }).map((d) => mk(d.id, d.name, same))
  assert.deepEqual(sortItems([batch[2], batch[0], batch[1]], 'added', 1).map((i) => i.name), ['Zebra', 'Apple', 'Mango'])
  assert.deepEqual(sortItems(batch, 'added', -1).map((i) => i.name), ['Mango', 'Apple', 'Zebra'])
  const later = mk('found-zz', 'Later', { toMillis: () => 1793000005000 })
  const pending = mk('found-aa', 'Just typed, not yet on the server', null)
  assert.deepEqual(sortItems([pending, later, batch[0]], 'added', 1).map((i) => i.name), ['Zebra', 'Later', 'Just typed, not yet on the server'], 'a task still waiting to sync goes last')
})

test('an export of plain tasks leaves out the device columns nobody filled in', () => {
  const items = parseTaskLines('Order cables\nBook the van').map((d, i) => ({ ...d, checks: i ? {} : { done: { byName: 'Ann', at: null } }, note: i ? 'By Friday' : '' }))
  const out = compactExport(exportHeaders(DEFAULT_STEPS, 'Task'), exportRows(items, DEFAULT_STEPS), DEFAULT_STEPS)
  assert.deepEqual(out.headers, ['Task', 'Progress', 'Done', 'Done by', 'Done at', 'Note'])
  assert.deepEqual(out.rows[0].slice(0, 3), ['Order cables', 'Done', 'Yes'])
  assert.equal(out.rows[1].at(-1), 'By Friday')
  assert.ok(out.rows.every((r) => r.length === out.headers.length))
  const withDevice = compactExport(exportHeaders(DEFAULT_STEPS), exportRows([{ ...items[0], serial: 'S-1', department: 'ICU' }], DEFAULT_STEPS), DEFAULT_STEPS)
  assert.ok(withDevice.headers.includes('Serial number') && withDevice.headers.includes('Department') && !withDevice.headers.includes('Wired MAC'))
})
