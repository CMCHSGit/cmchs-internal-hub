/* Deliveries (/deliveries/, under Service): the truck trips to book, and the Delivery Process sheet for each.

   #/            the trips: To book (soonest first), Booked, Done, All; search
   #/new         a trip added by hand (a sale, an install: anything not from a demo loan), the whole sheet on one page
   #/<id>        one trip: when it's booked (day, time, company, driver), its sheet (kept until Save), its delivery
                 dockets (optional; attached at once), print, done, cancel
   #/settings    who books the trucks (an admin changes it)

   Trips from a demo loan are asked for in the tracker (New loan, or a loan's Delivery truck button) and follow the
   loan's dates. Rules are model.js's, data store.js's. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Paperclip, Plus, Printer, Settings2, Truck, X } from 'lucide-react'
import { AuthProvider, useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Badge, Button, Loading, Tag, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { qrSvg } from '../../qr/src/qr.js'
import {
  BRANDS, CHECKS, FUELS, KINDS, MAPS_HOW, MAX_REPS, STATUSES, truckLine, brandOf, repText, repsOf, simproJobNo, simproJobUrl, VIEWS, activityLine, blankTrip, fmtDate, fmtDay, isoDay, loanFinished, movedSinceBooked, safeLink, sheetHtml,
  tripProblem, tripState, tripsFor, viewCounts,
} from './model.js'
import { addDocket, addTrips, changeTrip, loadPeople, openDocket, removeDocket, saveBookers, testMode, watchDockets, watchLoans, watchSettings, watchTrips } from './store.js'
import { canView, readDocket, sizeLabel } from './dockets.js'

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
  // Whoever drove the latest booked trip: a new booking's driver to start with (most of the time it's the same person).
  const lastDriver = useMemo(() => {
    const t = (trips || []).filter((x) => x.booking?.driver && (x.status === 'booked' || x.status === 'done')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]
    return t ? { name: t.booking.driver, uid: t.driverUid || '' } : null
  }, [trips])

  if (user === undefined || (user && !profileReady)) return <div className="dl-page"><Loading /></div>
  const me = { uid: user?.uid || '', name: profile?.displayName || user?.displayName || 'Someone', mobile: profile?.workMobile || '', admin: profile?.role === 'admin' }
  const bookers = (settings?.bookers || []).map((uid) => people.find((p) => p.uid === uid)?.name).filter(Boolean)
  const ctx = { me, today, loans, bookers, settings, people, showToast, test, lastDriver }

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
  const [f, onField, patch] = useSheetDraft(trip)
  const dirty = Object.keys(patch).length > 0
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!dirty) return undefined
    const stay = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [dirty])
  /** Saves the sheet's changes (true when there's nothing left unsaved). */
  async function saveSheet() {
    if (!dirty) return true
    const problem = tripProblem({ ...trip, ...patch })
    if (problem) { showToast(problem); return false }
    setSaving(true)
    try { await changeTrip(trip, patch, me, 'edited'); showToast('Saved.'); return true } catch (e) { showToast('Not saved: ' + readError(e)); return false } finally { setSaving(false) }
  }
  async function leave(e) {
    if (!dirty) return
    e.preventDefault()
    if (await confirm({ title: 'Leave without saving?', message: 'The sheet has changes that aren’t saved.', confirmLabel: 'Leave without saving', cancelLabel: 'Stay', danger: true })) go('')
  }
  const act = async (patch, type, msg) => {
    setBusy(true)
    try { await changeTrip(trip, patch, me, type); showToast(msg) } catch (e) { showToast('Not saved: ' + readError(e)) } finally { setBusy(false) }
  }
  async function cancel() {
    if (!(await confirm({ title: `Cancel this ${KINDS[trip.kind].toLowerCase()}?`, message: trip.status === 'booked' ? 'It’s booked: whoever books the trucks is told, so they can cancel the truck.' : 'Whoever books the trucks is told it’s no longer needed.', confirmLabel: 'Cancel the trip', cancelLabel: 'Keep it', danger: true }))) return
    act({ status: 'cancelled' }, 'cancelled', 'Cancelled.')
  }
  // Prints what's on screen: unsaved changes are saved first (the window opens at once, or it's blocked as a pop-up).
  async function print() {
    const w = window.open('', '_blank')
    if (!w) return showToast('The print window was blocked. Allow pop-ups for this site and try again.')
    const t = { ...trip, ...patch }
    if (!(await saveSheet())) { w.close(); return }
    const link = safeLink(t.routeLink)
    let qr = ''
    try { qr = link ? qrSvg(link, { px: 4 }) : '' } catch { qr = '' }
    w.document.write(sheetHtml(t, { day: tripState(t, loan, today).day, qrSvg: qr, origin: location.origin, job: loan?.simproJobId }).replace('</body>', '<script>window.onload=function(){window.print()}<\/script></body>'))
    w.document.close()
  }
  return (
    <>
      <a className="dl-back" href="#/" onClick={leave}><ArrowLeft size={16} aria-hidden="true" /> All trips</a>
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
      <Booking trip={trip} day={st.day} busy={busy} today={today} people={ctx.people} lastDriver={ctx.lastDriver}
        onBook={({ booking, truck, driverUid }) => act({ status: 'booked', booking, truck, driverUid, dateWhenBooked: st.day || booking.day },
          trip.status === 'booked' ? 'rebooked' : 'booked', trip.status === 'booked' ? 'Booking saved. Everyone on it is told.' : 'Booked. Everyone on it is told.')}
        onUnbook={() => act({ status: 'to-book', dateWhenBooked: '' }, 'unbooked', 'Back to be booked.')}
        onDone={() => act({ status: 'done' }, 'done', 'Marked done.')}
        onReopen={() => act({ status: 'to-book' }, 'unbooked', 'Back to be booked.')} />
      <section className="card dl-card">
        <h2 className="dl-h2">The Delivery Process sheet</h2>
        <p className="dl-note">What the driver needs. Print the sheet puts two copies on one A4 page, one for the driver.</p>
        <SheetFields f={f} onField={onField} people={ctx.people} loanTrip={!!trip.batchId} loanJob={loan?.simproJobId} devices={trip.devices} />
        <div className="dl-actions dl-save">
          <Button onClick={saveSheet} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</Button>
          <span className="dl-note" role="status">{dirty ? 'Changes not saved yet.' : 'All saved.'}</span>
        </div>
      </section>
      <Dockets trip={trip} me={me} people={ctx.people} showToast={showToast} />
      {trip.status !== 'cancelled' && trip.status !== 'done' && (
        <div className="dl-foot"><Button variant="ghost" className="dl-danger" onClick={cancel} disabled={busy}>Cancel this trip</Button></div>
      )}
      {confirmDialog}
    </>
  )
}

/**
 * When it's booked: the hired truck (hire company, size, fuel), when the truck is collected and when it delivers, the
 * driver (one of our staff, from the staff list; whoever drove the last one to start with) and a reference. The driver's
 * uid is kept beside the booking (`driverUid`), so they can be told.
 */
function Booking({ trip, day, busy, today, people = [], lastDriver, onBook, onUnbook, onDone, onReopen }) {
  const b = trip.booking || {}
  const tr = trip.truck || {}
  const fresh = !b.driver && !trip.driverUid
  const [editing, setEditing] = useState(trip.status === 'to-book')
  const [f, setF] = useState(() => ({
    day: b.day || day || '', time: b.time || '', company: b.company || '', ref: b.ref || '',
    driver: fresh ? lastDriver?.name || '' : b.driver || '', driverUid: fresh ? lastDriver?.uid || '' : trip.driverUid || '',
    size: tr.size || '', fuel: tr.fuel || '', collectDay: tr.collectDay || '', collectTime: tr.collectTime || '',
  }))
  useEffect(() => { setEditing(trip.status === 'to-book') }, [trip.status])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  function driver(e) {
    const v = e.target.value
    const p = people.find((x) => !x.pending && x.name.toLowerCase() === v.trim().toLowerCase())
    setF((x) => ({ ...x, driver: p ? p.name : v, driverUid: p ? p.uid : '' }))
  }
  function submit(e) {
    e.preventDefault()
    const next = {
      booking: { day: isoDay(f.day), time: f.time.trim(), company: f.company.trim(), driver: f.driver.trim(), ref: f.ref.trim() },
      truck: { size: f.size.trim(), fuel: FUELS[f.fuel] ? f.fuel : '', collectDay: isoDay(f.collectDay), collectTime: f.collectTime.trim() },
      driverUid: f.driverUid,
    }
    const was = { booking: { day: b.day || '', time: b.time || '', company: b.company || '', driver: b.driver || '', ref: b.ref || '' },
      truck: { size: tr.size || '', fuel: tr.fuel || '', collectDay: tr.collectDay || '', collectTime: tr.collectTime || '' }, driverUid: trip.driverUid || '' }
    if (trip.status === 'booked' && JSON.stringify(next) === JSON.stringify(was)) { setEditing(false); return }
    onBook(next)
  }
  const when = (d, t) => [d ? fmtDay(d, today) : '', t].filter(Boolean).join(', ')
  if (trip.status === 'done' || trip.status === 'cancelled') {
    return (
      <section className="card dl-card">
        <h2 className="dl-h2">{STATUSES[trip.status]}</h2>
        {(b.company || b.driver) && <p className="dl-note">It went with {[b.driver, truckLine(b, tr)].filter(Boolean).join(', ')}{b.day ? ' on ' + fmtDay(b.day, today) : ''}.</p>}
        <div className="dl-actions"><Button variant="secondary" onClick={onReopen} disabled={busy}>Back to be booked</Button></div>
      </section>
    )
  }
  if (!editing) {
    return (
      <section className="card dl-card">
        <h2 className="dl-h2">Booked</h2>
        <dl className="dl-booked">
          {truckLine(b, tr) && <><dt>Truck</dt><dd>{truckLine(b, tr)}</dd></>}
          {(tr.collectDay || tr.collectTime) && <><dt>Truck collection</dt><dd>{when(tr.collectDay, tr.collectTime)}</dd></>}
          <dt>Truck delivery</dt><dd>{when(b.day, b.time) || 'No day'}</dd>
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
    <form className="card dl-card" onSubmit={submit}>
      <h2 className="dl-h2">{trip.status === 'booked' ? 'Change the booking' : 'Book the truck'}</h2>
      <p className="dl-note">Once it’s booked, say so here: the reminders stop, and the account manager, the rep contacts and the driver are told{trip.status === 'booked' ? ' about any change' : ''}.</p>
      <div className="dl-grid">
        <label className="field"><span className="field-label">Truck hire company</span><input className="input" value={f.company} maxLength={MAX.company} onChange={set('company')} placeholder="Who the truck is hired from" /></label>
        <label className="field"><span className="field-label">Truck size</span><input className="input" value={f.size} maxLength={MAX.size} onChange={set('size')} placeholder="e.g. 17–20 cbm" /></label>
        <label className="field"><span className="field-label">Truck fuel type</span>
          <select value={f.fuel} onChange={set('fuel')}>
            <option value="">Not known yet</option>
            {Object.entries(FUELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">Driver</span><input className="input" list="dl-drivers" value={f.driver} maxLength={MAX.driver} onChange={driver} placeholder="One of our staff" /></label>
        <label className="field"><span className="field-label">Truck collection date</span><input className="input" type="date" value={f.collectDay} onChange={set('collectDay')} /></label>
        <label className="field"><span className="field-label">Truck collection time</span><input className="input" value={f.collectTime} maxLength={MAX.time} onChange={set('collectTime')} placeholder="e.g. 7:30 am" /></label>
        <label className="field"><span className="field-label">Truck delivery date</span><input className="input" type="date" value={f.day} onChange={set('day')} required /></label>
        <label className="field"><span className="field-label">Truck delivery time</span><input className="input" value={f.time} maxLength={MAX.time} onChange={set('time')} placeholder="e.g. 9 am" /></label>
        <label className="field"><span className="field-label">Booking reference</span><input className="input" value={f.ref} maxLength={MAX.ref} onChange={set('ref')} /></label>
      </div>
      {f.driver && !f.driverUid && <p className="dl-note">{f.driver} isn’t on the staff list, so they won’t be told. Pick a name from the list to tell them.</p>}
      <datalist id="dl-drivers">{people.filter((p) => !p.pending).map((p) => <option key={p.uid} value={p.name} />)}</datalist>
      <div className="dl-actions">
        <Button type="submit" disabled={busy}>{trip.status === 'booked' ? 'Save the booking' : 'It’s booked'}</Button>
        {trip.status === 'booked' && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
    </form>
  )
}

// The longest each box takes: what the database rules allow (rules/firestore.rules, isDelivery).
const MAX = { simproJob: 20, size: 40, emails: 50000, customer: 200, customerContact: 300, repContact: 300, deliverTo: 1000, routeLink: 1000, details: 4000, time: 40, company: 120, driver: 120, ref: 80 }

// The sheet's boxes, and how two values of one are compared (the ticks by what's ticked, a day as yyyy-mm-dd).
const SHEET_KEYS = ['brand', 'simproJob', 'kind', 'date', 'customer', 'customerContact', 'reps', 'deliverTo', 'routeLink', 'details', 'checks', 'emails']
const norm = (k, v) => (k === 'checks' ? CHECKS.map(([c]) => !!v?.[c]).join() : k === 'date' ? isoDay(v) : k === 'brand' ? brandOf({ brand: v }) : String(v ?? '').trim())
const same = (k, a, b) => norm(k, a) === norm(k, b)
// A box's value on a trip or on the sheet as typed (the rep contacts as rows, also on a trip from before there were any).
const val = (k, o) => (k === 'reps' ? JSON.stringify(repsOf(o)) : o[k])

/** What the sheet as typed changes on the saved trip ({} when nothing). */
function sheetPatch(f, trip) {
  const patch = {}
  for (const k of SHEET_KEYS) {
    if (same(k, val(k, f), val(k, trip))) continue
    if (k === 'reps') { patch.reps = repsOf(f); patch.repContact = repText(patch.reps); continue }
    patch[k] = k === 'date' ? isoDay(f[k]) : k === 'checks' ? { ...(f.checks || {}) } : k === 'brand' ? brandOf(f) : String(f[k] ?? '').trim()
  }
  return patch
}

/**
 * A trip's sheet as typed, kept apart from the saved trip until Save. A change someone else saves shows here, unless
 * it's to a box changed here and not yet saved. Returns [the sheet, onField(key, value), the changes to save].
 */
function useSheetDraft(trip) {
  const [f, setF] = useState(() => ({ ...trip, reps: repsOf(trip) }))
  const base = useRef(trip)
  useEffect(() => {
    const was = base.current
    if (was === trip) return
    setF((x) => {
      const next = { ...x }
      for (const k of SHEET_KEYS) if (same(k, val(k, x), val(k, was))) next[k] = k === 'reps' ? repsOf(trip) : trip[k]
      return next
    })
    base.current = trip
  }, [trip])
  const onField = (k, v) => setF((x) => ({ ...x, [k]: v }))
  return [f, onField, sheetPatch(f, trip)]
}

/**
 * The Delivery Process sheet's boxes, laid out as the paper one: the same on New delivery and on a trip's page. A demo
 * loan's trip takes its kind and day from the loan, so those two aren't shown for it.
 */
function SheetFields({ f, onField, people = [], loanTrip = false, loanJob = '', devices = [], isNew = false, today = '' }) {
  const text = (k) => ({ value: f[k] ?? '', maxLength: MAX[k], onChange: (e) => onField(k, e.target.value) })
  const link = safeLink(f.routeLink)
  let qr = ''
  try { qr = link ? qrSvg(link, { px: 4 }) : '' } catch { qr = '' }
  const typed = String(f.simproJob || '').trim()
  const job = simproJobNo(typed) || (!typed && simproJobNo(loanJob)) || ''
  return (
    <>
      <div className="dl-grid">
        <label className="field"><span className="field-label">Company</span>
          <select value={brandOf(f)} onChange={(e) => onField('brand', e.target.value)}>
            {Object.entries(BRANDS).map(([k, b]) => <option key={k} value={k}>{b.name}</option>)}
          </select>
        </label>
        {!loanTrip && (
          <>
            <label className="field"><span className="field-label">Delivery or collection</span>
              <select value={f.kind} onChange={(e) => onField('kind', e.target.value)}>
                {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="field"><span className="field-label">Day{isNew ? ' *' : ''}</span><input className="input" type="date" value={f.date || ''} min={isNew ? today : undefined} onChange={(e) => onField('date', e.target.value)} /></label>
          </>
        )}
        <div className="field">
          <label className="field-label" htmlFor="dl-job">Simpro job</label>
          <input id="dl-job" className="input" inputMode="numeric" {...text('simproJob')} placeholder={simproJobNo(loanJob) ? `The loan’s: ${simproJobNo(loanJob)}` : 'Job number, if there is one'} />
          {typed && !simproJobNo(typed)
            ? <span className="dl-note">Just the job number, e.g. 209677.</span>
            : job ? <a className="dl-note" href={simproJobUrl(job)} target="_blank" rel="noopener noreferrer">Open job {job} in Simpro{!typed ? ' (the loan’s)' : ''}</a> : null}
        </div>
      </div>
      <div className="dl-sheet">
        <div className="dl-sheet-col">
          <label className="field"><span className="field-label">Customer{isNew ? ' *' : ''}</span><input className="input" {...text('customer')} /></label>
          <label className="field"><span className="field-label">Customer contact</span><input className="input" {...text('customerContact')} placeholder="Name and phone on site" /></label>
          <RepRows reps={f.reps || []} onChange={(reps) => onField('reps', reps)} people={people} />
          <label className="field"><span className="field-label">{f.kind === 'collect' ? 'Collect from' : 'Deliver to'}</span><textarea className="input" rows={3} {...text('deliverTo')} /></label>
          <label className="field"><span className="field-label">Route to the drop-off point (a Google Maps link)</span><input className="input" type="url" {...text('routeLink')} placeholder="https://maps.app.goo.gl/…" /></label>
          {link && (
            <div className="dl-scan">
              <div className="dl-qr" aria-label="QR code of the route link" dangerouslySetInnerHTML={{ __html: qr }} />
              <p className="dl-note">{MAPS_HOW}</p>
            </div>
          )}
        </div>
        <div className="dl-sheet-col">
          <fieldset className="dl-ticks">
            <legend className="field-label">On site</legend>
            {CHECKS.map(([k, label]) => (
              <label key={k} className="dl-tick"><input type="checkbox" checked={!!f.checks?.[k]} onChange={(e) => onField('checks', { ...(f.checks || {}), [k]: e.target.checked })} /> {label}</label>
            ))}
          </fieldset>
          <label className="field"><span className="field-label">Details for the delivery service</span><textarea className="input" rows={6} {...text('details')} placeholder="What’s going, how big, anything the driver needs to know" /></label>
          {devices.length > 0 && (
            <div className="dl-devices"><span className="field-label">{f.kind === 'collect' ? 'Collecting' : 'Delivering'} ({devices.length})</span><p>{devices.join(', ')}</p></div>
          )}
        </div>
      </div>
      <label className="field dl-emails"><span className="field-label">Email trail</span>
        <textarea className="input" rows={String(f.emails || '').length > 300 ? 12 : 4} {...text('emails')} placeholder="Paste the emails already sent about this delivery, so the whole chain is here to refer back to." />
      </label>
      <p className="dl-note">For reference only: it isn’t printed or sent to anyone, and anyone signed in to the hub can read it.</p>
    </>
  )
}

/**
 * The rep contacts: one row each (a name and a mobile), up to MAX_REPS. Typing a name on the staff list picks that
 * person, fills in their work mobile and keeps who they are (so they can be told about the trip); any other name is
 * kept as typed.
 */
function RepRows({ reps, onChange, people }) {
  const rows = reps.length ? reps : [{ uid: '', name: '', mobile: '' }]
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  function name(i, v) {
    const p = people.find((x) => x.name.toLowerCase() === v.trim().toLowerCase())
    const r = rows[i]
    set(i, p ? { name: p.name, uid: p.uid, mobile: r.uid === p.uid ? r.mobile : p.mobile || r.mobile } : { name: v, uid: '' })
  }
  return (
    <fieldset className="dl-reps">
      <legend className="field-label">Rep contacts</legend>
      {rows.map((r, i) => (
        <div className="dl-rep" key={i}>
          <input className="input" list="dl-people" value={r.name} maxLength={80} onChange={(e) => name(i, e.target.value)} placeholder="Name" aria-label={`Rep contact ${i + 1}: name`} />
          <input className="input" type="tel" value={r.mobile} maxLength={30} onChange={(e) => set(i, { mobile: e.target.value })} placeholder="Mobile" aria-label={`Rep contact ${i + 1}: mobile`} />
          {rows.length > 1 && <button type="button" className="dl-x" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Remove rep contact ${i + 1}`}><X size={16} aria-hidden="true" /></button>}
        </div>
      ))}
      {rows.length < MAX_REPS && <div><Button variant="ghost" size="sm" iconLeft={<Plus size={16} />} onClick={() => onChange([...rows, { uid: '', name: '', mobile: '' }])}>Add another</Button></div>}
      <datalist id="dl-people">{people.map((p) => <option key={p.uid} value={p.name} />)}</datalist>
    </fieldset>
  )
}

// ── Delivery dockets ─────────────────────────────────────────────────────────────────────────────

const nzDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date(ms))

/** Picks dockets (a PDF, or a photo of it; on a phone, the camera too) and hands the files to onFiles. */
function AttachDocket({ busy, onFiles }) {
  return (
    <label className={`btn btn-secondary btn-sm dl-attach${busy ? ' is-busy' : ''}`}>
      <Paperclip size={16} aria-hidden="true" /> {busy ? 'Attaching…' : 'Attach a docket'}
      <input type="file" accept="application/pdf,image/*" multiple hidden disabled={busy}
        onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) onFiles(files) }} />
    </label>
  )
}

/** Opens a saved docket: a PDF or photo in a new tab on a computer, anything else (and anything on a phone) downloaded. */
async function openSaved(trip, d) {
  const view = canView(d.type) && !window.matchMedia('(pointer: coarse)').matches
  const tab = view ? window.open('', '_blank') : null
  try {
    const url = URL.createObjectURL(await openDocket(trip, d))
    if (tab) tab.location.href = url
    else {
      const a = document.createElement('a')
      a.href = url
      a.download = d.name
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

/** A trip's delivery dockets: optional, attached as soon as they're picked (not with the sheet's Save). */
function Dockets({ trip, me, people, showToast }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmDialog, confirm] = useConfirm()
  useEffect(() => watchDockets(trip.id, setList), [trip.id])
  async function add(files) {
    setBusy(true)
    let n = 0
    for (const file of files) {
      try { await addDocket(trip, await readDocket(file), me); n++ } catch (e) { showToast('Not attached: ' + (e?.code ? readError(e) : e?.message || e)) }
    }
    setBusy(false)
    if (n) showToast(n === 1 ? 'Docket attached.' : `${n} dockets attached.`)
  }
  async function remove(d) {
    if (!(await confirm({ title: 'Remove this docket?', message: `${d.name} is removed from this ${KINDS[trip.kind]?.toLowerCase() || 'trip'} for everyone.`, confirmLabel: 'Remove it', cancelLabel: 'Keep it', danger: true }))) return
    try { await removeDocket(trip, d, me); showToast('Removed.') } catch (e) { showToast('Not removed: ' + readError(e)) }
  }
  return (
    <section className="card dl-card">
      <h2 className="dl-h2">Delivery docket</h2>
      <p className="dl-note">Optional: the delivery docket, a PDF or a photo of it, up to 5 MB each. It’s saved as soon as it’s attached.</p>
      {list?.length > 0 && (
        <ul className="dl-files">
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" className="link-btn dl-file" onClick={() => openSaved(trip, d).catch((e) => showToast(`Couldn’t open ${d.name}: ${e.message || e}`))}>
                <Paperclip size={14} aria-hidden="true" /> {d.name}
              </button>
              <span className="dl-note">{sizeLabel(d.bytes)} · {people.find((p) => p.uid === d.uid)?.name || 'someone'}, {fmtDate(nzDay(d.atMs))}</span>
              {(d.uid === me.uid || me.admin) && <button type="button" className="dl-x" onClick={() => remove(d)} aria-label={`Remove ${d.name}`}><X size={16} aria-hidden="true" /></button>}
            </li>
          ))}
        </ul>
      )}
      <div><AttachDocket busy={busy} onFiles={add} /></div>
      {confirmDialog}
    </section>
  )
}

// ── New, by hand ─────────────────────────────────────────────────────────────────────────────────

function NewTrip({ ctx }) {
  const { me, today, showToast } = ctx
  const [f, setF] = useState(() => blankTrip(me, today))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dockets, setDockets] = useState([]) // read (dockets.js readDocket), attached once the trip is saved
  const [reading, setReading] = useState(false)
  const onField = (k, v) => setF((x) => ({ ...x, [k]: v }))
  async function pick(files) {
    setReading(true)
    for (const file of files) {
      try { const d = await readDocket(file); setDockets((x) => [...x, d]) } catch (e) { setError(e.message || String(e)) }
    }
    setReading(false)
  }
  async function submit(e) {
    e.preventDefault()
    const problem = tripProblem(f)
    if (problem) return setError(problem)
    setBusy(true); setError('')
    try {
      const now = Date.now()
      const reps = repsOf(f)
      const [id] = await addTrips([{ ...f, reps, repContact: repText(reps), simproJob: String(f.simproJob || '').trim(), emails: String(f.emails || '').trim(), date: isoDay(f.date), createdAt: now, updatedAt: now }], me)
      let unattached = 0
      for (const d of dockets) { try { await addDocket({ id, kind: f.kind }, d, me) } catch { unattached++ } }
      showToast((ctx.bookers.length ? `Saved. ${ctx.bookers.join(' and ')} ${ctx.bookers.length === 1 ? 'is' : 'are'} told.` : 'Saved.')
        + (unattached ? ` ${unattached === 1 ? 'A docket wasn’t' : unattached + ' dockets weren’t'} attached: attach ${unattached === 1 ? 'it' : 'them'} again on the trip.` : ''))
      go(id)
    } catch (err) { setError(readError(err)) } finally { setBusy(false) }
  }
  return (
    <>
      <a className="dl-back" href="#/"><ArrowLeft size={16} aria-hidden="true" /> All trips</a>
      <h1 className="dl-title">New delivery</h1>
      <p className="dl-sub">For a truck that isn’t for a demo loan (a demo loan asks for its own, in the tracker). Fill in the whole Delivery Process sheet here; whoever books the trucks is told when it’s saved.</p>
      <form className="card dl-card" onSubmit={submit}>
        <SheetFields f={f} onField={onField} people={ctx.people} isNew today={today} />
        <div className="field">
          <span className="field-label">Delivery docket</span>
          {dockets.length > 0 && (
            <ul className="dl-files">
              {dockets.map((d, i) => (
                <li key={i}>
                  <span className="dl-file"><Paperclip size={14} aria-hidden="true" /> {d.name}</span>
                  <span className="dl-note">{sizeLabel(d.bytes)}</span>
                  <button type="button" className="dl-x" onClick={() => setDockets((x) => x.filter((_, j) => j !== i))} aria-label={`Leave ${d.name} out`}><X size={16} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
          <div><AttachDocket busy={reading} onFiles={pick} /></div>
          <p className="dl-note">Optional: a PDF or a photo of it, up to 5 MB each. It can be attached later on the trip too.</p>
        </div>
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
  const shown = people.filter((p) => picked.includes(p.uid) || (q && !p.pending && p.name.toLowerCase().includes(q.toLowerCase())))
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

