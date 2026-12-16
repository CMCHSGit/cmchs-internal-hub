/* The Dashboard tab: every open Simpro job in one sortable, filterable table, with the jobs that need a look at the top.

   Reading is read only (dashboard.js). Two things here are not Simpro's:
   - "Mark as read" is the hub's own note, shared by the team (store.js, `simproJobReads`). Nothing goes to Simpro.
   - "Assign" does write to Simpro: it opens the same review screen every change in this tool uses (Jobs.jsx ChangeSheet) and sends nothing
     until the person taps its button; technicians are only ever added (manage.js buildAssignPlan, held to that again by the relay).
   `store` is passed in so the page can be tried without Firebase. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button, Spinner, Switch, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { friendly, loadStaff, matchStaff } from './lookups.js'
import { buildAssignPlan } from './manage.js'
import {
  COMPLETE_SHOWN, NEW_JOB_DAYS, OPEN_STAGES, SORTS, STALE_DAYS, ageLabel, annotate, arrange, daysSince, filterRows, fmtDate, loadDashboardJobs, readPeopleView, readTechnicians, summarise, writePeopleView,
} from './dashboard.js'
import { ChangeSheet, leaveFrom, stageTone, useChange } from './Jobs.jsx'
import { Row, Sheet } from './Sheets.jsx'
import { readStaff, writeStaff } from './setupCache.js'

const STAGE_VIEWS = [['open', 'Open jobs'], ['Pending', 'Pending'], ['Progress', 'In progress'], ['Complete', 'Complete']]
const SHOWN = 150          // rows drawn before "Show more": a few hundred is fine, but a long list is slow to scroll on a phone
const STALE_AFTER = 5 * 60 * 1000 // the list is read again when the tab is opened again after this long

const keep = (key, fallback = '') => { try { return sessionStorage.getItem('simprojobs.dash.' + key) ?? fallback } catch { return fallback } }
const remember = (key, value) => { try { sessionStorage.setItem('simprojobs.dash.' + key, value) } catch { /* not kept */ } }
// The "My people" view is kept on this computer until the person changes it (the other filters only until the tab is closed).
const keepLong = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const rememberLong = (key, value) => { try { localStorage.setItem(key, value) } catch { /* not kept */ } }

/** `#/dashboard?show=stale` (what the morning alert opens) starts on that flag. */
const flagFromHash = () => {
  const m = /[?&]show=(look|stale|unassigned)\b/.exec(location.hash)
  return m ? m[1] : ''
}

const clock = (ms) => new Date(ms).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })

// ── Pieces ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function Flags({ row }) {
  const read = row.read
  return (
    <span className="sd-flags">
      {row.look && <Badge tone="orange">Needs a look · {ageLabel(row.ageDays)}</Badge>}
      {row.stale && <Badge tone="critical" className="sd-stale" >Over a month {row.stage === 'Pending' ? 'pending' : 'in progress'}</Badge>}
      {row.unassigned && <Badge tone="neutral">No technician</Badge>}
      {read && <span className="sd-read" title={`Marked as read${read.byName ? ' by ' + read.byName : ''} on ${fmtDate(read.readAt)}`}>✓ Read{read.byName ? ` · ${read.byName.split(' ')[0]}` : ''}</span>}
    </span>
  )
}

function SortHead({ label, k, sort, dir, onSort, className = '' }) {
  const on = sort === k
  return (
    <th scope="col" className={className} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="data-table-sort" onClick={() => onSort(k)}>{label}<span aria-hidden="true">{on ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}</span></button>
    </th>
  )
}

function JobRow({ row, picked, onPick, onRead, onUnread, onAssign, canAssign, busy, pinned }) {
  const inStage = row.inStageDays
  return (
    <tr className={`sd-row${pinned ? ' sd-row-look' : ''}${row.stale ? ' sd-row-stale' : ''}`}>
      <td className="sd-pick" data-label="Select">
        {row.unread ? <input type="checkbox" checked={picked} onChange={() => onPick(row.id)} aria-label={`Select job ${row.id}`} /> : null}
      </td>
      <td data-label="Job">
        <div className="sd-jobcell">
          <a className="sd-job" href={`#/job/${row.id}`} onClick={() => leaveFrom('dashboard')}>
            <span className="sd-no">#{row.id}</span> <span className="sd-title">{row.title}</span>
          </a>
          <Flags row={row} />
        </div>
      </td>
      <td data-label="Customer">{row.customer || '—'}</td>
      <td data-label="Site">{row.site || '—'}</td>
      <td data-label="Stage">
        <Badge tone={stageTone(row.stage)}>{row.stage || 'No stage'}</Badge>
        {inStage != null && OPEN_STAGES.includes(row.stage) && (
          <span className="sd-sub" title={row.since?.from === 'seen' ? `First seen in ${row.stage} on ${fmtDate(row.since.at)}` : row.since?.from === 'issued' ? `In ${row.stage} since it was made, ${fmtDate(row.since.at)}` : `Last changed in Simpro ${fmtDate(row.since.at)} (when it entered ${row.stage} isn’t known yet)`}>
            {ageLabel(inStage)}{row.since?.from === 'modified' ? ' since last change' : ''}
          </span>
        )}
      </td>
      <td data-label="Technicians">
        {row.techs.length ? <span className="sd-techs">{row.techs.map((t) => t.name || `Staff ${t.id}`).join(', ')}</span> : <span className="sd-none">{row.hasTechs ? 'Nobody yet' : '—'}</span>}
      </td>
      <td data-label="Created">{row.issued != null ? <>{fmtDate(row.issued)}<span className="sd-sub">{ageLabel(row.ageDays)} ago</span></> : '—'}</td>
      <td data-label="Due" className={row.due == null ? 'sd-empty' : undefined}>{row.due != null ? fmtDate(row.due) : '—'}</td>
      <td className="sd-actions" data-label="Actions">
        {row.unread && <Button size="sm" variant={pinned ? 'primary' : 'secondary'} disabled={busy} onClick={() => onRead([row.id])}>Mark read</Button>}
        {row.read && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onUnread(row.id)}>Mark unread</Button>}
        {canAssign && (row.stage === 'Pending' || row.stage === 'Progress' || row.stage === 'Complete') && <Button size="sm" variant="secondary" onClick={() => onAssign(row)}>Assign</Button>}
      </td>
    </tr>
  )
}

/** Pick the technician to add (people already on the job are left out). */
function AssignSheet({ staff, job, onPick, onClose }) {
  const [q, setQ] = useState('')
  const on = new Set(job.techs.map((t) => t.id))
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (staff || []).filter((s) => !on.has(s.id) && (!t || s.name.toLowerCase().includes(t)))
  }, [q, staff, job]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet title={`Assign a technician to job ${job.id}`} onClose={onClose} search={{ value: q, onChange: setQ, placeholder: 'Search staff by name', autoFocus: true }}>
      {job.techs.length > 0 && <p className="sj-hint">Already on it: {job.techs.map((t) => t.name || `Staff ${t.id}`).join(', ')}. The person you pick is added; no one is taken off.</p>}
      <ul className="sj-list">
        {shown.map((s) => <Row key={s.id} primary={s.name} sub={s.type === 'contractor' ? 'Contractor' : ''} onClick={() => onPick(s)} />)}
      </ul>
      {!shown.length && <p className="sj-empty">{staff ? `No one matches “${q.trim()}”.` : 'Loading staff…'}</p>}
    </Sheet>
  )
}

/** The review screen for one assignment: the exact change, then the button. Reuses the tool's own review and run (Jobs.jsx). */
function AssignReview({ call, companyId, job, person, onClose, onDone }) {
  const built = useMemo(() => { try { return { plan: buildAssignPlan({ job, person, companyId }) } } catch (e) { return { error: e.message } } }, [job, person, companyId])
  const change = useChange(call, built.plan)
  if (!built.plan) {
    return <Sheet title={`Job ${job.id}`} onClose={onClose}><Alert tone="warning" title="Nothing to change">{built.error}</Alert><Button variant="ghost" block onClick={onClose}>Back</Button></Sheet>
  }
  return (
    <ChangeSheet
      title={`Review: assign ${person.name} to job ${job.id}`}
      intro="This is exactly what will be changed in Simpro. The person is added to the job; nobody already on it is taken off."
      plan={built.plan} change={change} confirmLabel="Assign in Simpro" onClose={onClose} onDone={onDone}
    />
  )
}

// ── The page ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export default function Dashboard({ call, companyId, who, store }) {
  const [view, setView] = useState(() => keep('stage', 'open'))
  const [q, setQ] = useState(() => keep('q'))
  const [tech, setTech] = useState(() => keep('tech'))
  const [flag, setFlag] = useState(() => flagFromHash() || keep('flag'))
  const [sort, setSort] = useState(() => keep('sort', 'issued'))
  const [dir, setDir] = useState(() => keep('dir', 'desc'))
  const [limit, setLimit] = useState(SHOWN)
  // "My people": show only the jobs of the chosen people, and (if asked) jobs nobody is on. Kept per Simpro company, on this computer.
  const peopleKey = `simprojobs.dash.people.${companyId}`
  const [people, setPeople] = useState(() => readPeopleView(keepLong(peopleKey)))
  const peopleFor = useRef(peopleKey)
  useEffect(() => {
    if (peopleFor.current !== peopleKey) { peopleFor.current = peopleKey; setPeople(readPeopleView(keepLong(peopleKey))); return }
    rememberLong(peopleKey, writePeopleView(people))
  }, [people, peopleKey])
  useEffect(() => { remember('stage', view); remember('q', q); remember('tech', tech); remember('flag', flag); remember('sort', sort); remember('dir', dir) }, [view, q, tech, flag, sort, dir])
  useEffect(() => { setLimit(SHOWN) }, [view, q, tech, flag, sort, dir, people])
  // The morning alert opens #/dashboard?show=stale: follow it even when this tab is already open.
  useEffect(() => {
    const on = () => { const f = flagFromHash(); if (f) setFlag(f) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // The jobs. The open stages are read together; Complete (the newest 250) only when asked for.
  const [jobs, setJobs] = useState({ open: null, complete: null, busy: true, error: '', at: 0 })
  const loading = useRef(0)
  const load = useCallback(async (parts = ['open']) => {
    const mine = ++loading.current
    setJobs((j) => ({ ...j, busy: true, error: '' }))
    try {
      const got = {}
      if (parts.includes('open')) got.open = await loadDashboardJobs(call, companyId, OPEN_STAGES)
      if (parts.includes('complete')) got.complete = await loadDashboardJobs(call, companyId, ['Complete'])
      if (mine === loading.current) setJobs((j) => ({ ...j, ...got, busy: false, error: '', at: Date.now() }))
    } catch (e) {
      if (mine === loading.current) setJobs((j) => ({ ...j, busy: false, error: friendly(e) }))
    }
  }, [call, companyId])
  useEffect(() => { load(['open']) }, [load])
  useEffect(() => { if (view === 'Complete' && !jobs.complete && !jobs.busy) load(['complete']) }, [view, jobs.complete, jobs.busy, load])
  const refresh = useCallback(() => load(['open', ...(jobs.complete ? ['complete'] : [])]), [load, jobs.complete])
  // Back to this tab after a while away: read again, so what is on screen isn't hours old.
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible' && Date.now() - jobs.at > STALE_AFTER && !jobs.busy) refresh() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [jobs.at, jobs.busy, refresh])

  // Who has marked what as read, and what the morning timer has seen: both live. Neither stops the page working.
  const [reads, setReads] = useState({})
  const [readsOk, setReadsOk] = useState(null) // null = still loading, true, or the error text
  const [watch, setWatch] = useState({})
  useEffect(() => {
    const a = store.watchReads(companyId, (m) => { setReads(m); setReadsOk(true) }, (e) => setReadsOk(e?.code === 'permission-denied' ? 'The rules for read marks haven’t been published yet.' : 'Read marks couldn’t be loaded.'))
    const b = store.watchStages(companyId, setWatch, () => setWatch({}))
    return () => { a?.(); b?.() }
  }, [store, companyId])

  // Staff, for the technician filter and for Assign.
  const [staff, setStaff] = useState(() => readStaff(companyId))
  const [staffError, setStaffError] = useState('')
  useEffect(() => {
    if (staff) return undefined
    let live = true
    loadStaff(call, companyId).then((list) => { if (live) { setStaff(list); writeStaff(companyId, list) } }).catch((e) => { if (live) setStaffError(friendly(e)) })
    return () => { live = false }
  }, [call, companyId, staff])
  const me = useMemo(() => (staff && who ? matchStaff(staff, who)?.person || null : null), [staff, who])

  // What is shown.
  const all = useMemo(() => {
    const rows = [...(jobs.open?.rows || []), ...(view === 'Complete' ? jobs.complete?.rows || [] : [])]
    return annotate(rows, { now: Date.now(), reads, watch, companyId })
  }, [jobs.open, jobs.complete, view, reads, watch, companyId, jobs.at])
  const stages = view === 'open' ? OPEN_STAGES : [view]
  // The numbers above the table and the stage counts follow "My people" too, so they are the numbers for the jobs that view is about. While it is
  // on, the Technician list below it is not used (the two would only get in each other's way).
  // A Simpro that doesn’t list technicians can’t say whose a job is, so the view is left off rather than hiding every job.
  const peopleNow = useMemo(() => (jobs.open?.columns?.technicians === false ? { ...people, on: false } : people), [people, jobs.open])
  const forStage = useMemo(() => filterRows(all, { stages, people: peopleNow }), [all, view, peopleNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => summarise(forStage), [forStage])
  const shown = useMemo(() => filterRows(all, { q, stages, tech: peopleNow.on ? '' : tech, flag, people: peopleNow }), [all, q, view, tech, flag, peopleNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const staffName = (id) => (staff || []).find((s) => s.id === id)?.name || `Staff ${id}`
  const addPerson = (id) => { if (Number.isInteger(id) && id > 0) setPeople((p) => (p.ids.includes(id) ? p : { ...p, ids: [...p.ids, id] })) }
  const removePerson = (id) => setPeople((p) => ({ ...p, ids: p.ids.filter((x) => x !== id) }))
  // Pinning needs to know what is read: with the marks not loaded nothing is lifted (every old job would look unread).
  const { pinned, rest } = useMemo(() => arrange(shown, { sort, dir, pin: readsOk === true }), [shown, sort, dir, readsOk])
  const visibleRest = rest.slice(0, Math.max(0, limit - pinned.length))
  // Text and "soonest first" sorts start A to Z / soonest; dates and numbers start newest or longest first. Choosing the same one again flips it.
  const startsAscending = (k) => ['customer', 'site', 'tech', 'due', 'stage'].includes(k)
  const onSort = (k) => { if (sort === k) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(k); setDir(startsAscending(k) ? 'asc' : 'desc') } }
  const pickSort = (k) => { setSort(k); setDir(startsAscending(k) ? 'asc' : 'desc') }

  // Marking as read, one or many.
  const [toast, say] = useToast()
  const [confirmDialog, confirm] = useConfirm()
  const [picked, setPicked] = useState(() => new Set())
  const [marking, setMarking] = useState(false)
  useEffect(() => { setPicked((p) => new Set([...p].filter((id) => all.some((r) => r.id === id && r.unread)))) }, [all])
  const togglePick = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const markRead = async (ids) => {
    if (!ids.length || marking) return
    setMarking(true)
    try {
      await store.markRead(companyId, ids)
      setPicked(new Set())
      say(ids.length === 1 ? `Job ${ids[0]} marked as read` : `${ids.length} jobs marked as read`)
    } catch (e) {
      say(e?.code === 'permission-denied' ? 'Not marked: the rules for read marks haven’t been published yet.' : 'Not marked: ' + (e?.message || 'try again'))
    } finally { setMarking(false) }
  }
  const markAllLooks = async () => {
    const ids = pinned.map((r) => r.id)
    if (!ids.length) return
    const yes = await confirm({
      title: `Mark ${ids.length} ${ids.length === 1 ? 'job' : 'jobs'} as read?`,
      message: `This clears them from “Needs a look” for everyone on the team. It doesn’t change anything in Simpro.`, confirmLabel: 'Mark as read',
    })
    if (yes) markRead(ids)
  }
  const markUnread = async (id) => {
    try { await store.markUnread(companyId, id); say(`Job ${id} marked as unread`) } catch (e) { say('Not changed: ' + (e?.message || 'try again')) }
  }

  // Assigning.
  const [assign, setAssign] = useState(null) // { job } choosing, or { job, person } reviewing
  const assigned = async () => {
    const { job, person } = assign
    setAssign(null)
    await load(['open', ...(jobs.complete ? ['complete'] : [])])
    // Said from what Simpro holds now, not from the run: the list above was just read again, and this reads the one job once more.
    const ids = await readTechnicians(call, companyId, job.id).catch(() => null)
    say(!ids ? 'Couldn’t check the job in Simpro: look at it there to be sure' : ids.includes(person.id) ? `${person.name} is on job ${job.id}` : `${person.name} is not on job ${job.id} in Simpro`)
  }

  const degraded = jobs.open?.columns
  const nothingYet = !jobs.open && jobs.busy
  const stageCount = (s) => (s === 'open' ? counts.pending + counts.progress : s === 'Pending' ? counts.pending : s === 'Progress' ? counts.progress : null)

  return (
    <div className="sd">
      {/* The numbers that matter, each a way to narrow the table to those jobs. */}
      <div className="sd-stats" role="group" aria-label="Jobs that need attention">
        {[
          ['look', counts.look, 'Need a look', `Pending ${NEW_JOB_DAYS}+ days, not marked as read`, 'warn'],
          ['stale', counts.stale, 'Over a month', `${STALE_DAYS}+ days in Pending or In progress`, 'bad'],
          ['unassigned', counts.unassigned, 'No technician', 'Nobody assigned yet', ''],
        ].map(([key, n, label, hint, tone]) => (
          <button key={key} type="button" className={`sd-stat${flag === key ? ' sd-stat-on' : ''}${n && tone ? ' sd-stat-' + tone : ''}`} aria-pressed={flag === key} title={hint} onClick={() => setFlag(flag === key ? '' : key)}>
            <span className="sd-stat-n">{n}</span><span className="sd-stat-l">{label}</span>
          </button>
        ))}
        <span className="sd-stat-plain"><strong>{counts.pending}</strong> pending · <strong>{counts.progress}</strong> in progress</span>
      </div>

      <div className="sj-card sd-bar">
        <label className="field sd-search">
          <span className="field-label">Search</span>
          <input className="input" type="search" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck="false" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job number, title, customer, site or technician" />
        </label>
        <label className="field">
          <span className="field-label">Technician</span>
          <select className="sj-select sd-select" value={peopleNow.on ? '' : tech} disabled={peopleNow.on || (!staff && !staffError)} title={peopleNow.on ? 'My people is on: it chooses the technicians' : undefined} onChange={(e) => setTech(e.target.value)}>
            <option value="">{peopleNow.on ? 'My people (see below)' : !staff && !staffError ? 'Loading staff…' : 'Anyone'}</option>
            <option value="none">No one assigned</option>
            {me && <option value={String(me.id)}>Me ({me.name})</option>}
            {(staff || []).filter((s) => !me || s.id !== me.id).map((s) => <option key={s.id} value={String(s.id)}>{s.name}{s.type === 'contractor' ? ' (contractor)' : ''}</option>)}
          </select>
        </label>
        <label className="field sd-sort-pick">
          <span className="field-label">Sort by</span>
          <span className="sd-sort-row">
            <select className="sj-select sd-select" value={sort} onChange={(e) => pickSort(e.target.value)}>
              {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <button type="button" className="btn btn-secondary btn-md" onClick={() => setDir(dir === 'asc' ? 'desc' : 'asc')} aria-label={dir === 'asc' ? 'Sorted low to high; switch to high to low' : 'Sorted high to low; switch to low to high'}>{dir === 'asc' ? '▲' : '▼'}</button>
          </span>
        </label>
        <div className="sj-chips sd-stages" role="group" aria-label="Stage">
          {STAGE_VIEWS.map(([v, label]) => (
            <button key={v} type="button" className={`tag${view === v ? ' tag-selected' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>
              {label}{stageCount(v) != null ? ` (${stageCount(v)})` : ''}
            </button>
          ))}
        </div>
        <div className="sd-people" role="group" aria-label="My people">
          <Switch checked={people.on} onChange={(on) => setPeople((p) => ({ ...p, on }))} label="Only show my people’s jobs" />
          {people.ids.map((id) => (
            <button key={id} type="button" className="tag tag-selected sd-person" onClick={() => removePerson(id)} aria-label={`Take ${staffName(id)} out of my people`} title="Take out of my people">
              {staffName(id)} <span aria-hidden="true">×</span>
            </button>
          ))}
          <select className="sj-select sd-select sd-add-person" value="" disabled={!staff} aria-label="Add a person to my people" onChange={(e) => { addPerson(Number(e.target.value)); e.target.value = '' }}>
            <option value="">{!staff ? 'Loading staff…' : people.ids.length ? 'Add another person…' : 'Add a person…'}</option>
            {me && !people.ids.includes(me.id) && <option value={String(me.id)}>Me ({me.name})</option>}
            {(staff || []).filter((s) => !people.ids.includes(s.id) && (!me || s.id !== me.id)).map((s) => <option key={s.id} value={String(s.id)}>{s.name}{s.type === 'contractor' ? ' (contractor)' : ''}</option>)}
          </select>
          <Switch checked={people.unassigned} onChange={(unassigned) => setPeople((p) => ({ ...p, unassigned }))} label="Also show jobs with no technician" />
          {people.on && !people.ids.length && <span className="sj-hint">Add at least one person{people.unassigned ? '; until then only jobs with no technician are shown' : ''}.</span>}
          {people.on && degraded?.technicians === false && <span className="sj-hint">This Simpro doesn’t list technicians, so this can’t be worked out.</span>}
        </div>
        <div className="sd-refresh">
          {jobs.busy ? <span className="sj-busy"><Spinner size={16} /> Reading Simpro…</span> : jobs.at ? <span className="sj-hint">Updated {clock(jobs.at)}</span> : null}
          <Button size="sm" variant="secondary" disabled={jobs.busy} onClick={refresh}>Refresh</Button>
        </div>
      </div>

      {jobs.error && <Alert tone="critical" title="Couldn’t load the jobs" action={<Button size="sm" variant="secondary" onClick={refresh}>Try again</Button>}>{jobs.error}</Alert>}
      {readsOk && readsOk !== true && <Alert tone="warning" title="Read marks aren’t available">{readsOk} Jobs can still be looked through, but “Needs a look” can’t be worked out, so nothing is moved to the top.</Alert>}
      {degraded && (!degraded.technicians || !degraded.modified) && (
        <Alert tone="info" title="Simpro didn’t give every detail">
          {!degraded.technicians ? 'This Simpro doesn’t list a job’s technicians, so technicians can’t be shown or filtered. ' : ''}
          {!degraded.modified ? 'It doesn’t give the day a job last changed, so a job in progress is judged by the day it was made until the morning check has seen it.' : ''}
        </Alert>
      )}
      {jobs.open?.capped && <Alert tone="warning" title="Only part of the list is shown">There are more open jobs than this page reads. Use Find a job to search them all.</Alert>}

      {nothingYet && <div className="sj-busy" role="status"><Spinner size={20} /> Reading the open jobs from Simpro…</div>}

      {jobs.open && (
        <div className="sd-tablewrap">
          {picked.size > 0 && (
            <div className="sd-bulk" role="region" aria-label="Selected jobs">
              <strong>{picked.size}</strong> selected
              <Button size="sm" variant="primary" disabled={marking} onClick={() => markRead([...picked])}>Mark {picked.size === 1 ? 'it' : 'them'} as read</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
            </div>
          )}
          <div className="data-table-wrap">
            <table className="data-table sd-table">
              <thead>
                <tr>
                  <th scope="col" className="sd-pick"><span className="visually-hidden">Select</span></th>
                  <SortHead label="Job" k="id" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Customer" k="customer" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Site" k="site" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Stage" k="stage" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Technicians" k="tech" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Created" k="issued" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Due" k="due" sort={sort} dir={dir} onSort={onSort} />
                  <th scope="col"><span className="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {pinned.length > 0 && (
                  <tr className="sd-band"><td colSpan={9}>
                    <div className="sd-band-in">
                      <span><strong>Needs a look ({pinned.length})</strong> — Pending {NEW_JOB_DAYS}+ days and nobody has marked it as read. The longest waiting is first.</span>
                      <Button size="sm" variant="secondary" disabled={marking} onClick={markAllLooks}>Mark all {pinned.length} as read</Button>
                    </div>
                  </td></tr>
                )}
                {pinned.map((r) => <JobRow key={r.id} row={r} pinned picked={picked.has(r.id)} onPick={togglePick} onRead={markRead} onUnread={markUnread} onAssign={(job) => setAssign({ job })} canAssign={degraded?.technicians !== false} busy={marking} />)}
                {pinned.length > 0 && rest.length > 0 && <tr className="sd-band sd-band-rest"><td colSpan={9}><strong>Everything else ({rest.length})</strong></td></tr>}
                {visibleRest.map((r) => <JobRow key={r.id} row={r} picked={picked.has(r.id)} onPick={togglePick} onRead={markRead} onUnread={markUnread} onAssign={(job) => setAssign({ job })} canAssign={degraded?.technicians !== false} busy={marking} />)}
              </tbody>
            </table>
            {!shown.length && !jobs.busy && <p className="data-table-empty">{all.length ? 'No job matches these filters.' : view === 'Complete' && !jobs.complete ? 'Reading the complete jobs…' : 'No jobs to show.'}</p>}
          </div>
          {rest.length > visibleRest.length && <div className="sd-more"><Button variant="secondary" onClick={() => setLimit((n) => n + SHOWN)}>Show {Math.min(SHOWN, rest.length - visibleRest.length)} more ({rest.length - visibleRest.length} not shown)</Button></div>}
          {view === 'Complete' && jobs.complete && <p className="sj-hint">Showing the newest {Math.min(COMPLETE_SHOWN, jobs.complete.rows.length)} complete jobs. Use Find a job to search older ones.</p>}
          <p className="sj-hint sd-foot">“Mark as read” is the hub’s own note for the whole team and doesn’t change Simpro. Time in stage counts from the day the morning check first saw the job in that stage, or from the day it was made (Pending) or last changed (In progress) until then.</p>
        </div>
      )}

      {assign && !assign.person && <AssignSheet staff={staff} job={assign.job} onClose={() => setAssign(null)} onPick={(person) => setAssign({ job: assign.job, person })} />}
      {assign?.person && <AssignReview call={call} companyId={companyId} job={assign.job} person={assign.person} onClose={() => setAssign(null)} onDone={assigned} />}
      {confirmDialog}
      <Toast message={toast} />
    </div>
  )
}
