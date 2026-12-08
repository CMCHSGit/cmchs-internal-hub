/* Where the camera reader looks (Scanner.jsx with `barcodes`), kept pure so it can be tested (tests/scan-fill.test.mjs).
   The view shows the camera's picture cropped to fill it (object-fit: cover). A guide box sits in the middle of the
   view, and only what's in the box is taken: on iPhones (no BarcodeDetector, so ZXing) the box is cut from the
   camera's full-detail picture and read, rather than the whole picture shrunk; with BarcodeDetector, only the codes
   whose middle is in the box count. A photo is read in pieces at full detail, as a phone's photo is large and a
   serial number's barcode small in it, and ZXing finds one code per read. */

/** The guide box's share of the view: most of the width, a bit over half the height (a barcode is wide and short). */
export const GUIDE = { w: 0.8, h: 0.55 }

/** The part of a `vw`×`vh` camera picture that a `ew`×`eh` view showing it cropped to fill (cover) shows, in picture pixels. */
export function visibleArea(vw, vh, ew, eh) {
  if (!(vw > 0 && vh > 0)) return { x: 0, y: 0, w: 0, h: 0 }
  if (!(ew > 0 && eh > 0)) return { x: 0, y: 0, w: vw, h: vh }
  const s = Math.max(ew / vw, eh / vh) // view pixels per picture pixel
  const w = Math.min(vw, Math.round(ew / s)), h = Math.min(vh, Math.round(eh / s))
  return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w, h }
}

/** The guide box in the middle of the view, in picture pixels. */
export function guideArea(vw, vh, ew, eh, box = GUIDE) {
  const v = visibleArea(vw, vh, ew, eh)
  const w = Math.round(v.w * box.w), h = Math.round(v.h * box.h)
  return { x: v.x + Math.round((v.w - w) / 2), y: v.y + Math.round((v.h - h) / 2), w, h }
}

/** Whether the middle of a found code (BarcodeDetector's boundingBox: x, y, width, height) is in an area. No box: yes. */
export function middleIn(b, a) {
  if (!b || !a) return true
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2
  return cx >= a.x && cx <= a.x + a.w && cy >= a.y && cy <= a.y + a.h
}

/**
 * The pieces a `pw`×`ph` photo is read in, each `{ x, y, w, h, scale }` in photo pixels with `scale` (≤ 1) the size
 * it's read at: the middle, where the camera was aimed; overlapping bands across the whole photo, top to bottom, so
 * each barcode on a label is in a piece of its own and a small one keeps its detail (anything up to an eighth of the
 * photo's height is wholly in one band); and last the whole photo smaller (marked `whole`), for a code that fills
 * it. No piece is read at more than `most` pixels (a phone's canvas has a limit, and reading takes longer the bigger
 * it is).
 */
export function photoPieces(pw, ph, most = 4e6) {
  if (!(pw > 0 && ph > 0)) return []
  const piece = (x, y, w, h, scale) => {
    const p = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
    return { ...p, scale: Math.min(1, scale ?? Math.sqrt(most / (p.w * p.h))) }
  }
  const pieces = [piece(pw * 0.2, ph * 0.3, pw * 0.6, ph * 0.4)]
  const band = 0.3, step = 0.175 // five bands: 0–30%, 17.5–47.5% … 70–100%
  for (let i = 0; i * step <= 1 - band + 1e-9; i++) pieces.push(piece(0, ph * i * step, pw, ph * band))
  pieces.push({ ...piece(0, 0, pw, ph, 1200 / Math.max(pw, ph)), whole: true })
  return pieces
}
