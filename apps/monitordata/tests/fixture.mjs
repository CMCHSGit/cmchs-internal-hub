// Builds made-up uMec export files in memory, in the layout the decoder reads (see src/umec/*.js).
// Never a real export: the patients, values and times here are invented.

const MAGIC = 0xebec1234

export class Out {
  constructor() { this.parts = []; this.length = 0 }
  u8(v) { return this.bytes([v & 0xff]) }
  i16(v) { const b = Buffer.alloc(2); b.writeInt16BE(v); return this.bytes(b) }
  u16(v) { const b = Buffer.alloc(2); b.writeUInt16BE(v); return this.bytes(b) }
  i32(v) { const b = Buffer.alloc(4); b.writeInt32BE(v | 0); return this.bytes(b) }
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return this.bytes(b) }
  text(s, size) { const b = Buffer.alloc(size); b.write(s, 'utf8'); return this.bytes(b) }
  zeros(n) { return this.bytes(Buffer.alloc(n)) }
  bytes(a) { const b = Buffer.from(a); this.parts.push(b); this.length += b.length; return this }
  padTo(n) { return n > this.length ? this.zeros(n - this.length) : this }
  done() { return Buffer.concat(this.parts) }
}

export function header(extra = {}) {
  const o = new Out().u32(MAGIC).u32(0x200a)
  const h = o.padTo(512).done()
  for (const [at, v] of Object.entries(extra)) h.writeInt32BE(v | 0, +at)
  return h
}

/** A descriptor: fields `[id, size, idx?]` packed in order. Returns `{ file, length }`. */
export function desp(fields) {
  const o = new Out().bytes(header())
  let off = 0
  for (const [id, size, idx = 0] of fields) { o.u32(id).u32(size).u32(off).u32(off).u32(idx); off += size }
  o.zeros(20)
  return { file: o.done(), length: off, fields: fields.map(([id, size, idx = 0], k) => ({ id, size, idx, off: fields.slice(0, k).reduce((n, f) => n + f[1], 0) })) }
}

/**
 * A record laid out by a descriptor made with desp(): `values` maps "id" or "id.idx" to a number, a string, `{ f32 }`
 * for a 32-bit float, or `{ f64le }` for a little-endian double at the start of the field (the export date).
 */
export function record(d, values) {
  const b = Buffer.alloc(d.length)
  for (const f of d.fields) {
    const v = values[f.idx ? `${f.id}.${f.idx}` : `${f.id}`]
    if (v === undefined) continue
    if (typeof v === 'string') b.write(v, f.off, f.size, 'utf8')
    else if (typeof v === 'object' && v.f32 != null) b.writeFloatBE(v.f32, f.off)
    else if (typeof v === 'object' && v.f64le != null) b.writeDoubleLE(v.f64le, f.off)
    else if (f.size === 4) b.writeInt32BE(v | 0, f.off)
    else if (f.size === 2) b.writeInt16BE(v, f.off)
    else if (f.size === 1) b.writeUInt8(v, f.off)
  }
  return b
}

/** Modules: `[{ slot, type, inst: [{ params: [{ id, type?, init?, scale? }], waves: [{ id, rate }] }] }]`. */
export function moduleFile(mods) {
  const BASE = 0x210
  const rows = new Out(), body = new Out()
  let at = mods.length * 24 // body offsets count from BASE, after the rows
  const blocks = []
  for (const m of mods) {
    const instHeaders = m.inst.length * 20
    const start = at
    let p = at + instHeaders
    const heads = [], lists = []
    m.inst.forEach((ins, j) => {
      const po = p; p += ins.params.length * 24
      const wo = p; p += (ins.waves || []).length * 16
      heads.push([j, ins.params.length, po, (ins.waves || []).length, wo])
      lists.push(ins)
    })
    blocks.push({ m, start, heads, lists })
    at = p
    rows.i32(m.slot).i32(m.type).i32(m.inst.length).i32(start).i32(0).i32(0)
  }
  for (const { heads, lists } of blocks) {
    for (const h of heads) h.forEach(v => body.i32(v))
    for (const ins of lists) {
      ins.params.forEach((q, i) => body.i32(i).i32(q.id).i32(q.type || 1).i32(q.init ?? -100).i32(q.scale || 1).i32(0))
      ;(ins.waves || []).forEach((w, i) => body.i32(i).i32(w.id).i32(w.rate).i32(2))
    }
  }
  const gap = Buffer.alloc(BASE - 512)
  gap.writeInt32BE(mods.length, 0x20c - 512)
  return Buffer.concat([header(), gap, rows.done(), body.done()])
}

/** A trend file: `rows` are `{ t (s), v: { "slot.pos": value } }`; the first instance of each module is stored. */
export function trendFile(mods, interval, rows, { spare = 4 } = {}) {
  const firsts = mods.map(m => ({ slot: m.slot, params: m.inst[0].params }))
  const recSize = 9 + firsts.reduce((n, m) => n + 1 + m.params.reduce((k, p) => k + ((p.type || 1) === 2 ? 5 : 3), 0), 0) + spare
  const o = new Out().u32(MAGIC).u32(0x200a).u32(0).u32(3600).u32(recSize).u32(interval).u32(432000).u32(36).u32(rows.length)
  rows.forEach((r, k) => {
    o.u32(432001 + k).u32(r.t).u8(0)
    for (const m of firsts) {
      o.u8(0)
      m.params.forEach((p, pos) => {
        const key = `${m.slot}.${pos}`
        const v = key in r.v ? r.v[key] : (p.init ?? -100)
        const flag = r.f && r.f[key] || 0
        if ((p.type || 1) === 2) o.i32(v).u8(flag); else o.i16(v).u8(flag)
      })
    }
    o.zeros(spare)
  })
  return o.done()
}

/** An alarm/arr slot file. `events`: `{ seq, rec (Buffer from record()), snapshot: [[slot, [[i, value, flag]]]], waves: [{ slot, idx, label, rate, samples }] }`. */
export function eventFile(events, { admit = 0, capacity = 4, hdrLen = 54, waveBytes = 16384 } = {}) {
  const slotOf = (ev) => {
    const o = new Out().i32(ev.seq).bytes(ev.rec)
    const snap = new Out()
    for (const [slot, rows] of ev.snapshot || []) { snap.i32(-1).i32(slot); for (const [i, v, f = 0] of rows) snap.i32(i).i32(v).u8(f) }
    snap.i32(-2)
    o.i32(-3).i32(2060).i32(2048).i32(2048).bytes(snap.padTo(2048).done())
    const chans = (ev.waves || []).map(w => {
      const c = new Out().i32(w.slot).i32(w.idx).text(w.label, 12).u16(0x10).u16(w.rate)
      c.zeros(hdrLen - 12 - 4 - 2).u16(waveBytes)
      const s = new Out(); w.samples.forEach(x => s.i16(x)); while (s.length < waveBytes) s.u16(0x5555)
      return Buffer.concat([c.done(), s.done()])
    })
    const len = chans.reduce((n, c) => n + c.length, 0) + 4
    o.i32(-2).i32(len); chans.forEach(c => o.bytes(c)); o.zeros(4)
    return o.done()
  }
  const slots = events.map(slotOf)
  const size = Math.max(...slots.map(s => s.length))
  const start = 0x200 + capacity * 16
  const h = header({ 0x08: capacity, 0x0c: size, 0x18: start, 0x20: admit })
  const index = new Out()
  for (let k = 0; k < capacity; k++) index.i32(-1).i32(start + k * size).i32(0).i32(0)
  return Buffer.concat([h, index.done(), ...slots.map(s => Buffer.concat([s, Buffer.alloc(size - s.length)]))])
}

/** NIBP slot file: header slot size at 0x10, first slot at 0x1C; each slot a count word and the record. */
export function nibpFile(recs, slotSize = 200) {
  const h = header({ 0x10: slotSize, 0x1c: 0x200 })
  return Buffer.concat([h, ...recs.map((r, k) => { const o = new Out().i32(k + 1).bytes(r); return o.padTo(slotSize).done() })])
}

export const fileOf = (rec) => Buffer.concat([header(), rec, Buffer.from([0xde, 0xad, 0xbe, 0xef])])
