/* Trend review: one chart strip per parameter on a shared time axis, over a
   time range the person sets (From / To to the second, quick spans, zoom, pan,
   or drag across a chart), at the resolution they choose. Mindray's own viewer
   draws a fixed 12-hour window, which hides a short recording; this one starts
   on the data and goes as fine as the 1-second trend.

   As in Mindray's Trend Review: resolutions of 1, 5, 15, 30 and 60 minutes as well as the export's own; a cursor
   (click a chart) stepped one or five readings with « ‹ › », shared with the Trend table; the parameter order
   (Order…); print and print preview (graph or table, as shown or 1, 2, 5 or 10 hours); Save as CSV, Excel or a web
   page; units and colours from Setup. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ListOrdered, Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { Button, Dialog } from '../../../shared/ui/index.jsx'
import { GROUPS, digitsFor } from './umec/labels.js'
import { columnShown, isCustomer, useEdition } from './edition.js'
import { fmtClock, fmtDate, fmtSpan, fmtTime, fmtVal, fromInput, lowerBound, niceTicks, timeTicks, toInput } from './format.js'
import { converter, inOrder, useSetup } from './setup.js'
import { resampled } from './resample.js'
import { PRINT_COLOURS, axisSvg, htmlTable, printDoc, printHtml, saveTable, stripSvg } from './printdoc.js'
import { PrintButtons, PrintPreview, SaveAsMenu, usePrint } from './Output.jsx'
import { eventTitle } from './AlarmsView.jsx'

export const GROUP_CLASS = { ECG: 'ecg', ST: 'st', RESP: 'resp', SpO2: 'spo2', PR: 'spo2', NIBP: 'nibp', TEMP: 'temp', CO2: 'co2', Other: 'other' }
const RES_LABEL = { 1: '1 second', 5: '5 seconds', 60: '1 minute', 300: '5 minutes', 600: '10 minutes', 900: '15 minutes', 1800: '30 minutes', 3600: '60 minutes' }
const DERIVED = [60, 300, 900, 1800, 3600] // Mindray's resolutions; made from the finest data when the export has no file for them
const SPANS = [['10 min', 6e5], ['30 min', 18e5], ['1 h', 36e5], ['4 h', 144e5], ['12 h', 432e5], ['24 h', 864e5], ['7 days', 6048e5]]
const STRIP_H = 92
const MIN_SPAN = 10e3
const MAX_PRINT_ROWS = 5000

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
  let last = 0, first = 0
  if (times.length) { last = -Infinity; first = Infinity; for (const t of times) { if (t > last) last = t; if (t < first) first = t } }
  const items = trendItems(x, false)
  const withData = items.filter(i => i.on && i.has)
  return {
    range: { from: first, to: Math.max(last, first + MIN_SPAN) },
    sel: new Set((withData.length ? withData : items.filter(i => i.on)).map(i => i.key)),
    res: 'auto', scales: {}, showUnnamed: false, showAlarms: true, cursor: null,
  }
}

/** Data range of the whole patient, for "Fit data". */
export function dataSpan(x) {
  return defaultView(x).range
}

/** The resolutions on offer and the one chosen: `{ sources: [{ id, label }], src, data }`. */
export function trendSource(x, res) {
  const c = x.combined
  const sources = [
    ...(c ? [{ id: 'auto', label: 'Auto: finest kept for each time' }] : []),
    ...x.trends.map(t => ({ id: t.name, label: `${RES_LABEL[t.interval] || t.interval + ' s'} (${t.times.length.toLocaleString('en-NZ')} points from ${fmtTime(t.times[0], false)})` })),
  ]
  if (c && c.times.length) {
    const span = (c.times[c.times.length - 1] - c.times[0]) / 1000
    for (const s of DERIVED) if (!x.trends.some(t => t.interval === s) && span >= 2 * s) sources.push({ id: 'r' + s, label: `${RES_LABEL[s]} (a reading every ${s / 60} min)`, sec: s })
  }
  const src = sources.find(s => s.id === res) || sources[0] || null
  const data = !src ? null : src.id === 'auto' ? c : src.sec ? resampled(c, src.sec) : x.trends.find(t => t.name === src.id)
  return { sources, src, data }
}

/** The columns of the trend table and its CSV: each parameter, NIBP as S, M, D; in the person's order; in their units. */
export function tableColumns(x, view, edition, setup) {
  const items = inOrder(trendItems(x, view.showUnnamed, edition).filter(i => view.sel.has(i.key)), setup.order)
  return items.flatMap(i => i.key === 'NIBP'
    ? ['S', 'M', 'D'].map(k => ({ key: 'NIBP-' + k, label: 'NIBP ' + k, group: 'NIBP', conv: converter('mmHg', 'NIBP', setup, 0), note: 'last measured' }))
    : [{ ...i, conv: converter(i.unit, i.group, setup, i.digits) }])
}
export const colHead = (c) => `${c.label}${c.conv.unit ? ' (' + c.conv.unit + ')' : ''}${c.note ? ' ' + c.note : ''}`
export const cellOf = (data, c, i) => { const v = data.values[c.key]?.[i]; return v == null || Number.isNaN(v) ? '' : fmtVal(c.conv.f(v), c.conv.digits) }

/** The index of the reading nearest `t`, or -1. */
export function nearestIndex(times, t) {
  if (t == null || !times.length) return -1
  let i = lowerBound(times, t)
  if (i >= times.length || (i > 0 && t - times[i - 1] < times[i] - t)) i--
  return i
}

/** A trend table as a printed page (rows from a to b, both monitor-clock ms), capped at MAX_PRINT_ROWS. */
export function tablePage({ data, cols, a, b, who, setup, resLabel }) {
  const i0 = lowerBound(data.times, a), i1 = lowerBound(data.times, b + 1)
  const n = Math.min(i1 - i0, MAX_PRINT_ROWS)
  const rows = Array.from({ length: n }, (_, k) => [fmtTime(data.times[i0 + k]), ...cols.map(c => cellOf(data, c, i0 + k))])
  const body = htmlTable(['Time', ...cols.map(colHead)], rows, { num: true, cell: (r, c) => (c > 0 && data.flags[cols[c - 1].key]?.[i0 + r] && rows[r][c] !== '' ? { cls: 'alarm' } : null) })
  return printDoc({
    title: 'Trend table', who, setup, landscape: cols.length > 8,
    sub: `${fmtTime(a)} to ${fmtTime(b)} · ${resLabel}`,
    body: (i1 - i0 > n ? `<p class="fine">The first ${n.toLocaleString('en-NZ')} of ${(i1 - i0).toLocaleString('en-NZ')} rows. Choose a shorter period or a coarser resolution to print the rest.</p>` : '') + body + '<p class="fine">Red: the value was alarming.</p>',
  })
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

/** Moves the shared cursor `n` readings (Mindray's « ‹ › » buttons), bringing it into view if it leaves the range. */
export function stepCursor(view, data, n) {
  if (!data || !data.times.length) return {}
  const { from, to } = view.range
  let i = nearestIndex(data.times, view.cursor ?? (n > 0 ? from : to))
  if (view.cursor == null) i = lowerBound(data.times, n > 0 ? from : to) - (n > 0 ? 1 : 0)
  i = Math.max(0, Math.min(data.times.length - 1, i + n))
  const t = data.times[i]
  const span = to - from
  if (t < from || t > to) return { cursor: t, range: { from: t - span / 2, to: t + span / 2 } }
  return { cursor: t }
}

const PERIODS = [['shown', 'As shown on screen'], ['1', '1 hour'], ['2', '2 hours'], ['5', '5 hours'], ['10', '10 hours']]

export default function TrendView({ x, view, setView, who, onAlarm, names }) {
  const { range, sel, res, scales, showUnnamed, showAlarms, cursor } = view
  const set = (patch) => setView(v => ({ ...v, ...(typeof patch === 'function' ? patch(v) : patch) }))
  const { setup, setSetup } = useSetup()
  const plotRef = useRef(null)
  const width = useWidth(plotRef)
  const [hoverT, setHoverT] = useState(null)
  const [drag, setDrag] = useState(null) // { t0, t1, px0 }
  const [editScale, setEditScale] = useState(null)
  const [ordering, setOrdering] = useState(false)
  const [fromText, setFromText] = useState(toInput(range.from))
  const [toText, setToText] = useState(toInput(range.to))
  useEffect(() => { setFromText(toInput(range.from)); setToText(toInput(range.to)) }, [range.from, range.to])
  const pr = usePrint({ what: 'graph', period: 'shown' })

  const edition = useEdition()
  const items = useMemo(() => trendItems(x, showUnnamed, edition), [x, showUnnamed, edition])
  const { sources, src, data } = useMemo(() => trendSource(x, res), [x, res])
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

  const strips = inOrder(items.filter(it => sel.has(it.key)), setup.order)
  const nibpIn = x.nibp.filter(n => n.t >= from && n.t <= to)
  const alarmsIn = showAlarms ? [...x.alarms, ...x.arr].filter(a => a.t >= from && a.t <= to) : []
  const toggle = (key) => set(v => { const s = new Set(v.sel); s.has(key) ? s.delete(key) : s.add(key); return { sel: s } })
  const toggleGroup = (g) => set(v => { const keys = items.filter(i => i.group === g).map(i => i.key); const s = new Set(v.sel); const allOn = keys.every(k => s.has(k)); keys.forEach(k => allOn ? s.delete(k) : s.add(k)); return { sel: s } })

  // pointer: hover shows values; a click puts the cursor there; dragging across a chart zooms to that stretch
  const pxOf = (e) => { const r = e.currentTarget.getBoundingClientRect(); return Math.min(width, Math.max(0, e.clientX - r.left)) }
  const onDown = (e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); const t = tOf(pxOf(e)); setDrag({ t0: t, t1: t }) }
  const onMove = (e) => { const t = tOf(pxOf(e)); setHoverT(t); if (drag) setDrag(d => ({ ...d, t1: t })) }
  const onUp = () => {
    if (drag && Math.abs(xOf(drag.t1) - xOf(drag.t0)) > 6) setRange(drag.t0, drag.t1)
    else if (drag && data) { const i = nearestIndex(data.times, drag.t0); if (i >= 0) set({ cursor: data.times[i] }) }
    setDrag(null)
  }

  const hoverIdx = useMemo(() => {
    if (hoverT == null || !data || !data.times.length) return -1
    const i = nearestIndex(data.times, hoverT)
    return Math.abs(data.times[i] - hoverT) <= Math.max(3000, 2 * stepOf(i) * 1000, span / width * 3) ? i : -1
  }, [hoverT, data, stepOf, span, width])
  const cursorIdx = useMemo(() => (data && cursor != null ? nearestIndex(data.times, cursor) : -1), [data, cursor])
  const showIdx = hoverIdx >= 0 ? hoverIdx : cursorIdx
  const nearNibp = (t) => t == null ? null : nibpIn.reduce((best, n) => (Math.abs(n.t - t) < (best ? Math.abs(best.t - t) : (span / width) * 8) ? n : best), null)
  const shownNibp = nearNibp(hoverT ?? cursor)

  const tableCols = () => tableColumns(x, view, edition, setup)
  const resLabel = src?.label || ''
  const saveAs = (format) => {
    if (!data) return
    const cols = tableCols()
    const rows = [['Time (monitor clock)', ...cols.map(colHead)]]
    for (let i = i0; i < i1; i++) rows.push([fmtTime(data.times[i]), ...cols.map(c => cellOf(data, c, i))])
    saveTable(format, { who, what: `trends ${fmtDate(from)}`, rows, html: () => tablePage({ data, cols, a: from, b: to, who, setup, resLabel }) })
  }

  const colourOf = (g) => setup.colours[GROUP_CLASS[g] || 'other'] || PRINT_COLOURS[GROUP_CLASS[g] || 'other']
  const buildPrint = useCallback((o) => {
    if (!data) return printDoc({ title: 'Trends', who, setup, body: '<p>No trend data.</p>' })
    const end = o.period === 'shown' ? to : (cursor ?? to)
    const a = o.period === 'shown' ? from : end - Number(o.period) * 3600e3
    const b = end
    if (o.what === 'table') return tablePage({ data, cols: tableColumns(x, view, edition, setup), a, b, who, setup, resLabel })
    const j0 = lowerBound(data.times, a), j1 = lowerBound(data.times, b + 1)
    const marks = view.showAlarms ? [...x.alarms, ...x.arr].filter(e => e.t >= a && e.t <= b).map(e => e.t) : []
    const svgs = strips.map(s => {
      const conv = converter(s.unit, s.group, setup, s.digits)
      if (s.key === 'NIBP') {
        const dots = x.nibp.filter(n => n.t >= a && n.t <= b).map(n => ({ t: n.t, vs: [n.S, n.D, n.M].map(v => (v == null ? null : conv.f(v))) }))
        return stripSvg({ pts: [], dots, from: a, to: b, label: 'NIBP S/D (M)', unit: conv.unit, colour: colourOf('NIBP'), marks })
      }
      const vals = data.values[s.key], pts = []
      if (vals) for (let i = j0; i < j1; i++) pts.push([data.times[i], Number.isNaN(vals[i]) ? NaN : conv.f(vals[i])])
      return stripSvg({ pts, from: a, to: b, label: s.label, unit: conv.unit, colour: colourOf(s.group), marks, fmtTick: (v) => v.toFixed(conv.digits) })
    }).join('')
    const { ticks } = timeTicks(a, b, 10)
    const secs = b - a <= 30 * 60e3
    const axis = axisSvg({ from: a, to: b, ticks: ticks.map(t => [t, fmtClock(t, secs) + (ticks.indexOf(t) === 0 || fmtDate(t) !== fmtDate(ticks[ticks.indexOf(t) - 1]) ? ' ' + fmtDate(t) : '')]) })
    const alarmList = marks.length ? `<p class="fine">Dashed red lines: alarms (${marks.length}). See the alarm list for each one.</p>` : ''
    return printDoc({ title: 'Trend graph', who, setup, landscape: true, sub: `${fmtTime(a)} to ${fmtTime(b)} · ${resLabel}`, body: (svgs || '<p>No parameters chosen.</p>') + axis + alarmList })
  }, [data, to, from, cursor, x, view, edition, setup, who, resLabel, strips]) // eslint-disable-line react-hooks/exhaustive-deps

  const { ticks } = timeTicks(from, to, Math.max(2, Math.floor(width / 110)))
  const showSecs = span <= 30 * 60e3
  const groups = [...new Set(items.map(i => i.group))]
  const step = (n) => set(v => stepCursor(v, data, n))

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
        <Button variant="ghost" size="sm" iconLeft={<ListOrdered size={15} />} onClick={() => setOrdering(true)} className="md-tree-order">Order…</Button>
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
        </div>
        <div className="md-bar md-noprint md-bar-2">
          <CursorButtons cursor={cursor} onStep={step} onClear={() => set({ cursor: null })} disabled={!data} />
          <span className="md-spacer" />
          <SaveAsMenu onSave={saveAs} disabled={!data || i1 <= i0} />
          <PrintButtons onPrint={() => printHtml(buildPrint(pr.opts))} onPreview={pr.open} disabled={!data} />
        </div>

        {!data ? <p className="md-empty">This export has no trend data.</p> : (
          <div className="md-charts">
            {x.trendErrors.length > 0 && <p className="md-warn">Some trend files could not be read and are left out: {x.trendErrors.join('; ')}</p>}
            <div className="md-strip md-axis-top">
              <div className="md-strip-l md-fine">{i1 - i0 ? `${(i1 - i0).toLocaleString('en-NZ')} points` : 'No points in this range'}</div>
              <div className="md-strip-p" ref={plotRef}>
                <svg width={width} height={alarmsIn.length ? 16 : 4} className="md-alarm-row">
                  {alarmsIn.map(a => (
                    <g key={a.kind + a.seq + a.t} transform={`translate(${xOf(a.t)},2)`} className={'md-amark md-amark-' + a.kind} onClick={() => onAlarm(a)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onAlarm(a)}>
                      <title>{fmtTime(a.t)} {eventTitle(a, names)} (open in Alarms)</title>
                      <path d="M-5,0 L5,0 L0,10 Z" />
                    </g>
                  ))}
                </svg>
              </div>
            </div>
            {strips.length === 0 && <p className="md-empty">Tick a parameter on the left to chart it.</p>}
            {strips.map(s => {
              const isNibp = s.key === 'NIBP'
              const conv = converter(s.unit, s.group, setup, s.digits)
              const vals = isNibp ? null : data.values[s.key]
              const raw = isNibp ? autoRange([], 0, 0, nibpIn.flatMap(n => [n.S, n.D, n.M])) : autoRange(vals, i0, i1)
              const auto = [conv.f(raw[0]), conv.f(raw[1])]
              const sc = scales[s.key] && scales[s.key].unit === conv.unit ? scales[s.key] : null
              const [yMin, yMax] = sc ? [sc.min, sc.max] : auto
              const yOf = (v) => STRIP_H - 4 - ((v - yMin) / (yMax - yMin || 1)) * (STRIP_H - 8)
              const yRaw = (v) => yOf(conv.f(v))
              const yt = niceTicks(yMin, yMax, 3)
              const cls = 'md-c-' + (GROUP_CLASS[s.group] || 'other')
              const hv = isNibp ? shownNibp : (showIdx >= 0 ? vals?.[showIdx] : NaN)
              const nv = (v) => (v == null ? '–' : fmtVal(conv.f(v), conv.digits))
              return (
                <div key={s.key} className={'md-strip ' + cls}>
                  <div className="md-strip-l">
                    <button type="button" className="md-strip-name" onClick={() => setEditScale(editScale === s.key ? null : s.key)} title="Set this chart’s scale">
                      <b>{s.label}{s.inferred ? '*' : ''}</b> <span>{conv.unit}</span>
                    </button>
                    <span className={'md-strip-v' + (!isNibp && showIdx >= 0 && data.flags[s.key]?.[showIdx] && !Number.isNaN(hv) ? ' md-alarmval' : '')}>{isNibp ? (hv ? `${nv(hv.S)}/${nv(hv.D)} (${nv(hv.M)})` : '') : (Number.isNaN(hv) || hv == null ? '' : fmtVal(conv.f(hv), conv.digits))}</span>
                    {editScale === s.key && (
                      <ScaleEditor value={sc || { min: +auto[0].toFixed(conv.digits), max: +auto[1].toFixed(conv.digits) }} onSet={(v) => set(w => ({ scales: { ...w.scales, [s.key]: { ...v, unit: conv.unit } } }))} onAuto={() => { set(w => { const n = { ...w.scales }; delete n[s.key]; return { scales: n } }); setEditScale(null) }} onClose={() => setEditScale(null)} manual={!!sc} />
                    )}
                  </div>
                  <div className="md-strip-p">
                    <svg width={width} height={STRIP_H} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => { setHoverT(null) }} className="md-plot">
                      {yt.map(v => <g key={v}><line x1={0} x2={width} y1={yOf(v)} y2={yOf(v)} className="md-grid" /><text x={width - 3} y={yOf(v) - 2} className="md-ytick">{v}</text></g>)}
                      {ticks.map(t => <line key={t} x1={xOf(t)} x2={xOf(t)} y1={0} y2={STRIP_H} className="md-grid md-grid-v" />)}
                      {alarmsIn.map(a => <line key={a.kind + a.seq + a.t} x1={xOf(a.t)} x2={xOf(a.t)} y1={0} y2={STRIP_H} className={'md-aline md-aline-' + a.kind} />)}
                      {isNibp ? nibpIn.map(n => (
                        <g key={n.t} className="md-nibp">
                          {n.S != null && n.D != null && <line x1={xOf(n.t)} x2={xOf(n.t)} y1={yRaw(n.S)} y2={yRaw(n.D)} />}
                          {n.S != null && <path d={`M${xOf(n.t) - 4},${yRaw(n.S)}h8`} className={n.flags.S ? 'md-alarmval' : ''} />}
                          {n.D != null && <path d={`M${xOf(n.t) - 4},${yRaw(n.D)}h8`} className={n.flags.D ? 'md-alarmval' : ''} />}
                          {n.M != null && <circle cx={xOf(n.t)} cy={yRaw(n.M)} r={2.5} className={n.flags.M ? 'md-alarmval' : ''} />}
                        </g>
                      )) : <path d={linePath(data.times, vals, stepOf, i0, i1, xOf, yRaw, width)} className="md-line" />}
                      {drag && <rect x={Math.min(xOf(drag.t0), xOf(drag.t1))} width={Math.abs(xOf(drag.t1) - xOf(drag.t0))} y={0} height={STRIP_H} className="md-drag" />}
                      {cursor != null && cursor >= from && cursor <= to && <line x1={xOf(cursor)} x2={xOf(cursor)} y1={0} y2={STRIP_H} className="md-cursor-set" />}
                      {hoverT != null && !drag && <line x1={xOf(hoverT)} x2={xOf(hoverT)} y1={0} y2={STRIP_H} className="md-cursor" />}
                    </svg>
                  </div>
                </div>
              )
            })}
            <div className="md-strip md-axis">
              <div className="md-strip-l md-fine">{hoverT != null ? fmtTime(hoverIdx >= 0 ? data.times[hoverIdx] : hoverT, true) : cursorIdx >= 0 ? fmtTime(data.times[cursorIdx]) : fmtDate(from)}</div>
              <div className="md-strip-p">
                <svg width={width} height={30}>
                  {ticks.map((t, k) => {
                    const newDay = k === 0 || fmtDate(t) !== fmtDate(ticks[k - 1])
                    return <g key={t}><line x1={xOf(t)} x2={xOf(t)} y1={0} y2={5} className="md-grid" /><text x={xOf(t)} y={16} className="md-xtick">{fmtClock(t, showSecs)}</text>{newDay && <text x={xOf(t)} y={28} className="md-xtick md-xday">{fmtDate(t)}</text>}</g>
                  })}
                </svg>
              </div>
            </div>
            <p className="md-fine md-noprint">Click a chart to put the cursor there (the « ‹ › » buttons move it one or five readings, and the Trend table follows it). Drag across a chart to zoom to that stretch. Click a chart’s name to set its scale. Times are the monitor’s clock, as it recorded them.</p>
          </div>
        )}
      </section>
      {ordering && <OrderDialog items={items.filter(i => i.has || sel.has(i.key))} order={setup.order} onSave={(order) => setSetup({ ...setup, order })} onClose={() => setOrdering(false)} />}
      {pr.preview && (
        <PrintPreview title={pr.opts.what === 'table' ? 'Trend table' : 'Trend graph'} who={who} landscape={pr.opts.what === 'graph'} build={buildPrint} value={pr.opts} onChange={pr.setOpts} onClose={pr.close}
          options={[{ key: 'what', label: 'Print', choices: [['graph', 'Trend graph'], ['table', 'Trend table']] }, { key: 'period', label: 'Period', choices: PERIODS.map(([v, l]) => [v, v === 'shown' ? l : `${l} to ${cursor != null ? 'the cursor' : 'the end of the range'}`]) }]} />
      )}
    </div>
  )
}

/** Mindray's « ‹ › » buttons: move the cursor 5 or 1 readings at the current resolution. */
export function CursorButtons({ cursor, onStep, onClear, disabled }) {
  return (
    <span className="md-btns md-cursorbtns" role="group" aria-label="Cursor">
      <span className="md-field">Cursor</span>
      <Button variant="ghost" size="sm" onClick={() => onStep(-5)} disabled={disabled} aria-label="Back 5 readings" title="Back 5 readings"><ChevronsLeft size={16} /></Button>
      <Button variant="ghost" size="sm" onClick={() => onStep(-1)} disabled={disabled} aria-label="Back 1 reading" title="Back 1 reading"><ChevronLeft size={16} /></Button>
      <span className="md-span md-cursor-t">{cursor != null ? fmtTime(cursor) : 'not set'}</span>
      <Button variant="ghost" size="sm" onClick={() => onStep(1)} disabled={disabled} aria-label="On 1 reading" title="On 1 reading"><ChevronRight size={16} /></Button>
      <Button variant="ghost" size="sm" onClick={() => onStep(5)} disabled={disabled} aria-label="On 5 readings" title="On 5 readings"><ChevronsRight size={16} /></Button>
      {cursor != null && <Button variant="ghost" size="sm" onClick={onClear}>Clear</Button>}
    </span>
  )
}

/** Mindray's "Set up parameter order": move a parameter up or down; Default puts them back in module order. */
function OrderDialog({ items, order, onSave, onClose }) {
  const [list, setList] = useState(() => inOrder(items, order).map(i => i.key))
  const [pick, setPick] = useState(list[0] || null)
  const byKey = new Map(items.map(i => [i.key, i]))
  const move = (d) => setList(l => { const i = l.indexOf(pick), j = i + d; if (i < 0 || j < 0 || j >= l.length) return l; const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n })
  return (
    <Dialog title="Parameter order" description="The order of the charts and of the trend table’s columns. Kept in this browser." onClose={onClose} width={420}>
      <div className="md-order">
        <ul className="md-order-list" role="listbox" aria-label="Parameters">
          {list.map(k => (
            <li key={k} role="option" aria-selected={pick === k} tabIndex={0} className={pick === k ? 'on' : ''} onClick={() => setPick(k)}
              onKeyDown={e => { if (e.key === 'ArrowUp' && e.altKey) { e.preventDefault(); move(-1) } else if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); move(1) } else if (e.key === 'Enter' || e.key === ' ') setPick(k) }}>
              {byKey.get(k)?.label}{byKey.get(k)?.inferred ? '*' : ''}
            </li>
          ))}
        </ul>
        <div className="md-order-b">
          <Button variant="secondary" size="sm" iconLeft={<ArrowUp size={15} />} onClick={() => move(-1)} disabled={!pick || list.indexOf(pick) <= 0}>Move up</Button>
          <Button variant="secondary" size="sm" iconLeft={<ArrowDown size={15} />} onClick={() => move(1)} disabled={!pick || list.indexOf(pick) >= list.length - 1}>Move down</Button>
          <Button variant="ghost" size="sm" onClick={() => setList(items.map(i => i.key))}>Default</Button>
        </div>
      </div>
      <div className="dialog-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={() => { onSave(list.join() === items.map(i => i.key).join() ? [] : list); onClose() }}>OK</Button>
      </div>
    </Dialog>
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
