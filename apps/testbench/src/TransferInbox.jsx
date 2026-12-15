/* "Sent to your devices", at the top of the Transfer tab on the PC and on the phone: what the signed-in person sent from any of their devices
   (TransferSend.jsx), newest first, live, until it expires or is removed. A picture opens large: copy it to paste into an email or a document, share or
   download it, remove it. A note shows its first lines: copy it, open it whole, remove it. Download all makes a zip (the notes as .txt files).
   Only their own: transfer.js. What has expired is hidden at once and deleted. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Download, Share2, Smartphone, Trash2 } from 'lucide-react'
import { Alert, Button, Dialog, Spinner, Toast, useConfirm, useToast } from '../../../shared/ui/index.jsx'
import PhoneDialog from './PhoneLink.jsx'
import { bytesLabel, charsLabel, fromLabel, keepsLabel, kindOf, linkParts, nameOf, previewOf, sentLabel, totalBytes, transferLink, visibleItems } from './transfer.js'
import { deleteItem, loadItem, purgeExpired, watchItems } from './transfer-firebase.js'
import { copyText } from './clipboard.js'
import { pngOf } from './photoPrep.js'
import { makeZip } from './zip.js'

const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }

/** The person's items, live: watches them, hides and deletes what has expired, and does what the panel asks. `onChanged(text)` is told of a removal (for the activity log). */
export default function TransferInbox({ user, onChanged }) {
  const [items, setItems] = useState(undefined) // undefined: not heard yet
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const uid = user?.uid

  useEffect(() => {
    setItems(undefined); setError('')
    if (!uid) return undefined
    return watchItems(uid, (list) => { setItems(list); purgeExpired(uid, list).catch(() => {}) }, (e) => { setItems([]); setError(e?.code === 'permission-denied' ? 'What you sent can’t be shown with this account, or the database rules for Transfer aren’t published yet.' : (e?.message || 'What you sent can’t be shown.')) })
  }, [uid])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, []) // an expired item goes from the list while it is open

  const list = useMemo(() => (items ? visibleItems(items, now) : items), [items, now])
  const load = useCallback((p) => loadItem(uid, p), [uid])
  const remove = useCallback(async (p) => {
    await deleteItem(uid, p)
    const what = kindOf(p) === 'text' ? 'a note' : kindOf(p) === 'file' ? 'a file' : 'a picture'
    onChanged?.(`Removed ${what} from the transfer list`)
  }, [uid, onChanged])
  const removeAll = useCallback(async (all) => { for (const p of all) await deleteItem(uid, p); onChanged?.(`Removed ${all.length} item${all.length === 1 ? '' : 's'} from the transfer list`) }, [uid, onChanged])
  return <TransferInboxView items={list} error={error} now={now} load={load} onRemove={remove} onRemoveAll={removeAll} />
}

/** What the panel shows for a list of items (undefined: not heard yet): separate from the watching so it can be looked at on its own.
    `load(item)` gives a picture's Blob; `onRemove(item)` and `onRemoveAll(list)` remove. */
export function TransferInboxView({ items, error = '', now = Date.now(), load, onRemove, onRemoveAll }) {
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [open, setOpen] = useState(null) // the item shown whole
  const [busy, setBusy] = useState('')
  const [toast, say] = useToast()
  const [confirmDialog, confirm] = useConfirm()
  const held = (items || []).filter((p) => kindOf(p) !== 'text')

  const copyNote = async (p) => say((await copyText(p.text)) ? 'Copied' : 'Couldn’t copy: open it and select the text')
  const downloadAll = async () => {
    setBusy('Getting them…')
    try {
      const files = []
      const enc = new TextEncoder()
      for (const [i, p] of items.entries()) {
        setBusy(`Getting ${i + 1} of ${items.length}…`)
        files.push({ name: nameOf(p, i + 1), bytes: kindOf(p) === 'text' ? enc.encode(p.text) : new Uint8Array(await (await load(p)).arrayBuffer()) })
      }
      save(new Blob([makeZip(files)], { type: 'application/zip' }), `Sent to my devices ${new Date().toISOString().slice(0, 10)}.zip`)
    } catch (e) { say(e?.message || 'Couldn’t get them: try again') } finally { setBusy('') }
  }
  const clear = async () => {
    if (!await confirm({ title: `Remove all ${items.length} items?`, message: 'They are taken off all your devices now, and can’t be got back.', confirmLabel: 'Remove them', danger: true })) return
    try { await onRemoveAll(items); say('Removed') } catch { say('Couldn’t remove them: try again') }
  }

  return (
    <section className="tb-mac-inbox tb-photo-inbox card" aria-label="Sent to your devices">
      <div className="tb-mac-inbox-head">
        <div>
          <h2 className="tb-mac-inbox-title">Sent to your devices</h2>
          <p className="tb-mac-note">What you send from any device where you are signed in as you appears here by itself, on all of them, and stays until it expires or you remove it.</p>
        </div>
        {!(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) && ( // a QR code for the phone is for the PC to show
          <Button variant="secondary" size="sm" iconLeft={<Smartphone size={14} aria-hidden="true" />} onClick={() => setPhoneOpen(true)}>Open on your phone</Button>
        )}
      </div>

      {error && <Alert tone="warning" title="Not available">{error}</Alert>}
      {items === undefined && !error && <p className="tb-mac-note">Looking…</p>}
      {items && items.length === 0 && !error && <p className="tb-mac-note">Nothing sent yet.</p>}

      {items && items.length > 0 && (
        <>
          <ul className="tb-photo-grid">
            {items.map((p, i) => (
              <li key={p.id}>
                {kindOf(p) === 'text' ? (
                  <button type="button" className="tb-photo-tile tb-note-tile" onClick={() => setOpen(p)} aria-label="Open this text">
                    <span>{previewOf(p.text)}</span>
                  </button>
                ) : kindOf(p) === 'file' ? (
                  <button type="button" className="tb-photo-tile tb-file-tile" onClick={() => setOpen(p)} aria-label={`Open ${nameOf(p, i + 1)}`}>
                    <span>{nameOf(p, i + 1)}</span>
                  </button>
                ) : (
                  <button type="button" className="tb-photo-tile" onClick={() => setOpen(p)} aria-label={`Open ${nameOf(p, i + 1)}`}>
                    <img src={p.thumb} alt="" />
                  </button>
                )}
                <span className="tb-photo-cap">{sentLabel(p.createdAt)} · {kindOf(p) === 'text' ? charsLabel(p.text.length) : bytesLabel(p.bytes)}{fromLabel(p.from) ? ` · ${fromLabel(p.from)}` : ''}</span>
                <span className="tb-photo-cap tb-photo-keeps">{keepsLabel(p.expiresAt, now)}</span>
                {kindOf(p) === 'text' && <Button variant="ghost" size="sm" iconLeft={<Copy size={14} aria-hidden="true" />} onClick={() => copyNote(p)}>Copy text</Button>}
              </li>
            ))}
          </ul>
          <div className="tb-mac-actions">
            <Button iconLeft={busy ? <Spinner size={14} light /> : <Download size={15} aria-hidden="true" />} disabled={!!busy} onClick={downloadAll}>{busy || `Download all (${items.length})`}</Button>
            <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} disabled={!!busy} onClick={clear}>Remove all</Button>
            <span className="tb-mac-note">{items.length} item{items.length === 1 ? '' : 's'}{held.length ? `, ${bytesLabel(totalBytes(held))}` : ''}</span>
          </div>
        </>
      )}

      {open && (kindOf(open) === 'text'
        ? <NoteViewer item={open} now={now} onClose={() => setOpen(null)} say={say}
          onRemove={async () => { try { await onRemove(open); setOpen(null); say('Removed') } catch { say('Couldn’t remove it: try again') } }} />
        : kindOf(open) === 'file'
          ? <FileViewer item={open} index={items ? items.findIndex((p) => p.id === open.id) + 1 : 1} now={now} load={load} onClose={() => setOpen(null)}
            onRemove={async () => { try { await onRemove(open); setOpen(null); say('Removed') } catch { say('Couldn’t remove it: try again') } }} say={say} />
          : <PictureViewer item={open} index={items ? items.findIndex((p) => p.id === open.id) + 1 : 1} now={now} load={load} onClose={() => setOpen(null)}
            onRemove={async () => { try { await onRemove(open); setOpen(null); say('Removed') } catch { say('Couldn’t remove it: try again') } }} say={say} />)}
      {phoneOpen && <PhoneDialog url={transferLink(location.origin)} title="Open Transfer on your phone" steps="On the phone, take a photo, choose photos or files, or type or paste text, pick how long to keep it, and send. On Android you can also share into Internal Hub from another app. It appears here by itself. Keep patient details and passwords out of it." onClose={() => setPhoneOpen(false)} />}
      {confirmDialog}
      <Toast message={toast} />
    </section>
  )
}

const PREVIEW_BYTES = 15 * 1024 * 1024

/** One file: Download and Remove. A small picture stored as a file is shown too; a large file is not loaded until Download. */
function FileViewer({ item, index, now, load, onClose, onRemove, say }) {
  const name = nameOf(item, index)
  const preview = /^image\//.test(item.type || '') && item.bytes > 0 && item.bytes <= PREVIEW_BYTES
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!preview) return undefined
    let live = true
    setBlob(null); setUrl(''); setFailed('')
    load(item).then((b) => { if (live) { setBlob(b); setUrl(URL.createObjectURL(b)) } }).catch((e) => { if (live) setFailed(e?.message || 'The file couldn’t be opened.') })
    return () => { live = false }
  }, [item.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const download = async () => {
    setBusy(true)
    try { save(blob || await load(item), name) } catch (e) { say(e?.message || 'Couldn’t download it: try again') } finally { setBusy(false) }
  }

  return (
    <Dialog title={name} description={`Sent ${sentLabel(item.createdAt)}${fromLabel(item.from) ? `, ${fromLabel(item.from)}` : ''} · ${bytesLabel(item.bytes)} · ${keepsLabel(item.expiresAt, now)}`} onClose={onClose} width={640}>
      <div className="tb-photo-view">
        {failed ? <Alert tone="warning" title="Not available">{failed}</Alert>
          : url ? <img src={url} alt={name} /> : preview ? <div className="tb-photo-wait"><Spinner size={28} /></div> : <p className="tb-mac-note">{name}</p>}
        <div className="tb-mac-actions">
          <Button iconLeft={busy ? <Spinner size={14} light /> : <Download size={15} aria-hidden="true" />} disabled={busy} onClick={download}>{busy ? 'Getting it…' : 'Download'}</Button>
          <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} onClick={onRemove}>Remove</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** One picture large, with Copy image, Share (where the device can), Download and Remove. */
function PictureViewer({ item, index, now, load, onClose, onRemove, say }) {
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState('')
  const name = nameOf(item, index)

  useEffect(() => {
    let live = true
    setBlob(null); setUrl(''); setFailed('')
    load(item).then((b) => { if (live) { setBlob(b); setUrl(URL.createObjectURL(b)) } }).catch((e) => { if (live) setFailed(e?.message || 'The picture couldn’t be opened.') })
    return () => { live = false }
  }, [item.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const canShare = !!blob && typeof navigator.canShare === 'function' && (() => { try { return navigator.canShare({ files: [new File([blob], name, { type: blob.type })] }) } catch { return false } })()
  const share = async () => { try { await navigator.share({ files: [new File([blob], name, { type: blob.type })] }) } catch (e) { if (e?.name !== 'AbortError') say('Couldn’t share it: use Download') } }
  const copyImage = async () => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(blob) })]) // the promise itself, so the click's permission still counts
      say('Image copied: paste it into an email or a document')
    } catch { say('This browser can’t copy a picture: use Download') }
  }

  return (
    <Dialog title={name} description={`Sent ${sentLabel(item.createdAt)}${fromLabel(item.from) ? `, ${fromLabel(item.from)}` : ''} · ${item.w}×${item.h} · ${bytesLabel(item.bytes)} · ${keepsLabel(item.expiresAt, now)}`} onClose={onClose} width={760}>
      <div className="tb-photo-view">
        {failed ? <Alert tone="warning" title="Not available">{failed}</Alert>
          : url ? <img src={url} alt={name} /> : <div className="tb-photo-wait"><Spinner size={28} /></div>}
        <div className="tb-mac-actions">
          {canShare && <Button iconLeft={<Share2 size={15} aria-hidden="true" />} onClick={share}>Share or save</Button>}
          <Button variant={canShare ? 'secondary' : 'primary'} iconLeft={<Copy size={15} aria-hidden="true" />} disabled={!blob} onClick={copyImage}>Copy image</Button>
          <Button variant="secondary" iconLeft={<Download size={15} aria-hidden="true" />} disabled={!blob} onClick={() => save(blob, name)}>Download</Button>
          <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} onClick={onRemove}>Remove</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** One note whole, to read, select, copy or remove. */
function NoteViewer({ item, now, onClose, onRemove, say }) {
  const copy = async () => say((await copyText(item.text)) ? 'Copied' : 'Couldn’t copy: select the text and copy it')
  return (
    <Dialog title="Text" description={`Sent ${sentLabel(item.createdAt)}${fromLabel(item.from) ? `, ${fromLabel(item.from)}` : ''} · ${charsLabel(item.text.length)} · ${keepsLabel(item.expiresAt, now)}`} onClose={onClose} width={640}>
      <div className="tb-photo-view">
        <pre className="tb-note-full">{linkParts(item.text).map((s, i) => (s.url ? <a key={i} href={s.url} target="_blank" rel="noopener noreferrer">{s.text}</a> : <span key={i}>{s.text}</span>))}</pre>
        <div className="tb-mac-actions">
          <Button iconLeft={<Copy size={15} aria-hidden="true" />} onClick={copy}>Copy text</Button>
          <Button variant="ghost" iconLeft={<Trash2 size={15} aria-hidden="true" />} onClick={onRemove}>Remove</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  )
}
