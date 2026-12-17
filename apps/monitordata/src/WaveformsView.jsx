/* Waveforms: the waveform clip saved with each alarm and arrhythmia event, as a viewer.
   The Alarms tab shows a clip at a fixed size; this one lets you work with it: pick which channels
   to show, a time window (the whole clip, then 8, 4, 2 or 1 second) you can slide along, an
   amplitude zoom, a cursor that reads every channel at one moment, and two clicks to measure the
   time between two points (an R-R interval shown as a rate). Print, or save the clip as CSV.

   These are only the channels the monitor saved with the event (what was on its screen then), about
   8 seconds either side. Samples are in the monitor's own units; no scale or unit is applied. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { eventSnapshot, eventWaves, levelName } from './umec/events.js'
import { eventTitle, keyOf, waveColour } from './AlarmsView.jsx'
import { csv, download, fileName, fmtTime } from './format.js'
import { clipExtent, measure, rangeOf, windowOf, yRange } from './waveclip.js'
import { useSetup } from './setup.js'
import { PRINT_COLOURS, esc, printDoc, printHtml, waveSvg } from './printdoc.js'
import { PrintButtons, PrintPreview, usePrint } from './Output.jsx'

const STRIP_H = 118
const SPANS = [0, 8, 4, 2, 1] // 0 = the whole clip
const ZOOMS = [['clip', 'Fit clip'], ['window', 'Fit window'], ['2', 'Zoom ×2'], ['4', 'Zoom ×4']]

const secLabel = (t) => `${t > 0 ? '+' : ''}${+t.toFixed(2)}s`

export default function WaveformsView({ x, who, picked, setPicked, names }) {
  const { setup } = useSetup()
  const pr = usePrint({})
  const [type, setType] = useState('all')
  const [hidden, setHidden] = useState(() => new Set())
  const [span, setSpan] = useState(0)
  const [from, setFrom] = useState(0)
  const [zoom, setZoom] = useState('clip')
  const [grid, setGrid] = useState(true)
  const [hover, setHover] = useState(null)
  const [marks, setMarks] = useState([])
  const all = useMemo(() => [...x.alarms, ...x.arr].sort((a, b) => a.t - b.t), [x])
  const list = all.filter(e => type === 'all' || e.kind === type)
  const cur = list.find(e => keyOf(e) === picked) || list[0] || null
  const listRef = useRef(null)
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [picked])

  const detail = useMemo(() => {
    if (!cur) return null
    const b = cur.kind === 'alarm' ? x.bytes.alarm : x.bytes.arr
    const snap = eventSnapshot(b, cur, x.mods)
    return { waves: eventWaves(b, cur, snap.end) }
  }, [cur, x])
  const waves = detail ? detail.waves : []
  const ext = useMemo(() => clipExtent(waves), [waves])
  const { w0, w1 } = windowOf(ext, span, from)
  const shown = waves.filter(w => !hidden.has(w.label))

  // a different event: back to the whole clip, nothing measured
  useEffect(() => { setSpan(0); setFrom(0); setMarks([]); setHover(null) }, [cur && keyOf(cur)])

  const chooseSpan = (s) => { setSpan(s); setFrom(s ? -s / 2 : 0); setMarks([]) }
  const pan = (d) => setFrom(f => windowOf(ext, span, (span ? w0 : f) + d).w0)
  const toggle = (label) => setHidden(h => { const n = new Set(h); n.has(label) ? n.delete(label) : n.add(label); return n })
  const move = (d) => { if (!cur) return; const n = list[list.indexOf(cur) + d]; if (n) setPicked(keyOf(n)) }

  // one width for every strip, so a time lines up down the page
  const stage = useRef(null)
  const [width, setWidth] = useState(700)
  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.floor(e.contentRect.width))))
    ro.observe(stage.current); return () => ro.disconnect()
  }, [cur, waves.length])
  const timeAt = (clientX) => {
    const r = stage.current.getBoundingClientRect()
    return w0 + Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * (w1 - w0)
  }
  const onMove = (e) => setHover(timeAt(e.clientX))
  const onClick = (e) => { const t = timeAt(e.clientX); setMarks(m => m.length >= 2 ? [t] : [...m, t].sort((a, b) => a - b)) }

  const exportCsv = () => {
    const rows = [['Channel', 'Samples per second', 'Seconds from the event', 'Value (monitor units)']]
    for (const w of shown) w.samples.forEach((v, k) => rows.push([w.label, w.rate, +(w.start + k / w.rate).toFixed(4), v]))
    download(fileName(who, `waveforms ${fmtTime(cur.t).replace(/[:]/g, '.')}`), csv(rows))
  }

  /** The channels shown, over the window shown, as a printed page. */
  const page = () => {
    const cut = (w) => { const a = Math.max(0, Math.floor((w0 - w.start) * w.rate)), z = Math.min(w.samples.length, Math.ceil((w1 - w.start) * w.rate)); return { ...w, samples: w.samples.subarray(a, z), start: w.start + a / w.rate } }
    const svgs = shown.map(w => waveSvg({ ...cut(w), colour: setup.colours[waveColour(w.label)] || PRINT_COLOURS[waveColour(w.label)], grid })).join('')
    return printDoc({ title: 'Waveforms', who, setup, landscape: true, sub: `${eventTitle(cur, names)} · ${fmtTime(cur.t)} · ${levelName(cur)}`, body: `${svgs || '<p>No channel chosen.</p>'}<p class="fine">${esc(`${secLabel(w0)} to ${secLabel(w1)} from the event (the dashed line). The clip the monitor saved with the event; values in the monitor's own units.`)}</p>` })
  }

  if (!all.length) return <p className="md-empty">No alarms or arrhythmia events in this export, so there are no saved waveform clips.</p>

  const m = measure(marks)
  const xOf = (t) => ((t - w0) / (w1 - w0)) * width
  const spanNow = w1 - w0
  const step = spanNow <= 2 ? 0.25 : spanNow <= 4 ? 0.5 : spanNow <= 9 ? 1 : 2
  const ticks = []; for (let t = Math.ceil(w0 / step) * step; t <= w1 + 1e-9; t += step) ticks.push(+t.toFixed(3))
  const minor = []; if (spanNow <= 4) for (let t = Math.ceil(w0 / (step / 5)) * (step / 5); t <= w1 + 1e-9; t += step / 5) minor.push(+t.toFixed(3))

  return (
    <div className="md-alarms" onKeyDown={e => { if (e.target.closest('.md-wf-list')) return; if (e.key === 'ArrowLeft') { e.preventDefault(); pan(-spanNow / 4) } if (e.key === 'ArrowRight') { e.preventDefault(); pan(spanNow / 4) } }}>
      <aside className="md-alist md-wf-list">
        <div className="md-bar md-noprint">
          <label className="md-field">Type
            <select value={type} onChange={e => setType(e.target.value)}>
              <option value="all">All types</option>
              <option value="alarm">Parameter alarms ({x.alarms.length})</option>
              <option value="arr">Arrhythmia ({x.arr.length})</option>
            </select>
          </label>
        </div>
        <div className="md-table-wrap" ref={listRef} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } }}>
          <table className="md-table">
            <thead><tr><th>Time</th><th>Message</th><th>Priority</th></tr></thead>
            <tbody>
              {list.map(e => (
                <tr key={keyOf(e)} aria-selected={cur === e} className={cur === e ? 'on' : ''} tabIndex={0} onClick={() => setPicked(keyOf(e))} onKeyDown={ev => ev.key === 'Enter' && setPicked(keyOf(e))}>
                  <td>{fmtTime(e.t)}</td><td>{eventTitle(e, names)}</td><td>{levelName(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="md-fine">{list.length} of {all.length} events. Each holds the waveforms the monitor saved with it.</p>
      </aside>

      {cur && (
        <section className="md-adetail md-wf">
          <div className="md-bar md-noprint">
            <h3 className="md-ahead">{eventTitle(cur, names)}</h3>
            <span className="md-fine">{fmtTime(cur.t)} · {levelName(cur)}</span>
            <span className="md-spacer" />
            <Button variant="ghost" size="sm" iconLeft={<Download size={15} />} onClick={exportCsv} disabled={!shown.length}>Save as CSV</Button>
            <PrintButtons onPrint={() => printHtml(page())} onPreview={pr.open} disabled={!shown.length} />
          </div>

          {!waves.length ? <p className="md-empty">No waveforms were saved with this event.</p> : (
            <>
              <div className="md-bar md-noprint md-wf-tools">
                <span className="md-wf-chans" role="group" aria-label="Channels">
                  {waves.map(w => (
                    <label key={w.label} className={'md-tree-opt md-c-' + waveColour(w.label)}>
                      <input type="checkbox" checked={!hidden.has(w.label)} onChange={() => toggle(w.label)} /> <span className="md-wf-chip">{w.label}</span> <i className="md-fine">{w.rate}/s</i>
                    </label>
                  ))}
                </span>
                <span className="md-spacer" />
                <span className="md-wf-spans" role="group" aria-label="Time window">
                  {SPANS.map(s => <button key={s} type="button" className={'md-wf-btn' + (span === s ? ' on' : '')} aria-pressed={span === s} onClick={() => chooseSpan(s)}>{s ? `${s} s` : 'All'}</button>)}
                </span>
                <label className="md-field md-wf-zoom">Amplitude
                  <select value={zoom} onChange={e => setZoom(e.target.value)}>{ZOOMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                </label>
                <label className="md-tree-opt"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} /> Grid</label>
              </div>

              {span > 0 && span < ext.hi - ext.lo && (
                <div className="md-bar md-noprint md-wf-pan">
                  <Button variant="ghost" size="sm" onClick={() => pan(-span / 2)} aria-label="Earlier">‹</Button>
                  <input type="range" aria-label="Position in the clip" min={ext.lo} max={ext.hi - span} step={0.05} value={w0} onChange={e => setFrom(+e.target.value)} />
                  <Button variant="ghost" size="sm" onClick={() => pan(span / 2)} aria-label="Later">›</Button>
                  <span className="md-fine">{secLabel(w0)} to {secLabel(w1)}</span>
                </div>
              )}

              <div className="md-wf-readout md-noprint" aria-live="polite">
                {m ? <><b>{m.ms} ms</b> between the two marks, which is <b>{m.perMin} per minute</b>. Click again to start a new measure.</>
                  : marks.length === 1 ? <>One mark placed: click a second point to measure the time between them.</>
                    : <>Hover to read every channel at one moment. Click two points to measure the time between them.</>}
              </div>

              <div className="md-wf-stage" ref={stage} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={onClick}>
                {shown.length ? shown.map(w => {
                  const { lo, hi } = yRange(w, zoom, w0, w1)
                  const yOf = (v) => STRIP_H - 4 - ((v - lo) / (hi - lo)) * (STRIP_H - 8)
                  let d = ''
                  const per = (w.rate * spanNow) / width
                  if (per <= 1.5) {
                    const i0 = Math.max(0, Math.floor((w0 - w.start) * w.rate) - 1), i1 = Math.min(w.samples.length, Math.ceil((w1 - w.start) * w.rate) + 1)
                    for (let k = i0; k < i1; k++) d += (d ? 'L' : 'M') + xOf(w.start + k / w.rate).toFixed(1) + ',' + yOf(w.samples[k]).toFixed(1)
                  } else {
                    for (let c = 0; c < width; c++) {
                      const t0 = w0 + (c / width) * spanNow, t1 = w0 + ((c + 1) / width) * spanNow
                      const r = rangeOf(w, t0, t1)
                      if (!r) continue
                      d += (d ? 'L' : 'M') + c + ',' + yOf(r.hi).toFixed(1) + 'L' + c + ',' + yOf(r.lo).toFixed(1)
                    }
                  }
                  let at = null
                  if (hover != null) { const k = Math.round((hover - w.start) * w.rate); if (k >= 0 && k < w.samples.length) at = w.samples[k] }
                  return (
                    <div key={w.label} className={'md-wave md-c-' + waveColour(w.label)}>
                      <span className="md-wave-l">{w.label} <i>{w.rate}/s</i>{at != null && <b className="md-wf-val"> {at}</b>}</span>
                      <svg width={width} height={STRIP_H} role="img" aria-label={`${w.label} waveform`}>
                        {grid && minor.map(t => <line key={'n' + t} x1={xOf(t)} x2={xOf(t)} y1={0} y2={STRIP_H} className="md-grid md-wf-minor" />)}
                        {grid && ticks.map(t => <line key={t} x1={xOf(t)} x2={xOf(t)} y1={0} y2={STRIP_H} className="md-grid" />)}
                        {marks.length === 2 && <rect x={xOf(marks[0])} width={Math.max(0, xOf(marks[1]) - xOf(marks[0]))} y={0} height={STRIP_H} className="md-wf-span" />}
                        {0 >= w0 && 0 <= w1 && <line x1={xOf(0)} x2={xOf(0)} y1={0} y2={STRIP_H} className="md-zero" />}
                        <path d={d} className="md-wline" />
                        {marks.map(t => <line key={'m' + t} x1={xOf(t)} x2={xOf(t)} y1={0} y2={STRIP_H} className="md-wf-mark" />)}
                        {hover != null && <line x1={xOf(hover)} x2={xOf(hover)} y1={0} y2={STRIP_H} className="md-wf-cursor" />}
                      </svg>
                    </div>
                  )
                }) : <p className="md-empty">Every channel is switched off. Tick one above.</p>}
                <svg className="md-wf-axis" width={width} height={20} aria-hidden>
                  {ticks.filter(t => xOf(t) > 14 && xOf(t) < width - 14).map(t => <text key={t} x={xOf(t)} y={13} className="md-xtick">{secLabel(t)}</text>)}
                  {hover != null && <text x={Math.min(Math.max(xOf(hover), 24), width - 24)} y={13} className="md-wf-hovertick">{secLabel(hover)}</text>}
                </svg>
              </div>
              <p className="md-fine md-noprint">Only the channels the monitor saved with this event are here: what was on its screen at the time. Values are in the monitor’s own units. Print and Print preview give the channels and time window shown.</p>
            </>
          )}
        </section>
      )}
      {pr.preview && cur && <PrintPreview title="Waveforms" who={who} landscape build={page} value={pr.opts} onChange={pr.setOpts} onClose={pr.close} />}
    </div>
  )
}
