/* The Errors and Events tabs: every kind of line (lines that say the same thing, analyse.js groupKinds) with how
   many, first and last seen and when in the log they happen, filtered by level, program and text. Click one to read
   its lines in the timeline. */
import { useMemo, useState } from 'react'
import { Download, Search } from 'lucide-react'
import { Button } from '../../../../shared/ui/index.jsx'
import { csvCell, fmtTime } from '../lines.js'
import { download } from '../download.js'
import { LEVEL_NAME } from './parse.js'
import { spread } from './analyse.js'

const LIMIT = 400
const fmtN = (n) => n.toLocaleString('en-NZ')
const SORTS = {
  count: { label: 'Most lines', fn: (a, b) => b.count - a.count || a.first - b.first },
  first: { label: 'First seen', fn: (a, b) => a.first - b.first || b.count - a.count },
  last: { label: 'Last seen (latest first)', fn: (a, b) => b.last - a.last || b.count - a.count },
}

function Spark({ counts }) {
  let max = 0
  for (const c of counts) if (c > max) max = c
  const w = 3, gap = 1, h = 16
  return (
    <svg width={counts.length * (w + gap)} height={h} className="ix-spark" aria-hidden>
      {[...counts].map((c, i) => c ? <rect key={i} x={i * (w + gap)} y={h - Math.max(2, (c / max) * h)} width={w} height={Math.max(2, (c / max) * h)} rx="1" /> : null)}
    </svg>
  )
}

/**
 * levels: the levels this tab is about (in order); `optional`: levels offered as a tick ("Include debug").
 * onShow(kind): read its lines.
 */
export function KindsTable({ kinds, lines, span, levels, optional = null, programs, onShow, intro, csvName }) {
  const [q, setQ] = useState('')
  const [prog, setProg] = useState('')
  const [sort, setSort] = useState('count')
  const [off, setOff] = useState(() => new Set()) // levels switched off
  const [withOptional, setWithOptional] = useState(false)
  const [all, setAll] = useState(false)

  const shownLevels = useMemo(() => [...levels, ...(withOptional && optional ? [optional] : [])], [levels, optional, withOptional])
  const present = useMemo(() => new Set(kinds.map(k => k.lvl)), [kinds])
  const rows = useMemo(() => {
    const lo = q.trim().toLowerCase()
    return kinds.filter(k => shownLevels.includes(k.lvl) && !off.has(k.lvl) && (!prog || k.prog === prog) &&
      (!lo || k.pattern.toLowerCase().includes(lo) || k.src.toLowerCase().includes(lo) || k.prog.toLowerCase().includes(lo)))
      .sort(SORTS[sort].fn)
  }, [kinds, shownLevels, off, prog, q, sort])
  const lineCount = useMemo(() => rows.reduce((n, k) => n + k.count, 0), [rows])
  const shown = all ? rows : rows.slice(0, LIMIT)
  const sparks = useMemo(() => new Map(), [kinds, lines, span]) // kind id → counts, filled as rows are drawn
  const sparkOf = (k) => { let s = sparks.get(k.id); if (!s) sparks.set(k.id, (s = spread(k, lines, span.from, span.to))); return s }

  const toggle = (lv) => setOff(s => { const n = new Set(s); n.has(lv) ? n.delete(lv) : n.add(lv); return n })
  const exportCsv = () => {
    const out = ['Level,Lines,First seen,Last seen,Program,Source,Message pattern']
    for (const k of rows) out.push([LEVEL_NAME[k.lvl] || k.lvl, k.count, fmtTime(k.first), fmtTime(k.last), k.prog, k.src, k.pattern].map(csvCell).join(','))
    download(csvName, out.join('\r\n') + '\r\n', 'text/csv')
  }
  const progsHere = programs.filter(p => kinds.some(k => k.prog === p.name && shownLevels.includes(k.lvl)))

  return (
    <div className="ix-kinds">
      <div className="lr-bar">
        <label className="lr-search">
          <Search size={15} aria-hidden />
          <input className="input" type="search" placeholder="Search the messages, sources and programs" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
        </label>
        {shownLevels.filter(lv => present.has(lv)).length > 1 && (
          <div className="lr-levels" role="group" aria-label="Levels">
            {shownLevels.filter(lv => present.has(lv)).map(lv => (
              <button key={lv} type="button" className={'lr-lv lr-lv-' + lv + (!off.has(lv) ? ' on' : '')} aria-pressed={!off.has(lv)} onClick={() => toggle(lv)}>{LEVEL_NAME[lv] || lv}</button>
            ))}
          </div>
        )}
        {optional && present.has(optional) && <label className="lr-check"><input type="checkbox" checked={withOptional} onChange={e => setWithOptional(e.target.checked)} /> Include {(LEVEL_NAME[optional] || optional).toLowerCase()}</label>}
        <label className="lr-field">Program
          <select className="input" value={prog} onChange={e => setProg(e.target.value)}>
            <option value="">All</option>
            {progsHere.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label className="lr-field">Sort
          <select className="input" value={sort} onChange={e => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
        </label>
        <span className="lr-count" aria-live="polite">{fmtN(rows.length)} kinds · {fmtN(lineCount)} lines</span>
        <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv} disabled={!rows.length}>Export CSV</Button>
      </div>
      {intro && <p className="ix-intro">{intro}</p>}
      <div className="lr-table-wrap">
        {!rows.length ? <p className="lr-empty">{kinds.some(k => shownLevels.includes(k.lvl)) ? 'Nothing matches.' : 'There are none in this log.'}</p> : (
          <table className="lr-table ix-table">
            <thead>
              <tr>
                <th>Level</th><th className="ix-num">Lines</th>
                <th title="Numbers, IDs, UIDs, quoted values, names and paths are taken out, so the same message groups as one">Message</th>
                <th>Program</th>
                <th title="When in the log they happen, from its first line to its last">When</th>
                <th>First seen</th><th>Last seen</th><th>Source</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(k => (
                <tr key={k.id} tabIndex={0} onClick={() => onShow(k)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onShow(k) } }} title="Read these lines">
                  <td><span className={'ix-lvl ix-lvl-' + k.lvl}>{LEVEL_NAME[k.lvl] || k.lvl}</span></td>
                  <td className="ix-num">{fmtN(k.count)}</td>
                  <td className="ix-pat" title={k.pattern}>{k.pattern || <i className="lr-muted">(no message)</i>}</td>
                  <td>{k.prog}</td>
                  <td><Spark counts={sparkOf(k)} /></td>
                  <td>{fmtTime(k.first)}</td>
                  <td>{k.count > 1 ? fmtTime(k.last) : ''}</td>
                  <td className="ix-src" title={k.src}>{k.src}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > LIMIT && !all && <p className="lr-empty"><Button variant="secondary" size="sm" onClick={() => setAll(true)}>Show all {fmtN(rows.length)}</Button></p>}
      </div>
    </div>
  )
}
