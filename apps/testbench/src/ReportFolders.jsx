/* Report folders: on this laptop, which folder a customer's test reports are saved into. Chosen here, or the first
   time Attach meets a customer that has none. Kept on this laptop only (reportFolders.js). */
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../../shared/ui/index.jsx'
import { logActivity } from '../../../shared/activity.js'
import { watchCustomers } from './newequip/customers-firebase.js'
import { folderKey, idbFolders, savedFolder } from './reportFolders.js'

const canPick = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

export default function ReportFolders() {
  const store = useMemo(() => idbFolders(), [])
  const [customers, setCustomers] = useState([])
  const [rows, setRows] = useState([])
  const [q, setQ] = useState('')
  const [extra, setExtra] = useState('')
  const [note, setNote] = useState({ text: '', tone: 'info' })
  const [busy, setBusy] = useState(false)

  const reload = () => store.list().then(setRows).catch(() => setRows([]))
  useEffect(() => { reload() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => watchCustomers(({ customers: list }) => setCustomers(list || []), () => setCustomers([])), [])

  const names = useMemo(() => {
    const byKey = new Map()
    for (const c of customers) if (folderKey(c.name)) byKey.set(folderKey(c.name), c.name)
    for (const r of rows) if (!byKey.has(r.key)) byKey.set(r.key, r.name)
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return [...byKey.values()]
      .filter((n) => words.every((w) => n.toLowerCase().includes(w)))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  }, [customers, rows, q])

  async function choose(name) {
    const called = String(name || '').trim()
    if (!called || !canPick) return
    setBusy(true); setNote({ text: '', tone: 'info' })
    try {
      const start = savedFolder(rows, called)?.handle || 'documents'
      const handle = await window.showDirectoryPicker({ id: `chs-bench-cust-${folderKey(called).slice(0, 40)}`, mode: 'readwrite', startIn: start })
      await store.put(called, handle)
      await reload()
      logActivity(null, 'Set a customer report folder on this laptop', { app: 'testbench' })
      setNote({ text: `${called} files reports into “${handle.name}” on this laptop.`, tone: 'success' })
      setExtra('')
    } catch (e) {
      if (e?.name !== 'AbortError') setNote({ text: 'The folder wasn’t kept: ' + (e?.message || e), tone: 'warning' })
    } finally { setBusy(false) }
  }

  async function clear(name) {
    setBusy(true)
    try {
      await store.remove(name)
      await reload()
      logActivity(null, 'Cleared a customer report folder on this laptop', { app: 'testbench' })
    } catch (e) { setNote({ text: e?.message || 'Couldn’t clear that folder.', tone: 'warning' }) }
    finally { setBusy(false) }
  }

  return (
    <div className="tb-reports">
      <h2 className="tb-sec-title">Report folders</h2>
      <p className="tb-muted">Each customer’s reports for a year are filed in that year’s folder, for example their 2026 folder. Choose that folder here. It stays on this laptop: another laptop chooses its own. Attaching reports saves them into a folder named with the sale’s PO number, inside this year folder. The PO number is entered on the test. A customer with no year folder yet is asked for one then. When the year changes, choose the new year’s folder.</p>
      {!canPick && <p className="tb-note tb-note-warning">This browser can’t choose a folder. Use Chrome or Edge.</p>}
      <div className="tb-filters">
        <label>Find a customer
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer name" />
        </label>
        <label>A customer who isn’t in the list
          <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Customer name, as it is on the test" />
        </label>
        <Button variant="secondary" disabled={busy || !canPick || !extra.trim()} onClick={() => choose(extra)}>Choose their year folder…</Button>
      </div>
      {names.length === 0 ? (
        <p className="tb-empty">{q ? 'No customer matches that.' : 'No customers yet. Add one above, or add customer folders on the Customers tab.'}</p>
      ) : (
        <div className="tb-sec">
          {names.map((name) => {
            const row = savedFolder(rows, name)
            return (
              <div key={folderKey(name)} className="tb-test">
                <div className="tb-test-main">
                  <div className="tb-test-title"><strong>{name}</strong></div>
                  <div className="tb-muted">{row?.handle?.name ? `This laptop files reports into “${row.handle.name}”.` : 'No year folder on this laptop yet.'}</div>
                </div>
                <div className="tb-actions">
                  <Button variant="secondary" size="sm" disabled={busy || !canPick} onClick={() => choose(name)}>{row ? 'Change year folder…' : 'Choose year folder…'}</Button>
                  {row && <Button variant="ghost" size="sm" disabled={busy} onClick={() => clear(name)}>Clear</Button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {note.text && <p className={`tb-note tb-note-${note.tone}`} role="status">{note.text}</p>}
    </div>
  )
}
