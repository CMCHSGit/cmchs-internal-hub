/* The camera reading QR codes (old: openQR on the desktop, mpOpenScan on
   the phone): the back camera, read with the browser's own BarcodeDetector
   where it has one (Android Chrome, desktop Chrome), else jsQR (iPhone,
   Firefox), several times a second. The same code read again within
   2.5 seconds is ignored, so holding a label in view counts it once.
   Each read buzzes, or beeps where the phone can't buzz (iPhones), as the
   old phone did. If the camera can't run here (but wasn't refused), a photo
   of the code can be taken instead and read the same way (old: handleNativeQR).
   With `barcodes` it reads makers' barcodes too (Code 128, Data Matrix ...: a
   serial number on a device's label), with ZXing where there's no
   BarcodeDetector (iPhones), as the Checklists scanner does; onCode then also
   gets every code read, so the caller can pick the right one. A serial
   number's barcode is small, so in that mode the camera is asked for its
   sharpest picture (1080p, focusing all the time), zoomed in 2× where the
   phone allows it (held further back, where it can focus), with a torch
   button where it has one; a guide box shows where to hold the barcode and
   only what's in it is read: on iPhones the box is cut from the full-detail
   picture (scan-area.js). "Take a photo instead" is always there: the phone's
   own camera focuses closer and takes a far sharper picture, read in pieces
   at full detail so every barcode on a label is found. */
import { useEffect, useRef, useState } from 'react'
import { Camera, Flashlight, Video, ZoomIn } from 'lucide-react'
import { GUIDE, guideArea, middleIn, photoPieces } from './scan-area.js'

const COOLDOWN = 2500

/** A short beep (old: the phone scanner's beep on iOS). Needs a tap first on iPhones, which opening the camera is. */
let audio = null
function beep() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)()
    const o = audio.createOscillator(), g = audio.createGain()
    o.frequency.value = 1200; g.gain.value = 0.08
    o.connect(g); g.connect(audio.destination)
    o.start(); o.stop(audio.currentTime + 0.09)
  } catch { /* no sound here */ }
}
function signal() {
  if (navigator.vibrate) { try { if (navigator.vibrate(60)) return } catch { /* fall through to the beep */ } }
  beep()
}

const BARCODES = ['qr_code', 'code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e', 'data_matrix', 'pdf417']

/** The browser's own reader for the formats wanted that it has, as `source -> [{ text, box }]`, or null. */
async function nativeReader(barcodes) {
  if (!('BarcodeDetector' in window)) return null
  try {
    const want = barcodes ? BARCODES : ['qr_code']
    const have = (await window.BarcodeDetector.getSupportedFormats?.()) || want
    const formats = want.filter((f) => have.includes(f))
    if (!formats.length) return null
    const d = new window.BarcodeDetector({ formats })
    return async (source) => (await d.detect(source)).filter((c) => c.rawValue).map((c) => ({ text: c.rawValue, box: c.boundingBox }))
  } catch { return null }
}

/**
 * ZXing (QR and makers' barcodes) as `(canvas, local) -> [text]`, for browsers with no BarcodeDetector. ZXing reads
 * a 1-D barcode a row at a time against one light/dark threshold for the whole row, which a small label on a darker
 * surface throws off; with `local` each row is cut at the threshold of its own patch of the picture instead (the one
 * ZXing uses for QR and Data Matrix), which reads small barcodes that the other misses.
 */
async function zxingReader() {
  const Z = await import('@zxing/library')
  const F = Z.BarcodeFormat
  const reader = new Z.MultiFormatReader()
  reader.setHints(new Map([
    [Z.DecodeHintType.POSSIBLE_FORMATS, [F.QR_CODE, F.CODE_128, F.CODE_39, F.CODE_93, F.CODABAR, F.EAN_13, F.EAN_8, F.ITF, F.UPC_A, F.UPC_E, F.DATA_MATRIX, F.PDF_417]],
    [Z.DecodeHintType.TRY_HARDER, true],
  ]))
  class LocalRows extends Z.HybridBinarizer {
    getBlackRow(y, row) { return this.getBlackMatrix().getRow(y, row) } // the matrix is worked out once, then kept
    createBinarizer(source) { return new LocalRows(source) } // for the picture turned on its side
  }
  return (canvas, local = true) => {
    const w = canvas.width, h = canvas.height
    const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
    const lum = new Uint8ClampedArray(w * h)
    for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (px[j] * 306 + px[j + 1] * 601 + px[j + 2] * 117) >> 10
    const Binarizer = local ? LocalRows : Z.HybridBinarizer
    // decodeWithState keeps the hints set above: decode() with none drops them, and with them TRY_HARDER (every row of
    // the picture, not a quick look at its middle) and the formats.
    try { return [reader.decodeWithState(new Z.BinaryBitmap(new Binarizer(new Z.RGBLuminanceSource(lum, w, h)))).getText()] } catch { return [] }
  }
}

/** The codes in a still image: BarcodeDetector, else ZXing (barcodes) piece by piece at full detail, or jsQR (QR) at a few sizes. */
async function readImage(file, barcodes) {
  const bitmap = await createImageBitmap(file)
  try {
    const native = await nativeReader(barcodes)
    if (native) { const codes = (await native(bitmap).catch(() => [])).map((c) => c.text); if (codes.length) return codes }
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (barcodes) {
      const zx = await zxingReader()
      const codes = []
      for (const p of photoPieces(bitmap.width, bitmap.height)) {
        canvas.width = Math.round(p.w * p.scale); canvas.height = Math.round(p.h * p.scale)
        ctx.drawImage(bitmap, p.x, p.y, p.w, p.h, 0, 0, canvas.width, canvas.height)
        // the whole photo shrunk (a code filling it, big bars) is also tried with the whole-row threshold
        const read = zx(canvas, true)
        for (const c of read.length || !p.whole ? read : zx(canvas, false)) if (!codes.includes(c)) codes.push(c)
        await new Promise((r) => setTimeout(r)) // let the page breathe between pieces
      }
      return codes
    }
    const jsQR = (await import('jsqr')).default
    for (const max of [1600, 1000, 600]) {
      const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })
      if (code?.data) return [code.data]
    }
    return []
  } finally { bitmap.close?.() }
}

// A GS (group separator) stays: it splits the parts of a maker's barcode (model.js readGs1).
const clean = (raw) => String(raw || '').trim().replace(/[^\x20-\x7E\x1D]/g, '')

/** Asks the camera for something it may not do (zoom, torch, focus); false if it won't. */
async function ask(track, c) {
  try { await track.applyConstraints({ advanced: [c] }); return true } catch { return false }
}

/** `what` is what can be typed instead, for the messages ("the asset number"). */
export default function Scanner({ onCode, onClose, barcodes = false, what = 'the asset number' }) {
  const video = useRef(null)
  const track = useRef(null)
  const [live, setLive] = useState(true) // the camera's picture (off while a photo is taken and read)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(false) // offer a photo instead (the camera couldn't run, but wasn't refused)
  const [reading, setReading] = useState('')
  const [can, setCan] = useState({ zoom: 0, torch: false }) // what this camera lets the page do: zoom (the most, 2) and torch
  const [zoom, setZoom] = useState(1)
  const [torch, setTorch] = useState(false)
  const last = useRef({ code: '', at: 0 })
  const tell = useRef(onCode)
  tell.current = onCode

  useEffect(() => {
    if (!live) return
    let stream = null, timer = null, stopped = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const found = (raws) => {
      const codes = raws.map(clean).filter(Boolean)
      const code = codes[0]
      if (!code) return
      const now = Date.now()
      if (code === last.current.code && now - last.current.at < COOLDOWN) return
      last.current = { code, at: now }
      signal()
      tell.current(code, codes)
    }
    setError(''); setCan({ zoom: 0, torch: false }); setZoom(1); setTorch(false)
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(location.protocol === 'http:' ? 'The camera needs a secure (https) address.' : 'This browser can’t show the camera here.')
        setPhoto(location.protocol !== 'http:')
        return
      }
      try {
        const size = barcodes ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, ...size } })
      } catch (e) {
        if (e?.name === 'NotAllowedError') setError(`The camera wasn’t allowed. Allow it for this site in the browser’s settings${barcodes ? ', take a photo instead,' : ''} or type ${what}.`)
        else { setError('The camera couldn’t start here.'); setPhoto(true) }
        return
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return }
      const v = video.current
      v.srcObject = stream
      await v.play().catch(() => {})
      if (stopped) return
      if (barcodes) {
        const t = stream.getVideoTracks()[0]
        track.current = t
        const caps = t?.getCapabilities?.() || {}
        if (caps.focusMode?.includes?.('continuous')) ask(t, { focusMode: 'continuous' })
        const most = caps.zoom?.max >= 1.5 ? Math.min(2, caps.zoom.max) : 0
        setCan({ zoom: most, torch: !!caps.torch })
        if (most) { if (await ask(t, { zoom: most })) setZoom(most); else setCan((c) => ({ ...c, zoom: 0 })) }
      }
      const native = await nativeReader(barcodes)
      const zx = native || !barcodes ? null : await zxingReader()
      const jsQR = native || barcodes ? null : (await import('jsqr')).default
      let turn = 0 // ZXing: each threshold every other frame (zxingReader)
      const tick = async () => {
        if (stopped) return
        try {
          if (v.readyState >= 2 && v.videoWidth) {
            const box = barcodes ? guideArea(v.videoWidth, v.videoHeight, v.clientWidth, v.clientHeight) : null
            if (native) found((await native(v)).filter((c) => middleIn(c.box, box)).map((c) => c.text))
            else if (zx) {
              // the guide box from the camera's full-detail picture, rather than the whole picture shrunk
              const k = Math.min(1, 1600 / box.w)
              canvas.width = Math.round(box.w * k); canvas.height = Math.round(box.h * k)
              ctx.drawImage(v, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
              found(zx(canvas, turn++ % 2 === 0))
            } else {
              const w = Math.min(v.videoWidth, 800), h = Math.round(v.videoHeight * (w / v.videoWidth))
              canvas.width = w; canvas.height = h
              ctx.drawImage(v, 0, 0, w, h)
              const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' })
              if (code?.data) found([code.data])
            }
          }
        } catch { /* a frame that couldn't be read */ }
        timer = setTimeout(tick, zx ? 150 : 180)
      }
      tick()
    })()
    return () => { stopped = true; clearTimeout(timer); track.current = null; stream?.getTracks().forEach((t) => t.stop()) }
  }, [live])

  async function fromPhoto(ev) {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (!f) return
    setReading('Reading the photo…')
    try {
      const codes = (await readImage(f, barcodes)).map(clean).filter(Boolean)
      if (!codes.length) { setReading(`No ${barcodes ? '' : 'QR '}code found in that photo. Try again${barcodes ? ' with the barcode in the middle, sharp and without glare' : ' closer'}, or type ${what}.`); return }
      setReading('')
      last.current = { code: codes[0], at: Date.now() }
      signal()
      tell.current(codes[0], codes)
    } catch { setReading(`That photo couldn’t be read. Type ${what} instead.`) }
  }

  const zoomTo = async (z) => { if (track.current && await ask(track.current, { zoom: z })) setZoom(z) }
  const torchTo = async (on) => { if (track.current && await ask(track.current, { torch: on })) setTorch(on) }
  // Taking a photo stops the live camera first: the phone's camera app needs it, and reading the photo needs the phone.
  const offerPhoto = photo || barcodes

  return (
    <div className="eq-scanner">
      {error
        ? <p className="eq-note eq-problem">{error}{photo ? ` Take a photo of the code instead, or type ${what}.` : ''}</p>
        : live && (
          <div className="eq-scanner-view">
            <video ref={video} className="eq-scanner-video" playsInline muted aria-label="Camera" />
            {barcodes && <div className="eq-scanner-guide" aria-hidden="true" style={{ left: `${(1 - GUIDE.w) * 50}%`, right: `${(1 - GUIDE.w) * 50}%`, top: `${(1 - GUIDE.h) * 50}%`, bottom: `${(1 - GUIDE.h) * 50}%` }} />}
          </div>
        )}
      {reading && <p className="eq-note" role="status">{reading}</p>}
      <div className="eq-scanner-tools">
        {live && !error && can.zoom > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={zoom > 1} onClick={() => zoomTo(zoom > 1 ? 1 : can.zoom)}>
            <ZoomIn size={16} aria-hidden="true" /> {zoom > 1 ? `Zoomed ${can.zoom}×` : 'Zoom in'}
          </button>
        )}
        {live && !error && can.torch && (
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={torch} onClick={() => torchTo(!torch)}>
            <Flashlight size={16} aria-hidden="true" /> {torch ? 'Torch on' : 'Torch'}
          </button>
        )}
        {offerPhoto && (
          <label className={`btn btn-sm ${photo || error || !live ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setLive(false)}>
            <Camera size={16} aria-hidden="true" /> {photo ? 'Take a photo of the code' : live ? 'Take a photo instead' : 'Take a photo'}
            <input type="file" accept="image/*" capture="environment" hidden onChange={fromPhoto} />
          </label>
        )}
        {!live && !photo && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReading(''); setLive(true) }}>
            <Video size={16} aria-hidden="true" /> Use the live camera
          </button>
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{live && !error ? 'Stop the camera' : 'Close'}</button>
      </div>
    </div>
  )
}
