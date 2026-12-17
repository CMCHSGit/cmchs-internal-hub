/* What can be done to a loan, under its devices on an open loan card, as
   the old card's buttons: testing and dispatch (buildReadinessButtons),
   Extend, Return to active, Return items, Make long-term, the loan form,
   Add items, Transfer (to another loan, or a new one), Copy (a new loan
   with the same devices), Accessories (its accessory list, by code and
   quantity, changed without opening the form), Delivery truck (Trucks.jsx:
   ask Deliveries for a truck at its start or end), Edit and Delete. */
import AutoText from './AutoText.jsx'
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, FileText } from 'lucide-react'
import { Alert, Button, Dialog, useConfirm } from '../../../shared/ui/index.jsx'
import AssetPicker from './AssetPicker.jsx'
import LoanForm from './LoanForm.jsx'
import TestReports from './TestReports.jsx'
import { TruckDialog } from './Trucks.jsx'
import { AccessoryEditor, AccessoryNotesHint } from './Accessories.jsx'
import { useNarrow } from './useNarrow.js'
import { addedText, canExtend, cleanAccessories, decodeQueue, demoTypeOptions, formItems, handoverFor, jobNumber, linkTarget, jobOf, loanLabel, managerEmail, matchLoan, transferTargets, loanDocKey, editProblem, extendProblem, fmtDate, fmtWhen, nzNow, nzStampAt, readinessButtons, readinessKey, returnToActiveProblem, suggestedReturnDate } from './model.js'

const LABEL = { tested: 'tested', dispatched: 'dispatched', noTestRequired: 'no test required' }

export default function LoanActions({ g, s, trips = [], all = [], go, onDone, start = null, onStarted }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(null) // 'tested' | 'dispatched' | 'extend' | 'return' | 'longTerm' | 'active' | 'edit' | 'delete' | 'form' | 'add' | 'transfer' | 'reports' | 'job' | 'truck'
  const [confirmDialog, confirm] = useConfirm()
  const narrow = useNarrow()
  const [more, setMore] = useState(false) // the less-used buttons, on a phone
  // Opened from a link (?return=, ?extend=, ?reassign=): straight to that action, once.
  const [preset, setPreset] = useState(null)
  useEffect(() => {
    if (!start?.act) return
    if (['return', 'extend', 'transfer', 'handover'].includes(start.act)) { setAsking(start.act); setPreset(start) }
    onStarted?.()
  }, [start?.act]) // eslint-disable-line react-hooks/exhaustive-deps
  const rb = readinessButtons(g, { loanMeta: s.loanMeta, today: s.today })
  // Several loans hold devices a loan is waiting for: once this one is moved, on to the next (preset.queue, from reassignParams).
  function nextHolder(target) {
    const [next, ...rest] = decodeQueue(preset?.queue)
    if (!go || !next) return
    go('loans', { open: next.key, act: 'transfer', to: preset.to || target.kind + ':' + target.key, nos: next.nos, ...(rest.length ? { queue: JSON.stringify(rest.map((x) => [x.key, x.nos])) } : {}) })
  }

  // One change at a time; data-working holds off the app's update reload meanwhile.
  async function run(fn, done) {
    setBusy(true); setError('')
    try { const r = await fn(); setAsking(null); onDone?.(typeof done === 'function' ? done(r) : done); return true } catch (e) { setError(e.message || String(e)); return false } finally { setBusy(false) }
  }
  const undo = async (field, at) => {
    if (!(await confirm({ title: `Clear “${LABEL[field]}”?`, message: `${g.loanTo}: marked ${LABEL[field]}${at ? ' ' + fmtWhen(at) : ''}. Clear it?`, confirmLabel: 'Clear it' }))) return
    run(() => s.setReadiness(g, field, false), `${g.loanTo}: no longer marked ${LABEL[field]}.`)
  }

  const readiness = (rb.noTestRequired || rb.skip || rb.tested || rb.dispatched) && (
    <div className="eq-actions-row" role="group" aria-label="Testing and dispatch">
      {rb.noTestRequired && <Button size="sm" variant="secondary" disabled={busy} onClick={() => undo('noTestRequired')}>— No test required</Button>}
      {rb.skip && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => s.setReadiness(g, 'noTestRequired', true), `${g.loanTo}: no test required.`)}>— Skip testing</Button>}
      {rb.tested && (rb.tested.on
        ? <Button size="sm" variant="secondary" className="eq-done" disabled={busy} onClick={() => undo('tested', rb.tested.at)}>✔ Tested{rb.tested.at && <span className="eq-when">{fmtWhen(rb.tested.at)}</span>}</Button>
        : <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('tested')}>○ Mark tested</Button>)}
      {rb.dispatched && (rb.dispatched.on
        ? <Button size="sm" variant="secondary" className="eq-done" disabled={busy} onClick={() => undo('dispatched', rb.dispatched.at)}>Dispatched{rb.dispatched.at && <span className="eq-when">{fmtWhen(rb.dispatched.at)}</span>}</Button>
        : <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('dispatched')}>Mark dispatched</Button>)}
    </div>
  )

  // Every button, by name. A desktop shows them in one row; a phone shows the ones used on site as big buttons in two
  // columns, and the rest under "More" (a loan's own page is where an account manager mostly returns, extends, adds and transfers).
  const reassignNeeded = go && (g.pending || []).length > 0 && g.startDate && g.startDate <= s.today
  // Its start has come and devices it waits on are on earlier loans: one confirm moves the ones the account manager has.
  const ho = handoverFor(g, all, s.equipment, s.today)
  const hasItems = g.kind !== 'booking' && g.items.length > 0
  const docKey = g.kind === 'booking' ? g.batchId : loanDocKey(g)
  const accCount = cleanAccessories((s.loanDocs?.[docKey] || g.doc)?.accessories).length
  const btn = {
    extend: canExtend(g) && <Button key="extend" size="sm" disabled={busy} onClick={() => setAsking('extend')}>Extend</Button>,
    return: hasItems && <Button key="return" size="sm" variant="secondary" className="eq-return-btn" disabled={busy} onClick={() => setAsking('return')}>Return items</Button>,
    form: <Button key="form" size="sm" iconLeft={<FileText size={14} />} className="eq-loanform-btn" disabled={busy} onClick={() => setAsking('form')}>Loan form</Button>,
    add: <Button key="add" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('add')}>Add items</Button>,
    accessories: docKey && <Button key="accessories" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('accessories')}>{accCount ? `Accessories (${accCount})` : 'Accessories'}</Button>,
    transfer: hasItems && <Button key="transfer" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('transfer')}>Transfer</Button>,
    edit: <Button key="edit" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('edit')}>Edit</Button>,
    active: g.kind === 'loan' && g.longTerm && <Button key="active" size="sm" disabled={busy} onClick={() => setAsking('active')}>Return to active</Button>,
    longTerm: g.kind !== 'booking' && !g.longTerm && g.items.length > 0 && <Button key="longTerm" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('longTerm')}>Make long-term</Button>,
    // Marked once the loan has any (old: the Reports button turned green).
    reports: (s.reportKeys || []).includes(readinessKey(g))
      ? <Button key="reports" size="sm" variant="secondary" className="eq-has-reports" disabled={busy} onClick={() => setAsking('reports')}>✔ Test reports</Button>
      : <Button key="reports" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('reports')}>Test reports</Button>,
    handover: ho.due && <Button key="handover" size="sm" disabled={busy} onClick={() => setAsking('handover')}>I have the devices ({ho.count})</Button>,
    // Still waiting on devices once its start has come: Transfer on the loan holding them, ready (old: Reassign / transfer, openStuckLoanReassign).
    reassign: reassignNeeded && (
      <Button key="reassign" size="sm" variant="secondary" disabled={busy} onClick={() => {
        const t = linkTarget('?reassign=' + encodeURIComponent(g.batchId), { needsReassign: all || [], current: [], longTerm: [], upcoming: [] }, s.upcoming, s.equipment)
        if (t?.params?.act === 'transfer') go(t.view, t.params); else onDone?.(t?.note || `Nothing is holding up ${g.loanTo} any more.`)
      }}>Reassign / transfer</Button>
    ),
    copy: hasItems && go && <Button key="copy" size="sm" variant="secondary" disabled={busy} onClick={() => go('new', { copy: g.kind + ':' + g.key })}>Copy</Button>,
    // Only a loan with a BatchID: a trip names its loan by it (loans from before BatchIDs can use New delivery in Deliveries).
    truck: g.batchId && <Button key="truck" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking('truck')}>{trips.length ? `Delivery truck (${trips.length})` : 'Delivery truck'}</Button>,
    job: g.kind !== 'booking' && <Button key="job" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking('job')}>Job number</Button>,
    delete: <Button key="delete" size="sm" variant="ghost" className="eq-danger" disabled={busy} onClick={() => setAsking('delete')}>{g.kind === 'booking' ? 'Cancel booking' : 'Delete'}</Button>,
  }
  const pick = (names) => names.map((n) => btn[n]).filter(Boolean)
  const main = pick(['handover', 'reassign', 'extend', 'return', 'transfer', 'add', 'accessories', 'active', 'form'])
  const rest = pick(['truck', 'edit', 'longTerm', 'reports', 'copy', 'job', 'delete'])

  return (
    <div className="eq-actions" data-working={busy ? '' : undefined}>
      {narrow ? (
        <>
          <div className="eq-actions-row eq-actions-main">{main}</div>
          {readiness}
          <button type="button" className="eq-more-btn" aria-expanded={more} onClick={() => setMore((m) => !m)}>{more ? 'Fewer actions' : 'More actions'} {more ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}</button>
          {more && <div className="eq-actions-row eq-actions-main eq-actions-rest">{rest}</div>}
        </>
      ) : (
        <>
          <div className="eq-actions-row">{[...pick(['handover', 'extend', 'return']), btn.form, ...pick(['add', 'accessories', 'transfer', 'truck', 'edit', 'active', 'longTerm', 'reports', 'reassign', 'copy', 'job']), btn.delete]}</div>
          {readiness}
        </>
      )}
      {error && <Alert tone="critical" title="Not saved">{error}</Alert>}

      {(asking === 'tested' || asking === 'dispatched') && (
        <WhenDialog g={g} field={asking} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(at) => run(() => s.setReadiness(g, asking, true, at), `${g.loanTo}: marked ${LABEL[asking]}.`)} />
      )}
      {asking === 'extend' && (
        <ExtendDialog g={g} today={s.today} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(d) => run(() => s.extendLoan(g, d), `${g.loanTo}: extended to ${fmtDate(d)}.`)} />
      )}
      {asking === 'return' && (
        <ReturnDialog g={g} preset={preset} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(ids) => run(() => s.returnItems(g, ids), (r) => returnedText(g, r))} />
      )}
      {asking === 'longTerm' && (
        <LongTermDialog g={g} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={() => run(() => s.makeLongTerm(g), `${g.loanTo} is now a long-term loan.`)} />
      )}
      {asking === 'active' && (
        <ActiveDialog g={g} today={s.today} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(d) => run(() => s.returnToActive(g, d), `${g.loanTo} is back on active loans, due ${fmtDate(d)}.`)} />
      )}
      {asking === 'form' && (() => {
        const key = g.kind === 'booking' ? g.batchId : loanDocKey(g)
        const doc = s.loanDocs?.[key] || g.doc || null
        // Its account manager's own email from the team, never a customer's (the old one took the loan's own first).
        const email = managerEmail(g.am, g.items[0]?.BorrowerEmail || g.email, s.managers || [])
        return (
          <LoanForm s={s} docKey={key} doc={doc} items={formItems(g, s.equipment)}
            info={{ loanTo: g.loanTo, location: g.location, startDate: g.startDate, endDate: g.endDate, accountManager: g.am, longTerm: !!g.longTerm, email, jobType: doc?.jobType, demoType: doc?.demoType, island: doc?.island, contactNumber: doc?.contactNumber }}
            onClose={() => setAsking(null)} onDone={(msg) => { setAsking(null); onDone?.(msg) }} />
        )
      })()}
      {asking === 'reports' && <TestReports s={s} g={g} onClose={() => setAsking(null)} />}
      {asking === 'truck' && <TruckDialog g={g} s={s} trips={trips} onClose={() => setAsking(null)} onDone={(msg) => { setAsking(null); onDone?.(msg) }} />}
      {asking === 'job' && (
        <JobDialog g={g} current={jobNumber((s.loanDocs?.[loanDocKey(g)] || g.doc)?.simproJobId)} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(n) => run(() => s.setJobNumber(loanDocKey(g), n, g.loanTo), n == null ? `Job number cleared for ${g.loanTo}.` : `Job #${n} linked to ${g.loanTo}.`)} />
      )}
      {asking === 'add' && (
        <AddDialog g={g} s={s} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(nos) => run(() => s.addItems(g, nos), (r) => addedText(g, r))} />
      )}
      {asking === 'handover' && (
        <HandoverDialog g={g} groups={ho.groups} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(picks) => run(() => s.handover(g, picks), (r) => `${plural(r.moved, 'item', 'items')} moved to ${g.loanTo}, from ${r.from.join(', ')}. Anything that went back to the office: scan it in Scan, Return.`)} />
      )}
      {asking === 'transfer' && (
        <TransferDialog g={g} all={all} preset={preset} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onNew={(nos) => { setAsking(null); go?.('new', { move: g.kind + ':' + g.key, nos: nos.join(',') }) }}
          onSave={(nos, target) => run(() => s.transfer(g, nos, target), (r) => `${plural(r.moved, 'item', 'items')} moved to ${target.loanTo}.`).then((ok) => { if (ok) nextHolder(target) })} />
      )}
      {asking === 'accessories' && (
        <AccessoriesDialog g={g} s={s} docKey={docKey} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={(list, opened) => run(() => s.saveAccessories(g, list, opened), (acc) => (acc.length ? `${g.loanTo}: ${plural(acc.length, 'accessory line', 'accessory lines')} saved.` : `${g.loanTo}: no accessories.`))} />
      )}
      {asking === 'edit' && (
        <EditDialog g={g} s={s} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }} onAccessories={docKey ? () => { setAsking('accessories'); setError('') } : null}
          onSave={(f) => run(() => s.editLoan(g, f), (r) => (r.started === 'all' ? 'Loan updated: it has started.' : r.started === 'some' ? 'Loan updated, but some devices are still out on another loan.' : 'Loan updated.'))} />
      )}
      {asking === 'delete' && (
        <DeleteDialog g={g} isAdmin={s.isAdmin} busy={busy} error={error} onClose={() => { setAsking(null); setError('') }}
          onSave={() => run(() => s.deleteLoan(g), g.kind === 'booking' ? `Booking for ${g.loanTo} cancelled.` : `Loan for ${g.loanTo} deleted.`)} />
      )}
      {confirmDialog}
    </div>
  )
}

/**
 * A loan's accessories, by code and quantity, from its card: the same picker as New loan and the loan form
 * (Accessories.jsx), saved on its form without touching anything else there. Emptied, the loan has none.
 * What it opened with goes with the save, so lines someone else saved meanwhile are kept (store.jsx saveAccessories).
 */
function AccessoriesDialog({ g, s, docKey, busy, error, onClose, onSave }) {
  const [opened] = useState(() => cleanAccessories((s.loanDocs?.[docKey] || g.doc)?.accessories))
  const [list, setList] = useState(opened)
  const models = [...new Set([...(g.items || []), ...(g.pending || [])].map((e) => e.Model).filter(Boolean))]
  return (
    <Dialog title={`Accessories: ${g.loanTo}`} description="What goes with the devices, by code and quantity: packed, printed on the loan form and checked back." onClose={onClose} width={720}>
      <div className="eq-form">
        <AccessoryEditor value={list} onChange={setList} s={s} models={models} notKey={docKey} />
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => onSave(cleanAccessories(list), opened)} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** When it was tested or dispatched, now by default (old: the readiness date modal). */
function WhenDialog({ g, field, busy, error, onClose, onSave }) {
  const now = nzNow()
  const [date, setDate] = useState(now.slice(0, 10))
  const [time, setTime] = useState(now.slice(11, 16))
  const submit = (e) => { e.preventDefault(); onSave(date ? nzStampAt(`${date}T${time || '00:00'}`) : nzNow()) }
  return (
    <Dialog title={field === 'tested' ? 'Mark as tested' : 'Mark as dispatched'} description={g.loanTo} onClose={onClose} width={420}>
      <form onSubmit={submit} className="eq-form">
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label className="field"><span className="field-label">Time</span><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

function ExtendDialog({ g, today, busy, error, onClose, onSave }) {
  const [date, setDate] = useState(g.endDate || today)
  const problem = date === g.endDate ? '' : extendProblem(g, date)
  const n = g.kind === 'booking' ? g.pending.length : g.items.length
  const submit = (e) => { e.preventDefault(); if (!extendProblem(g, date)) onSave(date) }
  return (
    <Dialog title={`Extend: ${g.loanTo}`} description={`${n} ${n === 1 ? 'device' : 'devices'} · due back ${g.endDate ? fmtDate(g.endDate) : 'no date yet'}`} onClose={onClose} width={420}>
      <form onSubmit={submit} className="eq-form">
        <label className="field"><span className="field-label">New end date</span>
          <input className="input" type="date" value={date} min={g.endDate || undefined} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {problem && <p className="eq-note eq-problem">{problem}</p>}
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !!extendProblem(g, date)}>{busy ? 'Saving…' : 'Extend'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
const returnedText = (g, r) =>
  `${plural(r.returned, 'item', 'items')} returned from ${g.loanTo}${r.started ? `; ${plural(r.started, 'booking', 'bookings')} waiting on them started` : ''}.`

/** Which devices are back (old: the batch return modal). None ticked to start with, as the old one: each is ticked as it's checked back in. */
function ReturnDialog({ g, preset = null, busy, error, onClose, onSave }) {
  // From an item's record (?nos=): that one ticked.
  const [picked, setPicked] = useState(() => new Set(preset?.nos ? g.items.filter((e) => preset.nos.split(',').includes(e.CHSAssetNo)).map((e) => e.id) : []))
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const n = picked.size
  return (
    <Dialog title={`Return from ${g.loanTo}`} description={[g.location, g.endDate && 'due ' + fmtDate(g.endDate)].filter(Boolean).join(' · ')} onClose={onClose} width={520}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (n) onSave([...picked]) }}>
        {g.longTerm && <Alert tone="warning" title="This is a long-term loan">The equipment is meant to stay with {g.loanTo}. Only return it if it has really come back.</Alert>}
        <div className="eq-actions-row">
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(g.items.map((e) => e.id)))}>All</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>None</Button>
        </div>
        <ul className="eq-picklist">
          {g.items.map((e) => (
            <li key={e.id}>
              <label className="eq-pick">
                <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                <span><span className="eq-strong">{e.CHSAssetNo}</span> {e.Model}{e.SerialNo && <span className="eq-small eq-mono">{e.SerialNo}</span>}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="eq-note">Anything a booking is waiting on goes straight onto that booking. A loan with nothing left out has its Simpro job closed.</p>
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !n}>{busy ? 'Returning…' : `Return ${plural(n, 'item', 'items')}`}</Button>
        </div>
      </form>
    </Dialog>
  )
}

function LongTermDialog({ g, busy, error, onClose, onSave }) {
  return (
    <Dialog title={`Make long-term: ${g.loanTo}`} onClose={onClose} width={480}>
      <div className="eq-form">
        <ul className="eq-bullets">
          <li>It moves to Long term, loses its end date and stops sending due-date reminders.</li>
          <li>Its Simpro job, if it has one, is closed. The devices stay listed on it.</li>
          <li>If a “Return due” calendar invite was sent to the account manager, delete it from their calendar: it can’t be withdrawn from here.</li>
        </ul>
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={onSave}>{busy ? 'Saving…' : 'Make long-term'}</Button>
        </div>
      </div>
    </Dialog>
  )
}

function ActiveDialog({ g, today, busy, error, onClose, onSave }) {
  const [date, setDate] = useState(() => suggestedReturnDate(g, today))
  const problem = returnToActiveProblem(g, date, today)
  return (
    <Dialog title={`Return to active: ${g.loanTo}`} description="An end date brings it back onto the active list, with due-date reminders." onClose={onClose} width={440}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (!problem) onSave(date) }}>
        <label className="field"><span className="field-label">End date</span>
          <input className="input" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {problem && <p className="eq-note eq-problem">{problem}</p>}
        <p className="eq-note">Its Simpro job was closed when it became long term and stays closed. If it needs a new one, use its Job number button, or Manage, Simpro (loans with no Simpro job).</p>
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !!problem}>{busy ? 'Saving…' : 'Return to active'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** A loan's details (old: the Edit Loan modal): who, where, when, the account manager and the loan form's extras. */
function EditDialog({ g, s, busy, error, onClose, onSave, onAccessories }) {
  const doc = g.doc || {}
  const managerOf = (name) => (s.managers || []).find((m) => m.name === name)
  const [f, setF] = useState(() => ({
    loanTo: g.loanTo || '', location: g.location || '', startDate: g.startDate || '', endDate: g.endDate || '',
    am: g.am || '',
    contact: doc.contactNumber || '', notes: doc.notesCell || doc.notes || '', shipping: doc.authCell || '', demoType: doc.demoType || '',
  }))
  const [otherType, setOtherType] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  // The account manager's own email from the team, never typed: it's who the loan form and reminders go to.
  const email = managerEmail(f.am, f.am === g.am ? g.items[0]?.BorrowerEmail || g.email : '', s.managers || [])
  const problem = editProblem(g, f)
  const types = demoTypeOptions(s.demoTypes, f.demoType)
  const n = g.kind === 'booking' ? g.pending.length : g.items.length
  return (
    <Dialog title={`Edit: ${g.loanTo}`} description={`${n} ${n === 1 ? 'device' : 'devices'}`} onClose={onClose} width={620}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (!problem) onSave({ ...f, email }) }}>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Loan to</span><input className="input" value={f.loanTo} onChange={set('loanTo')} /></label>
          <label className="field"><span className="field-label">Location</span><input className="input" value={f.location} onChange={set('location')} /></label>
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Start</span><input className="input" type="date" value={f.startDate} onChange={set('startDate')} /></label>
          {!g.longTerm && <label className="field"><span className="field-label">End</span><input className="input" type="date" value={f.endDate} onChange={set('endDate')} /></label>}
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Account manager</span>
            <select value={f.am} onChange={set('am')}>
              <option value="">Select account manager…</option>
              {[...(s.managers || [])].sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
              {f.am && !managerOf(f.am) && <option value={f.am}>{f.am}</option>}
            </select>
          </label>
          <label className="field"><span className="field-label">Account manager email</span>
            <input className="input eq-fixed" value={email} readOnly tabIndex={-1} placeholder={f.am ? 'Not in Settings, People and access' : 'Filled in from the account manager'} autoComplete="off" data-lpignore="true" data-1p-ignore="" />
          </label>
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Contact number</span><input className="input" value={f.contact} onChange={set('contact')} /></label>
          <label className="field"><span className="field-label">Demo type</span>
            {otherType
              ? <input className="input" value={f.demoType} onChange={set('demoType')} placeholder="Type the demo type" autoFocus />
              : <select value={f.demoType} onChange={(e) => (e.target.value === '__other__' ? (setOtherType(true), setF((x) => ({ ...x, demoType: '' }))) : set('demoType')(e))}>
                <option value="">Select demo type…</option>
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
                <option value="__other__">Other…</option>
              </select>}
          </label>
        </div>
        <div className="field"><label className="field-label" htmlFor="eq-ed-notes">Notes</label><AutoText id="eq-ed-notes" rows={2} value={f.notes} onChange={set('notes')} />
          <AccessoryNotesHint text={f.notes} onUse={onAccessories} useLabel="Open Accessories (this edit isn’t saved)" /></div>
        <label className="field"><span className="field-label">Shipping and authorisation</span><AutoText rows={2} value={f.shipping} onChange={set('shipping')} /></label>
        <p className="eq-note">A box left empty keeps what it had, as it did in the old tracker (notes, shipping, contact and demo type are saved as shown).</p>
        {problem && <p className="eq-note eq-problem">{problem}</p>}
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !!problem}>{busy ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Delete, with the admin password (old: adminPrompt, then a confirm). */
/** Delete, for hub admins (step 5A: the role, in place of the old admin password). */
function DeleteDialog({ g, isAdmin, busy, error, onClose, onSave }) {
  const booking = g.kind === 'booking'
  const list = (booking ? g.pending : g.items).map((e) => e.CHSAssetNo).join(', ')
  return (
    <Dialog title={booking ? `Cancel the booking for ${g.loanTo}?` : `Delete the loan for ${g.loanTo}?`} onClose={onClose} width={460}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (isAdmin) onSave() }}>
        <p className="confirm-text">
          {booking ? `It starts ${fmtDate(g.startDate)}. The booking goes; loans now running aren’t touched.`
            : g.kind === 'scheduled' ? `It starts ${fmtDate(g.startDate)}. These devices are cleared of it: ${list}. This can’t be undone.`
              : `These devices are marked as returned: ${list}. This can’t be undone.`}
        </p>
        {!isAdmin && <Alert tone="info" title="Hub admins only">Ask one of the admins to do this (Settings, People and access, lists them).</Alert>}
        {error && <Alert tone="critical" title="Not done">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Keep it</Button>
          <Button type="submit" variant="danger" disabled={busy || !isAdmin}>{busy ? 'Working…' : booking ? 'Cancel booking' : 'Delete loan'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Add items (old: Add items to loan / to an upcoming loan): devices chosen as for a new loan. */
function AddDialog({ g, s, busy, error, onClose, onSave }) {
  const [picked, setPicked] = useState([])
  const on = [...(g.items || []), ...(g.pending || [])].map((e) => e.CHSAssetNo)
  return (
    <Dialog title={`Add items: ${g.loanTo}`} description={g.kind === 'booking' ? 'Free ones are reserved for the booking now; any still out are booked to follow.' : `They go on this loan${g.endDate ? `, due back ${fmtDate(g.endDate)}` : ''}, and onto its loan form.`} onClose={onClose} width={640}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (picked.length) onSave(picked) }}>
        <AssetPicker s={s} picked={picked} onChange={setPicked} skip={on} mode="add"
          when={{ startDate: g.startDate || s.today, endDate: g.endDate || '', loanTo: g.loanTo, today: s.today }} />
        {error && <Alert tone="critical" title="Not added">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !picked.length}>{busy ? 'Adding…' : `Add ${plural(picked.length, 'item', 'items')}`}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * "I have the devices" (handoverFor): what a started loan still waits on, by the loan holding it, every one ticked.
 * Confirming moves the ticked ones onto this loan in one go; an unticked one stays waiting, and so does anything that
 * went back to the office (it's returned by scanning it, which also starts anything waiting for it).
 */
function HandoverDialog({ g, groups, busy, error, onClose, onSave }) {
  const [picked, setPicked] = useState(() => new Set(groups.flatMap((x) => x.items.map((e) => e.id))))
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const picks = groups.map((x) => ({ from: x.from, nos: x.items.filter((e) => picked.has(e.id)).map((e) => e.CHSAssetNo) }))
  const n = picks.reduce((c, x) => c + x.nos.length, 0)
  const total = groups.reduce((c, x) => c + x.items.length, 0)
  return (
    <Dialog title={`Do you have the devices for ${g.loanTo}?`}
      description="They’re still listed on earlier loans. Confirm the ones you have and they move to this loan in one go. Untick anything you don’t have, or that went back to the office: scan that in Scan, Return."
      onClose={onClose} width={560}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (n) onSave(picks) }}>
        <div className="eq-actions-row">
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(groups.flatMap((x) => x.items.map((e) => e.id))))}>All</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>None</Button>
        </div>
        {groups.map((x) => (
          <div key={x.key}>
            <h3 className="eq-h3">From {x.from.loanTo}{x.from.location ? `, ${x.from.location}` : ''}{x.from.am ? ` · ${x.from.am}` : ''}</h3>
            <ul className="eq-picklist">
              {x.items.map((e) => (
                <li key={e.id}><label className="eq-pick">
                  <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                  <span><span className="eq-strong">{e.CHSAssetNo}</span> {e.Model || e.Description}</span>
                </label></li>
              ))}
            </ul>
          </div>
        ))}
        {n < total && <p className="eq-note">{plural(total - n, 'device stays', 'devices stay')} waiting on {g.loanTo}.</p>}
        {error && <Alert tone="critical" title="Not moved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Not yet</Button>
          <Button type="submit" disabled={busy || !n}>{busy ? 'Moving…' : n === total ? `Yes, I have all ${plural(n, 'device', 'devices')}` : `Move ${plural(n, 'device', 'devices')}`}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * Transfer (old: Transfer Items): which devices, and to which loan or
 * booking; or to a new loan, made in New loan with them filled in.
 */
function TransferDialog({ g, all, preset = null, busy, error, onClose, onSave, onNew }) {
  const [picked, setPicked] = useState(() => new Set(preset?.nos ? preset.nos.split(',').filter(Boolean) : g.items.map((e) => e.CHSAssetNo)))
  const [to, setTo] = useState(preset?.to || '')
  const targets = all.filter((x) => !(x.kind === g.kind && x.key === g.key))
  const keyOf = (x) => x.kind + ':' + x.key
  const target = targets.find((x) => keyOf(x) === to)
  // Opened to move devices onto a loan that is waiting for them: that loan is chosen, it's what the box searches
  // for to start with, and its account manager's loans come first. Otherwise this loan's account manager's do.
  const dest = preset?.to ? targets.find((x) => keyOf(x) === preset.to) : null
  const [q, setQ] = useState(dest?.loanTo || '')
  const am = dest ? dest.am : g.am
  const ordered = transferTargets(targets, { am })
  const shown = ordered.filter(({ x }) => keyOf(x) === to || matchLoan(x, q)) // the chosen one stays, whatever is typed
  const mineList = shown.filter((o) => o.mine), others = shown.filter((o) => !o.mine)
  const more = decodeQueue(preset?.queue).length
  const nos = [...picked]
  const label = (x) => loanLabel(x, am)
  const option = ({ x }) => <option key={keyOf(x)} value={keyOf(x)}>{label(x)}</option>
  const toggle = (no) => setPicked((p) => { const n = new Set(p); if (n.has(no)) n.delete(no); else n.add(no); return n })
  return (
    <Dialog title={`Transfer from ${g.loanTo}`}
      description={more ? `Then ${plural(more, 'more loan', 'more loans')} holding devices ${dest ? 'for ' + dest.loanTo : 'to move'}. Each loan’s Simpro job gets a note of what moved where.` : 'Each loan’s Simpro job gets a note of what moved where.'}
      onClose={onClose} width={560}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (nos.length && target) onSave(nos, target) }}>
        <div className="eq-actions-row">
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(g.items.map((e) => e.CHSAssetNo)))}>All</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>None</Button>
        </div>
        <ul className="eq-picklist">
          {g.items.map((e) => (
            <li key={e.id}><label className="eq-pick">
              <input type="checkbox" checked={picked.has(e.CHSAssetNo)} onChange={() => toggle(e.CHSAssetNo)} />
              <span><span className="eq-strong">{e.CHSAssetNo}</span> {e.Model || e.Description}</span>
            </label></li>
          ))}
        </ul>
        <label className="field"><span className="field-label">Find a loan</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer, location, account manager or job number" autoComplete="off" />
        </label>
        <label className="field"><span className="field-label">Move them to</span>
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose a loan…</option>
            {mineList.length > 0 && <optgroup label={`${am}’s loans`}>{mineList.map(option)}</optgroup>}
            {others.length > 0 && <optgroup label={mineList.length ? 'Everyone else’s loans' : 'Loans'}>{others.map(option)}</optgroup>}
          </select>
        </label>
        <p className="eq-note">{shown.length === targets.length ? `All ${plural(targets.length, 'loan', 'loans')}.` : `${shown.length} of ${plural(targets.length, 'loan', 'loans')} match: clear the search to see the rest.`}</p>
        {error && <Alert tone="critical" title="Not moved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="secondary" disabled={busy || !nos.length} onClick={() => onNew(nos)}>Move to a new loan…</Button>
          <Button type="submit" disabled={busy || !nos.length || !target}>{busy ? 'Moving…' : `Move ${plural(nos.length, 'item', 'items')}`}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** A loan's Simpro job number put right, or cleared if the job no longer exists (old: promptEditSimproJob). */
function JobDialog({ g, current, busy, error, onClose, onSave }) {
  const [v, setV] = useState(current != null ? String(current) : '')
  const t = v.trim()
  const bad = t && !/^\d+$/.test(t)
  return (
    <Dialog title={`Simpro job number: ${g.loanTo}`} description="The number of the job in Simpro this loan belongs to. Empty it if the job no longer exists." onClose={onClose} width={440}>
      <form className="eq-form" onSubmit={(e) => { e.preventDefault(); if (!bad && (t ? Number(t) !== current : current != null)) onSave(t ? Number(t) : null) }}>
        <label className="field"><span className="field-label">Job number</span><input className="input eq-mono" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} autoFocus /></label>
        {bad && <p className="eq-note eq-problem">A job number is digits only.</p>}
        {!t && current != null && <p className="eq-note">Saving with it empty clears the number: the loan then shows under Manage, Simpro, as a loan with no job.</p>}
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || bad || (t ? Number(t) === current : current == null)}>{busy ? 'Saving…' : t ? 'Save' : 'Clear it'}</Button>
        </div>
      </form>
    </Dialog>
  )
}
