/* Deliveries (/deliveries/, under Service): the truck trips to book, and the Delivery Process sheet for each.

   #/            the trips: To book (soonest first), Booked, Done, All; search
   #/new         a trip added by hand (a sale, an install: anything not from a demo loan)
   #/<id>        one trip: when it's booked (day, time, company, driver), its sheet (saved as it's typed), print, done, cancel
   #/settings    who books the trucks (an admin changes it)

   Trips from a demo loan are asked for in the tracker (New loan, or a loan's Delivery truck button) and follow the
   loan's dates. Rules are model.js's, data store.js's. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, Printer, Settings2, Truck } from 'lucide-react'
import { AuthProvider, useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Badge, Button, Loading, Tag, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { qrSvg } from '../../qr/src/qr.js'
import {
  CHECKS, KINDS, STATUSES, VIEWS, activityLine, blankTrip, fmtDate, fmtDay, isoDay, loanFinished, movedSinceBooked, safeLink, sheetHtml,
  tripProblem, tripState, tripsFor, viewCounts,
} from './model.js'
import { addTrips, changeTrip, loadPeople, saveBookers, testMode, watchLoans, watchSettings, watchTrips } from './store.js'
import { logActivity } from '../../../shared/activity.js'

const todayNz = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date())
const loanLink = (batchId) => `/equipment/#/loans?open=${encodeURIComponent('loan:' + batchId)}`
const readError = (e) => (e?.code === 'permission-denied'
  ? 'The database refused it. The deliveries rule may not be published in Firebase yet: an admin pastes rules/firestore.rules into the console.'
  : e?.message || String(e))

/** The address's #/<route>. */
function useRoute() {
  const read = () => decodeURIComponent(location.hash.replace(/^#\/?/, '').split(/[?/]/)[0] || '')
  const [r, setR] = useState(read)
  useEffect(() => {
    const f = () => { setR(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return r
}
const go = (r) => { location.hash = r ? '#/' + r : '#/' }

export default function App() {
  return (
    <AuthProvider>
      <Deliveries />
    </AuthProvider>
  )
}

function Deliveries() {
  const { user, profile, profileReady } = useAuth()
  const route = useRoute()
  const [trips, setTrips] = useState(null)
  const [settings, setSettings] = useState(null)
  const [loans, setLoans] = useState({})
  const [people, setPeople] = useState([])
  const [error, setError] = useState('')
  const [toast, showToast] = useToast()
  const today = todayNz()
  const test = testMode()

  useEffect(() => watchTrips(setTrips, (e) => setError(readError(e))), [])
  useEffect(() => watchSettings(setSettings, () => setSettings({ bookers: [] })), [])
  useEffect(() => { loadPeople().then(setPeople, () => setPeople([])) }, [])
  // The loans the open trips come from, for their days (a done or cancelled one keeps the day it had).
  const loanIds = useMemo(() => [...new Set((trips || []).filter((t) => t.batchId && (t.status === 'to-book' || t.status === 'booked' || t.id === route)).map((t) => t.batchId))].sort().join(','), [trips, route])
  useEffect(() => watchLoans(loanIds ? loanIds.split(',') : [], setLoans), [loanIds])

  if (user === undefined || (user && !profileReady)) return <div className="dl-page"><Loading /></div>
  const me = { uid: user?.uid || '', name: profile?.displayName || user?.displayName || 'Someone', admin: profile?.role === 'admin' }
  const bookers = (settings?.bookers || []).map((uid) => people.find((p) => p.uid === uid)?.name).filter(Boolean)
  const ctx = { me, today, loans, bookers, settings, people, showToast, test }

  let body
  if (error) body = <Alert tone="critical" title="The deliveries didn’t load">{error}</Alert>
  else if (!trips || !settings) body = <Loading />
  else if (route === 'settings') body = <WhoBooks ctx={ctx} />
  else if (route === 'new') body = <NewTrip ctx={ctx} />
  else if (route) {
    const trip = trips.find((t) => t.id === route)
    body = trip ? <TripView key={trip.id} trip={trip} ctx={ctx} /> : <Alert tone="info" title="That trip isn’t here">It may have been removed. <a href="#/">See all the trips</a>.</Alert>
  } else body = <TripList trips={trips} ctx={ctx} />
  return <div className="dl-page">{body}<Toast message={toast} /></div>
}

// ── The list ─────────────────────────────────────────────────────────────────────────────────────

function TripList({ trips, ctx }) {
  const { loans, today, bookers, settings, test } = ctx
  const [view, setView] = useState('to-book')
  const [q, setQ] = useState('')
  const counts = viewCounts(trips, loans, { testMode: test })
  const rows = tripsFor(view, trips, loans, { testMode: test, q })
  const soon = tripsFor('to-book', trips, loans, { testMode: test }).filter((t) => ['orange', 'critical'].includes(tripState(t, loans[t.batchId], today).tone)).length
  return (
    <>
      <div className="dl-head">
        <div>
          <h1 className="dl-title"><Truck size={26} aria-hidden="true" /> Deliveries</h1>
          <p className="dl-sub">
            Truck deliveries and collections for demo loans and anything else.{' '}
            {bookers.length ? <>{bookers.join(' and ')} {bookers.length === 1 ? 'books' : 'book'} them, and {bookers.length === 1 ? 'is' : 'are'} told when one is asked for and every morning from a week before its day until it’s booked.</> : null}
          </p>
        </div>
        <div className="dl-head-actions">
          <Button variant="secondary" iconLeft={<Settings2 size={16} />} onClick={() => go('settings')}>Who books</Button>
          <Button iconLeft={<Plus size={16} />} onClick={() => go('new')}>New delivery</Button>
        </div>
      </div>
      {!(settings?.bookers || []).length && (
        <Alert tone="warning" title="Nobody books the trucks yet">Nobody is told when a truck is needed until someone is chosen. <a href="#/settings">Choose who books them</a>.</Alert>
      )}
      {soon > 0 && view !== 'to-book' && <Alert tone="warning" title={`${soon} to book within a week`}><button type="button" className="link-btn" onClick={() => setView('to-book')}>Show them</button></Alert>}
      <div className="dl-bar">
        <div className="dl-views" role="tablist" aria-label="Which trips">
          {VIEWS.map(([k, label]) => <Tag key={k} selected={view === k} onClick={() => setView(k)}>{label} ({counts[k]})</Tag>)}
        </div>
        <input className="input dl-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, place, driver…" aria-label="Search the trips" />
      </div>
      {rows.length ? (
        <ul className="dl-list">
          {rows.map((t) => <TripRow key={t.id} t={t} loan={loans[t.batchId]} today={today} />)}
        </ul>
      ) : (
        <div className="dl-empty">{q ? 'Nothing matches that.' : view === 'to-book' ? 'Nothing to book. Trips asked for on a demo loan, or added here, show up here.' : 'None yet.'}</div>
      )}
    </>
  )
}

function TripRow({ t, loan, today }) {
  const st = tripState(t, loan, today)
  const d = st.day
  return (
    <li>
      <a className="dl-row" href={'#/' + encodeURIComponent(t.id)}>
        <span className={`dl-day tone-${st.tone}`} aria-hidden="true">
          {d ? <><small>{fmtDay(d, today).split(' ')[0]}</small><b>{+d.slice(8, 10)}</b><small>{fmtDate(d).split('-')[1]}</small></> : <small>No day</small>}
        </span>
        <span className="dl-row-main">
          <span className="dl-row-top">
            <Badge tone={t.kind === 'collect' ? 'orange' : 'purple'}>{KINDS[t.kind] || 'Trip'}</Badge>
            <b className="dl-row-who">{t.customer || (t.deliverTo || '').split('\n')[0] || 'No customer'}</b>
            {t.test && <Badge tone="neutral">Test</Badge>}
          </span>
          <span className="dl-row-meta">
            {d ? fmtDay(d, today) : 'No day yet'}
            {t.deliverTo && t.deliverTo.split('\n').slice(t.customer ? 1 : 0).join(', ') ? ` · ${t.deliverTo.split('\n').slice(t.customer ? 1 : 0).join(', ')}` : ''}
            {t.batchId ? ' · demo loan' : ''}
            {t.status === 'booked' && t.booking?.company ? ` · ${t.booking.company}` : ''}
          </span>
        </span>
        <Badge tone={st.tone}>{st.label}</Badge>
      </a>
    </li>
  )
}

// ── One trip ─────────────────────────────────────────────────────────────────────────────────────

function TripView({ trip, ctx }) {
  const { me, loans, today, showToast } = ctx
  const loan = loans[trip.batchId]
  const st = tripState(trip, loan, today)
  const moved = movedSinceBooked(trip, loan)
  const finished = loanFinished(trip, loan)
  const [confirmDialog, confirm] = useConfirm()
  const [busy, setBusy] = useState(false)
  const act = async (patch, type, msg) => {
    setBusy(true)
    try { await changeTrip(trip, patch, me, type); showToast(msg) } catch (e) { showToast('Not saved: ' + readError(e)) } finally { setBusy(false) }
  }
  async function cancel() {
    if (!(await confirm({ title: `Cancel this ${KINDS[trip.kind].toLowerCase()}?`, message: trip.status === 'booked' ? 'It’s booked: whoever books the trucks is told, so they can cancel the truck.' : 'Whoever books the trucks is told it’s no longer needed.', confirmLabel: 'Cancel the trip', cancelLabel: 'Keep it', danger: true }))) return
    act({ status: 'cancelled' }, 'cancelled', 'Cancelled.')
  }
  function print() {
    const w = window.open('', '_blank')
    if (!w) return showToast('The print window was blocked. Allow pop-ups for this site and try again.')
    const link = safeLink(trip.routeLink)
    let qr = ''
    try { qr = link ? qrSvg(link, { px: 4 }) : '' } catch { qr = '' }
    w.document.write(sheetHtml(trip, { day: st.day, qrSvg: qr }).replace('</body>', '<script>window.onload=function(){window.print()}<\/script></body>'))
    w.document.close()
  }
  return (
    <>
      <a className="dl-back" href="#/"><ArrowLeft size={16} aria-hidden="true" /> All trips</a>
      <div className="dl-head">
        <div>
          <h1 className="dl-title">{KINDS[trip.kind] || 'Trip'}: {trip.customer || (trip.deliverTo || '').split('\n')[0] || 'no customer yet'}</h1>
          <p className="dl-sub">
            {st.day ? fmtDay(st.day, today) : 'No day yet'}
            {trip.batchId ? <> · {trip.kind === 'collect' ? 'the end of' : 'the start of'} a <a href={loanLink(trip.batchId)}>demo loan</a>, so it follows the loan’s dates</> : ''}
            {trip.requestedByName ? ` · asked for by ${trip.requestedByName}` : ''}
          </p>
        </div>
        <div className="dl-head-actions">
          <Badge tone={st.tone}>{st.label}</Badge>
          <Button variant="secondary" iconLeft={<Printer size={16} />} onClick={print}>Print the sheet</Button>
        </div>
      </div>
      {trip.test && <Alert tone="info" title="A test-mode loan’s trip">Nobody is told about it, and it shows only on devices in the tracker’s test mode.</Alert>}
      {moved && <Alert tone="warning" title="The loan’s dates have moved">The {trip.kind === 'collect' ? 'loan now ends' : 'loan now starts'} {fmtDay(moved, today)}; the truck was booked when it was {fmtDay(trip.dateWhenBooked, today)}. Change the booking, then save it again.</Alert>}
      {finished && <Alert tone="info" title="The loan is closed">Its devices are all back. This trip probably isn’t needed: cancel it if so.</Alert>}
      <Booking trip={trip} day={st.day} busy={busy} today={today}
        onBook={(booking) => act({ status: 'booked', booking, dateWhenBooked: st.day || booking.day }, trip.status === 'booked' ? '' : 'booked', trip.status === 'booked' ? 'Booking saved.' : 'Booked. Whoever asked for it is told.')}
        onUnbook={() => act({ status: 'to-book', dateWhenBooked: '' }, 'unbooked', 'Back to be booked.')}
        onDone={() => act({ status: 'done' }, 'done', 'Marked done.')}
        onReopen={() => act({ status: 'to-book' }, 'unbooked', 'Back to be booked.')} />
      <Sheet trip={trip} me={me} showToast={showToast} />
      {trip.status !== 'cancelled' && trip.status !== 'done' && (
        <div className="dl-foot"><Button variant="ghost" className="dl-danger" onClick={cancel} disabled={busy}>Cancel this trip</Button></div>
      )}
      {confirmDialog}
    </>
  )
}

/** When it's booked: the truck's day and time, the company, the driver and a reference. */
function Booking({ trip, day, busy, today, onBook, onUnbook, onDone, onReopen }) {
  const b = trip.booking || {}
  const [editing, setEditing] = useState(trip.status === 'to-book')
  const [f, setF] = useState(() => ({ day: b.day || day || '', time: b.time || '', company: b.company || '', driver: b.driver || '', ref: b.ref || '' }))
  useEffect(() => { setEditing(trip.status === 'to-book') }, [trip.status])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  if (trip.status === 'done' || trip.status === 'cancelled') {
    return (
      <section className="card dl-card">
        <h2 className="dl-h2">{STATUSES[trip.status]}</h2>
        {b.company && <p className="dl-note">It went with {[b.company, b.driver].filter(Boolean).join(', ')}{b.day ? ' on ' + fmtDay(b.day, today) : ''}.</p>}
        <div className="dl-actions"><Button variant="secondary" onClick={onReopen} disabled={busy}>Back to be booked</Button></div>
      </section>
    )
  }
  if (!editing) {
    return (
      <section className="card dl-card">
        <h2 className="dl-h2">Booked</h2>
        <dl className="dl-booked">
          <dt>Truck</dt><dd>{b.day ? fmtDay(b.day, today) : 'No day'}{b.time ? ', ' + b.time : ''}</dd>
          {b.company && <><dt>Company</dt><dd>{b.company}</dd></>}
          {b.driver && <><dt>Driver</dt><dd>{b.driver}</dd></>}
          {b.ref && <><dt>Reference</dt><dd>{b.ref}</dd></>}
        </dl>
        <div className="dl-actions">
          <Button onClick={onDone} disabled={busy}>It’s done</Button>
          <Button variant="secondary" onClick={() => setEditing(true)} disabled={busy}>Change the booking</Button>
          <Button variant="ghost" onClick={onUnbook} disabled={busy}>Not booked after all</Button>
        </div>
      </section>
    )
  }
  return (
    <form className="card dl-card" onSubmit={(e) => { e.preventDefault(); onBook({ ...f, day: isoDay(f.day) }) }}>
      <h2 className="dl-h2">{trip.status === 'booked' ? 'Change the booking' : 'Book the truck'}</h2>
      <p className="dl-note">Once it’s booked, say so here: the reminders stop, and {trip.requestedByName || 'whoever asked for it'} is told.</p>
      <div className="dl-grid">
        <label className="field"><span className="field-label">Day of the truck</span><input className="input" type="date" value={f.day} onChange={set('day')} required /></label>
        <label className="field"><span className="field-label">Time</span><input className="input" value={f.time} maxLength={MAX.time} onChange={set('time')} placeholder="e.g. 9 am" /></label>
        <label className="field"><span className="field-label">Company</span><input className="input" value={f.company} maxLength={MAX.company} onChange={set('company')} placeholder="Who’s bringing the truck" /></label>
        <label className="field"><span className="field-label">Driver</span><input className="input" value={f.driver} maxLength={MAX.driver} onChange={set('driver')} /></label>
        <label className="field"><span className="field-label">Booking reference</span><input className="input" value={f.ref} maxLength={MAX.ref} onChange={set('ref')} /></label>
      </div>
      <div className="dl-actions">
        <Button type="submit" disabled={busy}>{trip.status === 'booked' ? 'Save the booking' : 'It’s booked'}</Button>
        {trip.status === 'booked' && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
    </form>
  )
}

const SHEET_FIELDS = ['customer', 'customerContact', 'repContact', 'deliverTo', 'routeLink', 'details', 'kind', 'date']
// The longest each box takes: what the database rules allow (rules/firestore.rules, isDelivery).
const MAX = { customer: 200, customerContact: 300, repContact: 300, deliverTo: 1000, routeLink: 1000, details: 4000, time: 40, company: 120, driver: 120, ref: 80 }

/**
 * The Delivery Process sheet's fields, saved as they're typed (on leaving each box; a tick at once). A change
 * someone else saves shows here unless it's in the box being typed in.
 */
function Sheet({ trip, me, showToast }) {
  const [f, setF] = useState(trip)
  const base = useRef(trip)
  const focused = useRef('')
  const logged = useRef(false)
  useEffect(() => {
    const was = base.current
    setF((x) => {
      const next = { ...x }
      for (const k of [...SHEET_FIELDS, 'checks']) if (k !== focused.current && JSON.stringify(trip[k]) !== JSON.stringify(was[k])) next[k] = trip[k]
      return next
    })
    base.current = trip
  }, [trip])
  async function save(patch) {
    try {
      await changeTrip(trip, patch, me)
      if (!logged.current) { logged.current = true; logActivity(me, activityLine('edited', [trip]), { app: 'deliveries' }) }
    } catch (e) { showToast('Not saved: ' + readError(e)) }
  }
  const text = (k) => ({
    value: f[k] ?? '',
    maxLength: MAX[k],
    onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })),
    onFocus: () => { focused.current = k },
    onBlur: (e) => { focused.current = ''; const v = k === 'date' ? isoDay(e.target.value) : e.target.value; if (v !== (trip[k] ?? '')) save({ [k]: v }) },
  })
  const tick = (k) => (e) => { const checks = { ...(f.checks || {}), [k]: e.target.checked }; setF((x) => ({ ...x, checks })); save({ checks }) }
  const link = safeLink(f.routeLink)
  let qr = ''
  try { qr = link ? qrSvg(link, { px: 4 }) : '' } catch { qr = '' }
  return (
    <section className="card dl-card">
      <h2 className="dl-h2">The Delivery Process sheet</h2>
      <p className="dl-note">What the driver needs. Saved as you type; Print the sheet puts two copies on a page, one for the driver.</p>
      {!trip.batchId && (
        <div className="dl-grid">
          <label className="field"><span className="field-label">Delivery or collection</span>
            <select value={f.kind} onFocus={() => { focused.current = 'kind' }} onChange={(e) => { focused.current = ''; setF((x) => ({ ...x, kind: e.target.value })); save({ kind: e.target.value }) }}>
              {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="field"><span className="field-label">Day</span><input className="input" type="date" {...text('date')} /></label>
        </div>
      )}
      <div className="dl-sheet">
        <div className="dl-sheet-col">
          <label className="field"><span className="field-label">Customer</span><input className="input" {...text('customer')} /></label>
          <label className="field"><span className="field-label">Customer contact</span><input className="input" {...text('customerContact')} placeholder="Name and phone on site" /></label>
          <label className="field"><span className="field-label">Rep contact</span><input className="input" {...text('repContact')} /></label>
          <label className="field"><span className="field-label">{f.kind === 'collect' ? 'Collect from' : 'Deliver to'}</span><textarea className="input" rows={3} {...text('deliverTo')} /></label>
          <label className="field"><span className="field-label">Route to the drop-off point (a maps link)</span><input className="input" type="url" {...text('routeLink')} placeholder="https://maps.app.goo.gl/…" /></label>
          {link && <div className="dl-qr" aria-label="QR code of the route link" dangerouslySetInnerHTML={{ __html: qr }} />}
        </div>
        <div className="dl-sheet-col">
          <fieldset className="dl-ticks">
            <legend className="field-label">On site</legend>
            {CHECKS.map(([k, label]) => (
              <label key={k} className="dl-tick"><input type="checkbox" checked={!!f.checks?.[k]} onChange={tick(k)} /> {label}</label>
            ))}
          </fieldset>
          <label className="field"><span className="field-label">Details for the delivery service</span><textarea className="input" rows={6} {...text('details')} /></label>
          {(trip.devices || []).length > 0 && (
            <div className="dl-devices"><span className="field-label">{trip.kind === 'collect' ? 'Collecting' : 'Delivering'} ({trip.devices.length})</span><p>{trip.devices.join(', ')}</p></div>
          )}
        </div>
      </div>
    </section>
  )
}

// ── New, by hand ─────────────────────────────────────────────────────────────────────────────────

function NewTrip({ ctx }) {
  const { me, today, showToast } = ctx
  const [f, setF] = useState(() => blankTrip(me, today))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function submit(e) {
    e.preventDefault()
    const problem = tripProblem(f)
    if (problem) return setError(problem)
    setBusy(true); setError('')
    try {
      const now = Date.now()
      const [id] = await addTrips([{ ...f, date: isoDay(f.date), createdAt: now, updatedAt: now }], me)
      showToast(ctx.bookers.length ? `Saved. ${ctx.bookers.join(' and ')} ${ctx.bookers.length === 1 ? 'is' : 'are'} told.` : 'Saved.')
      go(id)
    } catch (err) { setError(readError(err)) } finally { setBusy(false) }
  }
  return (
    <>
      <a className="dl-back" href="#/"><ArrowLeft size={16} aria-hidden="true" /> All trips</a>
      <h1 className="dl-title">New delivery</h1>
      <p className="dl-sub">For a truck that isn’t for a demo loan (a demo loan asks for its own, in the tracker). Whoever books the trucks is told.</p>
      <form className="card dl-card" onSubmit={submit}>
        <div className="dl-grid">
          <label className="field"><span className="field-label">Delivery or collection</span>
            <select value={f.kind} onChange={set('kind')}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="field"><span className="field-label">Day *</span><input className="input" type="date" value={f.date} min={today} onChange={set('date')} /></label>
          <label className="field"><span className="field-label">Customer *</span><input className="input" value={f.customer} maxLength={MAX.customer} onChange={set('customer')} /></label>
          <label className="field"><span className="field-label">Customer contact</span><input className="input" value={f.customerContact} maxLength={MAX.customerContact} onChange={set('customerContact')} placeholder="Name and phone on site" /></label>
          <label className="field"><span className="field-label">Rep contact</span><input className="input" value={f.repContact} maxLength={MAX.repContact} onChange={set('repContact')} /></label>
        </div>
        <label className="field"><span className="field-label">{f.kind === 'collect' ? 'Collect from' : 'Deliver to'}</span><textarea className="input" rows={3} value={f.deliverTo} maxLength={MAX.deliverTo} onChange={set('deliverTo')} /></label>
        <label className="field"><span className="field-label">Details for the delivery service</span><textarea className="input" rows={4} value={f.details} maxLength={MAX.details} onChange={set('details')} placeholder="What’s going, how big, anything the driver needs to know" /></label>
        <p className="dl-note">The route link and the on-site ticks can be filled in once it’s saved.</p>
        {error && <Alert tone="critical" title="Not saved yet">{error}</Alert>}
        <div className="dl-actions">
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save and tell the booker'}</Button>
          <Button variant="ghost" onClick={() => go('')}>Cancel</Button>
        </div>
      </form>
    </>
  )
}

// ── Who books ────────────────────────────────────────────────────────────────────────────────────

function WhoBooks({ ctx }) {
  const { me, settings, people, showToast } = ctx
  const [picked, setPicked] = useState(() => settings?.bookers || [])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const changed = JSON.stringify([...picked].sort()) !== JSON.stringify([...(settings?.bookers || [])].sort())
  const shown = people.filter((p) => picked.includes(p.uid) || (q && p.name.toLowerCase().includes(q.toLowerCase())))
  async function save() {
    setBusy(true)
    try { await saveBookers(picked, me); showToast('Saved.') } catch (e) { showToast('Not saved: ' + readError(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <a className="dl-back" href="#/"><ArrowLeft size={16} aria-hidden="true" /> All trips</a>
      <h1 className="dl-title">Who books the trucks</h1>
      <p className="dl-sub">
        They’re told on their phone (or by email, with no phone set up) when a truck is asked for, every morning from a week
        before its day until it’s booked, and when a booked one is cancelled. Whoever asked is told once it’s booked.
        Anyone who has turned Delivery trucks off in Settings, Notifications isn’t told.
      </p>
      <section className="card dl-card">
        {!me.admin && <Alert tone="info" title="An admin changes this">You can see who it is; ask an admin to change it.</Alert>}
        <ul className="dl-people">
          {shown.map((p) => (
            <li key={p.uid}><label className="dl-tick">
              <input type="checkbox" disabled={!me.admin} checked={picked.includes(p.uid)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.uid] : x.filter((u) => u !== p.uid)))} />
              {p.name}
            </label></li>
          ))}
          {!shown.length && <li className="dl-note">{picked.length ? '' : 'Nobody yet.'}</li>}
        </ul>
        {me.admin && (
          <>
            <label className="field"><span className="field-label">Add someone</span><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name" /></label>
            <div className="dl-actions"><Button onClick={save} disabled={busy || !changed}>{busy ? 'Saving…' : 'Save'}</Button></div>
          </>
        )}
      </section>
    </>
  )
}

