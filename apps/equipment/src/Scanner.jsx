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
   BarcodeDetector, as the Checklists scanner does; onCode then also gets
   every code in view, so the caller can pick the right one. */
import { useEffect, useRef, useState } from 'react'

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

/** The browser's own reader for the formats wanted that it has, as `source -> [text]`, or null. */
async function nativeReader(barcodes) {
  if (!('BarcodeDetector' in window)) return null
  try {
    const want = barcodes ? BARCODES : ['qr_code']
    const have = (await window.BarcodeDetector.getSupportedFormats?.()) || want
    const formats = want.filter((f) => have.includes(f))
    if (!formats.length) return null
    const d = new window.BarcodeDetector({ formats })
    return async (source) => (await d.detect(source)).map((c) => c.rawValue).filter(Boolean)
  } catch { return null }
}

/** ZXing (QR and makers' barcodes) as `canvas -> [text]`, for browsers with no BarcodeDetector. */
async function zxingReader() {
  const Z = await import('@zxing/library')
  const F = Z.BarcodeFormat
  const reader = new Z.MultiFormatReader()
  reader.setHints(new Map([
    [Z.DecodeHintType.POSSIBLE_FORMATS, [F.QR_CODE, F.CODE_128, F.CODE_39, F.CODE_93, F.CODABAR, F.EAN_13, F.EAN_8, F.ITF, F.UPC_A, F.UPC_E, F.DATA_MATRIX, F.PDF_417]],
    [Z.DecodeHintType.TRY_HARDER, true],
  ]))
  return (canvas) => {
    const w = canvas.width, h = canvas.height
    const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
    const lum = new Uint8ClampedArray(w * h)
    for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (px[j] * 306 + px[j + 1] * 601 + px[j + 2] * 117) >> 10
    try { return [reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, w, h)))).getText()] } catch { return [] }
  }
}

/** The codes in a still image: BarcodeDetector, else jsQR (QR) or ZXing (barcodes) at a few sizes (a photo is large, a code may be small in it). */
async function readImage(file, barcodes) {
  const bitmap = await createImageBitmap(file)
  const native = await nativeReader(barcodes)
  if (native) { const codes = await native(bitmap).catch(() => []); if (codes.length) return codes }
  if (barcodes) {
    const zx = await zxingReader()
    const canvas = document.createElement('canvas')
    for (const max of [1600, 1000, 640]) {
      const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k)
      canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const codes = zx(canvas)
      if (codes.length) return codes
    }
    return []
  }
  const jsQR = (await import('jsqr')).default
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })
  for (const max of [1600, 1000, 600]) {
    const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })
    if (code?.data) return [code.data]
  }
  return []
}

// A GS (group separator) stays: it splits the parts of a maker's barcode (model.js readGs1).
const clean = (raw) => String(raw || '').trim().replace(/[^\x20-\x7E\x1D]/g, '')

/** `what` is what can be typed instead, for the messages ("the asset number"). */
export default function Scanner({ onCode, onClose, barcodes = false, what = 'the asset number' }) {
  const video = useRef(null)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(false) // offer a photo instead (the camera couldn't run, but wasn't refused)
  const [reading, setReading] = useState('')
  const last = useRef({ code: '', at: 0 })
  const tell = useRef(onCode)
  tell.current = onCode

  useEffect(() => {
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
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(location.protocol === 'http:' ? 'The camera needs a secure (https) address.' : 'This browser can’t show the camera here.')
        setPhoto(location.protocol !== 'http:')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
      } catch (e) {
        if (e?.name === 'NotAllowedError') setError(`The camera wasn’t allowed. Allow it for this site in the browser’s settings, or type ${what}.`)
        else { setError('The camera couldn’t start here.'); setPhoto(true) }
        return
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return }
      const v = video.current
      v.srcObject = stream
      await v.play().catch(() => {})
      const native = await nativeReader(barcodes)
      const zx = native || !barcodes ? null : await zxingReader()
      const jsQR = native || barcodes ? null : (await import('jsqr')).default
      const tick = async () => {
        if (stopped) return
        try {
          if (v.readyState >= 2) {
            if (native) found(await native(v))
            else {
              const w = Math.min(v.videoWidth, zx ? 1280 : 800), h = Math.round(v.videoHeight * (w / v.videoWidth))
              canvas.width = w; canvas.height = h
              ctx.drawImage(v, 0, 0, w, h)
              if (zx) found(zx(canvas))
              else {
                const img = ctx.getImageData(0, 0, w, h)
                const code = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' })
                if (code?.data) found([code.data])
              }
            }
          }
        } catch { /* a frame that couldn't be read */ }
        timer = setTimeout(tick, zx ? 260 : 180)
      }
      tick()
    })()
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  async function fromPhoto(ev) {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (!f) return
    setReading('Reading the photo…')
    try {
      const codes = (await readImage(f, barcodes)).map(clean).filter(Boolean)
      if (!codes.length) { setReading(`No ${barcodes ? '' : 'QR '}code found in that photo. Try again closer, or type ${what}.`); return }
      setReading('')
      last.current = { code: codes[0], at: Date.now() }
      signal()
      tell.current(codes[0], codes)
    } catch { setReading(`That photo couldn’t be read. Type ${what} instead.`) }
  }

  return (
    <div className="eq-scanner">
      {error ? <p className="eq-note eq-problem">{error}{photo ? ` Take a photo of the code instead, or type ${what}.` : ''}</p> : <video ref={video} className="eq-scanner-video" playsInline muted aria-label="Camera" />}
      {photo && (
        <label className="btn btn-primary btn-sm">Take a photo of the code
          <input type="file" accept="image/*" capture="environment" hidden onChange={fromPhoto} />
        </label>
      )}
      {reading && <p className="eq-note">{reading}</p>}
      <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Stop the camera</button>
    </div>
  )
}
