/* The "module" file: which measurement modules the monitor had (ECG, RESP, TEMP,
   SpO2, NIBP, CO2, IBP channels...), each with its parameters and waveforms.

   After the 512-byte header: a count at 0x20C, then one 24-byte row per module
   (slot, type, instances, offset). Offsets count from 0x210. Each instance has a
   20-byte header (instance, parameter count, parameter list offset, wave count,
   wave list offset); a parameter is 24 bytes (index, id, type, initial value,
   scale), a wave 16 bytes (index, id, samples a second, bytes a sample).

   A trend record (trend_1s, _5s, _1m, _10m) holds the parameters of the first
   instance of every module, in this order: one status byte per module, then each
   parameter as a 16-bit value and a status byte (a "type 2" parameter is a 32-bit
   value and a status byte). Checked against two monitor software versions: the
   layout ends 4 bytes before the end of the record in both. */
import { i32 } from './bin.js'

const BASE = 0x210

export function parseModules(b) {
  const n = i32(b, 0x20c)
  if (!(n > 0 && n < 200)) throw new Error('the module list could not be read')
  const mods = []
  for (let i = 0; i < n; i++) {
    const o = BASE + i * 24
    const slot = i32(b, o), type = i32(b, o + 4), inst = i32(b, o + 8), off = i32(b, o + 12)
    if (inst < 0 || inst > 16) throw new Error('the module list could not be read')
    for (let j = 0; j < inst; j++) {
      const h = BASE + off + j * 20
      if (h + 20 > b.length) throw new Error('the module list is cut short')
      const np = i32(b, h + 4), po = i32(b, h + 8), nw = i32(b, h + 12), wo = i32(b, h + 16)
      const params = [], waves = []
      for (let p = 0; p < np; p++) {
        const q = BASE + po + p * 24
        if (q + 24 > b.length) throw new Error('the module list is cut short')
        params.push({ i: i32(b, q), id: i32(b, q + 4), type: i32(b, q + 8), init: i32(b, q + 12), scale: i32(b, q + 16) || 1 })
      }
      for (let w = 0; w < nw; w++) {
        const q = BASE + wo + w * 16
        if (q + 16 > b.length) break
        waves.push({ i: i32(b, q), id: i32(b, q + 4), rate: i32(b, q + 8), bytes: i32(b, q + 12) })
      }
      mods.push({ slot, type, inst: j, params, waves })
    }
  }
  return mods
}

/** Where each parameter sits in a trend record: `{ entries: [{ mod, pos, param, at, width }], end }`. */
export function trendLayout(mods) {
  const entries = []
  let at = 9 // sequence number (4), time (4), one byte not yet understood
  for (const mod of mods.filter(m => m.inst === 0)) {
    at += 1 // the module's status byte
    mod.params.forEach((param, pos) => {
      const width = param.type === 2 ? 5 : 3
      entries.push({ mod, pos, param, at, width })
      at += width
    })
  }
  return { entries, end: at }
}
