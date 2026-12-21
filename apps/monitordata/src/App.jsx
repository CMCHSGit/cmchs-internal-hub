/* uMEC12 Patient Data (named Monitor Data Review until 10-Dec-2026): open a Mindray uMEC12 monitor's patient data export (the PAT
   folder it writes to a USB stick, or the DATA\PAT folder of Mindray's Patient
   Data Management and Review) and review it as Mindray's software does: all patients with a search, patient details
   (every field editable), trends over any time range, a trend table, NIBP, alarms with their waveforms, 12-lead and
   full-disclosure status; Setup for units, colours and the names on printouts; every tab prints, previews and saves.

   This is patient information. The export is read in this browser tab's memory: never uploaded, never sent
   anywhere, never cached. What the person edits is kept only if they choose Save details, in a small file in the
   patient's folder on their own computer (patient.js, save.js); closing the tab or "Close" forgets the rest. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, FolderOpen, Lock, Moon, Save, Settings2, Sun, X } from 'lucide-react'
import { Alert, Button, Logo, Spinner, useConfirm } from '../../../shared/ui/index.jsx'
import { currentTheme, setTheme } from '../../../shared/tool-chrome.js'
import { CUSTOMER_APPROVED, isCustomer, useEdition } from './edition.js'
import { findPatients, openPatient, summarisePatient } from './umec/export.js'
import { listedByMindray } from './umec/events.js'
import { parseDesp } from './umec/desp.js'
import { parseInfo } from './umec/records.js'
import { itemsFromDrop, itemsFromHandle, itemsFromInput, readItem, readText } from './files.js'
import { DETAILS_FILE, belongsTo, detailsFileText, diffDetails, emptyEdits, fmtStamp, fromExport, mergeDetails, readDetailsFile, sameEdits, whoOf } from './patient.js'
import { saveDetailsFile } from './save.js'
import { SetupContext, cleanSetup, loadSetup, storeSetup } from './setup.js'
import { nowText } from './printdoc.js'
import TrendView, { defaultView } from './TrendView.jsx'
import AlarmsView, { keyOf } from './AlarmsView.jsx'
import WaveformsView from './WaveformsView.jsx'
import PatientForm from './PatientForm.jsx'
import SetupDialog from './SetupDialog.jsx'
import { NibpView, PatientList, TrendTable } from './Tables.jsx'

const TABS = [['list', 'All patients'], ['details', 'Patient'], ['trends', 'Trends'], ['table', 'Trend table'], ['nibp', 'NIBP'], ['ecg12', '12-lead'], ['alarms', 'Alarms'], ['clips', 'Waveforms'], ['waves', 'Full disclosure']]
const NO_EDITS = emptyEdits()

/** The export's own name and medical ID for a patient, read from its info files (for the details file's check). */
async function exportAbout(p) {
  try {
    const info = parseInfo(await readItem(p.files.get('info')), parseDesp(await readItem(p.files.get('infodesp'))))
    return { folder: p.folder, name: info?.name || '', medicalId: info?.medicalId || '' }
  } catch { return { folder: p.folder, name: '', medicalId: '' } }
}

/** Saved details found in the patients' folders: pid → { cur, saved, savedAt, how } (or { warning }). */
async function readSavedDetails(list) {
  const out = {}
  for (const p of list) {
    const it = p.files.get(DETAILS_FILE)
    if (!it) continue
    try {
      const r = readDetailsFile(await readText(it))
      const about = await exportAbout(p)
      if (!belongsTo(r.about, about)) { out[p.id] = { cur: emptyEdits(), saved: emptyEdits(), warning: `The ${DETAILS_FILE} in this folder was saved for another patient (folder ${r.about.folder || '?'}), so it isn’t used. Saving here will replace it.` }; continue }
      out[p.id] = { cur: r.edits, saved: r.edits, how: 'file', savedAt: r.saved }
    } catch (e) {
      out[p.id] = { cur: emptyEdits(), saved: emptyEdits(), warning: `The ${DETAILS_FILE} in this folder couldn’t be used: ${e.message}` }
    }
  }
  return out
}

/** `incoming`: files the Log Viewer's start page sorted out for this reader (apps/logreader/src/LogViewer.jsx), `{ items, label }`. */
export default function App({ incoming = null }) {
  const [found, setFound] = useState(null) // { list, label, dirs }
  const [summaries, setSummaries] = useState({})
  const [edits, setEdits] = useState({}) // pid → { cur, saved, how, savedAt, name, warning }
  const [x, setX] = useState(null) // the open patient
  const [view, setView] = useState(null)
  const [tab, setTab] = useState('trends')
  const [picked, setPicked] = useState(null)
  const [showUnlisted, setShowUnlisted] = useState(false) // hub only: arrhythmia events Mindray's software leaves out
  const [busy, setBusy] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [drag, setDrag] = useState(false)
  const [setup, setSetupState] = useState(loadSetup)
  const [showSetup, setShowSetup] = useState(false)
  const [confirmDialog, confirm] = useConfirm()
  const dirRef = useRef(null)
  const customer = isCustomer(useEdition())
  const setSetup = useCallback((s) => { const c = cleanSetup(s); setSetupState(c); storeSetup(c) }, [])
  const setupValue = useMemo(() => ({ setup, setSetup }), [setup, setSetup])

  const dirty = (pid) => { const r = edits[pid]; return !!r && !sameEdits(r.cur, r.saved) }
  const dirtyCount = Object.keys(edits).filter(dirty).length
  useEffect(() => {
    if (!dirtyCount) return
    const stay = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [dirtyCount])
  const okToDrop = async () => !dirtyCount || confirm({
    title: 'Close without saving?',
    message: `${dirtyCount === 1 ? 'One patient has' : `${dirtyCount} patients have`} changes that haven’t been saved. Closing forgets them.`,
    confirmLabel: 'Close without saving', danger: true,
  })

  const open = useCallback(async (p) => {
    setError(''); setBusy('Opening…')
    try {
      const data = await openPatient(p, readItem, setBusy)
      data.pid = p.id
      setX(data); setView(defaultView(data)); setPicked(null)
      setTab(t => (t && t !== 'list' && t !== 'trends' ? t : data.combined ? 'trends' : data.alarms.length || data.arr.length ? 'alarms' : 'details'))
    } catch (e) {
      setError(`That patient’s data could not be read: ${e.message || e}`)
    } finally { setBusy('') }
  }, [])

  const ingest = useCallback(async (items, label, dirs = new Map()) => {
    if (!(await okToDrop())) return
    setError(''); setNotice(''); setX(null); setView(null); setEdits({})
    const list = findPatients(items)
    if (!list.length) { setFound(null); setError(`No uMEC12 patient data was found in that (${items.length.toLocaleString('en-NZ')} files looked at). Choose the PAT folder the uMEC12 exported, or one patient’s folder inside it.`); return }
    setFound({ list, label, dirs }); setSummaries({})
    setEdits(await readSavedDetails(list))
    if (list.length === 1) { setTab('trends'); await open(list[0]); return }
    setBusy('Reading the patient list…')
    try {
      const out = {}
      for (const p of list) out[p.id] = await summarisePatient(p, readItem).catch(() => ({ error: 'Could not be read' }))
      setSummaries(out)
    } finally { setBusy('') }
  }, [open, dirtyCount]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (incoming) ingest(incoming.items, incoming.label) }, [incoming]) // eslint-disable-line react-hooks/exhaustive-deps

  const close = async () => {
    if (!(await okToDrop())) return
    setX(null); setView(null); setFound(null); setSummaries({}); setEdits({}); setError(''); setNotice(''); setPicked(null)
  }
  const pickDir = (files) => { if (files && files.length) ingest(itemsFromInput(files), files[0]?.webkitRelativePath?.split('/')[0]) }
  // Chrome and Edge hand over the folder itself, so edited details can be saved back into it; elsewhere, the file chooser
  const openFolder = async () => {
    if (typeof window.showDirectoryPicker !== 'function') { dirRef.current.click(); return }
    let h
    try { h = await window.showDirectoryPicker({ id: 'umec12-export', mode: 'read' }) } catch (e) {
      if (e?.name !== 'AbortError') setError('Your browser wouldn’t open that folder this way (it may hold system files, like Mindray’s folder under Program Files). Drag the folder onto this page, or use “Choose with the file chooser”.')
      return
    }
    setBusy('Looking through the folder…')
    try { const { items, dirs } = await itemsFromHandle(h); await ingest(items, h.name, dirs) } catch (e) { setError(e.message || 'That folder could not be read.') } finally { setBusy(b => (b === 'Looking through the folder…' ? '' : b)) }
  }
  const dropFiles = (e) => {
    e.preventDefault(); setDrag(false)
    setBusy('Looking through what you dropped…')
    itemsFromDrop(e.dataTransfer).then(({ items, dirs }) => ingest(items, 'what you dropped', dirs)).catch(err => setError(err.message || 'That could not be read.')).finally(() => setBusy(''))
  }
  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true) } }

  // the open patient: their details with the edits over the export's, and the alarms not deleted
  const pid = x?.pid
  const rec = (pid != null && edits[pid]) || null
  const cur = rec?.cur || NO_EDITS
  const exported = useMemo(() => fromExport(x?.info, setup.monitor), [x, setup.monitor])
  const pt = useMemo(() => mergeDetails(exported, cur.details), [exported, cur.details])
  const who = x ? whoOf(pt, x.folder) : ''
  const hidden = useMemo(() => new Set(cur.hidden), [cur.hidden])
  // the events Mindray's Alarm Review lists (events.js); the hub can show the others too, the customer page never does
  const unlistedCount = x ? x.arr.filter(e => !listedByMindray(e)).length : 0
  const xl = useMemo(() => (x && unlistedCount && !(showUnlisted && !customer) ? { ...x, arr: x.arr.filter(listedByMindray) } : x), [x, unlistedCount, showUnlisted, customer])
  const xv = useMemo(() => (xl && hidden.size ? { ...xl, alarms: xl.alarms.filter(e => !hidden.has(keyOf(e))), arr: xl.arr.filter(e => !hidden.has(keyOf(e))) } : xl), [xl, hidden])
  const update = (id, fn) => setEdits(m => { const r = m[id] || { cur: emptyEdits(), saved: emptyEdits() }; return { ...m, [id]: { ...r, cur: fn(r.cur) } } })
  const ed = useMemo(() => ({
    hidden, names: cur.names,
    hide: (key) => update(pid, c => ({ ...c, hidden: [...new Set([...c.hidden, key])] })),
    restore: (key) => update(pid, c => ({ ...c, hidden: c.hidden.filter(k => k !== key) })),
    rename: (key, name) => update(pid, c => { const names = { ...c.names }; if (name) names[key] = name; else delete names[key]; return { ...c, names } }),
  }), [hidden, cur.names, pid]) // eslint-disable-line react-hooks/exhaustive-deps
  const setField = (key, v) => update(pid, c => ({ ...c, details: diffDetails(exported, { ...mergeDetails(exported, c.details), [key]: v }) }))
  const doctors = useMemo(() => [...new Set(Object.values(edits).map(r => r.cur?.details?.doctor).filter(Boolean))].sort(), [edits])

  /** Saves a patient's edits in their folder (or where the person chooses). */
  const save = async (id, next = null) => {
    const p = found?.list[id]
    if (!p) return false
    const r = edits[id] || { cur: emptyEdits(), saved: emptyEdits() }
    const snapshot = next || r.cur
    const about = id === x?.pid ? { folder: p.folder, name: x.info?.name || '', medicalId: x.info?.medicalId || '' } : await exportAbout(p)
    setSaving(true); setNotice('')
    try {
      const res = await saveDetailsFile(detailsFileText(snapshot, about), found.dirs?.get(p.dir))
      if (res.how === 'cancelled') return false
      setEdits(m => ({ ...m, [id]: { ...(m[id] || {}), cur: m[id]?.cur && !next ? m[id].cur : snapshot, saved: snapshot, how: res.how, name: res.name, savedAt: nowText(), warning: '' } }))
      const where = p.dir || p.folder
      setNotice(res.how === 'folder' ? `Saved in the patient’s folder (${where}).`
        : res.how === 'picker' ? `Saved as ${res.name}. Keep it in the patient’s folder (${where}) so it opens with the export next time.`
          : `Downloaded ${DETAILS_FILE}. Move it into the patient’s folder (${where}) so it opens with the export next time, or use “Open saved details…” on the Patient tab.`)
      return true
    } catch (e) {
      setError(`The details couldn’t be saved: ${e.message || e}`)
      return false
    } finally { setSaving(false) }
  }
  const statusOf = (r) => !r ? 'Nothing saved for this patient yet.'
    : r.how === 'file' ? `Saved details found in the patient’s folder${fmtStamp(r.savedAt) ? ` (saved ${fmtStamp(r.savedAt)})` : ''}.`
      : r.how === 'folder' ? `Saved in the patient’s folder at ${r.savedAt}.`
        : r.how === 'picker' ? `Saved as ${r.name} at ${r.savedAt}.`
          : r.how === 'download' ? `Downloaded at ${r.savedAt}.`
            : 'Nothing saved for this patient yet.'
  const loadFile = async (file) => {
    try {
      const r = readDetailsFile(await file.text())
      const about = { folder: x.folder, name: x.info?.name || '', medicalId: x.info?.medicalId || '' }
      if (!belongsTo(r.about, about) && !(await confirm({ title: 'Use details saved for another patient?', message: `That file was saved for folder ${r.about.folder || '?'}${r.about.medicalId ? `, medical ID ${r.about.medicalId}` : ''}. This is folder ${x.folder}.`, confirmLabel: 'Use them' }))) return
      update(pid, () => r.edits)
      setNotice(`Loaded the details from ${file.name}. Choose Save details to keep them with this patient’s folder.`)
    } catch (e) { setError(e.message) }
  }
  const hidePatient = async (p) => {
    const row = summaries[p.id]?.name || `The patient in folder ${p.folder}`
    if (!(await confirm({ title: 'Delete this patient from the list?', message: `${row} is taken off the list, and that is saved in the patient’s folder (${DETAILS_FILE}) so it stays off next time. The monitor’s export isn’t changed, so the patient can be brought back with “Show deleted”.`, confirmLabel: 'Delete', danger: true }))) return
    const next = { ...(edits[p.id]?.cur || emptyEdits()), gone: true }
    update(p.id, () => next)
    if (x?.pid === p.id) { setX(null); setView(null) }
    await save(p.id, next)
  }
  const restorePatient = async (p) => {
    const next = { ...(edits[p.id]?.cur || emptyEdits()), gone: false }
    update(p.id, () => next)
    await save(p.id, next)
  }

  const showInTrends = (t) => { setView(v => ({ ...v, range: { from: t - 5 * 60e3, to: t + 5 * 60e3 }, cursor: t })); setTab('trends') }
  const openAlarm = (a) => { setPicked(`${a.kind}:${a.seq}:${a.t}`); setTab('alarms') }
  useEffect(() => { document.title = x ? `${who} · uMEC12 Patient Data` : 'uMEC12 Patient Data' }, [x, who])
  const colours = Object.fromEntries(Object.entries(setup.colours).map(([k, v]) => ['--md-' + k, v]))
  const list = found?.list || []
  const listView = <PatientList list={list} summaries={summaries} edits={edits} onOpen={(p) => { open(p); if (tab === 'list') setTab('details') }} onHide={hidePatient} onRestore={restorePatient} busy={!!busy || saving} openId={pid} />

  // data-working: opened patient data exists only in this tab, so the app must not reload onto a new version under it (shared/updateGuard.js).
  return (
    <SetupContext.Provider value={setupValue}>
      <div className="md" style={colours} onDragOver={over} onDragLeave={() => setDrag(false)} onDrop={dropFiles} data-drag={drag ? '' : undefined} data-working={x || found ? '' : undefined} data-edition={customer ? 'customer' : 'hub'}>
        <input ref={dirRef} type="file" hidden webkitdirectory="" directory="" onChange={e => { const f = [...e.target.files]; e.target.value = ''; pickDir(f) }} />
        {customer && !CUSTOMER_APPROVED && (
          <div className="md-preview" role="note"><b>Preview for review and sign-off.</b> Not yet approved for use: please don’t rely on it or pass the link on.</div>
        )}
        <div className="md-top md-noprint">
          {customer && <span className="md-logo"><Logo width={132} /></span>}
          <h1 className="md-title">{!customer && <Activity size={20} aria-hidden />} uMEC12 Patient Data</h1>
          {x && <span className="md-who" title={x.dir}>{who}{pt.medicalId && pt.name ? ` · ${pt.medicalId}` : ''}</span>}
          <span className="md-privacy"><Lock size={14} aria-hidden /> {customer ? 'Your files are read on this computer only. Nothing is uploaded or sent anywhere.' : 'Patient data: read on this device only. Nothing is uploaded.'}</span>
          <span className="md-spacer" />
          <span className="md-actions">
            {x && dirty(pid) && <Button size="sm" iconLeft={<Save size={16} />} onClick={() => save(pid)} disabled={saving} title="Save this patient’s edited details in their folder">{saving ? 'Saving…' : 'Save details'}</Button>}
            <Button variant="secondary" size="sm" iconLeft={<FolderOpen size={16} />} onClick={openFolder} disabled={!!busy}>Open folder</Button>
            <Button variant="ghost" size="sm" iconLeft={<Settings2 size={16} />} onClick={() => setShowSetup(true)}>Setup</Button>
            {(x || found) && <Button variant="ghost" size="sm" iconLeft={<X size={16} />} onClick={close}>Close</Button>}
            {customer && <ThemeSwitch />}
          </span>
        </div>

        {error && <Alert tone="critical" title="Couldn’t do that" className="md-alert" action={<Button variant="ghost" size="sm" onClick={() => setError('')}>Dismiss</Button>}>{error}</Alert>}
        {notice && <Alert tone="success" className="md-alert" action={<Button variant="ghost" size="sm" onClick={() => setNotice('')}>Dismiss</Button>}>{notice}</Alert>}
        {x && rec?.warning && <Alert tone="warning" className="md-alert">{rec.warning}</Alert>}
        {busy && <div className="md-busy" role="status"><Spinner size={18} /> {busy}</div>}

        {!x && found && found.list.length > 1 ? (
          <div className="md-main"><div className="md-body">{listView}</div></div>
        ) : !x ? (
          <div className="md-start">
            <div className="md-drop">
              <Activity size={40} aria-hidden />
              <h2>Open a uMEC12’s patient data</h2>
              <p>Drop the <b>PAT</b> folder the monitor exported to a USB stick here, or one patient’s folder inside it. Mindray’s <b>Patient Data Management and Review</b> keeps the same folders in its <b>DATA\PAT</b> folder.</p>
              <p className="md-fine">Works with human and vet uMEC12 monitors alike: their exports are the same.</p>
              <Button iconLeft={<FolderOpen size={16} />} onClick={openFolder} disabled={!!busy}>Open a folder</Button>
              {typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && (
                <button type="button" className="md-linkbtn" onClick={() => dirRef.current.click()}>Choose with the file chooser instead</button>
              )}
              <p className="md-fine">Your browser may ask whether this page can see the folder’s files, or say it will “upload” them. That is just its wording: they stay on this {customer ? 'computer' : 'device'}.</p>
              {customer
                ? <p className="md-fine">The files are read in this browser tab and forgotten when you close it. Nothing is sent to us or anyone else. Details you edit are kept only if you save them, in a small file next to the patient’s data on your computer.</p>
                : <p className="md-fine">This is patient information (QP33). It is read in this browser tab and forgotten when you close it: not sent anywhere, not saved in the hub. Edited details are kept only if saved, in a file in the patient’s folder. Don’t copy it into emails or AI tools.</p>}
              {customer && <p className="md-fine">For reviewing data the monitor recorded. It is not for diagnosis or treatment decisions: check anything that matters on the monitor itself or in Mindray’s software.</p>}
            </div>
          </div>
        ) : (
          <div className="md-main">
            <div className="md-tabs md-noprint" role="tablist">
              {TABS.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                  {label}{id === 'list' && list.length > 1 ? <span className="md-count">{list.length}</span> : ''}{id === 'alarms' && xv.alarms.length + xv.arr.length ? <span className="md-count">{xv.alarms.length + xv.arr.length}</span> : ''}{id === 'nibp' && x.nibp.length ? <span className="md-count">{x.nibp.length}</span> : ''}{id === 'details' && dirty(pid) ? <span className="md-count md-count-dirty" title="Unsaved changes">•</span> : ''}
                </button>
              ))}
            </div>
            <div className="md-body">
              {tab === 'list' && listView}
              {tab === 'details' && <PatientForm x={xl} pt={pt} who={who} onChange={setField} dirty={dirty(pid)} saving={saving} onSave={() => save(pid)} onUndo={() => update(pid, () => edits[pid]?.saved || emptyEdits())} onLoadFile={loadFile} status={statusOf(rec)} doctors={doctors} customer={customer} />}
              {tab === 'trends' && <TrendView x={xv} view={view} setView={setView} who={who} onAlarm={openAlarm} names={cur.names} />}
              {tab === 'table' && <TrendTable x={xv} view={view} setView={setView} who={who} />}
              {tab === 'nibp' && <NibpView x={x} who={who} />}
              {tab === 'alarms' && <AlarmsView x={xl} who={who} picked={picked} setPicked={setPicked} onShowInTrends={showInTrends} ed={ed} unlisted={customer ? null : { count: unlistedCount, on: showUnlisted, set: setShowUnlisted }} />}
              {tab === 'clips' && <WaveformsView x={xv} who={who} picked={picked} setPicked={setPicked} names={cur.names} />}
              {tab === 'ecg12' && <NotYet what="12-lead analysis results" bytes={x.has.ecg12} customer={customer} />}
              {tab === 'waves' && <NotYet what="full-disclosure waveforms" bytes={x.has.waves} customer={customer} />}
            </div>
            {customer && <p className="md-foot">For reviewing recorded monitor data only, not for diagnosis or treatment decisions. Times are the monitor’s own clock.</p>}
          </div>
        )}
        {showSetup && <SetupDialog setup={setup} onSave={setSetup} onClose={() => setShowSetup(false)} />}
        {confirmDialog}
      </div>
    </SetupContext.Provider>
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
