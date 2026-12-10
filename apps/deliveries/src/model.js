/* Deliveries: every rule, pure (no Firebase here, so the tests run it outside Vite).

   A trip is one truck run: delivering equipment to a customer, or collecting it again. Most come from a demo
   loan (the tracker's New loan, or a loan's Delivery truck button: one trip for the start, one for the end);
   others are added by hand (a sale, an install). Whoever books the trucks (settings/deliveries.bookers, set
   here by an admin) is told when one is asked for, and every morning from a week before its day until it is
   booked (the Apps Script proxy: notifyDelivery_, sendDeliveryRemindersRun_, which repeat the date rules
   below in their own words).

   A trip from a loan has no day of its own: it follows the loan, so extending a loan moves its collection.
   `date` is kept on it only as it was when asked for, for when the loan can't be read. */

export const KINDS = { deliver: 'Delivery', collect: 'Collection' }
export const STATUSES = { 'to-book': 'To book', booked: 'Booked', done: 'Done', cancelled: 'Cancelled' }
/** The Delivery Process sheet's ticks, in its order. */
export const CHECKS = [
  ['assemble', 'Assemble onsite'],
  ['tools', 'Tools required'],
  ['relocate', 'Relocate from drop-off point'],
  ['test', 'Items require test on arrival'],
  ['crate', 'Crate storage onsite'],
]
/** How many days before its day a trip still to book is reminded about, every morning. */
export const REMIND_DAYS = 7

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A day as YYYY-MM-DD, from that (or a longer stamp) or DD/MM/YYYY (the tracker's loan forms); anything else is ''. */
export function isoDay(v) {
  const s = String(v ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}
const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))
/** Whole days from one YYYY-MM-DD to another (negative when `to` is earlier). */
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86400000)
export const addDays = (iso, n) => new Date(utc(iso) + n * 86400000).toISOString().slice(0, 10)

/** 18-Dec-2026. */
export function fmtDate(iso) {
  const d = isoDay(iso)
  return d ? `${+d.slice(8, 10)}-${MONTHS[+d.slice(5, 7) - 1]}-${d.slice(0, 4)}` : ''
}
/** Fri 18-Dec, with the year when it isn't this year's. */
export function fmtDay(iso, today = '') {
  const d = isoDay(iso)
  if (!d) return ''
  const wd = WEEKDAYS[new Date(utc(d)).getUTCDay()]
  return `${wd} ${+d.slice(8, 10)}-${MONTHS[+d.slice(5, 7) - 1]}${today && today.slice(0, 4) === d.slice(0, 4) ? '' : '-' + d.slice(0, 4)}`
}

/** The loan's own day for this trip: its start for a delivery, its end for a collection (none while it's long term). */
export function loanDay(trip, loan) {
  if (!trip?.batchId || !loan) return ''
  if (trip.kind === 'deliver') return isoDay(loan.startDate)
  return loan.longTerm ? '' : isoDay(loan.endDate)
}

/** The trip's day: the loan's while it can be read, else the one it was asked for with. */
export function tripDay(trip, loan) {
  if (!trip) return ''
  if (trip.batchId && loan) return loanDay(trip, loan)
  return isoDay(trip.date)
}

/**
 * Where a trip stands on `today`, for its row and badge:
 *   { day, days, tone, label }  tone: 'critical' (date passed, still to book), 'orange' (within a week, to book),
 *   'purple' (to book, later), 'green' (booked), 'neutral' (done, cancelled, or no day yet).
 */
export function tripState(trip, loan, today) {
  const day = tripDay(trip, loan)
  const days = day && today ? daysBetween(today, day) : null
  const when = days === null ? '' : days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : days > 0 ? `in ${days} days` : `${-days} days ago`
  const status = trip?.status || 'to-book'
  if (status === 'done') return { day, days, tone: 'neutral', label: 'Done' }
  if (status === 'cancelled') return { day, days, tone: 'neutral', label: 'Cancelled' }
  if (status === 'booked') return { day, days, tone: 'green', label: `Booked${trip.booking?.day ? ' for ' + fmtDay(trip.booking.day, today) : ''}` }
  if (!day) return { day, days, tone: 'neutral', label: trip?.batchId && loan?.longTerm && trip.kind === 'collect' ? 'To book once the loan has an end date' : 'To book: no day yet' }
  if (days < 0) return { day, days, tone: 'critical', label: `Not booked: its day was ${when}` }
  if (days <= REMIND_DAYS) return { day, days, tone: 'orange', label: `Book now: ${when}` }
  return { day, days, tone: 'purple', label: `To book: ${when}` }
}

/** The loan's day has moved since the truck was booked (a loan extended, or its start changed): its new day, else ''. */
export function movedSinceBooked(trip, loan) {
  if (trip?.status !== 'booked' || !trip.batchId || !loan || !trip.dateWhenBooked) return ''
  const now = loanDay(trip, loan)
  return now && now !== isoDay(trip.dateWhenBooked) ? now : ''
}

/** A trip from a loan that has since been returned or deleted, still to book: probably not needed any more. */
export function loanFinished(trip, loan) {
  return !!(trip?.batchId && trip.status === 'to-book' && loan && loan.status === 'closed')
}

/** Whether the morning reminder goes to the bookers today (the proxy's sendDeliveryRemindersRun_ says the same). */
export function remindToday(trip, loan, today) {
  if (!trip || trip.test || trip.status !== 'to-book' || trip.remindedOn === today || loanFinished(trip, loan)) return false
  const day = tripDay(trip, loan)
  if (!day) return false
  const days = daysBetween(today, day)
  return days >= 0 && days <= REMIND_DAYS
}

/** The list's views: what each shows, in day order (no day last). */
export const VIEWS = [['to-book', 'To book'], ['booked', 'Booked'], ['done', 'Done'], ['all', 'All']]
export function tripsFor(view, trips = [], loans = {}, { testMode = false, q = '' } = {}) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  const text = (t) => [t.customer, t.deliverTo, t.details, t.requestedByName, t.booking?.company, t.booking?.driver, KINDS[t.kind], ...(t.devices || [])].join(' ').toLowerCase()
  return trips
    .filter((t) => t && (testMode || !t.test))
    .filter((t) => view === 'all' ? true : view === 'done' ? t.status === 'done' || t.status === 'cancelled' : t.status === view)
    .filter((t) => !words.length || words.every((w) => text(t).includes(w)))
    .map((t) => ({ t, day: tripDay(t, loans[t.batchId]) }))
    .sort((a, b) => view === 'done'
      ? (b.day || '').localeCompare(a.day || '')
      : (a.day || '9999').localeCompare(b.day || '9999') || (a.t.customer || '').localeCompare(b.t.customer || ''))
    .map((x) => x.t)
}
/** How many trips each view holds, for its tab. */
export const viewCounts = (trips = [], loans = {}, opts = {}) => Object.fromEntries(VIEWS.map(([k]) => [k, tripsFor(k, trips, loans, opts).length]))

/** A loan's trips still wanted (not cancelled), by batchId, for the tracker's loan cards. */
export function tripsByLoan(trips = []) {
  const out = {}
  for (const t of trips) {
    if (!t?.batchId || t.status === 'cancelled') continue
    ;(out[t.batchId] ||= []).push(t)
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => (a.kind === 'deliver' ? 0 : 1) - (b.kind === 'deliver' ? 0 : 1))
  return out
}

/** The text of a short line about a loan's trips, for its card: "Truck: delivery booked, collection to book". */
export function loanTruckLine(trips = []) {
  if (!trips.length) return ''
  const part = (t) => `${t.kind === 'deliver' ? 'delivery' : 'collection'} ${t.status === 'booked' ? 'booked' : t.status === 'done' ? 'done' : 'to book'}`
  return 'Truck: ' + trips.map(part).join(', ')
}

const clean = (s, max) => String(s ?? '').trim().slice(0, max)

/**
 * The trips a loan asks for, as documents: a delivery at its start and/or a collection at its end. `loan` is what the
 * tracker knows of it ({ batchId, loanTo, location, startDate, endDate, longTerm, am, email, contact, shipping, devices }),
 * `want` the New loan / Delivery truck dialog's answers ({ deliver, collect, customerContact, deliverTo, details }).
 */
export function tripsForLoan(loan, want, me, now = Date.now()) {
  const out = []
  const rep = [loan.am, loan.contact, loan.email].map((s) => clean(s, 120)).filter(Boolean).join(', ')
  const base = {
    status: 'to-book', batchId: clean(loan.batchId, 80), test: /^testbatch_/.test(loan.batchId || ''),
    customer: clean(loan.loanTo, 200),
    deliverTo: clean(want.deliverTo || [loan.loanTo, loan.location].filter(Boolean).join('\n'), 1000),
    customerContact: clean(want.customerContact, 300),
    repContact: clean(rep, 300),
    reps: loan.am ? [{ uid: clean(loan.am, 120) === clean(me.name, 120) ? me.uid : '', name: clean(loan.am, 80), mobile: clean(loan.contact, 30) }] : [],
    routeLink: '', checks: {},
    details: clean(want.details ?? loan.shipping, 4000),
    devices: (loan.devices || []).map((d) => clean(d, 120)).filter(Boolean).slice(0, 60),
    booking: { day: '', time: '', company: '', driver: '', ref: '' },
    dateWhenBooked: '', remindedOn: '',
    requestedBy: me.uid, requestedByName: clean(me.name, 120), createdAt: now, updatedAt: now, updatedByName: clean(me.name, 120),
  }
  if (want.deliver) out.push({ ...base, kind: 'deliver', date: isoDay(loan.startDate) })
  if (want.collect) out.push({ ...base, kind: 'collect', date: loan.longTerm ? '' : isoDay(loan.endDate) })
  return out
}

/** A hired truck's fuel (the booking's `truck.fuel`). */
export const FUELS = { diesel: 'Diesel', ev: 'Electric (EV)' }
/**
 * The hired truck in a few words: the hire company, its size and its fuel ("Example Hire, 17-20 cbm, Electric (EV)").
 * `b` is the booking ({ day, time, company, driver, ref }), `truck` the rest of it ({ size, fuel, collectDay, collectTime }).
 */
export function truckLine(b = {}, truck = {}) {
  return [b?.company, truck?.size, FUELS[truck?.fuel]].map((s) => String(s ?? '').trim()).filter(Boolean).join(', ')
}

/** The most rep contacts a trip takes. */
export const MAX_REPS = 6

/**
 * A trip's rep contacts as rows ({ uid, name, mobile }; uid when they're on the hub, so they can be told about it). A
 * trip from before there were rows has only the sheet's text ("Jess C: 021 639 418 | John G: 021 025 8957"): it's read
 * back into rows. Empty rows are dropped.
 */
export function repsOf(t) {
  const rows = Array.isArray(t?.reps)
    ? t.reps
    : String(t?.repContact ?? '').split('|').map((part) => {
      const m = /^(.*?):\s*([+\d][\d\s()+-]{5,})$/.exec(part.trim())
      return m ? { name: m[1], mobile: m[2] } : { name: part, mobile: '' }
    })
  return rows
    .map((r) => ({ uid: clean(r?.uid, 128), name: clean(r?.name, 80), mobile: clean(r?.mobile, 30) }))
    .filter((r) => r.name || r.mobile)
    .slice(0, MAX_REPS)
}
/** The rep contacts as the printed sheet's one line: "Name: mobile | Name: mobile". */
export const repText = (reps) => clean(reps.map((r) => [r.name, r.mobile].filter(Boolean).join(': ')).join(' | '), 300)

/** A trip added by hand: what's missing before it can be saved, or ''. */
export function tripProblem(t) {
  if (!KINDS[t?.kind]) return 'Say whether it’s a delivery or a collection.'
  if (!clean(t.customer, 200) && !clean(t.deliverTo, 1000)) return 'Say who it’s for or where it goes.'
  if (!t.batchId && !isoDay(t.date)) return 'Give it a day.'
  return ''
}

/** A blank trip for New delivery. */
export function blankTrip(me, today, now = Date.now()) {
  return {
    kind: 'deliver', status: 'to-book', batchId: '', test: false, brand: 'cass', simproJob: '', date: today, customer: '', deliverTo: '', customerContact: '',
    emails: '', repContact: repText([{ name: clean(me.name, 80), mobile: clean(me.mobile, 30) }]),
    reps: [{ uid: me.uid, name: clean(me.name, 80), mobile: clean(me.mobile, 30) }], routeLink: '', checks: {}, details: '', devices: [],
    booking: { day: '', time: '', company: '', driver: '', ref: '' }, dateWhenBooked: '', remindedOn: '',
    requestedBy: me.uid, requestedByName: clean(me.name, 120), createdAt: now, updatedAt: now, updatedByName: clean(me.name, 120),
  }
}

/** A link worth making a QR code of: http(s) only (a maps link), else ''. */
export function safeLink(v) {
  const s = String(v ?? '').trim()
  return /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : ''
}

/** The activity log's line for a change, in words and counts only (never who it's for or where). */
export function activityLine(type, trips = []) {
  const n = trips.length
  const what = n === 1 ? `a ${trips[0].kind === 'collect' ? 'collection' : 'delivery'}` : `${n} truck trips`
  switch (type) {
    case 'requested': return `Asked for ${what}${trips.some((t) => t.batchId) ? ' for a demo loan' : ''}`
    case 'booked': return `Marked ${what} booked`
    case 'rebooked': return `Changed the booking of ${what}`
    case 'docket': return `Attached a delivery docket to ${what}`
    case 'docket-removed': return `Removed a delivery docket from ${what}`
    case 'unbooked': return `Put ${what} back to be booked`
    case 'done': return `Marked ${what} done`
    case 'cancelled': return `Cancelled ${what}`
    case 'bookers': return `Changed who books delivery trucks (${n} ${n === 1 ? 'person' : 'people'})`
    default: return `Changed the details of ${what}`
  }
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lines = (s) => esc(s).replace(/\n/g, '<br>')
/**
 * Which company a trip is for, as its printed sheet shows it: the name and the logo (in the site's /brand/ folder; the
 * Cass Medical one is the test bench's, `CASS_LOGO`). A trip without one is Cass Medical, as the paper sheet was.
 */
export const BRANDS = {
  cass: { name: 'Cass Medical', logo: '/brand/cass-medical.jpg' },
  chs: { name: 'Connected Healthcare', logo: '/brand/logo-full-colour.png' },
}
export const brandOf = (t) => (t?.brand === 'chs' ? 'chs' : 'cass')

/** A Simpro job number as typed ('209677', '#209677', ' 209677 ') → '209677'; anything else → ''. */
export function simproJobNo(v) {
  const m = /^\s*#?\s*(\d{3,9})\s*$/.exec(String(v ?? ''))
  return m ? m[1] : ''
}
/**
 * Simpro's page for a job. It wants an openHash, which it takes from us: PHP's uniqid(), the time in hex (seconds,
 * then five digits of microseconds), as apps/ansurtopdf/simpro.js makes it. Opening a job locks it in Simpro until
 * its tab is closed.
 */
export function simproJobUrl(no, now = Date.now()) {
  const n = simproJobNo(no)
  if (!n) return ''
  const hash = Math.floor(now / 1000).toString(16) + ((now % 1000) * 1000).toString(16).padStart(5, '0')
  return `https://cass.simprosuite.com/staff/editProject.php?jobID=${n}&openHash=${hash}`
}

/** What the driver is told beside the route's QR code (the route is a Google Maps link). */
export const MAPS_HOW = 'Scan with your phone’s camera and open the route in Google Maps.'

/**
 * The Delivery Process sheet as a page to print: two copies on one A4 page, one for the driver and one to keep, laid out
 * as the paper one. The page is two exact halves (148 mm each) with the cut line where they meet, and no page margin, so
 * the browser prints none of its own header or footer (the address, date, page number) and nothing spills onto a second
 * page: each copy is a fixed size and cuts off long text rather than growing. `qrSvg` is the route link's QR code (an
 * <svg>, made by the screen). The logo is the trip's company's (`BRANDS`); `origin` is the site's address, for a print
 * window that has none of its own. `job` is the Simpro job number (the trip's, else its loan's).
 */
export function sheetHtml(trip, { day = '', qrSvg = '', origin = '', job = '' } = {}) {
  const brand = BRANDS[brandOf(trip)]
  const jobNo = simproJobNo(trip.simproJob) || simproJobNo(job)
  const b = trip.booking || {}
  const tr = trip.truck || {}
  const pickUp = [tr.collectDay ? fmtDate(tr.collectDay) : '', String(tr.collectTime || '').trim()].filter(Boolean).join(' ')
  const truck = [truckLine(b, tr), pickUp ? `collect it ${pickUp}` : ''].filter(Boolean).join(' · ')
  const ticks = CHECKS.map(([k, label]) => `<div class="tick"><span class="box">${trip.checks?.[k] ? '&#10003;' : ''}</span>${esc(label)}</div>`).join('')
  const link = safeLink(trip.routeLink)
  const date = b.day ? fmtDate(b.day) + (b.time ? ' ' + esc(b.time) : '') : fmtDate(day)
  const devices = (trip.devices || []).length ? `<div class="devices"><b>${trip.kind === 'collect' ? 'Collect' : 'Deliver'}:</b> ${esc(trip.devices.join(', '))}</div>` : ''
  const copy = `
  <div class="half"><section class="sheet">
    <div class="top">
      <div class="logo"><img src="${esc(origin + brand.logo)}" alt="${esc(brand.name)}"></div>
      <h1>${trip.kind === 'collect' ? 'Collection' : 'Delivery'} Process</h1>
      <div class="meta"><div><span>Date:</span><b>${esc(date)}</b></div><div><span>Driver:</span><b>${esc(b.driver || '')}</b></div>${jobNo ? `<div><span>Job:</span><b>Simpro ${jobNo}</b></div>` : ''}</div>
    </div>
    ${truck ? `<div class="truck"><span>Truck:</span> ${esc(truck)}</div>` : ''}
    <div class="body">
      <div class="left">
        <div class="f"><span>Customer contact:</span><div class="v">${lines(trip.customerContact)}</div></div>
        <div class="f"><span>Rep contact:</span><div class="v">${lines(trip.repContact)}</div></div>
        <div class="f grow"><span>${trip.kind === 'collect' ? 'Collect from' : 'Deliver to'}:</span><div class="v tall">${lines(trip.deliverTo)}</div></div>
        <div class="route"><span>Delivery route to drop-off point</span>
          <div class="link">Link: ${link ? esc(link) : ''}</div>
          <div class="scan"><div class="qr">${qrSvg || ''}</div>${link ? `<div class="how">${esc(MAPS_HOW)}</div>` : ''}</div>
        </div>
      </div>
      <div class="right">
        ${ticks}
        <div class="f grow"><span>Details for delivery service:</span><div class="v tall">${lines(trip.details)}${devices}</div></div>
      </div>
    </div>
  </section></div>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${trip.kind === 'collect' ? 'Collection' : 'Delivery'} Process</title><style>
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font: 11pt Arial, Helvetica, sans-serif; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.half { height: 148mm; padding: 8mm 10mm 7mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
.half + .half { border-top: 1px dashed #888; position: relative; }
.half + .half::before { content: 'cut here'; position: absolute; top: 0.5mm; right: 10mm; font-size: 7pt; color: #888; }
.sheet { height: 100%; border: 1.5px solid #000; display: flex; flex-direction: column; overflow: hidden; }
.top { display: flex; align-items: center; gap: 6mm; padding: 2.5mm 4mm; border-bottom: 3px solid #009a44; flex: none; }
.logo { width: 52mm; flex: none; } .logo img { display: block; max-width: 100%; max-height: 15mm; }
h1 { flex: 1; margin: 0; font: 400 19pt Arial, sans-serif; text-align: center; }
.meta { flex: none; } .meta div { display: flex; gap: 3mm; align-items: center; margin: 0.8mm 0; } .meta span { width: 12mm; flex: none; font-size: 9pt; }
.meta b { display: inline-block; min-width: 40mm; max-width: 58mm; border-bottom: 1px solid #999; font-weight: 400; min-height: 4.5mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.truck { flex: none; padding: 1.2mm 4mm; border-bottom: 1.5px solid #000; font-size: 10pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .truck span { font-weight: 700; }
.body { flex: 1; display: flex; min-height: 0; }
.left, .right { flex: 1; padding: 2.5mm 4mm; display: flex; flex-direction: column; gap: 2mm; min-width: 0; min-height: 0; overflow: hidden; }
.left { border-right: 1.5px solid #000; padding-bottom: 0; }
.f span, .route > span { font-weight: 700; font-size: 10pt; }
.f { flex: none; }
.v { border: 1px solid #aaa; min-height: 6mm; padding: 1mm 2mm; font-size: 10pt; overflow: hidden; overflow-wrap: anywhere; }
.f > .v:not(.tall) { max-height: 15mm; }
.grow { flex: 1 1 0; display: flex; flex-direction: column; min-height: 10mm; } .grow .v { flex: 1; min-height: 0; }
.route { flex: none; border-top: 1.5px solid #000; margin: 0 -4mm; padding: 1.5mm 4mm 2mm; }
.link { font-size: 8pt; overflow-wrap: anywhere; margin: 0.5mm 0 1mm; max-height: 7mm; overflow: hidden; }
.scan { display: flex; align-items: center; gap: 4mm; }
.qr { width: 24mm; height: 24mm; flex: none; } .qr svg { width: 100%; height: 100%; display: block; }
.how { font-size: 9pt; font-weight: 700; line-height: 1.3; }
.tick { display: flex; align-items: center; gap: 3mm; font-size: 10.5pt; flex: none; }
.box { width: 5mm; height: 5mm; border: 1px solid #888; display: inline-flex; align-items: center; justify-content: center; font-size: 10pt; }
.devices { margin-top: 2mm; font-size: 9pt; }
</style></head><body>${copy}${copy}</body></html>`
}
