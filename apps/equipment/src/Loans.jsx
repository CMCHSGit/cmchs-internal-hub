/* Loans (the old Loans tab, and the phone's Loans list): the same
   sections in the same order, from the same rules (loanSections in
   model.js). Needs reassign, then Upcoming (scheduled loans and bookings),
   Current (overdue ones marked), then Long term. A loan opens to show its
   devices, what it's still waiting on, and anything since moved to another
   loan, and what can be done to it so far (LoanActions.jsx). */
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge, Dialog, Toast, useToast } from '../../../shared/ui/index.jsx'
import { save } from './download.js'
import LoanActions from './LoanActions.jsx'
import { TruckLine, useLoanTrips } from './Trucks.jsx'
import { AccessoryList } from './Accessories.jsx'
import { AdminDialog } from './Items.jsx'
import { auditTone, AUDIT_LABELS, clashesFor, dateRange, daysBetween, filterLoans, fmtDate, fmtWhen, heldUpBy, jobOf, loanSections, loanUpdates, OVERDUE_COLUMNS, overdueRows, toCsv, readinessOf, reassignGroups, reassignParams, relTime, stampMs, startsSoon } from './model.js'

// The old tab's sorts, in its order, Most recent loan first by default; Order added kept as well.
const SORTS = [['manager', 'Account manager'], ['recent', 'Most recent loan'], ['alpha', 'Customer A–Z'], ['expiry', 'Expiry (soonest)'], ['start', 'Loan date'], ['added', 'Order added']]

export default function Loans({ s, params, setParams, go }) {
  // ?open=kind:key opens one loan (Overview's rows); ?at= scrolls to a section.
  const [openKey, setOpenKey] = useState(params.open || null)
  const [toast, showToast] = useToast()
  // The newest audit entries, for each loan's "updated … ago" (old: auditLog, loaded with the data), again after each change.
  const [audit, setAudit] = useState([])
  useEffect(() => { s.loadAudit().then(setAudit, () => setAudit([])) }, [s.loadedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  // Each loan's delivery trucks (Deliveries), for the line on its card and its Delivery truck button.
  const trucks = useLoanTrips()
  useEffect(() => {
    if (params.open) setOpenKey(params.open)
    const el = params.open ? document.querySelector(`[data-loan="${CSS.escape(params.open)}"]`) : params.at && document.getElementById('loans-' + params.at)
    el?.scrollIntoView({ block: params.open ? 'center' : 'start' })
  }, [params.open, params.at])
  const sections = useMemo(() => loanSections({ equipment: s.equipment, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, today: s.today, testMode: s.testMode, team: s.managers }),
    [s.equipment, s.upcoming, s.loanMeta, s.loanDocs, s.today, s.testMode, s.managers])
  const f = { q: params.q || '', am: params.am || '', overdueOnly: params.overdue === '1', sort: params.sort || 'recent' }
  const all = [...sections.needsReassign, ...sections.upcoming, ...sections.current, ...sections.longTerm]
  const ams = [...new Set(all.map((g) => g.am).filter(Boolean))].sort()
  const mine = s.me?.name && ams.includes(s.me.name) ? s.me.name : '' // an account manager's own loans, one tap
  // On a phone the two pickers sit behind a Filters chip (search and the chips are what's used on site); open already if the link filtered.
  const [pickers, setPickers] = useState(() => !!((params.am && params.am !== mine) || params.sort))
  const soonList = sections.upcoming.filter((g) => startsSoon(g, s.today)), laterList = sections.upcoming.filter((g) => !startsSoon(g, s.today))
  // Overdue only applies to started loans, as the old tab's checkbox did.
  const show = (list, started = true) => filterLoans([...list], { ...f, overdueOnly: started && f.overdueOnly }, s.today)
  const lists = [
    // Soonest first, whatever the sort: these are the ones to chase. The rest of Upcoming keeps the chosen sort.
    ['startingSoon', 'Starting soon', 'Starts within 2 weeks (South Island) or 1 week (North Island); a loan with no island set counts as South.',
      f.overdueOnly ? [] : filterLoans([...soonList], { ...f, sort: 'start', overdueOnly: false }, s.today)],
    ['needsReassign', 'Needs reassigning', 'Started, but still waiting on devices that are out on another loan.', show(sections.needsReassign)],
    ['upcoming', 'Upcoming', 'Scheduled to start later, and bookings waiting on devices.', f.overdueOnly ? [] : show(laterList, false)],
    ['current', 'Current', '', show(sections.current)],
    ['longTerm', 'Long term', 'No end date.', show(sections.longTerm)],
  ]
  // The old tab's count line, counted its way: active includes long term;
  // upcoming is every booking (even one that's a loan's pending items) plus
  // the scheduled loans.
  const active = [...sections.needsReassign, ...sections.current, ...sections.longTerm]
  const devices = active.reduce((n, g) => n + g.items.length, 0)
  const upcomingCount = s.upcoming.filter((u) => s.testMode || !String(u.id || '').startsWith('testbatch_')).length +
    sections.upcoming.filter((g) => g.kind === 'scheduled').length
  // The overdue demos as a CSV (BOM first, so Excel reads macrons): one row per device, with its account manager.
  const overdue = useMemo(() => overdueRows(sections, { today: s.today, team: s.managers }), [sections, s.today, s.managers])
  const exportOverdue = () => save(new Blob(['\uFEFF' + toCsv(overdue, OVERDUE_COLUMNS)], { type: 'text/csv;charset=utf-8' }), `chs-overdue-demos-${s.today}.csv`)
  const set = (k, v) => setParams({ ...params, open: undefined, at: undefined, [k]: v || undefined })

  return (
    <>
      {!s.extrasReady && <p className="text-sm text-muted eq-loading-extras"><span className="spinner" style={{ width: 14, height: 14 }} aria-hidden="true" /> Loading the loan forms: job numbers, demo types and some account managers are still to come.</p>}
      <p className="text-sm text-muted eq-shown">
        {active.length} active {active.length === 1 ? 'loan' : 'loans'} · {devices} devices
        {soonList.length > 0 && <> · <a className="eq-soon-link" href="#/loans?at=startingSoon">{soonList.length} starting soon</a></>}
        {upcomingCount > 0 && ` · ${upcomingCount} upcoming`}{sections.longTerm.length > 0 && ` · ${sections.longTerm.length} long-term`}
      </p>
      <div className={`card eq-toolbar${pickers ? ' eq-toolbar-open' : ''}`}>
        <label className="field eq-grow"><span className="field-label">Search</span>
          <input className="input" type="search" value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Customer or location" autoComplete="off" />
        </label>
        <div className="eq-pickers">
        <label className="field"><span className="field-label">Account manager</span>
          <select value={f.am} onChange={(e) => set('am', e.target.value)}><option value="">All managers</option>{ams.map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="field"><span className="field-label">Sort</span>
          <select value={f.sort} onChange={(e) => set('sort', e.target.value === 'recent' ? '' : e.target.value)}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        </div>
        <div className="eq-chips">
          {mine && <button type="button" className={`tag${f.am === mine ? ' tag-selected' : ''}`} aria-pressed={f.am === mine} onClick={() => set('am', f.am === mine ? '' : mine)}>My loans</button>}
          <button type="button" className={`tag${f.overdueOnly ? ' tag-selected' : ''}`} aria-pressed={f.overdueOnly} onClick={() => set('overdue', f.overdueOnly ? '' : '1')}>Overdue only</button>
          {overdue.length > 0 && <button type="button" className="tag" onClick={exportOverdue} title="Every device on an overdue loan, with its account manager, as a CSV">Export overdue ({overdue.length})</button>}
          <button type="button" className={`tag eq-filter-toggle${pickers ? ' tag-selected' : ''}`} aria-expanded={pickers} onClick={() => setPickers((x) => !x)}>Filters</button>
        </div>
      </div>

      {lists.map(([id, title, hint, list]) => list.length > 0 && (
        <section key={id} id={'loans-' + id} className={`eq-loans eq-loans-${id}`} aria-label={title}>
          <h2 className="eq-section-title">{title} <span className="eq-count">{list.length}</span></h2>
          {hint && <p className="eq-note">{hint}</p>}
          {list.map((g) => { const k = g.kind + ':' + g.key; return <LoanCard key={k} g={g} s={s} trips={trucks[g.batchId]} audit={audit} all={all} go={go} onDone={showToast} start={params.open === k && params.act ? { act: params.act, to: params.to, nos: params.nos, queue: params.queue } : null} onStarted={() => setParams({ ...params, act: undefined, to: undefined, nos: undefined, queue: undefined })} open={openKey === k} onToggle={() => setOpenKey(openKey === k ? null : k)} /> })}
        </section>
      ))}
      {lists.every(([, , , l]) => !l.length) && <p className="data-table-empty">{all.length ? 'No loans match that.' : 'No active loans.'}</p>}
      <Toast message={toast} />
    </>
  )
}

function LoanCard({ g, s, trips, audit = [], all, go, open, onToggle, onDone, start, onStarted }) {
  const [removing, setRemoving] = useState(null) // { e } a device on the loan, or { p } one on its booking list
  const count = g.items.length
  const upcomingKind = g.kind === 'scheduled' || g.kind === 'booking'
  const days = upcomingKind ? daysBetween(s.today, g.startDate) : 0
  const soon = upcomingKind && startsSoon(g, s.today)
  const when = upcomingKind
    ? `Starts ${fmtDate(g.startDate)} (${days > 0 ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'})${g.endDate ? ` · due back ${fmtDate(g.endDate)}` : ''}`
    : g.longTerm ? `Since ${fmtDate(g.startDate)} · no end date` : `${fmtDate(g.startDate)} to ${fmtDate(g.endDate)}`
  const what = g.kind === 'booking'
    ? `${g.pending.length} ${g.pending.length === 1 ? 'device' : 'devices'} booked`
    : `${count} ${count === 1 ? 'device' : 'devices'}${g.pending.length ? ` (+${g.pending.length} pending pickup)` : ''}${g.ghosts.length ? ` (+${g.ghosts.length} transferred out)` : ''}`
  const job = jobOf(g.doc)
  const demoType = g.doc?.demoType || ''
  const ready = readinessOf(g, { loanMeta: s.loanMeta, today: s.today })
  const byId = (id, assetNo) => s.equipment.find((e) => e.id === id || e.CHSAssetNo === assetNo)
  // Devices someone else wants on overlapping dates (clashesFor): a booking waiting for the same device, or the loan
  // holding it not back before this starts. Nothing else compares one loan's devices with another's, so without this
  // two bookings could both wait for one TV80 with nothing on either card (16 Nov 2026).
  const clashCtx = { equipment: s.equipment, upcoming: s.upcoming, testMode: s.testMode }
  const clashes = useMemo(() => {
    const m = new Map()
    for (const no of [...g.items.map((e) => e.CHSAssetNo), ...g.pending.map((p) => p.CHSAssetNo)]) {
      const c = clashesFor(no, g, clashCtx)
      if (c.length) m.set(no, c)
    }
    return m
  }, [g, s.equipment, s.upcoming, s.testMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // Each device's later bookings, soonest first (old: buildLoanDeviceRow's "Scheduled for …", "Then scheduled for …").
  const nextFor = (no) => (s.upcoming || []).filter((u) => u.id !== g.batchId && (s.testMode || !String(u.id || '').startsWith('testbatch_')) && (u.items || []).some((i) => i.CHSAssetNo === no))
    .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')))
  // How many of its waiting devices are still out elsewhere (old: "Awaiting return before pickup (n of m)").
  const waiting = g.kind === 'booking' ? 0 : g.pending.filter((p) => { const h = heldUpBy(byId(p.id, p.CHSAssetNo), g, s.today); return h && h.why !== 'later' }).length
  // A started loan still waiting on devices: which loans hold them, so each "Still on loan to…" line opens that loan with Transfer ready.
  const holders = useMemo(() => (g.kind === 'loan' && g.pending.length && g.startDate && g.startDate <= s.today ? reassignGroups(g, all, s.equipment, s.today) : []),
    [g, all, s.equipment, s.today])
  // When a device was moved off (old: the ghost row's "on <date>"): its newest Transfer entry.
  const movedOn = (no) => { const h = (s.history || []).find((x) => x.action === 'Transfer' && x.chsAssetNo === no); return h ? fmtDate(String(h.ts || '').slice(0, 10)) : '' }
  // Its changes, and whether any are new since it was last looked at here (old: buildLoanUpdateBadge; the same loanSeen_ keys).
  const updates = useMemo(() => loanUpdates(audit, g), [audit, g])
  const seenKey = 'loanSeen_' + (g.batchId || encodeURIComponent(g.loanTo || ''))
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(seenKey) || '' } catch { return '' } })
  // Compared as moments (stampMs: old stamps say +12:00 even in daylight saving); what's kept is the later of the newest entry's own time and now.
  const unseen = updates.length > 0 && (!seen || stampMs(updates[0].ts) > stampMs(seen))
  const [showUpdates, setShowUpdates] = useState(false)
  const openUpdates = () => {
    setShowUpdates(true)
    const at = [String(updates[0]?.ts || ''), new Date().toISOString()].sort((a, b) => (stampMs(b) || 0) - (stampMs(a) || 0))[0]
    setSeen(at); try { localStorage.setItem(seenKey, at) } catch { /* private mode */ }
  }
  return (
    <article data-loan={g.kind + ':' + g.key} className={`card eq-loan${g.overdue ? ' overdue' : ''}${upcomingKind && soon ? ' soon' : ''}`}>
      <button type="button" className="eq-loan-head" aria-expanded={open} onClick={onToggle}>
        <span className="eq-loan-main">
          <span className="eq-loan-who">{g.loanTo}</span>
          <span className="eq-small">{[g.am, g.location, when, what].filter(Boolean).join(' · ')}</span>
          {(job || demoType) && (
            <span className="eq-small">
              {job && <span className={job.closed ? 'eq-job closed' : 'eq-job'}>{job.closed ? '✓ ' : ''}{job.label}{job.closed ? ' (Closed)' : ''}</span>}
              {job && demoType && ' · '}
              {demoType && <span className={demoType === 'Clinical Trial' ? 'eq-demo clinical' : 'eq-demo'}>{demoType}</span>}
            </span>
          )}
          {trips && <TruckLine trips={trips} />}
          {(ready.noTestRequired || ready.tested || ready.dispatched) && (
            <span className="eq-small eq-ready">
              {ready.noTestRequired && <span>— No test required</span>}
              {ready.tested && <span>✔ Tested{fmtWhen(ready.tested) && ` ${fmtWhen(ready.tested)}`}</span>}
              {ready.dispatched && <span>Dispatched{fmtWhen(ready.dispatched) && ` ${fmtWhen(ready.dispatched)}`}</span>}
            </span>
          )}
        </span>
        <span className="eq-loan-badges">
          {g.overdue && <Badge tone="critical">Overdue</Badge>}
          {clashes.size > 0 && <Badge tone="critical">{clashes.size === 1 ? 'Clash' : `${clashes.size} clashes`}</Badge>}
          {ready.notTested && <Badge tone="orange">Not tested</Badge>}
          {g.kind === 'scheduled' && !ready.tested && !ready.noTestRequired && <Badge tone="neutral">Awaiting test</Badge>}
          {upcomingKind && (soon ? <Badge tone="orange">{days <= 0 ? 'Starts today' : days === 1 ? 'Starts tomorrow' : `Starts in ${days} days`}</Badge> : <Badge tone="purple">{g.kind === 'booking' ? 'Booked' : 'Scheduled'}</Badge>)}
          {g.longTerm && <Badge tone="neutral">Long term</Badge>}
          {g.kind === 'loan' && g.pending.length > 0 && !g.longTerm && <Badge tone="orange">Needs reassigning</Badge>}
          {g.batchId?.startsWith('testbatch_') && <Badge tone="neutral">Test</Badge>}
          {updates.length > 0 && <span className={`eq-small eq-updated${unseen ? ' new' : ''}`} title={unseen ? 'Changed since you last looked' : 'Last changed'}>{unseen && <i aria-hidden="true" />}{relTime(updates[0].ts)}</span>}
          <ChevronDown size={18} aria-hidden="true" className={`eq-chev${open ? ' open' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="eq-loan-body">
          <LoanActions g={g} s={s} trips={trips} all={all} go={go} onDone={onDone} start={start} onStarted={onStarted} />
          {g.notes && <p className="eq-loan-notes">{g.notes}</p>}
          <AccessoryList list={g.doc?.accessories} />
          <ul className="eq-devices">
            {g.items.map((e) => <Device key={e.id} e={e} g={g} next={nextFor(e.CHSAssetNo)} clashes={clashes.get(e.CHSAssetNo) || []} onRemove={() => setRemoving({ e })} />)}
            {g.kind !== 'booking' && waiting > 0 && (
              <li className="eq-device-head">{`⏳ Awaiting return before pickup (${waiting} of ${g.pending.length})`}</li>
            )}
            {g.pending.map((p) => {
              const e = byId(p.id, p.CHSAssetNo)
              const held = heldUpBy(e, g, s.today), now = held?.e || null // a later booking's claim doesn't hold this one up
              const free = !!e && (!held || held.why === 'later') // on the shelf (or only pencilled in for after this)
              return (
                <li key={'p' + (p.id || p.CHSAssetNo)} className="eq-device pending">
                  <a className="eq-strong" href={e ? '#/equipment?item=' + encodeURIComponent(e.id) : undefined}>{p.CHSAssetNo}</a> {p.Model || e?.Model}
                  {/* Why it's waiting: held by another loan, or free now; and anyone else who wants it on the same dates. */}
                  {free && !(clashes.get(p.CHSAssetNo) || []).length && <span className="eq-small text-muted">Free now</span>}
                  {(held?.why === 'out' || held?.why === 'booked') && (() => {
                    const text = held.why === 'out' ? `Still on loan to ${now.OnLoanTo}${now.LoanEndDate ? `, due back ${fmtDate(now.LoanEndDate)}` : ''}`
                      : `Booked to ${now.OnLoanTo} from ${fmtDate(now.LoanStartDate)}${now.LoanEndDate ? `, due back ${fmtDate(now.LoanEndDate)}` : ''}`
                    // Held by a loan that isn't back before this one starts: a clash, not just a wait.
                    const late = (clashes.get(p.CHSAssetNo) || []).some((c) => c.kind === 'holding')
                    const label = late ? `⚠ Clash: ${text}, after this starts` : text
                    const i = holders.findIndex((x) => x.nos.includes(p.CHSAssetNo))
                    // Opens the loan holding it, Transfer ready with this loan chosen and everything it waits on from there ticked.
                    return i >= 0
                      ? <a className={`eq-small eq-reassign${late ? ' eq-clash' : ''}`} href={'#/loans?' + new URLSearchParams(reassignParams(g, holders, i)).toString()} title="Open the loan holding it and move it here">{label} · move it here →</a>
                      : <span className={`eq-small${late ? ' eq-clash' : ''}`}>{label}</span>
                  })()}
                  {(clashes.get(p.CHSAssetNo) || []).filter((c) => c.kind === 'waiting').map((c) => (
                    <span key={c.id} className="eq-small eq-clash">⚠ Clash: {c.loanTo} is also waiting for it, {dateRange(c.startDate, c.endDate)}{free ? ' (it’s free now: the booking that starts first gets it)' : ''}</span>
                  ))}
                  <button type="button" className="icon-btn icon-btn-sm eq-device-x" aria-label={`Take ${p.CHSAssetNo} off the booking`} title="Take off the booking" onClick={() => setRemoving({ p })}>×</button>
                </li>
              )
            })}
            {g.ghosts.map((e) => (
              <li key={'g' + e.id} className="eq-device ghost">
                <span className="eq-strong">{e.CHSAssetNo}</span> {e.Model}
                <span className="eq-small">Transferred to {e.OnLoanTo}{movedOn(e.CHSAssetNo) && ` on ${movedOn(e.CHSAssetNo)}`}</span>
              </li>
            ))}
          </ul>
          {updates.length > 0 && <button type="button" className="link-btn eq-small" onClick={openUpdates}>Loan updates ({updates.length}){unseen ? ', some new' : ''}</button>}
          {showUpdates && (
            <Dialog title={`Loan updates: ${g.loanTo}`} onClose={() => setShowUpdates(false)} width={600}>
              <ul className="eq-audit">
                {updates.map((e) => (
                  <li key={e.id || e.ts + e.type}>
                    <div className="eq-audit-top"><Badge tone={auditTone(e.type)}>{AUDIT_LABELS[e.type] || e.type}</Badge><span className="eq-small">{fmtWhen(e.ts) || e.ts}</span></div>
                    <div className="eq-audit-what">{e.summary}</div>
                    {e.detail?.items?.length > 0 && <div className="eq-small eq-mono">{e.detail.items.join(', ')}</div>}
                    {e.operator && <div className="eq-small">by {e.operator}</div>}
                  </li>
                ))}
              </ul>
            </Dialog>
          )}
          {removing?.e && (
            <AdminDialog s={s} title={`Take ${removing.e.CHSAssetNo} off this loan?`} confirmLabel="Take it off" danger onClose={() => setRemoving(null)}
              message="For putting a mistake right: it comes off the loan and its form with no history entry. If it has come back, use Return items instead."
              onConfirm={async () => { await s.removeFromLoan(g, removing.e); setRemoving(null); onDone?.(`${removing.e.CHSAssetNo} taken off the loan.`) }} />
          )}
          {removing?.p && (
            <AdminDialog s={s} title={`Take ${removing.p.CHSAssetNo} off the booking for ${g.loanTo}?`} confirmLabel="Take it off" danger onClose={() => setRemoving(null)}
              onConfirm={async () => { const r = await s.removeFromBooking(g, removing.p.CHSAssetNo); setRemoving(null); onDone?.(r.emptied ? `${removing.p.CHSAssetNo} taken off: the booking had nothing left, so it’s cancelled.` : `${removing.p.CHSAssetNo} taken off the booking.`) }} />
          )}
        </div>
      )}
    </article>
  )
}

function Device({ e, g, next = [], clashes = [], onRemove }) {
  const clashing = new Set(clashes.filter((c) => c.kind === 'waiting').map((c) => c.id))
  return (
    <li className="eq-device">
      <span><a className="eq-strong" href={'#/equipment?item=' + encodeURIComponent(e.id)} title="Open its record">{e.CHSAssetNo}</a> {e.Model}{e.Description && <span className="text-muted"> · {e.Description}</span>}</span>
      {e.SerialNo && <span className="eq-small eq-mono">{e.SerialNo}</span>}
      {next.map((u, i) => (clashing.has(u.id)
        ? <span key={u.id} className="eq-small eq-clash">⚠ Clash: {u.loanTo} wants it from {fmtDate(u.startDate)}{g?.endDate ? `, before this loan ends (${fmtDate(g.endDate)})` : ', while this loan has it'}</span>
        : <span key={u.id} className="eq-small eq-next">{i ? '↪ Then scheduled' : '⏳ Scheduled'} for {u.loanTo} from {fmtDate(u.startDate)}{u.endDate ? ` – ${fmtDate(u.endDate)}` : ''}</span>))}
      {onRemove && <button type="button" className="icon-btn icon-btn-sm eq-device-x" aria-label={`Take ${e.CHSAssetNo} off this loan`} title="Take off this loan (admin)" onClick={onRemove}>×</button>}
    </li>
  )
}
