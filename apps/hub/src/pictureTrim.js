// Finding the empty white margin around a picture, so the Enquiries picture viewer can show the picture
// without it. Pure, so the tests can run it on made-up pixels; the viewer (PictureViewer.jsx) feeds it
// a small copy of the picture. A customer's screenshot often has a wide white band under the page.

/** A pixel counts as background if it is see-through or very nearly white. */
const isBackground = (r, g, b, a) => a <= 24 || (r >= 246 && g >= 246 && b >= 246)

/**
 * Where the picture's real content is: { x, y, w, h } in the pixels given, with a small margin kept
 * around it, or null if the picture is blank. `rgba` is the canvas's RGBA bytes, `w` x `h` pixels.
 */
export function contentRect(rgba, w, h, pad = 0.02) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (!isBackground(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3])) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const m = Math.round(Math.max(w, h) * pad)
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m)
  x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m)
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Is cutting to `rect` worth doing: at least this share of the picture would go? */
export function worthTrimming(rect, w, h, share = 0.06) {
  if (!rect) return false
  return 1 - (rect.w * rect.h) / (w * h) >= share
}

/** The rectangle from a small copy scaled back up to the full-size picture (never past its edges). */
export function scaleRect(rect, k, fullW, fullH) {
  const x = Math.max(0, Math.floor(rect.x / k))
  const y = Math.max(0, Math.floor(rect.y / k))
  return { x, y, w: Math.min(fullW - x, Math.ceil(rect.w / k)), h: Math.min(fullH - y, Math.ceil(rect.h / k)) }
}
