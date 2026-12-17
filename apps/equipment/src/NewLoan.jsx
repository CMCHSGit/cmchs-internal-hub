/* A new loan (old: the Scan / Loan tab's batch loan form, submitBatchLoan).
   Who, where, when, the account manager, job and demo type, shipping
   island, notes, shipping details, the devices, and the checklists for
   them (Manage › Checklists: picking an anaesthetic machine shows the
   anaesthetic machine checklist, ticked for what the loan needs, with
   Select all; ChecklistTicks.jsx), and for a patient monitor, how it's
   mounted (roll stand, or wall mount on GCX or Amico; optional;
   MountingQuestions.jsx). Making it opens its
   loan form to finish (LoanForm.jsx): that saves the form, emails it and
   makes the Simpro job, as closing the old form did.

   Filled in from the address:
     ?copy=kind:key        Copy: the same devices as that loan, for someone new
     ?move=kind:key&nos=…  Transfer's "move to a new loan": those devices,
                           taken off the loan they're on once this one's made
     ?ref=…&loanTo=…&location=…&start=…&end=…&notes=…
                           the project tracker's "Create loan form" (it opens the
                           tracker in a pop-up): filled in from the job, and once
                           made, the loan is posted back to the page that opened
                           it ({ type: 'chs-demo-loan-created', ref, batchId, … },
                           this site only), as the old notifyProjectTrackerOfLoan */
import AutoText from './AutoText.jsx'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, useConfirm } from '../../../shared/ui/index.jsx'
import AssetPicker from './AssetPicker.jsx'
import LoanForm from './LoanForm.jsx'
import { AccessoriesSwitch, AccessoryEditor, AccessoryNotesHint } from './Accessories.jsx'
import { TruckFields, askForTrucks } from './Trucks.jsx'
import ChecklistTicks from './ChecklistTicks.jsx'
import MountingQuestions from './MountingQuestions.jsx'
import { ISLANDS, JOB_TYPES, assetStatus, checklistsFor, cleanAccessories, cleanChecks, cleanMounts, demoTypeOptions, findAsset, loanSections, managerEmail, mountQuestions, newLoanProblem, roleOf, shownChecks, shownMounts } from './model.js'

const blank = (today) => ({ loanTo: '', location: '', startDate: today, endDate: '', longTerm: false, am: '', contact: '', jobType: 'Demo', demoType: '', island: '', notes: '', shipping: '' })

export default function NewLoan({ s, params, go, onDone }) {
  // The loan devices are copied or moved from, if any.
  const source = useMemo(() => {
    const ref = params.copy || params.move
    if (!ref) return null
    const all = Object.values(loanSections({ equipment: s.equipment, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, today: s.today, testMode: s.testMode, team: s.managers })).flat()
    return all.find((g) => g.kind + ':' + g.key === ref) || null
  }, [params.copy, params.move]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(() => ({ ...blank(s.today), ...(params.loanTo ? { loanTo: params.loanTo } : {}), ...(params.location ? { location: params.location } : {}),
    ...(params.start ? { startDate: params.start } : {}), ...(params.end ? { endDate: params.end } : {}), ...(params.notes ? { notes: params.notes } : {}) }))
  const [picked, setPicked] = useState(() => {
    // ?add=: the devices ticked on the Equipment tab ("New loan with these"; old: the basket).
    if (!source) return [...new Set(String(params.add || '').split(',').filter(Boolean))]
    const nos = params.move ? String(params.nos || '').split(',').filter(Boolean) : source.items.map((e) => e.CHSAssetNo)
    return [...new Set(nos)]
  })
  // Accessories (cuffs, sensors, leads…) by code and quantity: optional, off until ticked. A copied loan brings its own.
  const [accessories, setAccessories] = useState(() => (params.copy && source?.doc?.accessories ? cleanAccessories(source.doc.accessories) : []))
  const [withAcc, setWithAcc] = useState(() => accessories.length > 0)
  // A delivery truck at the start and/or the end (Trucks.jsx, Deliveries): asked for once the loan is made.
  const [truck, setTruck] = useState({ deliver: false, collect: false, customerContact: '' })
  const [truckNote, setTruckNote] = useState('')
  const models = useMemo(() => [...new Set(picked.map((no) => findAsset(s.equipment, no)?.Model).filter(Boolean))], [picked, s.equipment])
  // The checklists for the devices picked and the demo type (e.g. the anaesthetic machine checklist once an A7 is
  // picked): the account manager ticks what the loan needs. A copied loan brings its ticks, as its accessories.
  const [checks, setChecks] = useState(() => (params.copy && source?.doc?.checks ? cleanChecks(source.doc.checks) : []))
  const lists = useMemo(() => checklistsFor(s.checklists, { demoType: f.demoType, models }, checks), [s.checklists, f.demoType, models, checks])
  // How each patient monitor picked is to be mounted (optional). A copied loan brings its answers.
  const [mounts, setMounts] = useState(() => (params.copy && source?.doc?.mounts ? cleanMounts(source.doc.mounts) : []))
  const mountQs = useMemo(() => mountQuestions(models, mounts), [models, mounts])
  // An account manager books as themselves (old phone: mpResetBookWizard): their name filled in, once the team has loaded.
  useEffect(() => {
    const me = s.me
    if (me && roleOf(me) === 'am' && !f.am) setF((x) => (x.am ? x : { ...x, am: me.name }))
  }, [s.me]) // eslint-disable-line react-hooks/exhaustive-deps
  const [otherType, setOtherType] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState(null)
  const [confirmDialog, confirm] = useConfirm()
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const managers = [...(s.managers || [])].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  // The email the loan form goes to: the account manager's own, from the team, never typed (a customer's mustn't get it).
  const amEmail = managerEmail(f.am, '', managers)
  const form = { ...f, email: amEmail }
  const types = demoTypeOptions(s.demoTypes, f.demoType)
  const when = { startDate: f.startDate, endDate: f.longTerm ? '' : f.endDate, loanTo: f.loanTo, today: s.today }

  async function submit(e) {
    e.preventDefault()
    const problem = newLoanProblem(form) || (!picked.length ? 'Add at least one device.' : '')
    if (problem) return setError(problem)
    // A device on a long-term loan would wait on a loan with no return date (old: the long-term blockers confirm).
    const stuck = picked.map((no) => assetStatus(s.equipment, s.upcoming, no, { ...when, loanMeta: s.loanMeta, loanDocs: s.loanDocs })).filter((st) => st.found && st.will === 'follow' && st.longTerm)
    if (stuck.length && !(await confirm({
      title: `${stuck.length} ${stuck.length === 1 ? 'device is' : 'devices are'} on a long-term loan`,
      message: `${stuck.map((st) => `${st.item.CHSAssetNo} is with ${st.item.OnLoanTo}`).join('; ')}. They’ll wait on this loan, but a long-term loan has no return date: they may never come back on their own. Make the loan anyway?`,
      confirmLabel: 'Make the loan',
    }))) return
    setBusy(true); setError('')
    try {
      const r = await s.createLoan({ ...form, endDate: f.longTerm ? '' : f.endDate, accessories: withAcc ? cleanAccessories(accessories) : [], checks: shownChecks(lists), mounts: shownMounts(mountQs) }, picked, params.move && source ? { from: { key: source.batchId || source.key, loanTo: source.loanTo, items: source.items } } : {})
      if (truck.deliver || truck.collect) {
        try {
          const n = await askForTrucks(s, { batchId: r.batchId, loanTo: f.loanTo, location: f.location, startDate: f.startDate, endDate: f.endDate, longTerm: f.longTerm, am: f.am, email: amEmail,
            contact: f.contact, shipping: f.shipping, devices: [...r.loaned, ...r.booked] }, truck)
          setTruckNote(`${n === 1 ? 'A delivery truck was' : `${n} delivery trucks were`} asked for: whoever books them is told.`)
        } catch (err) {
          setTruckNote(`The delivery truck wasn’t asked for (${err?.code === 'permission-denied' ? 'the deliveries rule may not be published yet' : err.message || err}). Ask again from the loan’s Delivery truck button.`)
        }
      }
      setMade(r)
      if (params.ref) {
        const msg = { type: 'chs-demo-loan-created', ref: params.ref, batchId: r.batchId, loanTo: f.loanTo, location: f.location, startDate: f.startDate, endDate: f.longTerm ? '' : f.endDate,
          items: r.loaned.map((e) => ({ CHSAssetNo: e.CHSAssetNo, Model: e.Model || '' })) }
        for (const w of [window.parent !== window ? window.parent : null, window.opener]) { try { w?.postMessage(msg, location.origin) } catch { /* closed */ } }
      }
    } catch (err) { setError(err.message || String(err)) } finally { setBusy(false) }
  }

  if (made) {
    const extra = [made.booked.length && `${made.booked.length} still out elsewhere, booked to follow`, made.skipped.length && `${made.skipped.length} left out (dates clash)`, made.reclaimed.length && `taken from bookings for ${[...new Set(made.reclaimed)].join(', ')}: make sure they’re back in time`].filter(Boolean)
    return (
      <>
        <Alert tone="success" title={`Loan to ${f.loanTo} made`}>{made.loaned.length} {made.loaned.length === 1 ? 'device' : 'devices'}{extra.length ? `: ${extra.join('; ')}` : ''}. Check its loan form and press Finish.</Alert>
        {truckNote && <Alert tone={truckNote.startsWith('The delivery truck wasn’t') ? 'warning' : 'info'} title="Delivery truck">{truckNote}</Alert>}
        <LoanForm s={s} docKey={made.batchId} doc={made.doc} items={made.loaned}
          info={{ loanTo: f.loanTo, location: f.location, startDate: f.startDate, endDate: f.longTerm ? '' : f.endDate, accountManager: f.am, contactNumber: f.contact, jobType: f.jobType, demoType: f.demoType, island: f.island, longTerm: f.longTerm, email: amEmail }}
          finishing={{ email: amEmail, name: f.am, away: onDone }} onClose={() => {}}
          onDone={(msg) => { onDone(msg); go('loans', { open: (made.booked.length === made.loaned.length ? 'booking:' : f.startDate > s.today ? 'scheduled:' : 'loan:') + made.batchId }) }} />
      </>
    )
  }

  return (
    // data-working holds off the app's update reload while a loan is being filled in (shared/updateGuard.js)
    <form className="eq-newloan" onSubmit={submit} data-working={busy || picked.length || accessories.length || checks.length || f.loanTo || f.location || f.notes || f.shipping ? '' : undefined}>
      {params.ref && <Alert tone="info" title="A loan for the project tracker">Filled in from the job. Pick the devices, then make the loan: the project tracker hears about it.</Alert>}
      {source && (
        <Alert tone="info" title={params.move ? `Moving ${picked.length} from ${source.loanTo} to a new loan` : `Copying ${source.loanTo}’s devices`}>
          {params.move ? 'Once this loan is made, they come off that loan’s form and Simpro job.' : 'A separate loan for someone new: the original isn’t touched. Fill in who it’s for.'}
        </Alert>
      )}
      <section className="card eq-newloan-part">
        <h2 className="eq-section-title">Who, where and when</h2>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">On loan to *</span><input className="input" value={f.loanTo} onChange={set('loanTo')} placeholder="Customer or event" list="eq-customers" /></label>
          <label className="field"><span className="field-label">Location *</span><input className="input" value={f.location} onChange={set('location')} placeholder="Ward, theatre or address" list="eq-places" /></label>
          {/* Who and where equipment is out with now, offered as typed (old: b-contacts-list, b-locations-list). */}
          <datalist id="eq-customers">{[...new Set(s.equipment.filter((e) => e?.OnLoanTo).map((e) => e.OnLoanTo))].map((v) => <option key={v} value={v} />)}</datalist>
          <datalist id="eq-places">{[...new Set(s.equipment.filter((e) => e?.Location).map((e) => e.Location))].map((v) => <option key={v} value={v} />)}</datalist>
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Start *</span><input className="input" type="date" value={f.startDate} onChange={set('startDate')} /></label>
          <label className="field"><span className="field-label">End {f.longTerm ? '' : '*'}</span><input className="input" type="date" value={f.longTerm ? '' : f.endDate} min={f.startDate} onChange={set('endDate')} disabled={f.longTerm} /></label>
          <label className="eq-check"><input type="checkbox" checked={f.longTerm} onChange={(e) => { const on = e.target.checked; setF((x) => ({ ...x, longTerm: on, ...(on ? { demoType: '', island: '' } : {}) })); if (on) setOtherType(false) }} /> Long term (no end date, no Simpro job)</label>
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Account manager *</span>
            <select value={f.am} onChange={set('am')}>
              <option value="">Select account manager…</option>
              {managers.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
            </select>
          </label>
          <label className="field"><span className="field-label">Account manager email</span>
            <input className="input eq-fixed" value={amEmail} readOnly tabIndex={-1} placeholder={f.am ? 'Not in Settings, People and access' : 'Filled in from the account manager'} autoComplete="off" data-lpignore="true" data-1p-ignore="" />
          </label>
          <label className="field"><span className="field-label">Contact number</span><input className="input" value={f.contact} onChange={set('contact')} /></label>
        </div>
        <div className="eq-form-row">
          <label className="field"><span className="field-label">Job type</span>
            <select value={f.jobType} onChange={set('jobType')}>{JOB_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          {f.jobType === 'Demo' && !f.longTerm && (
            <label className="field"><span className="field-label">Demo type *</span>
              {otherType
                ? <input className="input" value={f.demoType} onChange={set('demoType')} placeholder="Type the demo type" autoFocus />
                : <select value={f.demoType} onChange={(e) => (e.target.value === '__other__' ? (setOtherType(true), setF((x) => ({ ...x, demoType: '' }))) : set('demoType')(e))}>
                  <option value="">Select demo type…</option>
                  {types.map((t) => <option key={t}>{t}</option>)}
                  <option value="__other__">Other…</option>
                </select>}
            </label>
          )}
          {!f.longTerm && (
            <label className="field"><span className="field-label">Shipping island *</span>
              <select value={f.island} onChange={set('island')}><option value="">Select island…</option>{ISLANDS.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
          )}
        </div>
        <div className="field"><label className="field-label" htmlFor="eq-nl-notes">Notes</label><AutoText id="eq-nl-notes" rows={2} value={f.notes} onChange={set('notes')} />
          <AccessoryNotesHint text={f.notes} onUse={() => { setWithAcc(true); document.getElementById('eq-nl-acc')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} /></div>
        <label className="field"><span className="field-label">Shipping details</span><AutoText rows={2} value={f.shipping} onChange={set('shipping')} /></label>
        <TruckFields value={truck} onChange={setTruck} startDate={f.startDate} endDate={f.endDate} longTerm={f.longTerm} />
      </section>
      <section className="card eq-newloan-part">
        <h2 className="eq-section-title">Devices</h2>
        <AssetPicker s={s} picked={picked} onChange={setPicked} when={when} />
      </section>
      {lists.length > 0 && (
        <section className="card eq-newloan-part">
          <h2 className="eq-section-title">{lists.length === 1 ? 'Checklist' : 'Checklists'}</h2>
          <p className="eq-note">Tick what this loan needs. It goes on the loan form, printed and emailed with it.</p>
          <ChecklistTicks lists={lists} checks={checks} onChange={setChecks} disabled={busy} />
        </section>
      )}
      {mountQs.length > 0 && (
        <section className="card eq-newloan-part">
          <h2 className="eq-section-title">Mounting</h2>
          <p className="eq-note">Roll stand or wall mount, and if wall mounted, GCX or Amico? So the right stand or mounts go with {mountQs.length === 1 ? 'it' : 'them'}. It goes on the loan form.</p>
          <MountingQuestions questions={mountQs} mounts={mounts} onChange={setMounts} disabled={busy} />
        </section>
      )}
      <section className="card eq-newloan-part" id="eq-nl-acc">
        <h2 className="eq-section-title">Accessories</h2>
        <AccessoriesSwitch on={withAcc} onChange={setWithAcc}>
          <AccessoryEditor value={accessories} onChange={setAccessories} s={s} models={models} />
        </AccessoriesSwitch>
      </section>
      {error && <Alert tone="critical" title="Not made yet">{error}</Alert>}
      <div className="eq-actions-row">
        <Button type="submit" disabled={busy}>{busy ? 'Making the loan…' : `Make the loan${picked.length ? ` (${picked.length} ${picked.length === 1 ? 'device' : 'devices'})` : ''}`}</Button>
        <Button variant="ghost" onClick={() => go('loans')}>Cancel</Button>
      </div>
      {confirmDialog}
    </form>
  )
}
