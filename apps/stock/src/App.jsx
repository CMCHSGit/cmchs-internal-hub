/* Stock take (internal.chsnz.co.nz/stock/, in the Service menu). Build step 1 of STOCKTAKE-PLAN.md: the list of stock
   takes, setting one up from MoneyWorks' product export (New.jsx), and a stock take's page with what it counts.
   Counting on phones, review and sign-off are the next steps.

   Routes: #/ the list, #/new set up, #/t/<id> one stock take.
   Who: users.stockRole (shared/can.js). Counters see what is counted but never quantities or costs. */
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ClipboardList, Package, Plus, Search } from 'lucide-react'
import { AuthProvider, useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Badge, Button, Loading, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { can } from '../../../shared/can.js'
import { fmtMoney, fmtNum, isOpen, STATUS, WHICH } from './model.js'
import { loadExpected, loadItems, setStatus, watchStocktakes } from './store.js'
import { NewStocktake } from './New.jsx'

export default function App() {
  return (
    <AuthProvider>
      <Page />
    </AuthProvider>
  )
}

const routeOf = () => {
  const h = location.hash
  if (/^#\/new\b/.test(h)) return { page: 'new' }
  const m = /^#\/t\/([^/?#]+)/.exec(h)
  return m ? { page: 'one', id: decodeURIComponent(m[1]) } : { page: 'list' }
}
export const go = (hash) => { location.hash = hash }

function Page() {
  const { user, profile, profileReady } = useAuth()
  const [route, setRoute] = useState(routeOf)
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const [toast, showToast] = useToast()
  useEffect(() => {
    const on = () => { setRoute(routeOf()); window.scrollTo({ top: 0 }) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const mayCount = can(profile, 'stock.count')
  useEffect(() => {
    if (!mayCount) return undefined
    return watchStocktakes(setList, (e) => { console.error(e); setError(e) })
  }, [mayCount])

  if (!user || !profileReady && !profile) return <div className="st-page"><Loading /></div>
  if (!mayCount) {
    return (
      <div className="st-page">
        <Head />
        <Alert tone="info" title="You don’t have a stock take role yet">
          Counting, setting up and signing off stock takes is for the people an admin has given a stock take role, in
          Settings › People and access. Ask an admin if you’re counting.
        </Alert>
      </div>
    )
  }
  const by = profile?.displayName || user?.email || ''
  const who = { by, mayManage: can(profile, 'stock.manage'), maySignOff: can(profile, 'stock.signoff') }

  let body
  if (error) body = <Alert tone="critical" title="Stock takes couldn’t be loaded">Check your connection and reload. If it keeps happening, the database rules may need publishing.</Alert>
  else if (!list) body = <Loading />
  else if (route.page === 'new') {
    body = who.mayManage
      ? <NewStocktake by={by} onDone={(id, n) => { showToast(`Set up: ${fmtNum(n)} products to count.`); go('#/t/' + encodeURIComponent(id)) }} />
      : <Alert tone="info" title="Only a stock admin sets up a stock take">Ask a stock admin, or an admin for the role.</Alert>
  } else if (route.page === 'one') {
    const t = list.find((x) => x.id === route.id)
    body = t ? <One t={t} who={who} showToast={showToast} /> : <Alert tone="info" title="This stock take isn’t here">It may have been removed. <a href="#/">See all stock takes</a>.</Alert>
  } else body = <List list={list} who={who} />

  return (
    <div className="st-page">
      {route.page !== 'list' && <a className="st-back" href="#/"><ArrowLeft size={16} aria-hidden="true" /> All stock takes</a>}
      {route.page === 'list' && <Head action={who.mayManage && <Button iconLeft={<Plus size={18} />} onClick={() => go('#/new')}>New stock take</Button>} />}
      {body}
      <Toast message={toast} />
    </div>
  )
}

function Head({ action }) {
  return (
    <div className="st-head">
      <div>
        <h1 className="st-title">Stock take</h1>
        <p className="st-sub">Count the store on your phone. The hub adds up the counts and lists the differences for accounts to type into MoneyWorks. It never changes MoneyWorks itself.</p>
      </div>
      {action}
    </div>
  )
}

const when = (ts) => {
  const d = ts?.toDate?.()
  return d ? d.toLocaleDateString('en-NZ', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-') : ''
}

function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: 'neutral' }
  return <Badge tone={s.tone}>{s.label}</Badge>
}

function List({ list, who }) {
  const open = list.filter(isOpen)
  const done = list.filter((t) => !isOpen(t))
  if (!list.length) {
    return (
      <div className="st-empty">
        <Package size={36} aria-hidden="true" />
        <p><strong>No stock takes yet.</strong></p>
        <p className="st-muted">{who.mayManage ? 'Set one up from MoneyWorks’ product export: New stock take.' : 'A stock admin sets one up; it shows here when counting opens.'}</p>
      </div>
    )
  }
  const cards = (items) => (
    <ul className="st-list">
      {items.map((t) => (
        <li key={t.id}>
          <a className="st-card" href={'#/t/' + encodeURIComponent(t.id)}>
            <span className="st-card-top"><span className="st-card-name">{t.name}</span><StatusBadge status={t.status} /></span>
            <span className="st-muted">{fmtNum(t.productCount)} products · {fmtNum(t.areas?.length || 0)} {t.areas?.length === 1 ? 'area' : 'areas'}</span>
            <span className="st-muted st-small">Set up by {t.createdByName || 'someone'} on {when(t.createdAt)}</span>
          </a>
        </li>
      ))}
    </ul>
  )
  return (
    <>
      {open.length > 0 && <section><h2 className="st-h2">Running</h2>{cards(open)}</section>}
      {done.length > 0 && <section><h2 className="st-h2">Earlier</h2>{cards(done)}</section>}
    </>
  )
}

/** One stock take: what it is, what it counts (with MoneyWorks' numbers for stock admins and approvers), and its next move. */
function One({ t, who, showToast }) {
  const seesExpected = who.mayManage || who.maySignOff
  const [items, setItems] = useState(null)
  const [expected, setExpected] = useState(null)
  const [q, setQ] = useState('')
  const [dialog, confirm] = useConfirm()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    loadItems(t.id).then((r) => live && setItems(r)).catch((e) => { console.error(e); live && setItems([]) })
    if (seesExpected) loadExpected(t.id).then((r) => live && setExpected(r)).catch((e) => { console.error(e); live && setExpected([]) })
    return () => { live = false }
  }, [t.id, seesExpected])

  const byCode = useMemo(() => new Map((expected || []).map((e) => [e.code, e])), [expected])
  const value = useMemo(() => (expected || []).reduce((s, e) => s + Math.max(0, e.qty) * (e.cost || 0), 0), [expected])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const hit = (i) => words.every((w) => [i.code, i.desc, i.cat, i.barcode, i.other].some((f) => (f || '').toLowerCase().includes(w)))
    return (items || []).filter(hit)
  }, [items, q])

  async function move(status, ask) {
    if (ask && !(await confirm(ask))) return
    setBusy(true)
    try {
      await setStatus(t, status, who.by)
      showToast(status === 'cancelled' ? 'Stock take cancelled.' : 'Saved.')
    } catch (e) {
      console.error(e)
      showToast('That didn’t save. Check your connection and try again.')
    } finally { setBusy(false) }
  }

  const scope = t.scope?.categories ? `${t.scope.categories.length} ${t.scope.categories.length === 1 ? 'category' : 'categories'}` : 'all categories'
  return (
    <div className="st-one">
      <div className="st-head">
        <div>
          <p className="st-overline">Stock take</p>
          <h1 className="st-title">{t.name}</h1>
          <p className="st-sub"><StatusBadge status={t.status} /> Set up by {t.createdByName || 'someone'} on {when(t.createdAt)}</p>
        </div>
      </div>

      <div className="st-tiles">
        <div className="st-tile"><span className="st-tile-label">Products to count</span><span className="st-tile-value">{fmtNum(t.productCount)}</span><span className="st-muted st-small">{WHICH[t.scope?.which] ? (t.scope.which === 'onHand' ? 'Held in MoneyWorks' : 'Stocked or held') : ''}, {scope}</span></div>
        <div className="st-tile"><span className="st-tile-label">Areas</span><span className="st-tile-value">{fmtNum(t.areas?.length || 0)}</span><span className="st-muted st-small">{(t.areas || []).join(', ')}</span></div>
        {seesExpected && <div className="st-tile"><span className="st-tile-label">Value at cost</span><span className="st-tile-value">{expected ? fmtMoney(value) : '…'}</span><span className="st-muted st-small">What MoneyWorks expects. Counters don’t see this.</span></div>}
        <div className="st-tile"><span className="st-tile-label">From</span><span className="st-tile-value st-tile-text">{t.source?.snapshot ? 'Snapshot' : 'Stock on hand'}</span><span className="st-muted st-small">{t.source?.snapshot ? 'Exported after Start Stocktake' : 'No snapshot in the export'}{t.source?.fileName ? ` · ${t.source.fileName}` : ''}</span></div>
      </div>

      {t.status === 'setup' && (
        <Alert tone="info" title="Next: counting on phones" action={who.mayManage && <Button variant="ghost" size="sm" disabled={busy} onClick={() => move('cancelled', { title: 'Cancel this stock take?', message: 'Nobody will be able to count on it. It stays in the list under Earlier, and MoneyWorks is not touched.', confirmLabel: 'Cancel stock take', cancelLabel: 'Keep it', danger: true })}>Cancel stock take</Button>}>
          Opening counting, so people can scan and count on their phones, comes with the next update to this section.
          Until then, check the list below is what you expect to count.
        </Alert>
      )}

      <section className="st-card st-items">
        <div className="st-items-head">
          <h2 className="st-h2"><ClipboardList size={18} aria-hidden="true" /> What it counts</h2>
          <label className="st-search">
            <Search size={16} aria-hidden="true" />
            <input className="input" type="search" placeholder="Code, name, category or barcode" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a product" />
          </label>
        </div>
        {!items ? <Loading /> : (
          <>
            <p className="st-muted st-small">{q ? `${fmtNum(shown.length)} of ${fmtNum(items.length)} products` : `${fmtNum(items.length)} products`}{shown.length > 200 ? ', the first 200 shown' : ''}</p>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead>
                  <tr><th>Code</th><th>Product</th><th>Category</th><th>Barcode</th>{seesExpected && <><th className="st-num">MoneyWorks</th><th className="st-num">Cost</th></>}</tr>
                </thead>
                <tbody>
                  {shown.slice(0, 200).map((i) => {
                    const e = byCode.get(i.code)
                    return (
                      <tr key={i.code}>
                        <td className="st-code">{i.code}{i.other && <span className="st-muted st-small"> · {i.other}</span>}</td>
                        <td>{i.desc}</td>
                        <td className="st-muted">{i.cat}</td>
                        <td className="st-code st-muted">{i.barcode}</td>
                        {seesExpected && <><td className={`st-num${e?.qty < 0 ? ' st-neg' : ''}`}>{e ? fmtNum(e.qty) : ''}{i.unit && e ? <span className="st-muted st-small"> {i.unit}</span> : ''}</td><td className="st-num">{e ? fmtMoney(e.cost) : ''}</td></>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      {dialog}
    </div>
  )
}
