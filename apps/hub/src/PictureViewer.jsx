// The Enquiries picture viewer: a customer's attachment (often a screenshot with a wide white band
// under the page) shown inside the hub instead of in a bare browser tab. Opening it as a blob: address
// in a new tab was blocked by some phones' pop-up rules (the tab is opened after the file has loaded,
// so it no longer counts as a tap) and showed the picture tiny on black with the white margin intact.
// Here it opens in the page, cropped to what is on it, and can be zoomed and scrolled.
import { useEffect, useRef, useState } from 'react'
import { contentRect, scaleRect, worthTrimming } from './pictureTrim.js'

const SCAN_PX = 400    // the long side of the small copy that is searched for the margin
const MAX_PX = 4096    // the cropped picture is never bigger than this on its long side
const ZOOMS = [1, 1.5, 2, 3, 4]

/** The picture's own size, and a copy cut to its content if enough of it is empty margin. */
async function prepare(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('That picture can’t be shown here.'))
      i.src = url
    })
    const w = img.naturalWidth, h = img.naturalHeight
    const plain = { src: url, w, h, trimmed: false }
    try {
      const k = Math.min(1, SCAN_PX / Math.max(w, h))
      const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k))
      const small = document.createElement('canvas')
      small.width = sw; small.height = sh
      const sctx = small.getContext('2d', { willReadFrequently: true })
      sctx.drawImage(img, 0, 0, sw, sh)
      const rect = contentRect(sctx.getImageData(0, 0, sw, sh).data, sw, sh)
      if (!worthTrimming(rect, sw, sh)) return plain
      const full = scaleRect(rect, k, w, h)
      const out = Math.min(1, MAX_PX / Math.max(full.w, full.h))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(full.w * out); canvas.height = Math.round(full.h * out)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height) // see-through parts show white, not black
      ctx.drawImage(img, full.x, full.y, full.w, full.h, 0, 0, canvas.width, canvas.height)
      const cropped = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!cropped) return plain
      return { src: URL.createObjectURL(cropped), orig: url, w: canvas.width, h: canvas.height, trimmed: true } // `orig` kept for "Show whole picture"
    } catch (err) {
      console.error(err) // too big for this phone's canvas, say: show it whole
      return plain
    }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

/** `file` is { name, blob }. onClose is called by Esc, the Close button and a tap on the dark area. */
export default function PictureViewer({ file, onClose }) {
  const [pic, setPic] = useState(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [whole, setWhole] = useState(false) // show the uncropped picture
  const closeBtn = useRef(null)

  useEffect(() => {
    let dead = false, made = null
    setPic(null); setError(''); setZoom(1)
    const free = p => { URL.revokeObjectURL(p.src); if (p.orig) URL.revokeObjectURL(p.orig) }
    prepare(file.blob).then(p => { if (dead) { free(p); return } made = p; setPic(p) }).catch(e => !dead && setError(e.message))
    return () => { dead = true; if (made) free(made) }
  }, [file])

  useEffect(() => {
    const opener = document.activeElement
    closeBtn.current?.focus()
    const keys = e => {
      if (e.key === 'Escape') onClose()
      else if (e.key === '+' || e.key === '=') setZoom(z => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] || z)
      else if (e.key === '-') setZoom(z => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] || z)
      else if (e.key === '0') setZoom(1)
    }
    document.addEventListener('keydown', keys)
    const scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden' // the page behind must not scroll while this is open
    return () => { document.removeEventListener('keydown', keys); document.body.style.overflow = scroll; opener?.focus?.() }
  }, [])

  const step = d => setZoom(z => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + d))] ?? z)
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file.blob); a.download = file.name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
  const showWhole = whole && pic?.trimmed

  return (
    <div className="pv" role="dialog" aria-modal="true" aria-label={file.name}>
      <div className="pv-bar">
        <span className="pv-name">{file.name}</span>
        <div className="pv-actions">
          <button type="button" className="pv-btn" onClick={() => step(-1)} disabled={zoom === 1} aria-label="Zoom out">−</button>
          <button type="button" className="pv-btn" onClick={() => step(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in">+</button>
          {pic?.trimmed && <button type="button" className="pv-btn pv-text" aria-pressed={whole} onClick={() => { setWhole(x => !x); setZoom(1) }}>{whole ? 'Trim blank space' : 'Show whole picture'}</button>}
          <button type="button" className="pv-btn pv-text" onClick={download}>Download</button>
          <button type="button" ref={closeBtn} className="pv-btn pv-text pv-close" onClick={onClose}>Close</button>
        </div>
      </div>
      <div className="pv-stage" onClick={e => e.target === e.currentTarget && onClose()}>
        {!pic && !error && <span className="pv-note">Loading…</span>}
        {error && <span className="pv-note">{error} <button type="button" className="pv-link" onClick={download}>Download it instead</button></span>}
        {pic && (
          <img
            className="pv-img"
            src={showWhole ? pic.orig : pic.src}
            alt={file.name}
            style={zoom === 1 ? undefined : { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' }}
            onDoubleClick={() => setZoom(z => (z === 1 ? 2 : 1))}
          />
        )}
      </div>
    </div>
  )
}
