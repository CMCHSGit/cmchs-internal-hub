/* Manage › Checklists: what's needed and checked for a kind of loan, shown as tick boxes on New loan once a
   device it's for is picked (ticked by the account manager, with Select all) and on its loan form, printed
   with it, such as the anaesthetic machine checklist. A checklist is for a
   demo type (or every loan), and each item names the models it's for in brackets: "Suction (A3, A7)", "Nitrous
   bottle holder (A3-A7)"; one with none is for any. A loan's form shows the items for the machines on it, and
   an anaesthetic checklist stays off a monitoring trial. The items can be pasted straight from a spreadsheet.
   Kept beside the accessory list in its document (store.jsx changeChecklists); the rules are model.js's
   checklistItemsFromText, cleanChecklists and checklistsFor. Every change is one audit line, in counts. */
import { useState } from 'react'
import { Alert, Button, Dialog, useConfirm } from '../../../shared/ui/index.jsx'
import { checklistItemsFromText, checklistText, demoTypeOptions } from './model.js'

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

export default function ManageChecklists({ s, onDone }) {
  const lists = s.checklists || []
  const [editing, setEditing] = useState(null) // a checklist being made ({ id: '' }) or changed
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [confirmDialog, confirm] = useConfirm()

  const run = async (label, fn) => {
    setBusy(label); setError('')
    try { return await fn() } catch (e) { setError(e.message || String(e)); throw e } finally { setBusy('') }
  }

  async function remove(c) {
    if (!(await confirm({ title: `Delete the checklist “${c.name}”?`, message: 'Loan forms stop showing it. Ticks already on loans stay on them, but aren’t shown or printed.', confirmLabel: 'Delete the checklist', danger: true }))) return
    try {
      await run('Saving…', () => s.changeChecklists((now) => now.filter((x) => x.id !== c.id), ['checklist_changed', 'Loan form checklist deleted', { checklists: 1 }]))
      onDone('Checklist deleted.')
    } catch { /* shown */ }
  }

  return (
    <section className="card eq-kit">
      <div className="eq-actions-row">
        <h3 className="eq-h3 eq-grow">Loan form checklists</h3>
        <Button size="sm" variant="secondary" disabled={!!busy || !s.accessoryListReady} onClick={() => setEditing({ id: '', name: '', demoType: 'Clinical Trial', items: [] })}>New checklist</Button>
      </div>
      <p className="eq-note">A checklist shows as tick boxes on New loan, as soon as a device it’s for is picked, for the account manager to tick what the loan needs (or Select all). It’s on the loan form too, printed and emailed with it with those ticked as Needed, for loans of its demo type. Each item can say which models it’s for in brackets, as in “Suction (A3, A7)”: a loan shows the items for the machines on it, and a checklist whose items all name models only shows when one of them is on the loan, so “Every loan” suits one for a kind of machine.</p>
      {error && <Alert tone="critical" title="That didn’t work">{error}</Alert>}
      {!s.accessoryListReady ? <p className="eq-note">Loading…</p> : lists.length ? (
        <ul className="eq-picklist">
          {lists.map((c) => (
            <li key={c.id} className="eq-picked">
              <span className="eq-picked-main">
                <span className="eq-strong">{c.name}</span>
                <span className="eq-small">{c.demoType ? `${c.demoType} loans` : 'Every loan'} · {plural(c.items.length, 'item')}{modelsOf(c).length ? ` · for ${modelsOf(c).join(', ')}` : ''}</span>
              </span>
              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setEditing(c)}>Change</Button>
              <Button size="sm" variant="ghost" className="eq-danger" disabled={!!busy} onClick={() => remove(c)}>Delete</Button>
            </li>
          ))}
        </ul>
      ) : <p className="data-table-empty">No checklists yet.</p>}
      {editing && <EditChecklist s={s} list={editing} lists={lists} busy={busy} onClose={() => setEditing(null)}
        onSave={async (next) => {
          await run('Saving…', () => s.changeChecklists((now) => [...now.filter((x) => x.id !== next.id), next],
            ['checklist_changed', `Loan form checklist ${editing.id ? 'changed' : 'added'}: ${plural(next.items.length, 'item')}`, { checklists: 1, items: next.items.length }]))
          setEditing(null)
          onDone(editing.id ? 'Checklist saved.' : 'Checklist added.')
        }} />}
      {confirmDialog}
    </section>
  )
}

const modelsOf = (c) => [...new Set(c.items.flatMap((i) => i.models))]

/** A checklist made or changed: its name, its demo type, and its items as text, one a line. */
function EditChecklist({ s, list, lists, busy, onClose, onSave }) {
  const [name, setName] = useState(list.name || '')
  const [demoType, setDemoType] = useState(list.demoType || '')
  const [text, setText] = useState(() => checklistText(list))
  const [problem, setProblem] = useState('')
  const items = checklistItemsFromText(text)
  const types = demoTypeOptions(s.demoTypes || [], demoType)
  async function save(ev) {
    ev.preventDefault()
    const n = name.trim().replace(/\s+/g, ' ')
    if (!n) return setProblem('Give the checklist a name.')
    if (!items.length) return setProblem('Add at least one item.')
    if (lists.some((x) => x.id !== list.id && x.name.toLowerCase() === n.toLowerCase())) return setProblem(`There’s already a checklist called ${n}.`)
    setProblem('')
    // Items keep their ids (from their text), so ticks already on loans stay with them.
    try { await onSave({ id: list.id || 'cl_' + Date.now(), name: n, demoType, items }) } catch (e) { setProblem(e.message || String(e)) }
  }
  return (
    <Dialog title={list.id ? `Change the checklist: ${list.name}` : 'New loan form checklist'} onClose={onClose} width={720}>
      <form className="eq-form" onSubmit={save}>
        <label className="field"><span className="field-label">Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Anaesthetic machine checklist" autoFocus={!list.id} /></label>
        <label className="field"><span className="field-label">For loans of this demo type</span>
          <select className="input" value={demoType} onChange={(e) => setDemoType(e.target.value)}>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
            <option value="">Every loan</option>
          </select>
        </label>
        <label className="field"><span className="field-label">Items, one a line, the models each is for in brackets</span>
          <textarea className="input eq-cl-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Scavenging unit (A3, A7)\nHoses (O2 + Nitrous + Air + AGSS) (A9, A3, A7)\nSodalime (A9, A3, A7)'} />
          <span className="eq-small">Paste the two columns from a spreadsheet, or type them. An item with no models in brackets is for every loan the checklist is for.</span>
        </label>
        {items.length > 0 && (
          <div className="eq-cl-preview">
            <span className="eq-small">{plural(items.length, 'item')}:</span>
            <ul>{items.map((i) => <li key={i.id}>{i.text}{i.models.length ? <span className="eq-small"> · {i.models.join(', ')}</span> : <span className="eq-small"> · any model</span>}</li>)}</ul>
          </div>
        )}
        {problem && <p className="eq-note eq-problem">{problem}</p>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!!busy}>{busy || (list.id ? 'Save' : 'Add the checklist')}</Button>
        </div>
      </form>
    </Dialog>
  )
}
