/* "Photos from your phone", at the top of the Photos tab on the PC: the photos the signed-in person sent from their phone (PhotoSend.jsx), newest
   first, live, until they expire or are removed. Click one to see it large, copy it to paste into an email or a document, download it or remove it;
   download all makes a zip. Only their own: photoInbox.js. What has expired is hidden at once and deleted. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Download, Smartphone, Trash2 } from 'lucide-react'
import { Alert, Button, Dialog, Spinner, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import PhoneDialog from './PhoneLink.jsx'
import { bytesLabel, keepsLabel, nameOf, photosLink, sentLabel, totalBytes, visiblePhotos } from './photoInbox.js'
import { deletePhoto, loadPhoto, purgeExpired, watchPhotos } from './photoInbox-firebase.js'
import { pngOf } from './photoPrep.js'
import { makeZip } from './zip.js'

const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }

/** The person's photos, live: watches them, hides and deletes what has expired, and does what the panel asks. `onChanged(text)` is told of a removal (for the activity log). */
export default function PhotoInbox({ user, onChanged }) {
  const [photos, setPhotos] = useState(undefined) // undefined: not heard yet
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const uid = user?.uid

  useEffect(() => {
    setPhotos(undefined); setError('')
    if (!uid) return undefined
    return watchPhotos(uid, (list) => { setPhotos(list); purgeExpired(uid, list).catch(() => {}) }, (e) => { setPhotos([]); setError(e?.code === 'permission-denied' ? 'Your phone’s photos can’t be shown with this account (it needs to be on one of the Test Bench’s teams), or the database rules for Photos aren’t published yet.' : (e?.message || 'Your phone’s photos can’t be shown.')) })
  }, [uid])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, []) // an expired photo goes from the list while it is open

  const list = useMemo(() => (photos ? visiblePhotos(photos, now) : photos), [photos, now])
  const load = useCallback((p) => loadPhoto(uid, p), [uid])
  const remove = useCallback(async (p) => { await deletePhoto(uid, p); onChanged?.('Removed a photo from the PC') }, [uid, onChanged])
  const removeAll = useCallback(async (all) => { for (const p of all) await deletePhoto(uid, p); onChanged?.(`Removed ${all.length} photo${all.length === 1 ? '' : 's'} from the PC`) }, [uid, onChanged])
  return <PhotoInboxView photos={list} error={error} now={now} load={load} onRemove={remove} onRemoveAll={removeAll} />
}

/** What the panel shows for a list of photos (undefined: not heard yet): separate from the watching so it can be looked at on its own.
    `load(photo)` gives a photo's Blob; `onRemove(photo)` and `onRemoveAll(list)` remove. */
export function PhotoInboxView({ photos, error = '', now = Date.now(), load, onRemove, onRemoveAll }) {
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [open, setOpen] = useState(null) // the photo shown large
  const [busy, setBusy] = useState('')
  const [toast, say] = useToast()
  const [confirmDialog, confirm] = useConfirm()

  const downloadAll = async () => {
    setBusy('Getting the photos…')
    try {
      const files = []
      for (const [i, p] of photos.entries()) { setBusy(`Getting photo ${i + 1} of ${photos.length}…`); files.push({ name: nameOf(p, i + 1), bytes: new Uint8Array(await (await load(p)).arrayBuffer()) }) }
      save(new Blob([makeZip(files)], { type: 'application/zip' }), `Photos from my phone ${new Date().toISOString().slice(0, 10)}.zip`)
    } catch (e) { say(e?.message || 'Couldn’t get the photos: try again') } finally { setBusy('') }
  }
  const clear = async () => {
    if (!await confirm({ title: `Remove all ${photos.length} photos?`, message: 'They are taken off the PC now, and can’t be got back. The copies on your phone are not touched.', confirmLabel: 'Remove them', danger: true })) return
    try { await onRemoveAll(photos); say('Removed') } catch { say('Couldn’t remove them: try again') }
  }

  return (
    <section className="tb-mac-inbox tb-photo-inbox card" aria-label="Photos from your phone">
      <div className="tb-mac-inbox-head">
        <div>
          <h2 className="tb-mac-inbox-title">Photos from your phone</h2>
          <p className="tb-mac-note">Photos you send from your phone, signed in as you, appear here by themselves and stay until they expire or you remove them.</p>
        </div>
        <Button variant="secondary" size="sm" iconLeft={<Smartphone size={14} aria-hidden="true" />} onClick={() => setPhoneOpen(true)}>Open on your phone</Button>
      </div>

      {error && <Alert tone="warning" title="Not available">{error}</Alert>}
      {photos === undefined && !error && <p className="tb-mac-note">Looking…</p>}
      {photos && photos.length === 0 && !error && <p className="tb-mac-note">No photos from your phone yet.</p>}

      {photos && photos.length > 0 && (
        <>
          <ul className="tb-photo-grid">
            {photos.map((p, i) => (
              <li key={p.id}>
                <button type="button" className="tb-photo-tile" onClick={() => setOpen(p)} aria-label={`Open ${nameOf(p, i + 1)}`}>
                  <img src={p.thumb} alt="" />
                </button>
                <span className="tb-photo-cap">{sentLabel(p.createdAt)} · {bytesLabel(p.bytes)}</span>
                <span className="tb-photo-cap tb-photo-keeps">{keepsLabel(p.expiresAt, now)}</span>
              </li>
            ))}
          </ul>
          <div className="tb-mac-actions">
            <Button iconLeft={busy ? <Spinner size={14} light /> : <Download size={15} aria-hidden="true" />} disabled={!!busy} onClick={downloadAll}>{busy || `Download all (${photos.length})`}</Button>
            <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} disabled={!!busy} onClick={clear}>Remove all</Button>
            <span className="tb-mac-note">{photos.length} photo{photos.length === 1 ? '' : 's'}, {bytesLabel(totalBytes(photos))}</span>
          </div>
        </>
      )}

      {open && <PhotoViewer photo={open} index={photos ? photos.findIndex((p) => p.id === open.id) + 1 : 1} now={now} load={load} onClose={() => setOpen(null)}
        onRemove={async () => { try { await onRemove(open); setOpen(null); say('Removed') } catch { say('Couldn’t remove it: try again') } }} say={say} />}
      {phoneOpen && <PhoneDialog url={photosLink(location.origin)} title="Open Photos on your phone" steps="On the phone, take photos or choose them, pick a size and how long to keep them, and press Send. They appear here by themselves. Keep patient details out of the photos." onClose={() => setPhoneOpen(false)} />}
      {confirmDialog}
      <Toast message={toast} />
    </section>
  )
}

/** One photo large, with Copy image, Download and Remove. */
function PhotoViewer({ photo, index, now, load, onClose, onRemove, say }) {
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState('')
  const name = nameOf(photo, index)

  useEffect(() => {
    let live = true
    setBlob(null); setUrl(''); setFailed('')
    load(photo).then((b) => { if (live) { setBlob(b); setUrl(URL.createObjectURL(b)) } }).catch((e) => { if (live) setFailed(e?.message || 'The photo couldn’t be opened.') })
    return () => { live = false }
  }, [photo.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const copyImage = async () => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(blob) })]) // the promise itself, so the click's permission still counts
      say('Image copied: paste it into an email or a document')
    } catch { say('This browser can’t copy a picture: use Download') }
  }

  return (
    <Dialog title={name} description={`Sent ${sentLabel(photo.createdAt)} · ${photo.w}×${photo.h} · ${bytesLabel(photo.bytes)} · ${keepsLabel(photo.expiresAt, now)}`} onClose={onClose} width={760}>
      <div className="tb-photo-view">
        {failed ? <Alert tone="warning" title="Not available">{failed}</Alert>
          : url ? <img src={url} alt={name} /> : <div className="tb-photo-wait"><Spinner size={28} /></div>}
        <div className="tb-mac-actions">
          <Button iconLeft={<Copy size={15} aria-hidden="true" />} disabled={!blob} onClick={copyImage}>Copy image</Button>
          <Button variant="secondary" iconLeft={<Download size={15} aria-hidden="true" />} disabled={!blob} onClick={() => save(blob, name)}>Download</Button>
          <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} onClick={onRemove}>Remove</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  )
}
