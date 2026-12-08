/* The demo tracker (INTEGRATION-PLAN.md step 4), rebuilt as a section of the
   one app at /equipment/. It replaced the old one on 19 Oct 2026: /demo/ and
   demo.chsnz.co.nz forward here, and the old addresses still work (linkTarget).
   It runs on the old one's Realtime Database until step 5 (STEP-5-PLAN.md).

   Views (which one, and its filters, live in the address: #/loans?am=…):
     Overview   your loans if you're an account manager, then everyone's
     Equipment  the list, search, status filters, an item's record and changes
     Loans      every loan and booking, and what can be done to each (LoanActions)
     New loan   (NewLoan), finished on its loan form (LoanForm)
     Scan       return, count, stocktake, by keyboard, scanner or camera
     Calendar   loans across the weeks
     Stock      Form 39, items removed from stock, filled in from photos of bag labels (StockRemoval)
     History    devices' history and the audit log
     Manage     retired items, kits, import/export, Simpro, test mode */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Boxes, CalendarDays, History as HistoryIcon, LayoutDashboard, MapPin, MoreHorizontal, PackageMinus, PlusCircle, ScanLine, SlidersHorizontal, Truck } from 'lucide-react'
import { Alert, Badge, Button, Dialog, Loading, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { StoreProvider, useStore } from './store.jsx'
import { DATE_FILTERS, FIELDS, STATUSES, actionCount, equipmentFilterOf, filterChips, filterChoices, findByIdOrNo, fmtDate, historyFor, isLoanLongTerm, isOut, kitAudit, linkTarget, loanSections, matchesFilters, overviewOf, searchEquipment, statusOf, storedDate, tileSeen, upcomingFor } from './model.js'
import { badgeText, setBadge } from '../../../shared/badges.js'
import { isLocal, readTiles } from './db.js'
import Loans from './Loans.jsx'
import { AddAssets, AdminDialog, ItemForm, RetireDialog } from './Items.jsx'
import Overview from './Overview.jsx'
import NewLoan from './NewLoan.jsx'
import { Status } from './BrowseEquipment.jsx'
import Scan from './Scan.jsx'
import AddToLoan from './AddToLoan.jsx'
import { useNarrow } from './useNarrow.js'
const Labels = lazy(() => import('./Labels.jsx')) // brings the QR drawing with it, only when labels are printed
import Calendar from './Calendar.jsx'
import History from './History.jsx'
import Manage from './Manage.jsx'
import StockRemoval from './StockRemoval.jsx'

// In the old tracker's order (Scan / Loan, Database, History, Loans, Calendar, then Import, Sold / Retired and
// Settings, which are Manage), after Overview, the old phone's home screen.
const VIEWS = [['overview', 'Overview', LayoutDashboard], ['new', 'New loan', PlusCircle], ['scan', 'Scan', ScanLine], ['equipment', 'Equipment', Boxes], ['history', 'History', HistoryIcon], ['loans', 'Loans', Truck], ['calendar', 'Calendar', CalendarDays], ['stock', 'Stock', PackageMinus], ['manage', 'Manage', SlidersHorizontal]]

function routeOf() {
  const [v, q] = location.hash.replace(/^#\/?/, '').split('?')
  const view = VIEWS.some(([id]) => id === v) || v === 'labels' ? v : 'overview' // labels: opened from the Equipment list's ticks, not a tab
  return { view, params: Object.fromEntries(new URLSearchParams(q || '')) }
}
const hashOf = (view, params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return '#/' + view + (q ? '?' + q : '')
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}

function Shell() {
  const s = useStore()
  const narrow = useNarrow()
  const [route, setRoute] = useState(routeOf)
  useEffect(() => {
    const f = () => setRoute(routeOf())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  // Filters change the address without a new history entry for every key typed.
  const setParams = (params) => { history.replaceState(null, '', hashOf(route.view, params)); setRoute({ view: route.view, params }) }
  // Another view, as a new history entry (Back returns).
  const go = (view, params = {}) => { location.hash = hashOf(view, params) }
  const [toast, showToast] = useToast()
  // An old-style link (?newLoan=, ?return=, ?extend=, ?reassign=, ?tab=), once the data is in: to its view, the query dropped.
  useEffect(() => {
    if (!s.ready || !location.search) return
    const sections = loanSections({ equipment: s.equipment, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, today: s.today, testMode: s.testMode, team: s.managers })
    const t = linkTarget(location.search, sections, s.upcoming, s.equipment)
    history.replaceState(null, '', location.pathname + (t ? hashOf(t.view, t.params) : location.hash))
    if (t) { setRoute({ view: t.view, params: t.params }); if (t.note) showToast(t.note) }
  }, [s.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  // Test mode is for admins and the testers an admin marks (users.trackerTester, shared/can.js); anyone else
  // signed in here has it switched off (old: updateTestModeUI, with two names written in).
  useEffect(() => { if (s.testMode && s.profile && !s.canTestMode) s.setTestMode(false) }, [s.testMode, s.profile, s.canTestMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // What needs this person (old: the phone's tab and app-icon badge): on Overview here, and on the hub's Demo
  // tab and the home-screen icon (shared/badges.js). Once the team and loan forms are in, and after every change.
  const needs = useMemo(() => {
    if (!s.ready || !s.extrasReady) return null
    const sections = loanSections({ equipment: s.equipment, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, today: s.today, testMode: s.testMode, team: s.managers })
    return actionCount(overviewOf(sections, { equipment: s.equipment, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, today: s.today, testMode: s.testMode, team: s.managers }), s.me)
  }, [s.ready, s.extrasReady, s.equipment, s.upcoming, s.loanMeta, s.loanDocs, s.today, s.testMode, s.me, s.managers])
  useEffect(() => { if (needs != null) setBadge('equipment', needs) }, [needs])

  if (s.error && !s.ready) return <div className="eq-page"><Alert tone="critical" title="The demo tracker didn’t load">{s.error}</Alert></div>
  if (!s.ready) return <div className="eq-page"><Loading /></div>
  return (
    <div className="eq-page">
      <div className="eq-head">
        <div>
          <h1 className="eq-title">Demo equipment</h1>
          <p className="eq-sub">Demo equipment, loans and bookings.</p>
        </div>
      </div>
      {isLocal && <Alert tone="info" title="Made-up equipment">This is the dev server without a .env: the equipment here is made up, and kept in this browser.</Alert>}
      {s.cutover?.readOnly && <Alert tone="warning" title="Read-only for a few minutes">The tracker’s data is moving to its new home. Everything shows as usual, but changes wait until it’s done.</Alert>}
      {s.error && <Alert tone="warning" title="Couldn’t refresh">{s.error}</Alert>}
      {/* Always in view while it's on (old: the orange "Test Mode" button in the header), so no one makes test loans by mistake. */}
      {s.testMode && <Alert tone="warning" title="Test mode is on in this browser">New loans are test loans (only seen with test mode on), and Simpro jobs and emails are pretended. <a href={hashOf('manage', { part: 'test' })}>Turn it off</a></Alert>}
      {narrow ? <TabBar route={route} needs={needs} /> : <nav className="eq-views" aria-label="Demo equipment">
        {VIEWS.map(([id, label, Icon]) => (
          <a key={id} href={hashOf(id)} className={`eq-view${route.view === id ? ' on' : ''}`} aria-current={route.view === id ? 'page' : undefined}>
            <Icon size={18} aria-hidden="true" />{label}
            {id === 'overview' && needs > 0 && <span className="eq-badge" aria-label={`, ${needs} need${needs === 1 ? 's' : ''} you`}>{badgeText(needs)}</span>}
          </a>
        ))}
      </nav>}
      {route.view === 'manage' ? <Manage s={s} params={route.params} setParams={setParams} onDone={showToast} />
        : route.view === 'calendar' ? <Calendar s={s} params={route.params} setParams={setParams} go={go} />
        : route.view === 'history' ? <History s={s} params={route.params} setParams={setParams} />
        : route.view === 'scan' ? <Scan s={s} params={route.params} setParams={setParams} go={go} onDone={showToast} />
        : route.view === 'stock' ? <StockRemoval s={s} />
        : route.view === 'labels' ? <Suspense fallback={<Loading />}><Labels s={s} params={route.params} /></Suspense>
        : route.view === 'new' ? <NewLoan key={JSON.stringify(route.params)} s={s} params={route.params} go={go} onDone={showToast} />
        : route.view === 'loans' ? <Loans s={s} params={route.params} setParams={setParams} go={go} />
        : route.view === 'equipment' ? <Equipment s={s} params={route.params} setParams={setParams} go={go} onDone={showToast} />
          : <Overview s={s} />}
      <Toast message={toast} />
    </div>
  )
}

// What an account manager on site reaches for, in the order they reach for it; the others sit under More.
const TAB_ORDER = ['overview', 'loans', 'new', 'scan', 'equipment']

/** The phone's tabs (the desktop row scrolls sideways and hides most of them): icon over label, five that fit, and More. */
function TabBar({ route, needs }) {
  const byId = Object.fromEntries(VIEWS.map((v) => [v[0], v]))
  const rest = VIEWS.filter(([id]) => !TAB_ORDER.includes(id))
  const inRest = rest.some(([id]) => id === route.view)
  const [more, setMore] = useState(false)
  const tab = ([id, label, Icon]) => (
    <a key={id} href={hashOf(id)} className={`eq-tab${route.view === id ? ' on' : ''}${id === 'new' ? ' eq-tab-new' : ''}`} aria-current={route.view === id ? 'page' : undefined}>
      <span className="eq-tab-icon"><Icon size={22} aria-hidden="true" />
        {id === 'overview' && needs > 0 && <span className="eq-badge" aria-label={`, ${needs} need${needs === 1 ? 's' : ''} you`}>{badgeText(needs)}</span>}
      </span>
      <span>{label}</span>
    </a>
  )
  return (
    <div className="eq-tabbar-wrap">
      <nav className="eq-tabbar" aria-label="Demo equipment">
        {TAB_ORDER.map((id) => tab(byId[id]))}
        <button type="button" className={`eq-tab${inRest ? ' on' : ''}`} aria-expanded={more || inRest} onClick={() => setMore((m) => !m)}>
          <span className="eq-tab-icon"><MoreHorizontal size={22} aria-hidden="true" /></span><span>More</span>
        </button>
      </nav>
      {(more || inRest) && <nav className="eq-tabbar eq-tabbar-more" aria-label="More of the demo equipment">{rest.map(tab)}</nav>}
    </div>
  )
}

function Equipment({ s, params, setParams, go, onDone }) {
  const [q, setQ] = useState('')
  // Ticked rows (old: the Database tab's tick boxes and selection bar): kept
  // across filters and searches, as the old basket was.
  const [sel, setSel] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [confirmDialog, confirm] = useConfirm()
  const filter = STATUSES.some((x) => x.key === params.show) ? params.show : 'all'
  // Filters, behind the button beside the status chips (#/equipment?model=…&at=…&shelf=…&tile=yes|no, and
  // date=made|bought|counted&from=…&to=… or none=1): while a date is chosen it shows as a column, oldest first.
  const fx = equipmentFilterOf(params), dates = fx.dates
  const [panel, setPanel] = useState(false)
  const [sort, setSort] = useState(() => ({ key: dates.field ? 'date' : 'CHSAssetNo', dir: 1, auto: true }))
  const sortKey = sort.key === 'date' && !dates.field ? 'CHSAssetNo' : sort.key
  // Tile sync's last-seen places, by Tile number (old: _tileLocationCache): the old database before the cutover, Firestore after it (db.js readTiles).
  const [tiles, setTiles] = useState(null)
  useEffect(() => { readTiles().then(setTiles) }, [])
  const tileOf = (e) => (e.TileNo ? (tiles ? tiles[String(e.TileNo).trim()] || null : undefined) : null)
  // An item's id; ?item= opens one (a loan's device row links here, as the old openDetailByAssetNo).
  const [open, setOpen] = useState(params.item || null)
  useEffect(() => { if (params.item) { setOpen(params.item); setMode('view') } }, [params.item])
  const [mode, setMode] = useState('view') // what's open for it: view | edit | retire | delete; or 'add' with no item
  const show = (id, m = 'view') => { setOpen(id); setMode(m) }
  const done = (msg) => { setOpen(null); setMode('view'); onDone?.(msg) }

  const ctx = { today: s.today, upcoming: s.upcoming, loanMeta: s.loanMeta, loanDocs: s.loanDocs, testMode: s.testMode, team: s.managers }
  const withStatus = useMemo(() => (s.equipment || []).map((e) => ({ e, st: statusOf(e, ctx) })),
    [s.equipment, s.upcoming, s.loanMeta, s.loanDocs, s.today, s.testMode]) // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => {
    const c = { all: withStatus.length }
    for (const { st } of withStatus) c[st.key] = (c[st.key] || 0) + 1
    return c
  }, [withStatus])

  const rows = useMemo(() => {
    const hits = searchEquipment(withStatus.map((x) => x.e), q), found = new Set(hits)
    const byRank = q.trim() && sort.auto // searching: best matches first, until a column heading is clicked
    const place = new Map(hits.map((e, i) => [e, i]))
    return withStatus.filter((x) => found.has(x.e) && (filter === 'all' || x.st.key === filter) && matchesFilters(x.e, x.st, fx)).sort((a, b) => {
      if (byRank) return place.get(a.e) - place.get(b.e)
      const k = sortKey
      const val = (x) => (k === 'status' ? x.st.key : k === 'tile' ? tileOf(x.e)?.location || '' : k === 'date' ? storedDate(x.e[dates.field]) : String(x.e[k] ?? ''))
      const av = val(a), bv = val(b)
      return av.localeCompare(bv, undefined, { numeric: true }) * sort.dir
    })
  }, [withStatus, q, filter, sort, tiles, fx.model, fx.at, fx.shelf, fx.tile, dates.field, dates.from, dates.to, dates.none]) // eslint-disable-line react-hooks/exhaustive-deps
  const undated = useMemo(() => (dates.field ? withStatus.filter((x) => !storedDate(x.e[dates.field])).length : 0), [withStatus, dates.field])
  const choices = useMemo(() => filterChoices(withStatus), [withStatus])
  // A picker's value as its list spells it (a link may have typed "whanganui hospital").
  const valueIn = (list, cur) => list.find((x) => x.toLowerCase() === cur.toLowerCase()) || cur
  const chips = filterChips({ ...fx, model: valueIn(choices.models, fx.model), at: valueIn(choices.places, fx.at), shelf: valueIn(choices.shelves, fx.shelf) })

  const pick = (k) => setParams({ ...params, show: k === 'all' ? '' : k })
  const pickDate = (k) => {
    setParams({ ...params, date: k || undefined, ...(k ? {} : { from: undefined, to: undefined, none: undefined }) })
    if (k) setSort({ key: 'date', dir: 1, auto: true })
  }
  const clearFilters = () => setParams({ ...params, model: undefined, at: undefined, shelf: undefined, tile: undefined, date: undefined, from: undefined, to: undefined, none: undefined })
  // A picker's list, with the value a link chose even if nothing on the list has it now.
  const listWith = (list, cur) => (cur && !list.some((x) => x.toLowerCase() === cur.toLowerCase()) ? [cur, ...list] : list)
  const picker = (key, label, any, list) => (
    <label className="field"><span className="field-label">{label}</span>
      <select value={valueIn(list, fx[key])} onChange={(ev) => setParams({ ...params, [key]: ev.target.value || undefined })}>
        <option value="">{any}</option>
        {listWith(list, fx[key]).map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </label>
  )
  const item = open && findByIdOrNo(s.equipment || [], open) // ?item= is an id (a loan's row) or an asset number (a label's QR)

  const ticked = (s.equipment || []).filter((e) => e && sel.has(e.id))
  // A device on a loan that hasn't started is still on the shelf: it isn't
  // returned, and counting it keeps it on that loan (the old count cleared it).
  const notLeft = (e) => isOut(e) && !!e.LoanStartDate && e.LoanStartDate > s.today
  const tickedOut = ticked.filter((e) => isOut(e) && !notLeft(e))
  const toggle = (id) => setSel((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allShown = rows.length > 0 && rows.every((x) => sel.has(x.e.id))
  const toggleShown = () => setSel((t) => { const n = new Set(t); rows.forEach((x) => (allShown ? n.delete(x.e.id) : n.add(x.e.id))); return n })
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
  async function act(fn) {
    setBusy(true)
    try { await fn() } catch (err) { onDone?.(err.message || String(err)) } finally { setBusy(false) }
  }
  // Return (old: returnFromSelection): the ticked ones that are out, from
  // whichever loans, as Scan's return list does; bookings waiting on them start.
  const returnTicked = () => act(async () => {
    const longTerm = tickedOut.some((e) => isLoanLongTerm(e.BatchID, ctx))
    const rest = ticked.length - tickedOut.length
    if (!(await confirm({ title: `Return ${plural(tickedOut.length, 'device')}?`, confirmLabel: 'Return',
      message: `${tickedOut.length === 1 ? 'It’s' : 'They’re'} marked as back in the office.`
        + (rest ? ` The other ${plural(rest, 'ticked device')} ${rest === 1 ? 'isn’t' : 'aren’t'} out, so ${rest === 1 ? 'it’s' : 'they’re'} left as ${rest === 1 ? 'it is' : 'they are'}.` : '')
        + (longTerm ? ' Some are on long-term loans: only return them if they’ve really come back.' : '') }))) return
    const r = await s.returnItems({ loanTo: '' }, tickedOut.map((e) => e.id))
    setSel(new Set())
    onDone?.(`${plural(r.returned, 'device')} returned${r.started ? `; ${plural(r.started, 'booking')} waiting on them started` : ''}.`)
  })
  // Count (old: countFromSelection): counted today, and any out marked back, as Scan's "Count it, it's back".
  const countTicked = () => act(async () => {
    if (!(await confirm({ title: `Count ${plural(ticked.length, 'device')}?`, confirmLabel: 'Count',
      message: `Each is marked as counted today${tickedOut.length ? `, and ${tickedOut.length === 1 ? 'the one on loan is' : `the ${tickedOut.length} on loan are`} marked as returned` : ''}.`
        + (ticked.some(notLeft) ? ' Any booked for a loan that hasn’t started stay on it.' : '') }))) return
    let back = 0
    for (const e of ticked) { const r = await s.countItem(e.id, { keepOnLoan: notLeft(e) }); if (r?.was?.out && !notLeft(e)) back++ }
    setSel(new Set())
    onDone?.(`${plural(ticked.length, 'device')} counted${back ? `, ${back} marked as returned` : ''}.`)
  })
  const COLUMNS = [['CHSAssetNo', 'Asset no.'], ['Model', 'Model'], ['SerialNo', 'Serial no.'], ...(dates.field ? [['date', dates.label]] : []),
    ['status', 'Status'], ['Location', 'Location'], ['ShelfLocation', 'Shelf'], ['tile', 'Tile']]

  return (
    <>
      <div className="eq-filterbar">
        <nav className="eq-filters" aria-label="Show">
          {[['all', 'All'], ...STATUSES.map((x) => [x.key, x.label])].map(([k, label]) => (
            <button key={k} type="button" className={`tag${filter === k ? ' tag-selected' : ''}`} aria-pressed={filter === k} onClick={() => pick(k)}>
              {label} <span className="eq-count">{counts[k] || 0}</span>
            </button>
          ))}
        </nav>
        <button type="button" className={`tag eq-filter-btn${chips.length ? ' eq-filter-on' : ''}`} aria-expanded={panel} aria-controls="eq-filter-panel" onClick={() => setPanel((x) => !x)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M3 6h11M18 6h3M3 12h4M11 12h10M3 18h13M20 18h1" /><circle cx="16" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="18" cy="18" r="2" />
          </svg>
          Filters{chips.length > 0 && <span className="eq-filter-n">{chips.length}</span>}
        </button>
      </div>
      {panel && (
        <section id="eq-filter-panel" className="card eq-filter-panel" aria-label="Filters">
          <div className="eq-filter-grid">
            {picker('model', 'Model', 'Any model', choices.models)}
            {picker('at', 'Hospital or customer', 'Anywhere', choices.places)}
            {picker('shelf', 'Shelf', 'Any shelf', choices.shelves)}
            <label className="field"><span className="field-label">Tile</span>
              <select value={fx.tile} onChange={(ev) => setParams({ ...params, tile: ev.target.value || undefined })}>
                <option value="">With or without</option><option value="yes">Has a Tile</option><option value="no">No Tile</option>
              </select>
            </label>
          </div>
          <div className="eq-datefilter" role="group" aria-label="Filter by date">
            <label className="field"><span className="field-label">Date</span>
              <select value={dates.key} onChange={(ev) => pickDate(ev.target.value)}>
                <option value="">Any date</option>
                {DATE_FILTERS.map(([k, , label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            {dates.field && (<>
              <label className="field"><span className="field-label">From</span>
                <input className="input" type="date" value={dates.from} max={dates.to || undefined} disabled={dates.none} onChange={(ev) => setParams({ ...params, from: ev.target.value || undefined })} />
              </label>
              <label className="field"><span className="field-label">To</span>
                <input className="input" type="date" value={dates.to} min={dates.from || undefined} disabled={dates.none} onChange={(ev) => setParams({ ...params, to: ev.target.value || undefined })} />
              </label>
              <button type="button" className={`tag${dates.none ? ' tag-selected' : ''}`} aria-pressed={dates.none} onClick={() => setParams({ ...params, none: dates.none ? undefined : '1' })}>
                Not recorded <span className="eq-count">{undated}</span>
              </button>
            </>)}
          </div>
          <div className="eq-filter-foot">
            <span className="text-sm text-muted eq-grow">{rows.length} of {withStatus.length} shown</span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!chips.length} onClick={clearFilters}>Clear all</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPanel(false)}>Done</button>
          </div>
        </section>
      )}
      {!panel && chips.length > 0 && (
        <div className="eq-filter-chips" role="group" aria-label="Filters on">
          {chips.map((c) => (
            <button key={c.key} type="button" className="tag tag-selected" aria-label={`Take off the filter ${c.label}`} onClick={() => setParams({ ...params, ...c.clear })}>
              {c.label} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear all</button>
        </div>
      )}
      <label className="field eq-search"><span className="visually-hidden">Search equipment</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Asset no., model, serial, hospital, shelf or notes" autoComplete="off" />
      </label>
      <div className="eq-actions-row eq-shown">
        <p className="text-sm text-muted eq-grow">{rows.length} of {withStatus.length} {withStatus.length === 1 ? 'item' : 'items'}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => go('labels')}>QR labels</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => show(null, 'add')}>+ Add assets</button>
      </div>
      {sel.size > 0 && (<>
        <div className="eq-selbar" role="region" aria-label="Ticked equipment">
          <div className="eq-selbar-head">
            <span className="eq-strong eq-grow">{sel.size} ticked</span>
            <Button size="sm" variant="ghost" className="eq-clear" disabled={busy} onClick={() => setSel(new Set())}>Clear</Button>
          </div>
          <div className="eq-selbar-btns">
          <Button size="sm" disabled={busy} onClick={() => go('new', { add: ticked.map((e) => e.CHSAssetNo).join(',') })}>New loan with these</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setMode('addToLoan')}>Add to a loan</Button>
          <Button size="sm" variant="secondary" disabled={busy || !tickedOut.length} title={tickedOut.length ? '' : 'None of the ticked ones are out'} onClick={returnTicked}>Return{tickedOut.length ? ` ${tickedOut.length}` : ''}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={countTicked}>Count</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => go('labels', { nos: ticked.map((e) => e.CHSAssetNo).join(',') })}>QR labels</Button>
          {ticked.length > 1 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setMode('kit')}>Make a kit</Button>}
          <Button size="sm" variant="ghost" className="eq-danger" disabled={busy} onClick={() => setMode('deleteTicked')}>Delete</Button>
          </div>
        </div>
        <div className="eq-selbar-gap" aria-hidden="true" />
      </>)}

      <div className="data-table-wrap">
        <table className="data-table eq-table">
          <thead><tr>
            <th className="eq-browse-tick"><input type="checkbox" checked={allShown} disabled={!rows.length} onChange={toggleShown} aria-label="Tick all shown" title="Tick all shown" /></th>
            {COLUMNS.map(([k, label]) => (
            <th key={k} aria-sort={sortKey === k ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
              <button type="button" className="data-table-sort" onClick={() => setSort((x) => ({ key: k, dir: x.key === k && !x.auto ? -x.dir : 1 }))}>
                {label}{sortKey === k && <span aria-hidden="true">{sort.dir > 0 ? '▲' : '▼'}</span>}
              </button>
            </th>
          ))}</tr></thead>
          <tbody>
            {rows.map(({ e, st }) => (
              <tr key={e.id} className={`data-table-row${sel.has(e.id) ? ' eq-browse-on' : ''}`} tabIndex={0} onClick={() => show(e.id)} onKeyDown={(ev) => { if (ev.key === 'Enter') show(e.id) }}>
                <td className="eq-browse-tick" data-label="Tick" onClick={(ev) => ev.stopPropagation()}>
                  <input type="checkbox" checked={sel.has(e.id)} onChange={() => toggle(e.id)} onKeyDown={(ev) => ev.stopPropagation()} aria-label={`Tick ${e.CHSAssetNo}`} />
                </td>
                <td data-label="Asset no."><span className="eq-strong">{e.CHSAssetNo}</span></td>
                <td data-label="Model"><div>{e.Model}{e.Description && <span className="eq-small">{e.Description}</span>}</div></td>
                <td data-label="Serial no." className="eq-mono">{e.SerialNo}</td>
                {dates.field && <td data-label={dates.label}>{storedDate(e[dates.field]) ? fmtDate(storedDate(e[dates.field])) : e[dates.field] || ''}</td>}
                <td data-label="Status"><Status st={st} /></td>
                <td data-label="Location">{isOut(e) ? e.Location : ''}</td>
                <td data-label="Shelf">{e.ShelfLocation}</td>
                <td data-label="Tile">{(() => {
                  const t = tileOf(e)
                  if (!t?.location) return ''
                  const seen = tileSeen(t)
                  return <span className="eq-small">{t.alert && <Badge tone="orange">{t.alert}</Badge>} {t.location}{seen.ago && <span className="eq-small" title={seen.at || undefined}>Seen {seen.ago}</span>}</span>
                })()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="data-table-empty">Nothing matches that.</p>}
      </div>

      {confirmDialog}
      {item && mode === 'view' && <ItemDialog e={item} ctx={ctx} s={s} go={go} tile={tileOf(item)} onClose={() => { setOpen(null); if (params.item) setParams({ ...params, item: undefined }) }} onAction={(m) => setMode(m)} />}
      {/* Adding needed the admin password in the old tracker (promptAddAsset); the hub admin role, as for delete. */}
      {mode === 'add' && (s.isAdmin ? <AddAssets s={s} onClose={() => setMode('view')} onDone={done} />
        : <AdminDialog s={s} title="Add equipment" onClose={() => setMode('view')} onConfirm={() => {}} />)}
      {item && mode === 'edit' && <ItemForm s={s} item={item} onClose={() => setMode('view')} onDone={done} />}
      {item && mode === 'retire' && <RetireDialog s={s} item={item} onClose={() => setMode('view')} onDone={done} />}
      {mode === 'addToLoan' && ticked.length > 0 && <AddToLoan s={s} items={ticked} onClose={() => setMode('view')} onDone={(msg) => { setSel(new Set()); setMode('view'); onDone?.(msg) }} />}
      {mode === 'kit' && ticked.length > 1 && <KitFromTicked s={s} ticked={ticked} onClose={() => setMode('view')} onDone={(msg) => { setSel(new Set()); setMode('view'); onDone?.(msg) }} />}
      {mode === 'deleteTicked' && ticked.length > 0 && (
        <AdminDialog s={s} title={`Delete ${plural(ticked.length, 'item')} for good?`} confirmLabel="Delete them" danger
          message={`${ticked.map((e) => e.CHSAssetNo).join(', ')}: they’re removed from the equipment list and can’t be brought back. To keep a record, retire them instead.`}
          onClose={() => setMode('view')} onConfirm={async () => { const n = await s.deleteItems(ticked.map((e) => e.id)); setSel(new Set()); setMode('view'); onDone?.(`${plural(n, 'item')} deleted.`) }} />
      )}
      {item && mode === 'delete' && (
        <AdminDialog s={s} title={`Delete ${item.CHSAssetNo} for good?`} message="It’s removed from the equipment list and can’t be brought back. To keep a record of it, retire it instead." confirmLabel="Delete it" danger
          onClose={() => setMode('view')} onConfirm={async () => { await s.deleteItem(item.id); done(`${item.CHSAssetNo} deleted.`) }} />
      )}
    </>
  )
}

/** A kit from the ticked items (old: Build Kit, then Save as Kit Group): one is the trigger, the rest its accessories. */
function KitFromTicked({ s, ticked, onClose, onDone }) {
  const [trigger, setTrigger] = useState(ticked[0].id)
  const t = ticked.find((e) => e.id === trigger) || ticked[0]
  const [label, setLabel] = useState(t.Model || t.CHSAssetNo || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rest = ticked.filter((e) => e.id !== t.id)
  async function save(ev) {
    ev.preventDefault()
    if (!label.trim()) return setError('Give the kit a name.')
    setBusy(true); setError('')
    try {
      const accessories = rest.map((e) => ({ assetNo: e.CHSAssetNo || '', model: e.Model || '', desc: e.Description || e.Notes || '' }))
      const key = 'kit_' + Date.now(), kit = { label: label.trim(), triggers: [t.CHSAssetNo || ''], accessories }
      await s.changeKits((k) => ({ ...k, [key]: kit }), kitAudit('made', key, kit))
      onDone(`Kit “${label.trim()}” made with ${accessories.length} ${accessories.length === 1 ? 'accessory' : 'accessories'}.`)
    } catch (e) { setError(e.message || String(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog title="Make a kit from these" description="When the trigger, or any other device of its model, is picked for a loan, the others are offered by model: any free unit of each can go." onClose={onClose} width={520}>
      <form className="eq-form" onSubmit={save}>
        <label className="field"><span className="field-label">Trigger device</span>
          <select value={t.id} onChange={(e) => { setTrigger(e.target.value); const n = ticked.find((x) => x.id === e.target.value); if (n) setLabel(n.Model || n.CHSAssetNo || '') }}>
            {ticked.map((e) => <option key={e.id} value={e.id}>{e.CHSAssetNo} · {e.Model}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">Kit name</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        <p className="eq-note">Accessories: {rest.map((e) => e.CHSAssetNo).join(', ')}</p>
        {error && <Alert tone="critical" title="Not made">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Make the kit'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** The Tile app, then its web map if the app isn't there (old: tileBtn). */
function FindOnTile({ uuid }) {
  return (
    <a className="btn btn-secondary btn-sm" href={`tile://find?uuid=${encodeURIComponent(uuid)}`}
      onClick={() => setTimeout(() => window.open('https://www.thetileapp.com/en-us/map', '_blank', 'noopener'), 1500)}>
      <MapPin size={14} aria-hidden="true" /> Find on Tile
    </a>
  )
}

/** An item's Tile, as Tile sync last saw it (old: loadTileLocation): any alert, the address, when, and a map. */
function TileSection({ tileNo, tile }) {
  if (tile === undefined) return <p className="eq-note">Fetching the Tile’s location…</p>
  if (!tile?.location) return <p className="eq-note">No Tile location yet (Tile sync fills it in).</p>
  const seen = tileSeen(tile)
  const lat = Number(tile.latitude), lng = Number(tile.longitude), has = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)
  const map = has ? `https://www.google.com/maps?q=${lat},${lng}` : `https://www.google.com/maps/search/${encodeURIComponent(tile.location)}`
  return (
    <>
      {tile.alert && <Alert tone="warning" title={`Tile ${tileNo}`}>{tile.alert}</Alert>}
      <dl className="eq-fields">
        <div><dt>Address</dt><dd>{tile.location}</dd></div>
        <div><dt>Last seen</dt><dd>{seen.ago || '—'}{seen.at && <span className="eq-small">{seen.at}</span>}</dd></div>
        {has && <div><dt>Coordinates</dt><dd className="eq-mono">{lat.toFixed(5)}, {lng.toFixed(5)}</dd></div>}
      </dl>
      <a href={map} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
    </>
  )
}

/**
 * An item's record (old: the detail panel): its status and booking, every
 * field, its Tile, its whole history (with due dates), and what can be done
 * with it: a new loan with it, or its loan opened (Return, Extend and the rest
 * are there), its history in History, Edit, Retire, Delete.
 */
function ItemDialog({ e, ctx, s, go, tile, onClose, onAction }) {
  const st = statusOf(e, ctx)
  const booking = upcomingFor(e, ctx.upcoming, ctx.testMode)
  const past = historyFor(e, s.history)
  const shown = FIELDS.filter(([k]) => e[k])
  // The loan it's on, else a booking waiting for it.
  const loan = useMemo(() => {
    const all = Object.values(loanSections({ ...ctx, equipment: s.equipment })).flat()
    return all.find((g) => g.items.some((i) => i.id === e.id)) || all.find((g) => (g.pending || []).some((i) => i.CHSAssetNo === e.CHSAssetNo)) || null
  }, [e, s.equipment]) // eslint-disable-line react-hooks/exhaustive-deps
  const key = loan && loan.kind + ':' + loan.key
  const gone = loan && loan.items.some((i) => i.id === e.id) && !(e.LoanStartDate && e.LoanStartDate > ctx.today)
  return (
    <Dialog title={`${e.CHSAssetNo} · ${e.Model || 'Item'}`} description={e.Description} onClose={onClose} width={720}>
      <Status st={st} />
      {booking && st.key !== 'booked' && (
        <p className="eq-note">Booked next for {booking.loanTo}, {fmtDate(booking.startDate)} to {fmtDate(booking.endDate)}.</p>
      )}
      <div className="eq-actions-row">
        {!isOut(e) && <Button size="sm" onClick={() => go('new', { add: e.CHSAssetNo })}>New loan with it</Button>}
        {loan && <Button size="sm" variant="secondary" onClick={() => go('loans', { open: key })}>Open its {loan.kind === 'booking' ? 'booking' : 'loan'}</Button>}
        {loan && gone && <Button size="sm" variant="secondary" onClick={() => go('loans', { open: key, act: 'return', nos: e.CHSAssetNo })}>Return</Button>}
        {loan && <Button size="sm" variant="secondary" onClick={() => go('loans', { open: key, act: 'extend' })}>Extend</Button>}
        {e.TileUUID && <FindOnTile uuid={e.TileUUID} />}
      </div>
      <dl className="eq-fields">
        {shown.map(([k, label]) => (
          <div key={k}><dt>{label}</dt><dd className={/MAC|SerialNo|UUID|DeviceID/.test(k) ? 'eq-mono' : ''}>{/Date$/.test(k) ? fmtDate(e[k]) : e[k]}</dd></div>
        ))}
      </dl>
      {e.TileNo && (<><h3 className="eq-h3">Tile’s last known location</h3><TileSection tileNo={e.TileNo} tile={tile} /></>)}
      <h3 className="eq-h3">History <button type="button" className="btn btn-ghost btn-sm" onClick={() => go('history', { q: e.CHSAssetNo })}>Open in History</button></h3>
      {past.length ? (
        <ul className="eq-history">
          {past.map((h) => (
            <li key={h.id}>
              <span className="eq-strong">{h.action}</span> {h.loanTo && `· ${h.loanTo}`}{h.location && `, ${h.location}`}
              <span className="eq-small">{fmtDate(String(h.ts || '').slice(0, 10))}{h.loanEnd && ` · due ${fmtDate(h.loanEnd)}`}{h.operator && ` · ${h.operator}`}{h.notes && ` · ${h.notes}`}</span>
            </li>
          ))}
        </ul>
      ) : <p className="eq-note">Nothing recorded yet.</p>}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost btn-md eq-danger" onClick={() => onAction('delete')}>Delete</button>
        <button type="button" className="btn btn-secondary btn-md" onClick={() => onAction('retire')}>Retire</button>
        <button type="button" className="btn btn-primary btn-md" onClick={() => onAction('edit')}>Edit</button>
      </div>
    </Dialog>
  )
}
