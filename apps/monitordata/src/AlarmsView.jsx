/* Alarm review: every alarm and arrhythmia event in the export, filtered by
   type and priority; the chosen one shows its waveform clip (8 seconds either
   side) and every reading at that moment, as the monitor saved them. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, LineChart, Printer } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { eventSnapshot, eventWaves, levelName } from './umec/events.js'
import { csv, download, fileName, fmtTime, fmtVal, niceTicks } from './format.js'
import { isCustomer, useEdition } from './edition.js'

export const eventTitle = (e) => e.kind === 'alarm' ? (e.text || `Alarm (code ${e.code})`) : `Arrhythmia (code ${e.code})`
export const keyOf = (e) => `${e.kind}:${e.seq}:${e.t}`
/** The colour class for a channel, by its label ("II", "Pleth", "Resp", "CO2", pressures). */
export const waveColour = (label) => /pleth|spo2/i.test(label) ? 'spo2' : /resp/i.test(label) ? 'resp' : /co2/i.test(label) ? 'co2' : /art|pa|cvp|ibp|icp/i.test(label) ? 'temp' : 'ecg'

export default function AlarmsView({ x, who, picked, setPicked, onShowInTrends }) {
  const [type, setType] = useState('all')
  const [level, setLevel] = useState('all')
  const [grid, setGrid] = useState(true)
  const customer = isCustomer(useEdition())
  const all = useMemo(() => [...x.alarms, ...x.arr].sort((a, b) => a.t - b.t), [x])
  const levels = [...new Set(all.map(e => e.level))].sort((a, b) => a - b)
  const list = all.filter(e => (type === 'all' || e.kind === type) && (level === 'all' || String(e.level) === level))
  const cur = list.find(e => keyOf(e) === picked) || list[0] || null
  const listRef = useRef(null)
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [picked])

  const detail = useMemo(() => {
    if (!cur) return null
    const b = cur.kind === 'alarm' ? x.bytes.alarm : x.bytes.arr
    const snap = eventSnapshot(b, cur, x.mods)
    return { snap, waves: eventWaves(b, cur, snap.end) }
  }, [cur, x])
  // the customer page shows only names confirmed on Mindray's screens (edition.js)
  const snapValues = useMemo(() => (detail ? detail.snap.values.filter(v => !(customer && v.inferred)) : []), [detail, customer])

  const exportCsv = () => {
    const rows = [['Time (monitor clock)', 'Type', 'Message', 'Priority', 'Limit']]
    for (const e of list) rows.push([fmtTime(e.t), e.kind === 'alarm' ? 'Alarm' : 'Arrhythmia', eventTitle(e), levelName(e.level), e.limit ?? ''])
    download(fileName(who, 'alarms'), csv(rows))
  }
  const move = (d) => { if (!cur) return; const i = list.indexOf(cur); const n = list[i + d]; if (n) setPicked(keyOf(n)) }

  if (!all.length) return <p className="md-empty">No alarms or arrhythmia events in this export.</p>

  return (
    <div className="md-alarms">
      <aside className="md-alist">
        <div className="md-bar md-noprint">
          <label className="md-field">Type
            <select value={type} onChange={e => setType(e.target.value)}>
              <option value="all">All types</option>
              <option value="alarm">Parameter alarms ({x.alarms.length})</option>
              <option value="arr">Arrhythmia ({x.arr.length})</option>
            </select>
          </label>
          <label className="md-field">Priority
            <select value={level} onChange={e => setLevel(e.target.value)}>
              <option value="all">All</option>
              {levels.map(l => <option key={l} value={String(l)}>{levelName(l)}</option>)}
            </select>
          </label>
        </div>
        <div className="md-table-wrap" ref={listRef} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } }}>
          <table className="md-table">
            <thead><tr><th>Time</th><th>Message</th><th>Priority</th></tr></thead>
            <tbody>
              {list.map(e => (
                <tr key={keyOf(e)} aria-selected={cur === e} className={cur === e ? 'on' : ''} tabIndex={0} onClick={() => setPicked(keyOf(e))} onKeyDown={ev => ev.key === 'Enter' && setPicked(keyOf(e))}>
                  <td>{fmtTime(e.t)}</td><td>{eventTitle(e)}</td><td>{levelName(e.level)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md-bar md-noprint">
          <span className="md-fine">{list.length} of {all.length}</span>
          <span className="md-spacer" />
          <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv}>Save list as CSV</Button>
        </div>
        {x.arr.length > 0 && <p className="md-fine">{customer ? 'Arrhythmia events show the monitor’s event code; their names are not shown yet.' : 'Arrhythmia events are saved as a code. Their names will be added once they are matched against Mindray’s screen.'}</p>}
      </aside>

      {cur && detail && (
        <section className="md-adetail">
          <div className="md-bar md-noprint">
            <h3 className="md-ahead">{eventTitle(cur)}</h3>
            <span className="md-fine">{fmtTime(cur.t)} · {levelName(cur.level)}{cur.limit != null && cur.direction ? ` · ${cur.direction} limit ${cur.limit}` : ''}</span>
            <span className="md-spacer" />
            <label className="md-tree-opt"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} /> Grid</label>
            <Button variant="ghost" size="sm" iconLeft={<LineChart size={15} />} onClick={() => onShowInTrends(cur.t)}>Show in trends</Button>
            <Button variant="ghost" size="sm" iconLeft={<Printer size={15} />} onClick={() => window.print()}>Print</Button>
          </div>
          <p className="md-print-only">{who} · {eventTitle(cur)} · {fmtTime(cur.t)} · {levelName(cur.level)}</p>
          {detail.waves.length ? detail.waves.map((w, k) => <Wave key={k} w={w} grid={grid} />) : <p className="md-empty">No waveforms were saved with this event.</p>}
          <div className="md-snap">
            {snapValues.map(v => <span key={v.key} className={v.flag ? 'md-alarmval' : ''} title={v.inferred ? 'Name inferred from the monitor’s structure' : undefined}><b>{v.label}{v.inferred ? '*' : ''}</b> {fmtVal(v.value, v.digits)} {v.unit}</span>)}
            {cur.nibp.some(v => v != null) && ['S', 'M', 'D'].map((n, k) => cur.nibp[k] != null && <span key={n} className={cur.nibpFlags[k] ? 'md-alarmval' : ''}><b>NIBP {n}</b> {cur.nibp[k]} mmHg</span>)}
            {!snapValues.length && !cur.nibp.some(v => v != null) && <span className="md-fine">No readings were saved with this event.</span>}
          </div>
        </section>
      )}
    </div>
  )
}

const WAVE_H = 110
function Wave({ w, grid }) {
  const ref = useRef(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(160, Math.floor(e.contentRect.width))))
    ro.observe(ref.current); return () => ro.disconnect()
  }, [])
  const dur = w.samples.length / w.rate
  const t0 = w.start, t1 = w.start + dur
  const xOf = (s) => ((s - t0) / (t1 - t0)) * width
  let mn = Infinity, mx = -Infinity
  for (const v of w.samples) { if (v < mn) mn = v; if (v > mx) mx = v }
  if (mx - mn < 1) { mn -= 1; mx += 1 }
  const pad = (mx - mn) * 0.08
  const yOf = (v) => WAVE_H - 4 - ((v - (mn - pad)) / (mx - mn + 2 * pad)) * (WAVE_H - 8)
  // one point per pixel column (min/max) keeps the path small at any width
  let d = ''
  const per = w.samples.length / width
  if (per <= 1) w.samples.forEach((v, k) => { d += (k ? 'L' : 'M') + xOf(t0 + k / w.rate).toFixed(1) + ',' + yOf(v).toFixed(1) })
  else for (let c = 0; c < width; c++) {
    const a = Math.floor(c * per), z = Math.min(w.samples.length, Math.floor((c + 1) * per))
    let lo = Infinity, hi = -Infinity
    for (let k = a; k < z; k++) { const v = w.samples[k]; if (v < lo) lo = v; if (v > hi) hi = v }
    if (lo === Infinity) continue
    d += (c ? 'L' : 'M') + c + ',' + yOf(hi).toFixed(1) + 'L' + c + ',' + yOf(lo).toFixed(1)
  }
  const secs = []; for (let s = Math.ceil(t0); s <= t1; s++) secs.push(s)
  const colour = waveColour(w.label)
  return (
    <div className={'md-wave md-c-' + colour} ref={ref}>
      <span className="md-wave-l">{w.label} <i>{w.rate}/s</i></span>
      <svg width={width} height={WAVE_H + 16}>
        {grid && secs.map(s => <line key={s} x1={xOf(s)} x2={xOf(s)} y1={0} y2={WAVE_H} className="md-grid" />)}
        {grid && niceTicks(mn, mx, 4).map(v => <line key={v} x1={0} x2={width} y1={yOf(v)} y2={yOf(v)} className="md-grid" />)}
        <line x1={xOf(0)} x2={xOf(0)} y1={0} y2={WAVE_H} className="md-zero" />
        <path d={d} className="md-wline" />
        {secs.filter(s => (s % 2 === 0 || width > 700) && xOf(s) > 12 && xOf(s) < width - 12).map(s => <text key={s} x={xOf(s)} y={WAVE_H + 13} className="md-xtick">{s > 0 ? '+' : ''}{s}s</text>)}
      </svg>
    </div>
  )
}
