/* Simpro Jobs. This file is the tool's frame (the title, the company, the two tabs) and the New job tab: choose a customer, then one of its
   sites, set the cost centre, job type, charge category and priority, and write the description and notes. The Find tab (Jobs.jsx) searches,
   shows, changes and closes jobs that already exist. Looking things up is read only. Every write to Simpro (making a job here, changing or
   closing one in Jobs.jsx) runs only from the button on a review screen and sends exactly the plan shown there (plan.js, manage.js), through
   the hub's Simpro relay (the Simpro key never reaches the page). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { auth } from '../../schedule/src/firebase.js'
import { Alert, Badge, Button, Loading, useConfirm } from '../../../shared/ui/index.jsx'
import { PROXY_URL } from '../../../shared/proxy.js'
import { COMPANY_KEY, DEFAULT_COMPANY, SendError, listCompanies, makeCall } from '../../testbench/src/simpro-api.js'
import { makeBatchGet } from './search/bulk.js'
import { DEFAULTS, friendly, loadSetup, loadStaff, matchStaff, pickDefault, runChecks } from './lookups.js'
import { MAX_TEXT, MAX_TITLE, cleanTitle, hasWork, missing, preview, titleProblem } from './draft.js'
import { buildPlan, describeRun, runPlan, settleRun, techsOf } from './plan.js'
import { ReviewSheet } from './Review.jsx'
import { CustomerSheet, OptionSheet, SiteSheet, StaffSheet } from './Sheets.jsx'
import { readSetup, readStaff, writeSetup, writeStaff } from './setupCache.js'
import FindJobs from './Jobs.jsx'
import Dashboard from './Dashboard.jsx'
import ExportTab from './ExportTab.jsx'
import * as store from './store.js'

const savedCompany = () => { try { return +(localStorage.getItem(COMPANY_KEY) || DEFAULT_COMPANY) } catch { return DEFAULT_COMPANY } }
const sheetFromHash = () => (/^#\/pick\/([A-Za-z]+)/.exec(location.hash) || [])[1] || ''

// What the form holds while the page is open, so a phone that switches apps (and reloads this page) doesn't lose the choices.
const DRAFT_KEY = 'simprojobs.draft'
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY)) || {} } catch { return {} } }
const writeDraft = (d) => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* private mode: the form simply starts afresh next time */ } }

/** The four option pickers, in form order: the form's key, its label, where it sits in the setup answer, and what it starts on. */
const OPTION_FIELDS = [
  { key: 'costCentre', label: 'Cost centre', title: 'Cost centre', defaultName: DEFAULTS.costCentre },
  { key: 'jobType', label: 'Job type', title: 'Job type', defaultName: DEFAULTS.jobType },
  { key: 'chargeCategory', label: 'Charge category', title: 'Charge category', defaultName: null },
  { key: 'priority', label: 'Priority', title: 'Priority', defaultName: DEFAULTS.priority },
]

/** The form with every untouched option picker on its usual choice (only where Simpro really has an option of that name), flagged `usual`. */
function withDefaults(base, setup) {
  const next = { ...base }
  for (const { key, defaultName } of OPTION_FIELDS) {
    if (next[key] || !defaultName || !setup) continue
    const found = pickDefault(setup[key]?.options, defaultName)
    if (found) next[key] = { ...found, usual: true }
  }
  return next
}

function PickRow({ label, value, placeholder, disabled, note, error, onClick }) {
  return (
    <div className="sj-field">
      <button type="button" className={`sj-pick${value ? '' : ' sj-pick-empty'}`} disabled={disabled} onClick={onClick}>
        <span className="sj-pick-text">
          <span className="sj-pick-label">{label}</span>
          <span className="sj-pick-value">{value || placeholder}</span>
        </span>
        {note}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
      </button>
      {error && <p className="sj-pick-error" role="alert">{error}</p>}
    </div>
  )
}

/** The New job tab. */
function NewJob({ call, companyId, who }) {
  // The form. A choice is { id, name } (a customer is { ID, kind, name, individual }; a site is { id, name }).
  const [form, setForm] = useState(() => readDraft().form || {})
  // The run (making the job) is kept with the form: a phone that sleeps or reloads mid-way must still know which steps are done.
  const [run, setRun] = useState(() => settleRun(readDraft().run) || null)
  useEffect(() => writeDraft({ form, run }), [form, run])
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const chooseCustomer = (c) => {
    if (form.customer?.ID !== c.ID) setForm((f) => ({ ...f, customer: c, site: null })) // another customer's site is no longer the site
    close()
  }

  // The setup lists, from the cache if it is fresh, and always refreshed behind it.
  const [setup, setSetup] = useState(() => readSetup(companyId))
  const [setupBusy, setSetupBusy] = useState(false)
  useEffect(() => {
    let live = true
    const cached = readSetup(companyId)
    if (cached) setSetup(cached)
    if (!cached) {
      setSetupBusy(true)
      loadSetup(call, companyId).then((s) => { if (!live) return; setSetup(s); writeSetup(companyId, s) }).finally(() => { if (live) setSetupBusy(false) })
    }
    return () => { live = false }
  }, [call, companyId])

  // Starting choices, once the lists are here: only a field nobody has chosen yet.
  const started = useRef(false)
  useEffect(() => {
    if (!setup || started.current) return
    started.current = true
    setForm((f) => withDefaults(f, setup))
  }, [setup])
  // The technician is optional. Simpro's staff are read once (kept half an hour); if the person signed in is exactly one Simpro employee
  // (by their Microsoft name, else their email's name), they are the technician to start with, and can change or clear it.
  const [staff, setStaff] = useState(() => readStaff(companyId))
  const [staffError, setStaffError] = useState('')
  useEffect(() => {
    if (staff) return undefined
    let live = true
    loadStaff(call, companyId)
      .then((list) => { if (live) { setStaff(list); writeStaff(companyId, list) } })
      .catch((e) => { if (live) setStaffError(friendly(e)) })
    return () => { live = false }
  }, [call, companyId, staff])
  const me = useMemo(() => (staff && who ? matchStaff(staff, who)?.person || null : null), [staff, who])
  const withTechnician = (f) => (me ? { ...f, technicians: [{ id: me.id, name: me.name, type: me.type }] } : f)
  useEffect(() => {
    // Only a form nobody has decided on: an explicit "No technician" is an empty list, and stays that way.
    if (me) setForm((f) => (f.technicians === undefined && f.technician === undefined ? withTechnician(f) : f))
  }, [me]) // eslint-disable-line react-hooks/exhaustive-deps
  const [confirmDialog, confirm] = useConfirm()
  const startAgain = async () => {
    if (run) return newJob()
    if (hasWork(form) && !(await confirm({ title: 'Start again?', message: 'This clears the customer, site, description and notes you have entered on this page. Nothing has been sent to Simpro.', confirmLabel: 'Clear the form', danger: true }))) return
    setForm(withTechnician(withDefaults({}, setup)))
  }

  // Making the job. What is shown on the review screen is the plan built from the form; once the button is tapped the plan is frozen
  // into the run, so what carries on (or resumes after a failure) is exactly what was reviewed, even if the form is edited meanwhile.
  const built = useMemo(() => { try { return { plan: buildPlan(form, setup, companyId) } } catch (e) { return { error: e.message } } }, [form, setup, companyId])
  const frozen = useMemo(() => { try { return run ? buildPlan(run.form, run.setup, run.companyId) : null } catch { return null } }, [run?.form, run?.setup, run?.companyId]) // eslint-disable-line react-hooks/exhaustive-deps
  const plan = run ? frozen : built.plan
  const [running, setRunning] = useState(false)
  const busy = useRef(false) // a double tap must never start two runs
  const create = async () => {
    if (busy.current || !plan) return
    busy.current = true; setRunning(true)
    try {
      const base = run || {
        form: JSON.parse(JSON.stringify(form)), companyId,
        setup: { jobType: { field: setup.jobType.field }, chargeCategory: { field: setup.chargeCategory.field }, priority: { field: setup.priority.field } },
        jobId: null, sectionId: null, done: [], failed: null,
      }
      setRun({ ...base, failed: null })
      const final = await runPlan(call, plan, { ...base, failed: null }, (s) => setRun({ ...base, ...s }))
      setRun({ ...base, ...final })
    } finally { busy.current = false; setRunning(false) }
  }
  const discardRun = () => { if (!busy.current) { setRun(null); close() } }
  const newJob = async () => {
    if (busy.current) return
    const st = run && frozen ? describeRun(frozen, run).state : ''
    if ((st === 'partial' || st === 'unsure') && !(await confirm({ title: 'Start a new job?', message: 'The earlier job stays in Simpro as far as it got; this only clears the form. Look in Simpro first if you are not sure it was made.', confirmLabel: 'Start a new job' }))) return
    setRun(null); setForm(withTechnician(withDefaults({}, setup))); close()
  }

  // Which picker is open lives in the address (#/pick/customer), so the phone's Back closes it.
  const [sheet, setSheet] = useState(sheetFromHash)
  const pushed = useRef(false)
  useEffect(() => {
    const on = () => { const s = sheetFromHash(); if (!s) pushed.current = false; setSheet(s) } // Back closed it: nothing of ours is left to undo
    window.addEventListener('hashchange', on)
    window.addEventListener('popstate', on)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('popstate', on) }
  }, [])
  const open = (name) => { pushed.current = true; location.hash = '#/pick/' + name }
  const close = useCallback(() => {
    if (!sheetFromHash()) { setSheet(''); return } // nothing is open: never step back out of the page
    if (pushed.current) { pushed.current = false; history.back(); return }
    history.replaceState(null, '', location.pathname + location.search)
    setSheet('')
  }, [])
  const pick = (key) => (o) => { set(key, o); close() }
  const pickSite = (s) => { set('site', s); close() }

  const [checks, setChecks] = useState(null)
  const [checking, setChecking] = useState(false)
  const check = async () => {
    setChecking(true); setChecks(null)
    try { setChecks(await runChecks(call, companyId, who)) } catch (e) { setChecks([{ label: 'Check', state: 'fail', detail: friendly(e) }]) } finally { setChecking(false) }
  }

  const todo = missing(form)
  const runState = run && frozen && !running ? describeRun(frozen, run) : null
  const optionError = (key) => (setup && setup[key]?.error) || ''
  const badge = (key) => (form[key]?.usual ? <Badge tone="neutral">Usual</Badge> : null)
  const openOption = sheet && OPTION_FIELDS.find((f) => f.key === sheet)

  return (
    <>
      <p className="sj-sub sj-tab-intro">Fill in the job, then review it. Nothing is created in Simpro until you tap Create on the review screen.</p>

      {runState && (
        <Alert
          tone={runState.state === 'done' ? 'success' : runState.state === 'refused' ? 'critical' : 'warning'} title={runState.text}
          action={<Button size="sm" variant="secondary" onClick={() => open('review')}>Open</Button>}
        />
      )}

      <div className="sj-col">
      <div className="sj-card sj-form">
        <PickRow label="Customer" value={form.customer?.name} placeholder="Choose a customer" onClick={() => open('customer')} />
        <PickRow label="Site" value={form.site?.name} placeholder={form.customer ? 'Choose a site' : 'Choose a customer first'} disabled={!form.customer} onClick={() => open('site')} />
        {OPTION_FIELDS.map(({ key, label }) => {
          const part = setup?.[key]
          const err = optionError(key)
          return (
            <PickRow
              key={key} label={label} value={form[key]?.name}
              placeholder={!setup ? 'Loading from Simpro…' : err ? 'Not available' : `Choose ${label.toLowerCase()}`}
              disabled={!part || !!err} note={badge(key)} error={err}
              onClick={() => open(key)}
            />
          )
        })}
        <PickRow
          label="Technicians (optional)" value={techsOf(form).map((t) => t.name).join(', ')}
          placeholder={staffError ? 'Not available' : !staff ? 'Loading from Simpro…' : 'No technician'}
          disabled={!staff} note={me && techsOf(form).some((t) => t.id === me.id) ? <Badge tone="neutral">You</Badge> : null} error={staffError}
          onClick={() => open('technician')}
        />
        {setupBusy && <p className="sj-hint"><span className="sj-dot" aria-hidden="true" /> Refreshing the lists from Simpro…</p>}
      </div>

      <div className="sj-card sj-form">
        <label className="field">
          <span className="field-label">Title <span className="sj-req">(needed)</span></span>
          <input
            className="input sj-title-input" type="text" maxLength={MAX_TITLE + 20} value={form.title || ''} onChange={(e) => set('title', e.target.value)}
            placeholder="A short title, e.g. Monitor will not power on" autoComplete="off" aria-describedby="sj-title-hint" aria-invalid={!!titleProblem(form.title) || undefined}
          />
          <span id="sj-title-hint" className={titleProblem(form.title) ? 'sj-pick-error' : 'sj-hint'} role={titleProblem(form.title) ? 'alert' : undefined}>
            {titleProblem(form.title) || `Shown as the job’s title in Simpro and in searches. One line, up to ${MAX_TITLE} characters.`}
          </span>
        </label>
        <label className="field">
          <span className="field-label">Description <span className="sj-req">(needed)</span></span>
          <textarea
            className="input sj-text" rows={5} maxLength={MAX_TEXT} value={form.description || ''} onChange={(e) => set('description', e.target.value)}
            placeholder="What is the fault or the request? e.g. the monitor will not power on" aria-describedby="sj-desc-hint"
          />
          <span id="sj-desc-hint" className="sj-hint">Shown on the job as the fault or request. A blank line starts a new paragraph.</span>
        </label>
        <label className="field">
          <span className="field-label">Notes <span className="sj-opt">(optional)</span></span>
          <textarea
            className="input sj-text" rows={4} maxLength={MAX_TEXT} value={form.notes || ''} onChange={(e) => set('notes', e.target.value)}
            placeholder="Anything else the technician should know: contact on site, access, serial number…"
          />
        </label>
      </div>
      </div>

      <div className="sj-card">
        <h2 className="sj-h2">This job would be made with</h2>
        <dl className="sj-summary">
          <div><dt>Customer</dt><dd>{form.customer?.name || '—'}</dd></div>
          <div><dt>Site</dt><dd>{form.site?.name || '—'}</dd></div>
          {OPTION_FIELDS.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{form[key]?.name || '—'}</dd></div>)}
          <div><dt>{techsOf(form).length > 1 ? 'Technicians' : 'Technician'}</dt><dd>{techsOf(form).map((t) => t.name).join(', ') || 'None'}</dd></div>
          <div><dt>Title</dt><dd>{cleanTitle(form.title) || '—'}</dd></div>
          <div><dt>Description</dt><dd>{preview(form.description) || '—'}</dd></div>
          <div><dt>Notes</dt><dd>{preview(form.notes) || 'None'}</dd></div>
        </dl>
        <div className="sj-actions">
          {run
            ? <Button variant="primary" onClick={() => open('review')}>{runState?.state === 'done' ? `Job ${run.jobId} created` : 'See how the job is going'}</Button>
            : <Button variant="primary" disabled={!built.plan || running} onClick={() => open('review')}>Review and create job</Button>}
          <Button variant="ghost" onClick={startAgain}>{run ? 'Start a new job' : 'Start again'}</Button>
        </div>
        <p className="sj-hint">{run ? 'The job was made from the details you reviewed; changing the form now does not change it.' : `${todo.length ? `Still to fill in: ${todo.join(', ')}. ` : ''}Review shows exactly what will be created. Nothing goes to Simpro until you tap Create there.`}</p>
      </div>

      <details className="sj-card sj-check">
        <summary>Check Simpro</summary>
        <p className="sj-hint">Asks Simpro for each list on this page once and says what came back (counts and list names only). Use it if a picker is empty or says it can’t load.</p>
        <div className="sj-actions"><Button variant="secondary" size="sm" disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check now'}</Button></div>
        {checks && (
          <ul className="sj-verdicts">
            {checks.map((c, i) => (
              <li key={i} className={`sj-verdict sj-${c.state}`}><strong>{c.state === 'ok' ? '✓' : c.state === 'warn' ? '!' : '✗'} {c.label}</strong> {c.detail}</li>
            ))}
          </ul>
        )}
      </details>

      {confirmDialog}
      {sheet === 'technician' && staff && <StaffSheet staff={staff} selected={techsOf(form)} you={me} onToggle={(p) => set('technicians', techsOf(form).some((t) => t.id === p.id) ? techsOf(form).filter((t) => t.id !== p.id) : [...techsOf(form), { id: p.id, name: p.name, type: p.type }])} onClear={() => set('technicians', [])} onClose={close} />}
      {sheet === 'review' && plan && <ReviewSheet plan={plan} run={run} running={running} onCreate={create} onDiscard={discardRun} onNew={newJob} onClose={close} />}
      {sheet === 'customer' && <CustomerSheet call={call} companyId={companyId} selected={form.customer} onPick={chooseCustomer} onClose={close} />}
      {sheet === 'site' && form.customer && <SiteSheet call={call} companyId={companyId} customer={form.customer} selected={form.site} onPick={pickSite} onClose={close} />}
      {openOption && setup?.[openOption.key] && !setup[openOption.key].error && (
        <OptionSheet title={openOption.title} options={setup[openOption.key].options} selected={form[openOption.key]} defaultName={openOption.defaultName} onPick={pick(openOption.key)} onClose={close} />
      )}
    </>
  )
}

// Which tab is showing lives in the address: #/find and #/job/123 are the Find tab, #/new and #/pick/… the New job form, #/export the Export tab, and anything else
// (no address at all, or #/dashboard) the Dashboard, which is where people land.
const viewFromHash = () => (/^#\/(find|job\/\d+)/.test(location.hash) ? 'find' : /^#\/(new|pick\/)/.test(location.hash) ? 'new' : /^#\/export/.test(location.hash) ? 'export' : 'dashboard')

/** The tool's frame: the title, the Simpro company, the tabs, and the connection to Simpro they all use. */
export default function SimproJobs() {
  const call = useMemo(() => makeCall({
    proxyUrl: PROXY_URL,
    getToken: async () => {
      if (!auth?.currentUser) throw new SendError('Sign in to the hub to use Simpro.', false)
      return auth.currentUser.getIdToken()
    },
  }), [])
  // The same connection, many calls to a trip (reading lots of jobs or assets at once).
  const batchGet = useMemo(() => makeBatchGet({
    proxyUrl: PROXY_URL,
    getToken: async () => {
      if (!auth?.currentUser) throw new SendError('Sign in to the hub to use Simpro.', false)
      return auth.currentUser.getIdToken()
    },
  }), [])

  // Who may use Simpro is decided by the relay; the first call (the company list) is also that check.
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState(savedCompany)
  const [access, setAccess] = useState('')
  const [booting, setBooting] = useState(true)
  useEffect(() => {
    let live = true
    listCompanies(call)
      .then((list) => { if (!live) return; setCompanies(list); if (list.length && !list.some((c) => c.ID === companyId)) setCompanyId(list[0].ID) })
      .catch((e) => { if (live) setAccess(friendly(e)) })
      .finally(() => { if (live) setBooting(false) })
    return () => { live = false }
  }, [call]) // eslint-disable-line react-hooks/exhaustive-deps

  // Who is signed in (their Microsoft name and email), to start the optional technician on them when they are one Simpro employee.
  const who = useMemo(() => ({ name: auth?.currentUser?.displayName || '', email: auth?.currentUser?.email || '' }), [booting]) // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState(viewFromHash)
  useEffect(() => {
    const on = () => setView(viewFromHash())
    window.addEventListener('hashchange', on)
    window.addEventListener('popstate', on)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('popstate', on) }
  }, [])

  if (booting) return <div className="sj-page"><Loading /></div>
  if (access) return <div className="sj-page"><Alert tone="critical" title="Can’t reach Simpro">{access}</Alert></div>

  return (
    <div className={`sj-page sj-view-${view}`}>
      <div className="sj-head">
        <div>
          <h1 className="sj-title">Simpro Jobs</h1>
          <nav className="sj-tabs" aria-label="Simpro Jobs">
            <a href="#/dashboard" className={`sj-tab${view === 'dashboard' ? ' sj-tab-on' : ''}`} aria-current={view === 'dashboard' ? 'page' : undefined}>Dashboard</a>
            <a href="#/find" className={`sj-tab${view === 'find' ? ' sj-tab-on' : ''}`} aria-current={view === 'find' ? 'page' : undefined}>Find a job</a>
            <a href="#/new" className={`sj-tab${view === 'new' ? ' sj-tab-on' : ''}`} aria-current={view === 'new' ? 'page' : undefined} title={view !== 'new' && hasWork(readDraft().form || {}) ? 'A job you started is waiting here' : undefined}>New job{view !== 'new' && hasWork(readDraft().form || {}) ? ' •' : ''}</a>
            <a href="#/export" className={`sj-tab${view === 'export' ? ' sj-tab-on' : ''}`} aria-current={view === 'export' ? 'page' : undefined}>Export</a>
          </nav>
        </div>
        {companies.length > 1 && (
          <label className="field sj-company">
            <span className="field-label">Simpro company</span>
            <select value={companyId} onChange={(e) => { const id = +e.target.value; setCompanyId(id); try { localStorage.setItem(COMPANY_KEY, String(id)) } catch { /* not remembered */ } try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* nothing kept */ } }}>
              {companies.map((c) => <option key={c.ID} value={c.ID}>{c.Name || `Company ${c.ID}`}</option>)}
            </select>
          </label>
        )}
      </div>
      {/* The company is the key: choosing another remounts the tab, so nothing from one company's lists is used for another's. */}
      {view === 'dashboard' ? <Dashboard key={companyId} call={call} companyId={companyId} who={who} store={store} />
        : view === 'find' ? <FindJobs key={companyId} call={call} batchGet={batchGet} companyId={companyId} who={who} />
        : view === 'export' ? <ExportTab key={companyId} call={call} companyId={companyId} />
        : <NewJob key={companyId} call={call} companyId={companyId} who={who} />}
    </div>
  )
}
