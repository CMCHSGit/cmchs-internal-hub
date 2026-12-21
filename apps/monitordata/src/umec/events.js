/* Alarms ("alarm" + "almdesp") and arrhythmia events ("arr" + "arrdesp").

   Both are slot files: header count of index rows at 0x08, slot size at 0x0C,
   first slot at 0x18 (older versions also keep the patient's admit time at 0x20).
   A slot is: a sequence number (4 bytes), the record (its descriptor gives the
   fields), a snapshot of every reading at that moment, and about 16 seconds of
   waveforms around it. The file is a ring that is reused, so a slot can still
   hold an event from an earlier patient: those are older than the admit time
   and are left out.

   Snapshot: -3, three lengths (the third is the block size after its 16-byte
   header), then rows of [-1, module slot] or [parameter index, 32-bit value,
   status byte], ended by -2.
   Waveforms: -2, length, then one channel after another: module slot, wave
   index, a 12-byte label ("II", "Pleth", "Resp"), samples a second, settings
   whose size depends on the software version, the sample bytes (16-bit), then
   16-bit samples padded with 0x5555 (0xCDCD in newer software). */
import { i16, i32, u16, u32, looksLikeTime, text } from './bin.js'
import { readRecord } from './desp.js'
import { PARAMS, paramFor, digitsFor } from './labels.js'

const PAD = new Set([0x5555, 0xcdcd]) // unused sample space: 0x5555 in older software, 0xCDCD in newer

/* Priority, as Mindray's viewer names it. A parameter alarm keeps it in field 2 (3 = MED); an arrhythmia event's
   field 2 is always 3, and its priority is field 133 (6 = HIGH: ASYSTOLE, 17-Dec-2026; 7 = HIGH: VFIB/VTAC,
   21-Dec-2026). Only values seen on Mindray's screen are named; any other prints as its number. */
const LEVELS = { alarm: { 3: 'MED' }, arr: { 6: 'HIGH', 7: 'HIGH' } }
/** HIGH / MED / LOW for an event, or '' when its number has not been matched yet. */
export const priorityOf = (e) => (e && LEVELS[e.kind]?.[e.level]) || ''
/** The priority's name, or "Level n" for one not matched yet. `e` is an event (or, as before, a parameter alarm's number). */
export function levelName(e) {
  const ev = typeof e === 'object' && e ? e : { kind: 'alarm', level: e }
  return priorityOf(ev) || (ev.level == null ? '' : `Level ${ev.level}`)
}

/** Arrhythmia names matched against Mindray's Alarm Review (1 = ASYSTOLE, 17-Dec-2026; 2 = VFIB/VTAC, 21-Dec-2026); others show their code. */
export const ARR_NAMES = { 1: 'ASYSTOLE', 2: 'VFIB/VTAC' }

/**
 * Whether Mindray's Alarm Review lists this event. It leaves out arrhythmia events whose priority (field 133) is not
 * one of its levels: codes 22 and 23, field 133 = 3, were missing from its list for two test patients (17 and
 * 21-Dec-2026) while ASYSTOLE (6 = HIGH), VFIB/VTAC (7 = HIGH) and every parameter alarm were there.
 */
export const listedByMindray = (e) => !!e && (e.kind !== 'arr' || !!priorityOf(e))

/* An alarm's type, as Mindray's "Alarm Type Select" groups them: the module of the parameter its message starts
   with ("HR Too High" → ECG, "RR Too Low" → RESP, "NIBP-Dia Too High" → NIBP); arrhythmia events are "ARR Analysis". */
const TYPE_OF = { HR: 'ECG', PVCs: 'ECG', ST: 'ECG', RR: 'RESP', Apnea: 'RESP', SpO2: 'SpO2', PR: 'SpO2', PI: 'SpO2', NIBP: 'NIBP', T1: 'TEMP', T2: 'TEMP', TD: 'TEMP', Td: 'TEMP', CO2: 'CO2', EtCO2: 'CO2', FiCO2: 'CO2', INS: 'CO2', AwRR: 'CO2' }
export function typeOf(e) {
  if (!e) return 'Other'
  if (e.kind === 'arr') return 'ARR Analysis'
  const head = (e.text || '').split(/[\s-]/)[0]
  return TYPE_OF[head] || TYPE_OF[head.replace(/\d+$/, '')] || 'Other'
}

/**
 * A parameter alarm's limit in its parameter's own units: `{ value, digits, unit, group }`. The record keeps it in the
 * monitor's scale (a T2 low limit of 36.0 °C is 360, a test animal, 21-Dec-2026), so it is scaled as that parameter's
 * readings are; null when the parameter its message names isn't known, rather than show a number that may be ×10.
 */
export function limitOf(e, mods) {
  if (!e || e.kind !== 'alarm' || e.limit == null) return null
  const head = (e.text || '').split(/\s/)[0]
  const known = PARAMS.find(p => !p.nibp && (p.label === head || p.key === head))
  if (!known) return null
  for (const m of mods || []) {
    if (m.type !== known.type) continue
    const prm = m.params.find(q => q.id === known.id)
    if (prm?.scale > 0) return { value: e.limit / prm.scale, digits: digitsFor(prm.scale), unit: known.unit, group: known.group }
  }
  return null
}

function slots(b, desp) {
  const size = i32(b, 0x0c), start = i32(b, 0x18)
  const admit = u32(b, 0x20)
  if (!(size > desp.length && start >= 512)) return { list: [], admit: null }
  const list = []
  for (let s = start; s + 4 + desp.length <= b.length && list.length < 5000; s += size) list.push(s)
  return { list, size, admit: looksLikeTime(admit) ? admit : null }
}

/**
 * Every event in an alarm or arrhythmia file, oldest first:
 * `{ kind, seq, t (ms), text, code, level, limit, direction, nibp: [S, M, D], nibpFlags, slot (byte offset) }`.
 */
export function parseEvents(b, desp, kind) {
  if (!b || b.length < 0x200) return []
  const { list, admit } = slots(b, desp)
  const out = [], seen = new Set()
  for (const s of list) {
    const seq = i32(b, s)
    if (seq <= 0) continue
    const r = readRecord(b, s + 4, desp)
    const t = r.unsigned(1)
    if (!looksLikeTime(t) || (admit && t < admit - 60)) continue
    const key = seq + ':' + t
    if (seen.has(key)) continue
    seen.add(key)
    const nibp = [19, 20, 21].map(id => { const v = r.num(id); return v == null || v === -100 || v === -1000 ? null : v })
    out.push({
      kind, seq, t: t * 1000,
      text: kind === 'alarm' ? r.text(16) : '',
      code: kind === 'arr' ? r.num(60) : r.num(15),
      level: kind === 'arr' && r.has(133) ? r.num(133) : r.num(2),
      limit: kind === 'alarm' ? r.num(94) : null,
      direction: kind === 'alarm' ? ({ 1: 'high', 2: 'low' })[r.num(96)] || '' : '',
      nibp, nibpFlags: [22, 23, 24].map(id => r.num(id) || 0),
      slot: s, recordEnd: s + 4 + desp.length,
    })
  }
  return out.sort((a, b2) => a.t - b2.t || a.seq - b2.seq)
}

/** The readings at the moment of an event: `[{ key, label, value, unit, flag }]`, named ones only, in module order. */
export function eventSnapshot(b, ev, mods) {
  let o = ev.recordEnd
  if (o + 16 > b.length || i32(b, o) !== -3) return { values: [], end: null }
  const blockSize = i32(b, o + 12)
  const end = o + 16 + blockSize
  o += 16
  const values = []
  let mod = null
  const posOf = (m, i) => m.params.findIndex(p => p.i === i)
  while (o + 8 <= end && o + 8 <= b.length) {
    const v = i32(b, o)
    if (v === -2) break
    if (v === -1) { const slot = i32(b, o + 4); mod = mods.find(m => m.slot === slot && m.inst === 0) || null; o += 8; continue }
    const value = i32(b, o + 4), flag = b[o + 8]
    o += 9
    if (!mod) continue
    const pos = posOf(mod, v)
    if (pos < 0) continue
    const param = mod.params[pos]
    const known = paramFor(mod.type, param.id, pos)
    if (!known || known.nibp) continue
    if (value === param.init || value === -100 || value === -1000 || value === -32768) continue
    values.push({ key: known.key, label: known.label, unit: known.unit, group: known.group, value: value / param.scale, digits: digitsFor(param.scale), flag, inferred: !!known.inferred })
  }
  return { values, end: end <= b.length ? end : null }
}

/** The waveform clip saved with an event: `[{ label, rate, samples: Int16Array, start (s, from the event) }]`. */
export function eventWaves(b, ev, snapEnd) {
  const o = snapEnd
  if (o == null || o + 8 > b.length || i32(b, o) !== -2) return []
  const len = i32(b, o + 4)
  const end = Math.min(b.length, o + 8 + len)
  const out = []
  // channel size: the most channels (up to 8) the block divides into evenly, each starting with a small slot
  // number, a small wave index and a label that begins with a letter
  const plausible = (h) => h + 21 <= b.length && i32(b, h) >= 0 && i32(b, h) < 256 && i32(b, h + 4) >= 0 && i32(b, h + 4) < 64 && /[A-Za-z]/.test(String.fromCharCode(b[h + 8]))
  let size = 0
  for (let n = 8; n >= 1 && !size; n--) {
    if ((len - 4) % n) continue
    const c = (len - 4) / n
    if (c < 64) continue
    let ok = true
    for (let k = 0; k < n && ok; k++) ok = plausible(o + 8 + k * c)
    if (ok) size = c
  }
  if (!size) return []
  for (let h = o + 8; h + size <= end && h + 24 <= b.length; h += size) {
    const label = text(b, h + 8, 12)
    const rate = u16(b, h + 22)
    // the sample bytes sit in the 16-bit field just before the samples; find where that holds
    let first = -1
    for (let hdr = 16; hdr <= 96; hdr += 2) {
      const at = h + 8 + hdr
      if (at > b.length) break
      if (u16(b, at - 2) === size - 8 - hdr) { first = at; break }
    }
    if (first < 0 || !(rate > 0 && rate <= 2048)) continue
    let n = Math.floor((h + size - first) / 2)
    while (n > 0 && PAD.has(u16(b, first + (n - 1) * 2))) n--
    const samples = new Int16Array(n)
    for (let k = 0; k < n; k++) samples[k] = i16(b, first + k * 2)
    out.push({ label: label || 'Wave', rate, samples, start: -(n / rate) / 2 })
  }
  return out
}
