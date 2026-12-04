// Puts the electrical safety steps of Test Bench templates in the order that keeps the tests with the same red-test-lead placement
// together (tools/template-lib.mjs LEAD_RANK), and starts each ESA step's instructions with where the red test lead goes. Run on the
// SharePoint Templates folder (the master), then sync-templates.mjs. Limits and step ids are never changed. Running it again changes nothing.
//
//   node apps/testbench/tools/group-esa-by-lead.mjs <file or folder ...> [--dry]
//
// Instructions: a step that doesn't use the red lead gets "Red test lead: not used ..." unless its text already says where the lead
// goes (an internally powered device's foil); a non-earth step gets the foil line unless its text already names foil or the part
// (DC output pins); a protective earth step keeps its own text (it already names the earthed part), or gets the line if it has none.
// The first non-earth step of a sequence says "Clip" rather than "Keep" the lead. Two generic sentences the line replaces are dropped.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { groupEsaByLead, leadZone, LEAD_LINES } from './template-lib.mjs'

const args = process.argv.slice(2), dry = args.includes('--dry')
const files = []
for (const t of args.filter((a) => !a.startsWith('--'))) {
  if (!existsSync(t)) { console.error(`Can't find ${t}`); process.exit(2) }
  if (statSync(t).isDirectory()) for (const n of readdirSync(t).sort()) { if (/\.json$/i.test(n) && !/^[._~]/.test(n)) files.push(join(t, n)) }
  else files.push(t)
}
if (!files.length) { console.error('Give a template file or folder.'); process.exit(2) }

const GENERIC = [/ ?Clip the red test lead to an unearthed part of the enclosure\./, /Connect the test lead a conductive non-earthed exposed part on the DUT\.\n?/]
const SAYS_LEAD = /red (test )?lead|test lead to|foil on the enclosure/i
const SAYS_PART = /foil|shroud|DC output|DC pins|DC plug|DC power socket|non-earthed accessible part|conductive, non-earthed/i

export function leadText(s, firstNe) {
  const zone = leadZone(s); if (!zone) return s.instructions
  let text = String(s.instructions || '').replace(/^Red test lead:[^\n]*\n?/, '')
  if (zone === 'ne' && firstNe) text = text.replace(/^Keep the red test lead on /m, 'Clip the red test lead to ')
  let line = null
  if (zone === 'earth') line = text.trim() ? null : LEAD_LINES.earth
  if (zone === 'ne' && !SAYS_PART.test(text)) { line = LEAD_LINES.ne; for (const g of GENERIC) text = text.replace(g, '') }
  if (zone === 'free' && !SAYS_LEAD.test(text)) line = LEAD_LINES.free
  text = text.trim()
  return line ? (text ? `${line}\n${text}` : line) : text
}

let changed = 0
for (const f of files) {
  const raw = readFileSync(f, 'utf8'), json = JSON.parse(raw), t = json.template
  if (!t || !Array.isArray(t.steps)) continue
  const before = JSON.stringify(t.steps)
  t.steps = groupEsaByLead(t.steps)
  let prevNe = false
  for (const s of t.steps) {
    const z = leadZone(s), isEsa = /^esa_/.test(String(s.type))
    if (isEsa) s.instructions = leadText(s, z === 'ne' && !prevNe)
    prevNe = isEsa ? (z === 'ne' || (prevNe && z === 'free')) && z !== 'earth' : false
  }
  if (JSON.stringify(t.steps) === before) continue
  t.updated = Date.now()
  const indent = (raw.match(/\n( +)"/) || [, '  '])[1].length
  const out = JSON.stringify(json, null, indent) + (raw.endsWith('\n') ? '\n' : '')
  changed++
  console.log(`${dry ? 'would change' : 'changed'} ${f.split(/[\\/]/).pop()}`)
  if (!dry) writeFileSync(f, raw.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out)
}
console.log(`${changed} of ${files.length} ${dry ? 'would change' : 'changed'}.`)
