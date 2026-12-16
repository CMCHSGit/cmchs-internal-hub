/* Saved reports: every PDF, results file and Ansur record the bench has saved on this laptop, sorted by customer or by
   day, to download together (one zip) or attach together to a Simpro job. Plus the outbox of files waiting to go. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button } from '../../../shared/ui/index.jsx'
import { belongs, jobNumber } from './orders.js'
import { logActivity } from '../../../shared/activity.js'
import JobPicker from './JobPicker.jsx'
import { JOB_STAGES, getJob, listStatusCodes, updateJob } from './simpro-api.js'
import { clearableIds, storageSummary, withStatus } from './bench-status.js'
import { NO_CUSTOMER, PERIODS, UPLOAD_EXTS, categorise, closesJob, unfiledOnJob, customersIn, describeFile, filterGroups, groupReports, modelOf, modelTotals, nzDay, pickFiles, sharedGroups, startedOf, statusByStart, withOnJob } from './reports.js'
import { customersToFile, filesByPo, folderForCustomer, folderKey, idbFolders, jobDirectory, jobFolderName, testsMissingPo, writeReports } from './reportFolders.js'
import { makeZip } from './zip.js'
import { startJobFor } from './jobDraft.js'
import { bookletsPdf, mergePdfs, printPdf } from './print.js'

/** Downloaded PDFs go in a folder of their own (inside the folder chosen, or in the zip); the Ansur records stay beside it. */
export const PDF_FOLDER = 'PDF reports'
const isPdf = (f) => f.ext === 'pdf' || /\.pdf$/i.test(f.name)
/* The folder chosen for saving is remembered (a small store of its own), so the next Save goes straight to it: the browser's folder window
   can take a long time to open (a synced OneDrive folder in particular), and it is only needed the first time or to change folder. */
const FOLDER_DB = 'chs-bench-folder'
function folderIdb(mode, fn) {
  return new Promise((resolve, reject) => {
    const o = indexedDB.open(FOLDER_DB, 1)
    o.onupgradeneeded = () => o.result.createObjectStore('kv')
    o.onerror = () => reject(o.error)
    o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => { db.close(); resolve(r.result) }; tx.onerror = () => { db.close(); reject(tx.error) } }
  })
}
const getFolder = () => folderIdb('readonly', (st) => st.get('saveDir')).catch(() => null)
const putFolder = (h) => folderIdb('readwrite', (st) => st.put(h, 'saveDir')).catch(() => {})
/** The remembered folder if the browser still lets us write to it (a quick prompt at most), else the folder window, once. */
async function chooseFolder(change) {
  let h = change ? null : await getFolder()
  if (h) {
    let p = 'denied'
    try { p = await h.queryPermission({ mode: 'readwrite' }); if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' }) } catch { p = 'denied' }
    if (p !== 'granted') h = null
  }
  if (!h) { h = await window.showDirectoryPicker({ id: 'chs-test-bench-save', mode: 'readwrite', startIn: 'documents' }); putFolder(h) }
  return h
}
/* Tests other engineers shared that this person has cleared from their list: hidden here only, on this laptop (the shared test stays for everyone,
   under Previous tests and in Orders). Removing a test from here also hides its shared copy, or it would simply come back. */
const HIDDEN_KEY = 'chsBench.hiddenShared'
const getHidden = () => { try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]')) } catch { return new Set() } }
const putHidden = (set) => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...set].slice(-3000))) } catch { /* private mode: they come back next time */ } }
const KINDS = [['pdf', 'Reports (PDF)'], ['json', 'Results files'], ['mtr', 'Ansur records']]
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')
const timeOf = (g) => new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Pacific/Auckland' }).format(new Date(g.testedAt || g.savedAt))

/** Is this file already in the folder with exactly these bytes? */
async function sameFile(dir, f) {
  let h; try { h = await dir.getFileHandle(f.name) } catch { return false }
  const file = await h.getFile(); if (file.size !== f.buffer.byteLength) return false
  const a = new Uint8Array(await file.arrayBuffer()), b = new Uint8Array(f.buffer)
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
async function writeFile(dir, f) { const w = await (await dir.getFileHandle(f.name, { create: true })).createWritable(); await w.write(new Blob([f.buffer], { type: f.mime })); await w.close() }
function saveBlob(name, blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function Reports({ orders = [], status = {}, onClearShared, reports, fresh, sim, onJobUpdated, onJob = null, onJobFiles, outbox, online, onAttach, onAddFiles, onMarkDownloaded, modelColours, sharedTests = [], onFetchShared, sheet = null, onSyncSheet, makeMtr, makePdf, onDelete, onRemoveOutbox, onSendWaiting, onRetryFailed, user, onlySerials = [], onShowAll, startUnsent = false, startJob = null, barOnly = false, ticked = null, onStatuses, onClearTicks }) {
  const [by, setBy] = useState('customer')
  const [text, setText] = useState('')
  const [customer, setCustomer] = useState('')
  const [period, setPeriod] = useState('all')
  const [unsentOnly, setUnsentOnly] = useState(startUnsent)
  const [notDownloaded, setNotDownloaded] = useState(false)
  const [exts, setExts] = useState(['pdf', 'mtr']) // not the results file by default: Simpro won't take it, and the Ansur record says the same
  const [chosen, setChosen] = useState(() => new Set())
  const [job, setJob] = useState(startJob)
  // Updating the job as well as attaching (as the Ansur report builder does): notes added to the end of its notes, its stage and its status.
  const [notes, setNotes] = useState('')
  const [stage, setStage] = useState('')
  const [statusId, setStatusId] = useState('')
  const [statusCodes, setStatusCodes] = useState([])
  const [jobInfo, setJobInfo] = useState(null) // the job as Simpro has it now: its stage and status
  const [syncing, setSyncing] = useState(false)
  const canSimpro = !!(online && user && !sim.access)
  useEffect(() => {
    setJobInfo(null)
    if (!job || !canSimpro) return undefined
    let live = true
    getJob(sim.call, sim.companyId, job.id).then((j) => { if (live) setJobInfo(j) }).catch(() => {})
    if (onJobFiles) onJobFiles(job.id).catch(() => {})   // what the job already has (from anywhere) shows as sent
    listStatusCodes(sim.call, sim.companyId).then((c) => { if (live) setStatusCodes(c) }).catch(() => {})
    return () => { live = false }
  }, [job?.id, sim.companyId, canSimpro]) // eslint-disable-line react-hooks/exhaustive-deps
  const hasUpdate = !!(notes.trim() || stage || statusId)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null) // { done, total, label } while files are being saved
  const [note, setNote] = useState({ text: '', tone: 'info' })
  const [attachResult, setAttachResult] = useState(null)   // { tone, title, lines: [{ ok, text }] } after Attach / Update, shown under the button
  const [over, setOver] = useState(false)
  const [adding, setAdding] = useState(false)
  const [addNote, setAddNote] = useState({ text: '', tone: 'info' })
  const pick = useRef(null)
  const [folderName, setFolderName] = useState('')
  useEffect(() => { let live = true; getFolder().then((h) => { if (live && h) setFolderName(h.name) }); return () => { live = false } }, [])
  const customerFolders = useMemo(() => idbFolders(), [])

  // This laptop's own files, and the tests other engineers have finished that it has no files for yet (made when downloaded or attached).
  const [hidden, setHidden] = useState(getHidden)
  const hiddenCount = useMemo(() => sharedGroups(reports, sharedTests.filter((t) => hidden.has(t.id))).length, [reports, sharedTests, hidden])
  // Another engineer's tests are left out of the list (it shows this laptop's tests and this engineer's own, from any laptop) until they are
  // looked for: a search, the devices of an Asset Sync link, "Include other engineers' tests", or the job chosen below, whose tests are
  // listed whoever ran them, so a job can be closed and its reports attached.
  const [showOthers, setShowOthers] = useState(false)
  const me = String(user?.email || '').toLowerCase()
  const lookingFor = !!(text.trim() || onlySerials.length || showOthers)
  // "Sent to" and "Downloaded" as any laptop recorded them (status), on top of what this laptop knows.
  const allGroups = useMemo(() => withStatus(withOnJob([...groupReports(reports), ...sharedGroups(reports, sharedTests.filter((t) => !hidden.has(t.id)))], onJob), sharedTests, status).sort((a, b) => (b.testedAt || b.savedAt) - (a.testedAt || a.savedAt)), [onJob, reports, sharedTests, hidden, status])
  const isOthers = (g) => g.shared && !!g.sharedByEmail && g.sharedByEmail !== me
  const forJob = (g) => {
    if (!job) return false
    const n = jobNumber(job.id), t = { order: g.order, customer: g.rawCustomer, finished: g.finished }
    return (!!g.order && jobNumber(g.order) === n) || orders.some((o) => jobNumber(o.number) === n && belongs(o, t))
  }
  // barOnly (the bar under the bench): no list of its own, it works on the tests ticked in the bench's Previous tests table, whoever ran them.
  const groups = useMemo(() => allGroups.filter((g) => barOnly || !isOthers(g) || lookingFor || forJob(g)), [allGroups, lookingFor, job?.id, orders, me, barOnly]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ticked) setChosen(new Set(allGroups.filter((g) => ticked.has(startedOf(g))).map((g) => g.base))) }, [ticked, allGroups]) // eslint-disable-line react-hooks/exhaustive-deps
  // What the bench's table shows beside each test: sent to which job, or downloaded.
  useEffect(() => { if (onStatuses) onStatuses(statusByStart(allGroups)) }, [allGroups]) // eslint-disable-line react-hooks/exhaustive-deps
  const othersHidden = allGroups.length - groups.length
  // This engineer's own shared tests whose files are all here, downloaded and sent to Simpro: their stored record can be cleared (they can be dragged back in).
  const clearable = useMemo(() => clearableIds(sharedTests, status, me, withOnJob(groupReports(reports), onJob)), [reports, sharedTests, onJob, me, status])
  const storage = useMemo(() => storageSummary(sharedTests, status, me), [sharedTests, status, me])
  async function clearStored() {
    if (!clearable.length || !window.confirm(`Free up storage: delete the stored details of ${clearable.length} of your test${clearable.length === 1 ? '' : 's'} whose files are already downloaded and sent to Simpro?

Their files stay on this laptop and in Simpro, and orders still count them. If you ever need one again, drag its results file or Ansur record into the Test Bench or Saved reports.`)) return
    try { const n = await onClearShared(clearable); setNote({ text: `Cleared the stored details of ${n} test${n === 1 ? '' : 's'}.`, tone: 'success' }) } catch (e) { setNote({ text: e?.code === 'permission-denied' ? 'Only the engineer who ran a test (or an admin) can clear it.' : (e?.message || 'Couldn’t clear them.'), tone: 'error' }) }
  }
  const customers = useMemo(() => customersIn(groups), [groups])
  const visible = useMemo(() => filterGroups(groups, { text, unsentOnly, notDownloaded, customer, period, serials: barOnly ? null : onlySerials }), [groups, text, unsentOnly, notDownloaded, customer, period, onlySerials, barOnly])
  const sections = useMemo(() => categorise(visible, by), [visible, by])
  const totals = useMemo(() => modelTotals(visible), [visible])
  // The colour a model has on the Run a test page (its template's highlight colour, from the bench), or null.
  const tint = (model) => { const c = modelColours?.map?.[model]?.color, h = c && modelColours.hex?.[c]; return h ? { name: modelColours.map[model].template, hc: h.hc, bg: h.bg, d: h.d, b: h.b } : null }
  const files = useMemo(() => pickFiles(visible, [...chosen], exts), [visible, chosen, exts])
  // Ticked tests that have a results file but no Ansur record: the bench makes the record when they are downloaded or attached.
  const needMtr = useMemo(() => (exts.includes('mtr') ? visible.filter((g) => chosen.has(g.base) && g.files.some((f) => f.ext === 'json') && !g.files.some((f) => f.ext === 'mtr')) : []), [visible, chosen, exts])
  // Ticked tests that have no PDF: made from the results file or the Ansur record, so a download always has the PDF and the Ansur record.
  const needPdf = useMemo(() => (exts.includes('pdf') ? visible.filter((g) => chosen.has(g.base) && !g.files.some((f) => f.ext === 'pdf') && g.files.some((f) => f.ext === 'json' || f.ext === 'mtr')) : []), [visible, chosen, exts])
  // Older copies of the same test saved under another name: removed along with it.
  // Remove takes every file of the ticked tests, whatever "Include" says: that only chooses what is downloaded or attached (a test with only a results file has nothing in it by default, and could never be removed).
  const removable = useMemo(() => visible.filter((g) => chosen.has(g.base)).flatMap((g) => g.files), [visible, chosen])
  const stale = useMemo(() => visible.filter((g) => chosen.has(g.base)).flatMap((g) => g.stale || []), [visible, chosen])
  const sharedPicked = useMemo(() => visible.filter((g) => g.shared && chosen.has(g.base)), [visible, chosen])
  const count = files.length + needMtr.length + needPdf.length + sharedPicked.length * ((exts.includes('pdf') ? 1 : 0) + (exts.includes('mtr') ? 1 : 0))
  // What goes to a Simpro job is the PDF of each ticked test and nothing else (a PDF is made for a test that has only its results file or Ansur record).
  const attachPdfs = useMemo(() => pickFiles(visible, [...chosen], ['pdf']), [visible, chosen])
  const attachMake = useMemo(() => visible.filter((g) => chosen.has(g.base) && !g.files.some((f) => f.ext === 'pdf') && g.files.some((f) => f.ext === 'json' || f.ext === 'mtr')), [visible, chosen])
  const attachCount = attachPdfs.length + attachMake.length + sharedPicked.length
  const picked = visible.filter((g) => chosen.has(g.base)).length
  const total = reports.reduce((n, r) => n + (r.size || 0), 0)
  const waiting = outbox.filter((x) => x.status === 'waiting').length
  const failed = outbox.filter((x) => x.status === 'failed').length

  const toggle = (bases, on) => setChosen((s) => { const n = new Set(s); for (const b of bases) on ? n.add(b) : n.delete(b); return n })
  const allOf = (list) => list.length > 0 && list.every((g) => chosen.has(g.base))

  /** The ticked files plus an Ansur record and a PDF made for each ticked test that lacks one. `skipped` counts the ones that couldn't be made (older results files). */
  async function withMtr() {
    const made = []; let skipped = 0
    for (const g of sharedPicked) {   // another engineer's test: fetched, then its report and Ansur record are made here
      try { const json = await onFetchShared(g), pg = { base: describeFile(json.name).base, files: [json] }; if (exts.includes('pdf')) made.push(await makePdf(pg)); if (exts.includes('mtr')) made.push(await makeMtr(pg)) } catch { skipped++ }
    }
    for (const g of needMtr) { try { made.push(await makeMtr(g)) } catch { skipped++ } }
    for (const g of needPdf) { try { made.push(await makePdf(g)) } catch { skipped++ } }
    return { list: [...files, ...made], skipped }
  }
  const skippedNote = (n) => (n ? ` ${n} file${n === 1 ? '' : 's'} couldn’t be made (an older results file).` : '')
  const canPickFolder = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

  /** Saves the ticked tests' files (each with its PDF and Ansur record) into a folder chosen each time, one file apiece; where the browser can't choose a folder, as a zip. */
  async function download(asZip = false, change = false) {
    if (!count) return
    let dir = null
    if (canPickFolder && !asZip) {   // first, while the click still counts
      try { dir = await chooseFolder(change); setFolderName(dir.name) } catch (e) { if (e.name === 'AbortError') return }
    }
    setBusy(true); setProgress({ done: 0, total: count, label: 'Getting the files ready' })
    try {
      const { list, skipped } = await withMtr()
      if (!list.length) throw new Error('Nothing to download.' + skippedNote(skipped))
      setProgress({ done: 0, total: list.length, label: dir ? 'Saving' : 'Making the zip' })
      // Each file on its own: one the browser refuses to write into the folder ("Aborted due to security policy" is its security check on the file)
      // doesn't stop the rest, and whatever could not be written there is downloaded instead.
      const failed = []; let same = 0
      let pdfDir = null
      const where = async (f, fresh) => { if (!isPdf(f)) return dir; if (fresh) pdfDir = null; return (pdfDir ||= await dir.getDirectoryHandle(PDF_FOLDER, { create: true })) }   // the PDFs in a folder of their own; a fresh handle after a failure (OneDrive can recreate the folder under us)
      if (dir) {
        let n = 0
        for (const f of list) {
          // Up to three tries, each with the folder looked up again and a pause between: a file or folder OneDrive is syncing can be refused or briefly missing.
          let why = ''
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt))
              const to = await where(f, attempt > 0)
              if (await sameFile(to, f)) { same++; why = ''; break }   // already there, unchanged: left alone (rewriting it only makes OneDrive upload it again)
              await writeFile(to, f); why = ''; break
            } catch (e) { why = `${e.name || 'Error'}: ${e.message || e}` }
          }
          if (why) failed.push({ f, why })
          setProgress({ done: ++n, total: list.length, label: 'Saving' })
        }
      }
      const toDownload = dir ? failed.map((x) => x.f) : list
      if (toDownload.length) setProgress({ done: list.length, total: list.length, label: 'Making the zip of the files that couldn’t be saved there' })
      if (toDownload.length === 1) saveBlob(toDownload[0].name, new Blob([toDownload[0].buffer], { type: toDownload[0].mime }))
      else if (toDownload.length > 1) saveBlob(`CHS Test Bench reports ${nzDay(Date.now())}.zip`, new Blob([makeZip(toDownload.map((f) => ({ name: isPdf(f) ? `${PDF_FOLDER}/${f.name}` : f.name, bytes: new Uint8Array(f.buffer) })))], { type: 'application/zip' }))
      logActivity(null, `Saved ${list.length} test file${list.length === 1 ? '' : 's'} from the Test Bench`, { app: 'testbench' })
      if (!dir || list.length > failed.length) await onMarkDownloaded?.(list.map((f) => f.name))   // all of them when downloaded; in a folder, those written (or already there)
      const saved = dir ? list.length - failed.length - same : 0
      setNote({ text: (dir ? `Saved ${saved} file${saved === 1 ? '' : 's'} to ${dir.name} (the PDFs in its “${PDF_FOLDER}” folder)${same ? `; ${same} already there, unchanged` : ''}.${failed.length ? ` ${failed.length} couldn’t be written there (${failed[0].why}) and ${failed.length === 1 ? 'was' : 'were'} downloaded instead.` : ''}` : list.length === 1 ? `Downloaded ${list[0].name}.` : `Downloaded ${list.length} files as one zip.`) + skippedNote(skipped), tone: failed.length ? 'warning' : 'success' })
    } catch (e) { setNote({ text: 'Not saved: ' + (e.message || e), tone: 'warning' }) } finally { setBusy(false); setProgress(null) }
  }

  /** The PDF of each ticked test, made on the spot for a test that has only its results file or Ansur record. */
  async function pickedPdfs() {
    const made = []; let skipped = 0
    for (const g of attachMake) { try { made.push(await makePdf(g)) } catch { skipped++ } }
    for (const g of sharedPicked) { try { const json = await onFetchShared(g); made.push(await makePdf({ base: describeFile(json.name).base, files: [json] })) } catch { skipped++ } }
    return { list: [...attachPdfs, ...made], skipped }
  }

  /** The PDF and the Ansur record of each ticked test, with that test's customer and PO number. The PDF is what goes to the job; both go in the PO folder. */
  async function customerFiles() {
    const copies = []
    let skipped = 0
    for (const g of visible.filter((x) => chosen.has(x.base))) {
      const files = []
      const customer = g.customer || NO_CUSTOMER
      let po = jobFolderName(g.po)
      try {
        if (g.shared) {
          const json = await onFetchShared(g)
          po = jobFolderName((json.meta && json.meta.po) || g.po)
          const pg = { base: describeFile(json.name).base, files: [json] }
          try { files.push(await makePdf(pg)) } catch { skipped++ }
          try { files.push(await makeMtr(pg)) } catch { skipped++ }
        } else {
          let pdf = g.files.find((f) => f.ext === 'pdf')
          if (!pdf && g.files.some((f) => f.ext === 'json' || f.ext === 'mtr')) { try { pdf = await makePdf(g) } catch { skipped++ } }
          if (pdf) files.push(pdf)
          let mtr = g.files.find((f) => f.ext === 'mtr')
          if (!mtr && g.files.some((f) => f.ext === 'json')) { try { mtr = await makeMtr(g) } catch { skipped++ } }
          if (mtr) files.push(mtr)
        }
      } catch { skipped++ }
      if (files.length) copies.push({ customer, po, serial: g.serial || g.base, files })
    }
    return { list: copies.flatMap((c) => c.files.filter(isPdf)), copies, skipped }
  }

  /** Prints the ticked tests' reports: joined into one PDF, one print dialog. As a booklet: two pages to a landscape sheet, in booklet order. */
  async function print(booklet = false) {
    if (!attachCount) return
    setBusy(true)
    try {
      const { list, skipped } = await pickedPdfs()
      if (!list.length) throw new Error('There is no report to print.' + skippedNote(skipped))
      const buffers = list.map((f) => f.buffer)
      const bytes = booklet ? await bookletsPdf(buffers) : buffers.length === 1 ? buffers[0] : await mergePdfs(buffers)   // a booklet for each test, never all of them in one
      const how = await printPdf(new Blob([bytes], { type: 'application/pdf' }))
      logActivity(null, `Printed ${list.length} test report${list.length === 1 ? '' : 's'}${booklet ? ' as a booklet' : ''} from the Test Bench`, { app: 'testbench' })
      setNote({ text: (how === 'tab' ? `The report${list.length === 1 ? '' : 's'} opened in a new tab: print from there.` : `${list.length === 1 ? '1 report' : `${list.length} reports, one after another,`} sent to the print dialog.`) + (booklet ? ' Booklet: choose landscape and print on both sides, flipping on the short edge, then fold the pages in half.' + (list.length > 1 ? ' Each test is a booklet of its own.' : '') : '') + skippedNote(skipped), tone: skipped ? 'warning' : 'success' })
    } catch (e) { setNote({ text: 'Not printed: ' + (e.message || e), tone: 'warning' }) } finally { setBusy(false) }
  }

  /** Attaches the ticked PDFs and updates the job, with a progress bar step by step, then a box under the button saying what worked and what didn't.
      With PDFs, each test's PDF and Ansur record are saved into a folder named with that test's PO number, inside the customer's year folder, first. */
  async function attach() {
    if (!job || !(attachCount || hasUpdate)) return
    const jobNo = job.label.split(' ')[0]
    // A test on this laptop with no PO number is not filed and not sent. A shared test may carry its PO only in the full record, checked once that record is fetched.
    if (attachCount) {
      const missingPo = testsMissingPo(visible.filter((g) => chosen.has(g.base)))
      if (missingPo.length) {
        const shown = missingPo.slice(0, 4).map((g) => g.serial || g.base)
        const more = missingPo.length > 4 ? ` and ${missingPo.length - 4} more` : ''
        setAttachResult({ tone: 'critical', title: `Not attached to ${jobNo}`, lines: [{ ok: false, text: `${missingPo.length} test${missingPo.length === 1 ? ' has' : 's have'} no PO number (${shown.join(', ')}${more}). Open the test, choose Edit details, and enter the PO. Nothing was attached.` }] })
        return
      }
    }
    // The year folder is chosen from this click, before any report is made. Updating the job only (notes, stage, status) does not ask.
    let plans = null
    if (attachCount && canPickFolder) {
      const names = customersToFile(visible.filter((g) => chosen.has(g.base)))
      if (names.length) {
        const next = []
        try {
          for (const name of names) next.push({ customer: name, ...(await folderForCustomer(customerFolders, name)) })
        } catch (e) {
          const closed = e?.name === 'AbortError'
          const again = e?.name === 'SecurityError' || e?.name === 'NotAllowedError'
          setAttachResult({
            tone: 'critical',
            title: `Not attached to ${jobNo}`,
            lines: [{ ok: false, text: closed
              ? 'The folder window was closed, so nothing was attached.'
              : again
                ? 'The folder window could not open for another customer in this click. Set the remaining customers on the Report folders tab, then attach again. Nothing was sent.'
                : `The customer folder couldn’t be opened, so nothing was attached. ${e?.message || e}` }],
          })
          return
        }
        plans = next
      }
    }
    // Closing the job: every test on it should be saved in the customer's OneDrive folder first (Download, or Attach in Chrome or Edge, files them).
    const statusLabel = (statusCodes.find((x) => String(x.ID) === String(statusId)) || {}).Name || ''
    if (closesJob(stage, statusLabel)) {
      const n = jobNumber(job.id)
      const unfiled = unfiledOnJob(allGroups, { chosen, filingNow: !!plans, onJob: (g) => (g.sentTo || []).some((j) => jobNumber(j) === n) || forJob(g) })
      if (unfiled.length) {
        const shown = unfiled.slice(0, 6).map((g) => g.serial || g.base), more = unfiled.length > 6 ? ` and ${unfiled.length - 6} more` : ''
        const go = window.confirm(`Save the test files in the OneDrive folder before closing ${jobNo}.\n\n${unfiled.length} test${unfiled.length === 1 ? ' on this job hasn’t' : 's on this job haven’t'} been saved to the customer’s folder or downloaded yet: ${shown.join(', ')}${more}.\n\nOK: close the job anyway.\nCancel: stop, so you can save them first (tick them and use Download, or Attach in Chrome or Edge, which files them in the customer’s year folder).`)
        if (!go) {
          setAttachResult({ tone: 'warning', title: `${jobNo} not closed`, lines: [{ ok: false, text: `Save ${unfiled.length === 1 ? 'this test' : 'these tests'} in the OneDrive folder first: ${shown.join(', ')}${more}. Tick ${unfiled.length === 1 ? 'it' : 'them'} and use Download (or Attach, which files them in the customer’s year folder), then close the job. Nothing was sent or changed.` }] })
          return
        }
      }
    }
    const parts = hasUpdate ? [notes.trim() && 'notes', stage && 'stage', statusId && 'status'].filter(Boolean) : []
    const toMake = attachCount ? attachMake.length + sharedPicked.length : 0
    let total = (attachCount ? attachCount : 0) + parts.length, done = 0
    const step = (label, add = 0) => { done = Math.min(total, done + add); setProgress({ done, total, label }) }
    const partName = { notes: 'Adding the notes to the job', stage: `Setting the stage to ${stage}`, status: 'Setting the status' }
    setBusy(true); setAttachResult(null); setNote({ text: '', tone: 'info' })
    step(toMake ? 'Making the reports' : canSimpro ? `Sending to ${jobNo}` : 'Putting the PDFs in the outbox')
    const lines = []
    let tone = 'success', n = null, upd = null
    try {
      let skipped = 0
      if (attachCount) {
        const got = plans ? await customerFiles() : await pickedPdfs(); skipped = got.skipped
        const list = got.list
        if (plans) {
          const lacking = got.copies.filter((c) => !c.po)
          if (lacking.length) {
            const shown = lacking.slice(0, 4).map((c) => c.serial).filter(Boolean)
            const more = lacking.length > shown.length ? ` and ${lacking.length - shown.length} more` : ''
            throw new Error(`${lacking.length} test${lacking.length === 1 ? ' has' : 's have'} no PO number${shown.length ? ` (${shown.join(', ')}${more})` : ''}. Open the test, choose Edit details, and enter the PO. Nothing was attached.`)
          }
          const filed = { saved: 0, unchanged: 0, failed: [], folders: 0, names: [], downloaded: [] }
          step('Saving into the PO folder')
          for (const plan of plans) {
            const key = plan.customer === NO_CUSTOMER ? NO_CUSTOMER : folderKey(plan.customer)
            const mine = got.copies.filter((c) => (c.customer === NO_CUSTOMER ? NO_CUSTOMER : folderKey(c.customer)) === key)
            for (const [folder, files] of filesByPo(mine)) {
              if (!folder || !files.length) continue
              // The PO folder is created inside the year folder. OneDrive can refuse a folder or a file it is syncing: three tries, 1200 ms then 2400.
              let dir
              try { dir = await jobDirectory(plan.handle, folder, { pause: (ms) => new Promise((res) => setTimeout(res, ms * 3)) }) }
              catch (e) { filed.failed.push({ name: folder, why: `${e?.name || 'Error'}: ${e?.message || e}` }); continue }
              filed.names.push(plan.name ? `${dir.name || folder} in ${plan.name}` : (dir.name || folder))
              const r = await writeReports(dir, files, { same: sameFile, write: writeFile, pause: (ms) => new Promise((res) => setTimeout(res, ms * 3)) })
              filed.saved += r.saved; filed.unchanged += r.unchanged; filed.failed.push(...r.failed)
              if (r.saved) filed.folders++
              const bad = new Set(r.failed.map((x) => x.name))
              for (const f of files) if (!bad.has(f.name)) filed.downloaded.push(f.name)
            }
          }
          if (filed.downloaded.length) await onMarkDownloaded?.(filed.downloaded)
          if (filed.saved) logActivity(null, `Saved ${filed.saved} test file${filed.saved === 1 ? '' : 's'} into ${filed.folders} PO folder${filed.folders === 1 ? '' : 's'} on this laptop`, { app: 'testbench' })
          const where = filed.names.filter(Boolean)
          const place = where.length === 0 ? 'the customer folders' : where.length <= 2 ? where.map((n) => `“${n}”`).join(' and ') : `“${where[0]}” and ${where.length - 1} other folders`
          const bits = []
          if (filed.saved) bits.push(`Saved ${filed.saved} file${filed.saved === 1 ? '' : 's'} into ${place}`)
          else if (filed.unchanged) bits.push(`Already in ${place}`)
          else bits.push(`Nothing new saved into ${place}`)
          if (filed.saved && filed.unchanged) bits.push(`${filed.unchanged} already there, unchanged`)
          if (filed.failed.length) { bits.push(`${filed.failed.length} couldn’t be written there (${filed.failed[0].why})`); tone = 'warning' }
          lines.push({ ok: !filed.failed.length, text: `${bits.join('. ')}.` })
        } else if (!canPickFolder) {
          lines.push({ ok: false, text: 'This browser can’t choose a folder, so the reports were not saved into a customer folder. Use Chrome or Edge.' })
          tone = 'warning'
        }
        total = list.length + parts.length
        const sending = canSimpro ? `Sending ${list.length} PDF${list.length === 1 ? '' : 's'} to ${jobNo}` : 'Putting the PDFs in the outbox'
        step(sending)
        if (!list.length && !hasUpdate) throw new Error('There is no PDF to attach.' + skippedNote(skipped))
        if (list.length) n = await onAttach(list, job, () => step(sending, 1))
        step(sending, list.length)   // whatever was counted, the files are done (queued, or a send stopped part-way)
        if (n) { lines.push({ ok: n.queued ? null : n.tone === 'success', text: n.text }); if (n.tone === 'warning') tone = 'warning'; else if (n.queued && tone !== 'warning') tone = 'info' }
        if (skipped) { lines.push({ ok: false, text: skippedNote(skipped).trim() }); tone = 'warning' }
      }
      if (hasUpdate) {
        if (!canSimpro) upd = { done: [], failed: ['updating the job needs a connection and Simpro access, so nothing was changed on it'] }
        else {
          upd = await updateJob(sim.call, { companyId: sim.companyId, jobId: job.id, notes, stage, statusId, onStep: (p) => step(partName[p] || 'Updating the job', p === parts[0] ? 0 : 1) })
          if (upd.done.length) logActivity(null, `Updated a Simpro job from the Test Bench (${upd.done.join(', ')})`, { app: 'testbench' })
          if (!upd.failed.length) { setNotes(''); setStage(''); setStatusId(''); getJob(sim.call, sim.companyId, job.id).then(setJobInfo).catch(() => {}) }
          if (upd.done.includes('stage') && onJobUpdated) onJobUpdated(job.id)   // marked Complete: its order closes
        }
        step('Job updated', 1)
        const locked = upd.failed.some((f) => / 422\b/.test(f) && !/already|exist|duplicate|unique/i.test(f)) ? ' If the job is open in Simpro, close it and try again.' : ''
        const statusName = (statusCodes.find((x) => String(x.ID) === String(statusId)) || {}).Name || statusId
        if (upd.done.length) lines.push({ ok: true, text: `Job ${jobNo} updated: ${upd.done.map((d) => (d === 'stage' ? `stage ${stage}` : d === 'status' ? `status ${statusName}` : 'notes added')).join(', ')}.` })
        if (upd.failed.length) { lines.push({ ok: false, text: `Not updated: ${upd.failed.join('; ')}.${locked}` }); tone = 'warning' }
      }
      const bad = lines.filter((l) => l.ok === false).length
      const what = [n && !n.queued && 'PDFs attached', upd && upd.done.length && 'job updated'].filter(Boolean).join(' and ')
      setAttachResult({ tone, lines, title: tone === 'success' ? `Done on ${jobNo}${what ? ': ' + what : ''}` : tone === 'info' ? 'Kept in the outbox, not sent yet' : `Not everything worked on ${jobNo}: ${bad} problem${bad === 1 ? '' : 's'}` })
    } catch (e) {
      setAttachResult({ tone: 'critical', title: `Not done on ${jobNo}`, lines: [...lines, { ok: false, text: e.message || String(e) }] })
    } finally { setBusy(false); setProgress(null) }
  }

  /** Hands the asset list loaded in the bench, read again first, to Simpro Asset Sync (which previews it; nothing changes until Apply there). */
  async function syncSheet() {
    setSyncing(true)
    try { await onSyncSheet() } catch (e) { setNote({ text: 'Not synced: ' + (e.message || e), tone: 'warning' }); setSyncing(false) }
  }

  /** One test's Ansur record, made on the spot if it has only a results file. */
  async function downloadMtr(g) {
    setBusy(true)
    try {
      const rec = g.files.find((f) => f.ext === 'mtr') || await makeMtr(g)
      saveBlob(rec.name, new Blob([rec.buffer], { type: rec.mime || 'application/xml' })); onMarkDownloaded?.([rec.name])
      logActivity(null, 'Downloaded an Ansur record from the Test Bench', { app: 'testbench' })
      setNote({ text: `Downloaded ${rec.name}.`, tone: 'success' })
    } catch (e) { setNote({ text: 'No Ansur record: ' + (e.message || e), tone: 'warning' }) } finally { setBusy(false) }
  }

  async function remove(list, label, shared = []) {
    if (!(list.length || shared.length) || !window.confirm(`Remove ${label} from this laptop? Reports already attached to Simpro stay there${shared.length ? '; tests other engineers shared are only hidden from this list (they stay under Previous tests and in Orders)' : ''}; this only clears them from this list.`)) return
    const started = new Set(list.map((f) => f.meta && f.meta.testedAt).filter(Boolean))
    if (list.length) await onDelete(list.map((f) => f.id))
    // Their shared copies are hidden too, or they would just be listed again as "made when needed".
    const ids = new Set([...shared.map((g) => g.sharedId), ...sharedTests.filter((t) => started.has(t.started)).map((t) => t.id)])
    if (ids.size) { const n = new Set([...hidden, ...ids]); setHidden(n); putHidden(n) }
    setChosen(new Set())
  }
  const sentFiles = () => groups.flatMap((g) => g.files).filter((f) => f.sent.length)

  /** Files someone adds themselves (chosen, dropped or from a folder): kept with the bench's own, ticked ready to download or attach. */
  async function addFiles(list) {
    const files = [...list]
    if (!files.length) return
    setAdding(true)
    try {
      const items = []; const skipped = []
      for (const f of files) {
        if (!UPLOAD_EXTS.includes(describeFile(f.name).ext)) { skipped.push(f.name); continue }
        try { items.push({ name: f.name, buffer: await f.arrayBuffer() }) } catch (e) { skipped.push(f.name) }
      }
      const r = items.length ? await onAddFiles(items) : { saved: [], failed: [] }
      toggle(r.saved.map((n) => describeFile(n).base), true)
      const bad = [...r.failed.map((x) => `${x.name} (${x.why})`), ...skipped.map((n) => `${n} (not an Ansur record, PDF or results file)`)]
      setAddNote({ text: (r.saved.length ? `Added ${r.saved.length} file${r.saved.length === 1 ? '' : 's'}, ticked below.` : 'Nothing added.') + (bad.length ? ` Not added: ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}.` : ''), tone: bad.length ? 'warning' : 'success' })
    } catch (e) { setAddNote({ text: 'Not added: ' + (e.message || e), tone: 'warning' }) } finally { setAdding(false) }
  }
  /** The Ansur records, PDFs and results files in a folder chosen on this laptop (and one level of folders inside it). */
  async function addFolder() {
    let dir; try { dir = await window.showDirectoryPicker({ id: 'chs-test-bench-add', mode: 'read', startIn: 'documents' }) } catch (e) { if (e.name === 'AbortError') return; setAddNote({ text: 'Couldn’t open that folder: ' + (e.message || e), tone: 'warning' }); return }
    const found = []
    const walk = async (d, depth) => { for await (const [name, h] of d.entries()) { if (h.kind === 'file' && UPLOAD_EXTS.includes(describeFile(name).ext)) found.push(await h.getFile()); else if (h.kind === 'directory' && depth < 1) await walk(h, depth + 1) } }
    try { await walk(dir, 0) } catch (e) { setAddNote({ text: 'Couldn’t read that folder: ' + (e.message || e), tone: 'warning' }); return }
    if (!found.length) { setAddNote({ text: `No Ansur records, PDFs or results files in ${dir.name}.`, tone: 'warning' }); return }
    await addFiles(found)
  }

  const online_ok = online && user
  return (
    <div className={`tb-reports${barOnly ? ' tb-barOnly' : ''}`}>
      {!barOnly && <>
      <div className="tb-rhead">
        <div>
          <h2>Saved reports</h2>
          <p className="tb-muted">Every report the bench saves is also kept here on this laptop, and the tests other engineers have finished are listed too: their reports are made here when you download or attach them. Tick the tests you want, then download them together or attach them to a Simpro job.
            {reports.length > 0 && <> {groups.length} test{groups.length === 1 ? '' : 's'} · {kb(total)} kept.</>}</p>
        </div>
      </div>

      <div className={`tb-drop${over ? ' is-over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) }}>
        <strong>Add your own files</strong>
        <span className="tb-muted">Drop Ansur records (.mtr), PDFs or results files here, or choose them. They are kept here with the bench’s own, ticked, so you can attach them to a Simpro job or download them with the rest. A PDF is made for an Ansur record that has none.</span>
        <div className="tb-actionbar-row">
          <Button disabled={adding} onClick={() => pick.current?.click()}>Choose files</Button>
          {canPickFolder && <Button variant="secondary" disabled={adding} onClick={addFolder}>Open a folder…</Button>}
          <input ref={pick} type="file" multiple accept={UPLOAD_EXTS.map((x) => '.' + x).join(',')} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        </div>
        {addNote.text && <p className={`tb-note tb-note-${addNote.tone}`} role="status">{addNote.text}</p>}
      </div>

      {onlySerials.length > 0 && (
        <p className="tb-note tb-note-success" role="status">Showing the tests for the {onlySerials.length} device{onlySerials.length === 1 ? '' : 's'} in the asset list you were syncing{unsentOnly ? ', the ones not yet sent to Simpro' : ''}. Tick them, pick the Simpro job beside Attach, and attach.{' '}
          <button type="button" className="tb-link" onClick={onShowAll}>Show all saved reports</button></p>
      )}

      <div className="tb-filters">
        <label>Sort by
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="customer">Customer</option><option value="model">Device model</option><option value="day">Day</option><option value="none">No headings</option>
          </select>
        </label>
        <label>Customer
          <select value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">All customers</option>
            {customers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>When
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        </label>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search serial, model, customer" aria-label="Search saved reports" />
        <label className="tb-check"><input type="checkbox" checked={unsentOnly} onChange={(e) => setUnsentOnly(e.target.checked)} /> Not yet sent</label>
        <label className="tb-check"><input type="checkbox" checked={notDownloaded} onChange={(e) => setNotDownloaded(e.target.checked)} /> Not yet downloaded</label>
        <label className="tb-check" title="Tests other engineers ran are listed only when you search, choose their job, or tick this"><input type="checkbox" checked={showOthers} onChange={(e) => setShowOthers(e.target.checked)} /> Include other engineers’ tests</label>
      </div>

      {othersHidden > 0 && <p className="tb-muted">{othersHidden} test{othersHidden === 1 ? '' : 's'} by other engineers {othersHidden === 1 ? 'is' : 'are'} hidden. Search for one, choose its job, or tick “Include other engineers’ tests” to see {othersHidden === 1 ? 'it' : 'them'}.</p>}
      </>}
      {groups.length === 0 && !barOnly ? (
        <p className="tb-empty">Nothing saved yet. Save a report in the Test Bench, or add your own files above, and it appears here.</p>
      ) : (
        <>
          {!barOnly && totals.length > 0 && (
            <details className="tb-totals" open>
              <summary><strong>Tested totals per customer and model</strong> <span className="tb-muted">{visible.length} test{visible.length === 1 ? '' : 's'} shown</span></summary>
              <table>
                <thead><tr><th>Customer</th><th>Model</th><th className="num">Devices</th><th className="num">Tests</th><th className="num">Downloaded</th><th className="num">Sent to Simpro</th></tr></thead>
                <tbody>
                  {totals.map((c) => c.rows.map((r, i) => {
                    const t = tint(r.model)
                    return (
                      <tr key={c.customer + '|' + r.model} className={i === 0 ? 'is-first' : ''}>
                        <td>{i === 0 ? <strong>{c.customer}</strong> : ''}</td>
                        <td>{t ? <span className="tb-model" style={{ '--hc': t.hc, '--hc-bg': t.bg, '--hc-d': t.d }} title={`Colour of ${t.name}`}>{r.model}</span> : r.model}</td>
                        <td className="num">{r.devices}</td><td className="num">{r.tests}</td><td className="num">{r.downloaded}</td><td className="num">{r.sent}</td>
                      </tr>
                    )
                  }))}
                </tbody>
                <tfoot>{totals.length > 1 && <tr><td colSpan="2"><strong>All customers</strong></td><td className="num" /><td className="num"><strong>{visible.length}</strong></td><td className="num"><strong>{visible.filter((g) => g.downloadedAt).length}</strong></td><td className="num"><strong>{visible.filter((g) => g.sentTo.length).length}</strong></td></tr>}</tfoot>
              </table>
            </details>
          )}

          <div className="tb-selbar">
            {!barOnly && <label className="tb-check"><input type="checkbox" checked={allOf(visible)} onChange={(e) => toggle(visible.map((g) => g.base), e.target.checked)} /> Tick all shown ({visible.length})</label>}
            <span className="tb-muted">{picked} ticked · {count} file{count === 1 ? '' : 's'}</span>
            {barOnly && picked > 0 && onClearTicks && <button type="button" className="tb-link" onClick={onClearTicks}>Clear the ticks</button>}
            <span className="tb-kinds">Include:
              {KINDS.map(([k, n]) => (
                <label key={k} className="tb-check"><input type="checkbox" checked={exts.includes(k)} onChange={(e) => setExts((l) => (e.target.checked ? [...l, k] : l.filter((x) => x !== k)))} /> {n}</label>
              ))}
            </span>
          </div>

          {!barOnly && visible.length === 0 && <p className="tb-empty">Nothing matches those filters.</p>}
          {!barOnly && sections.map((sec) => (
            <section key={sec.key} className="tb-sec">
              {sec.title && (
                <h3 className="tb-sec-title">
                  <label className="tb-check"><input type="checkbox" checked={allOf(sec.groups)} onChange={(e) => toggle(sec.groups.map((g) => g.base), e.target.checked)} aria-label={`Tick all for ${sec.title}`} /> {by === 'model' && tint(sec.title) ? <span className="tb-model" style={{ '--hc': tint(sec.title).hc, '--hc-bg': tint(sec.title).bg, '--hc-d': tint(sec.title).d }} title={`Colour of ${tint(sec.title).name}`}>{sec.title}</span> : sec.title}</label>
                  <span className="tb-muted">{sec.groups.length} test{sec.groups.length === 1 ? '' : 's'}</span>
                </h3>
              )}
              {sec.groups.map((g) => (
                <div key={g.base} className={`tb-test${chosen.has(g.base) ? ' is-picked' : ''}${tint(modelOf(g)) ? ' has-model' : ''}`} style={tint(modelOf(g)) ? { '--hc': tint(modelOf(g)).hc, '--hc-bg': tint(modelOf(g)).bg } : undefined}>
                  <input type="checkbox" checked={chosen.has(g.base)} onChange={(e) => toggle([g.base], e.target.checked)} aria-label={`Tick ${g.base}`} />
                  <div className="tb-test-main">
                    <div className="tb-test-title"><strong>{g.serial}</strong>{g.model ? ` · ${g.model}` : ''}
                      {g.files.some((f) => fresh.has(f.name)) && <Badge tone="purple">New</Badge>}
                      {g.uploaded && <Badge tone="grey">Added by you</Badge>}
                      {g.shared && <Badge tone="purple">Tested by {g.sharedBy || 'another engineer'}</Badge>}
                      {g.sentTo.length ? <Badge tone="green">Sent to {g.sentTo.join(', ')}</Badge> : <Badge tone="grey">Not sent</Badge>}
                      {g.downloadedAt ? <span title={`Downloaded ${new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Pacific/Auckland' }).format(new Date(g.downloadedAt))}`}><Badge tone="green">Downloaded</Badge></span> : <Badge tone="grey">Not downloaded</Badge>}
                    </div>
                    <div className="tb-muted">{[by !== 'customer' && g.customer !== 'No customer recorded' ? g.customer : '', by !== 'day' ? `${g.day} ${timeOf(g)}` : timeOf(g), g.template].filter(Boolean).join(' · ')}</div>
                    <div className="tb-chips">
                      {g.shared && <><span className="tb-chip is-made" title="Made here from the shared test when you download or attach it">Report · made when needed</span><span className="tb-chip is-made" title="Made here from the shared test when you download or attach it">Ansur record · made when needed</span></>}
                      {g.files.map((f) => (
                        <button key={f.id} type="button" className="tb-chip" title={`Download ${f.name}`} onClick={() => { saveBlob(f.name, new Blob([f.buffer], { type: f.mime })); onMarkDownloaded?.([f.name]) }}>{f.kind} · {kb(f.size)}</button>
                      ))}
                      {g.files.some((f) => f.ext === 'json') && !g.files.some((f) => f.ext === 'mtr') && (
                        <button type="button" className="tb-chip" disabled={busy} title="Make the Ansur record (.mtr) from this test's results file and download it" onClick={() => downloadMtr(g)}>Ansur record (.mtr) · make</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </section>
          ))}

          <div className="tb-actionbar">
            <div className="tb-actionbar-row">
              <strong>{count ? `${count} file${count === 1 ? '' : 's'} from ${picked} test${picked === 1 ? '' : 's'}` : 'Tick tests above'}</strong>
              <Button variant="secondary" disabled={busy || !count} onClick={() => download()} title={folderName ? 'Saves straight to the folder used last time' : 'Choose the folder to save into'}>{canPickFolder ? (folderName ? `Save to “${folderName}”` : 'Save to a folder…') : count > 1 ? 'Download as zip' : 'Download'}</Button>
              {canPickFolder && folderName && <Button variant="ghost" disabled={busy || !count} onClick={() => download(false, true)} title="Choose a different folder to save into">Other folder…</Button>}
              {canPickFolder && <Button variant="ghost" disabled={busy || !count} onClick={() => download(true)} title="All the ticked files in one zip, with nothing written into a synced folder">Download as zip</Button>}
              <Button variant="ghost" disabled={busy || !attachCount} onClick={() => print()} title="Prints the report (PDF) of each ticked test, all in one print dialog">{attachCount > 1 ? `Print ${attachCount} reports` : 'Print'}</Button>
              <Button variant="ghost" disabled={busy || !attachCount} onClick={() => print(true)} title="Two pages to each side of a landscape sheet, in booklet order: print on both sides, flipping on the short edge, and fold. Each ticked test is a booklet of its own">Print as booklet</Button>
              <Button variant="ghost" disabled={busy || !(removable.length || sharedPicked.length)} onClick={() => remove([...removable, ...stale], `${picked} test${picked === 1 ? '' : 's'}${removable.length + stale.length ? ` (${removable.length + stale.length} file${removable.length + stale.length === 1 ? '' : 's'})` : ''}`, sharedPicked)} title="Clears the ticked tests from this laptop, whatever files are included above. Tests other engineers shared are only hidden from this list.">Remove</Button>
            </div>
            <div className="tb-actionbar-row tb-attach">
              <span>Attach the PDFs to Simpro job:</span>
              <JobPicker call={sim.call} online={online} user={user} companies={sim.companies} companyId={sim.companyId} onCompany={sim.setCompanyId} job={job} onJob={setJob} disabled={!!sim.access} />
              {canSimpro && picked > 0 && !job && (
                <a className="btn btn-secondary tb-nojob" href="/simprojobs/#/new" onClick={() => startJobFor(visible.filter((g) => chosen.has(g.base)))} title="Opens the new-job form in Simpro Jobs with the title and description filled in. You pick the customer and site, review it and press Create: nothing is created before that.">No job yet? Create one…</a>
              )}
              <Button disabled={busy || !job || !(attachCount || hasUpdate)} onClick={attach} title="Saves each ticked test’s PDF and Ansur record into a folder named with that test’s PO number, inside the customer’s year folder on this laptop (Report folders), then sends the PDFs to the job. A test with no PO number is not attached. A customer with no year folder yet asks for it. Notes, stage and status below are added as well.">{attachCount ? `${canSimpro ? 'Attach' : 'Queue'} ${attachCount} PDF${attachCount === 1 ? '' : 's'} ${canSimpro ? 'to' : 'for'} ${job ? job.label.split(' ')[0] : 'job'}${hasUpdate ? ' and update it' : ''}` : hasUpdate ? `Update ${job ? job.label.split(' ')[0] : 'job'}` : `${canSimpro ? 'Attach PDFs to' : 'Queue PDFs for'} ${job ? job.label.split(' ')[0] : 'job'}`}</Button>
            </div>
            {attachCount > 0 && <p className="tb-muted">{canPickFolder ? 'Attaching also saves each test’s PDF and Ansur record into a folder named with that test’s PO number, inside the customer’s year folder (for example their 2026 folder, set on the Report folders tab). Tests with different PO numbers go in different folders. A test with no PO number is not attached.' : 'This browser can’t save into a folder. Attaching only sends the PDFs. Use Chrome or Edge to file them. A test with no PO number is still not attached.'}</p>}
            {job && (
              <details className="tb-jobupd" open={hasUpdate || undefined}>
                <summary>Update the job: notes, stage and status <span className="tb-muted">(optional){jobInfo ? ' · now ' + [jobInfo.Stage, jobInfo.Status?.Name].filter(Boolean).join(' · ') : ''}</span></summary>
                <label className="tb-orderq">Notes to add to the job
                  <textarea rows="3" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Added to the end of the job’s existing notes: nothing is overwritten." />
                </label>
                <div className="tb-orderrow">
                  <label>Stage<select value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Leave unchanged</option>{JOB_STAGES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
                  <label>Status<select value={statusId} onChange={(e) => setStatusId(e.target.value)}><option value="">Leave unchanged</option>{statusCodes.map((x) => <option key={x.ID} value={x.ID}>{x.Name}</option>)}</select></label>
                </div>
                {!canSimpro && <p className="tb-muted">Needs a connection and Simpro access. Notes, stage and status are done together with the attach, once it can reach Simpro.</p>}
              </details>
            )}
            {progress && (
              <div className="tb-progress" role="status" aria-live="polite">
                <progress max={progress.total || 1} value={progress.done} />
                <span><strong>{progress.done} of {progress.total}</strong> done{progress.total - progress.done > 0 ? `, ${progress.total - progress.done} left` : ''} · {progress.label}</span>
              </div>
            )}
            {attachResult && !busy && (
              <Alert tone={attachResult.tone} title={attachResult.title} className="tb-attach-result" icon={attachResult.tone === 'success' ? '✓' : attachResult.tone === 'info' ? 'ℹ' : '⚠'}
                action={<button type="button" className="tb-link" onClick={() => setAttachResult(null)}>Close</button>}>
                <ul className="tb-attach-lines">{attachResult.lines.map((l, i) => <li key={i} className={l.ok === false ? 'is-bad' : ''}>{l.ok === false ? '✗ ' : l.ok ? '✓ ' : ''}{l.text}</li>)}</ul>
              </Alert>
            )}
            {onSyncSheet && (
              <div className="tb-actionbar-row tb-sheetrow">
                <span>Asset list:</span>
                {sheet && sheet.state === 'ready' ? <strong>{sheet.name} <span className="tb-muted">({sheet.devices} devices)</span></strong> : <span className="tb-muted">{sheet && sheet.name ? `${sheet.name} isn’t ready (${sheet.state === 'needs-permission' ? 'the bench needs your OK to read it: click Reconnect on its asset list bar' : sheet.state})` : 'none loaded in the bench (choose one under Device under test)'}</span>}
                <Button variant="secondary" disabled={busy || syncing || !canSimpro || !sheet || sheet.state !== 'ready'} onClick={syncSheet} title="Reads the asset list again, then opens Simpro Asset Sync with it">{syncing ? 'Opening Asset Sync…' : 'Read it again and sync to Simpro…'}</Button>
                <span className="tb-muted">Opens Simpro Asset Sync with the list as it is now. Nothing changes in Simpro until you press Apply there.</span>
              </div>
            )}
            {note.text && <p className={`tb-note tb-note-${note.tone}`} role="status">{note.text}</p>}
            {sim.access && <Alert tone="warning" title="Simpro isn’t switched on for you">{sim.access} Ask an admin to turn on Simpro access for you in Settings → People and access. Files you queue wait in the outbox.</Alert>}
            {!user && <Alert tone="warning" title="Sign in to send">Sign in to the hub (while online) to send files to Simpro.</Alert>}
            {onClearShared && clearable.length > 0 && <button type="button" className="tb-link" onClick={clearStored} title="Deletes the stored copy of each test (the bulk of the storage); the tests stay counted in Orders">Free up storage: clear the stored details of {clearable.length} test{clearable.length === 1 ? '' : 's'} already sent and downloaded</button>}
            {hiddenCount > 0 && <button type="button" className="tb-link" onClick={() => { setHidden(new Set()); putHidden(new Set()) }}>Show the {hiddenCount} shared test{hiddenCount === 1 ? '' : 's'} you removed again</button>}
            {sentFiles().length > 0 && <button type="button" className="tb-link" onClick={() => remove(sentFiles(), `the ${sentFiles().length} files already sent`)}>Clear out the files already sent to Simpro</button>}
          </div>
        </>
      )}

      {user && storage.stored + storage.cleared > 0 && (
        <details className="tb-totals">
          <summary><strong>Shared test storage</strong> <span className="tb-muted">{storage.stored} stored · {kb(storage.bytes)}</span></summary>
          <table>
            <tbody>
              <tr><td>Tests stored for everyone</td><td className="num">{storage.stored}</td><td className="tb-muted">{kb(storage.bytes)} in all; each is kept so a report can be made again</td></tr>
              <tr><td>Cleared (already sent and downloaded)</td><td className="num">{storage.cleared}</td><td className="tb-muted">only a one-line summary is kept; Orders still count them</td></tr>
              <tr><td>Yours, still stored</td><td className="num">{storage.mine}</td><td className="tb-muted">{storage.others} more are other engineers’; theirs clear on their own laptops</td></tr>
              <tr><td>Yours, ready to clear</td><td className="num">{storage.ready}</td><td className="tb-muted">{storage.ready > 0 ? 'cleared automatically while the hub is open, or now with the button below' : 'sent to a Simpro job and downloaded'}</td></tr>
              <tr><td>Yours, waiting to be sent and downloaded</td><td className="num">{storage.waiting}</td><td className="tb-muted">{storage.old > 0 ? `${storage.old} of them are over a year old and still not sent: worth attaching them, or removing them from the Test Bench` : 'they clear once their report is on a job and downloaded'}</td></tr>
            </tbody>
          </table>
          {onClearShared && clearable.length > 0 && <p><button type="button" className="tb-link" onClick={clearStored}>Free up storage now: clear {clearable.length} test{clearable.length === 1 ? '' : 's'}</button></p>}
        </details>
      )}

      {outbox.length > 0 && (
        <section className="tb-sec">
          <h3 className="tb-sec-title">Waiting to go to Simpro {waiting > 0 && <Badge tone="orange">{waiting} waiting</Badge>} {failed > 0 && <Badge tone="red">{failed} failed</Badge>}</h3>
          {outbox.map((x) => (
            <div key={x.id} className="tb-out">
              <span className="tb-file-name">{x.name}</span>
              <span className="tb-muted">{x.jobLabel}</span>
              <span className={x.status === 'failed' ? 'tb-bad' : 'tb-muted'}>{x.status === 'failed' ? `Not sent: ${x.error}` : x.error ? `Waiting: ${x.error}` : 'Waiting'}</span>
              <Button variant="ghost" size="sm" onClick={() => onRemoveOutbox(x.id)}>Remove</Button>
            </div>
          ))}
          <div className="tb-actions">
            <Button variant="secondary" size="sm" disabled={!waiting || !online_ok} onClick={onSendWaiting}>Send now</Button>
            {failed > 0 && <Button variant="secondary" size="sm" onClick={onRetryFailed}>Try the failed ones again</Button>}
            {!online && <span className="tb-muted">Offline: they go by themselves when this laptop is back online.</span>}
          </div>
        </section>
      )}
    </div>
  )
}
