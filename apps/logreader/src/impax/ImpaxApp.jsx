/* The Log Viewer's PACS / IMPAX block: open Agfa IMPAX logs (impax.log and its older copies) and troubleshoot from
   them. Overview (activity, errors over time, most frequent errors, quiet periods, start / stop, programs), every
   error and event grouped by kind, and every line in one timeline to filter by level, program, kind, text and time.

   IMPAX logs hold patient names, IDs and accession numbers. Everything happens in this tab's memory: nothing is
   uploaded, saved or cached, and closing the tab (or "Close logs") forgets it all. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Lock, ScanLine, X } from 'lucide-react'
import { Alert, Button, Spinner } from '../../../../shared/ui/index.jsx'
import { itemsFromDrop, itemsFromInput } from '../folder.js'
import { fmtTime } from '../lines.js'
import { LogView } from '../LogView.jsx'
import { LEVEL_NAME } from './parse.js'
import { fmtDuration, isStartStop, quietPeriods } from './analyse.js'
import { openImpax } from './load.js'
import { Overview } from './Overview.jsx'
import { KindsTable } from './KindsTable.jsx'

const mb = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'
const fmtN = (n) => n.toLocaleString('en-NZ')
const fmtMs = (t) => Number.isFinite(t) ? fmtTime(t) + '.' + String(new Date(t).getUTCMilliseconds()).padStart(3, '0') : ''
const levelLabel = (lv) => LEVEL_NAME[lv] || lv
const LABELS = { fam: 'Program', thr: 'Thread' }
const START = { kind: 'boot', label: 'Start / stop' }

/** `incoming`: files the Log Viewer's start page sorted out for this reader (LogViewer.jsx), `{ items, label }`. */
export default function ImpaxApp({ incoming = null }) {
  const [s, setS] = useState(null)
  const [tab, setTab] = useState('overview')
  const [only, setOnly] = useState({ prog: '', kind: null }) // the timeline's own filters (program, kind)
  const [jump, setJump] = useState(null)
  const [quietMin, setQuietMin] = useState(5)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const fileRef = useRef(null)
  const dirRef = useRef(null)

  const open = useCallback(async (items, label) => {
    setError('')
    if (!items.length) { setError('Nothing was chosen.'); return }
    setBusy('Opening…')
    try {
      const next = await openImpax(items, setBusy, label)
      setS(next); setTab('overview'); setOnly({ prog: '', kind: null }); setJump(null)
    } catch (e) {
      setError(e.message || 'That could not be read.')
    } finally { setBusy('') }
  }, [])
  useEffect(() => { if (incoming) open(incoming.items, incoming.label) }, [incoming]) // eslint-disable-line react-hooks/exhaustive-deps

  // Marked lines in the timeline: start / stop lines, and the first line after each quiet period.
  const quietAfter = useMemo(() => {
    const m = new Map()
    if (s) for (const g of quietPeriods(s.lines, quietMin * 60e3)) m.set(s.lines[g.after], { kind: 'gap', label: `After ${fmtDuration(g.ms)} quiet` })
    return m
  }, [s, quietMin])
  const profile = useMemo(() => ({ marker: (l) => quietAfter.get(l) || (isStartStop(l) ? START : null) }), [quietAfter])
  const keep = useMemo(() => {
    const { prog, kind } = only
    if (!prog && kind == null) return null
    return (l) => (!prog || l.prog === prog) && (kind == null || l.kind === kind)
  }, [only])
  const levelList = useMemo(() => s ? s.levelCounts.map(x => x.lvl) : [], [s])
  const famNames = useMemo(() => s ? s.progs.map(p => p.name) : [], [s])

  // Ways into the timeline
  const toLines = (o, j) => { setOnly({ prog: '', kind: null, ...o }); setJump(j); setTab('lines') }
  const showKind = (k) => toLines({ kind: k.id }, {})
  const showLevel = (lvl) => toLines({}, { levels: [lvl] })
  const showRange = (range) => toLines({}, { range })
  const showLine = (l, range) => toLines({}, { t: l.t, line: l, range })
  const showProgram = (prog) => toLines({ prog }, {})

  const close = () => { setS(null); setOnly({ prog: '', kind: null }); setJump(null); setError('') }
  const pick = (files, label) => { if (files && files.length) open(itemsFromInput(files), label) }
  const drop = (e) => {
    e.preventDefault(); setDrag(false)
    setBusy('Looking through what you dropped…')
    // itemsFromDrop has to start inside this event, before anything is awaited
    itemsFromDrop(e.dataTransfer).then(items => open(items, 'what you dropped')).catch(err => { setError(err.message || 'That could not be read.'); setBusy('') })
  }
  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true) } }

  const kindNow = s && only.kind != null ? s.kinds[only.kind] : null
  const toolbar = s && (
    <>
      <label className="lr-field">Program
        <select className="input" value={only.prog} onChange={e => setOnly(o => ({ ...o, prog: e.target.value }))}>
          <option value="">All</option>
          {s.progs.map(p => <option key={p.name} value={p.name}>{p.name} ({fmtN(p.lines)})</option>)}
        </select>
      </label>
      {kindNow && (
        <span className="ix-chip" title={kindNow.pattern}>
          Only: <b>{levelLabel(kindNow.lvl)}</b> {kindNow.pattern.slice(0, 60)}{kindNow.pattern.length > 60 ? '…' : ''}
          <button type="button" aria-label="Show every kind again" onClick={() => setOnly(o => ({ ...o, kind: null }))}><X size={13} /></button>
        </span>
      )}
    </>
  )

  const errLevels = ['ERROR', 'WARN']
  const tabs = s ? [
    ['overview', 'Overview'],
    ['errors', `Errors (${fmtN(s.kinds.filter(k => errLevels.includes(k.lvl)).length)} kinds)`],
    ['events', 'Events'],
    ['lines', 'Log lines'],
  ] : []

  // data-working: opened logs exist only in this tab, so the app must not reload onto a new version under them (shared/updateGuard.js).
  return (
    <div className="lr ix" onDragOver={over} onDragLeave={() => setDrag(false)} onDrop={drop} data-drag={drag ? '' : undefined} data-working={s ? '' : undefined}>
      <input ref={fileRef} type="file" multiple hidden accept=".log,.txt,.zip,.gz,.tgz,.tar,.1,.2,.3,.4,.5,.6,.7,.8,.9" onChange={e => { const f = [...e.target.files]; e.target.value = ''; pick(f) }} />
      <input ref={dirRef} type="file" hidden webkitdirectory="" directory="" onChange={e => { const f = [...e.target.files]; e.target.value = ''; pick(f, f[0]?.webkitRelativePath?.split('/')[0]) }} />
      <div className="lr-top">
        <h1 className="lr-title"><ScanLine size={20} aria-hidden /> IMPAX logs</h1>
        {s && <span className="lr-source" title={s.files.map(f => f.name).join(', ')}>{s.source}</span>}
        <span className="lr-privacy"><Lock size={14} aria-hidden /> Holds patient details: read on this device only, nothing is uploaded or saved.</span>
        <span className="lr-spacer" />
        <Button variant="secondary" size="sm" iconLeft={<FolderOpen size={16} />} onClick={() => dirRef.current.click()} disabled={!!busy}>Open folder</Button>
        <Button variant="secondary" size="sm" onClick={() => fileRef.current.click()} disabled={!!busy}>Open files</Button>
        {s && <Button variant="ghost" size="sm" iconLeft={<X size={16} />} onClick={close}>Close logs</Button>}
      </div>

      {error && <Alert tone="critical" title="Couldn’t open that" className="lr-alert" action={<Button variant="ghost" size="sm" onClick={() => setError('')}>Dismiss</Button>}>{error}</Alert>}
      {busy && <div className="lr-busy" role="status"><Spinner size={18} /> {busy}</div>}

      {!s ? (
        <div className="lr-start">
          <div className="lr-drop">
            <ScanLine size={40} aria-hidden />
            <h2>Open IMPAX logs</h2>
            <p>Drop an <b>impax.log</b> here (with its older copies if you have them, such as impax.log.1), a <b>folder</b> of them, or a <b>.zip</b> they are in.</p>
            <div className="lr-drop-btns">
              <Button onClick={() => fileRef.current.click()} disabled={!!busy}>Choose files</Button>
              <Button variant="secondary" iconLeft={<FolderOpen size={16} />} onClick={() => dirRef.current.click()} disabled={!!busy}>Open a folder</Button>
            </div>
            <p className="lr-fine">You get the errors and events grouped by kind (how many, first and last seen), errors over time, quiet periods, start and stop lines, and every line to filter by level, program, kind, text and time.</p>
            <p className="lr-fine"><b>IMPAX logs hold patient details (QP33).</b> They are read in this browser tab and forgotten when you close it: never sent anywhere, saved in the hub or kept for next time. Don’t copy lines from them into email, tickets or AI tools without taking the patient details out.</p>
          </div>
        </div>
      ) : (
        <section className="lr-content">
          <div className="lr-tabs" role="tablist">
            {tabs.map(([id, name]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{name}</button>
            ))}
            <span className="lr-spacer" />
            <span className="ix-files lr-muted" title={s.files.map(f => `${f.name}: ${fmtN(f.lines)} lines`).join('\n')}>
              {s.files.length === 1 ? s.files[0].name : `${s.files.length} files`} · {mb(s.files.reduce((n, f) => n + f.size, 0))}
              {s.notImpax.length ? ` · ${s.notImpax.length} other file${s.notImpax.length === 1 ? '' : 's'} weren’t IMPAX logs` : ''}
            </span>
          </div>
          {tab === 'overview' && (
            <Overview s={s} quietMin={quietMin} setQuietMin={setQuietMin} toTab={setTab}
              onLevel={showLevel} onRange={showRange} onKind={showKind} onLine={showLine} onProgram={showProgram} />
          )}
          {tab === 'errors' && (
            <KindsTable kinds={s.kinds} lines={s.lines} span={s.span} levels={errLevels} programs={s.progs} onShow={showKind} csvName="impax-errors.csv"
              intro="Errors that say the same thing are one row: numbers, IDs, UIDs, quoted values, names and paths are taken out to match them. Click one to read its lines." />
          )}
          {tab === 'events' && (
            <KindsTable kinds={s.kinds} lines={s.lines} span={s.span} levels={['A', 'INFO']} optional="DEBUG" programs={s.progs} onShow={showKind} csvName="impax-events.csv"
              intro="Everything that isn’t an error, grouped the same way. Debug lines are left out unless you tick them in (there are many). Click one to read its lines." />
          )}
          {/* kept mounted, so its search and scroll stay put while another tab is looked at */}
          <div className="ix-lines" hidden={tab !== 'lines'}>
            <LogView lines={s.lines} famNames={famNames} profile={profile} jump={jump}
              levelList={levelList} levelLabel={levelLabel} keep={keep} toolbar={toolbar}
              hasExtra={!!(only.prog || only.kind != null)} onClearExtra={() => setOnly({ prog: '', kind: null })}
              labels={LABELS} timeFmt={fmtMs} csvName="impax-lines.csv" className="lr-ms" emptyText="No lines." />
          </div>
        </section>
      )}
    </div>
  )
}
