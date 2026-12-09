/* Agfa IMPAX logs (impax.log and its older copies) → lines the Log Viewer can sort, filter, search and group.

   A line is
     E 2026.12.08 10:15:00.123 (1234) program Class::method: message
   - the level letter: E error, I info, D debug, W warning (none in the first log seen, kept in case), A (a handful
     of lines; what A stands for is not confirmed, so the page shows it as "A");
   - the time as the server wrote it, to the millisecond (kept as "UTC milliseconds" so there is no time-zone or
     daylight-saving shift, and always shown as written);
   - a number in brackets (missing on some A lines): a thread, as the busy programs write under hundreds of them;
   - the program, then where in it (`Class::method:` or `function:`) when the line says, then the message.
   A line that doesn't start like that belongs to the line above (rare).

   This was built from the layout of one real impax.log (10-Dec-2026), looked at only as counts and masked shapes
   (every letter and digit replaced), because IMPAX logs hold patient names, IDs and accession numbers. Never commit
   a real one: the tests use made-up lines. */

const HEAD = /^([A-Z]) (\d{4})\.(\d\d)\.(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3})(?: \((\d+)\))?(?: (.*))?$/
// `Class::method:` (the colon may be missing), or a bare `function:`
const SRC = /^((?:[A-Za-z_~][\w~<>]*)(?:::[\w~<>]+)+):?(?=\s|$)|^([A-Za-z_]\w*):(?=\s|$)/

/** IMPAX's letters → the level names the viewer uses (its colours and filter chips). Unknown letters stay as they are. */
export const LETTER = { E: 'ERROR', W: 'WARN', I: 'INFO', D: 'DEBUG', A: 'A' }
export const LEVEL_ORDER = ['ERROR', 'WARN', 'A', 'INFO', 'DEBUG']
export const LEVEL_NAME = { ERROR: 'Error', WARN: 'Warning', INFO: 'Info', DEBUG: 'Debug', A: 'A' }

/** Does this text look like an IMPAX log? (most of its first dated lines start the IMPAX way) */
export function looksLikeImpax(text) {
  let seen = 0, ok = 0, start = 0
  while (seen < 40 && start < text.length) {
    let end = text.indexOf('\n', start)
    if (end < 0) end = text.length
    const line = text.slice(start, end).replace(/\r$/, '')
    start = end + 1
    if (!line.trim()) continue
    seen++
    if (HEAD.test(line)) ok++
  }
  return seen > 0 && ok / seen >= 0.6
}

/** Splits what follows the process number into program, source and message. */
export function splitRest(rest) {
  const r = (rest || '').replace(/^\s+/, '')
  const sp = r.search(/\s/)
  if (sp < 0) return { prog: r, src: '', msg: '' }
  const prog = r.slice(0, sp)
  const after = r.slice(sp).replace(/^\s+/, '')
  const s = SRC.exec(after)
  if (!s) return { prog, src: '', msg: after }
  return { prog, src: s[1] || s[2], msg: after.slice(s[0].length).replace(/^\s+/, '') }
}

/**
 * `[{ t, ms, lvl, letter, thr, prog, src, msg, file, n }]` for one file's text. `file` is the number the caller gives
 * it; `n` is the line's number in the file (counting every line, so it matches a text editor).
 */
export function parseImpax(text, file = 0) {
  const out = []
  let cur = null, start = 0, n = 0
  const len = text.length
  while (start < len) {
    let end = text.indexOf('\n', start)
    if (end < 0) end = len
    let line = text.slice(start, end)
    if (line.endsWith('\r')) line = line.slice(0, -1)
    start = end + 1
    n++
    const m = HEAD.exec(line)
    if (m) {
      const { prog, src, msg } = splitRest(m[10])
      cur = {
        t: Date.UTC(+m[2], +m[3] - 1, +m[4], +m[5], +m[6], +m[7], +m[8]),
        early: false,
        lvl: LETTER[m[1]] || m[1],
        letter: m[1],
        thr: m[9] || '',
        prog, src, msg, file, n,
      }
      out.push(cur)
    } else if (cur) {
      if (line.trim()) cur.msg += '\n' + line
    } else if (line.trim()) {
      // text before the first dated line: kept, and dated by the first real line below it
      cur = { t: NaN, early: false, lvl: 'INFO', letter: '', thr: '', prog: '', src: '', msg: line, file, n }
      out.push(cur)
    }
  }
  let next = NaN
  for (let i = out.length - 1; i >= 0; i--) {
    if (Number.isNaN(out[i].t)) out[i].t = next
    else next = out[i].t
  }
  return out
}

/**
 * The message with what changes from one occurrence to the next taken out (numbers, IDs, UIDs, quoted values,
 * DICOM person names, paths), so lines saying the same thing group as one kind.
 */
export function patternOf(msg) {
  let s = msg.length > 600 ? msg.slice(0, 600) : msg
  const nl = s.indexOf('\n')
  if (nl >= 0) s = s.slice(0, nl)
  s = s
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b\d+(?:\.\d+){4,}\b/g, '<uid>')
    .replace(/"[^"\n]*"/g, '"…"')
    .replace(/(^|[\s=(:,[])'[^'\n]*'(?=$|[\s),.;:\]])/g, "$1'…'")
    .replace(/[^\s"'=(),;:[\]]*\^[^\s"'=(),;:[\]]*/g, '<name>')
    .replace(/\b[A-Za-z]:\\[^\s"',;]*/g, '<path>')
    .replace(/(^|[\s=(])\/[^\s"',;]*\/[^\s"',;]*/g, '$1<path>')
    .replace(/\b0x[0-9a-f]+\b/gi, '#')
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b/gi, '#')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > 240 ? s.slice(0, 240) + '…' : s
}
