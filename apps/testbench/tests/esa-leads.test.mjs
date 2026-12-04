// Red test lead placement (4 Dec 2026): the electrical safety steps of every template are in the order that keeps the same placement
// together (earthed metal, the steps that don't use the lead, a non-earthed part or foil, then the leakage steps that don't use it), and
// each step says where the lead goes. The bench's own copy of the order (Ansur import) is the same as tools/template-lib.mjs.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { esaGroupedByLead, groupEsaByLead, LEAD_LINES, LEAD_RANK, leadZone } from '../tools/template-lib.mjs'

const dir = new URL('../templates/', import.meta.url)
const templates = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), 'utf8')).template])
const html = readFileSync(new URL('../bench/index.html', import.meta.url), 'utf8')

test('the order moves the red lead once: earthed metal, unused, non-earthed part or foil, unused', () => {
  const s = (type, target) => ({ type, params: target ? { target } : {} })
  const name = (x) => x.params.target || x.type
  const steps = [s('check'), s('esa_mains'), s('esa_pe'), s('esa_ins', 'MINS'), s('esa_ins', 'APINS'), s('esa_ins', 'MAINS_AP'), s('esa_encl'), s('esa_earthl'), s('esa_ins', 'MAINS_NE'), s('esa_ins', 'AP_NE'), s('esa_pat'), s('esa_map'), s('check'), s('esa_pat')]
  assert.deepEqual(groupEsaByLead(steps).map(name), ['check', 'esa_mains', 'esa_pe', 'MINS', 'APINS', 'MAINS_AP', 'MAINS_NE', 'AP_NE', 'esa_encl', 'esa_earthl', 'esa_pat', 'esa_map', 'check', 'esa_pat'])
  const zones = groupEsaByLead(steps).map(leadZone).filter((z) => z && z !== 'free')
  assert.deepEqual(zones.filter((z, i) => z !== zones[i - 1]), ['earth', 'ne'], 'one move, from earthed metal to the foil')
})

test('every template has its electrical safety steps grouped by red lead placement', () => {
  const bad = templates.filter(([, t]) => !esaGroupedByLead(t.steps)).map(([f]) => f)
  assert.deepEqual(bad, [], 'run tools/group-esa-by-lead.mjs on these')
})

test('every electrical safety step says where the red test lead goes', () => {
  const missing = []
  for (const [f, t] of templates) for (const s of t.steps) {
    const z = leadZone(s); if (!z) continue
    const text = String(s.instructions || '')
    const ok = z === 'earth' ? /red test lead|earth contact/i.test(text) : z === 'ne' ? /foil|shroud|DC output|DC pins|non-earthed accessible part|conductive, non-earthed/i.test(text) : /red (test )?lead|test lead to|foil on the enclosure/i.test(text)
    if (!ok) missing.push(`${f}: ${s.title}`)
  }
  assert.deepEqual(missing, [])
  assert.ok(templates.some(([, t]) => t.steps.some((s) => String(s.instructions).startsWith(LEAD_LINES.ne))), 'the foil line is used')
})

test('the bench has the same order, uses it on an Ansur import, and its pause names the foil', () => {
  const m = html.match(/const LEAD_RANK = (\{[^}]+\});/)
  assert.ok(m, 'LEAD_RANK in the bench')
  assert.deepEqual(Function(`return ${m[1]}`)(), LEAD_RANK)
  assert.ok(html.includes('const grouped = groupEsaByLead(steps);'), 'Ansur import groups the steps')
  assert.match(html, /ne: 'Move the red test lead to a part of the device that isn’t earthed: [^']*foil/)
})
