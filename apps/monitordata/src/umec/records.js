/* NIBP measurements ("nibp" + "nibpDesp") and the patient's details ("info" +
   "infoDesp"), each read through its own descriptor. */
import { i32, looksLikeTime } from './bin.js'
import { readRecord } from './desp.js'

/**
 * NIBP list, oldest first: `{ t (ms), S, D, M, PR, flags: { S, D, M, PR } }`; a flag of 1 or more means
 * the value was alarming (Mindray's viewer shows it red). Slot size at 0x10, first slot at 0x1C.
 */
export function parseNibp(b, desp, since = null) {
  if (!b || b.length < 0x200) return []
  const size = i32(b, 0x10), start = i32(b, 0x1c)
  if (!(size > desp.length && start >= 512)) return []
  const out = [], seen = new Set()
  for (let s = start; s + 4 + desp.length <= b.length && out.length < 5000; s += size) {
    if (i32(b, s) <= 0) continue
    const r = readRecord(b, s + 4, desp)
    const t = r.unsigned(1)
    if (!looksLikeTime(t) || (since && t < since - 60) || seen.has(t)) continue
    seen.add(t)
    const v = (k) => { const x = r.num(80, k); return x == null || x === -100 || x === -1000 || x < 0 ? null : x }
    const f = (k) => r.num(81, k) || 0
    out.push({ t: t * 1000, S: v(0), D: v(1), M: v(2), PR: v(3), flags: { S: f(0), D: f(1), M: f(2), PR: f(3) } })
  }
  return out.sort((a, b2) => a.t - b2.t)
}

/**
 * Fields whose meaning is confirmed against Mindray's viewer (PDMR's Patient Mgt. tab, test patients, 17 and
 * 21-Dec-2026): 28 gender (1 = MALE), 29 height (cm) and 31 weight (kg) as 32-bit floats, 35 + 36 the name (PDMR runs
 * them together with no space), 37 medical ID, 43 export date (a Windows date, little-endian, at the start of the
 * field; empty in an export straight from the monitor, so PDMR shows it blank), 49 patient type (0 = ADU, 1 = PED).
 */
const NAMED = { 28: 'Gender', 29: 'Height', 31: 'Weight', 35: 'Last name', 36: 'First name', 37: 'Medical ID', 43: 'Export date', 49: 'Patient type' }
/** Values seen on PDMR's screen. Mindray's other values (FEMALE, NEO) are not confirmed yet, so they stay blank. */
const GENDERS = { 1: 'male' }
const TYPES = { 0: 'ADU', 1: 'PED' }

const bodyFloat = (v, max) => (v != null && v > 0 && v < max ? Math.round(v * 10) / 10 : null)

/** A Windows (OLE) date, days since 30-Dec-1899, as ms read with UTC getters (no time zone, as PDMR shows it); null if not a sensible date. */
export function oleDate(days) {
  if (days == null || !Number.isFinite(days) || days < 32874 || days > 73051) return null // 1990 to 2100
  return Date.UTC(1899, 11, 30) + Math.round(days * 86400000)
}

/**
 * The patient's details: `{ lastName, firstName, medicalId, name, weight (kg), height (cm), gender ('male' | ''),
 * type ('ADU' | 'PED' | ''), exported (ms) | null, other: [{ id, value }] }`. `other` lists the filled-in fields not
 * yet matched to a name on Mindray's screen, by number, so nothing is hidden or mislabelled.
 */
export function parseInfo(b, desp) {
  if (!b || b.length < 512 + 8) return null
  const r = readRecord(b, 512, desp)
  const lastName = r.text(35), firstName = r.text(36), medicalId = r.text(37)
  const other = []
  for (const f of desp.fields) {
    if (NAMED[f.id] || f.size === 12 || f.size === 17 || f.size === 6) continue // dates not yet decoded, and the monitor's own network ids
    if (f.size > 4) {
      const v = r.text(f.id, f.idx)
      if (v && /^[\x20-\x7e -￿]+$/.test(v) && !/[�]/.test(v)) other.push({ id: f.id, value: v })
    }
  }
  return {
    lastName, firstName, medicalId,
    name: lastName + firstName,
    weight: bodyFloat(r.float(31), 1000),
    height: bodyFloat(r.float(29), 300),
    gender: GENDERS[r.num(28)] || '',
    type: r.has(49) ? TYPES[r.num(49)] || '' : '',
    exported: oleDate(r.doubleLE(43)),
    other,
  }
}
