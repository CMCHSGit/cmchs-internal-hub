// The IMPAX reader (src/impax): parsing, grouping into kinds, activity, quiet periods, start / stop lines.
// Made-up lines only: real IMPAX logs hold patient details and are never committed. Run: npm test -w apps/logreader
import test from 'node:test'
import assert from 'node:assert/strict'
import { looksLikeImpax, parseImpax, patternOf, splitRest } from '../src/impax/parse.js'
import { activity, fmtDuration, groupKinds, isStartStop, levels, programs, quietPeriods, spanOf, startStops, stepFor } from '../src/impax/analyse.js'
import { filterIndexes, makeMatcher } from '../src/filter.js'

const LOG = [
  'I 2026.12.08 10:00:00.120 (4410) store_svc Store_Manager::init: service starting',
  'D 2026.12.08 10:00:00.450 (4410) store_svc Store_Manager::poll: queue size 3',
  'E 2026.12.08 10:00:01.007 (77120001) query_svc Query_Handler::run: association rejected by "REMOTE_AE" after 30 s',
  'E 2026.12.08 10:00:02.500 (77120002) query_svc Query_Handler::run: association rejected by "OTHER_AE" after 12 s',
  '    continued detail of the error above',
  'D 2026.12.08 10:00:03.000 (12) query_svc  Query_Handler::send_reply sent 2 results',
  'A 2026.12.08 10:00:04.000 log-file opened',
  'I 2026.12.08 10:20:00.000 (4410) store_svc check_disk: free space 42 GB on D:\\cache\\images',
  'E 2026.12.08 10:20:00.900 (4410) store_svc Study_Store::save: cannot store study 1.2.840.113619.2.55.3.604688 for TEST^PATIENT',
  'E 2026.12.08 10:21:00.900 (4410) store_svc Study_Store::save: cannot store study 1.2.840.113619.2.55.3.999999 for DUMMY^PERSON^X',
].join('\r\n')

test('recognises an IMPAX log, and not a Mindray one', () => {
  assert.equal(looksLikeImpax(LOG), true)
  assert.equal(looksLikeImpax('11/12/26 09:22:06 [12] INFO- hello [Main.cpp:10]\n11/12/26 09:22:07 [12] ERROR- oops'), false)
  assert.equal(looksLikeImpax(''), false)
})

test('splits program, source and message', () => {
  assert.deepEqual(splitRest('store_svc Store_Manager::init: service starting'), { prog: 'store_svc', src: 'Store_Manager::init', msg: 'service starting' })
  assert.deepEqual(splitRest('query_svc  Query_Handler::send_reply sent 2 results'), { prog: 'query_svc', src: 'Query_Handler::send_reply', msg: 'sent 2 results' })
  assert.deepEqual(splitRest('store_svc check_disk: free space'), { prog: 'store_svc', src: 'check_disk', msg: 'free space' })
  assert.deepEqual(splitRest('log-file opened'), { prog: 'log-file', src: '', msg: 'opened' })
  assert.deepEqual(splitRest('lonely'), { prog: 'lonely', src: '', msg: '' })
})

test('parses the lines: level, time to the millisecond, thread, program, source, message, line number', () => {
  const lines = parseImpax(LOG, 3)
  assert.equal(lines.length, 9) // the indented line joins the error above it
  const [first, , err] = lines
  assert.equal(first.lvl, 'INFO')
  assert.equal(first.letter, 'I')
  assert.equal(first.t, Date.UTC(2026, 11, 8, 10, 0, 0, 120))
  assert.equal(first.thr, '4410')
  assert.equal(first.file, 3)
  assert.equal(err.lvl, 'ERROR')
  assert.equal(err.n, 3)
  assert.equal(lines[3].msg, 'association rejected by "OTHER_AE" after 12 s\n    continued detail of the error above')
  assert.equal(lines[5].lvl, 'A')
  assert.equal(lines[5].thr, '') // A lines may have no number in brackets
  assert.equal(lines[5].prog, 'log-file')
  assert.equal(lines[6].n, 8) // line numbers count every line, as in a text editor
})

test('patterns take out what changes: numbers, quoted values, UIDs, person names, paths', () => {
  assert.equal(patternOf('association rejected by "REMOTE_AE" after 30 s'), 'association rejected by "…" after # s')
  assert.equal(patternOf('cannot store study 1.2.840.113619.2.55.3.604688 for TEST^PATIENT'), 'cannot store study <uid> for <name>')
  assert.equal(patternOf('cannot store it for DUMMY^PERSON^X: disk full'), 'cannot store it for <name>: disk full')
  assert.equal(patternOf('free space 42 GB on D:\\cache\\images'), 'free space # GB on <path>')
  assert.equal(patternOf("can't open 'file_7' now"), "can't open '…' now")
  assert.equal(patternOf('id 0x1F3a and deadbeef01 and 3f2504e0-4f89-11d3-9a0c-0305e82c3301'), 'id # and # and <id>')
  assert.equal(patternOf('first line\nsecond line'), 'first line')
})

test('groups lines into kinds, most first, and tags each line with its kind', () => {
  const lines = parseImpax(LOG)
  const kinds = groupKinds(lines)
  const rejected = kinds.find(k => k.pattern.startsWith('association rejected'))
  assert.equal(rejected.count, 2)
  assert.equal(rejected.lvl, 'ERROR')
  assert.equal(rejected.prog, 'query_svc')
  assert.equal(rejected.src, 'Query_Handler::run')
  assert.equal(rejected.first, Date.UTC(2026, 11, 8, 10, 0, 1, 7))
  assert.equal(rejected.last, Date.UTC(2026, 11, 8, 10, 0, 2, 500))
  const store = kinds.find(k => k.pattern === 'cannot store study <uid> for <name>')
  assert.equal(store.count, 2) // two different studies and patients, one kind
  assert.ok(kinds[0].count >= kinds[kinds.length - 1].count)
  for (const k of kinds) for (const i of k.idx) assert.equal(lines[i].kind, k.id)
  assert.equal(kinds.reduce((n, k) => n + k.count, 0), lines.length)
})

test('levels, programs and span', () => {
  const lines = parseImpax(LOG)
  assert.deepEqual(levels(lines), [{ lvl: 'ERROR', count: 4 }, { lvl: 'A', count: 1 }, { lvl: 'INFO', count: 2 }, { lvl: 'DEBUG', count: 2 }])
  assert.deepEqual(programs(lines).map(p => [p.name, p.lines, p.errors]), [['store_svc', 5, 2], ['query_svc', 3, 2], ['log-file', 1, 0]])
  assert.deepEqual(spanOf(lines), { from: Date.UTC(2026, 11, 8, 10, 0, 0, 120), to: Date.UTC(2026, 11, 8, 10, 21, 0, 900) })
})

test('activity per time step counts lines and errors', () => {
  const lines = parseImpax(LOG)
  const span = spanOf(lines)
  assert.equal(stepFor(span.from, span.to, 120), 60e3)
  const a = activity(lines, span.from, span.to, 5 * 60e3)
  assert.equal(a.bars.length, 5)
  assert.deepEqual(a.bars.map(b => [b.lines, b.errors]), [[6, 2], [0, 0], [0, 0], [0, 0], [3, 2]])
  assert.equal(a.bars.reduce((n, b) => n + b.lines, 0), lines.length)
})

test('quiet periods and start / stop lines', () => {
  const lines = parseImpax(LOG)
  const q = quietPeriods(lines, 5 * 60e3)
  assert.equal(q.length, 1)
  assert.equal(q[0].ms, Date.UTC(2026, 11, 8, 10, 20) - Date.UTC(2026, 11, 8, 10, 0, 4))
  assert.equal(lines[q[0].after].src, 'check_disk')
  assert.equal(quietPeriods(lines, 61 * 60e3).length, 0)
  assert.deepEqual(startStops(lines), [0]) // "service starting" (info); debug lines never count
  assert.equal(isStartStop({ lvl: 'DEBUG', msg: 'thread starting' }), false)
  assert.equal(isStartStop({ lvl: 'ERROR', msg: 'service stopped unexpectedly' }), true)
  assert.equal(isStartStop({ lvl: 'INFO', msg: 'restarting the queue' }), true)
  assert.equal(isStartStop({ lvl: 'INFO', msg: 'startled' }), false)
})

test('the shared filter works on IMPAX lines (level, text in source, a reader’s own filter)', () => {
  const lines = parseImpax(LOG)
  groupKinds(lines)
  assert.equal(filterIndexes(lines, { levels: new Set(['ERROR']) }).length, 4)
  assert.equal(filterIndexes(lines, { test: makeMatcher('Study_Store').test }).length, 2)
  const kind = lines[2].kind
  assert.deepEqual(filterIndexes(lines, { marked: l => l.kind === kind }), [2, 3])
})

test('durations read naturally', () => {
  assert.equal(fmtDuration(45e3), '45 s')
  assert.equal(fmtDuration(12 * 60e3), '12 min')
  assert.equal(fmtDuration(3 * 36e5 + 5 * 60e3), '3 h 5 min')
  assert.equal(fmtDuration(50 * 36e5), '2 d 2 h')
})
