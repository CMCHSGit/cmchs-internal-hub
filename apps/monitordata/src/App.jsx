/* uMEC12 Patient Data (named Monitor Data Review until 10-Dec-2026): open a Mindray uMEC12 monitor's patient data export (the PAT
   folder it writes to a USB stick, or the DATA\PAT folder of Mindray's Patient
   Data Management and Review) and review it: patient details, trends over any
   time range, a trend table, NIBP, alarms with their waveforms, 12-lead and
   full-disclosure status.

   This is patient information. Everything is read in this browser tab's memory:
   never uploaded, never saved in the hub, never cached; closing the tab or
   "Close" forgets it. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, FolderOpen, Lock, Moon, Sun, Users, X } from 'lucide-react'
import { Alert, Button, Logo, Spinner } from '../../../shared/ui/index.jsx'
import { currentTheme, setTheme } from '../../../shared/tool-chrome.js'
import { CUSTOMER_APPROVED, isCustomer, useEdition } from './edition.js'
import { findPatients, openPatient, summarisePatient } from './umec/export.js'
import { itemsFromDrop, itemsFromInput, readItem } from './files.js'
import { fmtSpan, fmtTime } from './format.js'
import TrendView, { defaultView } from './TrendView.jsx'
import AlarmsView from './AlarmsView.jsx'
import WaveformsView from './WaveformsView.jsx'
import { NibpView, PatientList, TrendTable } from './Tables.jsx'

const TABS = [['details', 'Patient'], ['trends', 'Trends'], ['table', 'Trend table'], ['nibp', 'NIBP'], ['ecg12', '12-lead'], ['alarms', 'Alarms'], ['clips', 'Waveforms'], ['waves', 'Full disclosure']]

/** `incoming`: files the Log Viewer's start page sorted out for this reader (apps/logreader/src/LogViewer.jsx), `{ items, label }`. */
export default function App({ incoming = null }) {
  const [found, setFound] = useState(null) // { list, label }
  const [summaries, setSummaries] = useState({})
  const [x, setX] = useState(null) // the open patient
  const [view, setView] = useState(null)
  const [tab, setTab] = useState('trends')
  const [picked, setPicked] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const dirRef = useRef(null)
  const customer = isCustomer(useEdition())

  const open = useCallback(async (p) => {
    setError(''); setBusy('Opening…')
    try {
      const data = await openPatient(p, readItem, setBusy)
      setX(data); setView(defaultView(data)); setPicked(null)
      setTab(data.combined ? 'trends' : data.alarms.length || data.arr.length ? 'alarms' : 'details')
    } catch (e) {
      setError(`That patient’s data could not be read: ${e.message || e}`)
    } finally { setBusy('') }
  }, [])

  const ingest = useCallback(async (items, label) => {
    setError(''); setX(null); setView(null)
    const list = findPatients(items)
    if (!list.length) { setFound(null); setError(`No uMEC12 patient data was found in that (${items.length.toLocaleString('en-NZ')} files looked at). Choose the PAT folder the uMEC12 exported, or one patient’s folder inside it.`); return }
    setFound({ list, label }); setSummaries({})
    if (list.length === 1) { await open(list[0]); return }
    setBusy('Reading the patient list…')
    try {
      const out = {}
      for (const p of list) out[p.id] = await summarisePatient(p, readItem).catch(() => ({ error: 'Could not be read' }))
      setSummaries(out)
    } finally { setBusy('') }
  }, [open])
  useEffect(() => { if (incoming) ingest(incoming.items, incoming.label) }, [incoming]) // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { setX(null); setView(null); setFound(null); setSummaries({}); setError(''); setPicked(null) }
  const pickDir = (files) => { if (files && files.length) ingest(itemsFromInput(files), files[0]?.webkitRelativePath?.split('/')[0]) }
  const dropFiles = (e) => {
    e.preventDefault(); setDrag(false)
    setBusy('Looking through what you dropped…')
    itemsFromDrop(e.dataTransfer).then(items => ingest(items, 'what you dropped')).catch(err => setError(err.message || 'That could not be read.')).finally(() => setBusy(''))
  }
  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true) } }

  const who = x ? (x.info?.name || x.info?.medicalId || `Patient ${x.folder}`) : ''
  const showInTrends = (t) => { setView(v => ({ ...v, range: { from: t - 5 * 60e3, to: t + 5 * 60e3 } })); setTab('trends') }
  const openAlarm = (a) => { setPicked(`${a.kind}:${a.seq}:${a.t}`); setTab('alarms') }
  useEffect(() => { document.title = x ? `${who} · uMEC12 Patient Data` : 'uMEC12 Patient Data' }, [x, who])

  // data-working: opened patient data exists only in this tab, so the app must not reload onto a new version under it (shared/updateGuard.js).
  return (
    <div className="md" onDragOver={over} onDragLeave={() => setDrag(false)} onDrop={dropFiles} data-drag={drag ? '' : undefined} data-working={x || found ? '' : undefined} data-edition={customer ? 'customer' : 'hub'}>
      <input ref={dirRef} type="file" hidden webkitdirectory="" directory="" onChange={e => { const f = [...e.target.files]; e.target.value = ''; pickDir(f) }} />
      {customer && !CUSTOMER_APPROVED && (
        <div className="md-preview" role="note"><b>Preview for review and sign-off.</b> Not yet approved for use: please don’t rely on it or pass the link on.</div>
      )}
      <div className="md-top md-noprint">
        {customer && <span className="md-logo"><Logo width={132} /></span>}
        <h1 className="md-title">{!customer && <Activity size={20} aria-hidden />} uMEC12 Patient Data</h1>
        {x && <span className="md-who" title={x.dir}>{who}{x.info?.medicalId && x.info?.name ? ` · ${x.info.medicalId}` : ''}</span>}
        <span className="md-privacy"><Lock size={14} aria-hidden /> {customer ? 'Your files are read on this computer only. Nothing is uploaded or sent anywhere.' : 'Patient data: read on this device only. Nothing is uploaded or saved.'}</span>
        <span className="md-spacer" />
        <span className="md-actions">
          {x && found?.list.length > 1 && <Button variant="secondary" size="sm" iconLeft={<Users size={16} />} onClick={() => { setX(null); setView(null) }}>All {found.list.length} patients</Button>}
          <Button variant="secondary" size="sm" iconLeft={<FolderOpen size={16} />} onClick={() => dirRef.current.click()} disabled={!!busy}>Open folder</Button>
          {(x || found) && <Button variant="ghost" size="sm" iconLeft={<X size={16} />} onClick={close}>Close</Button>}
          {customer && <ThemeSwitch />}
        </span>
      </div>

      {error && <Alert tone="critical" title="Couldn’t open that" className="md-alert" action={<Button variant="ghost" size="sm" onClick={() => setError('')}>Dismiss</Button>}>{error}</Alert>}
      {busy && <div className="md-busy" role="status"><Spinner size={18} /> {busy}</div>}

      {!x && found && found.list.length > 1 ? (
        <PatientList list={found.list} summaries={summaries} onOpen={open} busy={!!busy} />
      ) : !x ? (
        <div className="md-start">
          <div className="md-drop">
            <Activity size={40} aria-hidden />
            <h2>Open a uMEC12’s patient data</h2>
            <p>Drop the <b>PAT</b> folder the monitor exported to a USB stick here, or one patient’s folder inside it. Mindray’s <b>Patient Data Management and Review</b> keeps the same folders in its <b>DATA\PAT</b> folder.</p>
            <Button iconLeft={<FolderOpen size={16} />} onClick={() => dirRef.current.click()} disabled={!!busy}>Open a folder</Button>
            <p className="md-fine">Choosing a folder may make your browser say it will “upload” the files. That is just its wording: they stay on this {customer ? 'computer' : 'device'}.</p>
            {customer
              ? <p className="md-fine">The files are read in this browser tab and forgotten when you close it. Nothing is sent to us or anyone else, and nothing is kept for next time.</p>
              : <p className="md-fine">This is patient information (QP33). It is read in this browser tab and forgotten when you close it: not sent anywhere, not saved in the hub, not kept for next time. Don’t copy it into emails or AI tools.</p>}
            {customer && <p className="md-fine">For reviewing data the monitor recorded. It is not for diagnosis or treatment decisions: check anything that matters on the monitor itself or in Mindray’s software.</p>}
          </div>
        </div>
      ) : (
        <div className="md-main">
          <div className="md-tabs md-noprint" role="tablist">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                {label}{id === 'alarms' && x.alarms.length + x.arr.length ? <span className="md-count">{x.alarms.length + x.arr.length}</span> : ''}{id === 'nibp' && x.nibp.length ? <span className="md-count">{x.nibp.length}</span> : ''}
              </button>
            ))}
          </div>
          <div className="md-body">
            {tab === 'details' && <Details x={x} customer={customer} />}
            {tab === 'trends' && <TrendView x={x} view={view} setView={setView} who={who} onAlarm={openAlarm} />}
            {tab === 'table' && <TrendTable x={x} view={view} who={who} />}
            {tab === 'nibp' && <NibpView x={x} who={who} />}
            {tab === 'alarms' && <AlarmsView x={x} who={who} picked={picked} setPicked={setPicked} onShowInTrends={showInTrends} />}
            {tab === 'clips' && <WaveformsView x={x} who={who} picked={picked} setPicked={setPicked} />}
            {tab === 'ecg12' && <NotYet what="12-lead analysis results" bytes={x.has.ecg12} customer={customer} />}
            {tab === 'waves' && <NotYet what="full-disclosure waveforms" bytes={x.has.waves} customer={customer} />}
          </div>
          {customer && <p className="md-foot">For reviewing recorded monitor data only, not for diagnosis or treatment decisions. Times are the monitor’s own clock.</p>}
        </div>
      )}
    </div>
  )
}

/** The customer page's light/dark switch (the hub has its own in its header). Same stored choice as the hub's tools. */
function ThemeSwitch() {
  const [theme, set] = useState(currentTheme())
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <Button variant="ghost" size="sm" aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`} onClick={() => { setTheme(next); set(next) }}>
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </Button>
  )
}

function Details({ x, customer }) {
  const c = x.combined
  const rows = [
    ['Name', x.info?.name || '(not entered)'],
    ['Medical ID', x.info?.medicalId || '(not entered)'],
    ['Admitted', x.admit ? fmtTime(x.admit) : ''],
    ['Trend data', c ? `${fmtTime(c.times[0])} to ${fmtTime(c.times[c.times.length - 1])} (${fmtSpan(c.times[c.times.length - 1] - c.times[0])})` : 'None'],
    ['Trend files', x.trends.map(t => `${t.name} (${t.times.length.toLocaleString('en-NZ')})`).join(', ') || 'None'],
    ['Alarms', `${x.alarms.length} parameter alarm${x.alarms.length === 1 ? '' : 's'}, ${x.arr.length} arrhythmia event${x.arr.length === 1 ? '' : 's'}`],
    ['NIBP', `${x.nibp.length} measurement${x.nibp.length === 1 ? '' : 's'}`],
    ['Monitor modules', [...new Set(x.columns.cols.filter(col => !col.unnamed).map(col => col.group))].join(', ')],
    ['OxyCRG events', x.has.oxy ? 'Present in the export; not shown here yet' : 'None'],
    ['Folder', x.dir || x.folder],
  ]
  return (
    <div className="md-page md-details">
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!customer && x.info?.other?.length > 0 && (
        <>
          <h3>Other details entered on the monitor</h3>
          <p className="md-fine">Filled in, but not yet matched to a name on Mindray’s screen, so shown by the monitor’s field number.</p>
          <dl>{x.info.other.map(o => <div key={o.id}><dt>Field {o.id}</dt><dd>{o.value}</dd></div>)}</dl>
        </>
      )}
      <p className="md-fine">Times are the monitor’s clock, as it recorded them. Office, doctor and comments typed into Mindray’s PC software are kept in that software, not in the export.</p>
    </div>
  )
}

function NotYet({ what, bytes, customer }) {
  return (
    <div className="md-page">
      <p className="md-empty">
        {bytes
          ? `This export holds ${what} (${Math.max(1, Math.round(bytes / 1024)).toLocaleString('en-NZ')} KB) that this page can’t show yet.${customer ? '' : ' Send a test patient’s export that has them, and they will be added.'}`
          : `No ${what} in this export.`}
      </p>
    </div>
  )
}
