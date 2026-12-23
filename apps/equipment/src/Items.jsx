/* An equipment record's changes (old: the Add/Edit item form, Retire, and
   Delete, which an admin confirms: the hub role, not the old admin password). The loan fields are on the form as in
   the old one, for putting a record right; loans themselves are made and
   changed from Loans. */
import AutoText from './AutoText.jsx'
import { useEffect, useState } from 'react'
import { Camera, ScanLine, ScanText } from 'lucide-react'
import { Alert, Badge, Button, Dialog } from '../../../shared/ui/index.jsx'
import { closeOcr, readPhoto, toCanvas } from '../../../shared/ocr.js'
import { readRows, readScreenText } from '../../../shared/macRead.js'
import Scanner from './Scanner.jsx'
import { ADD_FIELDS, FIELDS, RETIRE_REASONS, isSale, networkFill, nzDate, retireProblem, scanFill } from './model.js'

const DATES = new Set(['MfgDate', 'PurchaseDate', 'LoanStartDate', 'LoanEndDate'])
const NUMBERS = new Set(['USPrice', 'NZPrice'])
const GROUPS = [
  ['The item', ['CHSAssetNo', 'Model', 'Description', 'SerialNo', 'BatterySerialNo', 'PartNo', 'MfgDate', 'PurchaseDate', 'USPrice', 'NZPrice', 'ShelfLocation', 'Notes']],
  ['Tracking', ['TileNo', 'TileType', 'TileUUID', 'DeviceID', 'LanMAC', 'WlanMAC', 'OldCHS', 'Counted']],
  ['Loan (put a record right; loans are made in Loans)', ['OnLoanTo', 'Location', 'LoanStartDate', 'LoanEndDate', 'Returned', 'BorrowerEmail']],
]
const LABEL = Object.fromEntries(FIELDS)

const ADD_LABELS = { CHSAssetNo: 'CHS asset no.', Model: 'Model', Description: 'Description', SerialNo: 'Serial number', BatterySerialNo: 'Battery serial no.', PartNo: 'Part number',
  MfgDate: 'Manufactured', PurchaseDate: 'Purchased', USPrice: 'US$ price', NZPrice: 'NZ$ price', ShelfLocation: 'Shelf location', DeviceID: 'Device ID', LanMAC: 'LAN MAC', WlanMAC: 'WLAN MAC', Notes: 'Notes' }
const blankSlot = () => Object.fromEntries(ADD_FIELDS.map((f) => [f, '']))

/* The camera on the asset number and serial number boxes, on a phone or tablet (a touch screen, as Scan.jsx decides):
   tap it, point at the label, and what it reads goes in the box (model.js scanFill), so nothing is typed. After the
   CHS label it goes straight on to the serial number when that box is still empty, so one tap does both.
   The Device ID box's button reads a photo of the device's network screen instead (ScreenPanel). */
const SCANS = {
  CHSAssetNo: { title: 'Scan the CHS asset label', hint: 'Hold the QR code or barcode on the CHS asset label in the box.', what: 'the asset number' },
  SerialNo: { title: 'Scan the serial number', hint: 'Hold the serial number barcode on the maker’s label (beside SN) in the middle of the box, 15–20 cm away: closer blurs. If it won’t read, take a photo instead.', what: 'the serial number' },
  BatterySerialNo: { title: 'Scan the battery’s serial number', hint: 'Hold the serial number barcode on the battery in the middle of the box, 15–20 cm away. If it won’t read, take a photo instead.', what: 'the battery’s serial number' },
}
const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** The camera under a box: a code it reads goes in (onFill), or it asks which of several, or says why not and keeps looking. */
function ScanPanel({ k, after, slot, onFill, onClose }) {
  const [problem, setProblem] = useState('')
  const [choices, setChoices] = useState(null)
  const sc = SCANS[k]
  const got = (code, all) => {
    const r = scanFill(k, all?.length ? all : [code], slot)
    setProblem(r.problem || '')
    setChoices(r.choices || null)
    if (r.set) onFill(r.set)
  }
  return (
    <div className="eq-wide eq-scan-panel" role="group" aria-label={sc.title}>
      <p className="eq-note">{after && <><b>{after}</b> is in. Now the serial number. </>}{sc.hint}</p>
      <Scanner barcodes what={sc.what} onCode={got} onClose={onClose} />
      {problem && <p className="eq-note eq-problem" role="status">{problem}</p>}
      {choices && (
        <div className="eq-scan-choices" role="group" aria-label="Which is the serial number?">
          <p className="eq-note">Several barcodes were read. Which is the serial number?</p>
          {choices.map((c) => <button key={c} type="button" className="btn btn-secondary btn-sm eq-mono" onClick={() => onFill({ [k]: c })}>{c}</button>)}
        </div>
      )}
    </div>
  )
}

/**
 * Reading the Device ID and MAC addresses from a photo of the device's network screen (a Mindray's Maintenance ›
 * Device Location, under factory maintenance), on this phone with the hub's text recognition (shared/ocr.js; the
 * Test Bench's MAC reader uses the same rules, shared/macRead.js): nothing is sent or kept. Empty boxes are filled;
 * a box that already holds something else is offered the read value, not overwritten (model.js networkFill).
 */
function ScreenPanel({ slot, onFill, onClose }) {
  const [stage, setStage] = useState('start') // start | reading | done
  const [percent, setPercent] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [picture, setPicture] = useState('') // the photo read, to compare with
  useEffect(() => () => closeOcr(), [])
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture) }, [picture])
  async function fromPhoto(ev) {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (!f) return
    setError(''); setStage('reading'); setPercent(0)
    try {
      const canvas = toCanvas(await createImageBitmap(f))
      canvas.toBlob((b) => b && setPicture(URL.createObjectURL(b)), 'image/jpeg', 0.7)
      const text = await readPhoto(canvas, { onProgress: (x) => setPercent(Math.round(x * 100)), enough: (t) => readRows(readScreenText(t)).length > 0 })
      const r = networkFill(readScreenText(text), slot)
      if (Object.keys(r.set).length) onFill(r.set)
      setResult(r); setStage('done')
    } catch {
      setError(navigator.onLine === false
        ? 'The first read needs a connection, to load the reader (about 7 MB). Connect, then try again.'
        : 'The photo couldn’t be read here. Try again, or type them in.')
      setStage('start')
    }
  }
  const use = (row) => { onFill({ [row.field]: row.value }); setResult((r) => ({ ...r, rows: r.rows.map((x) => (x.field === row.field ? { ...x, status: 'in' } : x)) })) }
  const rows = result?.rows || []
  return (
    <div className="eq-wide eq-scan-panel" role="group" aria-label="Read from the device’s screen">
      <p className="eq-note">Take a photo of the device’s network screen (Maintenance › Device Location, under factory maintenance). The Device ID and MAC addresses are read from it on this phone; the photo isn’t sent or kept. Keep anything about a patient out of the photo.</p>
      {stage === 'reading'
        ? <p className="eq-note" role="status">Reading the photo on this phone…{percent > 0 ? ` ${percent}%` : ''} The first read loads the reader (about 7 MB), so it takes longer.</p>
        : (
          <div className="eq-scan-choices">
            <label className="btn btn-primary btn-sm"><Camera size={16} aria-hidden="true" /> {stage === 'done' ? 'Take another photo' : 'Take a photo of the screen'}
              <input type="file" accept="image/*" capture="environment" hidden onChange={fromPhoto} />
            </label>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
          </div>
        )}
      {error && <p className="eq-note eq-problem">{error}</p>}
      {stage === 'done' && result && (
        <>
          {picture && <img className="eq-screen-photo" src={picture} alt="The photo that was read" />}
          {!rows.length
            ? <p className="eq-note eq-problem">No Device ID or MAC address found. Try again closer, with the screen filling the picture and no glare across the lines.</p>
            : (
              <ul className="eq-screen-rows">
                {rows.map((x) => (
                  <li key={x.field}>
                    <span className="eq-strong">{x.label}</span> <span className="eq-mono">{x.value}</span>{x.fixed && <> <Badge tone="orange">Check</Badge></>}{' '}
                    {x.status === 'in' && <span className="eq-note">put in</span>}
                    {x.status === 'same' && <span className="eq-note">already in the box</span>}
                    {x.status === 'offer' && <><span className="eq-note">the box has <span className="eq-mono">{x.was}</span></span> <button type="button" className="btn btn-secondary btn-sm" onClick={() => use(x)}>Use this</button></>}
                  </li>
                ))}
              </ul>
            )}
          {result.others.length > 0 && <p className="eq-note">Also on the screen: <span className="eq-mono">{result.others.join(', ')}</span></p>}
          {result.lanMatches === false && <p className="eq-note">On Mindray monitors the LAN MAC is the Device ID without its 4th and 5th bytes, and these don’t follow that: compare each character with the screen.</p>}
          {rows.some((x) => x.fixed) && <p className="eq-note">“Check”: a look-alike character (O for 0, l for 1) was put right. B and 8, D and 0 can look alike too, so compare with the screen.</p>}
        </>
      )}
    </div>
  )
}

/**
 * The scan buttons and camera for a form's boxes. `slotOf(i)` is asset i's boxes, `fill(i, set)` puts values in them.
 * `box(i, k, input)` wraps a box's input with its button; `panel(i, k)` is the camera, to go after that box's label.
 */
function useScanBoxes(slotOf, fill) {
  const [on, setOn] = useState(null) // { i, k, after }: the box the camera is filling
  const [made, setMade] = useState({}) // asset i: Manufactured came from the serial barcode
  const [phone] = useState(touchScreen)
  const got = (i, k, set) => {
    fill(i, set)
    if (set.MfgDate) setMade((m) => ({ ...m, [i]: true }))
    setOn(k === 'CHSAssetNo' && !String(slotOf(i).SerialNo || '').trim() ? { i, k: 'SerialNo', after: set.CHSAssetNo } : null)
  }
  const box = (i, k, input) => {
    if (!phone || !(SCANS[k] || k === 'DeviceID')) return input
    const open = on?.i === i && on.k === k
    const title = k === 'DeviceID' ? 'Read the Device ID and MACs from the device’s screen' : SCANS[k].title
    return (
      <>
        <span className="eq-scan-box">{input}
          <button type="button" className="icon-btn icon-btn-md" aria-label={title} title={title} aria-expanded={open}
            onClick={() => setOn(open ? null : { i, k })}>{k === 'DeviceID' ? <ScanText size={18} aria-hidden="true" /> : <ScanLine size={18} aria-hidden="true" />}</button>
        </span>
        {k === 'SerialNo' && made[i] && <span className="eq-small">Manufactured was filled in from the same barcode.</span>}
      </>
    )
  }
  const panel = (i, k) => {
    if (on?.i !== i || on.k !== k) return null
    if (k === 'DeviceID') return <ScreenPanel key={`screen-${i}`} slot={slotOf(i)} onFill={(set) => fill(i, set)} onClose={() => setOn(null)} />
    return <ScanPanel key={`scan-${i}-${k}`} k={k} after={on.after} slot={slotOf(i)} onFill={(set) => got(i, k, set)} onClose={() => setOn(null)} />
  }
  return { box, panel, stop: () => setOn(null) }
}

/**
 * Add assets (old: the "+ Add Asset" form, maSaveAll): one or more, "Add another asset" for each
 * more, and optionally a kit made from them: a new one (a name and the trigger, the rest its
 * accessories) or the rest added to an existing kit. Save all checks every one first.
 */
export function AddAssets({ s, onClose, onDone }) {
  const [slots, setSlots] = useState([blankSlot()])
  const [kitOn, setKitOn] = useState(false)
  const [kit, setKit] = useState({ name: '', trigger: '', existing: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (i, k) => (e) => { const v = e.target.value; setSlots((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x))) }
  const scan = useScanBoxes((i) => slots[i] || {}, (i, vals) => setSlots((l) => l.map((x, j) => (j === i ? { ...x, ...vals } : x))))
  const known = (k) => [...new Set((s.equipment || []).map((e) => e?.[k]).filter(Boolean))].sort()
  const numbers = slots.map((x) => x.CHSAssetNo.trim()).filter(Boolean)
  const kits = Object.entries(s.kits || {})
  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await s.addAssets(slots, kitOn ? { ...kit, trigger: kit.trigger || numbers[0] || '' } : null)
      onDone(`${r.added} ${r.added === 1 ? 'asset' : 'assets'} added${r.kit ? `; kit “${r.kit}” ${kit.existing ? 'updated' : 'made'}` : ''}.`)
    } catch (err) { setError(err.message || String(err)) } finally { setBusy(false) }
  }
  return (
    <Dialog title="Add assets" onClose={onClose} width={820}>
      <form className="eq-form" onSubmit={save}>
        <datalist id="eq-models">{known('Model').map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="eq-descs">{known('Description').map((v) => <option key={v} value={v} />)}</datalist>
        {slots.map((slot, i) => (
          <fieldset key={i} className="eq-fieldset">
            <legend className="eq-section-title">Asset {i + 1}
              {i > 0 && <button type="button" className="btn btn-ghost btn-sm eq-danger" onClick={() => { scan.stop(); setSlots((l) => l.filter((_, j) => j !== i)) }}>Remove</button>}
            </legend>
            <div className="eq-fields-grid">
              {ADD_FIELDS.flatMap((k) => [
                <label key={k} className={`field${k === 'Notes' || k === 'Description' ? ' eq-wide' : ''}`}><span className="field-label">{ADD_LABELS[k]}{k === 'CHSAssetNo' ? ' *' : ''}</span>
                  {scan.box(i, k, <input className="input" value={slot[k]} onChange={set(i, k)} required={k === 'CHSAssetNo'} autoFocus={k === 'CHSAssetNo' && i === slots.length - 1}
                    type={/Date$/.test(k) ? 'date' : /Price$/.test(k) ? 'number' : 'text'} step={/Price$/.test(k) ? '0.01' : undefined}
                    inputMode={k === 'CHSAssetNo' ? 'numeric' : undefined} list={k === 'Model' ? 'eq-models' : k === 'Description' ? 'eq-descs' : undefined} autoComplete="off" />)}
                </label>,
                scan.panel(i, k),
              ])}
            </div>
          </fieldset>
        ))}
        <Button variant="secondary" onClick={() => setSlots((l) => [...l, blankSlot()])}>+ Add another asset</Button>
        <label className="eq-check"><input type="checkbox" checked={kitOn} onChange={(e) => setKitOn(e.target.checked)} /> Make a kit from these assets</label>
        {kitOn && (
          <div className="eq-form-row">
            <label className="field"><span className="field-label">Add to an existing kit instead?</span>
              <select value={kit.existing} onChange={(e) => setKit((k) => ({ ...k, existing: e.target.value }))}><option value="">No, a new kit</option>{kits.map(([key, k]) => <option key={key} value={key}>{k.label || key}</option>)}</select>
            </label>
            {!kit.existing && <label className="field"><span className="field-label">Kit name</span><input className="input" value={kit.name} onChange={(e) => setKit((k) => ({ ...k, name: e.target.value }))} placeholder="e.g. TE9 Ultrasound Crate" /></label>}
            <label className="field"><span className="field-label">Trigger device (the main one)</span>
              <select value={kit.trigger || numbers[0] || ''} onChange={(e) => setKit((k) => ({ ...k, trigger: e.target.value }))}>
                {!numbers.length && <option value="">Type the asset numbers first</option>}
                {numbers.map((n, i) => <option key={n + i} value={n}>{n}{slots.find((x) => x.CHSAssetNo.trim() === n)?.Model ? ' — ' + slots.find((x) => x.CHSAssetNo.trim() === n).Model : ''}</option>)}
              </select>
            </label>
          </div>
        )}
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <span className="text-sm text-muted eq-grow">{slots.length} {slots.length === 1 ? 'asset' : 'assets'}</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save all'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Add an item, or edit one (old: saveItem). */
export function ItemForm({ s, item = null, onClose, onDone }) {
  const [base] = useState(item) // as it was when the form opened: only what is changed here is saved
  const [f, setF] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, item?.[k] ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const scan = useScanBoxes(() => f, (_, vals) => setF((x) => ({ ...x, ...vals })))
  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await s.saveItem(f, item?.id || null, base); onDone(item ? `${f.CHSAssetNo} updated.` : `${f.CHSAssetNo} added.`) } catch (err) { setError(err.message || String(err)) } finally { setBusy(false) }
  }
  const input = (k) => {
    if (k === 'Returned') return <select value={f[k]} onChange={set(k)}><option value="">—</option><option>Yes</option><option>No</option></select>
    if (k === 'Notes') return <AutoText rows={2} value={f[k]} onChange={set(k)} />
    return <input className="input" type={DATES.has(k) ? 'date' : NUMBERS.has(k) ? 'number' : 'text'} step={NUMBERS.has(k) ? '0.01' : undefined} value={f[k]} onChange={set(k)} required={k === 'CHSAssetNo'} autoFocus={k === 'CHSAssetNo' && !item}
      list={k === 'Model' ? 'eq-models' : k === 'Description' ? 'eq-descs' : undefined} />
  }
  // The models and descriptions already in use, offered as typed (old: _populateModelDescLists), so spellings stay the same.
  const known = (k) => [...new Set((s.equipment || []).map((e) => e?.[k]).filter(Boolean))].sort()
  return (
    <Dialog title={item ? `Edit ${item.CHSAssetNo}` : 'Add equipment'} onClose={onClose} width={760}>
      <form className="eq-form" onSubmit={save}>
        <datalist id="eq-models">{known('Model').map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="eq-descs">{known('Description').map((v) => <option key={v} value={v} />)}</datalist>
        {GROUPS.map(([title, keys]) => (
          <fieldset key={title} className="eq-fieldset">
            <legend className="eq-section-title">{title}</legend>
            <div className="eq-fields-grid">
              {keys.flatMap((k) => [
                <label key={k} className={`field${k === 'Notes' || k === 'Description' ? ' eq-wide' : ''}`}><span className="field-label">{LABEL[k] || k}{k === 'CHSAssetNo' ? ' *' : ''}</span>{scan.box(0, k, input(k))}</label>,
                scan.panel(0, k),
              ])}
            </div>
          </fieldset>
        ))}
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : item ? 'Save' : 'Add it'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * Something only a hub admin may do (step 5A: in place of the old tracker's
 * admin password, adminPrompt). An admin confirms; anyone else is told who can.
 * The Firestore rules refuse it for anyone else too.
 */
export function AdminDialog({ s, title, message, confirmLabel, danger = false, children, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function go(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await onConfirm() } catch (err) { setError(err.message || String(err)) } finally { setBusy(false) }
  }
  if (!s.isAdmin) {
    return (
      <Dialog title={title} onClose={onClose} width={440}>
        <p className="confirm-text">Only a hub admin can do this. Ask one of the admins (Settings, People and access, lists them).</p>
        <div className="dialog-actions"><Button onClick={onClose}>OK</Button></div>
      </Dialog>
    )
  }
  return (
    <Dialog title={title} onClose={onClose} width={480}>
      <form className="eq-form" onSubmit={go}>
        {message && <p className="confirm-text">{message}</p>}
        {children}
        {error && <Alert tone="critical" title="Not done">{error}</Alert>}
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy} autoFocus>{busy ? 'Working…' : confirmLabel}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * Retire an item (old: the retire modal): why, the date (today unless changed)
 * and, for a sale, who bought it and the invoice number, all needed (18 Dec
 * 2026, model.js retireProblem), and any notes.
 */
export function RetireDialog({ s, item, onClose, onDone }) {
  const today = s.today || nzDate()
  const [f, setF] = useState({ reason: '', date: today, soldTo: '', invoice: '', notes: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const sale = isSale(f.reason)
  return (
    <AdminDialog s={s} title={`Retire ${item.CHSAssetNo}${item.Model ? ' · ' + item.Model : ''}`} confirmLabel="Retire it" onClose={onClose}
      message="It moves to Sold / Retired, off the equipment list. It can be brought back from there."
      onConfirm={async () => {
        const problem = retireProblem(f, { today })
        if (problem) throw new Error(problem)
        await s.retireItem(item.id, f)
        onDone(`${item.CHSAssetNo} moved to Sold / Retired.`)
      }}>
      <label className="field"><span className="field-label">Why</span>
        <select value={f.reason} onChange={set('reason')} required><option value="">Choose…</option>{RETIRE_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
      </label>
      <div className="eq-form-row">
        <label className="field"><span className="field-label">{sale ? 'Date sold' : 'Date retired'}</span>
          <input className="input" type="date" value={f.date} max={today} onChange={set('date')} required /></label>
        {sale && <label className="field"><span className="field-label">Invoice no.</span>
          <input className="input" value={f.invoice} onChange={set('invoice')} required autoComplete="off" placeholder="As on the invoice" /></label>}
      </div>
      {sale && <label className="field"><span className="field-label">Sold to</span>
        <input className="input" value={f.soldTo} onChange={set('soldTo')} required placeholder="The customer" /></label>}
      <label className="field"><span className="field-label">Notes</span><AutoText rows={2} value={f.notes} onChange={set('notes')} /></label>
    </AdminDialog>
  )
}
