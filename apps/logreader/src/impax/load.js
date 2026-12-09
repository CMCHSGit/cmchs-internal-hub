/* Opening IMPAX logs: loose files, or inside a .zip / .tar / .gz (load.js does the unpacking), each checked to be an
   IMPAX log before it is read, then all merged into one timeline and grouped. In this tab's memory only. */
import { decodeText, openFiles } from '../load.js'
import { mergeLines } from '../lines.js'
import { looksLikeImpax, parseImpax } from './parse.js'
import { groupKinds, levels, programs, spanOf, startStops } from './analyse.js'

const tick = () => new Promise(r => setTimeout(r, 0))

/**
 * `{ source, lines, files: [{ name, size, lines }], notImpax: [names], skipped, kinds, span, progs, levelCounts, starts }`.
 * Throws an Error with a plain message when nothing in it is an IMPAX log.
 */
export async function openImpax(items, onStatus = () => {}, label) {
  const s = await openFiles(items, onStatus, label)
  const lists = [], files = [], notImpax = []
  for (const fam of s.families) {
    for (const f of fam.files) { // oldest rotation first, so lines at the same time keep their order
      onStatus(`Reading ${f.name}…`)
      await tick()
      const text = decodeText(f.bytes)
      if (!looksLikeImpax(text)) { notImpax.push(f.name); continue }
      const parsed = parseImpax(text, lists.length)
      for (const l of parsed) { l.fileName = f.name; l.fam = l.prog }
      lists.push(parsed)
      files.push({ name: f.name, size: f.size, lines: parsed.length })
    }
  }
  if (!lists.length) {
    throw new Error(`${notImpax.length ? `${notImpax.length} file${notImpax.length === 1 ? '' : 's'} looked at, but none` : 'Nothing in that'} is an IMPAX log. An IMPAX log’s lines start with a letter, the date and time, and a number in brackets: “E 2026.12.08 10:15:00.123 (1234) …”.`)
  }
  onStatus('Grouping the lines…')
  await tick()
  const lines = lists.length === 1 ? lists[0] : mergeLines(lists)
  const kinds = groupKinds(lines)
  return {
    source: s.source, lines, files, notImpax, skipped: s.skipped,
    kinds, span: spanOf(lines), progs: programs(lines), levelCounts: levels(lines), starts: startStops(lines),
  }
}
