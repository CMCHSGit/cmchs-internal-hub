// Enquiries (#/enquiries): what customers send through the contact form on the public
// website (enquiries.js; saved by backend/apps-script/web-enquiries). Its own tab in the
// header, next to Manage, with a red count of the ones nobody has picked up yet. Shown only
// to the Sales and Management teams and admins; the rules refuse everyone else.
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { Toast, failMsg, useToast } from './ui.jsx'
import { loadDirectory } from './people.js'
import WebStats from './WebStats.jsx'
import PictureViewer from './PictureViewer.jsx'
import { isoToday, shortDate } from './news.js'
import {
  MAX_NOTE, STATUSES as ENQUIRY_STATUSES, canView, deleteEnquiry, enquiryScope, loadEnquiries, loadFileBlob, loadFiles, newCount, pickUp, saveWork, sizeLabel,
  statusOf as enquiryStatusOf,
} from './enquiries.js'

export default function Enquiries({ user }) {
  const [dir, setDir] = useState(null)
  const [toast, showToast] = useToast()
  const [view, setView] = useState('enquiries') // enquiries | stats
  const [picture, setPicture] = useState(null) // { name, blob }: the attachment open in the viewer (kept here, not in a card)
  useEffect(() => { loadDirectory(user, async () => null).then(setDir).catch(e => { console.error(e); setDir({ users: [], directory: [] }) }) }, [])
  if (!dir) return <main className="pp-page" aria-busy="true"><span className="caption">Loading…</span></main>
  const me = dir.users.find(u => u.uid === user.uid) || { uid: user.uid, displayName: user.displayName, email: user.email }
  const ctx = { user, me: { ...me, uid: user.uid }, showToast, showPicture: setPicture }
  const scope = enquiryScope(ctx.me)
  return (
    <main className="pp-page">
      <div className="pp-head">
        <div className="section-head-text">
          <span className="section-stripes" aria-hidden="true"><span style={{ background: '#ef7d00' }} /><span style={{ background: '#554596' }} /></span>
          <span className="chs-overline">Enquiries</span>
          <h2>Website enquiries</h2>
        </div>
      </div>
      {scope === 'all' && (
        <div className="mg-actions" role="group" aria-label="View">
          {[['enquiries', 'Enquiries'], ['stats', 'Website stats']].map(([id, label]) => (
            <button key={id} className={`btn ${view === id ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
      )}
      {scope === 'service' && <div className="card mg-note"><span className="body-sm">You see the service requests. The other website enquiries go to the Sales and Management teams.</span></div>}
      {scope ? (view === 'stats' && scope === 'all' ? <WebStats /> : <EnquiriesList ctx={ctx} />) : <div className="alert">Website enquiries are for the Sales and Management teams and admins, and service requests for the Engineers team.</div>}
      {picture && <PictureViewer file={picture} onClose={() => setPicture(null)} />}
      <Toast text={toast} />
    </main>
  )
}

function EnquiriesList({ ctx }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [show, setShow] = useState('open') // open | done | all
  const allowed = !!enquiryScope(ctx.me)
  const reload = () => loadEnquiries(ctx.me).then(setList).catch(e => {
    console.error(e)
    setError(e?.code === 'permission-denied' ? 'Enquiries can’t be read yet: the Firestore rules for them haven’t been published.' : 'Couldn’t load them. Refresh to try again.')
    setList([])
  })
  useEffect(() => { if (allowed) reload() }, [allowed])
  if (!allowed) return <div className="alert">Website enquiries are for the Sales and Management teams and admins, and service requests for the Engineers team.</div>
  if (!list) return <span className="caption">Loading…</span>

  const shown = list.filter(e => show === 'all' || (show === 'done') === ((e.status || 'new') === 'done'))
  const patch = (id, x) => setList(l => l.map(y => (y.id === id ? { ...y, ...x } : y)))
  const waiting = newCount(list)

  return (
    <div className="stack-16">
      <div className="card mg-note">
        <span className="body-sm">What customers send through the contact form on the website. Sales, Management and admins get a push when one arrives. Pick it up so others know it’s looked after, reply to the customer from Outlook, then mark it done. Notes are private to the team.</span>
        <span className="caption">{waiting ? `${waiting} waiting for someone to pick up` : 'Nothing waiting'}</span>
      </div>
      <div className="mg-actions" role="group" aria-label="Show">
        {[['open', 'Open'], ['done', 'Done'], ['all', 'All']].map(([id, label]) => (
          <button key={id} className={`btn ${show === id ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={show === id} onClick={() => setShow(id)}>{label}</button>
        ))}
      </div>
      {error && <div className="alert">{error}</div>}
      {shown.length
        ? <div className="mg-list">{shown.map(e => <EnquiryCard key={e.id} e={e} ctx={ctx} onChange={x => patch(e.id, x)} onDeleted={reload} />)}</div>
        : !error && <div className="card pp-empty">{show === 'done' ? 'Nothing finished yet.' : 'No open enquiries.'}</div>}
    </div>
  )
}

function EnquiryStatus({ id }) {
  const s = enquiryStatusOf(id)
  return <span className={`badge mg-status-${s.tone}`}>{s.label}</span>
}

function EnquiryCard({ e, ctx, onChange, onDeleted }) {
  const [status, setStatus] = useState(e.status || 'new')
  const [note, setNote] = useState(e.note || '')
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const isDone = (e.status || 'new') === 'done'
  const collapsed = isDone && !expanded // finished ones show one line, like an inbox row
  const dirty = status !== (e.status || 'new') || note !== (e.note || '')
  useEffect(() => { setStatus(e.status || 'new'); setNote(e.note || '') }, [e.status, e.note])
  useEffect(() => { if (e.fileCount > 0 && !collapsed) loadFiles(e).then(setFiles).catch(err => { console.error(err); setFiles([]) }) }, [e.id, collapsed])

  async function run(fn, done) {
    setBusy(true)
    try { onChange(await fn()); ctx.showToast(done) } catch (err) { ctx.showToast(failMsg(err)) } finally { setBusy(false) }
  }
  async function open(file) {
    try {
      const blob = await loadFileBlob(e, file)
      // A picture opens in the page (PictureViewer: some phones refuse a pop-up opened after the file loads, and
      // the bare browser tab showed the customer's blank margin). A PDF still opens in a tab; anything else downloads.
      if (blob.type.startsWith('image/')) { ctx.showPicture({ name: file.name, blob }); return }
      const url = URL.createObjectURL(blob)
      if (canView(file.type)) window.open(url, '_blank', 'noopener')
      else { const a = document.createElement('a'); a.href = url; a.download = file.name; a.click() }
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) { ctx.showToast(failMsg(err)) }
  }
  async function remove() {
    if (!confirm('Delete this enquiry and its attachments? This can’t be undone.')) return
    try { await deleteEnquiry(e); onDeleted() } catch (err) { ctx.showToast(failMsg(err)) }
  }
  const when = e.createdMs ? shortDate(isoToday(new Date(e.createdMs))) : ''

  if (collapsed) {
    const clip = e.fileCount > 0 ? `${e.fileCount} attachment${e.fileCount === 1 ? '' : 's'}` : ''
    return (
      <article className="card mg-request mg-enq-done">
        <button type="button" className="mg-enq-toggle" aria-expanded="false" onClick={() => setExpanded(true)}>
          <span className="mg-row-text">
            <span className="news-meta">
              <EnquiryStatus id={e.status} />
              <span className="caption">{e.topic}</span>
              {e.product && <span className="caption">{e.product}</span>}
              <span className="caption">{when}</span>
              {clip && <span className="mg-clip" role="img" aria-label={clip} title={clip}><Icon name="paperclip" size={14} /></span>}
            </span>
            <span className="person-name">{e.name}{e.organisation ? ` · ${e.organisation}` : ''}</span>
            <span className="caption">{e.email}{e.phone ? ` · ${e.phone}` : ''}</span>
          </span>
          <Icon name="chevron-down" size={16} />
        </button>
        {ctx.me.role === 'admin' && (
          <button className="icon-btn" onClick={remove} aria-label="Delete" title="Delete"><Icon name="trash" size={16} /></button>
        )}
      </article>
    )
  }

  return (
    <article className="card mg-request">
      <div className="mg-row-text">
        <div className="news-meta">
          <EnquiryStatus id={e.status} />
          <span className="caption">{e.topic}</span>
          {e.product && <span className="caption">{e.product}</span>}
          <span className="caption">{when}</span>
          {isDone && <button type="button" className="btn btn-secondary mg-enq-hide" aria-expanded="true" onClick={() => setExpanded(false)}>Hide details</button>}
        </div>
        <span className="person-name">{e.name}{e.organisation ? ` · ${e.organisation}` : ''}</span>
        <span className="caption">
          <a href={`mailto:${e.email}`}>{e.email}</a>{e.phone ? ` · ${e.phone}` : ''}
        </span>
        <span className="body-sm mg-pre">{e.message}</span>
        {e.page && <span className="caption">Sent from {e.page}</span>}
        {e.journey?.length > 0 && <span className="caption mg-enq-journey">Pages viewed in that visit: {e.journey.join(' → ')}</span>}
        {e.fileCount > 0 && (
          <div className="stack-10">
            <span className="chs-overline">Attachments</span>
            {!files && <span className="caption">Loading…</span>}
            {files && !files.length && <span className="caption">The attachments can’t be found.</span>}
            {files && files.map(f => (
              <button key={f.id} className="btn btn-secondary" onClick={() => open(f)}>
                <Icon name="file-check" size={16} /> {f.name} · {sizeLabel(f.bytes)}
              </button>
            ))}
          </div>
        )}
        {e.handledBy && <span className="caption">{e.status === 'done' ? 'Handled' : 'Being handled'} by {e.handledBy}</span>}
        <div className="mg-reply">
          <span className="chs-overline">Team note (private)</span>
          <div className="mg-reply-row">
            <select className="pp-input mg-select-sm" value={status} onChange={x => setStatus(x.target.value)} aria-label="Status">
              {ENQUIRY_STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <input className="pp-input" value={note} onChange={x => setNote(x.target.value)} placeholder="What happened? (only the team sees this)" aria-label="Team note" maxLength={MAX_NOTE} />
            <button className="btn btn-primary" disabled={!dirty || busy} onClick={() => run(() => saveWork(ctx.user, e, { status, note }), 'Saved.')}>Save</button>
          </div>
          {(e.status || 'new') === 'new' && (
            <button className="btn btn-secondary" disabled={busy} onClick={() => run(() => pickUp(ctx.user, e), 'It’s yours.')}>
              <Icon name="clipboard-check" size={16} /> I’ll take this
            </button>
          )}
        </div>
      </div>
      {ctx.me.role === 'admin' && (
        <button className="icon-btn" onClick={remove} aria-label="Delete" title="Delete"><Icon name="trash" size={16} /></button>
      )}
    </article>
  )
}
