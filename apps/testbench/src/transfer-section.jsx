/* Transfer as a section of the one app: the hub opens this at /transfer/. The signed-in person's own inbox (TransferInbox) and the send box
   (TransferSend). A share from the Android share sheet is kept by the service worker (shared/share-queue.js) and sent from here once this
   person is signed in, with the keep time and picture size last chosen on this device. */
import { useCallback, useEffect, useState } from 'react'
import { AuthProvider, useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Button } from '../../../shared/ui/index.jsx'
import { logActivity } from '../../../shared/activity.js'
import { listShares, removeShare, replaceShare, shareText } from '../../../shared/share-queue.js'
import TransferSend from './TransferSend.jsx'
import TransferInbox from './TransferInbox.jsx'
import { sendPhoto, sendText } from './transfer-firebase.js'
import { preparePhoto } from './photoPrep.js'
import { DEFAULT_KEEP, DEFAULT_SIZE, KEEP, MAX_PER_SEND, TEXT_MAX, cleanText, sentSummary, sharedProblem, sizeOf } from './transfer.js'
import './testbench.css'

const PREF = 'tb:photoSend'

const savedSend = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PREF) || '{}') || {}
    return { size: sizeOf(p.size).id || DEFAULT_SIZE, keepDays: KEEP.some((k) => k.days === p.keep) ? p.keep : DEFAULT_KEEP }
  } catch { return { size: DEFAULT_SIZE, keepDays: DEFAULT_KEEP } }
}

const asFile = (file) => {
  if (typeof File !== 'undefined' && file instanceof File) return file
  const blob = file?.blob || file
  return new File([blob], file?.name || 'file', { type: file?.type || blob?.type || '' })
}

/** Sends every share still waiting. Only pictures and text are taken: any other file is left out and counted in `skipped`. A file is dropped from its share once that file has gone, so a retry does not send it again.
    Throws on the first failure, with `counts` of what did go. At most MAX_PER_SEND files from one share; the rest wait for Retry. */
async function drainShares(report) {
  const counts = { photos: 0, notes: 0, skipped: 0 }
  try {
    const { size, keepDays } = savedSend()
    const queued = await listShares()
    if (!queued.length) return counts
    for (const share of queued) {
      let current = share
      const note = cleanText(shareText(current)).slice(0, TEXT_MAX)
      if (note) {
        report?.('Sending the shared text…')
        await sendText(note, { keepDays })
        counts.notes++
        current = { ...current, title: '', text: '', url: '' }
        await replaceShare(current)
      }
      const pending = [...(current.files || [])]
      let sent = 0
      while (pending.length) {
        if (sent >= MAX_PER_SEND) {
          current = { ...current, files: pending }
          await replaceShare(current)
          const err = new Error(`Up to ${MAX_PER_SEND} files are sent at a time. Press Retry for the rest.`)
          err.counts = { ...counts }
          throw err
        }
        const file = asFile(pending[0])
        report?.(`Sending ${sent + 1} from the share menu…`)
        if (sharedProblem(file)) {
          counts.skipped++
        } else {
          await sendPhoto(await preparePhoto(file, size), { keepDays })
          counts.photos++
          sent++
        }
        pending.shift()
        current = { ...current, files: pending }
        await replaceShare(current)
      }
      await removeShare(current.id)
    }
    return counts
  } catch (e) {
    if (e && !e.counts) e.counts = { ...counts }
    throw e
  }
}

let shareBusy = false

export default function TransferSection() {
  return (
    <AuthProvider>
      <TransferPage />
    </AuthProvider>
  )
}

function TransferPage() {
  const { user } = useAuth()
  const [shareStatus, setShareStatus] = useState('')
  const [shareError, setShareError] = useState('')
  const [shareLeft, setShareLeft] = useState(false)

  const sendOnePhoto = useCallback((prepared, keepDays) => sendPhoto(prepared, { keepDays }), [])
  const sendOneNote = useCallback((text, keepDays) => sendText(text, { keepDays }), [])
  const transferSent = useCallback((counts) => {
    const line = sentSummary(counts)
    if (line) logActivity(null, line, { app: 'transfer' })
  }, [])
  const transferChanged = useCallback((what) => logActivity(null, what, { app: 'transfer' }), [])

  const finishShare = useCallback(async (report) => {
    if (shareBusy) return
    shareBusy = true
    try {
      setShareError('')
      const queued = await listShares().catch(() => [])
      if (!queued.length) return
      setShareStatus(`Sending ${queued.reduce((n, s) => n + (s.files?.length || 0), 0) || queued.length} from the share menu…`)
      try {
        const counts = await drainShares(report)
        setShareStatus('')
        if (counts && (counts.photos || counts.notes)) {
          setShareLeft(false)
          transferSent(counts)
        }
        if (counts?.skipped) setShareError(`${counts.skipped} shared ${counts.skipped === 1 ? 'file was' : 'files were'} not sent. ${sharedProblem({})}`)
      } catch (e) {
        setShareStatus('')
        if (e?.counts && (e.counts.photos || e.counts.notes)) transferSent(e.counts)
        setShareError(e?.message || 'The share couldn’t be sent.')
        setShareLeft(true)
      }
    } finally { shareBusy = false }
  }, [transferSent])

  useEffect(() => {
    if (!user) return undefined
    let live = true
    const params = new URLSearchParams(location.search)
    if (params.get('shared') === 'failed') setShareError('The share didn’t stay on this phone. Share it again.')
    // Strict mode runs an effect and throws it away: a timeout started by that first run is cleared, so the send happens once.
    const timer = setTimeout(() => { if (live) finishShare((text) => { if (live) setShareStatus(text) }) }, 0)
    return () => { live = false; clearTimeout(timer) }
  }, [user, finishShare])

  const skipShare = async () => {
    try {
      const queued = await listShares()
      await Promise.all(queued.map((s) => removeShare(s.id)))
      setShareLeft(false)
      setShareError('')
      setShareStatus('')
    } catch { setShareError('That couldn’t be cleared. Try again.') }
  }

  return (
    <div className="tb-reports">
      {shareStatus && <p className="tb-mac-note" role="status">{shareStatus}</p>}
      {shareError && (
        <Alert tone="warning" title="The share didn’t send">{shareError}</Alert>
      )}
      {shareLeft && (
        <div className="tb-mac-actions">
          <Button onClick={() => finishShare(setShareStatus)} disabled={!!shareStatus}>Retry</Button>
          <Button variant="ghost" onClick={skipShare} disabled={!!shareStatus}>Don’t send what’s waiting</Button>
        </div>
      )}
      <TransferInbox user={user} onChanged={transferChanged} />
      <TransferSend onSendPhoto={user ? sendOnePhoto : null} onSendText={user ? sendOneNote : null} onDone={transferSent} />
    </div>
  )
}
