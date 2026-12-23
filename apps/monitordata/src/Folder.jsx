/* The patient folder on screen: the card on the start page, the line above All patients with Refresh and Import, and
   the Import dialog (Mindray's File > Import Data File). What they do is in folder.js. */
import { useState } from 'react'
import { FolderCheck, FolderOpen, RefreshCw, Usb } from 'lucide-react'
import { Alert, Button, Dialog, Spinner } from '../../../shared/ui/index.jsx'
import { findPatients, summarisePatient } from './umec/export.js'
import { itemsFromHandle, readItem } from './files.js'
import { allow, importPatient, pickFolder, sameExport } from './folder.js'
import { fmtTime } from './format.js'

const Remember = () => <p className="md-fine md-remember"><b>New export?</b> Copy the monitor’s <b>PAT</b> folder from the USB stick into this same folder, then choose <b>Refresh</b>. Or choose <b>Import</b>, which copies it for you. If Windows asks to replace files, skip them and use Import: two monitors can give different patients the same folder number.</p>

/** On the start page: open the remembered folder, or choose one. */
export function FolderCard({ home, busy, onOpen, onChoose, onForget }) {
  return (
    <div className="md-home">
      <FolderCheck size={28} aria-hidden />
      <div className="md-home-text">
        <h2>{home ? <>Patient folder: {home.name}</> : 'Keep your exports in one folder'}</h2>
        {home
          ? <Remember />
          : <>
            <p className="md-fine">Choose the folder on this computer where you keep the monitor’s exports. This browser remembers which folder it is, so next time it opens with one click, and <b>Refresh</b> shows the patients added since. It holds patient information, so choose one that only the right people can open.</p>
            <p className="md-fine"><b>Make a folder inside Documents</b>, for example “Monitor exports”. Mindray’s own folder under Program Files can’t be used, and neither can Documents or Downloads themselves or a whole drive: the browser protects them and says it “can’t open this folder”.</p>
          </>}
        <div className="md-btns">
          {home
            ? <><Button iconLeft={<FolderOpen size={16} />} onClick={onOpen} disabled={busy}>Open patient folder</Button><Button variant="ghost" onClick={onChoose} disabled={busy}>Choose another…</Button><Button variant="ghost" onClick={onForget} disabled={busy}>Forget it</Button></>
            : <Button variant="secondary" iconLeft={<FolderOpen size={16} />} onClick={onChoose} disabled={busy}>Choose patient folder…</Button>}
        </div>
      </div>
    </div>
  )
}

/** Above All patients: which folder this is, Refresh, and Import (patient folder only) or keeping it as the patient folder. */
export function FolderBar({ name, isHome, checked, busy, onRefresh, onImport, onKeep }) {
  return (
    <div className="md-folder md-noprint">
      <div className="md-folder-row">
        <FolderCheck size={18} aria-hidden />
        <span>{isHome ? 'Patient folder' : 'Folder'}: <b>{name}</b></span>
        {checked && <span className="md-fine">Checked {checked}</span>}
        <span className="md-spacer" />
        <Button size="sm" iconLeft={<RefreshCw size={15} />} onClick={onRefresh} disabled={busy}>Refresh</Button>
        {isHome
          ? <Button variant="secondary" size="sm" iconLeft={<Usb size={15} />} onClick={onImport} disabled={busy}>Import…</Button>
          : onKeep && <Button variant="secondary" size="sm" onClick={onKeep} disabled={busy} title="Open this folder with one click next time">Use as my patient folder</Button>}
      </div>
      {isHome ? <Remember /> : <p className="md-fine md-remember">Exports added to this folder show after <b>Refresh</b>.</p>}
    </div>
  )
}

/** Import: choose the USB stick's PAT folder, tick patients, copy them into the patient folder. */
export function ImportDialog({ root, list, onDone, onClose }) {
  const [rows, setRows] = useState(null) // [{ p, s, have }]
  const [ticked, setTicked] = useState(new Set())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const choose = async () => {
    setError('')
    try {
      const src = await pickFolder('umec12-export')
      if (!src) return
      setRows(null)
      if (await root.isSameEntry?.(src) || await root.resolve?.(src)) { setError('That is the patient folder itself. Choose the folder on the USB stick; anything already in the patient folder shows after Refresh.'); return }
      setBusy('Looking through the folder…')
      const found = findPatients((await itemsFromHandle(src)).items)
      if (!found.length) { setError('No uMEC12 patient data was found there. Choose the PAT folder the monitor made on the USB stick.'); return }
      const out = []
      for (const p of found) {
        setBusy(`Checking ${out.length + 1} of ${found.length}…`)
        let have = false
        for (const q of list) if (await sameExport(p, q, readItem)) { have = true; break }
        out.push({ p, have, s: await summarisePatient(p, readItem).catch(() => ({ error: 'Could not be read' })) })
      }
      setRows(out)
      setTicked(new Set(out.filter(r => !r.have).map(r => r.p.id)))
    } catch (e) { setError(`That folder couldn’t be read: ${e.message || e}`) } finally { setBusy('') }
  }
  const copy = async () => {
    setError('')
    const todo = rows.filter(r => ticked.has(r.p.id))
    let n = 0
    try {
      if (!(await allow(root, 'readwrite'))) { setError('Your browser wasn’t allowed to save in the patient folder, so nothing was copied. Choose Import again and allow it, or copy the folder there yourself and choose Refresh.'); return }
      for (const r of todo) { setBusy(`Copying ${n + 1} of ${todo.length}… Leave the USB stick in.`); await importPatient(r.p, root); n++ }
      onDone(n)
    } catch (e) {
      // what did copy is whole and in the folder; mark it so it isn't copied twice
      const done = new Set(todo.slice(0, n).map(r => r.p.id))
      setRows(rs => rs.map(r => (done.has(r.p.id) ? { ...r, have: true } : r)))
      setTicked(t => new Set([...t].filter(id => !done.has(id))))
      setError(`${n ? `${n} of ${todo.length} copied, then it stopped` : 'Nothing was copied'}: ${e.message || e}`)
    } finally { setBusy('') }
  }
  const toggle = (id) => setTicked(t => { const n = new Set(t); if (!n.delete(id)) n.add(id); return n })
  const fresh = rows?.filter(r => !r.have).length || 0
  return (
    <Dialog title="Import from a USB stick" description={`Copies patients into “${root.name}” on this computer. The USB stick is not changed, and nothing already in the folder is written over.`} onClose={() => { if (!busy) onClose() }} width={680}>
      {error && <Alert tone="critical">{error}</Alert>}
      {!rows && !busy && <p>Plug in the USB stick, then choose the <b>PAT</b> folder the monitor made on it.</p>}
      {busy && <div className="md-busy" role="status"><Spinner size={18} /> {busy}</div>}
      {rows && (
        <div className="md-table-wrap md-import">
          <table className="md-table">
            <thead><tr><th><span className="sr-only">Import</span></th><th>Name</th><th>Medical ID</th><th>Data from</th><th>Folder</th><th><span className="sr-only">Already there</span></th></tr></thead>
            <tbody>
              {rows.map(({ p, s, have }) => (
                <tr key={p.id}>
                  <td><input type="checkbox" checked={ticked.has(p.id)} disabled={have || !!busy} onChange={() => toggle(p.id)} aria-label={`Import ${s.name || p.folder}`} /></td>
                  <td>{s.name || <span className="md-fine">{s.error || 'No name entered'}</span>}</td>
                  <td>{s.medicalId}</td>
                  <td>{fmtTime(s.from, false)}</td>
                  <td className="md-fine">{p.folder}</td>
                  <td className="md-fine">{have ? 'Already in the patient folder' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && !fresh && <p className="md-fine">Everything on that stick is already in the patient folder.</p>}
      <div className="dialog-actions">
        <Button variant="ghost" onClick={onClose} disabled={!!busy}>Close</Button>
        <Button variant={rows ? 'secondary' : 'primary'} iconLeft={<FolderOpen size={16} />} onClick={choose} disabled={!!busy}>{rows ? 'Choose another…' : 'Choose the PAT folder…'}</Button>
        {rows && fresh > 0 && <Button onClick={copy} disabled={!!busy || !ticked.size}>Import {ticked.size} {ticked.size === 1 ? 'patient' : 'patients'}</Button>}
      </div>
    </Dialog>
  )
}
