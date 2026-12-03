/* The stock take's plain parts: reading MoneyWorks' product export, checking it, choosing what to count, and the shape of
   what is saved. No Firebase and no React here, so the tests run it outside Vite (tests/model.test.mjs).

   MoneyWorks Gold has no API, so a stock take starts from a file: in MoneyWorks, Start Stocktake (it takes a snapshot),
   then export the products as tab-delimited text. The hub only ever reads that file; it never writes to MoneyWorks
   (STOCKTAKE-PLAN.md). */

/** The columns read from the export. `need` ones must be there; the rest make it better and are reported when missing. */
export const COLUMNS = [
  { key: 'code', col: 'Code', need: true, what: 'the product code' },
  { key: 'desc', col: 'Description', need: true, what: 'the product name' },
  { key: 'soh', col: 'SOH/Count', need: true, what: 'stock on hand' },
  { key: 'snap', col: 'StockTakeStartQty', what: 'MoneyWorks’ snapshot from Start Stocktake' },
  { key: 'cost', col: 'CostPrice', what: 'cost, for the value of differences' },
  { key: 'flags', col: 'Flags', what: 'whether MoneyWorks stocks the product' },
  { key: 'barcode', col: 'BarCode', what: 'barcodes to scan' },
  { key: 'supplierCode', col: 'SuppliersCode', what: 'the supplier’s code, to search by' },
  { key: 'cat', col: 'Category1', what: 'categories, to count part of the store' },
  { key: 'unit', col: 'SellUnit', what: 'the unit counted in' },
]

/** MoneyWorks' "We stock it" product flag. It looks like this bit (3,578 of 3,948 products had it); accounts to confirm. */
export const STOCKED_FLAG = 8

/** The most areas a stock take can have, and the longest name of one. */
export const MAX_AREAS = 40
export const MAX_AREA = 60

/** Products in one saved document. A phone reads a handful of these rather than thousands of products. */
export const CHUNK = 400

export const STATUS = {
  setup: { label: 'Being set up', tone: 'neutral' },
  counting: { label: 'Counting', tone: 'purple' },
  review: { label: 'In review', tone: 'orange' },
  signoff: { label: 'Waiting for sign-off', tone: 'orange' },
  signedoff: { label: 'Signed off', tone: 'green' },
  entered: { label: 'Entered in MoneyWorks', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}
/** Still running: not finished and not cancelled. */
export const isOpen = (t) => !['entered', 'cancelled'].includes(t?.status)

/** A number as MoneyWorks writes it ("1,234.50", "-3", ""); anything else is 0. */
export function num(s) {
  const v = Number(String(s ?? '').replace(/,/g, '').trim())
  return Number.isFinite(v) ? v : 0
}

const unquote = (s) => (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"' ? s.slice(1, -1).replace(/""/g, '"') : s)

/**
 * The export's text → { header, rows } (each row an object by column name). Tab-delimited with a heading row; a field
 * is only unquoted when the whole field is in quotes, since descriptions use " for inches.
 */
export function parseExport(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '')
  if (!lines.length) return { header: [], rows: [] }
  const header = lines[0].split('\t').map((h) => unquote(h.trim()))
  const rows = lines.slice(1).map((line) => {
    const cells = line.split('\t')
    const row = {}
    header.forEach((h, i) => { row[h] = unquote((cells[i] ?? '').trim()) })
    return row
  })
  return { header, rows }
}

/**
 * The export → products, which columns were found, and problems that stop it being used.
 * A product: { code, desc, cat, barcode, supplierCode, unit, soh, snap, cost, stocked }.
 */
export function readExport(text) {
  const { header, rows } = parseExport(text)
  const has = new Set(header)
  const found = COLUMNS.filter((c) => has.has(c.col))
  const missing = COLUMNS.filter((c) => !has.has(c.col))
  const problems = []
  if (!header.length) problems.push('The file is empty.')
  else if (missing.some((c) => c.need)) {
    problems.push(`This doesn’t look like a MoneyWorks product export: it has no ${missing.filter((c) => c.need).map((c) => `“${c.col}”`).join(', ')} column.`)
  }
  if (problems.length) return { products: [], found, missing, problems }

  const hasFlags = has.has('Flags')
  const products = []
  const seen = new Set()
  let dupes = 0, blank = 0
  for (const r of rows) {
    const code = (r.Code || '').trim()
    if (!code) { blank++; continue }
    if (seen.has(code)) { dupes++; continue }
    seen.add(code)
    products.push({
      code,
      desc: (r.Description || '').trim(),
      cat: (r.Category1 || '').trim(),
      barcode: (r.BarCode || '').trim(),
      supplierCode: (r.SuppliersCode || '').trim(),
      unit: (r.SellUnit || '').trim(),
      soh: num(r['SOH/Count']),
      snap: num(r.StockTakeStartQty),
      cost: num(r.CostPrice),
      // Without a Flags column nothing is marked stocked, so the scope comes down to what MoneyWorks says it holds.
      stocked: hasFlags ? (num(r.Flags) & STOCKED_FLAG) !== 0 : false,
    })
  }
  if (!products.length) problems.push('The file has a heading row but no products.')
  if (dupes) problems.push(`${dupes} product code${dupes === 1 ? ' appears' : 's appear'} twice. Export again from MoneyWorks.`)
  return { products, found, missing, problems, blank }
}

/** "Do not use", "do not order", "don't use": products MoneyWorks keeps but nobody should stock. */
export const isDoNotUse = (p) => /\bdo\s*n[o']?t\s+(use|order)\b|\bdonot\s+(use|order)\b/i.test(p.desc)

/**
 * Whether the export was taken after Start Stocktake. MoneyWorks fills StockTakeStartQty with the snapshot then, and
 * leaves it 0 for every product otherwise. With a snapshot, the differences are against it (MoneyWorks' Stocktake view
 * starts each product's count at the snapshot); without one, against stock on hand at the time of the export.
 */
export const hasSnapshot = (products) => products.some((p) => p.snap !== 0)

/** What MoneyWorks expects of a product: its snapshot if there is one, else its stock on hand. */
export const expectedOf = (p, snapshot) => (snapshot ? p.snap : p.soh)

/** Which products to count: 'stocked' = MoneyWorks stocks it or holds some; 'onHand' = only those holding some. */
export const WHICH = {
  stocked: 'Products MoneyWorks stocks, and any others it says it holds',
  onHand: 'Only products MoneyWorks says it holds (stock on hand isn’t 0)',
}

/** The products a stock take counts, from the export's products, `which` (WHICH) and the categories ticked (null = all). */
export function scopeProducts(products, { which = 'stocked', categories = null } = {}, snapshot = hasSnapshot(products)) {
  const cats = categories ? new Set(categories) : null
  return products.filter((p) => {
    const holds = expectedOf(p, snapshot) !== 0 || p.soh !== 0
    if (which === 'onHand' ? !holds : !(p.stocked || holds)) return false
    return !cats || cats.has(p.cat)
  })
}

/** Category1 values with how many products are in each, biggest first; '' (no category) is last. */
export function categoriesOf(products) {
  const n = new Map()
  for (const p of products) n.set(p.cat, (n.get(p.cat) || 0) + 1)
  return [...n].map(([name, count]) => ({ name, count }))
    .sort((a, b) => (a.name === '') - (b.name === '') || b.count - a.count || a.name.localeCompare(b.name))
}

const round2 = (v) => Math.round(v * 100) / 100

/**
 * What the set-up preview shows: the whole file, then the scope. Value is quantity × cost, for the products whose
 * expected quantity is above 0 (a negative quantity is a mistake to fix in MoneyWorks, not stock).
 */
export function summarise(products, scoped, snapshot = hasSnapshot(products)) {
  const negative = products.filter((p) => expectedOf(p, snapshot) < 0 || p.soh < 0)
  const moved = snapshot ? products.filter((p) => p.snap !== p.soh) : []
  const value = (list) => round2(list.reduce((s, p) => s + Math.max(0, expectedOf(p, snapshot)) * p.cost, 0))
  return {
    snapshot,
    total: products.length,
    stocked: products.filter((p) => p.stocked).length,
    onHand: products.filter((p) => p.soh !== 0).length,
    negative,
    moved,
    doNotUse: scoped.filter((p) => isDoNotUse(p) && expectedOf(p, snapshot) !== 0),
    noCost: scoped.filter((p) => !p.cost && expectedOf(p, snapshot) > 0).length,
    barcodes: scoped.filter((p) => p.barcode).length,
    count: scoped.length,
    value: value(scoped),
    valueAll: value(products),
  }
}

/** Splits a list into pieces of `size`. */
export function chunk(list, size = CHUNK) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** What a counter's phone needs about a product (stocktakes/{id}/items): never quantities or costs. Empty fields left out. */
export function itemRow(p) {
  const row = { code: p.code, desc: p.desc.slice(0, 200) }
  if (p.cat) row.cat = p.cat.slice(0, 80)
  if (p.barcode) row.barcode = p.barcode.slice(0, 80)
  if (p.supplierCode && p.supplierCode !== p.code) row.other = p.supplierCode.slice(0, 80)
  if (p.unit) row.unit = p.unit.slice(0, 20)
  return row
}

/** What MoneyWorks expects and the cost (stocktakes/{id}/expected): stock admins and approvers only. */
export const expectedRow = (p, snapshot) => ({ code: p.code, qty: expectedOf(p, snapshot), cost: p.cost })

/** Areas typed one per line (or separated by commas) → a clean list: trimmed, no repeats, at most MAX_AREAS. */
export function cleanAreas(text) {
  const out = []
  for (const a of String(text || '').split(/[\n,]/)) {
    const name = a.trim().replace(/\s+/g, ' ').slice(0, MAX_AREA)
    if (name && !out.some((o) => o.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out.slice(0, MAX_AREAS)
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "December 2026 stock take". */
export const defaultName = (d = new Date()) => `${MONTHS[d.getMonth()]} ${d.getFullYear()} stock take`

/**
 * Everything a new stock take saves, from the export and the choices on the set-up page: the stock take itself (no
 * quantities or costs, since every counter reads it), and its items and expected chunks, in the same order.
 */
export function buildStocktake({ products, which = 'stocked', categories = null, areas, name, fileName = '' }) {
  const snapshot = hasSnapshot(products)
  const scoped = scopeProducts(products, { which, categories }, snapshot)
  const parts = chunk(scoped)
  return {
    doc: {
      name: String(name || '').trim().slice(0, 100) || defaultName(),
      status: 'setup',
      areas,
      scope: { which, categories: categories ? [...categories].slice(0, 200) : null },
      source: { fileName: String(fileName).slice(0, 120), products: products.length, snapshot },
      productCount: scoped.length,
      chunkCount: parts.length,
    },
    items: parts.map((rows) => rows.map(itemRow)),
    expected: parts.map((rows) => rows.map((p) => expectedRow(p, snapshot))),
  }
}

/** "1,355", "$12,345.60". */
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-NZ')
export const fmtMoney = (n) => Number(n || 0).toLocaleString('en-NZ', { style: 'currency', currency: 'NZD', minimumFractionDigits: 2 })
