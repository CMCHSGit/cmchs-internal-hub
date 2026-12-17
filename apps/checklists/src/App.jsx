/* Checklists, as a section of the one app (INTEGRATION-PLAN.md step 3), under Service.

   A to-do list, much like Microsoft To Do, that a team can share: make a list, type a task and press Enter,
   tick it off, and the people it is shared with see it live. Tasks that are done drop into a Completed section
   under the open ones. It is for anything: a job, a trip, an install, a round of planned maintenance.

   A task can carry more when it needs to. A list can have several steps to tick on every task ("Software
   upgraded", "Changed config": a task is done when all its steps are). And a list made from the device export
   of a central station (the N1 monitor software upgrade at North Shore, 218 devices all over the hospital)
   keeps everything it had: each item is a device with its serial number, status and location, it groups and
   filters by department so people can walk a ward at a time, it can be scanned by its label, and importing a
   newer export refreshes each device and keeps its ticks. Those extras show only on a list that has them;
   a plain list of tasks never shows a column of empty "serial number" and "status".

   Like an ask, a list is seen only by the people it is shared with. Whoever made it (an admin, or someone in
   the Engineers or Management team) imports, changes the steps, shares, renames and deletes, and can edit any
   task; everyone it is shared with ticks, adds tasks, writes notes and exports (rules/firestore.rules,
   `checklists`; the buttons here only reflect it). An ask can attach one of your lists, which shares it with
   whoever the ask goes to. Which list is open lives in the address (#/<listId>), so a link opens it. */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight, Download, FileSpreadsheet, Link2, Plus, ScanBarcode, Share2, Trash2, X } from 'lucide-react'
import { AuthProvider, useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Badge, Button, Dialog, Loading, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import { XLSXLite } from '../../simprosync/reader.js'
import {
  DEFAULT_STEPS, MAX_STEPS, NO_DEPARTMENT, mainOf, STATUSES, STATUS_ORDER, detailsOf, filterItems, findBySerial, groupByDepartment, latestTick, newDevice, newStepId, niceStamp,
  newOnly, parseDevices, parseTaskLines, progressOf, sharedSerials, sortItems, stamp, stateOf, stepsFromText, stepsOf, summarise, tickOf,
} from './model.js'
import { downloadCsv, downloadXlsx } from './export.js'
import StepChecks from './StepChecks.jsx'
import MultiSelect from './MultiSelect.jsx'
import { NO_FILTER, loadView, saveView } from './prefs.js'
import {
  addDevice, addDevices, createList, editItem, importInto, markLost, notifyShared, removeItem, removeList, renameList, resetItem, saveSharing, saveSteps, setNote, setStep, watchItems, watchLists, watchPeople,
} from './store.js'

// The camera and its barcode reader load only when someone scans.
const Scan = lazy(() => import('./Scan.jsx'))

const EDIT_TEAMS = ['Engineers', 'Management']
// The teams an ask can go to (rules: isAsk); a list is shared with the same ones.
const TEAMS = ['Admin', 'Management', 'Engineers', 'Sales', 'Application']
const NO_DEPT_LABEL = 'No department'
const STATUS_TONE = { Working: 'green', Standby: 'purple', Offline: 'orange', Shutdown: 'neutral' }

const readError = (e, what) => (e?.code === 'permission-denied'
  ? `The database refused ${what}. The checklists rule may not be published in Firebase yet: an admin pastes rules/firestore.rules into the console.`
  : `Could not ${what.replace(/^to /, '')}: ${e?.message || e}`)

const plural = (n, one, many) => (n === 1 ? one : many)

/** Which list is open: the address's #/<listId>, or '' for the lists. */
function useHashId() {
  const read = () => decodeURIComponent(location.hash.replace(/^#\/?/, '').split(/[?/]/)[0] || '')
  const [id, setId] = useState(read)
  useEffect(() => {
    const f = () => setId(read())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return id
}

export default function App() {
  return (
    <AuthProvider>
      <Checklists />
    </AuthProvider>
  )
}

function Checklists() {
  const { user, profile, profileReady } = useAuth()
  const id = useHashId()
  if (user === undefined || (user && !profileReady)) return <div className="cl-page"><Loading /></div>
  const canCreate = profile?.role === 'admin' || EDIT_TEAMS.includes(profile?.team)
  const me = { uid: user?.uid || '', team: profile?.team || '', name: profile?.displayName || user?.displayName || 'Someone' }
  return id ? <ListView key={id} id={id} me={me} /> : <Lists me={me} canCreate={canCreate} />
}

// ── The lists ──────────────────────────────────────────────────────────────────────────────────────

const sharedWith = (l) => Math.max(0, (l.people || []).filter((u) => u !== l.createdBy).length) + (l.teams || []).length

function Lists({ me, canCreate }) {
  const [lists, setLists] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState('') // '' | 'new' (by hand) | 'sheet' (from a device export)
  const [toastMsg, toast] = useToast()

  useEffect(() => {
    try { return watchLists(me, setLists, (e) => setError(readError(e, 'to read the lists'))) } catch (e) { setError(readError(e, 'to read the lists')) }
  }, [me.uid, me.team])

  return (
    <div className="cl-page">
      <div className="cl-head">
        <div>
          <h1 className="cl-title">Checklists</h1>
          <p className="cl-sub">Lists of things to do, ticked off on your own or with a team: a job, an install, a round of maintenance. You see the lists you made and the ones shared with you.</p>
        </div>
        {canCreate && (
          <div className="cl-head-actions">
            <Button iconLeft={<Plus size={18} />} onClick={() => setCreating('new')}>New list</Button>
            <Button variant="secondary" iconLeft={<FileSpreadsheet size={18} />} onClick={() => setCreating('sheet')}>From a device export</Button>
          </div>
        )}
      </div>
      {error && <Alert tone="critical" title="Not everything loaded">{error}</Alert>}
      {lists === null && !error && <Loading />}
      {lists?.length === 0 && (
        <div className="cl-empty">
          <p><b>No lists here yet.</b></p>
          <p>{canCreate
            ? 'Choose New list, name it, and start adding tasks. Then share it with the people doing the job. To check a lot of equipment, From a device export builds a list from a spreadsheet of devices (.xlsx or .csv).'
            : 'Someone shares a list with you, or attaches one to an ask, and it appears here. An admin, or someone in the Engineers or Management team, makes them.'}</p>
        </div>
      )}
      {!!lists?.length && (
        <ul className="cl-lists">
          {lists.map((l) => (
            <li key={l.id}>
              <a className="cl-list-card" href={`#/${encodeURIComponent(l.id)}`}>
                <span className="cl-list-name">{l.name}</span>
                <span className="cl-list-meta">
                  {l.total ?? '…'} {l.manual ? plural(l.total, 'task', 'tasks') : plural(l.total, 'device', 'devices')}
                  {stepsOf(l).length > 1 ? ` · ${stepsOf(l).length} steps each` : ''}
                </span>
                <span className="cl-list-meta">
                  {l.createdBy === me.uid
                    ? (sharedWith(l) ? `Yours, shared with ${sharedWith(l)}` : 'Yours, not shared')
                    : `Shared with you by ${l.createdByName || 'someone'}`}
                </span>
                <span className="cl-list-meta">Started {stamp(l.createdAt) || 'just now'}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {creating && (() => {
        const done = (msg, newId) => { setCreating(''); if (msg) toast(msg); if (newId) location.hash = '#/' + encodeURIComponent(newId) }
        return creating === 'new' ? <NewDialog by={me} onClose={done} /> : <ImportDialog by={me} onClose={done} />
      })()}
      <Toast message={toastMsg} />
    </div>
  )
}

// ── One list ───────────────────────────────────────────────────────────────────────────────────────

const SORT_LABELS = {
  added: 'Date added', name: 'Name', result: 'Progress', department: 'Department', facility: 'Facility', status: 'Status', serial: 'Serial number',
  location: 'Location', version: 'Software version', lastSeen: 'Last seen',
}
/** The ways this list can be sorted: a plain list of tasks has no departments, serial numbers or software to sort by. */
const sortKeysFor = (d) => ['added', 'name', 'result', ...(d.groups ? ['department'] : []), ...(d.device ? ['facility', 'status', 'serial', 'location', 'version', 'lastSeen'] : [])]

function ListView({ id, me }) {
  const by = me
  const [items, setItems] = useState(null)
  const [meta, setMeta] = useState({ pending: 0, fromCache: false })
  const [lists, setLists] = useState(null)
  const [error, setError] = useState('')
  // What was filtered and sorted last time on this list, on this device: it stays until the person clears it.
  const [view0] = useState(() => loadView(id, Object.keys(SORT_LABELS)))
  const [f, setF] = useState(view0.f)
  const [sort, setSort] = useState(view0.sort)
  useEffect(() => { saveView(id, f, sort) }, [id, f, sort])
  const [openId, setOpenId] = useState('')
  const [dialog, setDialog] = useState('') // import | export | rename | add | share | steps | many | scan
  const [more, setMore] = useState(false) // the filters under the search box, on a phone
  const [manage, setManage] = useState(false) // the owner's less-used buttons, on a phone
  const [prefill, setPrefill] = useState(null) // what a scan that found nothing knows about the device to add
  const [quick, setQuick] = useState('') // the "Add a task" box
  const [showDone, setShowDone] = useState(false) // the Completed section
  const [toastMsg, toast] = useToast()
  const [confirmDialog, confirm] = useConfirm()

  useEffect(() => {
    try {
      const a = watchItems(id, (rows, m) => { setItems(rows); setMeta(m) }, (e) => setError(readError(e, 'to read this list')))
      const b = watchLists(me, setLists, () => {})
      return () => { a(); b() }
    } catch (e) { setError(readError(e, 'to read this list')) }
  }, [id, me.uid, me.team])

  const list = lists?.find((l) => l.id === id)
  const isOwner = !!list && list.createdBy === me.uid
  const steps = stepsOf(list)
  const multi = steps.length > 1
  const all = items || []
  const details = useMemo(() => detailsOf(all), [all]) // { device, groups }: does it have more than titles?
  const device = details.device
  const summary = useMemo(() => summarise(all, steps), [all, steps])
  const shared = useMemo(() => (device ? sharedSerials(all) : new Set()), [all, device])
  const sortOptions = sortKeysFor(details)
  const sortKey = sortOptions.includes(sort.key) ? sort.key : 'added'
  const shown = useMemo(() => sortItems(filterItems(all, f, steps), sortKey, sort.dir, steps), [all, f, sortKey, sort.dir, steps])
  const grouped = sortKey === 'department' && details.groups
  // The open ones first and the finished ones (done, or "couldn't find") under Completed, as in To Do.
  const finished = (it) => { const s = stateOf(it, steps); return s === 'done' || s === 'lost' }
  const openOnes = useMemo(() => shown.filter((it) => !finished(it)), [shown, steps]) // eslint-disable-line react-hooks/exhaustive-deps
  const doneOnes = useMemo(() => shown.filter(finished), [shown, steps]) // eslint-disable-line react-hooks/exhaustive-deps
  // What a device found on site is most likely to be: the commonest type and model on the list.
  const common = useMemo(() => {
    const top = (k) => { const n = new Map(); all.forEach((x) => x[k] && n.set(x[k], (n.get(x[k]) || 0) + 1)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '' }
    return { category: top('category'), model: top('model') }
  }, [all])
  const groupsOf = (arr) => (grouped ? groupByDepartment(arr) : [{ department: null, items: arr }])
  const deptTotals = useMemo(() => new Map(summary.departments.map((d) => [d.name, d])), [summary])
  const statuses = STATUS_ORDER.filter((s) => summary.byStatus[s]).concat(Object.keys(summary.byStatus).filter((s) => !STATUS_ORDER.includes(s)))
  const hasStatus = device // a plain list of tasks has no status to filter by

  const filtered = f.q || f.status.length || f.department.length || f.facility.length || f.version.length || f.missing.length || f.show !== 'all'

  async function run(promise, failed = 'Not saved') {
    try { await promise } catch (e) { toast(e?.code === 'permission-denied' ? 'Not saved: the database refused it. The checklists rule may not be published yet.' : `${failed}: ${e?.message || e}`) }
  }
  // Tick or untick one step on one item.
  const toggle = (it, step, on) => run(setStep(id, it, step.id, on, by))
  // The big box on a one-step list does its only step.
  const bigStep = mainOf(steps) || steps[0]
  const tick = (it) => toggle(it, bigStep, !tickOf(it, bigStep.id))

  // A task typed into the "Add a task" box. The owner's are plain items; anyone else's are added "on site" (what the rules let them make).
  function quickAdd(e) {
    e.preventDefault()
    const title = quick.trim()
    if (!title) return
    const out = newDevice({ name: title, status: '' })
    if (out.error) return
    setQuick('')
    if (isOwner) {
      out.device.id = out.device.id.replace(/^found-/, 'manual-')
      run(addDevices(id, [out.device], all.length), 'Not added')
    } else {
      run(addDevice(id, out.device, { note: '', stepIds: [], plain: false }, by), 'Not added')
    }
  }

  async function deleteList() {
    if (!(await confirm({ title: `Delete “${list?.name || 'this list'}”?`, message: `All ${all.length} ${plural(all.length, 'task', 'tasks')} and everyone’s ticks on it will be removed, for everyone it is shared with. This can’t be undone. Export it first if you need a copy.`, confirmLabel: 'Delete the list', danger: true }))) return
    try { await removeList(id, all.map((x) => x.id)); location.hash = '#/' } catch (e) { toast(readError(e, 'to delete the list')) }
  }

  const back = <a className="cl-back" href="#/"><ArrowLeft size={16} /> All lists</a>
  if (error) return <div className="cl-page">{back}<Alert tone="critical" title="This list didn’t load">{error}</Alert></div>
  if (items === null || lists === null) return <div className="cl-page"><Loading /></div>
  if (!list) return <div className="cl-page">{back}<div className="cl-empty"><p><b>This list isn’t here.</b></p><p>It may have been deleted, or it hasn’t been shared with you. Ask whoever made it.</p></div></div>

  const open = all.find((x) => x.id === openId)
  const pct = summary.total ? Math.round((summary.done / summary.total) * 100) : 0
  const noun = device ? ['device', 'devices'] : ['task', 'tasks']
  const plainAdd = isOwner && (!!list.manual || !device) // an item the owner adds by hand is theirs, not "found on site"
  const showTools = all.length > 6 || !!filtered
  const activeFilters = [f.department, f.facility, f.status, f.version, f.missing].filter((x) => x.length).length
  const nameOf = { department: (v) => (v === NO_DEPARTMENT ? NO_DEPT_LABEL : v), facility: (v) => (v === NO_DEPARTMENT ? 'No facility' : v), version: (v) => (v === NO_DEPARTMENT ? 'Unknown' : v), status: (v) => v, missing: (v) => steps.find((s) => s.id === v)?.label || v }
  // One chip a filter that is on, so it is plain what the list is narrowed by and each can be taken off on its own.
  const activeChips = [
    ...[['facility', 'Facility'], ['department', 'Department'], ['status', 'Status'], ['version', 'Software'], ['missing', 'Missing step']]
      .filter(([k]) => f[k].length)
      .map(([k, label]) => ({ key: k, label, text: f[k].map(nameOf[k]).join(', '), clear: () => setF({ ...f, [k]: [] }) })),
    ...(f.q ? [{ key: 'q', label: 'Search', text: `“${f.q}”`, clear: () => setF({ ...f, q: '' }) }] : []),
    ...(f.show !== 'all' ? [{ key: 'show', label: 'Showing', text: { todo: 'To do', done: 'Done', notfound: 'Couldn’t find' }[f.show], clear: () => setF({ ...f, show: 'all' }) }] : []),
  ]
  const doneOpen = showDone || f.show === 'done' || f.show === 'notfound'

  return (
    <div className="cl-page">
      {back}
      <div className="cl-head">
        <div>
          <h1 className="cl-title">{list.name}</h1>
          <p className="cl-sub">
            {summary.done} of {summary.total} done
            {all.some((x) => x.addedOnSite) ? ` · ${all.filter((x) => x.addedOnSite).length} added by the team` : ''}
            {isOwner ? (sharedWith(list) ? ` · shared with ${sharedWith(list)}` : ' · not shared') : ` · shared with you by ${list.createdByName || 'someone'}`}
          </p>
        </div>
        <div className="cl-head-actions">
          {device && <Button variant="secondary" size="sm" className="cl-scan-head" iconLeft={<ScanBarcode size={16} />} onClick={() => setDialog('scan')}>Scan</Button>}
          {isOwner && <Button variant="secondary" size="sm" iconLeft={<Share2 size={16} />} onClick={() => setDialog('share')}>Share</Button>}
          <Button variant="secondary" size="sm" iconLeft={<Download size={16} />} onClick={() => setDialog('export')}>Export</Button>
          {isOwner && <Button variant="ghost" size="sm" className="cl-manage-toggle" aria-expanded={manage} onClick={() => setManage(!manage)}>Manage</Button>}
          {isOwner && (
            <span className={`cl-manage${manage ? ' open' : ''}`}>
              <Button variant="ghost" size="sm" onClick={() => setDialog('many')}>Add several</Button>
              <Button variant="ghost" size="sm" onClick={() => setDialog('steps')}>Steps ({steps.length})</Button>
              <Button variant="ghost" size="sm" iconLeft={<FileSpreadsheet size={16} />} onClick={() => setDialog('import')}>{device && !list.manual ? 'Update from device export' : 'Add devices from a spreadsheet'}</Button>
              <Button variant="ghost" size="sm" onClick={() => setDialog('rename')}>Rename</Button>
              <Button variant="ghost" size="sm" className="cl-del" iconLeft={<Trash2 size={16} />} onClick={deleteList}>Delete</Button>
            </span>
          )}
        </div>
      </div>

      <div className="cl-progress">
        <div className="cl-progress-top">
          <b>{summary.done} of {summary.total} done</b>
          <span>{pct}%{summary.notfound ? ` · ${summary.notfound} couldn’t find` : ''}</span>
          {filtered && <button type="button" className="cl-flag" onClick={() => setF(NO_FILTER)} title="Clear every filter">Filtered: {shown.length} of {summary.total} <X size={14} aria-hidden="true" /></button>}
          <span className={`cl-sync${meta.pending ? ' wait' : ''}`} role="status">
            {meta.pending ? `${meta.pending} waiting to sync` : meta.fromCache ? 'Offline: showing the last copy' : 'All saved'}
          </span>
        </div>
        <div className="cl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.done} aria-label="Tasks done">
          <span className="cl-bar-done" style={{ width: `${summary.total ? (summary.done / summary.total) * 100 : 0}%` }} />
          <span className="cl-bar-lost" style={{ width: `${summary.total ? (summary.notfound / summary.total) * 100 : 0}%` }} />
        </div>
        {multi && (
          <div className="cl-steps-line">
            {steps.map((st) => <span key={st.id}>{st.label} <b>{summary.stepCounts[st.id]}</b></span>)}
          </div>
        )}
      </div>

      {meta.pending > 0 && <Alert tone="info" title="Waiting to sync">Your ticks are saved on this device and will go to everyone else when there is a signal. Keep this page open until it says All saved.</Alert>}
      {device && summary.sharedSerials > 0 && (
        <p className="cl-info">{summary.sharedSerials} serial number{summary.sharedSerials === 1 ? ' is' : 's are'} on more than one device (separate Device IDs, so separate visits). Tagged “Same serial”.</p>
      )}

      <form className="cl-quick" onSubmit={quickAdd}>
        <Plus size={20} aria-hidden="true" />
        <input className="cl-quick-input" value={quick} onChange={(e) => setQuick(e.target.value)} maxLength={200} placeholder={device ? 'Add a device' : 'Add a task'} aria-label={device ? 'Add a device' : 'Add a task'} autoComplete="off" enterKeyHint="done" />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!quick.trim()}>Add</button>
        <button type="button" className="cl-link cl-quick-more" onClick={() => { setPrefill(null); setDialog('add') }}>With details</button>
      </form>

      {showTools && (
        <div className="cl-filters card-like">
          <label className="field cl-grow"><span className="field-label">Search</span>
            <input className="input" type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })}
              placeholder={device ? 'Name, serial, location, IP, note or who ticked' : 'Search the tasks, notes and who ticked them'} autoComplete="off" />
          </label>
          <button type="button" className={`btn btn-secondary btn-sm cl-filters-toggle${activeFilters ? ' on' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
            Sort{summary.departments.length > 1 || hasStatus ? ' and filter' : ''}{activeFilters ? ` (${activeFilters})` : ''}
          </button>
          <div className={`cl-more${more ? ' open' : ''}`}>
            {device && summary.facilities.length > 1 && (
              <MultiSelect label="Facility" all={`All facilities (${summary.facilities.length})`} noun={['facility', 'facilities']} selected={f.facility} onChange={(v) => setF({ ...f, facility: v })}
                options={summary.facilities.map((x) => ({ value: x.name || NO_DEPARTMENT, label: `${x.name || 'No facility'} (${x.count})` }))} />
            )}
            {details.groups && (
              <MultiSelect label="Department" all={`All departments (${summary.departments.length})`} noun={['department', 'departments']} selected={f.department} onChange={(v) => setF({ ...f, department: v })}
                options={summary.departments.map((d) => ({ value: d.name || NO_DEPARTMENT, label: `${d.name || NO_DEPT_LABEL} (${d.total - d.done - d.notfound} to do of ${d.total})` }))} />
            )}
            {hasStatus && (
              <MultiSelect label="Status" all="Any status" noun={['status', 'statuses']} selected={f.status} onChange={(v) => setF({ ...f, status: v })}
                options={statuses.map((s) => ({ value: s, label: `${s} (${summary.byStatus[s]})` }))} />
            )}
            {multi && (
              <MultiSelect label="Missing a step" all="Any step" noun={['step', 'steps']} selected={f.missing} onChange={(v) => setF({ ...f, missing: v })}
                options={steps.map((st) => ({ value: st.id, label: `Missing: ${st.label} (${all.filter((x) => stateOf(x, steps) !== 'lost' && !tickOf(x, st.id)).length})` }))} />
            )}
            {device && summary.versions.length > 1 && (
              <MultiSelect label="Software version" all="Any version" noun={['version', 'versions']} selected={f.version} onChange={(v) => setF({ ...f, version: v })}
                options={summary.versions.map((v) => ({ value: v.name || NO_DEPARTMENT, label: `${v.name || 'Unknown'} (${v.count})` }))} />
            )}
            <div className="field cl-sort">
              <span className="field-label">Sort by</span>
              <div className="cl-sort-row">
                <select value={sortKey} onChange={(e) => setSort({ key: e.target.value, dir: 1 })} aria-label="Sort by">
                  {sortOptions.map((k) => <option key={k} value={k}>Sort: {SORT_LABELS[k]}</option>)}
                </select>
                <button type="button" className="icon-btn icon-btn-md" aria-label={sort.dir > 0 ? 'Ascending: switch to descending' : 'Descending: switch to ascending'}
                  title={sort.dir > 0 ? 'First to last' : 'Last to first'} onClick={() => setSort({ ...sort, dir: -sort.dir })}>
                  {sort.dir > 0 ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {filtered && (
        <div className="cl-active" aria-label="Filters that are on">
          <span className="cl-active-title">Filters on:</span>
          {activeChips.map((c) => (
            <button key={c.key} type="button" className="cl-chip-btn" onClick={c.clear} title={`Remove this filter: ${c.label}`}>
              <b>{c.label}</b> {c.text}<X size={14} aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="cl-link" onClick={() => setF(NO_FILTER)}>Clear all filters</button>
        </div>
      )}

      {!all.length && <p className="cl-nothing">{isOwner ? 'Nothing here yet. Type your first task above and press Enter.' : 'Nothing here yet. Type a task above and press Enter to add one.'}</p>}
      {!!all.length && !shown.length && <p className="cl-nothing">Nothing matches. <button type="button" className="cl-link" onClick={() => setF(NO_FILTER)}>Clear the filters</button> to see everything.</p>}
      {!!all.length && !!shown.length && !openOnes.length && !filtered && <p className="cl-nothing">Everything on this list is done.</p>}

      {!!openOnes.length && (
        <ul className="cl-tasks" aria-label="To do">
          {groupsOf(openOnes).map((g) => (
            <Group key={g.department ?? 'all'} group={g} grouped={grouped} total={deptTotals.get(g.department || '')} shared={shared} steps={steps} device={device}
              onTick={tick} onToggle={toggle} onOpen={setOpenId} />
          ))}
        </ul>
      )}

      {!!doneOnes.length && (
        <section className="cl-completed">
          <button type="button" className="cl-completed-toggle" aria-expanded={doneOpen} onClick={() => setShowDone(!doneOpen)}>
            {doneOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
            Completed <span className="cl-count-pill">{doneOnes.length}</span>
          </button>
          {doneOpen && (
            <ul className="cl-tasks" aria-label="Completed">
              {groupsOf(doneOnes).map((g) => (
                <Group key={g.department ?? 'all'} group={g} grouped={grouped} total={deptTotals.get(g.department || '')} shared={shared} steps={steps} device={device}
                  onTick={tick} onToggle={toggle} onOpen={setOpenId} />
              ))}
            </ul>
          )}
        </section>
      )}

      {device && <button type="button" className="cl-fab-scan" aria-label="Scan a device" title="Scan a device" onClick={() => setDialog('scan')}><ScanBarcode size={24} aria-hidden="true" /></button>}
      {dialog === 'scan' && (
        <Suspense fallback={null}>
          <Scan listId={id} items={all} steps={steps} onToggle={toggle} onClose={() => setDialog('')}
            onOpen={(oid) => { setDialog(''); setOpenId(oid) }}
            onAdd={(p) => { setPrefill(p); setDialog('add') }} />
        </Suspense>
      )}
      {dialog === 'add' && (
        <AddDialog plain={plainAdd} device={device} items={all} steps={steps} by={by} listId={id} run={run} defaults={{ ...common, ...(prefill || {}), name: prefill?.name || quick.trim(), department: f.department.length === 1 && f.department[0] !== NO_DEPARTMENT ? f.department[0] : '' }}
          onOpen={setOpenId} onClose={(msg, added) => { setDialog(''); if (added) setQuick(''); if (msg) toast(msg) }} />
      )}
      {open && (
        <DetailDialog key={open.id} it={open} steps={steps} device={device} shared={shared.has((open.serial || '').toLowerCase())} canEdit={isOwner}
          canRemove={isOwner || (open.addedOnSite && open.addedBy === me.uid)} by={by} listId={id} run={run}
          onClose={() => setOpenId('')}
          onRemove={async () => {
            if (!(await confirm({ title: `Remove “${open.name || open.serial}” from this list?`, message: device && !list.manual ? 'Importing a spreadsheet that still has it will add it back.' : 'This can’t be undone.', confirmLabel: 'Remove', danger: true }))) return
            setOpenId('')
            run(removeItem(id, open.id), 'Not removed')
          }} />
      )}
      {dialog === 'export' && <ExportDialog name={list.name} all={all} shown={shown} steps={steps} filtered={!!filtered} noun={noun} onClose={(msg) => { setDialog(''); if (msg) toast(msg) }} />}
      {dialog === 'import' && <ImportDialog by={by} list={list} existingIds={all.map((x) => x.id)} onClose={(msg) => { setDialog(''); if (msg) toast(msg) }} />}
      {dialog === 'rename' && <RenameDialog name={list.name} onClose={(name) => { setDialog(''); if (name && name !== list.name) run(renameList(id, name)) }} />}
      {dialog === 'share' && (
        <ShareDialog list={list} me={me} run={run} onClose={(msg) => { setDialog(''); if (msg) toast(msg) }}
          onNotified={(out) => toast(`Shared. ${out.pushed} ${out.pushed === 1 ? 'person' : 'people'} told${out.unreached ? `, ${out.unreached} without notifications on` : ''}.`)} />
      )}
      {dialog === 'many' && <AddManyDialog items={all} defaults={device ? common : { category: '', model: '' }} listId={id} run={run} onClose={(msg) => { setDialog(''); if (msg) toast(msg) }} />}
      {dialog === 'steps' && <StepsDialog list={list} steps={steps} summary={summary} run={run} onClose={(msg) => { setDialog(''); if (msg) toast(msg) }} />}
      {confirmDialog}
      <Toast message={toastMsg} />
    </div>
  )
}

function Group({ group, grouped, total, shared, steps, device, onTick, onToggle, onOpen }) {
  return (
    <>
      {grouped && (
        <li className="cl-group">
          <b>{group.department || NO_DEPT_LABEL}</b>
          <span>{total ? `${total.done} of ${total.total} done` : ''}{group.items.length !== total?.total ? ` · showing ${group.items.length}` : ''}</span>
        </li>
      )}
      {group.items.map((it) => (
        <TaskRow key={it.id} it={it} steps={steps} grouped={grouped} device={device} shared={shared.has((it.serial || '').toLowerCase())} onTick={onTick} onToggle={onToggle} onOpen={onOpen} />
      ))}
    </>
  )
}

/** One task: its tick, its title, and a line under it with whatever else it carries. Opening it shows the rest. */
function TaskRow({ it, steps, grouped, device, shared, onTick, onToggle, onOpen }) {
  const state = stateOf(it, steps)
  const done = state === 'done'
  const lost = state === 'lost'
  const multi = steps.length > 1
  const main = mainOf(steps)
  const p = progressOf(it, steps)
  const last = latestTick(it, steps)
  const title = it.name || it.serial || '(no name)'
  const where = [!grouped && it.department, it.serial && it.serial !== title ? it.serial : '', it.location, device && it.version].filter(Boolean)
  const who = lost ? `Couldn’t find${last?.byName ? ` · ${last.byName}` : ''}` : done && last ? `Done by ${last.byName || 'someone'}${last.at ? ` · ${stamp(last.at)}` : ''}` : it.addedOnSite ? `Added by ${it.addedByName || 'someone'}` : ''
  return (
    <li className={`cl-task${done ? ' done' : ''}${lost ? ' lost' : ''}`} onClick={() => onOpen(it.id)}>
      {multi && !main ? (
        <span className={`cl-check cl-progress-box${done ? ' on' : p.ticked ? ' part' : ''}`} aria-label={`${p.ticked} of ${p.total} steps done`}>
          {done ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : `${p.ticked}/${p.total}`}
        </span>
      ) : (
        <button type="button" className={`cl-check${done ? ' on' : p.ticked ? ' part' : ''}`} aria-pressed={done}
          aria-label={`${done ? 'Mark as not completed:' : 'Mark as completed:'} ${main ? main.label + ' ' : ''}${title}`}
          onClick={(e) => { e.stopPropagation(); onTick(it) }}>
          {done && <Check size={18} strokeWidth={3} aria-hidden="true" />}
        </button>
      )}
      <div className="cl-task-body">
        <button type="button" className="cl-task-title" onClick={(e) => { e.stopPropagation(); onOpen(it.id) }}>{title}</button>
        <span className="cl-task-meta">
          {device && it.status && <Badge tone={STATUS_TONE[it.status] || 'neutral'}>{it.status}</Badge>}
          {shared && <Badge tone="orange">Same serial</Badge>}
          {where.length > 0 && <span className={it.deptGuessed && !grouped ? 'cl-guess' : ''}>{where.join(' · ')}</span>}
          {device && it.status && it.statusSince && <span>since {niceStamp(it.statusSince)}</span>}
          {who && <span>{who}</span>}
        </span>
        {multi && <StepChecks it={it} steps={steps} onToggle={onToggle} />}
        {it.note && <span className="cl-note" title={it.note}>“{it.note}”</span>}
      </div>
    </li>
  )
}

// ── One task ───────────────────────────────────────────────────────────────────────────────────────

/**
 * A task opened: its steps to tick (or one big "Mark as completed"), a note anybody on the list can write, and what is
 * known about it. The owner of the list can also rename it and change its group, location and serial number.
 */
function DetailDialog({ it, steps, device, shared, canEdit, canRemove, by, listId, run, onClose, onRemove }) {
  const [note, setNoteText] = useState(it.note || '')
  const [title, setTitle] = useState(it.name || '')
  const [edit, setEdit] = useState({ department: it.department || '', location: it.location || '', serial: it.serial || '' })
  const state = stateOf(it, steps)
  const single = steps.length === 1
  const rows = [
    ['Department', it.department ? it.department + (it.deptGuessed ? ' (from the location: not in the export)' : '') : ''],
    ['Device type', [it.category, it.model].filter(Boolean).join(' · ')],
    ['Serial number', it.serial],
    ['Status', it.status ? it.status + (it.statusSince ? ` since ${niceStamp(it.statusSince)}` : '') : ''],
    ['Location', it.location],
    ['Last seen', niceStamp(it.lastSeenAt) + (it.lastSeenIn && it.lastSeenIn !== it.location ? ` at ${it.lastSeenIn}` : '')],
    ['Facility', it.facility], ['Room', it.room], ['Bed', it.bed],
    ['Software version', it.versionFull || it.version],
    ['IP address', it.ip], ['Wireless MAC', it.wirelessMac], ['Wired MAC', it.wiredMac], ['Device ID', it.deviceId],
    ['Error', it.error],
    ['Added by', it.addedByName],
  ].filter(([, v]) => v)
  const saveNote = () => { if (note.trim() !== (it.note || '')) run(setNote(listId, it.id, note.trim(), by)) }
  // The owner's changes save when they leave a field, like the note. A task needs a name (or a serial number to go by).
  const saveEdits = () => {
    if (!canEdit) return
    const next = { name: title.trim(), ...edit }
    const changed = ['name', 'department', 'location', 'serial'].some((k) => (next[k] || '').trim() !== (it[k] || ''))
    if (!changed || (!next.name && !next.serial.trim())) return
    run(editItem(listId, it.id, next), 'Not saved')
  }
  const setE = (k) => (e) => setEdit({ ...edit, [k]: e.target.value })
  const close = () => { saveNote(); saveEdits(); onClose() }

  return (
    <Dialog title={it.name || it.serial || 'Task'} description={shared ? 'This serial number is on more than one device in the export.' : undefined} onClose={close} width={560}>
      {canEdit && (
        <label className="field"><span className="field-label">Task</span>
          <input className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onBlur={saveEdits} />
        </label>
      )}
      <div className="cl-detail-state">
        {state === 'done' && <Badge tone="green">Completed</Badge>}
        {state === 'lost' && <><Badge tone="orange">Couldn’t find</Badge> <span>marked by {it.doneByName}{it.doneAt ? `, ${stamp(it.doneAt)}` : ''}</span></>}
        {state === 'partial' && <Badge tone="purple">{progressOf(it, steps).ticked} of {steps.length} steps</Badge>}
        {state === 'todo' && <Badge tone="neutral">To do</Badge>}
      </div>
      <ul className="cl-step-list">
        {steps.map((st) => {
          const t = tickOf(it, st.id)
          return (
            <li key={st.id}>
              <button type="button" className={`cl-step-row${t ? ' on' : ''}`} aria-pressed={!!t} onClick={() => run(setStep(listId, it, st.id, !t, by))}>
                <span className="cl-check">{t && <Check size={18} strokeWidth={3} aria-hidden="true" />}</span>
                <span className="cl-step-label">{single ? (t ? 'Completed' : 'Mark as completed') : st.label}{st.main && <span className="cl-main-tag">Main step</span>}</span>
                {t && <span className="cl-small">{t.byName || 'someone'}{t.at ? ` · ${stamp(t.at)}` : ''}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="cl-detail-actions">
        {device && state !== 'lost' && <Button variant="secondary" onClick={() => run(markLost(listId, it.id, by))}>Couldn’t find it</Button>}
        {((!single && state !== 'todo') || state === 'lost') && <Button variant="ghost" onClick={() => run(resetItem(listId, it.id))}>Back to to do</Button>}
      </div>
      <label className="field"><span className="field-label">Note{it.noteByName && it.note ? ` (by ${it.noteByName})` : ''}</span>
        <textarea className="input" rows={3} value={note} onChange={(e) => setNoteText(e.target.value)} onBlur={saveNote} placeholder="Add a note: what you did, anything the next person should know" />
      </label>
      {canEdit && (
        <details className="cl-edit-more">
          <summary>Edit details</summary>
          <div className="cl-form-grid">
            <label className="field"><span className="field-label">Group or department</span>
              <input className="input" value={edit.department} maxLength={200} onChange={setE('department')} onBlur={saveEdits} autoComplete="off" /></label>
            <label className="field"><span className="field-label">Location</span>
              <input className="input" value={edit.location} maxLength={200} onChange={setE('location')} onBlur={saveEdits} autoComplete="off" /></label>
            <label className="field"><span className="field-label">Serial number</span>
              <input className="input" value={edit.serial} maxLength={200} onChange={setE('serial')} onBlur={saveEdits} autoComplete="off" /></label>
          </div>
        </details>
      )}
      {rows.length > 0 && (
        <dl className="cl-detail">
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      <div className="dialog-actions">
        {canRemove && <Button variant="ghost" className="cl-del" iconLeft={<Trash2 size={18} />} onClick={onRemove}>{device ? 'Remove from list' : 'Delete task'}</Button>}
        <Button variant="secondary" onClick={close}>Close</Button>
      </div>
    </Dialog>
  )
}

function RenameDialog({ name, onClose }) {
  const [v, setV] = useState(name)
  return (
    <Dialog title="Rename the list" onClose={() => onClose('')} width={440}>
      <form onSubmit={(e) => { e.preventDefault(); onClose(v.trim()) }}>
        <label className="field"><span className="field-label">Name</span>
          <input className="input" value={v} onChange={(e) => setV(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => onClose('')}>Cancel</Button>
          <Button type="submit" disabled={!v.trim()}>Save</Button>
        </div>
      </form>
    </Dialog>
  )
}

// ── Who it is shared with ──────────────────────────────────────────────────────────────────────────

/** The owner chooses the people and teams who see the list: they tick, add tasks and export; only the owner changes the list itself. */
function ShareDialog({ list, me, run, onClose, onNotified }) {
  const [users, setUsers] = useState([])
  const [people, setPeople] = useState(() => (list.people || []).filter((u) => u !== me.uid))
  const [teams, setTeams] = useState(list.teams || [])
  const [q, setQ] = useState('')
  useEffect(() => { try { return watchPeople(setUsers, () => {}) } catch { return undefined } }, [])
  const nameOf = (uid) => users.find((u) => u.uid === uid)?.name || 'Someone'
  const hits = q.trim()
    ? users.filter((u) => u.uid !== me.uid && !people.includes(u.uid) && (u.name + ' ' + u.team).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : []
  const link = `${location.origin}/checklists/#/${encodeURIComponent(list.id)}`
  async function copy() {
    try { await navigator.clipboard.writeText(link); onClose('Link copied.') } catch { window.prompt('Copy this link', link) }
  }
  function save() {
    // Once the sharing has reached the server, the people who can now see it and haven't been told get a push.
    run(saveSharing(list.id, { people: [me.uid, ...people], teams })
      .then(() => (people.length + teams.length ? notifyShared(list.id) : null))
      .then((out) => { if (out?.success && out.people) onNotified(out) }), 'Not shared')
    onClose(people.length + teams.length ? 'Shared.' : 'Now only you can see it.')
  }
  return (
    <Dialog title="Share this list" onClose={() => onClose('')} width={560}
      description="Only you and the people and teams below can see it. They can tick tasks, add their own, write notes and export the list. Only you can change the steps, rename, share or delete it. New people are sent a notification.">
      <div className="cl-share">
        <label className="field"><span className="field-label">Add a person</span>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Start typing a name" autoComplete="off" />
        </label>
        {hits.length > 0 && (
          <ul className="cl-share-hits">
            {hits.map((u) => <li key={u.uid}><button type="button" onClick={() => { setPeople([...people, u.uid]); setQ('') }}><Plus size={14} aria-hidden="true" /> {u.name}<span>{u.team}</span></button></li>)}
          </ul>
        )}
        {!!people.length && (
          <div className="cl-chips" aria-label="People it is shared with">
            {people.map((uid) => (
              <span key={uid} className="cl-chip">{nameOf(uid)}
                <button type="button" aria-label={`Stop sharing with ${nameOf(uid)}`} onClick={() => setPeople(people.filter((x) => x !== uid))}><X size={14} /></button>
              </span>
            ))}
          </div>
        )}
        <fieldset className="cl-teams"><legend className="field-label">Whole teams</legend>
          {TEAMS.map((t) => (
            <label key={t} className="cl-radio"><input type="checkbox" checked={teams.includes(t)} onChange={(e) => setTeams(e.target.checked ? [...teams, t] : teams.filter((x) => x !== t))} /> {t}</label>
          ))}
        </fieldset>
      </div>
      <div className="dialog-actions">
        <Button variant="ghost" iconLeft={<Link2 size={16} />} onClick={copy}>Copy link</Button>
        <Button variant="ghost" onClick={() => onClose('')}>Cancel</Button>
        <Button onClick={save}>Save</Button>
      </div>
    </Dialog>
  )
}

// ── What has to be ticked ──────────────────────────────────────────────────────────────────────────

/** The owner's steps: add every one that has to happen on a task, so none gets missed. */
function StepsDialog({ list, steps, summary, run, onClose }) {
  const [rows, setRows] = useState(steps.map((s) => ({ ...s })))
  const set = (i, label) => setRows(rows.map((r, j) => (j === i ? { ...r, label } : r)))
  const setMain = (i) => setRows(rows.map((r, j) => ({ ...r, main: j === i })))
  const move = (i, d) => { const a = [...rows]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setRows(a) }
  const clean = rows.map((r) => ({ id: r.id, label: r.label.replace(/\s+/g, ' ').trim().slice(0, 60), ...(r.main ? { main: true } : {}) })).filter((r) => r.label)
  function save() {
    if (!clean.length) return
    run(saveSteps(list.id, clean), 'Steps not saved')
    onClose('Steps saved.')
  }
  return (
    <Dialog title="Steps on every task" onClose={() => onClose('')} width={560}
      description="Most tasks are just ticked. When each one needs several things done, list them here, in order, for example Visual check, then Electrical safety test, then Alarm test. Choose one as the main step and a task is done as soon as that one is ticked, whatever else is; with none chosen, every step has to be ticked.">
      <ol className="cl-steps-edit">
        {rows.map((r, i) => (
          <li key={r.id}>
            <input className="input" value={r.label} maxLength={60} onChange={(e) => set(i, e.target.value)} aria-label={`Step ${i + 1}`} placeholder="What has to be done" />
            {rows.length > 1 && <label className="cl-main-pick" title="Done when this step is ticked"><input type="radio" name="main-step" checked={!!r.main} onChange={() => setMain(i)} aria-label={`Make step ${i + 1} the main step`} /> Main</label>}
            <span className="cl-small">{summary.stepCounts[r.id] ? `${summary.stepCounts[r.id]} ticked` : ''}</span>
            <button type="button" className="icon-btn icon-btn-md" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-btn icon-btn-md" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
            <button type="button" className="icon-btn icon-btn-md" aria-label="Remove this step" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X size={16} /></button>
          </li>
        ))}
      </ol>
      {rows.length < MAX_STEPS && <Button variant="secondary" size="sm" iconLeft={<Plus size={16} />} onClick={() => setRows([...rows, { id: newStepId('step', rows.map((x) => x.id)), label: '' }])}>Add a step</Button>}
      {rows.some((r) => r.main) && <Button variant="ghost" size="sm" onClick={() => setRows(rows.map((r) => ({ ...r, main: false })))}>No main step: every step must be ticked</Button>}
      <p className="cl-info">{rows.some((r) => r.main) ? 'The main step is what makes a task done; the others are still tracked and exported.' : 'A task is done when every step is ticked.'} Adding a step makes tasks that were done show as in progress until it is ticked. Removing one takes it off the list; its ticks stay saved if you add it back.</p>
      <div className="dialog-actions">
        <Button variant="ghost" onClick={() => onClose('')}>Cancel</Button>
        <Button disabled={!clean.length} onClick={save}>Save</Button>
      </div>
    </Dialog>
  )
}

// ── A list made by hand ──────────────────────────────────────────────────────────────────────────────

/** A new list: its name, and optionally the first tasks, one a line. More than one tick on each task is under "More options". */
function NewDialog({ by, onClose }) {
  const [name, setName] = useState('')
  const [stepText, setStepText] = useState('')
  const [itemText, setItemText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const steps = stepsFromText(stepText)
  const tasks = parseTaskLines(itemText)

  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const id = await createList({ name: name.trim(), devices: tasks, by, steps: steps.length ? steps : DEFAULT_STEPS, manual: true })
      onClose(tasks.length ? `List made with ${tasks.length} ${plural(tasks.length, 'task', 'tasks')}.` : 'List made. Type your first task to get started.', id)
    } catch (err) {
      setError(readError(err, 'to make the list').replace(/^Could not /, 'Not made: could not '))
      setBusy(false)
    }
  }

  return (
    <Dialog title="New list" width={600} onClose={() => !busy && onClose('')}
      description="Name it, add the first tasks if you have them, and share it with whoever is helping. You can add more any time.">
      <form onSubmit={save} className="cl-form">
        <label className="field"><span className="field-label">Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Waikato install, week 3" autoComplete="off" />
        </label>
        <label className="field"><span className="field-label">Tasks (optional): one a line</span>
          <textarea className="input" rows={5} value={itemText} onChange={(e) => setItemText(e.target.value)}
            placeholder={'Order the cables\nBook the van\nEmail the ward manager'} />
        </label>
        {itemText.trim() && <p className="cl-info">{tasks.length} {plural(tasks.length, 'task', 'tasks')} found.</p>}
        <details className="cl-edit-more">
          <summary>More options: several ticks on each task</summary>
          <label className="field"><span className="field-label">What has to be ticked on every task? One step a line</span>
            <textarea className="input" rows={3} value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder={'Visual check\nElectrical safety test\nAlarm test'} />
          </label>
          <p className="cl-info">{steps.length > 1 ? `${steps.length} steps: a task is done when all are ticked, or when the main step is, if you choose one later (Steps).` : 'Left blank, each task is simply ticked off. You can add steps later from Manage.'}</p>
        </details>
        {error && <Alert tone="critical" title="Something didn’t work">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" disabled={busy} onClick={() => onClose('')}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Working…' : 'Make the list'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** More tasks for the owner of a list: typed or pasted, one a line. Ones already on the list (same serial or name) are left out. */
function AddManyDialog({ items, defaults, listId, run, onClose }) {
  const [text, setText] = useState('')
  const fresh = newOnly(parseTaskLines(text, { category: defaults.category, model: defaults.model }), items)
  const total = parseTaskLines(text).length
  function save(e) {
    e.preventDefault()
    if (!fresh.length) return
    // Not waited for, like a tick: with no signal it is kept on this device and sent later.
    run(addDevices(listId, fresh, items.length), 'Not added')
    onClose(`Added ${fresh.length} ${plural(fresh.length, 'task', 'tasks')}.`)
  }
  return (
    <Dialog title="Add several tasks" width={620} onClose={() => onClose('')}
      description="One a line. You can paste a list from an email or from Excel; a line that came from Excel with columns is read as name, serial number, department and location.">
      <form onSubmit={save} className="cl-form">
        <textarea className="input" rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="Tasks, one a line"
          placeholder={'Print the install checklist\nCheck the spare batteries\nReturn the borrowed probe'} />
        {text.trim() && (
          <p className="cl-info">
            {fresh.length} new {plural(fresh.length, 'task', 'tasks')}{total > fresh.length ? `, ${total - fresh.length} already on the list or repeated, left out` : ''}.
          </p>
        )}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => onClose('')}>Cancel</Button>
          <Button type="submit" disabled={!fresh.length} iconLeft={<Plus size={18} />}>Add {fresh.length || ''} {plural(fresh.length, 'task', 'tasks')}</Button>
        </div>
      </form>
    </Dialog>
  )
}

// ── A task with its details ──────────────────────────────────────────────────────────────────────────

/** Anyone who can see the list can add to it. A task goes on at once, and the team sees it. Device fields show only on a list of devices. */
function AddDialog({ plain = false, device = false, items, steps, by, listId, run, defaults, onOpen, onClose }) {
  const [v, setV] = useState({ name: defaults.name || '', serial: '', department: defaults.department, location: '', status: 'Working', version: '', note: '' })
  const [ticked, setTicked] = useState([])
  const [err, setErr] = useState('')
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); setErr('') }
  const dupe = findBySerial(items, v.serial)
  const distinct = (k) => [...new Set(items.map((x) => x[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const foundOnSite = device && !plain

  function save(e) {
    e.preventDefault()
    // An item the owner of a list adds by hand is theirs, not found on site: no status, and an id that is not found-…
    const out = newDevice(foundOnSite ? v : { ...v, status: '' }, { category: foundOnSite ? defaults.category : '', model: foundOnSite ? defaults.model : '' })
    if (out.error) { setErr(device ? out.error : 'Give the task a name.'); return }
    if (plain) out.device.id = out.device.id.replace(/^found-/, 'manual-')
    // Not waited for: with no signal the write is kept on this device and sent later, and the item is on the list already.
    run(addDevice(listId, out.device, { note: out.note, stepIds: ticked, plain }, by), 'Not added')
    onClose(`Added ${out.device.name || out.device.serial}${ticked.length ? ' with its ticks' : ''}.`, true)
  }

  return (
    <Dialog title={device ? 'Add a device' : 'Add a task with details'} description={device ? 'Found one that isn’t on the list? Add it so it’s counted, and the rest of the team can see it.' : 'Add a task along with its note and, if it helps, a group, location or serial number.'} onClose={() => onClose('')} width={600}>
      <form onSubmit={save} className="cl-form">
        <div className="cl-form-grid">
          <label className="field"><span className="field-label">{device ? 'Device name' : 'Task'}</span>
            <input className="input" value={v.name} onChange={set('name')} placeholder={device ? 'N1-WHA…' : 'What has to be done'} autoComplete="off" autoFocus /></label>
          <label className="field"><span className="field-label">Serial number (if it has one)</span>
            <input className="input" value={v.serial} onChange={set('serial')} placeholder={device ? 'AA3-…' : ''} autoComplete="off" /></label>
          <label className="field"><span className="field-label">{device ? 'Department' : 'Group or department'}</span>
            <input className="input" list="cl-depts" value={v.department} onChange={set('department')} placeholder={device ? 'Where it lives' : 'Optional'} autoComplete="off" /></label>
          <label className="field"><span className="field-label">{foundOnSite ? 'Where you found it' : 'Location'}</span>
            <input className="input" value={v.location} onChange={set('location')} placeholder="Ward, room or bed" autoComplete="off" /></label>
          {foundOnSite && <label className="field"><span className="field-label">Status</span>
            <select value={v.status} onChange={set('status')}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>}
          {foundOnSite && <label className="field"><span className="field-label">Software version</span>
            <input className="input" list="cl-versions" value={v.version} onChange={set('version')} placeholder="If you know it" autoComplete="off" /></label>}
        </div>
        <datalist id="cl-depts">{distinct('department').map((d) => <option key={d} value={d} />)}</datalist>
        <datalist id="cl-versions">{distinct('version').map((d) => <option key={d} value={d} />)}</datalist>
        <label className="field"><span className="field-label">Note</span>
          <textarea className="input" rows={2} value={v.note} onChange={set('note')} placeholder="Anything the next person should know" /></label>
        <fieldset className="cl-teams"><legend className="field-label">{steps.length > 1 ? 'Already done' : 'Already done?'}</legend>
          {steps.map((st) => (
            <label key={st.id} className="cl-radio"><input type="checkbox" checked={ticked.includes(st.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, st.id] : ticked.filter((x) => x !== st.id))} /> {steps.length > 1 ? st.label : 'It’s already done: tick it'}</label>
          ))}
        </fieldset>
        {dupe && (
          <Alert tone="info" title="That serial number is already on the list"
            action={<Button variant="secondary" size="sm" onClick={() => { onOpen(dupe.id); onClose('') }}>Open it</Button>}>
            {dupe.name || dupe.serial}{dupe.department ? ` in ${dupe.department}` : ''}. You can still add it as a separate one if it is.
          </Alert>
        )}
        {err && <Alert tone="critical">{err}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => onClose('')}>Cancel</Button>
          <Button type="submit" iconLeft={<Plus size={18} />}>{dupe ? 'Add anyway' : 'Add to the list'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

// ── Export ─────────────────────────────────────────────────────────────────────────────────────────

function ExportDialog({ name, all, shown, steps, filtered, noun, onClose }) {
  const [which, setWhich] = useState(filtered ? 'shown' : 'all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rows = which === 'shown' ? shown : all
  // In the order they are on screen, so what is exported reads the way it was sorted.
  async function go(kind) {
    setBusy(true); setError('')
    try {
      if (kind === 'xlsx') await downloadXlsx(name, rows, steps); else downloadCsv(name, rows, steps)
      onClose(`${rows.length} ${plural(rows.length, noun[0], noun[1])} downloaded as ${kind === 'xlsx' ? 'an Excel file' : 'CSV'}.`)
    } catch (e) { setError('Could not make the file: ' + (e.message || e)); setBusy(false) }
  }
  return (
    <Dialog title="Export the list" description="Every task with whether it is done, each step with who ticked it and when, and the notes." onClose={() => !busy && onClose('')} width={480}>
      <div className="cl-radios" role="radiogroup" aria-label="What to export">
        <label className="cl-radio"><input type="radio" name="which" checked={which === 'all'} onChange={() => setWhich('all')} /> Everything on the list ({all.length})</label>
        <label className="cl-radio"><input type="radio" name="which" checked={which === 'shown'} onChange={() => setWhich('shown')} disabled={!filtered} /> Only what’s showing now ({shown.length}){!filtered && ' (no filter is on)'}</label>
      </div>
      {error && <Alert tone="critical" title="Something didn’t work">{error}</Alert>}
      <div className="dialog-actions">
        <Button variant="ghost" disabled={busy} onClick={() => onClose('')}>Cancel</Button>
        <Button variant="secondary" disabled={busy || !rows.length} onClick={() => go('csv')}>CSV</Button>
        <Button disabled={busy || !rows.length} iconLeft={<Download size={18} />} onClick={() => go('xlsx')}>{busy ? 'Working…' : 'Excel (.xlsx)'}</Button>
      </div>
    </Dialog>
  )
}

// ── Import ─────────────────────────────────────────────────────────────────────────────────────────

/** Reads the first sheet of the file that has devices on it. */
async function readDevices(file) {
  const book = await XLSXLite.read(file)
  let last = null
  for (let i = 0; i < book.sheets.length; i++) {
    last = parseDevices(await book.rows(i))
    if (!last.error && last.devices.length) return last
  }
  return last || { devices: [], skipped: 0, duplicates: 0, error: 'That file has no sheets.' }
}

/** Pick the export, check what it holds, then save: a new list, or an update of the one that is open. */
function ImportDialog({ by, list, existingIds = [], onClose }) {
  const [parsed, setParsed] = useState(null)
  const [name, setName] = useState('')
  const [stepText, setStepText] = useState('Done')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)
  const existing = useMemo(() => new Set(existingIds), [existingIds])

  async function pick(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true); setError(''); setParsed(null)
    try {
      const out = await readDevices(file)
      if (out.error) throw new Error(out.error)
      if (!out.devices.length) throw new Error('No devices found in that file.')
      setParsed(out)
      if (!list && !name) setName(file.name.replace(/\.[^.]+$/, ''))
    } catch (err) { setError(err.message || String(err)) } finally { setBusy(false) }
  }

  const summary = useMemo(() => (parsed ? summarise(parsed.devices) : null), [parsed])
  const added = parsed ? parsed.devices.filter((d) => !existing.has(d.id)).length : 0
  const steps = stepsFromText(stepText)

  async function save() {
    setBusy(true); setError('')
    try {
      if (list) {
        const r = await importInto(list.id, parsed.devices, existingIds, by)
        onClose(`${r.added} added, ${r.updated} refreshed. Ticks were kept.`)
      } else {
        const id = await createList({ name: name.trim() || 'Device list', devices: parsed.devices, by, steps: steps.length ? steps : DEFAULT_STEPS })
        onClose(`List made with ${parsed.devices.length} devices.`, id)
      }
    } catch (err) {
      setError(readError(err, 'to save the list').replace(/^Could not /, 'Not saved: could not '))
      setBusy(false)
    }
  }

  return (
    <Dialog title={list ? 'Add devices from a spreadsheet' : 'New list from a device export'} onClose={() => !busy && onClose('')} width={620}
      description={list
        ? 'Choose an export of devices (.xlsx or .csv). Devices already on the list have their status, location and software refreshed, new ones are added, and nobody’s ticks or notes are touched.'
        : 'Choose the device export (.xlsx or .csv) from the central station. Each row becomes a device on the list, with its serial number, status and department, so a team can tick them off ward by ward.'}>
      <div className="cl-import">
        <input ref={input} type="file" accept=".xlsx,.csv" onChange={pick} disabled={busy} aria-label="Spreadsheet file" />
        {error && <Alert tone="critical" title="Something didn’t work">{error}</Alert>}
        {parsed && summary && (
          <>
            <p className="cl-import-line"><b>{parsed.devices.length} devices</b> found · {summary.uniqueSerials} different serial numbers · {summary.departments.length} departments</p>
            {list && <p className="cl-import-line">{added} new to this list, {parsed.devices.length - added} already on it.</p>}
            {summary.sharedSerials > 0 && <Alert tone="info">{summary.sharedSerials} serial number{summary.sharedSerials === 1 ? ' is' : 's are'} on more than one row. They’re kept as separate devices (different Device ID) and tagged on the list.</Alert>}
            {parsed.duplicates > 0 && <Alert tone="info">{parsed.duplicates} row{parsed.duplicates === 1 ? ' repeats' : 's repeat'} a Device ID already in the file; the later one is used.</Alert>}
            {parsed.skipped > 0 && <Alert tone="info">{parsed.skipped} row{parsed.skipped === 1 ? ' has' : 's have'} no Device ID or serial number and {parsed.skipped === 1 ? 'was' : 'were'} skipped.</Alert>}
            <div className="cl-import-chips">
              {Object.entries(summary.byStatus).map(([s, n]) => <Badge key={s} tone={STATUS_TONE[s] || 'neutral'}>{s} {n}</Badge>)}
            </div>
            <div className="cl-import-depts">
              {summary.departments.map((d) => <span key={d.name || '-'}>{d.name || NO_DEPT_LABEL} <b>{d.total}</b></span>)}
            </div>
            {!list && (
              <>
                <label className="field"><span className="field-label">List name</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="N1 software upgrade, North Shore" />
                </label>
                <label className="field"><span className="field-label">What has to be ticked on each device? One step a line</span>
                  <textarea className="input" rows={3} value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder={'Software upgraded\nChanged config'} />
                </label>
                <p className="cl-info">{steps.length > 1 ? `${steps.length} steps: a device is done when all of them are ticked.` : 'One step. Add more any time with Steps.'}</p>
              </>
            )}
          </>
        )}
      </div>
      <div className="dialog-actions">
        <Button variant="ghost" disabled={busy} onClick={() => onClose('')}>Cancel</Button>
        <Button disabled={!parsed || busy || (!list && !name.trim())} onClick={save}>{busy ? 'Working…' : list ? 'Update the list' : 'Make the list'}</Button>
      </div>
    </Dialog>
  )
}
