/* The patient's details as Mindray's "Patient Mgt." tab has them, every field editable, and what else a person
   changes (alarms renamed or deleted, a patient taken off the list). Edits are kept only where the person saves
   them: a small file, edited-details.json, in the patient's folder next to the monitor's export, read back when
   the folder is opened again. The export itself is never changed, and nothing is sent anywhere: the file is
   written on the person's own computer (save.js). Plain functions, tested in tests/patient.test.mjs. */

export const DETAILS_FILE = 'edited-details.json'
const FORMAT = 'umec12-edited-details'
const VERSION = 1

/** Mindray's Office list on Patient Mgt. (17-Dec-2026); anything else can be typed. */
export const OFFICES = ['ICU', 'CCU', 'SICU', 'BICU', 'NICU', 'RICU', 'PICU', 'PAICU']

/**
 * The fields, in Mindray's order. `kind`: text, combo (a list or typed), select, date (yyyy-mm-dd), number (metric:
 * height cm, weight kg; shown in the units chosen in Setup), area. Values are kept as text, as typed.
 */
export const FIELDS = [
  { key: 'office', label: 'Office', kind: 'combo', options: OFFICES },
  { key: 'bed', label: 'Bed no.', kind: 'text' },
  { key: 'medicalId', label: 'Medical ID', kind: 'text' },
  { key: 'name', label: 'Name', kind: 'text' },
  { key: 'gender', label: 'Gender', kind: 'select', options: [['male', 'Male'], ['female', 'Female']] },
  { key: 'type', label: 'Patient type', kind: 'select', options: [['ADU', 'Adult (ADU)', 'Human'], ['PED', 'Paediatric (PED)', 'Human'], ['NEO', 'Neonate (NEO)', 'Human'], ['CANINE', 'Canine', 'Vet'], ['FELINE', 'Feline', 'Vet'], ['OTHER', 'Other animal', 'Vet']] },
  { key: 'birthday', label: 'Birthday', kind: 'date' },
  { key: 'admitDate', label: 'Admit date', kind: 'date' },
  { key: 'pace', label: 'Paced', kind: 'select', options: [['off', 'Off'], ['on', 'On']] },
  { key: 'address', label: 'Address', kind: 'text' },
  { key: 'postcode', label: 'Postcode', kind: 'text' },
  { key: 'tel', label: 'Phone', kind: 'text' },
  { key: 'height', label: 'Height', kind: 'number', unit: 'height' },
  { key: 'weight', label: 'Weight', kind: 'number', unit: 'weight' },
  { key: 'blood', label: 'Blood type', kind: 'select', options: [['A', 'A'], ['B', 'B'], ['O', 'O'], ['AB', 'AB'], ['NA', 'NA']] },
  { key: 'doctor', label: 'Doctor name', kind: 'combo' },
  { key: 'comment', label: 'Comment', kind: 'area' },
]
const KEYS = new Set(FIELDS.map(f => f.key))
const MAX_LEN = { comment: 4000, address: 400 }

/**
 * The patient type the export's number stands for. A vet uMEC12 stores its categories in the same field, with the same
 * numbers, as a human one (Canine as ADU's 0, Feline as PED's 1: test animals, 21-Dec-2026), and nothing in the export
 * says which kind of monitor wrote it (Mindray's own software shows a dog as ADU). So Setup says which this is: `monitor`
 * 'human' or 'vet'. Numbers not matched on either yet give ''.
 */
const TYPE_CODES = { human: { 0: 'ADU', 1: 'PED' }, vet: { 0: 'CANINE', 1: 'FELINE' } }
export const typeFromCode = (code, monitor = 'human') => (code == null ? '' : TYPE_CODES[monitor === 'vet' ? 'vet' : 'human'][code] || '')

/**
 * What the monitor's export already says, as the form's starting values: only fields matched to PDMR's Patient Mgt.
 * (records.js parseInfo). PDMR leaves the rest blank for these exports (birthday, admit date…), and so does this.
 * `monitor`: Setup's 'human' or 'vet', for the patient type.
 */
export function fromExport(info, monitor = 'human') {
  const num = (v) => (v != null ? v.toFixed(1) : '')
  return {
    name: info?.name || '',
    medicalId: info?.medicalId || '',
    gender: info?.gender || '',
    type: info?.typeCode !== undefined ? typeFromCode(info.typeCode, monitor) : info?.type || '',
    pace: info?.pace || '',
    height: num(info?.height),
    weight: num(info?.weight),
  }
}

/** Every field: the export's value, then the person's edits over it. */
export function mergeDetails(exported, edits) {
  const out = {}
  for (const f of FIELDS) out[f.key] = edits && Object.prototype.hasOwnProperty.call(edits, f.key) ? edits[f.key] : (exported[f.key] ?? '')
  return out
}

/** Only the fields that differ from the export (so the file holds what the person changed, not a copy of the export). */
export function diffDetails(exported, merged) {
  const out = {}
  for (const f of FIELDS) {
    const v = merged[f.key] ?? ''
    if (v !== (exported[f.key] ?? '')) out[f.key] = v
  }
  return out
}

/** The vet monitor's patient categories (the uMEC12 Vet: Canine, Feline, Other); the rest are human. */
export const isVetType = (type) => type === 'CANINE' || type === 'FELINE' || type === 'OTHER'
/** Meeh's constant K for the vet formula, by category; Other has no single one. */
const MEEH_K = { CANINE: 10.1, FELINE: 10.0 }

/**
 * Body surface area in m², to six places as PDMR shows it. Read-only; '' until the figures it needs are given.
 * - Human (or type not set): DuBois and DuBois, 0.007184 × W^0.425 × H^0.725 from weight (kg) and height (cm), as PDMR
 *   (170 cm, 70 kg: 1.809708 on its screen, 21-Dec-2026). PDMR uses this for animals too (it has no vet categories).
 * - Canine and Feline: Meeh's formula from weight alone, K × W^(2/3) ÷ 100 (W in kg), K = 10.1 dog, 10.0 cat.
 * - Other animal: '' (no one formula fits every species).
 */
export function bsa(heightCm, weightKg, type = '') {
  const h = parseFloat(heightCm), w = parseFloat(weightKg)
  if (isVetType(type)) return MEEH_K[type] && w > 0 ? (MEEH_K[type] * Math.pow(w, 2 / 3) / 100).toFixed(6) : ''
  if (!(h > 0 && w > 0)) return ''
  return (0.007184 * Math.pow(w, 0.425) * Math.pow(h, 0.725)).toFixed(6)
}
/** How BSA was worked out for this patient type, for the field's tooltip and printouts. */
export function bsaMethod(type = '') {
  if (type === 'OTHER') return 'Not worked out for other animals: no one formula fits every species'
  if (isVetType(type)) return `Worked out from weight (Meeh formula, K = ${MEEH_K[type]} for ${type === 'CANINE' ? 'dogs' : 'cats'})`
  return 'Worked out from height and weight (DuBois formula, as on Mindray’s screen)'
}

/** The name, medical ID or folder: how a patient is called on screen, in file names and printouts. */
export const whoOf = (d, folder) => (d.name || '').trim() || (d.medicalId || '').trim() || `Patient ${folder}`

/** A saved-at stamp (yyyy-mm-ddThh:mm:ss, the PC's clock) as dd-Mmm-yyyy hh:mm, or ''. */
export const fmtStamp = (s) => { const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/.exec(s || ''); return m ? `${fmtDay(m[1])} ${m[2]}` : '' }

/** A date field (yyyy-mm-dd) as dd-Mmm-yyyy, or ''. */
export function fmtDay(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || '')
  if (!m) return ''
  return `${m[3]}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1]}-${m[1]}`
}

/** How a field's value reads (select labels, dates in dd-Mmm-yyyy). */
export function showValue(f, v) {
  if (!v) return ''
  if (f.kind === 'select') return (f.options.find(([k]) => k === v) || [v, v])[1]
  if (f.kind === 'date') return fmtDay(v)
  return String(v)
}

/** An empty set of edits: no details changed, no alarm renamed or deleted, still on the list. */
export const emptyEdits = () => ({ details: {}, hidden: [], names: {}, gone: false })

export const sameEdits = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b))
const norm = (e) => ({ details: sortObj(e?.details || {}), hidden: [...(e?.hidden || [])].sort(), names: sortObj(e?.names || {}), gone: !!e?.gone })
const sortObj = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)))

/** The details file's text. `about`: which export it belongs to ({ folder, name, medicalId } as the monitor wrote them). */
export function detailsFileText(edits, about, savedAt = new Date()) {
  const e = norm(edits)
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    note: 'Patient details edited in uMEC12 Patient Data, kept beside the monitor’s export. The export itself is unchanged.',
    export: { folder: about.folder || '', name: about.name || '', medicalId: about.medicalId || '' },
    saved: localStamp(savedAt),
    details: e.details,
    alarms: { deleted: e.hidden, names: e.names },
    removedFromList: e.gone,
  }, null, 2) + '\n'
}

/** The PC's local time as yyyy-mm-ddThh:mm:ss (what "Saved" shows; not the monitor's clock). */
function localStamp(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/**
 * Reads a details file. Returns `{ edits, about, saved }`; throws an Error with a plain message if the file is not
 * one of ours. Unknown fields are dropped and every value is cut to a sensible length, so a damaged or hand-edited
 * file can't put anything odd on the page.
 */
export function readDetailsFile(text) {
  let j
  try { j = JSON.parse(String(text).replace(/^﻿/, '')) } catch { throw new Error('That file is not a saved details file (it could not be read).') }
  if (!j || j.format !== FORMAT) throw new Error('That file is not a saved details file from this page.')
  if (!(j.version >= 1)) throw new Error('That details file could not be read.')
  if (j.version > VERSION) throw new Error('That details file was saved by a newer version of this page. Reload the page and try again.')
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
  const details = {}
  for (const [k, v] of Object.entries(j.details || {})) if (KEYS.has(k) && typeof v === 'string') details[k] = str(v, MAX_LEN[k] || 200)
  const hidden = Array.isArray(j.alarms?.deleted) ? j.alarms.deleted.filter(s => typeof s === 'string').slice(0, 10000).map(s => s.slice(0, 80)) : []
  const names = {}
  for (const [k, v] of Object.entries(j.alarms?.names || {}).slice(0, 10000)) if (typeof v === 'string' && v.trim()) names[k.slice(0, 80)] = str(v, 120)
  const about = { folder: str(j.export?.folder, 200), name: str(j.export?.name, 200), medicalId: str(j.export?.medicalId, 200) }
  return { edits: { details, hidden, names, gone: !!j.removedFromList }, about, saved: str(j.saved, 40) }
}

/** Whether a details file was saved for this export: the folder or the medical ID must match (the folder can be renamed).
 * Monitors start their folder numbers again, so another patient's export can be copied over an older one with the same
 * number, leaving the older one's details file in it: a different medical ID, or name, means it isn't theirs. */
export function belongsTo(about, exportAbout) {
  if (!about.folder && !about.medicalId) return true
  const differ = (k) => !!about[k] && !!exportAbout[k] && about[k] !== exportAbout[k]
  if (differ('medicalId') || (differ('name') && !(about.medicalId && about.medicalId === exportAbout.medicalId))) return false
  return (!!about.folder && about.folder === exportAbout.folder) || (!!about.medicalId && about.medicalId === exportAbout.medicalId)
}

/**
 * Whether a patient matches the All patients search, as Mindray's: text fields match anywhere, ignoring case and
 * spaces; a date range with only a start finds that day and after, only an end that day and before, both the same day
 * that day. `row`: { name, medicalId, office, doctor, comment, exported (ms, UTC getters), admit (yyyy-mm-dd) }.
 */
export function matchesSearch(row, q) {
  const has = (v, s) => !s || squash(v).includes(squash(s))
  if (!has(row.name, q.name) || !has(row.medicalId, q.medicalId) || !has(row.office, q.office) || !has(row.doctor, q.doctor) || !has(row.comment, q.comment)) return false
  if ((q.exportFrom || q.exportTo) && !inDays(dayOfMonitor(row.exported), q.exportFrom, q.exportTo)) return false
  if ((q.admitFrom || q.admitTo) && !inDays(row.admit || '', q.admitFrom, q.admitTo)) return false
  return true
}
const squash = (s) => String(s || '').toLowerCase().replace(/\s+/g, '')
const inDays = (day, from, to) => !!day && (!from || day >= from) && (!to || day <= to)
/** A monitor-clock or export time (ms, UTC getters) as yyyy-mm-dd, '' for none. */
export const dayOfMonitor = (ms) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
