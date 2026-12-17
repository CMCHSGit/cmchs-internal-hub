/* A uMec export on disk: one folder per patient (a USB export nests it as
   PAT/<id>/<id>/; Mindray's PC viewer keeps DATA/PAT/<id>/), holding "module",
   "info", "infoDesp" and the data files. This finds those folders in whatever
   was chosen or dropped, and reads one patient on request.

   Items are `{ file?, bytes?, path }`; `read(item, start?, end?)` gives its bytes (a File slice in the
   browser, a Buffer in the tests). Nothing is read until it is needed, and nothing leaves this tab. */
import { isMindray, i32, u32, looksLikeTime } from './bin.js'
import { parseDesp } from './desp.js'
import { parseModules } from './modules.js'
import { trendColumns, parseTrend, combineTrends, TREND_FILES } from './trend.js'
import { parseEvents } from './events.js'
import { parseNibp, parseInfo } from './records.js'

const dirOf = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
const baseOf = (p) => p.split('/').pop()

/** Patient folders in a list of items: `[{ id, dir, folder, files: Map(lower-case name → item) }]`. */
export function findPatients(items) {
  const by = new Map()
  for (const it of items) {
    const p = it.path.replace(/\\/g, '/')
    const d = dirOf(p)
    if (!by.has(d)) by.set(d, new Map())
    by.get(d).set(baseOf(p).toLowerCase(), it)
  }
  const out = []
  for (const [dir, files] of [...by].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))) {
    if (files.has('module') && files.has('info') && files.has('infodesp')) out.push({ id: out.length, dir, folder: baseOf(dir) || dir || 'Export', files })
  }
  return out
}

const sizeOf = (it) => it.file ? it.file.size : it.bytes.length

/** When the export's files were written (the info file's date on this computer), for "Export date". */
export const exportedAt = (p) => p.files.get('info')?.file?.lastModified ?? null

/** The admit time the monitor keeps in the alarm and arrhythmia files' headers (seconds at 0x20), or null. */
async function admitTime(p, read) {
  for (const name of ['alarm', 'arr']) {
    const it = p.files.get(name)
    if (!it || sizeOf(it) < 0x24) continue
    const h = await read(it, 0, 0x24)
    if (!isMindray(h)) continue
    const t = u32(h, 0x20)
    if (looksLikeTime(t)) return t * 1000
  }
  return null
}

/** The patient list's line: name, medical ID, weight, the time the data spans, admit and export dates, from small reads only. */
export async function summarisePatient(p, read) {
  const out = { name: '', medicalId: '', weight: null, from: null, to: null, admit: null, exported: exportedAt(p), error: '' }
  try {
    const info = parseInfo(await read(p.files.get('info')), parseDesp(await read(p.files.get('infodesp'))))
    out.name = info?.name || ''; out.medicalId = info?.medicalId || ''; out.weight = info?.weight ?? null
  } catch (e) { out.error = 'Patient details could not be read' }
  out.admit = await admitTime(p, read).catch(() => null)
  for (const [name] of TREND_FILES) {
    const it = p.files.get(name.toLowerCase())
    if (!it || sizeOf(it) < 36) continue
    const head = await read(it, 0, 36)
    if (!isMindray(head)) continue
    const rs = i32(head, 0x10), n = Math.floor((sizeOf(it) - 36) / rs)
    if (!(rs > 0) || n < 1) continue
    const first = u32(await read(it, 36 + 4, 36 + 8), 0)
    const last = u32(await read(it, 36 + (n - 1) * rs + 4, 36 + (n - 1) * rs + 8), 0)
    if (looksLikeTime(first)) out.from = Math.min(out.from ?? Infinity, first * 1000)
    if (looksLikeTime(last)) out.to = Math.max(out.to ?? -Infinity, last * 1000)
  }
  return out
}

/** Whether a slot file holds anything past its header and index (an empty one ends at its first slot). */
async function slotFileHasData(it, read) {
  if (!it || sizeOf(it) < 0x20) return 0
  const head = await read(it, 0, 0x20)
  if (!isMindray(head)) return 0
  const start = i32(head, 0x18)
  return sizeOf(it) > start + 4 ? sizeOf(it) - start : 0
}

/** Everything about one patient. Throws only when the export can't be read at all. */
export async function openPatient(p, read, onStep = () => {}) {
  const get = async (name) => { const it = p.files.get(name.toLowerCase()); return it ? read(it) : null }
  const desp = async (name) => { const b = await get(name); try { return b ? parseDesp(b) : null } catch { return null } }
  onStep('Reading the patient’s details…')
  const infoDesp = await desp('infoDesp')
  const info = infoDesp ? parseInfo(await get('info'), infoDesp) : null
  const mods = parseModules(await get('module'))
  const columns = trendColumns(mods)

  onStep('Reading the trends…')
  const trends = [], trendErrors = []
  for (const [name, interval] of TREND_FILES) {
    const b = await get(name)
    if (!b || b.length <= 36) continue
    try { const t = parseTrend(b, columns); if (t && t.times.length) trends.push({ ...t, name, interval }) } catch (e) { trendErrors.push(`${name}: ${e.message}`) }
  }

  onStep('Reading alarms and NIBP…')
  const almDesp = await desp('almdesp'), arrDesp = await desp('arrdesp'), nibpDesp = await desp('nibpDesp')
  const alarmBytes = almDesp ? await get('alarm') : null
  const arrBytes = arrDesp ? await get('arr') : null
  const alarms = alarmBytes ? parseEvents(alarmBytes, almDesp, 'alarm') : []
  const arr = arrBytes ? parseEvents(arrBytes, arrDesp, 'arr') : []
  const admitOf = (b) => { if (!b || b.length < 0x24) return null; const t = u32(b, 0x20); return looksLikeTime(t) ? t : null }
  const admit = admitOf(alarmBytes) ?? admitOf(arrBytes)
  const nibpBytes = nibpDesp ? await get('nibp') : null
  const nibpList = nibpBytes ? parseNibp(nibpBytes, nibpDesp, admit) : []
  // NIBP the trends carried, for a measurement the NIBP file no longer holds
  const fromTrend = trends.flatMap(t => t.nibp).filter(x => !nibpList.some(n => Math.abs(n.t - x.t) < 1500))
  const nibp = [...nibpList, ...dedupeByTime(fromTrend).map(x => ({ t: x.t, S: x.S, D: x.D, M: x.M, PR: null, flags: { S: x.flags[0], M: x.flags[1], D: x.flags[2], PR: 0 }, fromTrend: true }))].sort((a, b) => a.t - b.t)

  const has = {
    ecg12: await slotFileHasData(p.files.get('ecg12'), read),
    oxy: await slotFileHasData(p.files.get('oxyevent'), read),
    waves: p.files.get('wave') ? Math.max(0, sizeOf(p.files.get('wave')) - 520) : 0,
  }
  return {
    folder: p.folder, dir: p.dir, info, mods, columns, exported: exportedAt(p),
    trends, combined: combineTrends(trends), trendErrors,
    alarms, arr, nibp, admit: admit ? admit * 1000 : null,
    bytes: { alarm: alarmBytes, arr: arrBytes }, has,
  }
}

function dedupeByTime(list) {
  const seen = new Set()
  return list.filter(x => (seen.has(x.t) ? false : seen.add(x.t)))
}
