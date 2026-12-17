/* Reading Mindray's export files: big-endian numbers and NUL-ended text out of a
   Uint8Array (a File's bytes in the browser, a Buffer in the tests). Every file
   in an export starts with the same 4-byte mark, EB EC 12 34. */

export const MAGIC = 0xebec1234

export const u16 = (b, o) => (b[o] << 8) | b[o + 1]
export const i16 = (b, o) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v }
export const i32 = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]
export const u32 = (b, o) => i32(b, o) >>> 0

/** A 32-bit float (IEEE 754, big-endian). */
export const f32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, false)

/** Signed number of 1, 2 or 4 bytes (a 1-byte field is unsigned, as the monitor writes flags). */
export function num(b, o, size) {
  if (size === 4) return i32(b, o)
  if (size === 2) return i16(b, o)
  if (size === 1) return b[o]
  return null
}

const utf8 = new TextDecoder('utf-8')
/** Text of a fixed-size field, up to its first NUL. */
export function text(b, o, size) {
  let end = o
  while (end < o + size && end < b.length && b[end]) end++
  return utf8.decode(b.subarray(o, end)).trim()
}

export const isMindray = (b) => !!b && b.length >= 8 && u32(b, 0) === MAGIC

/** Seconds since 1970 as the monitor's own clock wrote them. Shown with UTC getters so no time zone is applied. */
export const looksLikeTime = (s) => s > 946684800 && s < 4102444800 // 2000 .. 2100
