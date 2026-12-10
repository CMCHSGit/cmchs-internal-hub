/* A trip's delivery dockets: a PDF, or a photo of the signed docket, kept as Asks keeps files (apps/asks/src/files.js):
   in Firestore, so still no Firebase Storage. Each is split into parts under the 1 MB a document allows:

     deliveries/{id}/dockets/{did}               { uid, name, type, bytes, parts, atMs }
     deliveries/{id}/dockets/{did}/parts/{0..9}  { data }   base64

   The trip's page reads only the small first document; the parts are read when someone opens one. The rules
   (rules/firestore.rules, under `match /deliveries/{id}`) hold the same limits. */
import { MAX_BYTES, readFile, sizeLabel, splitParts } from '../../asks/src/files.js'

export { canView, sizeLabel, toBlob } from '../../asks/src/files.js'

const BIG = 1.5 * 1024 * 1024 // a photo bigger than this is made smaller first
const SIDE = 2400 // ... to this many pixels at most on its long side: still easy to read a docket

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not an image this browser opens')) }
    img.src = url
  })
}

/** A big photo as a smaller JPEG: { name, type, bytes, parts }. */
async function shrink(file) {
  const img = await loadImage(file)
  const scale = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.82)
  const b64 = url.slice(url.indexOf(',') + 1)
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)
  if (bytes > MAX_BYTES) throw new Error('still too big')
  return { name: String(file.name || 'docket').replace(/\.[^.]+$/, '').slice(0, 190) + '.jpg', type: 'image/jpeg', bytes, parts: splitParts(b64) }
}

/**
 * A docket from the picker or the camera -> { name, type, bytes, parts }. A PDF (or anything else) as it is, up to 5 MB;
 * a big photo made smaller first, so it opens quickly on a phone (as it is if the browser can't).
 */
export async function readDocket(file) {
  if (/^image\/(jpeg|png|webp)$/.test(file.type || '') && file.size > BIG) {
    try { return await shrink(file) } catch { /* keep it as it is, if it fits */ }
  }
  if (file.size > MAX_BYTES) throw new Error(`${file.name || 'That file'} is ${sizeLabel(file.size)}; a docket can be up to 5 MB.`)
  return readFile(file)
}
