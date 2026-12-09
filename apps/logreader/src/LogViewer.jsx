/* The Log Viewer (/logreader/): one page for every kind of log the service team reads, as blocks.

   Each block is a reader of its own, unchanged inside:
   - Mindray anaesthesia machines and defibrillators: this folder's App.jsx (the Mindray Log Reader).
   - Mindray uMEC12 patient data: apps/monitordata (its customer page, /monitor-review/, is built from the
     same code and stays a page of its own: apps/monitordata/CLAUDE.md).
   - PACS / IMPAX: impax/ImpaxApp.jsx (Agfa IMPAX's impax.log; other PACS logs to come).

   Choose a block, or drop anything on the start page: detect.js sends each kind of file to its reader. A reader
   once opened stays mounted (hidden) while another is shown, so switching back loses nothing. The block in view is
   in the address (#mindray, #umec12, #pacs); /monitordata/ forwards to #umec12. Everything is read in this tab only. */
import { useEffect, useRef, useState } from 'react'
import { Activity, ArrowLeft, FileText, FolderOpen, Lock, ScanLine } from 'lucide-react'
import { Alert, Button, Spinner } from '../../../shared/ui/index.jsx'
import MindrayLogs from './App.jsx'
import Umec12 from '../../monitordata/src/App.jsx'
import Impax from './impax/ImpaxApp.jsx'
import { itemsFromDrop, itemsFromInput } from './folder.js'
import { sortByKind } from './detect.js'

export const BLOCKS = [
  {
    id: 'mindray', icon: FileText, title: 'Mindray device logs',
    what: 'Any Mindray log export: log.tar, .zip, .tar.gz, or loose .log, .txt and .lzo files.',
    devices: 'Anaesthesia machines (A3, A5, A7, A9), BeneHeart defibrillators (D30, D60), BeneVision N-series monitors (N1, N17), VS-9 vital signs monitors, SV800 ventilators, TM80 / TMS80 telemetry, and central stations, workstations and eGateway (CMS).',
    gets: 'Every log line to search and filter, the alarms, and a defibrillator’s shock-to-print times.',
  },
  {
    id: 'umec12', icon: Activity, title: 'Mindray uMEC12 patient data',
    what: 'The PAT folder a uMEC12 monitor exports to a USB stick, or one patient’s folder inside it.',
    gets: 'Trends over any time range, the trend table, NIBP, alarms with their waveforms.',
    patient: true,
  },
  {
    id: 'pacs', icon: ScanLine, title: 'PACS / IMPAX logs',
    what: 'An Agfa IMPAX log (impax.log, with its older copies), a folder of them, or a .zip they are in.',
    devices: 'Agfa IMPAX. Other PACS logs to come.',
    gets: 'Errors and events grouped by kind (how many, first and last seen), errors over time, quiet periods, start and stop lines, and every line to filter by level, program, kind, text and time.',
    patient: true,
  },
]
const LIVE = BLOCKS.filter(b => !b.soon).map(b => b.id)
const fromHash = () => { const h = location.hash.replace(/^#\/?/, ''); return LIVE.includes(h) ? h : null }

export default function LogViewer() {
  const [active, setActive] = useState(fromHash) // null = the start page with the blocks
  const [opened, setOpened] = useState(() => new Set(fromHash() ? [fromHash()] : []))
  const [incoming, setIncoming] = useState({}) // block id → { items, label } handed to its reader
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const dirRef = useRef(null)

  const show = (id) => {
    setActive(id); setError('')
    if (id) setOpened(s => (s.has(id) ? s : new Set([...s, id])))
    history.replaceState(null, '', location.pathname + location.search + (id ? '#' + id : ''))
  }
  // the tab's title follows the block in view (a reader may set a more exact one while it is the one shown)
  useEffect(() => { document.title = active ? `${BLOCKS.find(b => b.id === active).title} · Log Viewer` : 'Log Viewer' }, [active])
  useEffect(() => {
    const onHash = () => { const h = fromHash(); if (h) show(h) }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  // Sort what was chosen or dropped by reader, give each reader its share, and show the first that got some.
  const route = (items, label) => {
    setError('')
    const kinds = sortByKind(items)
    const found = LIVE.filter(id => kinds[id])
    if (!found.length) {
      setError(`Nothing in that (${items.length.toLocaleString('en-NZ')} files looked at) is a kind of log this page reads yet: a Mindray log.tar, .zip or loose .log / .txt / .lzo files, a uMEC12’s PAT folder, or an impax.log.`)
      return
    }
    const next = {}
    for (const id of found) next[id] = { items: kinds[id].items, label }
    setIncoming(prev => ({ ...prev, ...next }))
    setOpened(s => new Set([...s, ...found]))
    show(found[0])
  }

  const pickDir = (files) => { if (files && files.length) route(itemsFromInput(files), files[0]?.webkitRelativePath?.split('/')[0]) }
  const dropOnStart = (e) => {
    e.preventDefault(); setDrag(false)
    setBusy('Looking through what you dropped…')
    // itemsFromDrop has to start inside this event, before anything is awaited
    itemsFromDrop(e.dataTransfer).then(items => route(items, 'what you dropped')).catch(err => setError(err.message || 'That could not be read.')).finally(() => setBusy(''))
  }
  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true) } }

  return (
    <div className="lv">
      <input ref={dirRef} type="file" hidden webkitdirectory="" directory="" onChange={e => { const f = [...e.target.files]; e.target.value = ''; pickDir(f) }} />
      {active ? (
        <nav className="lv-switch" aria-label="Kinds of log">
          <Button variant="ghost" size="sm" iconLeft={<ArrowLeft size={16} />} onClick={() => show(null)}>All log types</Button>
          {BLOCKS.map(b => (
            <button key={b.id} type="button" className={'lv-tab' + (active === b.id ? ' on' : '')} aria-current={active === b.id ? 'page' : undefined} disabled={b.soon} onClick={() => show(b.id)} title={b.soon ? b.what : undefined} aria-label={b.soon ? `${b.title}, coming` : undefined}>
              <b.icon size={15} aria-hidden /> {b.title}{b.soon ? <span className="lv-soon">coming</span> : ''}
            </button>
          ))}
        </nav>
      ) : null}

      <div className="lv-body">
        {!active && (
          <div className={'lv-start' + (drag ? ' lv-drag' : '')} onDragOver={over} onDragLeave={() => setDrag(false)} onDrop={dropOnStart}>
            <div className="lv-head">
              <h1 className="lv-title"><FileText size={22} aria-hidden /> Log Viewer</h1>
              <span className="lv-privacy"><Lock size={14} aria-hidden /> Read on this device only. Nothing is uploaded or saved.</span>
            </div>
            {error && <Alert tone="critical" title="Couldn’t open that" className="lv-alert" action={<Button variant="ghost" size="sm" onClick={() => setError('')}>Dismiss</Button>}>{error}</Alert>}
            {busy && <div className="lv-busy" role="status"><Spinner size={18} /> {busy}</div>}
            <div className="lv-blocks">
              {BLOCKS.map(b => (
                <section key={b.id} className={'lv-block' + (b.soon ? ' lv-block-soon' : '')} aria-labelledby={'lv-' + b.id}>
                  <h2 id={'lv-' + b.id}><b.icon size={20} aria-hidden /> {b.title}</h2>
                  <p>{b.what}</p>
                  {b.devices && <p><b>For:</b> {b.devices}</p>}
                  {b.gets && <p className="lv-fine">{b.gets}</p>}
                  {b.patient && <p className="lv-fine">Patient information (QP33): read in this tab only, never sent anywhere.</p>}
                  {!b.soon && <div className="lv-block-btns"><Button size="sm" onClick={() => show(b.id)}>Open</Button></div>}
                </section>
              ))}
            </div>
            <div className="lv-anything">
              <p><b>Or drop a folder or files anywhere here</b>, and each kind goes to the right block: a folder holding several kinds opens them all.</p>
              <Button variant="secondary" iconLeft={<FolderOpen size={16} />} onClick={() => dirRef.current.click()} disabled={!!busy}>Open a folder</Button>
              <p className="lv-fine">Choosing a folder may make your browser say it will “upload” the files. That is just its wording: they stay on this device.</p>
            </div>
          </div>
        )}
        {opened.has('mindray') && <div className="lv-reader" hidden={active !== 'mindray'}><MindrayLogs incoming={incoming.mindray} /></div>}
        {opened.has('umec12') && <div className="lv-reader" hidden={active !== 'umec12'}><Umec12 incoming={incoming.umec12} /></div>}
        {opened.has('pacs') && <div className="lv-reader" hidden={active !== 'pacs'}><Impax incoming={incoming.pacs} /></div>}
      </div>
    </div>
  )
}
