/* The table views: NIBP measurements, the trend table (the trend chart's range, resolution, parameters and cursor
   as rows), and All patients with Mindray's search (name, medical ID, export date; More options: doctor, office,
   comment, admit date). Each prints, previews and saves as CSV, Excel or a web page. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw, Search, Trash2, Undo2 } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { cellOf, colHead, CursorButtons, nearestIndex, stepCursor, tableColumns, tablePage, trendSource } from './TrendView.jsx'
import { isCustomer, useEdition } from './edition.js'
import { NO_FILL, fmtDate, fmtTime, lowerBound } from './format.js'
import { converter, useSetup } from './setup.js'
import { dayOfMonitor, emptyEdits, fmtDay, fromExport, matchesSearch, mergeDetails } from './patient.js'
import { htmlTable, printDoc, printHtml, saveTable } from './printdoc.js'
import { PrintButtons, PrintPreview, SaveAsMenu, usePrint } from './Output.jsx'

const MAX_ROWS = 3000

const LENGTHS = [['all', 'All measurements'], ['600000', '10 minutes'], ['1800000', '30 minutes'], ['3600000', '1 hour'], ['7200000', '2 hours']]

export function NibpView({ x, who }) {
  const { setup } = useSetup()
  const asc = x.nibp // oldest first, as the export keeps them: what the print's From / For pick from
  const rows = useMemo(() => [...x.nibp].reverse(), [x]) // newest first, as Mindray's NIBP Review lists them (21-Dec-2026)
  const conv = converter('mmHg', 'NIBP', setup, 0)
  const pr = usePrint({ start: '0', length: 'all' })
  const v = (n) => (n == null ? '' : conv.changed ? conv.f(n).toFixed(conv.digits) : String(n))
  const flagged = (n, k) => !!n.flags[k]
  const head = ['Time', `SYS (${conv.unit})`, `DIA (${conv.unit})`, `MEAN (${conv.unit})`, 'PR (bpm)']
  const line = (n) => [fmtTime(n.t), v(n.S), v(n.D), v(n.M), n.PR ?? '']
  const pick = (o) => {
    const s = Math.min(asc.length - 1, Math.max(0, Number(o.start) || 0))
    const t0 = asc[s]?.t ?? 0
    return asc.slice(s).filter(n => o.length === 'all' || n.t <= t0 + Number(o.length)).reverse()
  }
  const page = (list, sub) => printDoc({
    title: 'NIBP measurements', who, setup, sub,
    body: htmlTable(head, list.map(line), { num: true, cell: (r, c) => (c >= 1 && c <= 4 && flagged(list[r], ['S', 'D', 'M', 'PR'][c - 1]) ? { cls: 'alarm' } : null) }) + '<p class="fine">Red: the value was alarming.</p>',
  })
  const build = (o) => { const list = pick(o); return page(list, list.length ? `${fmtTime(list[list.length - 1].t)} to ${fmtTime(list[0].t)} · ${list.length} measurement${list.length === 1 ? '' : 's'}` : 'No measurements') }
  const saveAs = (format) => saveTable(format, {
    who, what: 'NIBP',
    rows: [['Time (monitor clock)', ...head.slice(1), 'Alarming'], ...rows.map(n => [...line(n), ['S', 'D', 'M', 'PR'].filter(k => n.flags[k]).map(k => ({ S: 'SYS', D: 'DIA', M: 'MEAN', PR: 'PR' })[k]).join(' ')])],
    html: () => page(rows, `${rows.length} measurement${rows.length === 1 ? '' : 's'}`),
  })
  if (!rows.length) return <p className="md-empty">No NIBP measurements in this export (Mindray shows “No Measure Result”).</p>
  return (
    <div className="md-page">
      <div className="md-bar md-noprint">
        <span className="md-fine">{rows.length} measurement{rows.length === 1 ? '' : 's'} ({conv.unit}). A red value was alarming.</span>
        <span className="md-spacer" />
        <SaveAsMenu onSave={saveAs} />
        <PrintButtons onPrint={() => printHtml(build(pr.opts))} onPreview={pr.open} />
      </div>
      <div className="md-table-wrap">
        <table className="md-table md-num">
          <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(n => (
              <tr key={n.t}>
                <td>{fmtTime(n.t)}{n.fromTrend && <i className="md-fine" title="This measurement is no longer in the NIBP list; it was taken from the trends, which keep the last one measured"> (from trends)</i>}</td>
                {['S', 'D', 'M', 'PR'].map(k => <td key={k} className={n.flags[k] ? 'md-alarmcell' : ''}>{k === 'PR' ? (n.PR ?? '–') : (v(n[k]) || '–')}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pr.preview && (
        <PrintPreview title="NIBP measurements" who={who} build={build} value={pr.opts} onChange={pr.setOpts} onClose={pr.close}
          options={[{ key: 'start', label: 'From', choices: asc.map((n, i) => [String(i), fmtTime(n.t)]) }, { key: 'length', label: 'For', choices: LENGTHS }]} />
      )}
    </div>
  )
}

export function TrendTable({ x, view, setView, who }) {
  const edition = useEdition()
  const { setup } = useSetup()
  const { range, res, cursor } = view
  const { src, data } = useMemo(() => trendSource(x, res), [x, res])
  const cols = useMemo(() => tableColumns(x, view, edition, setup), [x, view, edition, setup])
  const pr = usePrint({ period: 'shown' })
  const wrap = useRef(null)
  const cursorIdx = data && cursor != null ? nearestIndex(data.times, cursor) : -1
  useEffect(() => { wrap.current?.querySelector('tr.on')?.scrollIntoView({ block: 'nearest' }) }, [cursorIdx])
  if (!data) return <p className="md-empty">This export has no trend data.</p>
  const i0 = lowerBound(data.times, range.from), i1 = lowerBound(data.times, range.to + 1)
  const n = i1 - i0
  // the rows shown: the first MAX_ROWS, or MAX_ROWS around the cursor
  const s0 = n <= MAX_ROWS || cursorIdx < i0 || cursorIdx >= i1 ? i0 : Math.max(i0, Math.min(i1 - MAX_ROWS, cursorIdx - MAX_ROWS / 2))
  const shown = Math.min(n, MAX_ROWS)
  const resLabel = src?.label || ''
  const saveAs = (format) => {
    const rows = [['Time (monitor clock)', ...cols.map(colHead)]]
    for (let i = i0; i < i1; i++) rows.push([fmtTime(data.times[i]), ...cols.map(c => cellOf(data, c, i))])
    saveTable(format, { who, what: `trend table ${fmtDate(range.from)}`, rows, html: () => tablePage({ data, cols, a: range.from, b: range.to, who, setup, resLabel }) })
  }
  const build = (o) => {
    const end = o.period === 'shown' ? range.to : (cursor ?? range.to)
    const a = o.period === 'shown' ? range.from : end - Number(o.period) * 3600e3
    return tablePage({ data, cols, a, b: end, who, setup, resLabel })
  }
  return (
    <div className="md-page">
      <div className="md-bar md-noprint">
        <span className="md-fine">{fmtTime(range.from)} to {fmtTime(range.to)} · {resLabel}: {n.toLocaleString('en-NZ')} rows{n > shown ? `, ${shown.toLocaleString('en-NZ')} shown${s0 > i0 ? ' around the cursor' : ''} (Save as has them all)` : ''}. Set the range, resolution, parameters and their order on the Trends tab.</span>
      </div>
      <div className="md-bar md-noprint md-bar-2">
        <CursorButtons cursor={cursor} onStep={(k) => setView(v => ({ ...v, ...stepCursor(v, data, k) }))} onClear={() => setView(v => ({ ...v, cursor: null }))} />
        <span className="md-spacer" />
        <SaveAsMenu onSave={saveAs} disabled={!n} />
        <PrintButtons onPrint={() => printHtml(build(pr.opts))} onPreview={pr.open} disabled={!n} />
      </div>
      <div className="md-table-wrap" ref={wrap}>
        <table className="md-table md-num">
          <thead><tr><th>Time</th>{cols.map(c => <th key={c.key} title={c.note || ''}>{c.label}{c.conv.unit ? <span className="md-unit"> {c.conv.unit}</span> : ''}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: shown }, (_, k) => {
              const i = s0 + k
              return (
                <tr key={i} className={i === cursorIdx ? 'on' : ''} tabIndex={0} onClick={() => setView(v => ({ ...v, cursor: data.times[i] }))} onKeyDown={e => e.key === 'Enter' && setView(v => ({ ...v, cursor: data.times[i] }))}>
                  <td>{fmtTime(data.times[i])}</td>
                  {cols.map(c => { const t = cellOf(data, c, i); return <td key={c.key} className={data.flags[c.key]?.[i] && t !== '' ? 'md-alarmcell' : ''}>{t}</td> })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {pr.preview && (
        <PrintPreview title="Trend table" who={who} build={build} value={pr.opts} onChange={pr.setOpts} onClose={pr.close} landscape={cols.length > 8}
          options={[{ key: 'period', label: 'Period', choices: [['shown', 'As shown on screen'], ...[1, 2, 5, 10].map(h => [String(h), `${h} hour${h > 1 ? 's' : ''} to ${cursor != null ? 'the cursor' : 'the end of the range'}`])] }]} />
      )}
    </div>
  )
}

const NO_SEARCH = { name: '', medicalId: '', exportFrom: '', exportTo: '', doctor: '', office: '', comment: '', admitFrom: '', admitTo: '' }

/** One line of All patients, with the person's edits over what the export says. */
export function patientRow(p, s = {}, edits = emptyEdits()) {
  const d = mergeDetails(fromExport(s.info), edits.details)
  return { p, gone: !!edits.gone, name: d.name, medicalId: d.medicalId, office: d.office, doctor: d.doctor, comment: d.comment, exported: s.exported ?? null, admit: d.admitDate, from: s.from, to: s.to, error: s.error }
}

/** `top`: what goes above the list (the folder and its Refresh, Folder.jsx); `fresh`: ids of the patients the last Refresh added. */
export function PatientList({ list, summaries, edits, onOpen, onHide, onRestore, busy, openId, top = null, fresh = new Set() }) {
  const customer = isCustomer(useEdition())
  const { setup } = useSetup()
  const [q, setQ] = useState(NO_SEARCH)
  const [more, setMore] = useState(false)
  const [panel, setPanel] = useState(true)
  const [showGone, setShowGone] = useState(false)
  const pr = usePrint({})
  const all = list.map(p => patientRow(p, summaries[p.id], edits[p.id]?.cur))
  const gone = all.filter(r => r.gone)
  const rows = all.filter(r => (showGone || !r.gone) && matchesSearch(r, q))
  const searching = Object.values(q).some(Boolean)
  const set = (k) => (e) => setQ(v => ({ ...v, [k]: e.target.value }))
  const head = ['Name', 'Medical ID', 'Office', 'Doctor name', 'Comment', 'Export date', 'Admit date', 'Data from', 'Data to', 'Folder']
  const line = (r) => [r.name, r.medicalId, r.office, r.doctor, r.comment, fmtDay(dayOfMonitor(r.exported)), fmtDay(r.admit), fmtTime(r.from, false), fmtTime(r.to, false), r.p.dir || r.p.folder]
  const page = () => printDoc({ title: 'All patients', who: `${rows.length} patient${rows.length === 1 ? '' : 's'}`, sub: searching ? 'Search results' : '', setup, landscape: true, body: htmlTable(head, rows.map(line)) })
  const saveAs = (format) => saveTable(format, { who: 'Patients', what: 'list', rows: [head, ...rows.map(line)], html: page })
  const dates = (a, b, label) => (
    <div className="md-q-dates" role="group" aria-label={label}>
      <input type="date" value={q[a]} onChange={set(a)} aria-label={`${label} from`} max="2100-12-31" />
      <span>to</span>
      <input type="date" value={q[b]} onChange={set(b)} aria-label={`${label} to`} max="2100-12-31" />
    </div>
  )
  return (
    <div className="md-page md-plist">
      <div className="md-plist-in">
        {panel ? (
          <aside className="md-q" aria-label="Search">
            <div className="md-q-head"><b>Search</b><Button variant="ghost" size="sm" onClick={() => setPanel(false)} aria-label="Hide the search"><ChevronDown size={15} style={{ transform: 'rotate(90deg)' }} /></Button></div>
            <label>Name <input type="search" value={q.name} onChange={set('name')} {...NO_FILL} /></label>
            <label>Medical ID <input type="search" value={q.medicalId} onChange={set('medicalId')} {...NO_FILL} /></label>
            <span className="md-q-l">Export date between</span>
            {dates('exportFrom', 'exportTo', 'Export date')}
            <button type="button" className="md-q-more" onClick={() => setMore(m => !m)} aria-expanded={more}>{more ? <ChevronDown size={15} /> : <ChevronRight size={15} />} More options</button>
            {more && (
              <>
                <label>Doctor name <input type="search" value={q.doctor} onChange={set('doctor')} {...NO_FILL} /></label>
                <label>Office <input type="search" value={q.office} onChange={set('office')} {...NO_FILL} /></label>
                <label>Comment <input type="search" value={q.comment} onChange={set('comment')} {...NO_FILL} /></label>
                <span className="md-q-l">Admit date between</span>
                {dates('admitFrom', 'admitTo', 'Admit date')}
              </>
            )}
            <Button variant="ghost" size="sm" iconLeft={<RotateCcw size={15} />} onClick={() => setQ(NO_SEARCH)} disabled={!searching}>Clear search</Button>
            <p className="md-fine">Results update as you type. A date range with only a start finds that day and after; only an end, that day and before.</p>
          </aside>
        ) : (
          <Button variant="ghost" size="sm" className="md-q-open" iconLeft={<Search size={15} />} onClick={() => setPanel(true)}>Search</Button>
        )}
        <div className="md-plist-main">
          {top}
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr>{head.map(h => <th key={h}>{h}</th>)}<th><span className="sr-only">Delete</span></th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.p.id} tabIndex={0} className={(r.p.id === openId ? 'on' : '') + (r.gone ? ' md-gone' : '')} onClick={() => !busy && !r.gone && onOpen(r.p)} onKeyDown={e => e.key === 'Enter' && !busy && !r.gone && onOpen(r.p)}>
                    <td>{r.name || <span className="md-fine">{r.error || 'No name entered'}</span>}{fresh.has(r.p.id) && <span className="md-new">New</span>}</td>
                    <td>{r.medicalId}</td>
                    <td>{r.office}</td>
                    <td>{r.doctor}</td>
                    <td className="md-clip" title={r.comment}>{r.comment}</td>
                    <td>{fmtDay(dayOfMonitor(r.exported))}</td>
                    <td>{fmtDay(r.admit)}</td>
                    <td>{fmtTime(r.from, false)}</td>
                    <td>{fmtTime(r.to, false)}</td>
                    <td className="md-fine">{r.p.dir || r.p.folder}</td>
                    <td onClick={e => e.stopPropagation()}>
                      {r.gone
                        ? <Button variant="ghost" size="sm" iconLeft={<Undo2 size={14} />} onClick={() => onRestore(r.p)}>Restore</Button>
                        : <Button variant="ghost" size="sm" aria-label={`Delete ${r.name || 'this patient'} from the list`} title="Delete from the list" onClick={() => onHide(r.p)}><Trash2 size={14} /></Button>}
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={head.length + 1} className="md-fine">{all.length ? (searching || !gone.length ? 'No patient matches the search.' : 'Every patient here has been deleted from the list. Tick “Show deleted” to see them.') : 'No patients in this folder yet.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="md-bar md-noprint">
            <span>Total {rows.length} patient{rows.length === 1 ? '' : 's'}{searching ? ` of ${all.length - (showGone ? 0 : gone.length)}` : ''}</span>
            {gone.length > 0 && <label className="md-tree-opt"><input type="checkbox" checked={showGone} onChange={e => setShowGone(e.target.checked)} /> Show deleted ({gone.length})</label>}
            <span className="md-spacer" />
            <SaveAsMenu onSave={saveAs} disabled={!rows.length} />
            <PrintButtons onPrint={() => printHtml(page())} onPreview={pr.open} disabled={!rows.length} />
          </div>
          <p className="md-fine">Pick a patient to review. Nothing is read in full until you do. Delete takes a patient off this list (saved with their details); the monitor’s export is not changed{customer ? '' : ' or removed'}.</p>
        </div>
      </div>
      {pr.preview && <PrintPreview title="All patients" who="Patients" landscape build={page} value={pr.opts} onChange={pr.setOpts} onClose={pr.close} />}
    </div>
  )
}
