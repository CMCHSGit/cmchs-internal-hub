/* Delivery trucks for demo loans: the tracker's side of Deliveries (apps/deliveries, /deliveries/).

   New loan's "Delivery truck" ticks (TruckFields), a loan's Delivery truck button (TruckDialog) and the line on a loan
   card saying where its trucks stand (TruckLine, from useLoanTrips). Asking makes a trip in Deliveries for the start
   (taking the devices there) and/or the end (bringing them back), and tells whoever books the trucks; from a week
   before, they're reminded each morning until it's booked. The rules are Deliveries' model.js, tested in the hub's
   tests (deliveries.test.mjs). A test-mode loan's trips tell nobody. */
import { useEffect, useMemo, useState } from 'react'
import { Truck } from 'lucide-react'
import { Alert, Button, Dialog } from '../../../shared/ui/index.jsx'
import { fmtDate, isoDay, loanTruckLine, tripsByLoan, tripsForLoan } from '../../deliveries/src/model.js'
import { loanDocKey } from './model.js'
import { addTrips, watchTrips } from '../../deliveries/src/store.js'

/** What Deliveries needs from a loan: who, where, when, the account manager, shipping details and the devices. */
export function loanForTrips({ batchId, loanTo, location, startDate, endDate, longTerm, am, email, contact, shipping, devices = [] }) {
  return {
    batchId, loanTo, location, startDate: isoDay(startDate), endDate: longTerm ? '' : isoDay(endDate), longTerm: !!longTerm, am, email, contact, shipping,
    devices: devices.map((e) => [e.CHSAssetNo, e.Model].filter(Boolean).join(' ')).filter(Boolean),
  }
}

/** Asks Deliveries for this loan's trucks. Resolves to how many were asked for; never throws (the loan is made either way). */
export async function askForTrucks(s, loan, want) {
  const me = { uid: s.user?.uid || '', name: s.operator || s.user?.displayName || '' }
  const trips = tripsForLoan(loanForTrips(loan), want, me)
  if (!trips.length) return 0
  await addTrips(trips, me)
  return trips.length
}

/** Every demo loan's trips (cancelled left out), live: { [batchId]: [trip] }. Empty while Deliveries can't be read. */
export function useLoanTrips() {
  const [trips, setTrips] = useState([])
  useEffect(() => watchTrips(setTrips, (e) => console.warn('[equipment] deliveries not read', e?.code || e)), [])
  return useMemo(() => tripsByLoan(trips), [trips])
}

/** New loan's ticks: { deliver, collect, customerContact }. */
export function TruckFields({ value, onChange, startDate, endDate, longTerm }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const any = value.deliver || value.collect
  return (
    <div className="eq-truck">
      <span className="field-label"><Truck size={15} aria-hidden="true" /> Delivery truck</span>
      <label className="eq-check"><input type="checkbox" checked={!!value.deliver} onChange={set('deliver')} /> A truck to take it there{startDate ? ` (${fmtDate(isoDay(startDate))})` : ''}</label>
      <label className="eq-check"><input type="checkbox" checked={!!value.collect} onChange={set('collect')} /> A truck to bring it back{longTerm ? ' (once it has an end date)' : endDate ? ` (${fmtDate(isoDay(endDate))})` : ''}</label>
      {any && (
        <>
          <label className="field"><span className="field-label">Contact on site for the driver</span><input className="input" value={value.customerContact || ''} onChange={set('customerContact')} maxLength={300} placeholder="Name and phone" /></label>
          <p className="eq-small">Whoever books the trucks is told when the loan is made, and reminded each morning from a week before until it’s booked. The shipping details go to the driver; the rest of the delivery sheet is filled in Deliveries.</p>
        </>
      )}
    </div>
  )
}

/** The line in a loan card's heading: where its trucks stand (its Delivery truck button opens them in Deliveries). */
export function TruckLine({ trips }) {
  const line = loanTruckLine(trips)
  if (!line) return null
  const tone = trips.some((t) => t.status === 'to-book') ? '' : ' booked'
  return <span className={`eq-small eq-truck-line${tone}`}><Truck size={14} aria-hidden="true" /> {line}</span>
}

/** A loan's Delivery truck button: ask for the trips it hasn't got. */
export function TruckDialog({ g, s, trips = [], onClose, onDone }) {
  const has = (k) => trips.some((t) => t.kind === k)
  const [want, setWant] = useState({ deliver: false, collect: false, customerContact: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = g.kind === 'loan' && g.startDate && g.startDate <= s.today
  const doc = s.loanDocs?.[loanDocKey(g)] || g.doc || null
  async function save() {
    setBusy(true); setError('')
    try {
      const email = g.items?.[0]?.BorrowerEmail || (s.managers || []).find((m) => m.name === g.am)?.email || ''
      const n = await askForTrucks(s, { batchId: g.batchId, loanTo: g.loanTo, location: g.location, startDate: g.startDate, endDate: g.endDate, longTerm: g.longTerm, am: g.am, email,
        contact: doc?.contactNumber || '', shipping: doc?.authCell || '', devices: [...(g.items || []), ...(g.pending || [])] }, want)
      onDone(`${g.loanTo}: ${n === 1 ? 'a truck' : `${n} trucks`} asked for. Whoever books them is told.`)
    } catch (e) {
      setError(e?.code === 'permission-denied' ? 'The database refused it: the deliveries rule may not be published yet.' : e.message || String(e))
    } finally { setBusy(false) }
  }
  const tick = (k, label, note) => (
    <label className="eq-check">
      <input type="checkbox" disabled={has(k)} checked={has(k) || !!want[k]} onChange={(e) => setWant((w) => ({ ...w, [k]: e.target.checked }))} />
      {label}{has(k) ? ` (asked for already: ${trips.find((t) => t.kind === k).status === 'booked' ? 'booked' : 'to book'})` : note}
    </label>
  )
  return (
    <Dialog title={`Delivery truck: ${g.loanTo}`} description="Ask for a truck at the start or end of this loan. Whoever books the trucks is told, and it shows in Deliveries." onClose={onClose} width={480}>
      <div className="eq-form">
        {tick('deliver', 'A truck to take it there', started ? ' (the loan has started)' : g.startDate ? ` (${fmtDate(isoDay(g.startDate))})` : '')}
        {tick('collect', 'A truck to bring it back', g.longTerm ? ' (once it has an end date)' : g.endDate ? ` (${fmtDate(isoDay(g.endDate))})` : '')}
        {(want.deliver || want.collect) && (
          <label className="field"><span className="field-label">Contact on site for the driver</span><input className="input" value={want.customerContact} onChange={(e) => setWant((w) => ({ ...w, customerContact: e.target.value }))} maxLength={300} placeholder="Name and phone" /></label>
        )}
        {trips.length > 0 && <p className="eq-small">To change or cancel a truck, open it in <a href={'/deliveries/#/' + encodeURIComponent(trips[0].id)}>Deliveries</a>.</p>}
        {error && <Alert tone="critical" title="Not asked for">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !(want.deliver || want.collect)} onClick={save}>{busy ? 'Asking…' : 'Ask for it'}</Button>
        </div>
      </div>
    </Dialog>
  )
}

