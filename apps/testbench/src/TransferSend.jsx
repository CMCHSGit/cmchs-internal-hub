/* "Send to your other devices" (Transfer, on the phone and on the PC): photos (taken, chosen, dropped or pasted as a screenshot), files and text,
   sent to the signed-in person's own inbox (transfer.js) to be picked up on their other devices, kept for a time they pick.

     Pictures   Take a photo (a phone) / Choose photos or screenshots (many), drop them on the box, or press Ctrl+V anywhere on the page with a
                screenshot copied. A size as Outlook offers (Small, Medium, Large, Original) with the real total before sending: the pictures are
                shrunk here, on this device, before anything is sent. An Original JPEG, PNG or WebP over 8 MB is sent as a file instead.
     Files      Choose files, or drop them. One file can be 1 GB; pictures and files waiting together can be 1 GB.
     Text       Type or paste in the box (or press Ctrl+V anywhere on the page with text copied), and Send text.
     Keep for   How long they stay: 1 day, 3 days, 1 week, 30 days. One choice for the pictures, the files and the text.

   `onSendPhoto(prepared, keepDays)`, `onSendFile(file, keepDays)` and `onSendText(text, keepDays)` send one (transfer-firebase.js); `onDone({ photos,
   files, notes })` is told when a send is finished (for the activity log: counts only). */
import { useEffect, useRef, useState } from 'react'
import { Camera, FileUp, ImagePlus, Send, X } from 'lucide-react'
import { Alert, Button, Spinner } from '../../../shared/ui/index.jsx'
import { DEFAULT_KEEP, DEFAULT_SIZE, KEEP, MAX_FILE_BYTES, MAX_PER_SEND, MAX_SHRINK_BYTES, SIZES, TEXT_MAX, bytesLabel, charsLabel, cleanName, cleanText, fileProblem, keepsLabel, keepUntil, screenshotName, sendsAsFile, sizeOf, textProblem, totalBytes } from './transfer.js'
import { preparePhoto, thumbOf } from './photoPrep.js'

const PREF = 'tb:photoSend' // this device's last choices: { size, keep }
const loadPref = () => { try { return JSON.parse(localStorage.getItem(PREF) || '{}') || {} } catch { return {} } }
const savePref = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)) } catch { /* not remembered */ } }

let nextId = 1
const isImage = (f) => /^image\//.test(f?.type || '')
const touchDevice = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

export default function TransferSend({ onSendPhoto, onSendFile, onSendText, onDone }) {
  const saved = useRef(loadPref())
  const touch = touchDevice()
  const [items, setItems] = useState([]) // pictures: [{ id, file, thumb }]
  const itemsRef = useRef([])
  itemsRef.current = items
  const [files, setFiles] = useState([]) // other files: [{ id, file }]
  const filesRef = useRef([])
  filesRef.current = files
  const [size, setSize] = useState(() => sizeOf(saved.current.size).id || DEFAULT_SIZE)
  const [keepDays, setKeepDays] = useState(() => (KEEP.some((k) => k.days === saved.current.keep) ? saved.current.keep : DEFAULT_KEEP))
  const [prepared, setPrepared] = useState({}) // `${id}:${size}` → the picture as it will be sent
  const [preparing, setPreparing] = useState(false)
  const [problem, setProblem] = useState('')
  const [progress, setProgress] = useState(null) // { n, of } while sending pictures
  const [done, setDone] = useState(null) // { text } after a send
  const [text, setText] = useState('')
  const [sendingText, setSendingText] = useState(false)
  const [sendingFiles, setSendingFiles] = useState(false)
  const [fileProgress, setFileProgress] = useState(null) // { n, of } while sending files
  const [over, setOver] = useState(false) // files are being dragged over the box
  const box = useRef(null)
  const token = useRef(0)

  useEffect(() => { savePref({ size, keep: keepDays }) }, [size, keepDays])

  // The pictures at the size picked, made one at a time (a phone photo or a big screen is large): the total shown is what will really be sent.
  useEffect(() => {
    const mine = ++token.current
    const todo = items.filter((it) => !prepared[`${it.id}:${size}`])
    if (!todo.length) { setPreparing(false); return undefined }
    setPreparing(true)
    ;(async () => {
      for (const it of todo) {
        if (mine !== token.current) return
        try {
          if (!sendsAsFile(it.file, size) && it.file.size > MAX_SHRINK_BYTES) {
            throw new Error(`${cleanName(it.file.name) || 'That photo'} is ${bytesLabel(it.file.size)}. Choose Original size to send it as a file, or pick a smaller picture.`)
          }
          if (sendsAsFile(it.file, size)) {
            const why = fileProblem(it.file.size, cleanName(it.file.name) || 'That photo')
            if (why) throw new Error(why)
            if (mine !== token.current) return
            setPrepared((m) => ({ ...m, [`${it.id}:${size}`]: { passthrough: true, bytes: it.file.size } }))
            continue
          }
          const p = await preparePhoto(it.file, size)
          if (mine !== token.current) return
          setPrepared((m) => ({ ...m, [`${it.id}:${size}`]: { ...p, size } }))
        } catch (e) {
          if (mine !== token.current) return
          setProblem(e?.message || 'A picture couldn’t be made smaller.')
          setItems((l) => l.filter((x) => x.id !== it.id))
        }
      }
      if (mine === token.current) setPreparing(false)
    })()
    return () => { token.current++ }
  }, [items, size]) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(fileList) {
    const files = [...(fileList || [])].filter(isImage)
    if (!files.length) return
    setProblem(''); setDone(null)
    const room = MAX_PER_SEND - itemsRef.current.length
    if (files.length > room) setProblem(room > 0 ? `Up to ${MAX_PER_SEND} pictures at a time: the first ${room} were added.` : `Up to ${MAX_PER_SEND} pictures at a time: send these first.`)
    const added = []
    for (const [i, f] of files.slice(0, Math.max(0, room)).entries()) {
      // a screenshot pasted from the clipboard is always called "image.png": give it a name that says what it is
      const file = !f.name || /^image\.\w+$/i.test(f.name) ? new File([f], screenshotName(Date.now(), itemsRef.current.length + i + 1), { type: f.type }) : f
      try { const { thumb } = await thumbOf(file); added.push({ id: nextId++, file, thumb }) } catch (e) { setProblem(e?.message || `${file.name || 'A file'} couldn’t be opened.`) }
    }
    if (added.length) setItems((l) => [...l, ...added])
  }

  function addFiles(list) {
    const incoming = [...(list || [])]
    if (!incoming.length) return
    setProblem(''); setDone(null)
    const room = MAX_PER_SEND - filesRef.current.length
    if (incoming.length > room) setProblem(room > 0 ? `Up to ${MAX_PER_SEND} files at a time: the first ${room} were added.` : `Up to ${MAX_PER_SEND} files at a time: send these first.`)
    const added = []
    for (const f of incoming.slice(0, Math.max(0, room))) {
      const name = cleanName(f.name) || 'That file'
      const why = fileProblem(f.size, name)
      if (why) { setProblem(why); continue }
      added.push({ id: nextId++, file: f })
    }
    if (added.length) setFiles((l) => [...l, ...added])
  }

  function acceptFiles(fileList) {
    const all = [...(fileList || [])]
    const images = all.filter(isImage)
    const rest = all.filter((f) => f && !isImage(f))
    if (images.length) add(images)
    if (rest.length) addFiles(rest)
  }

  // Ctrl+V anywhere on the tab: a copied screenshot becomes a picture to send; copied text goes in the text box (unless you are typing somewhere).
  const addRef = useRef(add)
  addRef.current = add
  useEffect(() => {
    const onPaste = (e) => {
      const cd = e.clipboardData
      if (!cd) return
      const pics = [...(cd.files || [])].filter(isImage)
      if (pics.length) { e.preventDefault(); addRef.current(pics); return }
      const t = cd.getData('text/plain')
      const el = document.activeElement
      const typing = el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable)
      if (t && !typing) { e.preventDefault(); setText((prev) => (prev ? `${prev}\n${t}` : t)); setDone(null); box.current?.focus() }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  const ready = items.length > 0 && items.every((it) => prepared[`${it.id}:${size}`])
  const total = totalBytes(items.map((it) => prepared[`${it.id}:${size}`]).filter(Boolean))
  const busy = !!progress || sendingText || sendingFiles || !!fileProgress
  const until = keepsLabel(keepUntil(keepDays)).replace('Kept', 'kept')

  async function sendPictures() {
    setProblem(''); setDone(null)
    const list = items.slice()
    let photos = 0
    let filesSent = 0
    try {
      for (const [i, it] of list.entries()) {
        setProgress({ n: i + 1, of: list.length })
        const made = prepared[`${it.id}:${size}`]
        if (made?.passthrough) {
          if (!onSendFile) throw new Error('Sign in to the hub to send files to your other devices.')
          await onSendFile(it.file, keepDays)
          filesSent++
        } else {
          await onSendPhoto(made, keepDays)
          photos++
        }
        setItems((l) => l.filter((x) => x.id !== it.id))
      }
      const bits = [photos && `${photos} picture${photos === 1 ? '' : 's'}`, filesSent && `${filesSent} file${filesSent === 1 ? '' : 's'}`].filter(Boolean)
      setDone({ text: `Sent ${bits.join(' and ')} to your other devices, ${until}.` })
      setPrepared({})
    } catch (e) {
      setProblem(`${photos + filesSent ? `${photos + filesSent} of ${list.length} sent. ` : ''}${e?.message || 'It couldn’t be sent.'}`)
    } finally {
      setProgress(null)
      if (photos || filesSent) onDone?.({ photos, notes: 0, files: filesSent })
    }
  }

  async function sendFiles() {
    setProblem(''); setDone(null)
    const list = files.slice()
    let sent = 0
    setSendingFiles(true)
    try {
      for (const [i, it] of list.entries()) {
        setFileProgress({ n: i + 1, of: list.length })
        if (!onSendFile) throw new Error('Sign in to the hub to send files to your other devices.')
        await onSendFile(it.file, keepDays)
        sent++
        setFiles((l) => l.filter((x) => x.id !== it.id))
      }
      setDone({ text: `Sent ${sent} file${sent === 1 ? '' : 's'} to your other devices, ${until}.` })
    } catch (e) {
      setProblem(`${sent ? `${sent} of ${list.length} sent. ` : ''}${e?.message || 'It couldn’t be sent.'}`)
    } finally {
      setFileProgress(null)
      setSendingFiles(false)
      if (sent) onDone?.({ photos: 0, notes: 0, files: sent })
    }
  }

  async function sendNote() {
    setProblem(''); setDone(null)
    const why = textProblem(text)
    if (why) { setProblem(why); return }
    setSendingText(true)
    try {
      await onSendText(text, keepDays)
      setText('')
      setDone({ text: `Sent the text to your other devices, ${until}.` })
      onDone?.({ photos: 0, notes: 1 })
    } catch (e) { setProblem(e?.message || 'It couldn’t be sent.') } finally { setSendingText(false) }
  }

  const clean = cleanText(text)
  return (
    <section
      className={`tb-photo-send card${over ? ' is-over' : ''}`} aria-label="Send to your other devices"
      onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); if (e.dataTransfer?.files?.length) { e.preventDefault(); acceptFiles(e.dataTransfer.files) } }}
    >
      <h2 className="tb-mac-inbox-title">Send to your other devices</h2>
      <p className="tb-mac-note">
        {touch ? 'Take photos, choose photos or files, or type or paste text. On Android, share from another app into Internal Hub and it sends itself. It goes to Transfer on your PC, where you are signed in.'
          : 'Choose pictures or files, drop them here or press Ctrl+V to paste a screenshot, or type or paste text. It goes to Transfer on your phone (and anywhere else you are signed in).'}
        {' '}Keep patient details and passwords out of it.
      </p>

      <label className="field"><span className="field-label">Keep for</span>
        <select className="input" value={keepDays} disabled={busy} onChange={(e) => setKeepDays(+e.target.value)}>
          {KEEP.map((k) => <option key={k.days} value={k.days}>{k.label}</option>)}
        </select>
      </label>
      <p className="tb-mac-note">It is removed by itself after that ({until}). You can remove it sooner.</p>

      <h3 className="tb-transfer-sub">Pictures</h3>
      <div className="tb-mac-actions">
        {touch && (
          <label className="btn btn-primary">
            <Camera size={16} aria-hidden="true" /> Take a photo
            <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = '' }) }} />
          </label>
        )}
        <label className={`btn ${touch ? 'btn-secondary' : 'btn-primary'}`}>
          <ImagePlus size={16} aria-hidden="true" /> {touch ? 'Choose photos' : 'Choose pictures'}
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = '' }) }} />
        </label>
        <label className="btn btn-secondary">
          <FileUp size={16} aria-hidden="true" /> Choose files
          <input type="file" multiple hidden disabled={busy} onChange={(e) => { const f = e.target.files; acceptFiles(f); e.target.value = '' }} />
        </label>
      </div>
      {!touch && <p className="tb-mac-note tb-transfer-drop">Or drop pictures here, or press <kbd>Ctrl</kbd>+<kbd>V</kbd> with a screenshot copied (Win+Shift+S).</p>}

      {items.length > 0 && (
        <>
          <ul className="tb-photo-picked" aria-label="Pictures to send">
            {items.map((it) => (
              <li key={it.id} className="tb-photo-chip">
                <img src={it.thumb} alt={it.file.name || 'A picture'} />
                {!busy && <button type="button" className="tb-photo-x" aria-label={`Take ${it.file.name || 'this picture'} out`} onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}><X size={14} aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>

          <fieldset className="tb-photo-sizes" disabled={busy}>
            <legend className="field-label">Picture size</legend>
            {SIZES.map((s) => (
              <label key={s.id} className={`tb-photo-size${size === s.id ? ' is-on' : ''}`}>
                <input type="radio" name="photo-size" value={s.id} checked={size === s.id} onChange={() => setSize(s.id)} />
                <span><strong>{s.label}</strong>{s.px ? ` · ${s.px} px` : ''}<small>{s.note}</small></span>
              </label>
            ))}
          </fieldset>
          <p className="tb-mac-note" role="status">
            {preparing || !ready ? <><Spinner size={14} /> Getting {items.length === 1 ? 'the picture' : `${items.length} pictures`} ready…</> : <>{items.length} picture{items.length === 1 ? '' : 's'}, about <strong>{bytesLabel(total)}</strong> at {sizeOf(size).label.toLowerCase()}.</>}
          </p>

          <div className="tb-mac-actions">
            <Button iconLeft={<Send size={16} />} disabled={!ready || busy || !onSendPhoto} onClick={sendPictures}>{progress ? `Sending ${progress.n} of ${progress.of}…` : `Send ${items.length === 1 ? '1 picture' : `${items.length} pictures`}`}</Button>
            {!busy && <Button variant="ghost" onClick={() => { setItems([]); setProblem('') }}>Clear</Button>}
          </div>
        </>
      )}

      <h3 className="tb-transfer-sub">Files</h3>
      <p className="tb-mac-note">A file can be up to {bytesLabel(MAX_FILE_BYTES)}. Pictures and files waiting for you, together, can be up to {bytesLabel(MAX_FILE_BYTES)}.</p>
      {files.length > 0 && (
        <>
          <ul className="tb-file-picked" aria-label="Files to send">
            {files.map((it) => (
              <li key={it.id} className="tb-file-row">
                <span>{cleanName(it.file.name) || 'file'} · {bytesLabel(it.file.size)}</span>
                {!busy && <button type="button" className="tb-photo-x tb-file-x" aria-label={`Take ${it.file.name || 'this file'} out`} onClick={() => setFiles((l) => l.filter((x) => x.id !== it.id))}><X size={14} aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
          <div className="tb-mac-actions">
            <Button iconLeft={<Send size={16} />} disabled={busy || !onSendFile} onClick={sendFiles}>{fileProgress ? `Sending ${fileProgress.n} of ${fileProgress.of}…` : `Send ${files.length === 1 ? '1 file' : `${files.length} files`}`}</Button>
            {!busy && <Button variant="ghost" onClick={() => { setFiles([]); setProblem('') }}>Clear</Button>}
          </div>
        </>
      )}

      <h3 className="tb-transfer-sub">Text</h3>
      <label className="field"><span className="field-label">Text to send</span>
        <textarea ref={box} className="input tb-transfer-text" rows={3} value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
          placeholder={touch ? 'Type or paste a link, a number, a note…' : 'Type or paste a link, a command, a note… (it is kept as typed)'} spellCheck={false} autoCapitalize="off" />
      </label>
      <div className="tb-mac-actions">
        <Button iconLeft={<Send size={16} />} disabled={!clean || busy || !onSendText} onClick={sendNote}>{sendingText ? 'Sending…' : 'Send text'}</Button>
        {clean.length > TEXT_MAX * 0.8 && <span className="tb-mac-note">{charsLabel(clean.length)} of {TEXT_MAX.toLocaleString('en-NZ')}</span>}
        {text && !busy && <Button variant="ghost" onClick={() => setText('')}>Clear</Button>}
      </div>

      {problem && <Alert tone="warning" title="Check this">{problem}</Alert>}
      {done && <Alert tone="success" title="Sent">{done.text}</Alert>}
      {(!onSendPhoto || !onSendFile || !onSendText) && <p className="tb-mac-note">Sign in to the hub to send to your other devices.</p>}
    </section>
  )
}
