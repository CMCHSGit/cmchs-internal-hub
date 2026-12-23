/* The Patient tab, as Mindray's "Patient Mgt.": every field editable (the export's name, medical ID and weight to
   start with), BSA worked out (from height and weight, or for dogs and cats from weight), the export date, and a comment. "Save details" writes them to
   a small file in the patient's folder on this computer (save.js); nothing is sent anywhere. Below the form, what
   the export holds. */
import { useEffect, useRef, useState } from 'react'
import { FileUp, RotateCcw, Save } from 'lucide-react'
import { Button } from '../../../shared/ui/index.jsx'
import { FIELDS, bsa, bsaMethod, isVetType, dayOfMonitor, fmtDay, showValue, DETAILS_FILE } from './patient.js'
import { bodyUnit, useSetup } from './setup.js'
import { NO_FILL, fmtSpan, fmtTime } from './format.js'
import { esc, printDoc, printHtml } from './printdoc.js'
import { PrintButtons, PrintPreview, usePrint } from './Output.jsx'

/** PDMR's Export Date: the date in the export (records.js), blank in an export straight from the monitor. */
const exportDay = (ms) => fmtDay(dayOfMonitor(ms))

export default function PatientForm({ x, pt, who, onChange, dirty, onSave, onUndo, onLoadFile, status, doctors, customer, saving }) {
  const { setup } = useSetup()
  const fileRef = useRef(null)
  const pr = usePrint({})
  const field = (f) => <Field key={f.key} f={f} value={pt[f.key] ?? ''} onChange={(v) => onChange(f.key, v)} setup={setup} doctors={doctors} />
  const before = FIELDS.filter(f => f.key !== 'comment' && f.key !== 'doctor')
  const area = FIELDS.find(f => f.key === 'comment')
  const doctor = FIELDS.find(f => f.key === 'doctor')
  const bsaVal = bsa(pt.height, pt.weight, pt.type)
  const c = x.combined

  const about = [
    ['Admitted (monitor)', x.admit ? fmtTime(x.admit) : ''],
    ['Trend data', c ? `${fmtTime(c.times[0])} to ${fmtTime(c.times[c.times.length - 1])} (${fmtSpan(c.times[c.times.length - 1] - c.times[0])})` : 'None'],
    ['Trend files', x.trends.map(t => `${t.name} (${t.times.length.toLocaleString('en-NZ')})`).join(', ') || 'None'],
    ['Alarms', `${x.alarms.length} parameter alarm${x.alarms.length === 1 ? '' : 's'}, ${x.arr.length} arrhythmia event${x.arr.length === 1 ? '' : 's'}`],
    ['NIBP', `${x.nibp.length} measurement${x.nibp.length === 1 ? '' : 's'}`],
    ['Monitor modules', [...new Set(x.columns.cols.filter(col => !col.unnamed && !(customer && col.inferred)).map(col => col.group))].join(', ')],
    ['OxyCRG events', x.has.oxy ? 'Present in the export; not shown here yet' : 'None'],
    ['Folder', x.dir || x.folder],
  ]

  const shown = (f) => {
    if (f.kind !== 'number') return showValue(f, pt[f.key])
    const v = parseFloat(pt[f.key]); if (!Number.isFinite(v)) return ''
    const u = bodyUnit(f.unit, setup)
    return `${u.f(v).toFixed(u.digits)} ${u.unit}`
  }
  const build = () => {
    const rows = [...before, doctor].map(f => [f.label, shown(f)])
    rows.splice(rows.findIndex(r => r[0] === 'Blood type') + 1, 0, ['BSA (m²)', bsaVal && isVetType(pt.type) ? `${bsaVal} (from weight, Meeh formula)` : bsaVal])
    rows.push(['Export date', exportDay(x.exported)])
    const dl = (list) => `<dl>${list.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v) || '&nbsp;'}</dd>`).join('')}</dl>`
    return printDoc({
      title: 'Patient information', who, setup,
      sub: pt.medicalId ? `Medical ID ${pt.medicalId}` : '',
      body: `<div class="cols"><div>${dl(rows)}</div><div><h2 style="margin-top:0">Comment</h2><p style="white-space:pre-wrap">${esc(pt.comment || '')}</p></div></div><h2>About this export</h2>${dl(about)}`,
    })
  }

  return (
    <div className="md-page md-pm">
      <div className="md-pm-grid">
        <div className="md-pm-fields">
          {before.map(field)}
          <div className="md-pm-row"><span className="md-pm-l">BSA (m²)</span><output className="md-pm-ro" title={`${bsaMethod(pt.type)}. It can't be typed in.`}>{bsaVal}</output></div>
          {field(doctor)}
          <div className="md-pm-row"><span className="md-pm-l">Export date</span><output className="md-pm-ro" title="The export date saved in the patient's details. Blank when the export came straight from the monitor, as in Mindray's software">{exportDay(x.exported)}</output></div>
        </div>
        <label className="md-pm-comment"><span className="md-pm-l">{area.label}</span>
          <textarea {...NO_FILL} value={pt.comment || ''} maxLength={4000} onChange={e => onChange('comment', e.target.value)} rows={14} />
        </label>
      </div>

      <div className="md-bar md-noprint">
        <Button size="sm" iconLeft={<Save size={15} />} onClick={onSave} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save details'}</Button>
        <Button variant="ghost" size="sm" iconLeft={<RotateCcw size={15} />} onClick={onUndo} disabled={!dirty || saving}>Undo changes</Button>
        <PrintButtons onPrint={() => printHtml(build())} onPreview={pr.open} />
        <Button variant="ghost" size="sm" iconLeft={<FileUp size={15} />} onClick={() => fileRef.current.click()} title={`Open a ${DETAILS_FILE} saved somewhere else`}>Open saved details…</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) onLoadFile(f) }} />
        <span className={'md-pm-status' + (dirty ? ' md-pm-dirty' : '')} role="status">{dirty ? 'Unsaved changes' : status}</span>
      </div>
      <p className="md-fine">
        Patient type is read as a {setup.monitor === 'vet' ? 'vet' : 'human'} uMEC12 saves it ({setup.monitor === 'vet' ? 'Canine, Feline, Other' : 'ADU, PED, NEO'}): the export doesn’t say which kind of monitor it came from, so <b>Setup</b> does.
      </p>
      <p className="md-fine">
        Changes are kept only when you choose <b>Save details</b>: they go in a small file ({DETAILS_FILE}) in this patient’s folder on {customer ? 'your' : 'this'} computer, and come back whenever the folder is opened here.
        The monitor’s export itself isn’t changed, and nothing is sent to {customer ? 'us' : 'CMCHS'} or anyone else.
      </p>

      <h3>About this export</h3>
      <dl className="md-pm-about">{about.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!customer && x.info?.other?.length > 0 && (
        <>
          <h3>Other details entered on the monitor</h3>
          <p className="md-fine">Filled in, but not yet matched to a name on Mindray’s screen, so shown by the monitor’s field number.</p>
          <dl className="md-pm-about">{x.info.other.map(o => <div key={o.id}><dt>Field {o.id}</dt><dd>{o.value}</dd></div>)}</dl>
        </>
      )}
      <p className="md-fine">Times are the monitor’s clock, as it recorded them.</p>
      {pr.preview && <PrintPreview title="Patient information" who={who} build={build} value={pr.opts} onChange={pr.setOpts} onClose={pr.close} />}
    </div>
  )
}

function Field({ f, value, onChange, setup, doctors }) {
  const id = 'md-pm-' + f.key
  let control
  if (f.kind === 'select') {
    control = (
      <select id={id} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">–</option>
        {groupsOf(f.options).map(([g, opts]) => g
          ? <optgroup key={g} label={g}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
          : opts.map(([k, l]) => <option key={k} value={k}>{l}</option>))}
        {value && !f.options.some(([k]) => k === value) && <option value={value}>{value}</option>}
      </select>
    )
  } else if (f.kind === 'combo') {
    const list = f.options || doctors || []
    control = (
      <>
        <input id={id} type="text" list={id + '-list'} value={value} maxLength={200} onChange={e => onChange(e.target.value)} {...NO_FILL} />
        <datalist id={id + '-list'}>{list.map(o => <option key={o} value={o} />)}</datalist>
      </>
    )
  } else if (f.kind === 'date') {
    control = <input id={id} type="date" value={value} max="2100-12-31" onChange={e => onChange(e.target.value)} />
  } else if (f.kind === 'number') {
    control = <NumberField id={id} value={value} onChange={onChange} unit={bodyUnit(f.unit, setup)} />
  } else {
    control = <input id={id} type="text" value={value} maxLength={f.key === 'address' ? 400 : 200} onChange={e => onChange(e.target.value)} {...NO_FILL} />
  }
  // the control has its own cell: a password manager puts its icon beside the box, which in the grid itself pushed every later label and box one place along
  return <div className="md-pm-row"><label className="md-pm-l" htmlFor={id}>{f.label}</label><div className="md-pm-c">{control}</div></div>
}

/** A select's options in their groups (Human / Vet for patient type), in order; [['', options]] when not grouped. */
function groupsOf(options) {
  const out = []
  for (const o of options) {
    const g = o[2] || ''
    if (!out.length || out[out.length - 1][0] !== g) out.push([g, []])
    out[out.length - 1][1].push(o)
  }
  return out
}

/** Height or weight: stored metric to one decimal, typed and shown in the unit chosen in Setup. */
function NumberField({ id, value, onChange, unit }) {
  const shownOf = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? unit.f(n).toFixed(unit.digits) : '' }
  const [text, setText] = useState(shownOf(value))
  const [bad, setBad] = useState(false)
  const mine = useRef(value), mineUnit = useRef(unit.unit)
  useEffect(() => { // a value or unit changed from outside (Undo, a details file, Setup): show it afresh
    if (value === mine.current && unit.unit === mineUnit.current) return
    mine.current = value; mineUnit.current = unit.unit; setText(shownOf(value)); setBad(false)
  }, [value, unit.unit]) // eslint-disable-line react-hooks/exhaustive-deps
  const type = (t) => {
    setText(t)
    if (!t.trim()) { setBad(false); mine.current = ''; onChange(''); return }
    const n = Number(t.replace(',', '.'))
    if (!Number.isFinite(n) || n < 0 || n > 10000) { setBad(true); return }
    setBad(false)
    const v = unit.back(n).toFixed(1)
    mine.current = v
    onChange(v)
  }
  return (
    <span className="md-pm-num">
      <input id={id} type="text" inputMode="decimal" value={text} onChange={e => type(e.target.value)} aria-invalid={bad || undefined} {...NO_FILL} />
      <span className="md-pm-unit">{unit.unit}</span>
    </span>
  )
}
