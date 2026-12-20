/* Descriptor files ("infoDesp", "almdesp", "nibpDesp", ...): after a 512-byte
   header, a table of 20-byte rows (field number, size, in-memory offset, offset
   in the file, index for repeated fields), ended by a row of zeros. The data
   file's records are those fields packed one after another, so a record is read
   with its own descriptor and never with offsets written into this code: monitor
   software versions add and move fields. */
import { f32, isMindray, num, text, u32 } from './bin.js'

export function parseDesp(b) {
  if (!isMindray(b)) throw new Error('not a Mindray descriptor file')
  const fields = []
  for (let o = 512; o + 20 <= b.length; o += 20) {
    const id = u32(b, o), size = u32(b, o + 4), off = u32(b, o + 12), idx = u32(b, o + 16)
    if (!id && !size) break
    fields.push({ id, size, off, idx })
  }
  const length = fields.reduce((n, f) => Math.max(n, f.off + f.size), 0)
  return { fields, length }
}

/** A record at `start` read through its descriptor: `num(id, idx)`, `text(id, idx)`, `has(id, idx)`. */
export function readRecord(b, start, desp) {
  const find = (id, idx = 0) => desp.fields.find(f => f.id === id && f.idx === idx)
  const fits = (f) => f && start + f.off + f.size <= b.length
  return {
    has: (id, idx = 0) => fits(find(id, idx)),
    num(id, idx = 0) { const f = find(id, idx); return fits(f) ? num(b, start + f.off, f.size) : null },
    unsigned(id, idx = 0) { const f = find(id, idx); return fits(f) && f.size === 4 ? u32(b, start + f.off) : null },
    text(id, idx = 0) { const f = find(id, idx); return fits(f) ? text(b, start + f.off, f.size) : '' },
    float(id, idx = 0) { const f = find(id, idx); return fits(f) && f.size === 4 ? f32(b, start + f.off) : null },
    /** A field's first 8 bytes as a little-endian double (the one Windows-style value: PDMR's export date), or null. */
    doubleLE(id, idx = 0) { const f = find(id, idx); return fits(f) && f.size >= 8 ? new DataView(b.buffer, b.byteOffset + start + f.off, 8).getFloat64(0, true) : null },
    fields: desp.fields,
  }
}
