/* The table views: NIBP measurements, the trend table (the trend chart's
   range and parameters as rows), and the patient list. */
import { useMemo } from 'react'
import { Download, Printer } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { trendItems } from './TrendView.jsx'
import { useEdition } from './edition.js'
import { csv, download, fileName, fmtDate, fmtTime, fmtVal, lowerBound } from './format.js'

const MAX_ROWS = 3000

export function NibpView({ x, who }) {
  const rows = x.nibp
  const exportCsv = () => download(fileName(who, 'NIBP'), csv([['Time (monitor clock)', 'SYS (mmHg)', 'DIA (mmHg)', 'MEAN (mmHg)', 'PR (bpm)', 'Alarming'], ...rows.map(n => [fmtTime(n.t), n.S ?? '', n.D ?? '', n.M ?? '', n.PR ?? '', ['S', 'D', 'M', 'PR'].filter(k => n.flags[k]).map(k => ({ S: 'SYS', D: 'DIA', M: 'MEAN', PR: 'PR' })[k]).join(' ')])]))
  if (!rows.length) return <p className="md-empty">No NIBP measurements in this export.</p>
  return (
    <div className="md-page">
      <div className="md-bar md-noprint">
        <span className="md-fine">{rows.length} measurement{rows.length === 1 ? '' : 's'} (mmHg). A red value was alarming.</span>
        <span className="md-spacer" />
        <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv}>Save as CSV</Button>
        <Button variant="ghost" size="sm" iconLeft={<Printer size={15} />} onClick={() => window.print()}>Print</Button>
      </div>
      <p className="md-print-only">{who} · NIBP measurements</p>
      <div className="md-table-wrap">
        <table className="md-table md-num">
          <thead><tr><th>Time</th><th>SYS</th><th>DIA</th><th>MEAN</th><th>PR</th></tr></thead>
          <tbody>
            {rows.map(n => (
              <tr key={n.t}>
                <td>{fmtTime(n.t)}{n.fromTrend && <i className="md-fine" title="This measurement is no longer in the NIBP list; it was taken from the trends, which keep the last one measured"> (from trends)</i>}</td>
                {['S', 'D', 'M', 'PR'].map(k => <td key={k} className={n.flags[k] ? 'md-alarmcell' : ''}>{n[k] ?? '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function TrendTable({ x, view, who }) {
  const { range, sel, res, showUnnamed } = view
  const edition = useEdition()
  const data = res === 'auto' || !x.trends.find(t => t.name === res) ? x.combined : x.trends.find(t => t.name === res)
  const cols = useMemo(() => {
    const items = trendItems(x, showUnnamed, edition).filter(i => sel.has(i.key))
    return items.flatMap(i => i.key === 'NIBP'
      ? ['S', 'M', 'D'].map(k => ({ key: 'NIBP-' + k, label: 'NIBP ' + k, unit: 'mmHg', digits: 0, note: 'last measured' }))
      : [i])
  }, [x, sel, showUnnamed, edition])
  if (!data) return <p className="md-empty">This export has no trend data.</p>
  const i0 = lowerBound(data.times, range.from), i1 = lowerBound(data.times, range.to + 1)
  const n = i1 - i0
  const shown = Math.min(n, MAX_ROWS)
  const exportCsv = () => {
    const rows = [['Time (monitor clock)', ...cols.map(c => `${c.label}${c.unit ? ' (' + c.unit + ')' : ''}${c.note ? ' ' + c.note : ''}`)]]
    for (let i = i0; i < i1; i++) rows.push([fmtTime(data.times[i]), ...cols.map(c => fmtVal(data.values[c.key]?.[i], c.digits))])
    download(fileName(who, `trend table ${fmtDate(range.from)}`), csv(rows))
  }
  return (
    <div className="md-page">
      <div className="md-bar md-noprint">
        <span className="md-fine">{fmtTime(range.from)} to {fmtTime(range.to)}: {n.toLocaleString('en-NZ')} rows{n > shown ? `, the first ${shown.toLocaleString('en-NZ')} shown (the CSV has them all)` : ''}. Set the range, resolution and parameters on the Trends tab.</span>
        <span className="md-spacer" />
        <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv} disabled={!n}>Save as CSV</Button>
        <Button variant="ghost" size="sm" iconLeft={<Printer size={15} />} onClick={() => window.print()}>Print</Button>
      </div>
      <p className="md-print-only">{who} · trend table {fmtTime(range.from)} to {fmtTime(range.to)}</p>
      <div className="md-table-wrap">
        <table className="md-table md-num">
          <thead><tr><th>Time</th>{cols.map(c => <th key={c.key} title={c.note || ''}>{c.label}{c.unit ? <span className="md-unit"> {c.unit}</span> : ''}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: shown }, (_, k) => {
              const i = i0 + k
              return <tr key={i}><td>{fmtTime(data.times[i])}</td>{cols.map(c => <td key={c.key} className={data.flags[c.key]?.[i] && !Number.isNaN(data.values[c.key]?.[i]) ? 'md-alarmcell' : ''}>{fmtVal(data.values[c.key]?.[i], c.digits)}</td>)}</tr>
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function PatientList({ list, summaries, onOpen, busy }) {
  return (
    <div className="md-page">
      <p className="md-fine">{list.length} patient{list.length === 1 ? '' : 's'} found. Pick one to review. Nothing is read in full until you do.</p>
      <div className="md-table-wrap">
        <table className="md-table">
          <thead><tr><th>Name</th><th>Medical ID</th><th>Data from</th><th>Data to</th><th>Folder</th></tr></thead>
          <tbody>
            {list.map(p => {
              const s = summaries[p.id] || {}
              return (
                <tr key={p.id} tabIndex={0} onClick={() => !busy && onOpen(p)} onKeyDown={e => e.key === 'Enter' && !busy && onOpen(p)}>
                  <td>{s.name || <span className="md-fine">{s.error || 'No name entered'}</span>}</td>
                  <td>{s.medicalId}</td>
                  <td>{fmtTime(s.from, false)}</td>
                  <td>{fmtTime(s.to, false)}</td>
                  <td className="md-fine">{p.dir || p.folder}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
