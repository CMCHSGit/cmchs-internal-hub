/* A loan's accessories (cuffs, sensors, lead sets…) by code and quantity, in place of typing them into the
   notes. Optional: New loan and the loan form show an Add accessories button (AccessoriesSwitch), and the
   list only once it's pressed; Remove accessories takes them off again. A loan with none shows nothing anywhere.

   AccessoryEditor  the list being made or changed. "Choose an accessory" opens the accessory list (Manage ›
                    Accessories, s.accessoryList; model.js accessoryChoices): those that fit the loan's
                    monitors first, then by group; typing narrows it. Picking one adds its code and name; a
                    line from the list shows them as text, so nobody retypes them. Something not on the list
                    can still be added as typed (and then edited); saved with a name, it goes on the list too
                    (store.jsx listTypedAccessories), so it's there to choose next time. Quantities with − and +; "As the last ePM
                    12M loan" adds that loan's list. "Choose a grouping" narrows the list to one of its groups
                    (Anaesthesia Accessories, ECG…; accessoryGroups), × or All groupings for the whole list
                    again; then options within it, read from the names (ECG: 3-lead, 5-lead, 12-lead; Adult,
                    Paediatric, Neonatal; Clip or Snap…; model.js accessoryFacets), each a tap to choose and
                    again to take off, with how many it would show. Sets (Manage › Accessories) aren't offered here since 17 Dec 2026: each loan's
                    accessories are different (Peter). model.js addSet / hasSet / removeSet are kept for if
                    they come back.
   AccessoryList    the list on a loan card, read only.
   AccessoryNotesHint  under a notes box: accessories written in the notes (model.js accessoryWordsIn) belong
                    in the accessory list, so they're packed, printed and checked back; a button to go there. */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Minus, Plus, X } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { accessoryCatalogue, accessoryChoices, accessoryFacets, accessoryGroups, accessoryWordsIn, chooseFacet, cleanAccessories, lastAccessoriesFor, listedAccessory } from './model.js'

const SHOW_MAX = 200 // options drawn at once; typing narrows the rest

export function AccessoryEditor({ value = [], onChange, s, models = [], notKey = '' }) {
  const list = s.accessoryList || []
  const catalogue = useMemo(() => accessoryCatalogue(s.loanDocs, list), [s.loanDocs, list])
  const [q, setQ] = useState('')
  // A grouping chosen (Anaesthesia Accessories, ECG…): the list shows only it; '' for the whole list.
  const [group, setGroup] = useState('')
  const groups = useMemo(() => accessoryGroups(catalogue), [catalogue])
  // Options chosen within it ({ leads: '3', patient: 'neo' }), and those it offers.
  const [tags, setTags] = useState({})
  const facets = useMemo(() => accessoryFacets(catalogue, group, tags), [catalogue, group, tags])
  const chosen = facets.flatMap((f) => f.values.filter((v) => tags[f.key] === v.value).map((v) => v.label))
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef(null), input = useRef(null)
  const menuId = useId()
  const sections = useMemo(() => accessoryChoices(catalogue, q, { models, group, tags }), [catalogue, q, models, group, tags])
  // The list opens on what's chosen; the box isn't focused, so a phone's keyboard doesn't cover it.
  const chooseGroup = (g) => { setGroup(g); setTags({}); setActive(0); setOpen(!!g) }
  const pickFacet = (key, value) => { setTags((t) => chooseFacet(t, key, value)); setActive(0); setOpen(true) }
  const flat = useMemo(() => sections.flatMap((sec) => sec.items).slice(0, SHOW_MAX), [sections])
  const total = sections.reduce((n, sec) => n + sec.items.length, 0)
  // One button a model on the loan: the accessories the newest loan with that model had.
  const lastSets = useMemo(() => [...new Set(models.filter(Boolean))]
    .map((m) => ({ model: m, last: lastAccessoriesFor(m, s.loanDocs, { not: notKey }) })).filter((x) => x.last), [models, s.loanDocs, notKey])

  // A tap anywhere else closes the list.
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const add = (lines) => { onChange(cleanAccessories([...value, ...lines])) }
  const pick = (a) => { add([{ code: a.code, name: a.name, qty: 1 }]); setQ(''); setOpen(false); setActive(0) }
  // Not on the list: what was typed, with a digit in it a code, else a name.
  const addTyped = () => { const t = q.trim(); if (!t) return; add([/\d/.test(t) ? { code: t, name: '' } : { code: '', name: t }]); setQ(''); setOpen(false) }
  const setRow = (i, patch) => onChange(value.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const qty = (n) => Math.min(999, Math.max(1, Math.round(Number(n) || 1)))
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(flat.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false) } }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && flat[active]) pick(flat[active]); else if (q.trim()) addTyped(); else setOpen(true) }
  }
  let n = -1 // each option's place in `flat`, for the keyboard

  return (
    <div className="eq-acc">
      {lastSets.length > 0 && (
        <div className="eq-acc-sets">
          {lastSets.map((x) => (
            <button key={x.model} type="button" className="tag" onClick={() => add(x.last.accessories)} title={`From ${x.last.loanTo}`}>
              <Plus size={12} aria-hidden="true" /> As the last {x.model} loan ({x.last.accessories.length})
            </button>
          ))}
        </div>
      )}
      {value.length > 0 && (
        <table className="eq-acc-table">
          <thead><tr><th>Code</th><th>Accessory</th><th className="eq-acc-qty">Qty</th><th aria-label="Remove" /></tr></thead>
          <tbody>
            {value.map((a, i) => {
              const listed = listedAccessory(a, list)
              return (
                <tr key={i}>
                  {listed ? (
                    <>
                      <td className="eq-mono eq-acc-fixed">{a.code}</td>
                      <td className="eq-acc-fixed">{a.name || listed.name}{a.stock ? <span className="eq-small">{a.stock} from stock</span> : null}</td>
                    </>
                  ) : (
                    <>
                      <td><input className="input eq-mono" value={a.code} onChange={(e) => setRow(i, { code: e.target.value })} aria-label={`Code, line ${i + 1}`} /></td>
                      <td><input className="input" value={a.name} onChange={(e) => setRow(i, { name: e.target.value })} aria-label={`Accessory, line ${i + 1}`} />
                        <span className="eq-small">{String(a.name || '').trim() ? 'New: it goes on the accessory list when this is saved' : 'New: give it a name and it goes on the accessory list'}</span></td>
                    </>
                  )}
                  <td className="eq-acc-qty">
                    <span className="eq-acc-step">
                      <button type="button" className="icon-btn icon-btn-sm" aria-label="One fewer" onClick={() => setRow(i, { qty: qty((a.qty || 1) - 1) })}><Minus size={14} /></button>
                      <input className="input" inputMode="numeric" value={a.qty} onChange={(e) => setRow(i, { qty: e.target.value.replace(/\D/g, '') })} onBlur={() => setRow(i, { qty: qty(a.qty) })} aria-label={`Quantity, line ${i + 1}`} />
                      <button type="button" className="icon-btn icon-btn-sm" aria-label="One more" onClick={() => setRow(i, { qty: qty((Number(a.qty) || 1) + 1) })}><Plus size={14} /></button>
                    </span>
                  </td>
                  <td><button type="button" className="icon-btn icon-btn-sm" aria-label={`Take ${a.code || a.name} off`} onClick={() => onChange(value.filter((_, j) => j !== i))}><X size={14} /></button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="eq-acc-pick" ref={box}>
        {groups.length > 1 && (
          <div className="eq-acc-group">
            <label className="eq-small eq-acc-sets-label" htmlFor={`${menuId}-group`}>Choose a grouping:</label>
            <span className="eq-acc-group-pick">
              <select id={`${menuId}-group`} className={`input eq-acc-group-select${group ? ' eq-acc-group-on' : ''}`} value={group} onChange={(e) => chooseGroup(e.target.value)}>
                <option value="">All groupings</option>
                {groups.map((x) => <option key={x.group} value={x.group}>{x.group} ({x.count})</option>)}
              </select>
              {group && <button type="button" className="icon-btn icon-btn-sm" aria-label="Show all groupings" title="All groupings" onClick={() => chooseGroup('')}><X size={14} /></button>}
            </span>
          </div>
        )}
        {facets.length > 0 && (
          <div className="eq-acc-facets" role="group" aria-label={`Narrow ${group}`}>
            {facets.map((f) => (
              <div key={f.key} className="eq-acc-facet">
                <span className="eq-small eq-acc-facet-label">{f.label}:</span>
                {f.values.map((v) => { const on = tags[f.key] === v.value; return (
                  <button key={v.value} type="button" className={`tag eq-acc-facet-chip${on ? ' tag-selected' : ''}`} aria-pressed={on}
                    disabled={!on && !v.count} onClick={() => pickFacet(f.key, v.value)}
                    title={on ? `Take ${v.label} off` : `${v.count} ${v.count === 1 ? 'accessory' : 'accessories'}`}>
                    {v.label} <span className="eq-acc-facet-n">{v.count}</span>{on && <X size={12} aria-hidden="true" />}
                  </button>
                ) })}
              </div>
            ))}
          </div>
        )}
        <div className="eq-acc-combo">
          <input ref={input} className="input" value={q} role="combobox" aria-expanded={open} aria-controls={menuId} aria-autocomplete="list"
            aria-activedescendant={open && flat[active] ? `${menuId}-${active}` : undefined}
            placeholder={group ? `Choose from ${[group, ...chosen].join(', ')}…` : list.length ? 'Choose an accessory…' : 'Accessory code or name, e.g. cuff'} aria-label="Add an accessory"
            onFocus={() => { if (list.length) setOpen(true) }} onClick={() => setOpen(true)}
            onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0) }} onKeyDown={onKey} />
          <button type="button" className="icon-btn eq-acc-toggle" aria-label={open ? 'Close the accessory list' : 'Open the accessory list'} onClick={() => { setOpen((o) => !o); input.current?.focus() }}>
            <ChevronDown size={18} className={open ? 'eq-kit-chev eq-kit-chev-open' : 'eq-kit-chev'} />
          </button>
        </div>
        {open && (
          <div className="eq-acc-menu" id={menuId} role="listbox" aria-label="Accessories">
            {sections.map((sec) => {
              const items = sec.items.filter(() => n + 1 < SHOW_MAX)
              if (!items.length) return null
              return (
                <div key={sec.title} role="group" aria-label={sec.title}>
                  <div className="eq-acc-menu-head">{sec.title}</div>
                  {items.map((a) => {
                    n++
                    const i = n
                    return (
                      <button key={a.code || a.name} id={`${menuId}-${i}`} type="button" role="option" aria-selected={i === active}
                        className={`eq-acc-opt${i === active ? ' eq-acc-opt-on' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pick(a)}>
                        <span className="eq-acc-opt-name">{a.name || a.code}</span>
                        <span className="eq-small">{[a.code, a.alts?.length ? 'also ' + a.alts.join(', ') : '', a.models?.length ? 'fits ' + a.models.join(', ') : '', a.uses ? `on ${a.uses} loan${a.uses === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
            {total > SHOW_MAX && <p className="eq-note eq-acc-menu-note">{total - SHOW_MAX} more: type to narrow the list.</p>}
            {!total && <p className="eq-note eq-acc-menu-note">{list.length ? (group ? `Nothing in ${[group, ...chosen].join(', ')} matches.` : 'Nothing on the list matches.') : 'There’s no accessory list yet: it’s kept in Manage, Accessories.'}</p>}
            {q.trim() && <button type="button" className="eq-acc-opt eq-acc-other" onClick={addTyped}>Not on the list: add “{q.trim()}” (it goes on the list too)</button>}
          </div>
        )}
      </div>
    </div>
  )
}

export function AccessoryList({ list = [] }) {
  const acc = cleanAccessories(list)
  if (!acc.length) return null
  const fromStock = acc.some((a) => a.stock) // lines recorded from the Stock tab (model.js stockOnLoan)
  return (
    <table className="eq-acc-table eq-acc-view">
      <thead><tr><th>Accessory code</th><th>Accessory</th><th className="eq-acc-qty">Qty</th>{fromStock && <th className="eq-acc-qty" title="How many of the Qty were taken out of stock">From stock</th>}</tr></thead>
      <tbody>{acc.map((a, i) => <tr key={i}><td className="eq-mono">{a.code}</td><td>{a.name}</td><td className="eq-acc-qty">{a.qty}</td>{fromStock && <td className="eq-acc-qty">{a.stock || ''}</td>}</tr>)}</tbody>
    </table>
  )
}

/**
 * Accessories are optional: an Add accessories button until they're wanted, then the list (children) with a
 * Remove accessories button. Removing leaves what was added in the box's state, so Add brings it back; the
 * loan saves none while they're off. `title` is shown above the list where nothing else names it (the loan form).
 */
export function AccessoriesSwitch({ on, onChange, title = '', children }) {
  if (!on) {
    return (
      <div className="eq-acc-add">
        <Button variant="secondary" size="sm" iconLeft={<Plus size={16} aria-hidden="true" />} onClick={() => onChange(true)}>Add accessories</Button>
        <span className="eq-small">Cuffs, sensors, leads… by code and quantity</span>
      </div>
    )
  }
  return (
    <>
      <div className="eq-acc-head">
        {title ? <span className="field-label">{title}</span> : <span className="eq-small">Cuffs, sensors, leads… by code and quantity</span>}
        <Button variant="ghost" size="sm" iconLeft={<X size={14} aria-hidden="true" />} onClick={() => onChange(false)}>Remove accessories</Button>
      </div>
      {children}
    </>
  )
}

/** Under a notes box. Always a short pointer; when the notes name accessories, which ones, and a button to add them properly. */
export function AccessoryNotesHint({ text, onUse, useLabel = 'Add them as accessories' }) {
  const words = accessoryWordsIn(text)
  if (!words.length) return <span className="eq-small">Accessories (cuffs, sensors, leads…) go in Accessories, by code and quantity, not here.</span>
  return (
    <span className="eq-small eq-acc-hint">
      These notes mention {words.join(', ')}. Accessories go in Accessories, by code and quantity, so they’re packed, printed and checked back.
      {onUse && <> <button type="button" className="eq-linkbtn" onClick={onUse}>{useLabel}</button></>}
    </span>
  )
}
