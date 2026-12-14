/* The panel under the header while someone edits their own toolbar (Header.jsx shows the result live above it).
   Drag a tab to reorder it; drop it onto another tab's middle to make a folder of the two (or into an existing folder);
   drag a tool out of a folder onto the edge of a tab to take it out. The small buttons do the same without dragging,
   for the keyboard. What is saved is only for this person: nobody else's toolbar changes. */
import { useState } from 'react'
import { ArrowLeft, ArrowRight, FolderPlus, FolderX, LogOut, Plus, X } from 'lucide-react'
import { CATALOGUE, byId, available } from './toolbar-layout.js'
import { MAX_ENTRIES, MAX_FOLDER_NAME, STAYS_OUT, addId, applyDrop, idsIn, isFolder, nudge, removeAt, renameFolder, takeOut, ungroup } from './toolbar-ops.js'
import Icon from './Icon.jsx'

const label = id => byId.get(id)?.label || id

function Glyph({ id, size = 16 }) {
  const e = byId.get(id)
  if (!e) return null
  return e.Glyph ? <e.Glyph size={size} aria-hidden="true" /> : <Icon name={e.icon || 'link'} size={size} />
}

/** Where on a tab the pointer is: its left edge, its right edge, or the middle. */
function zoneOf(e) {
  const r = e.currentTarget.getBoundingClientRect()
  const x = (e.clientX - r.left) / Math.max(1, r.width)
  return x < 0.28 ? 'before' : x > 0.72 ? 'after' : 'into'
}

export default function ToolbarEditor({ draft, onChange, onDone, onCancel, onReset, enquiries, busy }) {
  const items = draft.items
  const [drag, setDrag] = useState(null)   // { i, j } or { add: id }
  const [over, setOver] = useState(null)   // { i, zone }
  const set = next => onChange({ ...draft, items: next })

  const unused = CATALOGUE.filter(e => available(e.id, { enquiries }) && !idsIn(items).includes(e.id))
  const full = items.length >= MAX_ENTRIES

  function drop(i, zone) {
    if (!drag) return
    if (drag.add) {
      const withIt = addId(items, drag.add)
      if (withIt !== items) set(applyDrop(withIt, { i: withIt.length - 1 }, i, zone))
    } else set(applyDrop(items, drag, i, zone))
    setDrag(null); setOver(null)
  }

  const dragProps = (ref, i) => ({
    draggable: true,
    onDragStart: e => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', 'toolbar') } catch { /* some browsers refuse */ } setDrag(ref) },
    onDragEnd: () => { setDrag(null); setOver(null) },
  })
  const targetProps = i => ({
    onDragOver: e => { if (!drag) return; e.preventDefault(); const zone = zoneOf(e); if (over?.i !== i || over.zone !== zone) setOver({ i, zone }) },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(o => (o?.i === i ? null : o)) },
    onDrop: e => { e.preventDefault(); drop(i, zoneOf(e)) },
  })

  return (
    <section className="tbe" aria-label="Edit your toolbar">
      <div className="tbe-inner">
        <p className="tbe-help">
          <strong>Edit your toolbar.</strong> Drag a tab to move it; drop it on the middle of another to make a folder. Only you see this.
        </p>

        <ul className="tbe-row" aria-label="Your toolbar, in order">
          {items.map((e, i) => {
            const hint = over?.i === i && drag && !(drag.j == null && drag.i === i) ? ` tbe-over-${over.zone}` : ''
            if (isFolder(e)) {
              return (
                <li key={'f' + i} className={`tbe-chip tbe-folder${hint}`} {...dragProps({ i }, i)} {...targetProps(i)}>
                  <div className="tbe-folder-head">
                    <input className="tbe-name" value={e.folder} maxLength={MAX_FOLDER_NAME} aria-label="Folder name"
                      onChange={ev => set(renameFolder(items, i, ev.target.value))} onBlur={() => e.folder.trim() || set(renameFolder(items, i, 'Folder'))} />
                    <button type="button" className="tbe-mini" title="Move left" aria-label={`Move folder ${e.folder} left`} disabled={i === 0} onClick={() => set(nudge(items, { i }, -1))}><ArrowLeft size={14} /></button>
                    <button type="button" className="tbe-mini" title="Move right" aria-label={`Move folder ${e.folder} right`} disabled={i === items.length - 1} onClick={() => set(nudge(items, { i }, 1))}><ArrowRight size={14} /></button>
                    <button type="button" className="tbe-mini" title="Break up the folder" aria-label={`Break up folder ${e.folder}`} onClick={() => set(ungroup(items, i))}><FolderX size={14} /></button>
                  </div>
                  <ul className="tbe-kids">
                    {e.items.map((id, j) => (
                      <li key={id} className="tbe-kid" {...dragProps({ i, j }, i)}>
                        <Glyph id={id} size={14} /><span>{label(id)}</span>
                        <button type="button" className="tbe-mini" title="Move left" aria-label={`Move ${label(id)} earlier in the folder`} disabled={j === 0} onClick={() => set(nudge(items, { i, j }, -1))}><ArrowLeft size={12} /></button>
                        <button type="button" className="tbe-mini" title="Move right" aria-label={`Move ${label(id)} later in the folder`} disabled={j === e.items.length - 1} onClick={() => set(nudge(items, { i, j }, 1))}><ArrowRight size={12} /></button>
                        <button type="button" className="tbe-mini" title="Take out of the folder" aria-label={`Take ${label(id)} out of the folder`} onClick={() => set(takeOut(items, { i, j }))}><LogOut size={12} /></button>
                        <button type="button" className="tbe-mini" title="Remove from the toolbar" aria-label={`Remove ${label(id)} from the toolbar`} onClick={() => set(removeAt(items, { i, j }))}><X size={12} /></button>
                      </li>
                    ))}
                  </ul>
                </li>
              )
            }
            const next = items[i + 1]
            const canGroup = !STAYS_OUT.includes(e) && next !== undefined && !STAYS_OUT.includes(next)
            return (
              <li key={e} className={`tbe-chip${hint}`} {...dragProps({ i }, i)} {...targetProps(i)}>
                <Glyph id={e} /><span>{label(e)}</span>
                <button type="button" className="tbe-mini" title="Move left" aria-label={`Move ${label(e)} left`} disabled={i === 0} onClick={() => set(nudge(items, { i }, -1))}><ArrowLeft size={14} /></button>
                <button type="button" className="tbe-mini" title="Move right" aria-label={`Move ${label(e)} right`} disabled={i === items.length - 1} onClick={() => set(nudge(items, { i }, 1))}><ArrowRight size={14} /></button>
                {canGroup && <button type="button" className="tbe-mini" title={`Put in a folder with ${isFolder(next) ? next.folder : label(next)}`} aria-label={`Put ${label(e)} in a folder with the next one`} onClick={() => set(applyDrop(items, { i }, i + 1, 'into'))}><FolderPlus size={14} /></button>}
                <button type="button" className="tbe-mini" title="Remove from the toolbar" aria-label={`Remove ${label(e)} from the toolbar`} onClick={() => set(removeAt(items, { i }))}><X size={14} /></button>
              </li>
            )
          })}
          {!items.length && <li className="tbe-empty">Nothing on the toolbar. Add something below.</li>}
        </ul>

        {unused.length > 0 && (
          <div className="tbe-add">
            <span className="tbe-add-title">Add to the toolbar</span>
            <ul className="tbe-add-list">
              {unused.map(e => (
                <li key={e.id}>
                  <button type="button" className="tbe-add-btn" disabled={full} draggable
                    onDragStart={ev => { ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', 'toolbar') } catch { /* some browsers refuse */ } setDrag({ add: e.id }) }}
                    onDragEnd={() => { setDrag(null); setOver(null) }}
                    onClick={() => set(addId(items, e.id))}>
                    <Plus size={14} aria-hidden="true" /><Glyph id={e.id} size={14} />{e.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="tbe-opts">
          <label><input type="checkbox" checked={draft.search === 'icon'} onChange={ev => onChange({ ...draft, search: ev.target.checked ? 'icon' : 'box' })} /> Search as just an icon</label>
          <label><input type="checkbox" checked={draft.account === 'icon'} onChange={ev => onChange({ ...draft, account: ev.target.checked ? 'icon' : 'full' })} /> Show me as just my initials</label>
        </div>

        <div className="tbe-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={onDone} disabled={busy}>Done</button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-sm btn-ghost tbe-reset" onClick={onReset} disabled={busy}>Back to the standard toolbar</button>
        </div>
      </div>
    </section>
  )
}
