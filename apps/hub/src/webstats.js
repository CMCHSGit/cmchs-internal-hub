// Website stats (Enquiries > Website stats): how many people visit the public CHS website,
// what they look at and where they come from, counted by the website's own small tracker.
//
//   webStats/{day}_{dim}_{key}    { day 'yyyy-mm-dd' (New Zealand), dim, key, n }
//
// Counters only, added to by the web-enquiries Apps Script (backend/apps-script/web-enquiries,
// "WEBSITE STATISTICS"): nothing is kept about any visitor, no IP address, name or email.
//   dim 'view'     key 'all'                      page views
//   dim 'page'     key '/products/x/'             views of that page; also `title`, the page's title as last reported
//   dim 'session'  key 'all'                      visits (the first view of a visit)
//   dim 'ref'      key 'google.com' | 'direct'    where a visit came from
//   dim 'dev'      key 'mobile' | 'tablet' | 'desktop'
//   dim 'visitor'  key 'new' | 'returning'        first visit of the day by a browser
//   dim 'dwell'    key '/products/x/'             seconds the page was on screen, added up (each view up to 5 minutes)
//   dim 'dwelln'   key '/products/x/'             page views that reported a time, so dwell / dwelln is the average
//   dim 'visitorw' key 'all'                      first visit of the week by a browser (adds up to unique visitors that week)
//   dim 'visitorm' key 'all'                      first visit of the month by a browser (the same, for the month)
//   dim 'event'    key 'form_sent' | 'phone' | 'ask' | 'email'
//   dim 'evlabel'  key 'ask: BeneVision N1'       a click with what it was on
// firestore.rules lets only the Sales and Management teams and admins read them.

export const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]

/** What the website's clicks are called here. */
export const EVENT_LABELS = {
  form_sent: 'Enquiry sent',
  phone: 'Phone number tapped',
  ask: '“Ask about this product” clicked',
  email: 'Email address clicked',
  spam_blocked: 'Spam blocked (not saved)',
}
export const DEVICE_LABELS = { mobile: 'Phone', tablet: 'Tablet', desktop: 'Computer' }

/** The website's product areas and sections, by the first part of the page address. */
export const SECTION_LABELS = {
  home: 'Home', monitoring: 'Patient monitoring', anaesthesia: 'Anaesthesia', ventilation: 'Ventilation', infusion: 'Infusion',
  defibrillators: 'Defibrillators and AEDs', electrocardiography: 'Electrocardiography', surgical: 'Surgical',
  'minimally-invasive-surgery': 'Minimally invasive surgery', radiology: 'Radiology', pendants: 'Pendants', vocera: 'Vocera',
  education: 'Education', support: 'Support', contact: 'Contact', about: 'About us', solutions: 'Solutions', search: 'Search',
  faq: 'FAQ', 'patient-journey': 'Patient journey', privacy: 'Privacy', terms: 'Terms', 'other-products': 'Other products',
}
export const sectionLabel = key => SECTION_LABELS[key] || key

/**
 * The product areas in the pie, in the fixed order that gives each its colour: a colour follows the area, never its rank,
 * so an area keeps its colour whatever else is on the chart. The three left over are grouped as 'Other products'.
 */
export const PRODUCT_AREAS = ['monitoring', 'anaesthesia', 'ventilation', 'infusion', 'defibrillators', 'electrocardiography', 'surgical', 'vocera']
export const OTHER_PRODUCT_AREAS = ['minimally-invasive-surgery', 'radiology', 'pendants']

/** Page views by product area for the pie: [{ key, slot (colour 0-7, -1 for the grey 'other'), n, parts? }] in colour order, and their total. */
export function productAreas(sections) {
  const views = new Map(sections.map(s => [s.key, s.n]))
  const slices = PRODUCT_AREAS.map((key, slot) => ({ key, slot, n: views.get(key) || 0 })).filter(s => s.n > 0)
  const parts = OTHER_PRODUCT_AREAS.filter(k => views.get(k) > 0)
  const other = parts.reduce((a, k) => a + views.get(k), 0)
  if (other) slices.push({ key: 'other-products', slot: -1, n: other, parts })
  return { slices, total: slices.reduce((a, s) => a + s.n, 0) }
}

/**
 * Where each slice goes on a ring of the given circumference: its dash length (shortened by the gap, so the
 * card shows through as a thin line between slices) and its start offset. A lone slice has no gap.
 */
export function donutSegments(slices, circumference, gap = 2) {
  const total = slices.reduce((a, s) => a + s.n, 0)
  if (!total) return []
  let at = 0
  return slices.map(s => {
    const share = s.n / total
    const full = share * circumference
    const seg = { ...s, share, len: slices.length === 1 ? full : Math.max(0.5, full - gap), offset: -at }
    at += full
    return seg
  })
}

/** Which part of the site a page address belongs to: 'monitoring' for '/monitoring/benevision-v700/'. */
export function sectionOf(path) {
  const parts = String(path || '').toLowerCase().split('/').filter(Boolean)
  if (parts[0] === 'chs-website') parts.shift() // the staging address has this in front
  if (!parts.length || /^index\.html?$/.test(parts[0])) return 'home'
  return parts[0].replace(/\.html?$/, '')
}

/** Page views grouped by section: [{ key, n }], most first. */
export function bySection(rows) {
  const sums = new Map()
  for (const r of rows) if (r.dim === 'page') sums.set(sectionOf(r.key), (sums.get(sectionOf(r.key)) || 0) + (Number(r.n) || 0))
  return [...sums].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
}

/** The Monday of the week a yyyy-mm-dd day is in (the tracker counts weeks from Monday). */
export function weekStart(day) {
  const d = new Date(`${day}T00:00:00Z`)
  return shiftDay(day, (d.getUTCDay() + 6) % 7)
}
/** The first of the month a yyyy-mm-dd day is in. */
export const monthStart = day => `${day.slice(0, 7)}-01`

/** A date as yyyy-mm-dd in New Zealand, the way the Apps Script counts its days. */
export const nzDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(date)

/** The day n days before (or after, if negative) a yyyy-mm-dd day. */
export function shiftDay(day, n) {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

/** The days of the range, oldest first, ending today: 7 days is today and the 6 before it. */
export function rangeDays(days, today = nzDay()) {
  return Array.from({ length: days }, (_, i) => shiftDay(today, days - 1 - i))
}

/**
 * What to call a page in a list: its title if the tracker reported one, otherwise its address tidied up
 * ('/monitoring/benevision-vmax/' becomes 'Benevision vmax'; the home page is 'Home').
 */
export function pageName(key, title) {
  if (title) return title
  const parts = String(key || '').split('/').filter(Boolean)
  if (parts[0] === 'chs-website') parts.shift() // the staging address has this in front
  if (/^index\.html?$/.test(parts[parts.length - 1] || '')) parts.pop()
  if (!parts.length) return 'Home'
  const last = parts[parts.length - 1].replace(/\.html?$/, '').replace(/-/g, ' ')
  return last.charAt(0).toUpperCase() + last.slice(1)
}

/** The biggest few of one kind, summed over the range: [{ key, n }], most first. */
export function top(rows, dim, limit = 10) {
  const sums = new Map()
  for (const r of rows) if (r.dim === dim) sums.set(r.key, (sums.get(r.key) || 0) + (Number(r.n) || 0))
  return [...sums].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)).slice(0, limit)
}

const total = (rows, dim, key) => rows.reduce((s, r) => s + (r.dim === dim && (key === undefined || r.key === key) ? Number(r.n) || 0 : 0), 0)

/**
 * Everything the view shows, from the counters in the range. `daily` has a row for every day,
 * zero where nothing was counted, so the chart has no gaps. `conversion` is enquiries sent per
 * visit (null with no visits); it only counts enquiries sent from the website's own form.
 */
export function summarise(rows, days, today = nzDay()) {
  const list = rangeDays(days, today)
  const inRange = rows.filter(r => r.day >= list[0] && r.day <= list[list.length - 1])
  const byDay = new Map(list.map(day => [day, { day, views: 0, sessions: 0 }]))
  for (const r of inRange) {
    const d = byDay.get(r.day)
    if (!d) continue
    if (r.dim === 'view') d.views += Number(r.n) || 0
    if (r.dim === 'session') d.sessions += Number(r.n) || 0
  }
  const sessions = total(inRange, 'session')
  const formSent = total(inRange, 'event', 'form_sent')
  const views = total(inRange, 'view')
  const visitorDays = total(inRange, 'visitor')
  // Time on a page: seconds added up and page views that reported a time, per page, so the average is total / views.
  const dwell = new Map(), reported = new Map()
  for (const r of inRange) {
    if (r.dim === 'dwell') dwell.set(r.key, (dwell.get(r.key) || 0) + (Number(r.n) || 0))
    if (r.dim === 'dwelln') reported.set(r.key, (reported.get(r.key) || 0) + (Number(r.n) || 0))
  }
  const sum = m => [...m.values()].reduce((a, b) => a + b, 0)
  // The latest title the tracker reported for each page.
  const titles = new Map()
  for (const r of inRange) if (r.dim === 'page' && r.title && (!titles.has(r.key) || r.day >= titles.get(r.key).day)) titles.set(r.key, { day: r.day, title: r.title })
  const since = (dim, start) => rows.reduce((sum, r) => sum + (r.dim === dim && r.day >= start && r.day <= today ? Number(r.n) || 0 : 0), 0)
  return {
    // Unique visitors: each browser counted once for the period it is in. Today is the new and returning visitors of today;
    // this week and this month add up the "first visit of the week / month" counts since the Monday / the 1st.
    unique: { today: since('visitor', today), week: since('visitorw', weekStart(today)), month: since('visitorm', monthStart(today)) },
    perVisit: sessions ? views / sessions : null,
    perVisitor: visitorDays ? views / visitorDays : null,
    sections: bySection(inRange),
    products: productAreas(bySection(inRange)),
    totals: {
      views,
      sessions,
      newVisitors: total(inRange, 'visitor', 'new'),
      returning: total(inRange, 'visitor', 'returning'),
      formSent,
      phone: total(inRange, 'event', 'phone'),
    },
    conversion: sessions ? formSent / sessions : null,
    daily: [...byDay.values()],
    pages: top(inRange, 'page').map(p => ({ ...p, avgSec: reported.get(p.key) ? (dwell.get(p.key) || 0) / reported.get(p.key) : null, label: pageName(p.key, titles.get(p.key)?.title) })),
    timePerPage: sum(reported) ? sum(dwell) / sum(reported) : null,
    refs: top(inRange, 'ref'),
    devices: top(inRange, 'dev'),
    events: top(inRange, 'event'),
    labels: top(inRange, 'evlabel'),
  }
}

/** Seconds as "45s" or "2m 05s"; "–" when there is no time. */
export function duration(sec) {
  if (sec === null || sec === undefined || !(sec >= 0)) return '–'
  const s = Math.round(sec)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

/** n as a share of the whole, "42%"; "–" when there is no whole. */
export const percent = (n, whole) => (whole ? `${Math.round((n / whole) * 100)}%` : '–')

// ── Backend ───────────────────────────────────────────────────────────────

const devMode = import.meta.env?.DEV && !import.meta.env?.VITE_FIREBASE_API_KEY
let fsPromise = null
async function fs() {
  if (!fsPromise) {
    fsPromise = Promise.all([import('firebase/app'), import('firebase/firestore'), import('../../../shared/firestore.js')]).then(([{ getApp }, f, s]) => ({ f, db: s.firestore(getApp()) }))
  }
  return fsPromise
}

/**
 * The counters for the last `days` days (at least 31, so "this month" is always whole). Only the enquiry team may
 * read them (the rules refuse anyone else).
 */
export async function loadStats(days) {
  const span = Math.max(days, 31)
  if (devMode) return devRows(span)
  const { f, db } = await fs()
  const since = rangeDays(span)[0]
  const snap = await f.getDocs(f.query(f.collection(db, 'webStats'), f.where('day', '>=', since)))
  return snap.docs.map(d => d.data())
}

// Dummy numbers so the view can be seen when running the hub locally without Firebase.
function devRows(days) {
  const rows = []
  rangeDays(days).forEach((day, i) => {
    const sessions = 8 + ((i * 7) % 11)
    rows.push({ day, dim: 'view', key: 'all', n: sessions * 3 }, { day, dim: 'session', key: 'all', n: sessions })
    rows.push({ day, dim: 'page', key: '/', n: sessions, title: 'Connected Healthcare Systems' }, { day, dim: 'page', key: '/products/benevision-n1/', n: sessions, title: 'BeneVision N1' })
    for (const [key, title, share] of [['/monitoring/benevision-n1/', 'BeneVision N1', 5], ['/anaesthesia/a9/', 'A9 anaesthesia machine', 3], ['/ventilation/sv800/', 'SV800 ventilator', 2], ['/vocera/badge/', 'Vocera Badge', 2], ['/surgical/lights/', 'Surgical lights', 1], ['/radiology/dr/', 'Digital radiography', 1], ['/infusion/pump/', 'Infusion pump', 1]]) {
      rows.push({ day, dim: 'page', key, n: Math.ceil((sessions * share) / 6), title })
    }
    rows.push({ day, dim: 'dwell', key: '/', n: sessions * 20 }, { day, dim: 'dwelln', key: '/', n: sessions }, { day, dim: 'dwell', key: '/products/benevision-n1/', n: sessions * 75 }, { day, dim: 'dwelln', key: '/products/benevision-n1/', n: sessions })
    rows.push({ day, dim: 'ref', key: i % 3 ? 'google.com' : 'direct', n: sessions }, { day, dim: 'dev', key: i % 4 ? 'desktop' : 'mobile', n: sessions })
    rows.push({ day, dim: 'visitor', key: 'new', n: sessions - 2 }, { day, dim: 'visitor', key: 'returning', n: 2 })
    rows.push({ day, dim: 'visitorw', key: 'all', n: i % 7 === 0 ? sessions : 1 }, { day, dim: 'visitorm', key: 'all', n: i % 30 === 0 ? sessions : 1 })
    if (i % 5 === 0) rows.push({ day, dim: 'event', key: 'form_sent', n: 1 }, { day, dim: 'evlabel', key: 'ask: BeneVision N1', n: 2 }, { day, dim: 'event', key: 'ask', n: 2 })
  })
  return rows
}
