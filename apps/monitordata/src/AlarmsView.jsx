/* Alarm review, as Mindray's Alarm Review: the alarms and arrhythmia events it lists (events.js listedByMindray; the
   hub can show the others), filtered by type (ECG, RESP, NIBP…, ARR Analysis) and level (HIGH, MED, LOW) with tick
   boxes, in its order to start (parameter alarms newest first, then arrhythmia events newest first) and sorted by any
   column, HIGH in red and MED in yellow, "n/N" for where you are. The chosen one shows its waveform clip, 5 s before
   to 3 s after as Mindray draws it or the whole clip, and its reading panel: the monitor's parameters in Mindray's
   order, "---" where nothing was saved, alarming ones in red. Rename gives an arrhythmia event a name; Delete takes
   an event off the list (both saved with the patient's details, patient.js; the export is not changed). The list and
   each event print, preview and save. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, LineChart, PencilLine, Trash2, Undo2 } from 'lucide-react'
import { Button, Dialog, useConfirm } from '../../../shared/ui/index.jsx'
import { ARR_NAMES, eventSnapshot, eventWaves, levelName, limitOf, priorityOf, typeOf } from './umec/events.js'
import { PARAMS } from './umec/labels.js'
import { MINDRAY_WINDOW, commonSpan, cutWave, wavePath } from './waveclip.js'
import { NO_FILL, download, fmtTime, fmtVal, niceTicks } from './format.js'
import { isCustomer, useEdition } from './edition.js'
import { converter, useSetup } from './setup.js'
import { PRINT_COLOURS, esc, htmlTable, outName, printDoc, printHtml, saveTable, waveSvg } from './printdoc.js'
import { PrintButtons, PrintPreview, SaveAsMenu, usePrint } from './Output.jsx'

/** The event's message as Mindray shows it (or the name given with Rename). */
export const originalTitle = (e) => e.kind === 'alarm' ? (e.text || `Alarm (code ${e.code})`) : (ARR_NAMES[e.code] || `Arrhythmia (code ${e.code})`)
export const eventTitle = (e, names) => (names && names[keyOf(e)]) || originalTitle(e)
export const keyOf = (e) => `${e.kind}:${e.seq}:${e.t}`
/** The colour class for a channel, by its label ("II", "Pleth", "Resp", "CO2", pressures). */
export const waveColour = (label) => /pleth|spo2/i.test(label) ? 'spo2' : /resp/i.test(label) ? 'resp' : /co2/i.test(label) ? 'co2' : /art|pa|cvp|ibp|icp/i.test(label) ? 'temp' : 'ecg'

const TYPE_ORDER = ['ECG', 'SpO2', 'RESP', 'NIBP', 'TEMP', 'CO2', 'ARR Analysis', 'Other']
const LEVEL_ORDER = ['HIGH', 'MED', 'LOW', '?']
const levelKey = (e) => priorityOf(e) || '?'
/** Mindray's reading panel: these parameters in this order (for the modules the monitor has), "---" for no value. The
    temperature slot holds whichever temperatures the event saved (T1 for one test patient, T2 for a test animal whose
    T1 was off, 21-Dec-2026), or "T1 ---" when it saved none. */
const PANEL = ['HR', 'PVCs', 'RR', 'SpO2', 'PR', 'TEMP', 'NIBP-S', 'NIBP-M', 'NIBP-D', 'CO2', 'INS', 'AwRR']
const TEMPS = ['T1', 'T2', 'TD']
const inPanel = (key) => PANEL.includes(key) || TEMPS.includes(key)
/** Mindray's order: parameter alarms newest first, then arrhythmia events newest first (its Alarm Review, 21-Dec-2026). */
const mindrayOrder = (a, b) => (a.kind === b.kind ? 0 : a.kind === 'alarm' ? -1 : 1) || b.t - a.t || b.seq - a.seq
const secLabel = (s) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(Math.round(s * 10) / 10)} s`
const PRINT_COUNTS = [['40', 'The first 40'], ['120', 'The first 120'], ['200', 'The first 200'], ['400', 'The first 400'], ['600', 'The first 600'], ['all', 'All']]

/** The Description column: the limit crossed (`limitText`: in the units chosen in Setup, '' if not known), or the name an arrhythmia had before Rename. */
function describe(e, names, limitText) {
  const parts = []
  if (names?.[keyOf(e)]) parts.push(`Renamed; was ${originalTitle(e)}`)
  const lim = e.direction ? limitText(e) : ''
  if (lim) parts.push(`${e.direction === 'high' ? 'High' : 'Low'} limit ${lim}`)
  return parts.join('. ')
}

export default function AlarmsView({ x, who, picked, setPicked, onShowInTrends, ed, unlisted = null }) {
  const { setup } = useSetup()
  const customer = isCustomer(useEdition())
  const [types, setTypes] = useState(null) // null = all
  const [levels, setLevels] = useState(null)
  const [sort, setSort] = useState({ col: 'mindray', dir: 1 })
  const [span, setSpan] = useState('mindray') // the clip window: Mindray's 5 s before to 3 s after, or the whole clip
  const [showDeleted, setShowDeleted] = useState(false)
  const [grid, setGrid] = useState(true)
  const [renaming, setRenaming] = useState(null)
  const [confirmDialog, confirm] = useConfirm()
  const listPr = usePrint({ count: 'all' })
  const evPr = usePrint({})

  const all = useMemo(() => [...x.alarms, ...x.arr], [x])
  const limitText = (e) => { const l = limitOf(e, x.mods); if (!l) return ''; const c = converter(l.unit, l.group, setup, l.digits); return `${fmtVal(c.f(l.value), c.digits)} ${c.unit}`.trim() }
  const typeList = TYPE_ORDER.filter(t => all.some(e => typeOf(e) === t))
  const levelList = LEVEL_ORDER.filter(l => l !== '?' || all.some(e => levelKey(e) === '?'))
  const hidden = ed.hidden
  const deletedCount = all.filter(e => hidden.has(keyOf(e))).length
  const list = useMemo(() => {
    const out = all.filter(e => (!types || types.has(typeOf(e))) && (!levels || levels.has(levelKey(e))) && (showDeleted || !hidden.has(keyOf(e))))
    const by = {
      mindray: mindrayOrder,
      time: (a, b) => a.t - b.t || a.seq - b.seq,
      msg: (a, b) => eventTitle(a, ed.names).localeCompare(eventTitle(b, ed.names)) || a.t - b.t,
      level: (a, b) => LEVEL_ORDER.indexOf(levelKey(b)) - LEVEL_ORDER.indexOf(levelKey(a)) || a.t - b.t,
      desc: (a, b) => describe(a, ed.names, limitText).localeCompare(describe(b, ed.names, limitText)) || a.t - b.t,
    }[sort.col]
    return out.sort((a, b) => sort.dir * by(a, b))
  }, [all, types, levels, showDeleted, hidden, sort, ed.names, setup]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = list.find(e => keyOf(e) === picked) || list[0] || null
  const listRef = useRef(null)
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [picked])

  const detail = useMemo(() => {
    if (!cur) return null
    const b = cur.kind === 'alarm' ? x.bytes.alarm : x.bytes.arr
    const snap = eventSnapshot(b, cur, x.mods)
    return { snap, waves: eventWaves(b, cur, snap.end) }
  }, [cur, x])
  const win = detail ? (span === 'mindray' ? MINDRAY_WINDOW : commonSpan(detail.waves)) : MINDRAY_WINDOW
  const shownWaves = detail ? detail.waves.map(w => cutWave(w, win.w0, win.w1)).filter(w => w.samples.length) : []
  const nibpConv = converter('mmHg', 'NIBP', setup, 0)
  const reading = (v) => { const c = converter(v.unit, v.group, setup, v.digits); return { label: v.label, text: `${fmtVal(c.f(v.value), c.digits)} ${c.unit}`.trim(), flag: !!v.flag, inferred: v.inferred } }
  const modTypes = useMemo(() => new Set(x.mods.map(m => m.type)), [x])
  /** The reading panel: Mindray's parameters first ("---" where the event saved none), then any other value saved. */
  const readings = (e, d) => {
    const vals = d ? d.snap.values.filter(v => !(customer && v.inferred)) : []
    const nibp = e.nibp.some(v => v != null)
    const out = []
    for (const key of PANEL) {
      if (key === 'TEMP') {
        const saved = vals.filter(v => TEMPS.includes(v.key)).sort((a, b) => TEMPS.indexOf(a.key) - TEMPS.indexOf(b.key))
        const t1 = PARAMS.find(q => q.key === 'T1')
        if (saved.length) out.push(...saved.map(reading))
        else if (t1 && modTypes.has(t1.type)) out.push({ label: t1.label, text: '---', flag: false })
        continue
      }
      const p = PARAMS.find(q => q.key === key)
      if (!p || !(modTypes.has(p.type) || (p.nibp && nibp))) continue
      if (p.nibp) {
        const k = ['NIBP-S', 'NIBP-M', 'NIBP-D'].indexOf(key)
        out.push(nibp && e.nibp[k] != null ? { label: p.label, text: `${fmtVal(nibpConv.f(e.nibp[k]), nibpConv.digits)} ${nibpConv.unit}`, flag: !!e.nibpFlags[k] } : { label: p.label, text: '---', flag: false })
        continue
      }
      const v = vals.find(q => q.key === key)
      out.push(v ? reading(v) : { label: p.label, text: '---', flag: false })
    }
    return [...out, ...vals.filter(v => !inPanel(v.key)).map(reading)]
  }

  const head = ['Time', 'Message', 'Level', 'Description']
  const line = (e) => [fmtTime(e.t), eventTitle(e, ed.names), levelName(e), describe(e, ed.names, limitText)]
  const listPage = (o) => {
    const rows = o.count === 'all' ? list : list.slice(0, Number(o.count))
    return printDoc({
      title: 'Alarm list', who, setup,
      sub: `${rows.length} of ${list.length} shown${types || levels ? ' (filtered)' : ''}`,
      body: htmlTable(head, rows.map(line), { cell: (r) => (priorityOf(rows[r]) ? { cls: 'lv-' + priorityOf(rows[r]) } : null) }),
    })
  }
  const saveList = (format) => saveTable(format, { who, what: 'alarms', rows: [['Time (monitor clock)', 'Type', 'Message', 'Level', 'Description'], ...list.map(e => [fmtTime(e.t), typeOf(e), eventTitle(e, ed.names), levelName(e), describe(e, ed.names, limitText)])], html: () => listPage({ count: 'all' }) })
  const eventPage = () => {
    if (!cur) return printDoc({ title: 'Alarm event', who, setup, body: '<p>No event chosen.</p>' })
    const colour = (label) => setup.colours[waveColour(label)] || PRINT_COLOURS[waveColour(label)]
    const waves = shownWaves.length ? shownWaves.map(w => waveSvg({ ...w, w0: win.w0, w1: win.w1, colour: colour(w.label), grid })).join('') + `<p class="fine">${esc(`${secLabel(win.w0)} to ${secLabel(win.w1)} from the event (the dashed line).`)}</p>` : '<p>No waveforms were saved with this event.</p>'
    const rs = readings(cur, detail)
    const snap = rs.length ? `<div class="snap">${rs.map(r => `<span${r.flag ? ' class="alarm"' : ''}><b>${esc(r.label)}</b> ${esc(r.text)}</span>`).join('')}</div>` : '<p>No readings were saved with this event.</p>'
    return printDoc({
      title: 'Alarm event', who, setup, landscape: true,
      sub: `${fmtTime(cur.t)} · ${levelName(cur)}`,
      body: `<h2><span class="lv-${levelKey(cur)}" style="padding:1px 6px">${esc(levelName(cur))}</span> ${esc(eventTitle(cur, ed.names))}</h2>${describe(cur, ed.names, limitText) ? `<p>${esc(describe(cur, ed.names, limitText))}</p>` : ''}${waves}<h2>Readings at that moment</h2>${snap}<p class="fine">Red: alarming. Waveforms: the clip the monitor saved with the event; the dashed line is the moment of the alarm.</p>`,
    })
  }
  const move = (d) => { if (!cur) return; const i = list.indexOf(cur); const n = list[i + d]; if (n) setPicked(keyOf(n)) }
  const del = async () => {
    if (!cur) return
    if (!(await confirm({ title: 'Delete this alarm from the list?', message: `${fmtTime(cur.t)} ${eventTitle(cur, ed.names)}. It is taken off the alarm list, the charts and the waveforms, and that is saved with the patient’s details. The monitor’s export isn’t changed, so it can be brought back with “Show deleted”.`, confirmLabel: 'Delete', danger: true }))) return
    const i = list.indexOf(cur)
    ed.hide(keyOf(cur))
    const next = list[i + 1] || list[i - 1]
    if (next) setPicked(keyOf(next))
  }
  const sortBy = (col) => setSort(s => ({ col, dir: s.col === col ? -s.dir : col === 'time' ? -1 : 1 }))
  const th = (col, label) => (
    <th aria-sort={sort.col === col ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="md-sort" onClick={() => sortBy(col)}>{label}{sort.col === col ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button>
    </th>
  )

  if (!all.length) return <p className="md-empty">No alarms or arrhythmia events in this export.</p>
  const curDeleted = cur && hidden.has(keyOf(cur))

  return (
    <div className="md-alarms">
      <aside className="md-alist">
        <div className="md-bar md-noprint">
          <CheckMenu label="Alarm type" allLabel="ALL TYPES" options={typeList.map(t => [t, t])} value={types} onChange={setTypes} />
          <CheckMenu label="Alarm level" allLabel="ALL" options={levelList.map(l => [l, l === '?' ? 'Not yet named' : l])} value={levels} onChange={setLevels} />
        </div>
        <div className="md-table-wrap" ref={listRef} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } }}>
          <table className="md-table md-alarmtable">
            <thead><tr>{th('time', 'Time')}{th('msg', 'Message')}{th('level', 'Level')}{th('desc', 'Description')}</tr></thead>
            <tbody>
              {list.map(e => (
                <tr key={keyOf(e)} aria-selected={cur === e} className={'md-row-' + levelKey(e) + (cur === e ? ' on' : '') + (hidden.has(keyOf(e)) ? ' md-gone' : '')} tabIndex={0} onClick={() => setPicked(keyOf(e))} onKeyDown={ev => ev.key === 'Enter' && setPicked(keyOf(e))}>
                  <td>{fmtTime(e.t)}</td><td>{eventTitle(e, ed.names)}</td><td className="md-lv">{levelName(e)}</td><td>{describe(e, ed.names, limitText)}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={4} className="md-fine">No alarm matches the type and level chosen.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="md-bar md-noprint">
          <span className="md-acount" title="This alarm's place in the list">{cur ? `${list.indexOf(cur) + 1}/${list.length}` : `0/${list.length}`}</span>
          {sort.col !== 'mindray' && <button type="button" className="md-linkbtn" onClick={() => setSort({ col: 'mindray', dir: 1 })} title="Parameter alarms newest first, then arrhythmia events newest first">Mindray’s order</button>}
          {deletedCount > 0 && <label className="md-tree-opt"><input type="checkbox" checked={showDeleted} onChange={e => setShowDeleted(e.target.checked)} /> Show deleted ({deletedCount})</label>}
          {unlisted && unlisted.count > 0 && <label className="md-tree-opt" title="Arrhythmia events whose priority Mindray’s Alarm Review doesn’t know, so it leaves them out (codes 22 and 23 so far). Never shown on the customer page."><input type="checkbox" checked={unlisted.on} onChange={e => unlisted.set(e.target.checked)} /> Show events Mindray’s software doesn’t list ({unlisted.count})</label>}
        </div>
        <div className="md-bar md-noprint md-abtns">
          <Button variant="ghost" size="sm" iconLeft={<PencilLine size={15} />} onClick={() => setRenaming(cur)} disabled={!cur || cur.kind !== 'arr'} title="Give this arrhythmia event a name (arrhythmia events only, as in Mindray’s software)">Rename</Button>
          {curDeleted
            ? <Button variant="ghost" size="sm" iconLeft={<Undo2 size={15} />} onClick={() => ed.restore(keyOf(cur))}>Restore</Button>
            : <Button variant="ghost" size="sm" iconLeft={<Trash2 size={15} />} onClick={del} disabled={!cur}>Delete</Button>}
          <SaveAsMenu onSave={saveList} disabled={!list.length} label="Save list as" />
          <PrintButtons onPrint={() => printHtml(listPage(listPr.opts))} onPreview={listPr.open} disabled={!list.length} label="Print list" />
        </div>
        {x.arr.some(e => !ARR_NAMES[e.code]) && <p className="md-fine">{customer ? 'An arrhythmia event without a name here shows the monitor’s event code. Rename gives it one.' : 'Arrhythmia events not matched to Mindray’s screen yet show their code (ASYSTOLE and VFIB/VTAC are matched). Rename gives one a name for this patient.'}</p>}
      </aside>

      {cur && detail && (
        <section className="md-adetail">
          <div className="md-bar md-noprint">
            <h3 className="md-ahead"><span className={'md-lv md-lv-' + levelKey(cur)}>{levelName(cur)}</span> {eventTitle(cur, ed.names)}</h3>
            <span className="md-fine">{fmtTime(cur.t)}{describe(cur, ed.names, limitText) ? ` · ${describe(cur, ed.names, limitText)}` : ''}{curDeleted ? ' · deleted' : ''}</span>
            <span className="md-spacer" />
            {detail.waves.length > 0 && (
              <label className="md-field">Show
                <select value={span} onChange={e => setSpan(e.target.value)} title="Mindray’s Alarm Review shows 5 seconds before the event to 3 seconds after; the monitor saves more">
                  <option value="mindray">−5 s to +3 s (as Mindray)</option>
                  <option value="clip">Whole clip ({secLabel(commonSpan(detail.waves).w0)} to {secLabel(commonSpan(detail.waves).w1)})</option>
                </select>
              </label>
            )}
            <label className="md-tree-opt"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} /> Grid</label>
            <Button variant="ghost" size="sm" iconLeft={<LineChart size={15} />} onClick={() => onShowInTrends(cur.t)}>Show in trends</Button>
            <Button variant="ghost" size="sm" iconLeft={<Download size={15} />} onClick={() => download(outName(who, `alarm ${fmtTime(cur.t).replace(/:/g, '.')}`, 'html'), eventPage(), 'text/html', false)}>Save as</Button>
            <PrintButtons onPrint={() => printHtml(eventPage())} onPreview={evPr.open} />
          </div>
          {shownWaves.length ? shownWaves.map((w, k) => <Wave key={k} w={w} w0={win.w0} w1={win.w1} grid={grid} />) : <p className="md-empty">No waveforms were saved with this event.</p>}
          <div className="md-snap">
            {readings(cur, detail).map(r => <span key={r.label} className={r.flag ? 'md-alarmval' : 'md-okval'} title={r.inferred ? 'Name inferred from the monitor’s structure' : undefined}><b>{r.label}{r.inferred ? '*' : ''}</b> {r.text}</span>)}
            {!readings(cur, detail).length && <span className="md-fine">No readings were saved with this event.</span>}
          </div>
          <p className="md-fine">Red: alarming at that moment; ---: no value saved with the event. Waveforms: the clip the monitor saved with the event, {secLabel(win.w0)} to {secLabel(win.w1)}; the dashed line is the moment of the alarm.</p>
        </section>
      )}
      {renaming && <RenameDialog e={renaming} name={ed.names[keyOf(renaming)] || ''} onSave={(n) => ed.rename(keyOf(renaming), n)} onClose={() => setRenaming(null)} />}
      {listPr.preview && <PrintPreview title="Alarm list" who={who} build={listPage} value={listPr.opts} onChange={listPr.setOpts} onClose={listPr.close} options={[{ key: 'count', label: 'Print', choices: PRINT_COUNTS }]} />}
      {evPr.preview && <PrintPreview title="Alarm event" who={who} landscape build={eventPage} value={evPr.opts} onChange={evPr.setOpts} onClose={evPr.close} />}
      {confirmDialog}
    </div>
  )
}

/** A drop-down of tick boxes with an "all" box at the top, as Mindray's Alarm Type and Alarm Level selects. `value`: a Set, or null for all. */
function CheckMenu({ label, allLabel, options, value, onChange }) {
  const keys = options.map(([k]) => k)
  const on = (k) => !value || value.has(k)
  const allOn = !value || keys.every(k => value.has(k))
  const toggle = (k) => {
    const s = new Set(value || keys)
    s.has(k) ? s.delete(k) : s.add(k)
    onChange(keys.every(x => s.has(x)) ? null : s)
  }
  const text = allOn ? allLabel : (options.filter(([k]) => on(k)).map(([, l]) => l).join(', ') || 'None')
  return (
    <span className="md-field md-checkmenu">{label}
      <MenuLike text={text}>
        <label className="md-check"><input type="checkbox" checked={allOn} onChange={() => onChange(allOn ? new Set() : null)} /> {allLabel}</label>
        {options.map(([k, l]) => <label key={k} className="md-check"><input type="checkbox" checked={on(k)} onChange={() => toggle(k)} /> {l}</label>)}
      </MenuLike>
    </span>
  )
}

function MenuLike({ text, children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <span className="md-menu" ref={ref}>
      <button type="button" className="md-select" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="true">{text}</button>
      {open && <span className="md-menu-list md-menu-checks">{children}</span>}
    </span>
  )
}

function RenameDialog({ e, name, onSave, onClose }) {
  const [v, setV] = useState(name)
  return (
    <Dialog title="Rename this arrhythmia event" description={`${fmtTime(e.t)} · as the monitor saved it: ${originalTitle(e)}. Saved with the patient’s details; leave it empty to go back to the monitor’s name.`} onClose={onClose} width={460}>
      <label className="md-setup-row">Name <input type="text" {...NO_FILL} value={v} maxLength={120} onChange={ev => setV(ev.target.value)} onKeyDown={ev => { if (ev.key === 'Enter') { onSave(v.trim()); onClose() } }} /></label>
      <div className="dialog-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={() => { onSave(v.trim()); onClose() }}>Save name</Button>
      </div>
    </Dialog>
  )
}

const WAVE_H = 110
function Wave({ w, w0, w1, grid }) {
  const ref = useRef(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(160, Math.floor(e.contentRect.width))))
    ro.observe(ref.current); return () => ro.disconnect()
  }, [])
  // the strip spans the window chosen (all channels alike); `w` holds just the samples inside it
  const t0 = w0, t1 = w1
  const xOf = (s) => ((s - t0) / (t1 - t0)) * width
  let mn = Infinity, mx = -Infinity
  for (const v of w.samples) { if (v < mn) mn = v; if (v > mx) mx = v }
  if (mx - mn < 1) { mn -= 1; mx += 1 }
  const pad = (mx - mn) * 0.08
  const yOf = (v) => WAVE_H - 4 - ((v - (mn - pad)) / (mx - mn + 2 * pad)) * (WAVE_H - 8)
  const d = wavePath(w, t0, t1, width, yOf)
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
        {secs.filter(s => s % 2 === 0 || width > 700 || t1 - t0 <= 10).map(s => {
          // the first and last second sit on the edges, as on Mindray's screen
          const x = xOf(s), edge = x < 12 ? 'start' : x > width - 12 ? 'end' : null
          return <text key={s} x={edge === 'start' ? 1 : edge === 'end' ? width - 1 : x} y={WAVE_H + 13} className="md-xtick" style={edge ? { textAnchor: edge } : undefined}>{s > 0 ? '+' : ''}{s}s</text>
        })}
      </svg>
    </div>
  )
}
