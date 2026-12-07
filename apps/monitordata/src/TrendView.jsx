/* Trend review: one chart strip per parameter on a shared time axis, over a
   time range the person sets (From / To to the second, quick spans, zoom, pan,
   or drag across a chart), at the resolution they choose. Mindray's own viewer
   draws a fixed 12-hour window, which hides a short recording; this one starts
   on the data and goes as fine as the 1-second trend. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Maximize2, Printer, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { GROUPS, digitsFor } from './umec/labels.js'
import { columnShown, isCustomer, useEdition } from './edition.js'
import { csv, download, fileName, fmtClock, fmtDate, fmtSpan, fmtTime, fmtVal, fromInput, lowerBound, niceTicks, timeTicks, toInput } from './format.js'

export const GROUP_CLASS = { ECG: 'ecg', ST: 'st', RESP: 'resp', SpO2: 'spo2', PR: 'spo2', NIBP: 'nibp', TEMP: 'temp', CO2: 'co2', Other: 'other' }
const RES_LABEL = { 1: '1 second', 5: '5 seconds', 60: '1 minute', 600: '10 minutes' }
const SPANS = [['10 min', 6e5], ['30 min', 18e5], ['1 h', 36e5], ['4 h', 144e5], ['12 h', 432e5], ['24 h', 864e5], ['7 days', 6048e5]]
const STRIP_H = 92
const MIN_SPAN = 10e3

/**
 * The parameters this patient's trends can show, in group order: `[{ key, label, unit, group, digits, has }]` plus NIBP.
 * `edition`: the customer page never offers an inferred or unnamed parameter (edition.js).
 */
export function trendItems(x, showUnnamed, edition = 'hub') {
  const c = x.combined
  const hasData = (key) => !!c && c.values[key] && c.values[key].some(v => !Number.isNaN(v))
  const items = x.columns.cols
    .filter(col => !col.nibp && columnShown(col, edition, showUnnamed))
    .map(col => ({ key: col.key, label: col.label, unit: col.unit, group: col.group, inferred: col.inferred, unnamed: col.unnamed, digits: digitsFor(col.scale), on: col.on, has: hasData(col.key) }))
  if (x.nibp.length || ['NIBP-S', 'NIBP-M', 'NIBP-D'].some(hasData)) items.push({ key: 'NIBP', label: 'NIBP', unit: 'mmHg', group: 'NIBP', digits: 0, on: true, has: true })
  const order = [...GROUPS, 'Other']
  return items.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
}

export function defaultView(x) {
  const c = x.combined
  const times = [c?.times[0], c?.times[c.times.length - 1], ...x.alarms.map(a => a.t), ...x.nibp.map(n => n.t)].filter(t => t != null)
  const last = times.length ? Math.max(...times) : 0
  const first = times.length ? Math.min(...times) : 0
  const items = trendItems(x, false)
  const withData = items.filter(i => i.on && i.has)
  return {
    range: { from: first, to: Math.max(last, first + MIN_SPAN) },
    sel: new Set((withData.length ? withData : items.filter(i => i.on)).map(i => i.key)),
    res: 'auto', scales: {}, showUnnamed: false, showAlarms: true,
  }
}

/** Data range of the whole patient, for "Fit data". */
export function dataSpan(x) {
  const d = defaultView(x).range
  return d
}

function useWidth(ref) {
  const [w, setW] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(120, Math.floor(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return w
}

/** An SVG path for one parameter over [i0, i1): straight lines when sparse, min/max per pixel when dense; breaks at gaps. */
function linePath(times, vals, stepOf, i0, i1, xOf, yOf, width) {
  let d = '', pen = false, prevT = null
  const gapAfter = (i) => Math.max(3000, 3 * stepOf(i) * 1000)
  if (i1 - i0 <= width * 2) {
    for (let i = i0; i < i1; i++) {
      const v = vals[i], t = times[i]
      if (Number.isNaN(v)) { pen = false; continue }
      if (pen && prevT != null && t - prevT > gapAfter(i)) pen = false
      const X = xOf(t).toFixed(1), Y = yOf(v).toFixed(1)
      d += pen ? `L${X},${Y}` : `M${X},${Y}l0.01,0`
      pen = true; prevT = t
    }
    return d
  }
  let col = null, mn = 0, mx = 0, lastCol = null
  const flush = () => {
    if (col === null) return
    const X = col + 0.5
    d += (pen && lastCol !== null && col - lastCol <= 1 ? 'L' : 'M') + `${X},${yOf(mn).toFixed(1)}L${X},${yOf(mx).toFixed(1)}`
    pen = true; lastCol = col
  }
  for (let i = i0; i < i1; i++) {
    const v = vals[i], t = times[i]
    if (Number.isNaN(v)) { flush(); col = null; pen = false; continue }
    if (prevT != null && t - prevT > gapAfter(i)) { flush(); col = null; pen = false }
    prevT = t
    const c = Math.floor(xOf(t))
    if (c !== col) { flush(); col = c; mn = mx = v } else { if (v < mn) mn = v; if (v > mx) mx = v }
  }
  flush()
  return d
}

function autoRange(vals, i0, i1, extra = []) {
  let mn = Infinity, mx = -Infinity
  for (let i = i0; i < i1; i++) { const v = vals[i]; if (!Number.isNaN(v)) { if (v < mn) mn = v; if (v > mx) mx = v } }
  for (const v of extra) if (v != null && !Number.isNaN(v)) { if (v < mn) mn = v; if (v > mx) mx = v }
  if (mn === Infinity) return [0, 1]
  if (mx - mn < 1e-9) { const pad = Math.max(1, Math.abs(mn) * 0.1); return [mn - pad, mx + pad] }
  const pad = (mx - mn) * 0.12
  return [mn - pad, mx + pad]
}

export default function TrendView({ x, view, setView, who, onAlarm }) {
  const { range, sel, res, scales, showUnnamed, showAlarms } = view
  const set = (patch) => setView(v => ({ ...v, ...(typeof patch === 'function' ? patch(v) : patch) }))
  const plotRef = useRef(null)
  const width = useWidth(plotRef)
  const [hoverT, setHoverT] = useState(null)
  const [drag, setDrag] = useState(null) // { t0, t1 }
  const [editScale, setEditScale] = useState(null)
  const [fromText, setFromText] = useState(toInput(range.from))
  const [toText, setToText] = useState(toInput(range.to))
  useEffect(() => { setFromText(toInput(range.from)); setToText(toInput(range.to)) }, [range.from, range.to])

  const edition = useEdition()
  const items = useMemo(() => trendItems(x, showUnnamed, edition), [x, showUnnamed, edition])
  const sources = useMemo(() => [
    ...(x.combined ? [{ id: 'auto', label: 'Auto: finest kept for each time', data: x.combined }] : []),
    ...x.trends.map(t => ({ id: t.name, label: `${RES_LABEL[t.interval] || t.interval + ' s'} (${t.times.length.toLocaleString('en-NZ')} points from ${fmtTime(t.times[0], false)})`, data: t })),
  ], [x])
  const src = sources.find(s => s.id === res) || sources[0]
  const data = src?.data
  const stepOf = useMemo(() => data ? (data.step ? (i) => data.step[i] : () => data.interval) : () => 1, [data])

  const { from, to } = range
  const span = to - from
  const i0 = data ? lowerBound(data.times, from) : 0
  const i1 = data ? lowerBound(data.times, to + 1) : 0
  const xOf = (t) => ((t - from) / span) * width
  const tOf = (px) => from + (px / width) * span

  const setRange = (a, b) => {
    let f = Math.min(a, b), t = Math.max(a, b)
    if (t - f < MIN_SPAN) { const m = (f + t) / 2; f = m - MIN_SPAN / 2; t = m + MIN_SPAN / 2 }
    set({ range: { from: Math.round(f), to: Math.round(t) } })
  }
  const all = dataSpan(x)
  const zoom = (k) => { const m = (from + to) / 2; setRange(m - (span * k) / 2, m + (span * k) / 2) }
  const pan = (k) => setRange(from + span * k, to + span * k)
  const lastSpan = (ms) => setRange(all.to - ms, all.to)
  const applyInputs = () => { const f = fromInput(fromText), t = fromInput(toText); if (!Number.isNaN(f) && !Number.isNaN(t) && t > f) setRange(f, t); else { setFromText(toInput(from)); setToText(toInput(to)) } }

  const strips = items.filter(it => sel.has(it.key))
  const nibpIn = x.nibp.filter(n => n.t >= from && n.t <= to)
  const alarmsIn = showAlarms ? [...x.alarms, ...x.arr].filter(a => a.t >= from && a.t <= to) : []
  const toggle = (key) => set(v => { const s = new Set(v.sel); s.has(key) ? s.delete(key) : s.add(key); return { sel: s } })
  const toggleGroup = (g) => set(v => { const keys = items.filter(i => i.group === g).map(i => i.key); const s = new Set(v.sel); const allOn = keys.every(k => s.has(k)); keys.forEach(k => allOn ? s.delete(k) : s.add(k)); return { sel: s } })

  // pointer: hover shows values; dragging across a chart zooms to that stretch
  const pxOf = (e) => { const r = e.currentTarget.getBoundingClientRect(); return Math.min(width, Math.max(0, e.clientX - r.left)) }
  const onDown = (e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); const t = tOf(pxOf(e)); setDrag({ t0: t, t1: t }) }
  const onMove = (e) => { const t = tOf(pxOf(e)); setHoverT(t); if (drag) setDrag(d => ({ ...d, t1: t })) }
  const onUp = () => { if (drag && Math.abs(xOf(drag.t1) - xOf(drag.t0)) > 6) setRange(drag.t0, drag.t1); setDrag(null) }

  const hoverIdx = useMemo(() => {
    if (hoverT == null || !data || !data.times.length) return -1
    let i = lowerBound(data.times, hoverT)
    if (i >= data.times.length || (i > 0 && hoverT - data.times[i - 1] < data.times[i] - hoverT)) i--
    return Math.abs(data.times[i] - hoverT) <= Math.max(3000, 2 * stepOf(i) * 1000, span / width * 3) ? i : -1
  }, [hoverT, data, stepOf, span, width])
  const hoverNibp = hoverT == null ? null : nibpIn.reduce((best, n) => (Math.abs(n.t - hoverT) < (best ? Math.abs(best.t - hoverT) : (span / width) * 8) ? n : best), null)

  const exportCsv = () => {
    if (!data) return
    const cols = strips.filter(s => s.key !== 'NIBP')
    const nibpCols = sel.has('NIBP') ? ['NIBP-S', 'NIBP-M', 'NIBP-D'].filter(k => data.values[k]) : []
    const rows = [['Time (monitor clock)', ...cols.map(c => `${c.label}${c.unit ? ' (' + c.unit + ')' : ''}`), ...nibpCols.map(k => k.replace('-', ' ') + ' last measured (mmHg)')]]
    for (let i = i0; i < i1; i++) rows.push([fmtTime(data.times[i]), ...cols.map(c => fmtVal(data.values[c.key]?.[i], c.digits)), ...nibpCols.map(k => fmtVal(data.values[k][i], 0))])
    download(fileName(who, `trends ${fmtDate(from)}`), csv(rows))
  }

  const { ticks } = timeTicks(from, to, Math.max(2, Math.floor(width / 110)))
  const showSecs = span <= 30 * 60e3
  const groups = [...new Set(items.map(i => i.group))]

  return (
    <div className="md-trend">
      <aside className="md-tree" aria-label="Parameters">
        {groups.map(g => {
          const its = items.filter(i => i.group === g)
          const onCount = its.filter(i => sel.has(i.key)).length
          const empty = !its.some(i => i.has) && !onCount // nothing recorded: one greyed line, not a list of empty items
          return (
            <div key={g} className={'md-tree-g md-c-' + (GROUP_CLASS[g] || 'other') + (empty ? ' md-nodata' : '')} title={empty ? 'No values in this export' : undefined}>
              <label className="md-tree-gh"><input type="checkbox" checked={onCount === its.length} ref={el => { if (el) el.indeterminate = onCount > 0 && onCount < its.length }} onChange={() => toggleGroup(g)} /> {g === 'Other' ? 'Not yet named' : g}{empty ? <span className="md-fine"> · no data</span> : ''}</label>
              {!empty && (its.length > 1 || its[0].label !== g) && its.map(i => (
                <label key={i.key} className={'md-tree-i' + (i.has ? '' : ' md-nodata')} title={[i.inferred ? 'Name taken from the module’s usual order, not yet seen on Mindray’s screen' : '', i.has ? '' : 'No values in this export'].filter(Boolean).join('. ')}>
                  <input type="checkbox" checked={sel.has(i.key)} onChange={() => toggle(i.key)} /> {i.label}{i.inferred ? '*' : ''}
                </label>
              ))}
            </div>
          )
        })}
        {!isCustomer(edition) && <label className="md-tree-opt"><input type="checkbox" checked={showUnnamed} onChange={e => set({ showUnnamed: e.target.checked })} /> Show values not yet named</label>}
        <label className="md-tree-opt"><input type="checkbox" checked={showAlarms} onChange={e => set({ showAlarms: e.target.checked })} /> Mark alarms on the charts</label>
        {items.some(i => i.inferred) && <p className="md-fine">* Name inferred from the monitor’s structure.</p>}
      </aside>

      <section className="md-trend-main">
        <div className="md-bar md-noprint">
          <label className="md-field">From <input type="datetime-local" step="1" value={fromText} onChange={e => setFromText(e.target.value)} onBlur={applyInputs} onKeyDown={e => e.key === 'Enter' && applyInputs()} /></label>
          <label className="md-field">To <input type="datetime-local" step="1" value={toText} onChange={e => setToText(e.target.value)} onBlur={applyInputs} onKeyDown={e => e.key === 'Enter' && applyInputs()} /></label>
          <span className="md-span" title="Length of the range shown">{fmtSpan(span)}</span>
          <div className="md-btns">
            <Button variant="secondary" size="sm" iconLeft={<Maximize2 size={15} />} onClick={() => setRange(all.from, all.to)} title="Show all the data in this export">All data</Button>
            {SPANS.filter(([, ms]) => ms < (all.to - all.from) * 1.5).map(([label, ms]) => <Button key={label} variant="ghost" size="sm" onClick={() => lastSpan(ms)} title={`The last ${label} of data`}>{label}</Button>)}
          </div>
          <div className="md-btns">
            <Button variant="ghost" size="sm" onClick={() => pan(-0.5)} aria-label="Earlier"><ChevronLeft size={16} /></Button>
            <Button variant="ghost" size="sm" onClick={() => zoom(0.5)} aria-label="Zoom in"><ZoomIn size={16} /></Button>
            <Button variant="ghost" size="sm" onClick={() => zoom(2)} aria-label="Zoom out"><ZoomOut size={16} /></Button>
            <Button variant="ghost" size="sm" onClick={() => pan(0.5)} aria-label="Later"><ChevronRight size={16} /></Button>
          </div>
          <label className="md-field">Resolution
            <select value={src?.id || ''} onChange={e => set({ res: e.target.value })}>{sources.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
          <span className="md-spacer" />
          <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv} disabled={!data || i1 <= i0}>Save as CSV</Button>
          <Button variant="ghost" size="sm" iconLeft={<Printer size={15} />} onClick={() => window.print()}>Print</Button>
        </div>
        <p className="md-print-only">{who} · trends {fmtTime(from)} to {fmtTime(to)} · {src?.label}</p>

        {!data ? <p className="md-empty">This export has no trend data.</p> : (
          <div className="md-charts">
            {x.trendErrors.length > 0 && <p className="md-warn">Some trend files could not be read and are left out: {x.trendErrors.join('; ')}</p>}
            <div className="md-strip md-axis-top">
              <div className="md-strip-l md-fine">{i1 - i0 ? `${(i1 - i0).toLocaleString('en-NZ')} points` : 'No points in this range'}</div>
              <div className="md-strip-p" ref={plotRef}>
                <svg width={width} height={alarmsIn.length ? 16 : 4} className="md-alarm-row">
                  {alarmsIn.map(a => (
                    <g key={a.kind + a.seq + a.t} transform={`translate(${xOf(a.t)},2)`} className={'md-amark md-amark-' + a.kind} onClick={() => onAlarm(a)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onAlarm(a)}>
                      <title>{fmtTime(a.t)} {a.text || 'Arrhythmia, code ' + a.code} (open in Alarms)</title>
                      <path d="M-5,0 L5,0 L0,10 Z" />
                    </g>
                  ))}
                </svg>
              </div>
            </div>
            {strips.length === 0 && <p className="md-empty">Tick a parameter on the left to chart it.</p>}
            {strips.map(s => {
              const isNibp = s.key === 'NIBP'
              const vals = isNibp ? null : data.values[s.key]
              const auto = isNibp ? autoRange([], 0, 0, nibpIn.flatMap(n => [n.S, n.D, n.M])) : autoRange(vals, i0, i1)
              const sc = scales[s.key]
              const [yMin, yMax] = sc ? [sc.min, sc.max] : auto
              const yOf = (v) => STRIP_H - 4 - ((v - yMin) / (yMax - yMin || 1)) * (STRIP_H - 8)
              const yt = niceTicks(yMin, yMax, 3)
              const cls = 'md-c-' + (GROUP_CLASS[s.group] || 'other')
              const hv = isNibp ? hoverNibp : (hoverIdx >= 0 ? vals?.[hoverIdx] : NaN)
              return (
                <div key={s.key} className={'md-strip ' + cls}>
                  <div className="md-strip-l">
                    <button type="button" className="md-strip-name" onClick={() => setEditScale(editScale === s.key ? null : s.key)} title="Set this chart’s scale">
                      <b>{s.label}{s.inferred ? '*' : ''}</b> <span>{s.unit}</span>
                    </button>
                    <span className="md-strip-v">{isNibp ? (hv ? `${hv.S ?? '–'}/${hv.D ?? '–'} (${hv.M ?? '–'})` : '') : fmtVal(hv, s.digits)}</span>
                    {editScale === s.key && (
                      <ScaleEditor value={sc || { min: +auto[0].toFixed(s.digits), max: +auto[1].toFixed(s.digits) }} onSet={(v) => set(w => ({ scales: { ...w.scales, [s.key]: v } }))} onAuto={() => { set(w => { const n = { ...w.scales }; delete n[s.key]; return { scales: n } }); setEditScale(null) }} onClose={() => setEditScale(null)} manual={!!sc} />
                    )}
                  </div>
                  <div className="md-strip-p">
                    <svg width={width} height={STRIP_H} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => { setHoverT(null) }} className="md-plot">
                      {yt.map(v => <g key={v}><line x1={0} x2={width} y1={yOf(v)} y2={yOf(v)} className="md-grid" /><text x={width - 3} y={yOf(v) - 2} className="md-ytick">{v}</text></g>)}
                      {ticks.map(t => <line key={t} x1={xOf(t)} x2={xOf(t)} y1={0} y2={STRIP_H} className="md-grid md-grid-v" />)}
                      {alarmsIn.map(a => <line key={a.kind + a.seq + a.t} x1={xOf(a.t)} x2={xOf(a.t)} y1={0} y2={STRIP_H} className={'md-aline md-aline-' + a.kind} />)}
                      {isNibp ? nibpIn.map(n => (
                        <g key={n.t} className="md-nibp">
                          {n.S != null && n.D != null && <line x1={xOf(n.t)} x2={xOf(n.t)} y1={yOf(n.S)} y2={yOf(n.D)} />}
                          {n.S != null && <path d={`M${xOf(n.t) - 4},${yOf(n.S)}h8`} className={n.flags.S ? 'md-alarmval' : ''} />}
                          {n.D != null && <path d={`M${xOf(n.t) - 4},${yOf(n.D)}h8`} className={n.flags.D ? 'md-alarmval' : ''} />}
                          {n.M != null && <circle cx={xOf(n.t)} cy={yOf(n.M)} r={2.5} className={n.flags.M ? 'md-alarmval' : ''} />}
                        </g>
                      )) : <path d={linePath(data.times, vals, stepOf, i0, i1, xOf, yOf, width)} className="md-line" />}
                      {drag && <rect x={Math.min(xOf(drag.t0), xOf(drag.t1))} width={Math.abs(xOf(drag.t1) - xOf(drag.t0))} y={0} height={STRIP_H} className="md-drag" />}
                      {hoverT != null && !drag && <line x1={xOf(hoverT)} x2={xOf(hoverT)} y1={0} y2={STRIP_H} className="md-cursor" />}
                    </svg>
                  </div>
                </div>
              )
            })}
            <div className="md-strip md-axis">
              <div className="md-strip-l md-fine">{hoverT != null ? fmtTime(hoverIdx >= 0 ? data.times[hoverIdx] : hoverT, true) : fmtDate(from)}</div>
              <div className="md-strip-p">
                <svg width={width} height={30}>
                  {ticks.map((t, k) => {
                    const newDay = k === 0 || fmtDate(t) !== fmtDate(ticks[k - 1])
                    return <g key={t}><line x1={xOf(t)} x2={xOf(t)} y1={0} y2={5} className="md-grid" /><text x={xOf(t)} y={16} className="md-xtick">{fmtClock(t, showSecs)}</text>{newDay && <text x={xOf(t)} y={28} className="md-xtick md-xday">{fmtDate(t)}</text>}</g>
                  })}
                </svg>
              </div>
            </div>
            <p className="md-fine md-noprint">Drag across a chart to zoom to that stretch. Click a chart’s name to set its scale. Times are the monitor’s clock, as it recorded them.</p>
          </div>
        )}
      </section>
    </div>
  )
}

function ScaleEditor({ value, onSet, onAuto, onClose, manual }) {
  const [mn, setMn] = useState(String(value.min))
  const [mx, setMx] = useState(String(value.max))
  const apply = () => { const a = parseFloat(mn), b = parseFloat(mx); if (Number.isFinite(a) && Number.isFinite(b) && b > a) { onSet({ min: a, max: b }); onClose() } }
  return (
    <div className="md-scale" onKeyDown={e => { if (e.key === 'Enter') apply(); if (e.key === 'Escape') onClose() }}>
      <label>Top <input type="number" value={mx} onChange={e => setMx(e.target.value)} /></label>
      <label>Bottom <input type="number" value={mn} onChange={e => setMn(e.target.value)} /></label>
      <div className="md-scale-b">
        <Button size="sm" onClick={apply}>Set</Button>
        <Button size="sm" variant="ghost" onClick={onAuto} disabled={!manual}>Auto</Button>
      </div>
    </div>
  )
}
