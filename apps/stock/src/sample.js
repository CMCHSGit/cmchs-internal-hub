/* A made-up MoneyWorks product export, for `npm run dev` without a database ("Use a made-up export" on the set-up
   page). The columns are MoneyWorks' names; the products, codes and numbers are invented. Never put real product data
   in the repo: it is public. */
const HEAD = ['Code', 'Supplier', 'SuppliersCode', 'Description', 'Category1', 'SellUnit', 'Flags', 'BarCode', 'SOH/Count', 'CostPrice', 'StockTakeStartQty']

const KINDS = [
  ['Consumables', 'EXC', ['Cuff, adult', 'Cuff, child', 'ECG electrodes (pack of 50)', 'SpO2 sensor, single use', 'Defib pads, adult', 'Thermal paper 50 mm', 'Temp probe covers (box)', 'Nasal cannula']],
  ['Spares', 'EXS', ['Fuse 2 A', 'Power supply board', 'Battery pack 14.4 V', 'Display cable', 'Keypad overlay', 'Fan 40 mm', 'Mains lead', 'Main board DO NOT USE']],
  ['Cables and leads', 'EXL', ['ECG trunk cable 3-lead', 'SpO2 extension 2 m', 'NIBP hose 3 m', 'IBP transducer cable', 'Temp probe, skin', 'USB service cable']],
  ['Test equipment', 'EXT', ['ESA test lead set', 'SpO2 simulator finger', 'NIBP test cuff', 'Calibration gas 10 L']],
  ['X-ray', 'EXX', ['Lead apron hanger', 'Cassette 35 x 43', 'Collimator lamp']],
]

/** The export as text, the way MoneyWorks writes it (tab-delimited, CRLF). */
export function sampleExport() {
  const lines = [HEAD.join('\t')]
  let i = 0
  for (const [cat, prefix, names] of KINDS) {
    names.forEach((name, k) => {
      i++
      const code = `${prefix}-${String(100 + k * 7).padStart(4, '0')}`
      const snap = i % 11 === 0 ? -2 : (i * 7) % 23
      const soh = i % 9 === 0 ? snap + 1 : snap // a few moved after the snapshot
      const stocked = i % 6 !== 0
      const row = {
        Code: code, Supplier: 'Example Ltd', SuppliersCode: i % 3 ? `S${1000 + i}` : '', Description: `Example ${name.toLowerCase()}`,
        Category1: cat, SellUnit: 'ea', Flags: String(stocked ? 14 : 6), BarCode: i % 4 === 0 ? `0950600011${String(7600 + i).padStart(4, '0')}` : '',
        'SOH/Count': String(soh), CostPrice: (((i * 37) % 400) + 0.5).toFixed(2), StockTakeStartQty: String(snap),
      }
      lines.push(HEAD.map((h) => row[h] ?? '').join('\t'))
    })
  }
  return lines.join('\r\n') + '\r\n'
}
