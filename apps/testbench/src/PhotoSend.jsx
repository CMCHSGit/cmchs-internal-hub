/* "Send photos to your PC" (the Test Bench's Photos tab, on the phone): take photos or choose them from the library (one or many), pick a size
   as Outlook offers (Small, Medium, Large, Original), pick how long they are kept on the PC, and send. Whoever is signed in on the phone sends to
   their own Photos tab on the PC where they are signed in (photoInbox.js). The photos are shrunk here on the phone, before anything is sent.
   `onSend(prepared, keepDays)` sends one (photoInbox-firebase.js sendPhoto); `onDone(count)` is told when a send is finished. */
import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, Send, X } from 'lucide-react'
import { Alert, Button, Spinner } from '../../../shared/ui/index.jsx'
import { DEFAULT_KEEP, DEFAULT_SIZE, KEEP, MAX_PER_SEND, SIZES, bytesLabel, keepsLabel, keepUntil, sizeOf, totalBytes } from './photoInbox.js'
import { preparePhoto, thumbOf } from './photoPrep.js'

const PREF = 'tb:photoSend' // this phone's last choices: { size, keep }
const loadPref = () => { try { return JSON.parse(localStorage.getItem(PREF) || '{}') || {} } catch { return {} } }
const savePref = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)) } catch { /* not remembered */ } }

let nextId = 1

export default function PhotoSend({ onSend, onDone }) {
  const saved = useRef(loadPref())
  const [items, setItems] = useState([]) // [{ id, file, thumb }]
  const [size, setSize] = useState(() => sizeOf(saved.current.size).id || DEFAULT_SIZE)
  const [keepDays, setKeepDays] = useState(() => (KEEP.some((k) => k.days === saved.current.keep) ? saved.current.keep : DEFAULT_KEEP))
  const [prepared, setPrepared] = useState({}) // `${id}:${size}` → the photo as it will be sent
  const [preparing, setPreparing] = useState(false)
  const [problem, setProblem] = useState('')
  const [progress, setProgress] = useState(null) // { n, of } while sending
  const [done, setDone] = useState(null) // { count, until } after a send
  const token = useRef(0)

  useEffect(() => { savePref({ size, keep: keepDays }) }, [size, keepDays])

  // The photos at the size picked, made one at a time (a phone photo is big): the total shown is what will really be sent.
  useEffect(() => {
    const mine = ++token.current
    const todo = items.filter((it) => !prepared[`${it.id}:${size}`])
    if (!todo.length) { setPreparing(false); return undefined }
    setPreparing(true)
    ;(async () => {
      for (const it of todo) {
        if (mine !== token.current) return
        try {
          const p = await preparePhoto(it.file, size)
          if (mine !== token.current) return
          setPrepared((m) => ({ ...m, [`${it.id}:${size}`]: { ...p, size } }))
        } catch (e) {
          if (mine !== token.current) return
          setProblem(e?.message || 'A photo couldn’t be made smaller.')
          setItems((l) => l.filter((x) => x.id !== it.id))
        }
      }
      if (mine === token.current) setPreparing(false)
    })()
    return () => { token.current++ }
  }, [items, size]) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(fileList) {
    const files = [...(fileList || [])]
    if (!files.length) return
    setProblem(''); setDone(null)
    const room = MAX_PER_SEND - items.length
    if (files.length > room) setProblem(room > 0 ? `Up to ${MAX_PER_SEND} photos at a time: the first ${room} were added.` : `Up to ${MAX_PER_SEND} photos at a time: send these first.`)
    const added = []
    for (const file of files.slice(0, Math.max(0, room))) {
      try { const { thumb } = await thumbOf(file); added.push({ id: nextId++, file, thumb }) } catch (e) { setProblem(e?.message || `${file.name || 'A file'} couldn’t be opened.`) }
    }
    if (added.length) setItems((l) => [...l, ...added])
  }

  const ready = items.length > 0 && items.every((it) => prepared[`${it.id}:${size}`])
  const total = totalBytes(items.map((it) => prepared[`${it.id}:${size}`]).filter(Boolean))

  async function send() {
    setProblem(''); setDone(null)
    const list = items.slice()
    let sent = 0
    try {
      for (const [i, it] of list.entries()) {
        setProgress({ n: i + 1, of: list.length })
        await onSend(prepared[`${it.id}:${size}`], keepDays)
        sent++
        setItems((l) => l.filter((x) => x.id !== it.id))
      }
      setDone({ count: sent, until: keepUntil(keepDays) })
      setPrepared({})
    } catch (e) {
      setProblem(`${sent ? `${sent} of ${list.length} sent. ` : ''}${e?.message || 'It couldn’t be sent.'}`)
    } finally {
      setProgress(null)
      if (sent) onDone?.(sent)
    }
  }

  const busy = !!progress
  return (
    <section className="tb-photo-send card" aria-label="Send photos to your PC">
      <h2 className="tb-mac-inbox-title">Send photos to your PC</h2>
      <p className="tb-mac-note">Take photos or choose them from this phone. They go to your Photos tab on the PC where you are signed in. Keep patient details out of the photos.</p>

      <div className="tb-mac-actions">
        <label className="btn btn-primary">
          <Camera size={16} aria-hidden="true" /> Take a photo
          <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = '' }) }} />
        </label>
        <label className="btn btn-secondary">
          <ImagePlus size={16} aria-hidden="true" /> Choose photos
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = '' }) }} />
        </label>
      </div>

      {problem && <Alert tone="warning" title="Check this">{problem}</Alert>}

      {items.length > 0 && (
        <>
          <ul className="tb-photo-picked" aria-label="Photos to send">
            {items.map((it) => (
              <li key={it.id} className="tb-photo-chip">
                <img src={it.thumb} alt={it.file.name || 'A photo'} />
                {!busy && <button type="button" className="tb-photo-x" aria-label={`Take ${it.file.name || 'this photo'} out`} onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}><X size={14} aria-hidden="true" /></button>}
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
            {preparing || !ready ? <><Spinner size={14} /> Getting {items.length === 1 ? 'the photo' : `${items.length} photos`} ready…</> : <>{items.length} photo{items.length === 1 ? '' : 's'}, about <strong>{bytesLabel(total)}</strong> at {sizeOf(size).label.toLowerCase()}.</>}
          </p>

          <label className="field"><span className="field-label">Keep on the PC for</span>
            <select className="input" value={keepDays} disabled={busy} onChange={(e) => setKeepDays(+e.target.value)}>
              {KEEP.map((k) => <option key={k.days} value={k.days}>{k.label}</option>)}
            </select>
          </label>
          <p className="tb-mac-note">They are removed by themselves after that ({keepsLabel(keepUntil(keepDays)).replace('Kept', 'kept')}). You can remove them sooner on the PC.</p>

          <div className="tb-mac-actions">
            <Button iconLeft={<Send size={16} />} disabled={!ready || busy || !onSend} onClick={send}>{busy ? `Sending ${progress.n} of ${progress.of}…` : `Send ${items.length === 1 ? '1 photo' : `${items.length} photos`} to my PC`}</Button>
            {!busy && <Button variant="ghost" onClick={() => { setItems([]); setProblem('') }}>Clear</Button>}
          </div>
          {!onSend && <p className="tb-mac-note">Sign in to the hub to send photos to your PC.</p>}
        </>
      )}

      {done && <Alert tone="success" title={`Sent ${done.count} photo${done.count === 1 ? '' : 's'} to your PC`}>They are in your Photos tab there, {keepsLabel(done.until).replace('Kept', 'kept')}.</Alert>}
    </section>
  )
}
