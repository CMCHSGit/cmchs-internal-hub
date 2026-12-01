/* The browser's part of the Transfer tab's pictures (the sums are in transfer.js): open a photo from the camera or the library, shrink it to the size the
   person picked, make its thumbnail, and turn it to and from the base64 the database holds. Nothing here leaves the device. */
import { MAX_BYTES, MAX_THUMB_CHARS, THUMB_PX, TYPES, fitSize, nameForType, sizeOf } from './transfer.js'

/** The photo opened as something a canvas can draw: an ImageBitmap (the camera's turn is kept), else an <img>. */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file) } catch { /* try an <img> */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name || 'That file'} isn’t a photo this browser can open.`)) }
    img.src = url
  })
}
const sizeOfImage = (img) => ({ w: img.width || img.naturalWidth, h: img.height || img.naturalHeight })

function draw(img, w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // a PNG with clear parts becomes a JPEG: white, not black
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return canvas
}
const toBlob = (canvas, type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q))

/** A small JPEG data URL of a photo, for the list. */
export async function thumbOf(file) {
  if (file.type && !/^image\//.test(file.type)) throw new Error(`${file.name || 'That file'} isn’t a photo.`)
  const img = await decode(file)
  try {
    const { w, h } = fitSize(sizeOfImage(img).w, sizeOfImage(img).h, THUMB_PX)
    const canvas = draw(img, w, h)
    let url = ''
    for (const q of [0.72, 0.6, 0.5, 0.4]) { url = canvas.toDataURL('image/jpeg', q); if (url.length <= MAX_THUMB_CHARS) break }
    return { thumb: url, w: sizeOfImage(img).w, h: sizeOfImage(img).h }
  } finally { img.close?.() }
}

/**
 * A photo at the size picked: { blob, type, w, h, bytes, thumb, name }. Small, Medium and Large fit the long side and are made a JPEG (the camera's
 * location and other details are left behind); Original is the file as the camera took it when it is a JPEG, PNG or WebP within the limit, and
 * otherwise (a HEIC, or too big) a full-size JPEG, made smaller only as far as it must to fit.
 */
export async function preparePhoto(file, sizeId) {
  if (file.type && !/^image\//.test(file.type)) throw new Error(`${file.name || 'That file'} isn’t a photo.`)
  const size = sizeOf(sizeId)
  const img = await decode(file)
  try {
    const { w: sw, h: sh } = sizeOfImage(img)
    const { thumb } = await thumbOf(file)
    if (size.id === 'original' && TYPES.includes(file.type) && file.size > 0 && file.size <= MAX_BYTES) {
      return { blob: file, type: file.type, w: sw, h: sh, bytes: file.size, thumb, name: nameForType(file.name, file.type) }
    }
    let { w, h } = fitSize(sw, sh, size.px)
    for (let tries = 0; tries < 8; tries++) {
      const canvas = draw(img, w, h)
      for (const q of size.px ? [0.82] : [0.92, 0.82, 0.7, 0.6]) {
        const blob = await toBlob(canvas, 'image/jpeg', q)
        if (blob && blob.size <= MAX_BYTES) return { blob, type: 'image/jpeg', w, h, bytes: blob.size, thumb, name: nameForType(file.name, 'image/jpeg') }
      }
      w = Math.max(1, Math.round(w * 0.8)); h = Math.max(1, Math.round(h * 0.8)) // still too big: a little smaller
    }
    throw new Error(`${file.name || 'That photo'} is too big even after shrinking it.`)
  } finally { img.close?.() }
}

/** A Blob as the base64 text the database holds (no "data:" front). */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)) }
    r.onerror = () => reject(new Error('The photo couldn’t be read.'))
    r.readAsDataURL(blob)
  })
}

/** The base64 parts joined back into a Blob of that type. */
export function partsToBlob(parts, type) {
  const bin = atob(parts.join(''))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: TYPES.includes(type) ? type : 'image/jpeg' })
}

/** A PNG of a photo, for the clipboard (browsers copy images only as PNG). */
export async function pngOf(blob) {
  const img = await decode(blob)
  try {
    const { w, h } = sizeOfImage(img)
    return await toBlob(draw(img, w, h), 'image/png')
  } finally { img.close?.() }
}
