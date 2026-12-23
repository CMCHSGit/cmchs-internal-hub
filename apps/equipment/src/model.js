/* The demo tracker's rules, ported from the old tracker (chs-equipment
   index.html) so the rebuilt screens agree with it exactly while both run on
   the same data. Pure: tested in tests/model.test.mjs, against cases worked
   out from the old code. Where a rule here is the old one, its old name is
   given, so the two can be compared line by line. */

/** Today in New Zealand, YYYY-MM-DD (old: nzDate). */
export const nzDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' })

/** A loan made in test mode (old: isTestBatch). */
export const isTestBatch = (batchId) => !!batchId && batchId.indexOf('testbatch_') === 0

/** On loan now, or booked onto someone with a later start: OnLoanTo set and not returned. */
export const isOut = (e) => !!e.OnLoanTo && e.Returned !== 'Yes'

/**
 * Whether a loan is long term (old: isLoanLongTerm): loanMeta says so, or,
 * failing that, its loan form does.
 */
export function isLoanLongTerm(batchId, { loanMeta = {}, loanDocs = {} } = {}) {
  if (!batchId) return false
  const meta = loanMeta[batchId]
  if (meta && typeof meta.longTerm === 'boolean') return meta.longTerm
  return !!(loanDocs[batchId] && loanDocs[batchId].longTerm)
}

/** The soonest booking that includes this item (old: getUpcomingLoanForItem). */
export function upcomingFor(e, upcoming = [], testMode = false) {
  const matches = upcoming.filter((u) => (testMode || !isTestBatch(u.id)) &&
    (u.items || []).some((i) => i.id === e.id || i.CHSAssetNo === e.id))
  if (!matches.length) return null
  return matches.sort((a, b) => ((a.startDate || '') < (b.startDate || '') ? -1 : 1))[0]
}

export const STATUSES = [
  { key: 'available', label: 'Available', tone: 'green' },
  { key: 'booked', label: 'Booked', tone: 'purple' },
  { key: 'on-loan', label: 'On loan', tone: 'orange' },
  { key: 'overdue', label: 'Overdue', tone: 'critical' },
  { key: 'longterm', label: 'Long term', tone: 'neutral' },
]

/**
 * Where an item is (old: mpEquipmentStatus, which is what buildStatusCell()
 * and renderTable() use on the desktop too). A booking (a later start, or in
 * upcomingLoans) beats on loan; overdue is on loan past its end date; a test
 * loan is hidden unless test mode is on. `detail` is the short who / when line.
 */
export function statusOf(e, { today = nzDate(), upcoming = [], loanMeta = {}, loanDocs = {}, testMode = false } = {}) {
  const hidden = !testMode && isTestBatch(e.BatchID)
  const scheduled = !hidden && isOut(e) && !!e.LoanStartDate && e.LoanStartDate > today
  const booking = !scheduled && upcomingFor(e, upcoming, testMode)
  if (scheduled || booking) {
    const loanTo = scheduled ? e.OnLoanTo : booking.loanTo
    const startDate = scheduled ? e.LoanStartDate : booking.startDate
    return { key: 'booked', loanTo, startDate, endDate: scheduled ? e.LoanEndDate : booking.endDate }
  }
  const on = !hidden && isOut(e)
  if (on && isLoanLongTerm(e.BatchID, { loanMeta, loanDocs })) return { key: 'longterm', loanTo: e.OnLoanTo }
  if (on && e.LoanEndDate && e.LoanEndDate < today) return { key: 'overdue', loanTo: e.OnLoanTo, endDate: e.LoanEndDate }
  if (on) return { key: 'on-loan', loanTo: e.OnLoanTo, endDate: e.LoanEndDate }
  return { key: 'available' }
}

/**
 * Reconciles our about-to-be-saved equipment and history with another
 * session's fresher save (old: _mergeEquipmentAndHistory, the same rules):
 * fresh wins for a genuinely newer loan or return, ours wins if we have a
 * later start date, and history is a straight union by entry id, so nothing
 * on either side is ever dropped.
 */
export function mergeEquipmentAndHistory(ourData, fresh) {
  const freshEquip = Array.isArray(fresh.equipment) ? fresh.equipment : []
  const freshHistory = Array.isArray(fresh.history) ? fresh.history : []
  const ourEquip = Array.isArray(ourData.equipment) ? ourData.equipment : []
  const ourHistory = Array.isArray(ourData.history) ? ourData.history : []

  const ourMap = {}
  ourEquip.forEach((e) => { if (e.id) ourMap[e.id] = e })
  const merged = freshEquip.map((freshItem) => {
    const ours = ourMap[freshItem.id]
    if (!ours) return freshItem
    delete ourMap[freshItem.id]
    const freshOnLoan = freshItem.OnLoanTo && freshItem.Returned !== 'Yes'
    const ourOnLoan = ours.OnLoanTo && ours.Returned !== 'Yes'
    if (freshOnLoan && !ourOnLoan) return freshItem
    if (!freshOnLoan && ourOnLoan) return ours
    if (freshOnLoan && ourOnLoan) return (ours.LoanStartDate || '') >= (freshItem.LoanStartDate || '') ? ours : freshItem
    return ours
  })
  Object.values(ourMap).forEach((e) => merged.push(e))

  const seenIds = new Set(freshHistory.map((h) => h.id))
  const mergedHistory = [...freshHistory]
  ourHistory.forEach((h) => { if (h.id && !seenIds.has(h.id)) mergedHistory.push(h) })
  // The old tracker's sort, kept as it is: ts is a string, so this compares
  // NaN and leaves the order as merged. Matching it keeps the two identical.
  mergedHistory.sort((a, b) => (b.ts || 0) - (a.ts || 0))
  return { equipment: merged, history: mergedHistory }
}

/** loanMeta keys as Firebase allows them: . # $ [ ] / become _ (as saveBin does). */
export function safeKeys(obj = {}) {
  const out = {}
  Object.entries(obj).forEach(([k, v]) => { out[k.replace(/[.#$[\]/]/g, '_')] = v })
  return out
}

/* ── Showing things ── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 2026-10-16 → 16-Oct-2026 (the app's date style). Anything else as it came. */
export function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
  return m ? `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]}-${m[1]}` : String(s || '')
}

/**
 * An item's stored date (MfgDate, PurchaseDate, Counted) as YYYY-MM-DD, a year typed alone as YYYY, or '' when
 * there's none ("TBA", "N/A", "-", blank, a count from the old spreadsheet). Old imports stored them several ways:
 * as that, DD/MM/YYYY, or an Excel day number (counted from 30 Dec 1899, as importDate does); a count is
 * "Counted DD/MM/YYYY" (countItem).
 */
export function storedDate(v) {
  const s = String(v ?? '').trim().replace(/^counted\s+/i, '')
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30 + Number(s))).toISOString().slice(0, 10)
  if (/^(19|20)\d{2}$/.test(s)) return s
  return ''
}

/** The dates the Equipment tab filters by: the hash's `date=` value, the item's field, its label, and its chip with any date or none. */
export const DATE_FILTERS = [
  ['made', 'MfgDate', 'Manufactured', 'Has a manufacture date', 'No manufacture date'],
  ['bought', 'PurchaseDate', 'Purchased', 'Has a purchase date', 'No purchase date'],
  ['counted', 'Counted', 'Last counted', 'Has a count date', 'No count date'],
]

/**
 * The Equipment tab's date filter from its hash (`date=made&from=2015-01-01&to=2019-12-31`, or `none=1` for the ones
 * with no date): { key, field, label, from, to, none }, field '' when there's none. Dates that aren't YYYY-MM-DD are ignored.
 */
export function dateFilterOf(params = {}) {
  const f = DATE_FILTERS.find(([k]) => k === params.date)
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '')
  if (!f) return { key: '', field: '', label: '', has: '', hasNot: '', from: '', to: '', none: false }
  return { key: f[0], field: f[1], label: f[2], has: f[3], hasNot: f[4], from: day(params.from), to: day(params.to), none: params.none === '1' }
}

/**
 * Whether an item passes the date filter. No field: everything does. `none`: only items without that date. Otherwise
 * items with it, between from and to (each optional, both days included); a year alone passes if any of it is in range.
 */
export function matchesDate(e, { field, from = '', to = '', none = false } = {}) {
  if (!field) return true
  const d = storedDate(e?.[field])
  if (none) return !d
  if (!d) return false
  const first = d.length === 4 ? `${d}-01-01` : d, last = d.length === 4 ? `${d}-12-31` : d
  return (!from || last >= from) && (!to || first <= to)
}

/**
 * The Equipment tab's Filters (beside the status chips) from its hash: model, at (the hospital or customer it's on
 * loan or booked to), shelf, tile ('yes' | 'no': has a Tile number or not) and the date filter (dateFilterOf).
 */
export function equipmentFilterOf(params = {}) {
  const tile = params.tile === 'yes' || params.tile === 'no' ? params.tile : ''
  return { model: String(params.model || '').trim(), at: String(params.at || '').trim(), shelf: String(params.shelf || '').trim(), tile, dates: dateFilterOf(params) }
}

const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

/** Whether an item, with its status (statusOf), passes the Filters. Case and spacing at the ends don't matter. */
export function matchesFilters(e, st, f) {
  if (!e) return false
  if (f.model && !sameText(e.Model, f.model)) return false
  if (f.at && !sameText(st?.loanTo, f.at)) return false
  if (f.shelf && !sameText(e.ShelfLocation, f.shelf)) return false
  if (f.tile && (f.tile === 'yes') !== !!String(e.TileNo || '').trim()) return false
  return matchesDate(e, f.dates || {})
}

/** What the pickers offer, from the list ([{ e, st }]): every model, hospital (on loan or booked to) and shelf, each once, sorted. */
export function filterChoices(rows = []) {
  const uniq = (vals) => {
    const seen = new Map()
    for (const v of vals) { const t = String(v || '').trim(); if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t) }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  }
  return { models: uniq(rows.map((x) => x.e?.Model)), places: uniq(rows.map((x) => x.st?.loanTo)), shelves: uniq(rows.map((x) => x.e?.ShelfLocation)) }
}

/** The Filters that are on, as chips: the words, and the hash values that take each off. */
export function filterChips(f) {
  const out = []
  if (f.model) out.push({ key: 'model', label: `Model: ${f.model}`, clear: { model: undefined } })
  if (f.at) out.push({ key: 'at', label: `At: ${f.at}`, clear: { at: undefined } })
  if (f.shelf) out.push({ key: 'shelf', label: `Shelf: ${f.shelf}`, clear: { shelf: undefined } })
  if (f.tile) out.push({ key: 'tile', label: f.tile === 'yes' ? 'Has a Tile' : 'No Tile', clear: { tile: undefined } })
  const d = f.dates || {}
  if (d.field) {
    const label = d.none ? d.hasNot
      : d.from && d.to ? `${d.label} ${fmtDate(d.from)} to ${fmtDate(d.to)}`
        : d.from ? `${d.label} from ${fmtDate(d.from)}` : d.to ? `${d.label} up to ${fmtDate(d.to)}` : d.has
    out.push({ key: 'date', label, clear: { date: undefined, from: undefined, to: undefined, none: undefined } })
  }
  return out
}

/** Every field an item has, in the old tracker's order (old: MF), with its label. */
export const FIELDS = [
  ['CHSAssetNo', 'CHS asset no.'], ['Model', 'Model'], ['Description', 'Description'], ['SerialNo', 'Serial no.'],
  ['PartNo', 'Part no.'], ['MfgDate', 'Manufactured'], ['PurchaseDate', 'Purchased'], ['USPrice', 'US price'],
  ['NZPrice', 'NZ price'], ['TileNo', 'Tile no.'], ['OnLoanTo', 'On loan to'], ['Location', 'Location'],
  ['LoanStartDate', 'Loan start'], ['LoanEndDate', 'Loan end'], ['Returned', 'Returned'], ['Counted', 'Counted'],
  ['Notes', 'Notes'], ['ShelfLocation', 'Shelf location'], ['DeviceID', 'Device ID'], ['LanMAC', 'LAN MAC'],
  ['WlanMAC', 'WLAN MAC'], ['OldCHS', 'Old CHS no.'], ['TileType', 'Tile type'], ['BorrowerEmail', 'Account manager email'],
  ['TileUUID', 'Tile UUID'], ['BatterySerialNo', 'Battery serial no.'],
]

/* ── Search: forgiving, and logical ──
   A word matches when it is somewhere in the text exactly (accents ignored: "whangarei" finds Whangārei),
   or when it matches with spaces and punctuation ignored ("epm12" finds "ePM 12M", "ac9 0400" finds "AC9-0400"),
   or, for a plain word, with a slip of a letter or two in the places people look
   things up by ("waikatoo", "benehart", "ultrasuond"). A word with a digit in it never gets a guess (asset and
   serial numbers, "tv80"): a wrong digit is a different device. A search finds an item only if every word matches; exact matches always come
   before close ones. */

/** Lower case with accents removed. */
const fold = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** Only letters and digits. */
const squash = (s) => s.replace(/[^a-z0-9]+/g, '')

/** How many slips a word is allowed: none for short words or any word with a digit; one up to 7 letters; two beyond. */
function slipsAllowed(w) {
  if (!/^[a-z]+$/.test(w) || w.length < 4) return 0
  return w.length < 8 ? 1 : 2
}

/**
 * The fewest slips (a letter wrong, missing, extra, or two swapped) with which `w` is somewhere inside `text`,
 * if that is at most `max`; else -1. (Sellers' algorithm with swaps.)
 */
function slipsInside(w, text, max) {
  const n = w.length, m = text.length
  if (!n || !m) return -1
  let prev2 = null, prev = new Array(m + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1)
    cur[0] = i
    for (let j = 1; j <= m; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (w[i - 1] === text[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && w[i - 1] === text[j - 2] && w[i - 2] === text[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      cur[j] = v
    }
    prev2 = prev; prev = cur
  }
  const best = Math.min(...prev.slice(1))
  return best <= max ? best : -1
}

/** A record's text ready to search: every value (`all`), and the few fields a slip is forgiven in (`near`). */
const prepare = (all, near) => ({
  hay: all.map(fold).join(' '),
  squashed: all.map((v) => squash(fold(v))).filter(Boolean),
  near: near.map((v) => squash(fold(v))).filter(Boolean),
})

/** 0 for an exact match of `w`, 1–2 for a close one, -1 for none. */
function wordMatch(w, doc) {
  if (doc.hay.includes(w)) return 0
  const sq = squash(w)
  if (!sq) return 0 // punctuation on its own says nothing
  if (doc.squashed.some((t) => t.includes(sq))) return 0
  const max = slipsAllowed(sq)
  if (!max) return -1
  let best = -1
  for (const t of doc.near) {
    const d = slipsInside(sq, t, max)
    if (d >= 0 && (best < 0 || d < best)) best = d
  }
  return best
}

/** The total slips over every word (0 = all exact), or -1 if a word isn't there at all. */
function docMatch(words, doc) {
  let total = 0
  for (const w of words) {
    const d = wordMatch(w, doc)
    if (d < 0) return -1
    total += d
  }
  return total
}

const searchWords = (q) => fold(q).trim().split(/\s+/).filter(Boolean)
const NEAR_EQUIPMENT = ['Model', 'Description', 'CHSAssetNo', 'OnLoanTo', 'Location']

/** An item's rank for these words (lower is better) and whether it needed a guess, or null if it doesn't match. */
function equipmentMatch(e, words) {
  // Every field, as the old search (Object.values): MACs, device IDs, battery serials and the rest too.
  const values = Object.entries(e).filter(([k, v]) => !k.startsWith('_') && (typeof v === 'string' || typeof v === 'number')).map(([, v]) => v)
  const slips = docMatch(words, prepare(values, NEAR_EQUIPMENT.map((k) => e[k])))
  if (slips < 0) return null
  if (slips > 0) return { r: 10 + slips, close: true }
  const has = (v) => docMatch(words, prepare([v], [])) === 0
  if (has(e.Model)) {
    const m = squash(fold(e.Model)), asked = squash(words.join(''))
    return { r: m === asked ? 0 : m.startsWith(asked) ? 1 : 2, close: false }
  }
  if (has(e.CHSAssetNo)) return { r: 3, close: false }
  if (has(e.SerialNo)) return { r: 4, close: false }
  return { r: 5, close: false }
}

const byAssetNo = (a, b) => String(a.CHSAssetNo ?? '').localeCompare(String(b.CHSAssetNo ?? ''), undefined, { numeric: true })

/**
 * Search across what people look an item up by. Every word must match somewhere (see above: accents, spacing and a
 * slip or two are forgiven). Best matches first: the model (exactly it first, then starting with it), then the asset
 * number, then the serial number, then anything else (description, location, who it's on loan to...); within each,
 * by asset number. Close matches (a guess was needed) come after every exact one, fewest slips first.
 */
export function searchEquipment(list, q) {
  const words = searchWords(q)
  if (!words.length) return list
  return list.map((e) => ({ e, m: equipmentMatch(e, words) })).filter((x) => x.m)
    .sort((a, b) => a.m.r - b.m.r || byAssetNo(a.e, b.e))
    .map((x) => x.e)
}

/** This item's history, newest first (by its string timestamp). */
export function historyFor(e, history = []) {
  return history.filter((h) => h.chsAssetNo === e.CHSAssetNo)
    .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
}

/* ── Loans (old: renderLoans and its helpers) ── */

/** Starts within 3 business days in the North Island, else 5, or already has (old: isStartingSoon). */
export function isStartingSoon(today, startDate, island) {
  if (!startDate) return false
  if (startDate <= today) return true
  let businessDays = 0
  let cur = today
  while (cur < startDate) {
    const [y, m, d] = cur.split('-').map(Number)
    const next = new Date(Date.UTC(y, m - 1, d + 1))
    cur = next.toISOString().slice(0, 10)
    const dow = next.getUTCDay()
    if (dow !== 0 && dow !== 6) businessDays++
  }
  return businessDays <= (island === 'North' ? 3 : 5)
}

/**
 * How far ahead an upcoming loan counts as "starting soon" on the Loans tab: a week in the North Island, a fortnight
 * otherwise. A loan whose island isn't set is treated as South: better one too many than one missed.
 */
export const soonWindowDays = (island) => (island === 'North' ? 7 : 14)

/** An upcoming loan or booking that starts within its island's window, or should already have started. */
export function startsSoon(g, today = nzDate()) {
  return !!g.startDate && daysBetween(today, g.startDate) <= soonWindowDays(g.island)
}

/** Whole days from a to b (YYYY-MM-DD). */
export function daysBetween(a, b) {
  if (!a || !b) return 0
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

// Old loans with no BatchID keep their form and account manager under this key.
const legacyKeys = (loanTo, endDate) => [
  'loandoc_' + encodeURIComponent((loanTo || '') + '|||' + (endDate || '')),
  'loandoc_' + (loanTo || '') + '|||' + (endDate || ''),
]

/** A loanMeta key as the database can hold it (old: saveLoanMeta): . # $ [ ] / become _. */
export const metaKey = (k) => String(k || '').replace(/[.#$[\]/]/g, '_')

/** A loan's account manager (old: getLoanAM, then getGroupAM's fallback). */
export function loanAM({ batchId, loanTo, endDate, accountManager }, { loanMeta = {}, loanDocs = {} } = {}) {
  if (batchId && loanMeta[batchId]?.accountManager) return loanMeta[batchId].accountManager
  if (loanTo) {
    const [enc, dec] = legacyKeys(loanTo, endDate)
    const found = loanMeta[metaKey(enc)]?.accountManager || loanMeta[enc]?.accountManager || loanMeta[dec]?.accountManager || loanDocs[enc]?.accountManager || loanDocs[dec]?.accountManager
    if (found) return found
  }
  return accountManager || ''
}

/** A loan's form: by its BatchID, else by the old key. */
export function loanDocFor(g, loanDocs = {}) {
  if (g.batchId && loanDocs[g.batchId]) return loanDocs[g.batchId]
  const [enc, dec] = legacyKeys(g.loanTo, g.endDate)
  return loanDocs[enc] || loanDocs[dec] || null
}

/**
 * The Loans tab's sections, as the old renderLoans builds them:
 *  - items out are grouped by BatchID (old items without one: customer,
 *    location and end date); a later start date makes the loan scheduled;
 *  - a booking in upcomingLoans with the same id as a loan is that loan's
 *    pending items, not a loan of its own;
 *  - needsReassign: started loans still waiting on pending items (not long
 *    term); upcoming: the scheduled loans, then the bookings left over;
 *    current: everything else that isn't long term; longTerm.
 * Test loans are left out unless test mode is on. Each loan carries its
 * account manager, its form's island and notes, whether it's overdue or
 * starting soon, and ghosts: items since transferred to another loan.
 */
export function loanSections({ equipment = [], upcoming = [], loanMeta = {}, loanDocs = {}, today = nzDate(), testMode = false, team = [] } = {}) {
  const ctx = { loanMeta, loanDocs }
  const onLoan = equipment.filter((e) => isOut(e) && !(!testMode && isTestBatch(e.BatchID)))
  const grouped = new Map(), scheduledGrouped = new Map()
  for (const e of onLoan) {
    const scheduled = !!e.LoanStartDate && e.LoanStartDate > today
    const target = scheduled ? scheduledGrouped : grouped
    const key = e.BatchID || (e.OnLoanTo + '|||' + (e.Location || '') + '|||' + (e.LoanEndDate || ''))
    if (!target.has(key)) {
      target.set(key, { key, kind: scheduled ? 'scheduled' : 'loan', batchId: e.BatchID || '', loanTo: e.OnLoanTo, location: e.Location || '',
        startDate: e.LoanStartDate || '', endDate: e.LoanEndDate || '', items: [], pending: [], ghosts: [] })
    }
    target.get(key).items.push(e)
  }
  const finish = (g) => {
    const doc = loanDocFor(g, loanDocs)
    g.am = amName(loanAM(g, ctx), g.items[0]?.BorrowerEmail || g.email || '', team)
    g.longTerm = isLoanLongTerm(g.batchId, ctx)
    g.island = doc?.island || ''
    g.notes = doc ? (doc.notesCell || doc.notes || '') : ''
    g.doc = doc || null
    g.overdue = !g.longTerm && !!g.endDate && g.endDate < today
    g.startingSoon = isStartingSoon(today, g.startDate, g.island)
    return g
  }
  const loans = [...grouped.values()].map(finish)
  const scheduled = [...scheduledGrouped.values()].map(finish)

  // Items transferred out still show on the loan they left, marked as such.
  for (const e of equipment.filter((x) => x._transferNote && isOut(x))) {
    const tn = e._transferNote
    const from = loans.find((g) => (tn.fromBatchId && g.items[0]?.BatchID === tn.fromBatchId) ||
      (g.loanTo === tn.fromLoanTo && (g.endDate || '') === (tn.fromEndDate || '')))
    if (from && !from.ghosts.some((x) => x.id === e.id)) from.ghosts.push(e)
  }

  const merged = new Set()
  for (const g of [...loans, ...scheduled]) {
    const u = g.batchId && upcoming.find((x) => x.id === g.batchId)
    if (u) { g.pending = u.items || []; merged.add(u.id) }
  }
  const bookings = upcoming
    .filter((u) => (testMode || !isTestBatch(u.id)) && !merged.has(u.id))
    .map((u) => finish({ key: u.id, kind: 'booking', batchId: u.id, loanTo: u.loanTo || '', location: u.location || '', startDate: u.startDate || '',
      endDate: u.endDate || '', accountManager: u.accountManager || '', email: u.borrowerEmail || '', items: [], pending: u.items || [], ghosts: [] }))

  return {
    needsReassign: loans.filter((g) => g.pending.length && !g.longTerm),
    upcoming: [...scheduled, ...bookings],
    current: loans.filter((g) => !g.longTerm && !g.pending.length),
    longTerm: loans.filter((g) => g.longTerm),
  }
}

/** The Loans tab's search, account manager filter and sorts (old: renderLoans' toolbar). */
export function filterLoans(list, { q = '', am = '', overdueOnly = false, sort = 'added' } = {}, today = nzDate()) {
  const s = q.toLowerCase()
  const out = list.filter((g) => (!s || g.loanTo.toLowerCase().includes(s) || g.location.toLowerCase().includes(s)) &&
    (!am || g.am === am) && (!overdueOnly || (g.endDate && g.endDate < today)))
  const by = {
    manager: (a, b) => { const ma = (a.am || 'zzz').toLowerCase(), mb = (b.am || 'zzz').toLowerCase(); return ma !== mb ? (ma < mb ? -1 : 1) : (b.startDate || '0000').localeCompare(a.startDate || '0000') },
    recent: (a, b) => (b.startDate || '0000').localeCompare(a.startDate || '0000'),
    alpha: (a, b) => a.loanTo.localeCompare(b.loanTo),
    expiry: (a, b) => ((a.endDate || '9999') < (b.endDate || '9999') ? -1 : 1),
    start: (a, b) => ((a.startDate || '') < (b.startDate || '') ? -1 : 1),
  }[sort]
  return by ? out.sort(by) : out
}

/* ── A loan card's details (old: buildActiveLoanCard and its helpers) ── */

/** Where a loan's testing and dispatch are kept in loanMeta (old: _readinessKey). */
export function readinessKey(g) {
  if (g.batchId) return g.batchId
  return ('loandoc_' + encodeURIComponent((g.loanTo || '') + '|||' + (g.endDate || ''))).replace(/[.#$[\]/]/g, '_')
}

/**
 * The loans that have test reports, by readiness key, from testReports as the old database kept it
 * ({ key: { reportId: details } }; old: _testReportsKeys): their Test reports button is marked. A loan
 * with none left is left out (Firestore gives {} for it, the old database nothing).
 */
export function reportKeysOf(testReports) {
  return Object.entries(testReports || {}).filter(([, r]) => r && typeof r === 'object' && Object.keys(r).length).map(([k]) => k)
}

/**
 * Testing and dispatch, as the old card shows them (old: buildReadinessButtons,
 * its read-only part): "No test required", or a "Not tested" warning for a
 * loan that started in the last 7 days untested; Tested and Dispatched with
 * when, once set. The buttons that set them come with the loan actions.
 */
export function readinessOf(g, { loanMeta = {}, today = nzDate() } = {}) {
  const r = loanMeta[readinessKey(g)] || {}
  const started = !!g.startDate && g.startDate <= today
  const recent = !!g.startDate && daysBetween(g.startDate, today) <= 7
  return {
    noTestRequired: !!r.noTestRequired,
    notTested: !r.noTestRequired && started && recent && !r.tested,
    tested: r.tested ? (r.testedAt || true) : null,
    dispatched: r.dispatched ? (r.dispatchedAt || true) : null,
  }
}

/** An NZ stamp (nzNow): clock time, then +12:00 or +13:00. Old ones say +12:00 all year, so the clock time is what's right. */
const NZ_STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\+1[23]:00$/

/**
 * "15 Oct, 17:40", or "15 Oct 2026, 17:40" with year (old: _fmtReadinessTs). NZ stamps
 * show their clock time as written: the old ones are marked +12:00 even in daylight
 * saving, so read as a moment they'd come out an hour late. Anything else (a UTC time)
 * is converted to NZ time.
 */
export function fmtWhen(ts, { year = false } = {}) {
  if (!ts || ts === true) return ''
  const m = NZ_STAMP.exec(String(ts))
  if (m) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${year ? ' ' + m[1] : ''}, ${m[4]}:${m[5]}`
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10)
  return d.toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), hour: '2-digit', minute: '2-digit', hour12: false })
}

/** The Simpro job on a loan's form: "Job #209677", "(Closed)" once closed, or pending while it's made. */
export function jobOf(doc) {
  const sj = doc?.simproJobId
  if (!sj) return null
  if (typeof sj === 'object') return { label: 'Simpro job being made', pending: true }
  return { label: 'Job #' + sj, closed: !!doc.simproClosedAt, test: String(sj).startsWith('TEST-') }
}

/* ── Overview: the phone's two home screens in one (old: mpRenderToday for
   account managers, mpRenderOverview for Service & Projects) ── */

/** The signed-in person's tracker team record: by name, else by email (old: matchStaffOperator). */
export function memberFor(user, managers = []) {
  if (!user) return null
  const name = (user.displayName || '').trim().toLowerCase(), email = (user.email || '').toLowerCase()
  return (name && managers.find((a) => (a.name || '').trim().toLowerCase() === name)) ||
    (email && managers.find((a) => (a.email || '').toLowerCase() === email)) || null
}

/**
 * The team member a loan's account manager is: by name, else by the email the
 * loan was made with (BorrowerEmail, a booking's borrowerEmail). Loans keep the
 * name typed or picked when they were made, which can differ from the person's
 * hub name ("Jessica Broughan" vs "Jess Broughan"); the email doesn't. The
 * proxy's reminders do the same (amFor_ in backend/apps-script/proxy/Code.js).
 */
export function teamMemberFor(name, email, team = []) {
  const n = String(name || '').trim().toLowerCase(), e = String(email || '').trim().toLowerCase()
  return (n && team.find((m) => (m.name || '').trim().toLowerCase() === n)) ||
    (e && team.find((m) => (m.email || '').trim().toLowerCase() === e)) || null
}
/** The name to show and filter a loan by: its team member's hub name when there is one, else as stored. */
export const amName = (name, email, team = []) => teamMemberFor(name, email, team)?.name || name || ''
/**
 * The account manager's email, always their own from the team (Settings, People and access): found by name, else
 * by the email the loan was made with. Never typed in New loan or Edit, so a customer's address can't go on a loan;
 * '' when the account manager isn't on the team.
 */
export const managerEmail = (name, email, team = []) => String(teamMemberFor(name, email, team)?.email || '').trim()
/** Whether an address is someone's on the team: the only people a loan form is emailed to, never a customer. */
export function isTeamEmail(to, team = []) {
  const e = String(to || '').trim().toLowerCase()
  return !!e && team.some((m) => String(m?.email || '').trim().toLowerCase() === e)
}

/** 'am' (account manager) or 'service' (Service & Projects) (old: amEffectiveRole). */
export const roleOf = (m) => (m ? (m.role === 'service' ? 'service' : 'am') : '')

/**
 * Everyone's loans at a glance, from loanSections' groups:
 *   active      started loans (needs reassigning, current, long term)
 *   ahead       not started yet: scheduled loans, and bookings with a date and
 *               devices, starting after today (old: mpAllUpcoming)
 *   stuck       bookings whose start has come with devices still out on
 *               another loan: "transfers due" (old: mpStuckLoans)
 *   needsTesting  scheduled loans not yet tested or marked no test required
 *   out / dueToday / overdueOut  devices, for the utilisation bar
 *   byAM        active loans per account manager, with how many are overdue
 * Overdue is the Loans tab's (a long-term loan never is), so the numbers agree.
 */
export function overviewOf(sections, { equipment = [], upcoming = [], loanMeta = {}, loanDocs = {}, today = nzDate(), testMode = false, team = [] } = {}) {
  const active = [...sections.needsReassign, ...sections.current, ...sections.longTerm]
  const ahead = sections.upcoming
    .filter((g) => (g.kind === 'scheduled' || (g.startDate && g.pending.length)) && (!g.startDate || g.startDate > today))
  // A booking held up only by devices on long-term loans isn't chased: that's a known, deliberate state (old: checkStuckLoansForAM).
  const blockers = (u) => (u.items || []).map((i) => equipment.find((e) => e && (e.id === i.id || e.CHSAssetNo === i.CHSAssetNo) && isOut(e) && e.OnLoanTo !== u.loanTo)).filter(Boolean)
  const stuck = upcoming.filter((u) => (testMode || !isTestBatch(u.id)) && u.startDate && u.startDate <= today)
    .filter((u) => { const b = blockers(u); return !(b.length && b.every((e) => isLoanLongTerm(e.BatchID, { loanMeta, loanDocs }))) })
    .map((u) => ({ ...u, accountManager: amName(u.accountManager, u.borrowerEmail, team) }))
  const needsTesting = ahead.filter((g) => {
    if (g.kind === 'booking') return false // nothing reserved yet, so nothing to test
    const r = loanMeta[readinessKey(g)] || {}
    return !r.tested && !r.noTestRequired
  })
  // Not started yet and starting within the week (North) or fortnight (South) the Loans tab calls "Starting soon": soonest first.
  const soon = sections.upcoming.filter((g) => g.startDate && g.startDate >= today && startsSoon(g, today))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.loanTo.localeCompare(b.loanTo))
  const devices = (list) => list.reduce((n, g) => n + g.items.length, 0)
  const overdue = active.filter((g) => g.overdue)
  const dueToday = active.filter((g) => !g.overdue && g.endDate === today)
  const byAM = new Map()
  for (const g of active) {
    const am = g.am || 'Unassigned'
    const v = byAM.get(am) || { am, n: 0, overdue: 0 }
    v.n++; if (g.overdue) v.overdue++
    byAM.set(am, v)
  }
  return {
    total: equipment.filter((e) => testMode || !isTestBatch(e.BatchID)).length,
    active, ahead, soon, stuck, needsTesting, overdue,
    out: devices(active), dueTodayOut: devices(dueToday), overdueOut: devices(overdue),
    byAM: [...byAM.values()].sort((a, b) => a.am.localeCompare(b.am)),
  }
}

/** One account manager's part of it (old: mpRenderToday): their loans, what needs doing, what's coming. */
export function yoursOf(ov, name) {
  const active = ov.active.filter((g) => g.am === name)
  return {
    active,
    overdue: active.filter((g) => g.overdue),
    ahead: ov.ahead.filter((g) => g.am === name && g.startDate).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    stuck: ov.stuck.filter((u) => u.accountManager === name),
  }
}

/**
 * How many things need this person (old: mpActionRequiredCount, the tab and app-icon badge):
 * bookings waiting on a transfer and overdue loans, their own for an account manager,
 * everyone's for Service & Projects; none for someone not on the tracker's team.
 */
export function actionCount(ov, me) {
  if (!me) return 0
  if (roleOf(me) === 'service') return ov.stuck.length + ov.overdue.length
  const y = yoursOf(ov, me.name)
  return y.stuck.length + y.overdue.length
}

/* ── Changes (the loan actions). The old tracker's ways of recording them,
   kept so both trackers read each other's changes. ── */

/**
 * A timestamp: NZ wall-clock time with NZ's offset at that moment, "2026-11-24T16:26:00+13:00" in
 * daylight saving, "+12:00" otherwise. The old tracker's nzNow (and this one until 24 Nov 2026)
 * marked every one +12:00, so read stamps with stampMs or fmtWhen, never new Date(). The clock
 * time comes first, as before, so stamps still sort, and compare with a day, as text.
 */
export const nzNow = (d = new Date()) => {
  const wall = d.toLocaleString('sv-SE', { timeZone: 'Pacific/Auckland' }).replace(' ', 'T')
  const min = Math.round((Date.parse(wall + 'Z') - d.getTime()) / 60000)
  return wall + (min < 0 ? '-' : '+') + String(Math.floor(Math.abs(min) / 60)).padStart(2, '0') + ':' + String(Math.abs(min) % 60).padStart(2, '0')
}

/** A stamp for an NZ clock time ("2026-11-24T16:26", seconds optional), with the offset NZ had then: the readiness dialog's picked date and time. */
export function nzStampAt(wall) {
  const w = /T\d{2}:\d{2}$/.test(wall) ? wall + ':00' : wall
  for (const off of ['+13:00', '+12:00']) {
    const t = Date.parse(w + off)
    if (!Number.isNaN(t) && nzNow(new Date(t)) === w + off) return w + off
  }
  return w + '+12:00' // the hour that daylight saving skips
}

/**
 * When a stamp happened, in ms (NaN for none). An NZ stamp (+12:00 or +13:00) is read by its clock
 * time, since old ones say +12:00 even in daylight saving; anything else (a UTC time) as it is.
 */
export function stampMs(ts) {
  if (typeof ts === 'number') return ts
  const m = NZ_STAMP.exec(String(ts || ''))
  if (!m) return ts ? Date.parse(ts) : NaN
  return Date.parse(nzStampAt(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}`))
}

/** A new record id, as the old tracker's uid(): starts with the time, so ids sort by when. */
export const newId = () => 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2)

/**
 * Which testing and dispatch buttons a loan card offers (old: buildReadinessButtons).
 * Upcoming loans always offer them; a started loan only in its first 7 days.
 * One already set always shows, with when, so it can be undone. Skip
 * ("no test required") is offered only while nothing's decided.
 */
export function readinessButtons(g, { loanMeta = {}, today = nzDate() } = {}) {
  const r = loanMeta[readinessKey(g)] || {}
  const upcomingKind = g.kind === 'scheduled' || g.kind === 'booking'
  const open = upcomingKind || (!!g.startDate && g.startDate <= today && daysBetween(g.startDate, today) <= 7)
  return {
    noTestRequired: !!r.noTestRequired ? { on: true, at: r.noTestRequiredAt || '' } : null,
    skip: open && !r.tested && !r.noTestRequired,
    tested: !r.noTestRequired && (open || r.tested) ? { on: !!r.tested, at: r.testedAt || '' } : null,
    dispatched: open || r.dispatched ? { on: !!r.dispatched, at: r.dispatchedAt || '' } : null,
  }
}

/** A readiness entry with one field set or cleared (old: toggleReadiness / confirmReadinessDate). */
export const withReadiness = (r = {}, field, on, at) => ({ ...r, [field]: on, [field + 'At']: on ? (at || nzNow()) : '' })

/** Whether a loan offers Extend: not long term (that one is "Return to active"), and has items or a booking. */
export const canExtend = (g) => !g.longTerm && (g.kind === 'booking' || g.items.length > 0)

/** Why a new end date can't be used, or '' (old: confirmExtendLoan's checks). */
export function extendProblem(g, newDate) {
  if (!newDate) return 'Choose the new end date.'
  if (g.endDate && newDate <= g.endDate) return 'The new date must be after the current end date.'
  return ''
}

/** The equipment with this loan's devices due back on the new date. */
export const extendEquipment = (equipment, g, newDate) => {
  const ids = new Set(g.items.map((e) => e.id))
  return equipment.map((e) => (e && ids.has(e.id) ? { ...e, LoanEndDate: newDate } : e))
}

/**
 * Whether Extend changes a booking's end date too: a booking's own, or the booking a loan keeps under its BatchID
 * for the devices still waiting for it (loanSections' g.pending: "needs reassign", or a scheduled loan short of a
 * device). activateBookings gives each waiting device the booking's endDate as it starts, so a booking left on the
 * old date would start them with it. Never a long-term loan's (that one is "Return to active").
 * (Until 25-Nov-2026 only a booking's own end date was changed.)
 */
export const extendsBooking = (g) => !!g.batchId && !g.longTerm && (g.kind === 'booking' || (g.pending || []).length > 0)

/** The bookings after Extend: the one it changes (extendsBooking) on the new end date; the same list when there's none. */
export function extendedBookings(upcoming, g, newDate) {
  if (!extendsBooking(g) || !upcoming.some((u) => u.id === g.batchId)) return upcoming
  return upcoming.map((u) => (u.id === g.batchId ? { ...u, endDate: newDate } : u))
}

/** Where a loan's form is kept for a given end date: its BatchID, else the old key, which has the end date in it. */
export const loanDocKey = (g, endDate = g.endDate) => g.batchId || legacyKeys(g.loanTo, endDate)[0]

/**
 * A loan's stored form after Extend: the new end date (YYYY-MM-DD, as formDoc keeps it). The form shows its own
 * end date over the loan's (formFromDoc), and its Save puts that date on the devices, the booking and the Simpro
 * job, so a form left with the old date would undo the Extend. No form, a long-term one (no end date) or one
 * already on that date: given back as it is, so nothing is saved (store.jsx changeLoanDoc).
 * (Until 25-Nov-2026 only a form kept under the old key, which moves to the new date, got it; one under a BatchID didn't.)
 */
export function extendedForm(doc, newDate) {
  const to = toISO(newDate || '')
  if (!doc || doc.longTerm || !to || toISO(doc.endDate || '') === to) return doc
  return { ...doc, endDate: to }
}

/* ── Return, and the bookings it can start (old: confirmBatchReturn,
   activateUpcomingLoans / _tryActivateUpcomingLoan) ── */

/** A new BatchID, as the old newBatchId(): 'testbatch_' in test mode. */
export const newBatchId = (testMode = false) => (testMode ? 'testbatch_' : 'batch_') + Date.now()

/**
 * Devices back in the office: each one's loan cleared and marked returned,
 * with a Return entry in the history (newest first, as the old logHistory).
 * Also says what each was on, for the follow-ups (returnFollowUps).
 */
export function returnEquipment(equipment, history, ids, { today = nzDate(), ts = nzNow(), operator = '' } = {}) {
  const want = new Set(ids), returned = [], entries = []
  const next = equipment.map((e) => {
    if (!e || !want.has(e.id) || !isOut(e)) return e
    returned.push({ id: e.id, CHSAssetNo: e.CHSAssetNo, batchId: e.BatchID || '', loanTo: e.OnLoanTo, endDate: e.LoanEndDate || '' })
    entries.push({ operator, id: newId(), ts, chsAssetNo: e.CHSAssetNo, model: e.Model, action: 'Return', loanTo: e.OnLoanTo, location: e.Location, notes: 'Returned ' + oldDate(today) })
    return { ...e, OnLoanTo: '', Location: '', LoanStartDate: '', LoanEndDate: '', Returned: 'Yes', BatchID: '', _transferNote: null }
  })
  return { equipment: next, history: [...entries.reverse(), ...history], returned }
}

/**
 * After a return: a loan with nothing left out has its Simpro job closed and
 * its form removed; one with devices still out has the returned ones taken
 * off its form. A loan from before BatchIDs (keyed by customer and end date)
 * is only ever closed, as the old one does.
 */
export function returnFollowUps(equipmentAfter, returned) {
  const close = [], prune = [], seen = new Set()
  for (const r of returned) {
    if (r.batchId) {
      if (seen.has(r.batchId)) continue
      seen.add(r.batchId)
      const left = equipmentAfter.some((e) => e && e.BatchID === r.batchId && isOut(e))
      if (left) prune.push({ key: r.batchId, assetNos: returned.filter((x) => x.batchId === r.batchId).map((x) => x.CHSAssetNo) })
      else close.push({ key: r.batchId, loanTo: r.loanTo })
    } else if (r.loanTo && !seen.has('|' + r.loanTo)) {
      seen.add('|' + r.loanTo)
      if (!equipmentAfter.some((e) => e && e.OnLoanTo === r.loanTo && e.Returned !== 'Yes')) close.push({ key: legacyKeys(r.loanTo, r.endDate)[0], loanTo: r.loanTo })
    }
  }
  return { close, prune }
}

/**
 * The copy of a loan's form kept for History as its devices come back (21 Dec 2026, Peter: returning the last
 * device deleted the form, and each device back was taken off it first, so a trial's accessories couldn't be
 * checked against it afterwards). `past` is the copy so far (or null) and `form` the loan form now, before this
 * return takes anything off it (or null, already gone). The copy is the form as it is now with every device it has
 * listed (a row once on it stays, updated if it changed), `back` the day each came back ([{ no, on }]), and
 * `returnedOn` once nothing is left out. `devices` are the returned devices' records: one the form never listed (a
 * form never saved lists what's on loan as it opens) is added from its record; `info` (customer, place, dates,
 * account manager, from the devices as they were on loan) fills any of those the form left blank. null when there's
 * no form or copy.
 * Kept in the loan's meta as pastForm (store.jsx returnItems); only History reads it (pastFormDoc).
 */
export function keepPastForm(past, form, { returned = [], devices = [], info = {}, today = nzDate(), closed = false } = {}) {
  if (!past && !form) return null
  const norm = (no) => String(no ?? '').trim().toLowerCase()
  const rowsOf = (d) => (Array.isArray(d?.savedRows) ? d.savedRows.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim())) : [])
  const itemsOf = (d) => (Array.isArray(d?.items) ? d.items.filter((i) => i && String(i.CHSAssetNo || '').trim()) : [])
  // The older list, each entry replaced by its newer version, then what's new.
  const merge = (older, newer, k) => {
    const out = older.map((x) => ({ k: k(x), v: x }))
    for (const x of newer) { const i = out.findIndex((o) => o.k === k(x)); if (i >= 0) out[i].v = x; else out.push({ k: k(x), v: x }) }
    return out.map((o) => o.v)
  }
  const back = merge(Array.isArray(past?.back) ? past.back.filter((b) => b && b.no) : [],
    returned.map((no) => String(no ?? '').trim()).filter(Boolean).map((no) => ({ no, on: today })), (b) => norm(b.no))
  const rows = merge(rowsOf(past), rowsOf(form), (r) => norm(r[0]) || JSON.stringify(r))
  const items = merge(itemsOf(past), itemsOf(form), (i) => norm(i.CHSAssetNo))
  for (const e of devices) {
    const no = String(e?.CHSAssetNo || '').trim()
    if (!no) continue
    if (rows.length && !rows.some((r) => norm(r[0]) === norm(no))) rows.push([no, e.Model || '', e.Description || e.Model || '', e.SerialNo || e.PartNo || '', ''])
    if (!items.some((i) => norm(i.CHSAssetNo) === norm(no))) items.push({ CHSAssetNo: no, Model: e.Model || '', Description: e.Description || '', SerialNo: e.SerialNo || e.PartNo || '' })
  }
  const copy = { ...(past || {}), ...(form || {}), savedRows: rows, items, back, keptOn: today }
  for (const k of ['loanTo', 'location', 'startDate', 'endDate', 'accountManager']) if (!String(copy[k] ?? '').trim() && info?.[k]) copy[k] = info[k]
  if (closed) copy.returnedOn = today
  return copy
}

/**
 * A kept copy (keepPastForm) as the loan form prints it (loanFormHtml, loanFormRtf): its details, every device that
 * went out with "Back <date>" in its notes, the accessories, the checklists for its machines with what was ticked
 * as needed, and the mounting. null with no copy.
 */
export function pastFormDoc(past, { equipment = [], checklists = [] } = {}) {
  if (!past) return null
  const items = Array.isArray(past.items) ? past.items.filter(Boolean) : []
  const f = formFromDoc(past, { longTerm: !!past.longTerm }, items, equipment, '')
  const back = new Map((Array.isArray(past.back) ? past.back : []).filter((b) => b && b.no).map((b) => [String(b.no).trim().toLowerCase(), b.on]))
  const rows = f.rows.filter((r) => r.some((c) => String(c ?? '').trim())).map((r) => {
    const on = back.get(String(r[0] ?? '').trim().toLowerCase())
    return on ? [r[0], r[1], r[2], r[3], [r[4], 'Back ' + fmtDate(on)].filter(Boolean).join(' · ')] : r
  })
  const models = [...new Set([...items.map((e) => e.Model), ...rows.map((r) => r[1])].map((m) => String(m || '').trim()).filter(Boolean))]
  return { ...f, startDate: toISO(f.startDate), endDate: toISO(f.endDate), rows, accessories: cleanAccessories(f.accessories), checklists: checklistsFor(checklists, { demoType: past.demoType || '', models }, f.checks),
    mounting: mountQuestions(models, f.mounts), items, longTerm: !!past.longTerm, returnedOn: past.returnedOn || '' }
}

/**
 * Bookings whose start has come get the devices that are free now, earliest
 * booking first (old: activateUpcomingLoans). A device still out on someone
 * else's loan stays waiting (no automatic transfer); a booking whose end has
 * passed takes nothing. A device moved from another loan keeps a note, so it
 * shows on that loan as transferred out. Returns the new equipment and
 * history, the changes to make to /upcomingLoans ({ id, items } for what's
 * still waiting, { id, remove: true } once all are out, and { id, items,
 * entry } for a booking that has to be made) and audit entries.
 *
 * A device "out" on a loan that hasn't started yet, with dates that don't
 * clash, isn't really out: the booking takes it, and that loan keeps its
 * claim as a booking (deferToIncumbent), as planNewLoan does. Without this
 * such a booking waited forever, since nothing ever comes back from a loan
 * that never left (19 Oct: a 19–20 Oct booking stuck behind five devices
 * pencilled in for a 29 Oct – 9 Nov loan). `only` starts just that booking;
 * `upcoming` should still be all of them, so a loan keeping its claim is
 * added to its existing booking rather than a new one replacing it.
 */
export function activateBookings(equipment, history, upcoming, { today = nzDate(), ts = nzNow(), only = null, loanMeta = {} } = {}) {
  const eq = [...equipment], entries = [], changes = [], audits = []
  let list = [...upcoming]
  const deferred = new Set(), had = new Set(upcoming.map((u) => u.id))
  const due = upcoming.filter((u) => (!only || u.id === only) && u.startDate && u.startDate <= today).sort((a, b) => ((a.startDate || '') < (b.startDate || '') ? -1 : 1))
  for (const u of due) {
    const expired = !!u.endDate && u.endDate < today
    const waiting = []
    let took = false
    for (const item of u.items || []) {
      const idx = eq.findIndex((e) => e && (e.id === item.id || e.CHSAssetNo === item.CHSAssetNo))
      if (idx < 0) continue
      const prev = eq[idx]
      const prevLoanTo = prev.OnLoanTo || ''
      const out = !!prevLoanTo && prevLoanTo !== u.loanTo && prev.Returned !== 'Yes'
      const later = out && !!prev.LoanStartDate && prev.LoanStartDate > today && !datesOverlap(prev.LoanStartDate, prev.LoanEndDate || '', u.startDate, u.endDate || '')
      if (expired || (out && !later)) { waiting.push(item); continue }
      if (later) {
        const d = deferToIncumbent(list, loanMeta, prev, u.loanTo, u.startDate, u.endDate, { ts, operator: null })
        list = d.upcoming; entries.push(d.entry); deferred.add(d.changedId)
      }
      const moved = prevLoanTo && prevLoanTo !== u.loanTo && !later
      if (moved) {
        entries.push({ id: newId(), ts, chsAssetNo: prev.CHSAssetNo, model: prev.Model, action: 'Transfer', loanTo: u.loanTo, location: u.location,
          loanStart: u.startDate, loanEnd: u.endDate, batchId: u.id, operator: null,
          notes: `Auto-transferred from ${prevLoanTo} (${prev.Location || ''}) to ${u.loanTo} (${u.location}) — upcoming loan started ${u.startDate}` })
        audits.push(['items_transferred', `${prev.CHSAssetNo} auto-transferred from ${prevLoanTo} to ${u.loanTo} — upcoming loan started ${u.startDate}`,
          { assetNo: prev.CHSAssetNo, fromLoanTo: prevLoanTo, toLoanTo: u.loanTo, items: [prev.CHSAssetNo] }, 'System (auto)'])
      }
      if (later) {
        audits.push(['items_transferred', `${prev.CHSAssetNo} to ${u.loanTo} (starts ${oldDate(u.startDate)}) first; ${prevLoanTo}'s later loan (starts ${oldDate(prev.LoanStartDate)}) keeps it booked`,
          { assetNo: prev.CHSAssetNo, fromLoanTo: prevLoanTo, toLoanTo: u.loanTo, items: [prev.CHSAssetNo] }, 'System (auto)'])
      }
      eq[idx] ={ ...prev, OnLoanTo: u.loanTo, Location: u.location, LoanStartDate: u.startDate, LoanEndDate: u.endDate, Returned: 'No', BatchID: u.id,
        BorrowerEmail: u.borrowerEmail || '', _upcomingLoanId: null,
        _transferNote: moved ? { fromLoanTo: prevLoanTo, fromLocation: prev.Location || '', fromBatchId: prev.BatchID || '', fromEndDate: prev.LoanEndDate || '',
          toLoanTo: u.loanTo, toStartDate: u.startDate, transferredOn: today } : (prev._transferNote || null) }
      took = true
    }
    if (took) changes.push(waiting.length ? { id: u.id, items: waiting } : { id: u.id, remove: true })
  }
  for (const id of deferred) {
    const x = list.find((y) => y.id === id)
    changes.push(had.has(id) ? { id, items: x.items } : { id, items: x.items, entry: x })
  }
  // The old one logs each as it goes, newest first.
  return { equipment: eq, history: [...entries.reverse(), ...history], changes, audits }
}

/* ── Long term (old: convertLoanToLongTerm, confirmLongTermToActive) ── */

/** Why a long-term loan can't come back with this end date, or '' (old: confirmLongTermModal's checks). */
export function returnToActiveProblem(g, newDate, today = nzDate()) {
  if (!newDate) return 'Choose the new end date.'
  if (newDate < today) return 'The end date can’t be in the past.'
  if (g.startDate && newDate < g.startDate) return 'The end date can’t be before the loan started.'
  return ''
}

/** The date offered for bringing one back: its start if that's still ahead, else today. */
export const suggestedReturnDate = (g, today = nzDate()) => (g.startDate && g.startDate > today ? g.startDate : today)

/** A loan from before BatchIDs: where its form is kept (customer and end date). */
export const legacyLoanDocKey = (loanTo, endDate) => legacyKeys(loanTo, endDate)[0]

/** A date as Simpro wants it (old: _simproPush's _toISO): YYYY-MM-DD from that or DD/MM/YYYY. */
export function toISO(d) {
  if (!d) return ''
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : d
}

/** A Simpro job number that's real: not missing, not the "being made" placeholder. */
export const jobNumber = (id) => (id != null && typeof id !== 'object' && id !== 'pending' && !Number.isNaN(Number(id)) ? Number(id) : null)

/* ── Edit and delete (old: confirmReassignAM's edit branches, _performDeleteLoan,
   deleteScheduledLoanByKey, deleteUpcomingLoanPrompt) ── */

/** The demo types offered (old: demoTypeOptionsHtml): the fixed ones, the ones people added, and the current one if it's neither. */
export const DEMO_TYPES = ['Conference/Presentation', 'Clinical Trial', 'Hotswap']
export function demoTypeOptions(custom = [], current = '') {
  const known = [...DEMO_TYPES, ...custom.filter((t) => t && !DEMO_TYPES.includes(t))]
  return current && !known.includes(current) ? [...known, current] : known
}

/**
 * A loan's devices with the edited details. As the old edit, a field left
 * blank keeps what it had: only what's filled in changes.
 */
export function editEquipment(equipment, g, f) {
  const nos = new Set(g.items.map((e) => e.CHSAssetNo))
  const set = {
    ...(f.loanTo ? { OnLoanTo: f.loanTo } : {}), ...(f.location ? { Location: f.location } : {}),
    ...(f.startDate ? { LoanStartDate: f.startDate } : {}), ...(f.endDate ? { LoanEndDate: f.endDate } : {}),
    ...(f.email ? { BorrowerEmail: f.email } : {}),
  }
  return equipment.map((e) => (e && nos.has(e.CHSAssetNo) ? { ...e, ...set } : e))
}

/** A booking with the edited details, blanks keeping what it had (old: the upcoming-loan edit). */
export const editBooking = (u, f) => ({
  ...u,
  ...(f.loanTo ? { loanTo: f.loanTo } : {}), ...(f.location ? { location: f.location } : {}),
  ...(f.startDate ? { startDate: f.startDate } : {}), ...(f.endDate ? { endDate: f.endDate } : {}),
  ...(f.am ? { accountManager: f.am } : {}), ...(f.email ? { borrowerEmail: f.email } : {}),
})

/** Why the edited dates can't be saved, or ''. (The old one saved anything; an end before the start breaks every list.) */
export function editProblem(g, f) {
  const start = f.startDate || g.startDate, end = f.endDate || g.endDate
  if (start && end && end < start) return 'The end date is before the start date.'
  return ''
}

/**
 * A loan deleted by an admin: its devices cleared as if returned, each with a
 * Return entry saying so (old: _performDeleteLoan, deleteScheduledLoanByKey).
 */
export function deleteLoanEquipment(equipment, history, g, { ts = nzNow(), operator = '' } = {}) {
  const ids = new Set(g.items.map((e) => e.id)), nos = new Set(g.items.map((e) => e.CHSAssetNo))
  const note = g.kind === 'scheduled' ? 'Scheduled loan deleted by admin' : 'Loan deleted by admin'
  const entries = []
  const next = equipment.map((e) => {
    if (!e || !(ids.has(e.id) || nos.has(e.CHSAssetNo))) return e
    entries.push({ operator, id: newId(), ts, chsAssetNo: e.CHSAssetNo, model: e.Model, action: 'Return', loanTo: e.OnLoanTo, location: e.Location, notes: note })
    return { ...e, OnLoanTo: '', Location: '', LoanStartDate: '', LoanEndDate: '', Returned: 'Yes', BatchID: '', _transferNote: null }
  })
  return { equipment: next, history: [...entries.reverse(), ...history] }
}

/* ── New loan, add items, transfer (old: submitBatchLoan and its doLoan,
   _doAddItemsToLoan, _doAddItemsToUpcoming, confirmReassignAM's move
   branch, _deferToIncumbentUpcoming) ── */

export const JOB_TYPES = ['Demo', 'PMV - On site', 'PMV - Back to base', 'Repair', 'Install/EquipChk', 'AED']
export const ISLANDS = ['North', 'South']

/** An item by its asset number, however it was typed or scanned. */
export function findAsset(equipment, no) {
  const n = String(no || '').trim().toLowerCase()
  return n ? equipment.find((e) => e && e.CHSAssetNo && e.CHSAssetNo.trim().toLowerCase() === n) : undefined
}

/** Where an asset label's QR code points: this asset's record in the tracker, by its asset number. */
export const LABEL_ORIGIN = 'https://internal.chsnz.co.nz'
export const labelUrl = (assetNo) => `${LABEL_ORIGIN}/equipment/#/equipment?item=${encodeURIComponent(String(assetNo || '').trim())}`

/**
 * What a scanned code means: the asset number inside a label's link (labelUrl, in the address or its
 * #/equipment?item= part), or the code as it is (the older labels hold just the asset number).
 */
export function assetNoFromScan(raw) {
  const text = String(raw || '').trim()
  if (!/^https?:\/\//i.test(text)) return text
  try {
    const u = new URL(text)
    const hash = u.hash.includes('?') ? u.hash.slice(u.hash.indexOf('?') + 1) : ''
    return new URLSearchParams(hash).get('item') || new URLSearchParams(u.search).get('item') || text
  } catch { return text }
}

/* A maker's barcode in GS1 form (the UDI on a device's label) has numbered parts ("application identifiers"):
   01 the product (GTIN), 11 when it was made (YYMMDD), 17 its expiry, 10 the lot, 21 the serial number. Each has a
   fixed length or runs to a GS character (the scanner keeps GS; Scanner.jsx). */
const GS1_FIXED = { '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 }
const GS1_VARIABLE = new Set(['10', '21', '22', '30', '37', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99',
  '240', '241', '242', '243', '250', '251', '253', '254', '400', '401', '402', '403', '420', '421', '422', '8004', '8020'])
const GS = '\x1D'

function gs1Ai(t, i) {
  for (const len of [2, 3, 4]) {
    const ai = t.slice(i, i + len)
    if (len === 2 && GS1_FIXED[ai]) return { ai, size: GS1_FIXED[ai] }
    if (len === 4 && /^3[1-6]\d\d$/.test(ai)) return { ai, size: 6 } // weights and measures: 6 digits
    if (len === 4 && ai === '7003') return { ai, size: 10 }
    if (GS1_VARIABLE.has(ai)) return { ai, size: 0 }
  }
  return null
}

/** A GTIN's last digit checks the rest (GS1's mod 10), so a serial number that happens to start 01 isn't taken apart. */
export function gtinOk(d) {
  if (!/^\d{14}$/.test(d)) return false
  let sum = 0
  for (let i = 0; i < 13; i++) sum += Number(d[i]) * (i % 2 === 0 ? 3 : 1)
  return (10 - (sum % 10)) % 10 === Number(d[13])
}

/** A GS1 date (YYMMDD; a 00 day means the month) as YYYY-MM-DD, the 1st for a month alone (as serial-read dates are kept). */
function gs1Date(v) {
  const m = /^(\d\d)(\d\d)(\d\d)$/.exec(v || '')
  if (!m || +m[2] < 1 || +m[2] > 12) return ''
  const y = 2000 + Number(m[1]), d = m[3] === '00' ? 1 : Number(m[3])
  const date = new Date(Date.UTC(y, +m[2] - 1, d))
  return date.getUTCMonth() === +m[2] - 1 ? date.toISOString().slice(0, 10) : ''
}

/**
 * A maker's GS1 barcode read into its parts: { gtin, serial, lot, made, expiry } (dates YYYY-MM-DD), or null when the
 * code isn't one. Read as the scanner gives it (the parts run together, GS between the variable ones), as printed
 * ("(01)…(11)…(21)…") or as a GS1 Digital Link address (https://…/01/<gtin>/21/<serial>). As it comes, it counts only
 * when it starts 01 with a GTIN whose check digit is right.
 */
export function readGs1(raw) {
  let t = String(raw || '').trim().replace(/^\][A-Za-z]\d/, '') // a symbology prefix some scanners add (]d2, ]C1)
  const parts = {}
  if (/^https?:\/\//i.test(t)) {
    let u
    try { u = new URL(t) } catch { return null }
    const seg = u.pathname.split('/').filter(Boolean)
    const at = seg.indexOf('01')
    if (at < 0 || !gtinOk(seg[at + 1] || '')) return null
    for (let i = at; i + 1 < seg.length; i += 2) { try { parts[seg[i]] = decodeURIComponent(seg[i + 1]) } catch { parts[seg[i]] = seg[i + 1] } }
    for (const [k, v] of u.searchParams) if (/^\d{2,4}$/.test(k)) parts[k] = v
  } else if (/^\(\d{2,4}\)/.test(t)) {
    for (const m of t.matchAll(/\((\d{2,4})\)([^(]*)/g)) parts[m[1]] = m[2].replaceAll(GS, '').trim()
    if (!parts['01'] && !parts['21']) return null
  } else {
    t = t.replace(/^\x1D+/, '')
    if (!/^01\d{14}/.test(t) || !gtinOk(t.slice(2, 16))) return null
    let i = 0
    while (i < t.length) {
      if (t[i] === GS) { i++; continue }
      const a = gs1Ai(t, i)
      if (!a) break
      i += a.ai.length
      let end = a.size ? i + a.size : t.indexOf(GS, i)
      if (end < 0) end = t.length
      parts[a.ai] = t.slice(i, end)
      i = end
    }
  }
  return { gtin: parts['01'] || '', serial: (parts['21'] || '').trim(), lot: (parts['10'] || '').trim(), made: gs1Date(parts['11']), expiry: gs1Date(parts['17']) }
}

const codeList = (codes) => (Array.isArray(codes) ? codes : [codes]).map((c) => String(c || '').trim()).filter(Boolean)
const isLabelLink = (c) => /^https?:\/\//i.test(c) && assetNoFromScan(c) !== c

/**
 * A scan into the asset number box (the camera on Add assets and the item form): the number on a CHS label, from its
 * link (labelUrl) or as the older labels hold it. `codes` is every code in view: a label's link wins, then a code shaped
 * like an asset number, then any plain code. A maker's barcode or another web address is refused with why.
 */
export function assetNoFromLabel(codes) {
  const list = codeList(codes)
  const link = list.find(isLabelLink)
  if (link) return { no: assetNoFromScan(link) }
  const plain = list.map((c) => c.replaceAll(GS, '')).filter((c, i) => !readGs1(list[i]) && !/^https?:\/\//i.test(c))
  const no = plain.find((c) => /^[A-Z]{0,4}\d{3,7}[A-Z]?$/i.test(c)) || plain[0]
  if (no) return { no }
  return { problem: list.some((c) => readGs1(c)) ? 'That’s the maker’s barcode. Scan the CHS asset label.' : 'That code is a web address, not a CHS asset label.' }
}

/**
 * A scan into a serial number box: the serial from a maker's GS1 barcode (part 21), with when it was made (part 11)
 * where it has one; else a plain code, less an "SN:" in front. `codes` is every code in view: a GS1 serial wins; two or
 * more plain codes (the serial and the part number, say) are given as `choices`, for the person to pick. A CHS label,
 * a web address, or a maker's barcode with no serial in it (only the product or lot) is refused with why.
 */
export function serialFromScan(codes) {
  const list = codeList(codes)
  for (const c of list) { const g = readGs1(c); if (g?.serial) return { serial: g.serial, made: g.made } }
  const plain = [...new Set(list
    .filter((c) => !readGs1(c) && !/^https?:\/\//i.test(c))
    .map((c) => c.replaceAll(GS, '').replace(/^(s\/n|sn|serial(\s*no\.?)?)\s*[:#]\s*|^(s\/n|sn)\s+/i, '').trim())
    .filter(Boolean))]
  if (plain.length === 1) return { serial: plain[0] }
  if (plain.length > 1) return { choices: plain }
  if (list.some(isLabelLink)) return { problem: 'That’s the CHS asset label. Scan the maker’s serial number barcode.' }
  if (list.some((c) => readGs1(c))) return { problem: 'That barcode has the product code but no serial number. Scan the one beside SN.' }
  return { problem: 'That code is a web address, not a serial number.' }
}

/**
 * What a camera scan puts in an asset's boxes (Add assets, the item form): `field` is CHSAssetNo, SerialNo or
 * BatterySerialNo; `slot` is the asset's boxes as they are. Gives { set: { field: value, … } }, { choices } (several
 * barcodes in view: which is the serial?) or { problem }. A serial scan also fills Manufactured when it's empty and the
 * maker's barcode says when; the asset's own number is never taken for its serial (an older label is a plain barcode too).
 */
export function scanFill(field, codes, slot = {}) {
  if (field === 'CHSAssetNo') {
    const r = assetNoFromLabel(codes)
    return r.problem ? r : { set: { CHSAssetNo: r.no } }
  }
  const r = serialFromScan(codes)
  if (r.problem) return r
  const own = String(slot.CHSAssetNo || '').trim().toLowerCase()
  const notOwn = (c) => !own || c.toLowerCase() !== own
  if (r.choices) {
    const left = r.choices.filter(notOwn)
    if (left.length > 1) return { choices: left }
    r.serial = left[0] // two or more, and at most one was the asset number
  }
  if (!notOwn(r.serial)) return { problem: 'That’s the CHS asset number. Scan the maker’s serial number barcode.' }
  const set = { [field]: r.serial }
  if (field === 'SerialNo' && r.made && !String(slot.MfgDate || '').trim()) set.MfgDate = r.made
  return { set }
}

/**
 * What a photo of a device's network screen (a Mindray's Maintenance › Device Location; read by shared/macRead.js
 * readScreenText) puts in an asset's Device ID, LAN MAC and WLAN MAC boxes. An empty box takes what was read; a box
 * that holds something else keeps it, and the read value is offered (a misread B for 8 mustn't replace a right one).
 * With no LAN MAC on the screen, one MAC with no label is taken as it (as the Test Bench does), marked to check.
 * Returns { set, rows: [{ field, label, value, fixed, status: 'in' | 'same' | 'offer', was }], others, lanMatches }.
 */
export function networkFill(read, slot = {}) {
  const r = read || {}
  const others = (r.others || []).map((o) => o.value)
  let lan = r.lanMac
  if (!lan && !r.wlanMac && others.length === 1) { lan = { ...r.others[0], fixed: true }; others.length = 0 }
  const hex = (v) => String(v || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase()
  const set = {}, rows = []
  for (const [field, label, hit] of [['DeviceID', 'Device ID', r.deviceId], ['LanMAC', 'LAN MAC', lan], ['WlanMAC', 'WLAN MAC', r.wlanMac]]) {
    if (!hit?.value) continue
    const was = String(slot[field] || '').trim()
    const status = !was ? 'in' : hex(was) === hex(hit.value) ? 'same' : 'offer'
    if (status === 'in') set[field] = hit.value
    rows.push({ field, label, value: hit.value, fixed: !!hit.fixed, status, was })
  }
  return { set, rows, others, lanMatches: r.lanMatchesDeviceId ?? null }
}

/** An item by its id or its asset number (a label's link carries the number; a loan's row links by id). */
export function findByIdOrNo(equipment, key) {
  const k = String(key || '').trim()
  return k ? equipment.find((e) => e && e.id === k) || findAsset(equipment, k) : undefined
}

/** Two loans' dates overlap (an open end overlaps everything after the start). */
export const datesOverlap = (aStart, aEnd, bStart, bEnd) => (!aEnd || aEnd >= bStart) && (!bEnd || bEnd >= aStart)

/**
 * What a waiting device is held up by, for a loan or booking `g`: null if nothing (free, or already on it);
 * { e, why: 'out' } still out on a loan that has started; { e, why: 'booked' } booked to someone whose dates
 * clash with g's; { e, why: 'later' } booked to someone from after g ends, which doesn't hold g up at all.
 */
export function heldUpBy(e, g, today = nzDate()) {
  if (!e || !isOut(e) || e.BatchID === g.batchId) return null
  if (!e.LoanStartDate || e.LoanStartDate <= today) return { e, why: 'out' }
  return { e, why: datesOverlap(e.LoanStartDate, e.LoanEndDate || '', g.startDate || '', g.endDate || '') ? 'booked' : 'later' }
}

/**
 * Other claims on device `no` whose dates overlap loan or booking `g`: the loan it is on now (if not `g`) and
 * every other booking waiting for it. One device can't be in two places, so each is a clash the tracker points
 * out: two bookings both waiting for one free device (only the earlier gets it when it starts), a booking that
 * starts before the loan holding its device is due back, a loan whose device is wanted by a booking that starts
 * before it ends. [{ kind: 'holding' | 'waiting', id, loanTo, startDate, endDate }], soonest first.
 */
export function clashesFor(no, g, { equipment = [], upcoming = [], testMode = false } = {}) {
  const key = String(no || '').trim().toLowerCase()
  if (!key || !g) return []
  const own = (id) => !!id && (id === g.batchId || id === g.key)
  const overlaps = (start, end) => datesOverlap(start || '', end || '', g.startDate || '', g.endDate || '')
  const out = []
  const e = findAsset(equipment, no)
  if (e && isOut(e) && !own(e.BatchID) && !(!e.BatchID && e.OnLoanTo === g.loanTo) && overlaps(e.LoanStartDate, e.LoanEndDate)) {
    out.push({ kind: 'holding', id: e.BatchID || '', loanTo: e.OnLoanTo, startDate: e.LoanStartDate || '', endDate: e.LoanEndDate || '' })
  }
  for (const u of upcoming) {
    if (!u || own(u.id) || (!testMode && isTestBatch(u.id))) continue
    if (!(u.items || []).some((i) => String(i.CHSAssetNo || '').trim().toLowerCase() === key)) continue
    if (overlaps(u.startDate, u.endDate)) out.push({ kind: 'waiting', id: u.id, loanTo: u.loanTo || '', startDate: u.startDate || '', endDate: u.endDate || '' })
  }
  return out.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))
}

/** "17-Nov-2026 – 20-Nov-2026", or from a date with no end. */
export const dateRange = (start, end) => (start ? fmtDate(start) : '') + (end ? ` – ${fmtDate(end)}` : start ? ' on' : '')

/**
 * The devices a loan or booking `g` is still waiting on, grouped by the loan holding them (old: openStuckLoanReassign,
 * for every holder, not just the first): [{ key: 'loan:…', from, nos }], in the order the waiting devices are listed.
 * A device booked to someone from after `g` ends doesn't hold it up, so it isn't here.
 */
export function reassignGroups(g, all, equipment = [], today = nzDate()) {
  const groups = []
  for (const p of g.pending || []) {
    const e = equipment.find((x) => x && (x.id === p.id || x.CHSAssetNo === p.CHSAssetNo))
    const held = heldUpBy(e, g, today)
    if (!held || held.why === 'later') continue
    const from = all.find((x) => x !== g && x.kind !== 'booking' && x.items.some((i) => i.id === e.id))
    if (!from) continue
    const key = from.kind + ':' + from.key
    let grp = groups.find((x) => x.key === key)
    if (!grp) groups.push((grp = { key, from, nos: [] }))
    grp.nos.push(e.CHSAssetNo)
  }
  return groups
}

/**
 * "I have the devices" (the account manager's one confirm when a loan starts): everything loan or booking `g`
 * is still waiting on that is held by another loan, grouped by the loan holding it, each with its devices, in the
 * order `g` lists them. A device in the office, or booked to someone from after `g` ends, isn't here (nothing
 * to confirm: the first starts by itself, the second doesn't hold `g` up). Nothing is returned for a loan that
 * hasn't started: its start date is when the question is asked. `due` is whether to ask now.
 * [{ key: 'loan:…', from, items: [equipment], nos }]; `count` is the devices in all of them.
 */
export function handoverFor(g, all, equipment = [], today = nzDate()) {
  const started = !!g && !!g.startDate && g.startDate <= today
  const groups = started
    ? reassignGroups(g, all, equipment, today).map((x) => ({ ...x, items: x.nos.map((no) => x.from.items.find((i) => i.CHSAssetNo === no)).filter(Boolean) })).filter((x) => x.items.length)
    : []
  return { due: groups.length > 0, groups, count: groups.reduce((n, x) => n + x.items.length, 0) }
}

/** A holder's remaining stops as the address carries them (?queue=): '[["loan:b2","100112,100374"], …]'. */
export const encodeQueue = (groups) => (groups.length ? JSON.stringify(groups.map((x) => [x.key, x.nos.join(',')])) : undefined)
export function decodeQueue(text) {
  try {
    const q = JSON.parse(text || '[]')
    return Array.isArray(q) ? q.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && x[1]).map(([key, nos]) => ({ key, nos })) : []
  } catch { return [] }
}

/**
 * Where "reassign" goes for `g`, starting with its holder number `i` (the one clicked): that loan, Transfer open with
 * the devices `g` waits on from it ticked and `g` chosen; the other holders follow one by one (queue).
 */
export function reassignParams(g, groups, i = 0) {
  const first = groups[i], rest = groups.filter((_, j) => j !== i)
  return { open: first.key, act: 'transfer', to: g.kind + ':' + g.key, nos: first.nos.join(','), ...(rest.length ? { queue: encodeQueue(rest) } : {}) }
}

/**
 * The loans a transfer can go to, the best first: those of `am` (the account manager of the loan being fixed), then
 * everyone else's, each A to Z by customer (then soonest start). `mine` marks the first kind.
 */
export function transferTargets(targets, { am = '' } = {}) {
  const who = String(am || '').trim().toLowerCase()
  const mine = (x) => !!who && String(x.am || '').trim().toLowerCase() === who
  return targets.map((x) => ({ x, mine: mine(x) })).sort((a, b) =>
    (b.mine - a.mine) || String(a.x.loanTo || '').localeCompare(String(b.x.loanTo || ''), undefined, { numeric: true, sensitivity: 'base' })
      || String(a.x.startDate || '').localeCompare(String(b.x.startDate || '')))
}

/** A loan in the pickers: kind, customer, when it's due or starts, Simpro job, and its account manager unless it's `am`'s. */
export function loanLabel(x, am = '') {
  const job = jobOf(x.doc)
  const when = x.kind === 'loan' ? (x.endDate ? 'due ' + fmtDate(x.endDate) : 'no end date') : 'starts ' + fmtDate(x.startDate)
  return `${x.kind === 'booking' ? 'Booking' : x.kind === 'scheduled' ? 'Scheduled' : 'Active'}: ${x.loanTo} (${when})${job && !job.pending ? ' · ' + job.label : ''}${x.am && x.am !== am ? ' · ' + x.am : ''}`
}

/** What to tell someone after devices were added to loan `g` (store.addItems' result `r`). */
export function addedText(g, r) {
  const n = r.added.length
  return `${n} ${n === 1 ? 'item' : 'items'} added to ${g.loanTo}`
    + (r.booked?.length ? `; ${r.booked.length} still out elsewhere, booked to follow` : '')
    + (r.moved?.length ? `; taken off ${[...new Set(r.moved.map((e) => e.OnLoanTo))].join(', ')}: their loan form and Simpro job still list ${r.moved.length === 1 ? 'it' : 'them'}` : '')
    + (r.reclaimed?.length ? `; taken from bookings for ${[...new Set(r.reclaimed)].join(', ')}: make sure they’re back in time` : '')
    + '.'
}

/** A loan's slips for these words (0 exact, more is worse), or -1: customer, location, account manager and Simpro job number. */
function loanMatch(x, words) {
  const values = [x.loanTo, x.location, x.am, jobNumber(x.doc?.simproJobId)].filter((v) => v != null && v !== '')
  return docMatch(words, prepare(values, [x.loanTo, x.location, x.am].filter((v) => v != null && v !== '')))
}

/** Every word of `q` is somewhere in the loan's customer, location, account manager or Simpro job number (a slip or two forgiven). */
export function matchLoan(x, q) {
  const words = searchWords(q)
  return !words.length || loanMatch(x, words) >= 0
}

/**
 * Overview's search: the equipment (searchEquipment: asset no., model, serial and every other field) and the
 * loans (matchLoan: customer, location, account manager, job number) looked up by the same words at once.
 * Equipment is best match first; loans exact matches first, then newest start first. Close matches (a slip
 * forgiven) come last in each list, and `close` says how many of each there are (only present when there are some).
 * Nothing typed, nothing found.
 */
export function searchAll(q, { equipment = [], loans = [] } = {}) {
  const words = searchWords(q)
  if (!words.length) return { equipment: [], loans: [] }
  const eq = equipment.filter(Boolean).map((e) => ({ e, m: equipmentMatch(e, words) })).filter((x) => x.m)
    .sort((a, b) => a.m.r - b.m.r || byAssetNo(a.e, b.e))
  const ln = loans.map((g) => ({ g, slips: loanMatch(g, words) })).filter((x) => x.slips >= 0)
    .sort((a, b) => a.slips - b.slips || (b.g.startDate || '0000').localeCompare(a.g.startDate || '0000'))
  const close = { equipment: eq.filter((x) => x.m.close).length, loans: ln.filter((x) => x.slips > 0).length }
  return { equipment: eq.map((x) => x.e), loans: ln.map((x) => x.g), ...(close.equipment || close.loans ? { close } : {}) }
}

/** Why a new loan can't be made yet, or '' (old: submitBatchLoan's checks, in its order). */
export function newLoanProblem(f) {
  if (!String(f.loanTo || '').trim() || !String(f.location || '').trim()) return 'Fill in who it’s on loan to and where.'
  if (!f.startDate) return 'Choose the start date.'
  if (!f.longTerm) {
    if (!f.endDate) return 'Choose the end date.'
    if (f.endDate < f.startDate) return 'The end date is before the start date.'
  }
  if (!f.am) return 'Choose the account manager.'
  if (!f.email || !f.email.includes('@')) return 'There’s no email for this account manager in Settings, People and access, so the loan form can’t be sent to them.'
  if (!f.longTerm) {
    if ((f.jobType || 'Demo') === 'Demo' && !f.demoType) return 'Choose the demo type.'
    if (!f.island) return 'Choose the shipping island: it sets how much notice shipping needs.'
  }
  return ''
}

/** A loan to the same customer, place and end date already exists (old: _findExistingLoanMatch): add to that one instead. */
export function existingLoanMatch(equipment, upcoming, f, testMode = false) {
  const lt = String(f.loanTo || '').trim().toLowerCase(), loc = String(f.location || '').trim().toLowerCase()
  return equipment.some((e) => e && isOut(e) && e.OnLoanTo.trim().toLowerCase() === lt && (e.Location || '').trim().toLowerCase() === loc && e.LoanEndDate === f.endDate) ||
    upcoming.some((u) => u && (testMode || !isTestBatch(u.id)) && (u.loanTo || '').trim().toLowerCase() === lt && (u.location || '').trim().toLowerCase() === loc && u.endDate === f.endDate)
}

/**
 * What an asset number would do on a new loan or added to one, for the line
 * under it: not found, free, out on another loan (and whether the dates
 * clash), or booked next for someone.
 */
export function assetStatus(equipment, upcoming, no, { startDate = '', endDate = '', loanTo = '', testMode = false, loanMeta = {}, loanDocs = {}, today = nzDate() } = {}) {
  const e = findAsset(equipment, no)
  if (!e) return { found: false }
  const out = isOut(e) && e.OnLoanTo !== loanTo
  const clash = out && datesOverlap(e.LoanStartDate || '', e.LoanEndDate || '', startDate, endDate)
  const notStarted = out && !!e.LoanStartDate && e.LoanStartDate > today
  // What planNewLoan does with it: on the loan now; booked to follow (still out); or on it now with the later booking keeping its claim.
  const will = !out ? 'now' : notStarted && !clash ? 'reclaim' : 'follow'
  const next = upcomingFor(e, upcoming, testMode)
  // Other bookings already waiting for it on overlapping dates: this loan would clash with them.
  const waiting = clashesFor(no, { loanTo, startDate, endDate }, { equipment, upcoming, testMode }).filter((c) => c.kind === 'waiting' && c.loanTo !== loanTo)
  return { found: true, item: e, out, clash, will, longTerm: out && isLoanLongTerm(e.BatchID, { loanMeta, loanDocs }), next: next && next.loanTo !== loanTo ? next : null, waiting }
}

/**
 * A later loan claims an item that a booking not yet started had first, with
 * dates that don't clash: that booking keeps its claim as a waiting booking
 * instead of losing it (old: _deferToIncumbentUpcoming).
 */
function deferToIncumbent(upcoming, loanMeta, item, newLoanTo, newStart, newEnd, { ts, operator }) {
  const id = item.BatchID || legacyKeys(item.OnLoanTo, item.LoanEndDate || '')[0]
  let list = upcoming
  let u = list.find((x) => x.id === id)
  if (!u) {
    u = { id, loanTo: item.OnLoanTo, location: item.Location || '', startDate: item.LoanStartDate || '', endDate: item.LoanEndDate || '',
      accountManager: loanMeta[id]?.accountManager || '', borrowerEmail: item.BorrowerEmail || '', items: [] }
    list = [...list, u]
  }
  if (!(u.items || []).some((i) => i.CHSAssetNo === item.CHSAssetNo)) {
    const next = { ...u, items: [...(u.items || []), { id: item.id, CHSAssetNo: item.CHSAssetNo, Model: item.Model, SerialNo: item.SerialNo }] }
    list = list.map((x) => (x.id === id ? next : x))
  }
  const entry = { operator, id: newId(), ts, chsAssetNo: item.CHSAssetNo, model: item.Model, action: 'Converted', loanTo: item.OnLoanTo, location: item.Location, batchId: id,
    notes: `Deferred to upcoming — ${newLoanTo}'s earlier, non-overlapping booking (${oldDate(newStart)}${newEnd ? ' – ' + oldDate(newEnd) : ''}) claimed this item first.` }
  return { upcoming: list, entry, changedId: id }
}

/**
 * A new loan (old: doLoan). Each device that's free, or out on a loan whose
 * dates don't clash, goes straight on it; one still out with a clash is
 * booked on it, waiting (the loan's /upcomingLoans entry, under the same
 * BatchID). A device on a loan not started yet but with no clash keeps that
 * loan's claim as a booking. Returns the new equipment, history and
 * bookings, which bookings changed, and what went on it.
 */
export function planNewLoan({ equipment, history, upcoming, loanMeta = {} }, f, assetNos, { batchId, today = nzDate(), ts = nzNow(), operator = '' } = {}) {
  const eq = [...equipment]
  let list = [...upcoming]
  const entries = [], changed = new Set(), skipped = [], reclaimed = []
  const seen = new Set()
  const picked = assetNos.map((no) => findAsset(eq, no)).filter((e) => e && !seen.has(e.id) && seen.add(e.id))
  const direct = [], booked = []
  for (const item of picked) {
    let out = isOut(item) && item.OnLoanTo !== f.loanTo
    if (out && item.LoanStartDate && item.LoanStartDate > today && !datesOverlap(item.LoanStartDate, item.LoanEndDate || '', f.startDate, f.endDate)) out = false
    ;(out ? booked : direct).push(item)
  }
  const loaned = []
  for (const item of direct) {
    const idx = eq.findIndex((e) => e && e.id === item.id)
    const cur = eq[idx]
    if (isOut(cur) && cur.BatchID && cur.BatchID !== batchId) {
      if (datesOverlap(cur.LoanStartDate || '', cur.LoanEndDate || '', f.startDate, f.endDate)) { skipped.push(cur); continue }
      if (cur.LoanStartDate && cur.LoanStartDate > today) {
        reclaimed.push(cur.OnLoanTo)
        const d = deferToIncumbent(list, loanMeta, cur, f.loanTo, f.startDate, f.endDate, { ts, operator })
        list = d.upcoming; entries.push(d.entry); changed.add(d.changedId)
      }
    }
    eq[idx] = { ...cur, OnLoanTo: f.loanTo, Location: f.location, LoanStartDate: f.startDate, LoanEndDate: f.longTerm ? '' : f.endDate, Returned: 'No', BatchID: batchId, BorrowerEmail: f.email }
    entries.push({ operator, id: newId(), ts, chsAssetNo: cur.CHSAssetNo, model: cur.Model, action: 'Loan', loanTo: f.loanTo, location: f.location,
      loanStart: f.startDate, loanEnd: f.longTerm ? '' : f.endDate, notes: f.notes || '', batchId, _pdfKey: batchId })
    loaned.push(eq[idx])
  }
  if (booked.length) {
    list = [...list, { id: batchId, loanTo: f.loanTo, location: f.location, startDate: f.startDate || '', endDate: f.longTerm ? '' : (f.endDate || ''),
      accountManager: f.am, borrowerEmail: f.email, items: booked.map((e) => ({ id: e.id, CHSAssetNo: e.CHSAssetNo, Model: e.Model, SerialNo: e.SerialNo })) }]
    changed.add(batchId)
    for (const item of booked) {
      entries.push({ operator, id: newId(), ts, chsAssetNo: item.CHSAssetNo, model: item.Model, action: 'Loan', loanTo: f.loanTo, location: f.location,
        loanStart: f.startDate, loanEnd: f.longTerm ? '' : f.endDate, notes: (f.notes ? f.notes + ' — ' : '') + `Booked as upcoming (currently on loan to ${item.OnLoanTo})`, batchId, _pdfKey: batchId })
    }
  }
  return { equipment: eq, history: [...entries.reverse(), ...history], upcoming: list, changed: [...changed], loaned: [...loaned, ...booked], booked, skipped, reclaimed }
}

/**
 * Devices added to a loan or a booking (old: the basket's _doBasketAddToLoan,
 * which both the desktop and the phone used; a booking is added to under its
 * own id). Nothing is refused:
 *   - a free device goes straight on, its record written (so a booking's is
 *     claimed, as a scheduled loan under the booking's id);
 *   - to a loan still to come, one out elsewhere is booked to follow, on the
 *     booking under this id (made if there isn't one), unless it's on a loan
 *     not started yet whose dates don't clash, which it's taken from;
 *   - to a loan already started, one out elsewhere is moved straight onto it
 *     (`moved`, for the warning the old one gave);
 *   - one taken from a loan not started yet leaves it a booking (deferToIncumbent).
 */
export function planAddItems({ equipment, history, upcoming, loanMeta = {} }, g, assetNos, { batchId, today = nzDate(), ts = nzNow(), operator = '' } = {}) {
  const eq = [...equipment]
  let list = [...upcoming]
  const entries = [], changed = new Set(), added = [], booked = [], moved = [], reclaimed = []
  const start = g.startDate || today, end = g.endDate || ''
  const future = !!g.startDate && g.startDate > today
  const email = g.items?.[0]?.BorrowerEmail || g.email || ''
  const seen = new Set()
  for (const no of assetNos) {
    const idx = eq.findIndex((e) => e && e.CHSAssetNo && e.CHSAssetNo.trim().toLowerCase() === String(no).trim().toLowerCase())
    if (idx < 0 || seen.has(idx)) continue
    seen.add(idx)
    const cur = eq[idx]
    if (isOut(cur) && cur.BatchID === batchId) continue // already on it
    const out = isOut(cur) && cur.OnLoanTo !== g.loanTo
    const notStarted = out && !!cur.LoanStartDate && cur.LoanStartDate > today
    if (future && out && !(notStarted && !datesOverlap(cur.LoanStartDate, cur.LoanEndDate || '', start, end))) { booked.push(cur); continue }
    if (notStarted) {
      reclaimed.push(cur.OnLoanTo)
      const d = deferToIncumbent(list, loanMeta, cur, g.loanTo, start, end, { ts, operator })
      list = d.upcoming; entries.push(d.entry); changed.add(d.changedId)
    } else if (out) moved.push(cur)
    eq[idx] = { ...cur, OnLoanTo: g.loanTo, Location: g.location, LoanStartDate: start, LoanEndDate: end, Returned: 'No', BatchID: batchId, BorrowerEmail: email }
    entries.push({ operator, id: newId(), ts, chsAssetNo: cur.CHSAssetNo, model: cur.Model, action: 'Loan', loanTo: g.loanTo, location: g.location, loanStart: g.startDate, loanEnd: g.endDate, notes: 'Added to existing loan', batchId })
    added.push(eq[idx])
  }
  if (booked.length) {
    const u = list.find((x) => x.id === batchId) || list.find((x) => x.loanTo === g.loanTo && x.startDate === g.startDate && (x.endDate || '') === (g.endDate || ''))
      || { id: batchId, loanTo: g.loanTo, location: g.location, startDate: g.startDate || '', endDate: g.endDate || '', accountManager: g.am || g.accountManager || '', borrowerEmail: email, items: [] }
    const items = [...(u.items || [])]
    for (const b of booked) {
      if (!items.some((i) => i.CHSAssetNo === b.CHSAssetNo)) items.push({ id: b.id, CHSAssetNo: b.CHSAssetNo, Model: b.Model, SerialNo: b.SerialNo })
      entries.push({ operator, id: newId(), ts, chsAssetNo: b.CHSAssetNo, model: b.Model, action: 'Loan', loanTo: g.loanTo, location: g.location, loanStart: g.startDate, loanEnd: g.endDate, notes: `Booked as upcoming (currently on loan to ${b.OnLoanTo})`, batchId })
    }
    list = list.some((x) => x.id === u.id) ? list.map((x) => (x.id === u.id ? { ...u, items } : x)) : [...list, { ...u, items }]
    changed.add(u.id)
  }
  return { equipment: eq, history: [...entries.reverse(), ...history], upcoming: list, changed: [...changed], added: [...added, ...booked], booked, moved, reclaimed, skipped: [] }
}

/**
 * Devices moved from one loan to another (old: confirmReassignAM, move to an
 * existing loan). The target is a loan (it gets a BatchID if it had none) or
 * a booking (the moved ones come off its waiting list). Each gets a Transfer
 * entry and the target's details.
 */
export function planTransfer({ equipment, history }, g, nos, target, { targetBatchId, ts = nzNow(), operator = '' } = {}) {
  const move = new Set(nos)
  const moved = g.items.filter((e) => move.has(e.CHSAssetNo)), remaining = g.items.filter((e) => !move.has(e.CHSAssetNo))
  const backfill = target.kind !== 'booking' && !target.batchId ? new Set(target.items.map((e) => e.CHSAssetNo)) : new Set()
  const entries = []
  const eq = equipment.map((e) => {
    if (!e) return e
    if (backfill.has(e.CHSAssetNo)) return { ...e, BatchID: targetBatchId }
    if (!move.has(e.CHSAssetNo) || !moved.some((m) => m.id === e.id)) return e
    entries.push({ operator, id: newId(), ts, chsAssetNo: e.CHSAssetNo, model: e.Model, action: 'Transfer', loanTo: target.loanTo, location: target.location,
      loanStart: target.startDate, loanEnd: target.endDate, batchId: targetBatchId,
      notes: `Reassigned from ${g.loanTo} (${g.location || ''}) to ${target.loanTo} (${target.location})` })
    return { ...e, OnLoanTo: target.loanTo, Location: target.location, LoanStartDate: target.startDate, LoanEndDate: target.endDate, BatchID: targetBatchId }
  })
  return { equipment: eq, history: [...entries.reverse(), ...history], moved, remaining }
}

/* ── The loan form (old: generateLoanDoc, saveLoanDocChanges) ── */

/**
 * The devices a loan's form lists (old: openLoanDocForGroup): those on it,
 * then its booking's waiting ones, noted "Awaiting return from …" only when
 * still held up elsewhere; their details come from the equipment list.
 */
export function formItems(g, equipment = []) {
  const live = (i) => equipment.find((e) => e && (e.id === i.id || e.CHSAssetNo === i.CHSAssetNo)) || i
  const items = (g.items || []).map(live)
  const have = new Set(items.map((e) => String(e.CHSAssetNo || '').trim().toLowerCase()))
  for (const i of g.pending || []) {
    const e = live(i)
    const no = String(e.CHSAssetNo || '').trim().toLowerCase()
    if (!no || have.has(no)) continue
    have.add(no)
    items.push({ ...e, _pendingNote: heldUpBy(e, g) && heldUpBy(e, g).why !== 'later' ? `Awaiting return from ${e.OnLoanTo}${e.LoanEndDate ? ` (due ${oldDate(e.LoanEndDate)})` : ''}` : '' })
  }
  return items
}

/** A saved row as [asset, model, description, serial, notes] (old: _parseLoanDocRow). An old 4-column row has no model: it's looked up. */
function parseRow(r, equipment) {
  const s = (v) => String(v ?? '')
  if (r.length >= 5) return [0, 1, 2, 3, 4].map((i) => s(r[i]))
  return [s(r[0]), r.length === 4 ? s(findAsset(equipment, r[0])?.Model) : '', s(r[1]), s(r[2]), s(r[3])]
}

/**
 * A loan form's device rows: [asset, model, description, serial, notes]. Its
 * saved rows if it has them, with any device on the loan since (transferred
 * in, from a booking) added at the bottom, as the old form did; else from the
 * devices, with 3 spare.
 */
export function formRows(doc, items = [], equipment = []) {
  const row = (e) => [e.CHSAssetNo || '', e.Model || '', e.Description || e.Model || '', e.SerialNo || e.PartNo || '', e._pendingNote || '']
  const saved = Array.isArray(doc?.savedRows) ? doc.savedRows.filter((r) => Array.isArray(r) && r.some(Boolean)) : []
  if (!saved.length) return [...items.map(row), ['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']]
  const rows = saved.map((r) => parseRow(r, equipment))
  const have = new Set(rows.map((r) => r[0].trim().toLowerCase()))
  return [...rows, ...items.filter((e) => e.CHSAssetNo && !have.has(e.CHSAssetNo.trim().toLowerCase())).map(row)]
}

/** Added devices go at the bottom of a form's saved rows, if it has any (old: _doAddItemsToLoan's _mergedSavedRows). */
export function rowsWithAdded(doc, added) {
  if (!Array.isArray(doc?.savedRows) || !doc.savedRows.length) return null
  return [...doc.savedRows, ...added.map((e) => [e.CHSAssetNo || '', e.Model || '', e.Description || e.Model || '', e.SerialNo || e.PartNo || '', ''])]
}

/** Rows without the ones whose asset number is in `nos` (a device that left). */
export const rowsWithout = (rows, nos) => {
  const gone = new Set([...nos].map((n) => String(n || '').trim().toLowerCase()))
  return (rows || []).filter((r) => !gone.has(String(r[0] || '').trim().toLowerCase()))
}

/**
 * The loan form saved (old: saveLoanDocChanges): the whole document, with
 * what the form doesn't show carried over from what's stored (Simpro job,
 * job and demo type, island, long term), so a save never wipes them.
 */
export function formDoc(form, stored = {}, info = {}) {
  const job = jobNumber(stored?.simproJobId) ?? (typeof stored?.simproJobId === 'string' && stored.simproJobId.startsWith('TEST-') ? stored.simproJobId : null)
  const doc = {
    loanTo: form.loanTo || info.loanTo || '', location: form.location || info.location || '',
    startDate: toISO(form.startDate) || info.startDate || '', endDate: toISO(form.endDate) || info.endDate || '',
    accountManager: form.accountManager || info.accountManager || '', contactNumber: form.contactNumber || info.contactNumber || '',
    jobType: info.jobType || stored?.jobType || '', demoType: info.demoType || stored?.demoType || '', island: info.island || stored?.island || '',
    longTerm: typeof info.longTerm === 'boolean' ? info.longTerm : !!stored?.longTerm,
    items: (form.items || []).map((e) => ({ CHSAssetNo: e.CHSAssetNo || '', Model: e.Model || '', Description: e.Description || '', SerialNo: e.SerialNo || '' })),
    savedRows: (form.rows || []).filter((r) => r.some((c) => String(c || '').trim())).map((r) => r.map((c) => String(c || '').trim())),
    notesCell: form.notes || '', authCell: form.shipping || '',
  }
  // Accessories: what the form gives, else what it had (saves that don't know about them keep them).
  const acc = cleanAccessories(form.accessories !== undefined ? form.accessories : stored?.accessories)
  if (acc.length) doc.accessories = acc
  // Checklist ticks (checklistsFor): the same way.
  const checks = cleanChecks(form.checks !== undefined ? form.checks : stored?.checks)
  if (checks.length) doc.checks = checks
  // Mounting (mountQuestions): the same way.
  const mounts = cleanMounts(form.mounts !== undefined ? form.mounts : stored?.mounts)
  if (mounts.length) doc.mounts = mounts
  if (job != null) doc.simproJobId = job
  if (stored?.simproClosedAt) doc.simproClosedAt = stored.simproClosedAt
  return doc
}

/**
 * What a loan form save changed, as words for the audit and activity logs (never the text itself):
 * customer, address, dates, account manager, contact number, device rows, accessories, checklist, mounting, notes, shipping details.
 * `before` is the stored form. Its device rows are compared only once it has saved rows: a new loan's first save
 * (finishing it) writes them from its devices for the first time, which isn't a change anyone made.
 */
export function formChanges(before, after) {
  const b = before || {}, a = after || {}
  const same = (x, y) => String(x ?? '').trim() === String(y ?? '').trim()
  const rowsOf = (d) => JSON.stringify((Array.isArray(d.savedRows) ? d.savedRows : []).map((r) => (r || []).map((c) => String(c ?? '').trim())).filter((r) => r.some(Boolean)))
  const out = []
  if (!same(b.loanTo, a.loanTo)) out.push('customer')
  if (!same(b.location, a.location)) out.push('address')
  if (!same(toISO(b.startDate || ''), toISO(a.startDate || '')) || !same(toISO(b.endDate || ''), toISO(a.endDate || ''))) out.push('dates')
  if (!same(b.accountManager, a.accountManager)) out.push('account manager')
  if (!same(b.contactNumber, a.contactNumber)) out.push('contact number')
  if (Array.isArray(b.savedRows) && rowsOf(b) !== rowsOf(a)) out.push('device rows')
  if (JSON.stringify(cleanAccessories(b.accessories)) !== JSON.stringify(cleanAccessories(a.accessories))) out.push('accessories')
  if (JSON.stringify(cleanChecks(b.checks)) !== JSON.stringify(cleanChecks(a.checks))) out.push('checklist')
  if (JSON.stringify(cleanMounts(b.mounts)) !== JSON.stringify(cleanMounts(a.mounts))) out.push('mounting')
  if (!same(b.notesCell ?? b.notes, a.notesCell ?? a.notes)) out.push('notes')
  if (!same(b.authCell, a.authCell)) out.push('shipping details')
  return out
}

/**
 * What a loan form shows when it opens (LoanForm.jsx): its stored document, else the loan's own details (`info`).
 * The same rule gives a stored document as the form would show it, for formOverStored.
 */
export function formFromDoc(doc, info = {}, items = [], equipment = [], today = '') {
  return {
    loanTo: doc?.loanTo || info.loanTo || '', location: doc?.location || info.location || '',
    startDate: doc?.startDate || info.startDate || today, endDate: info.longTerm ? '' : (doc?.endDate || info.endDate || ''),
    accountManager: doc?.accountManager || info.accountManager || '', contactNumber: doc?.contactNumber || info.contactNumber || '',
    rows: formRows(doc, items, equipment), notes: doc?.notesCell || doc?.notes || '', shipping: doc?.authCell || '', accessories: cleanAccessories(doc?.accessories),
    checks: cleanChecks(doc?.checks), mounts: cleanMounts(doc?.mounts),
  }
}
const FORM_FIELDS = ['loanTo', 'location', 'startDate', 'endDate', 'accountManager', 'contactNumber', 'rows', 'notes', 'shipping', 'checks', 'mounts']
const sameValue = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '')

/**
 * A loan form saved from what it showed (`opened`: formFromDoc when it opened, or what it last saved), which may
 * be out of date, onto the document stored now (`stored`). Each field the person changed is theirs; every other
 * one is what's stored now, and accessories are merged line by line (mergeAccessories), so a save never puts
 * back what someone else changed meanwhile. The details the form doesn't show (job and demo type, island) are
 * the stored ones too. Gives { form, info } for formDoc. With nothing opened or nothing stored, as they are.
 * (24-Nov-2026: a form opened from an out-of-date copy showed no accessories; saved, it would have written
 * none over the 29 just added, and every other field back as it was.)
 */
export function formOverStored(form, opened, stored, { info = {}, equipment = [], today = '' } = {}) {
  if (!opened || !stored) return { form, info }
  const now = formFromDoc(stored, info, form.items || [], equipment, today)
  const out = { ...form }
  for (const k of FORM_FIELDS) if (sameValue(form[k], opened[k])) out[k] = now[k]
  if (form.accessories !== undefined) out.accessories = mergeAccessories(form.accessories, opened.accessories, stored.accessories)
  const keep = (k) => (stored[k] != null ? stored[k] : info[k])
  return { form: out, info: { ...info, jobType: keep('jobType'), demoType: keep('demoType'), island: keep('island') } }
}

/**
 * A loan's accessories saved from a list that may be out of date: the lines the person added, changed or took
 * off (against `opened`, the list they started from) are applied to the lines stored now (`stored`), so lines
 * someone else saved meanwhile are kept. When nothing changed meanwhile, simply theirs.
 */
export function mergeAccessories(mine, opened, stored) {
  const m = cleanAccessories(mine), o = cleanAccessories(opened), n = cleanAccessories(stored)
  if (sameValue(o, n)) return m
  const key = (a) => (a.code ? accKey(a.code) : 'name:' + a.name.toLowerCase())
  const was = new Map(o.map((a) => [key(a), a])), now = new Map(m.map((a) => [key(a), a]))
  const out = []
  for (const a of n) {
    const k = key(a)
    if (was.has(k) && !now.has(k)) continue                                    // they took it off
    out.push(now.has(k) && !sameValue(now.get(k), was.get(k)) ? now.get(k) : a) // they changed or added it, else as stored
  }
  const have = new Set(out.map(key))
  // What they added, or changed after someone else took it off.
  for (const a of m) if (!have.has(key(a)) && (!was.has(key(a)) || !sameValue(a, was.get(key(a))))) out.push(a)
  return out
}

/**
 * Devices typed into a loan form's table that aren't on the loan. The table is only the printed sheet:
 * a device is put on a loan with Add items, so one typed here is never booked, tracked or returned.
 */
export function formAssetsNotOnLoan(rows = [], items = [], equipment = []) {
  const on = new Set((items || []).map((e) => String(e?.CHSAssetNo || '').trim().toLowerCase()))
  const out = []
  for (const r of rows || []) {
    const no = String(r?.[0] || '').trim()
    if (!no || on.has(no.toLowerCase())) continue
    const e = findAsset(equipment, no)
    if (e && !out.includes(e.CHSAssetNo)) out.push(e.CHSAssetNo)
  }
  return out
}

/* ── Accessories on a loan: cuffs, sensors, lead sets… by code and quantity, kept on its form
   (loanDocs/<key>.accessories, Firestore loans/{key}.form). Optional: a loan with none shows nothing. ── */

const accKey = (code) => String(code || '').toLowerCase().replace(/[\s\-_.]/g, '')

/** A loan's accessories tidied: [{ code, name, qty, stock? }], code or name needed, qty a whole number 1–999, the same code once (quantities added). `stock`: how many of the line came out of stock (Stock tab), left out when none. */
export function cleanAccessories(list) {
  const out = [], at = new Map()
  for (const a of Array.isArray(list) ? list : []) {
    const code = String(a?.code || '').trim(), name = String(a?.name || '').trim()
    if (!code && !name) continue
    const qty = Math.min(999, Math.max(1, Math.round(Number(a?.qty) || 1)))
    const stock = Math.min(999, Math.max(0, Math.round(Number(a?.stock) || 0)))
    const k = code ? accKey(code) : 'name:' + name.toLowerCase()
    if (at.has(k)) { const x = out[at.get(k)]; x.qty = Math.min(999, x.qty + qty); if (stock) x.stock = Math.min(999, (x.stock || 0) + stock); if (!x.name && name) x.name = name; continue }
    at.set(k, out.length)
    out.push({ code, name, qty, ...(stock ? { stock } : {}) })
  }
  return out
}

/* The accessory list (Manage › Accessories): what the picker offers, kept in its own Firestore document,
   settings/equipmentAccessories { items: [{ code, name, group, models, alts? }], updatedAt, by }. Codes and names, a
   group (SpO2, NIBP…) and the monitor models each fits; never prices. `alts`: the other codes it goes by, such as
   the Mindray P/N on the bag of an accessory sold under a CHS code (MoneyWorks: "040-005973-00 … Sell under CODE
   CHS100293"); a code is matched by its own code or any of these (accessoryByCode). */

export const ACCESSORY_LIST_MAX = 2000
export const accessoryKey = (a) => (a.code ? accKey(a.code) : 'name:' + String(a.name || '').trim().toLowerCase())
const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** One list item tidied: { code, name, group, models[], alts?[] }, or null with neither code nor name. models may be
    "N17, ePM 12M", alts "040-005973-00, 101037" (each once, never its own code; left off when there are none). */
export function cleanAccessoryItem(x) {
  const code = cut(x?.code, 60), name = cut(x?.name, 200)
  if (!code && !name) return null
  const raw = Array.isArray(x?.models) ? x.models : String(x?.models ?? '').split(/[,;/|\n]+/)
  const models = [...new Set(raw.map((m) => cut(m, 40)).filter(Boolean))].slice(0, 20)
  const out = { code, name, group: cut(x?.group, 60), models }
  const seen = new Set([accKey(code)].filter(Boolean)), alts = []
  for (const c of Array.isArray(x?.alts) ? x.alts : String(x?.alts ?? '').split(/[,;|\n]+/)) {
    const v = cut(c, 60), k = accKey(v)
    if (v && k && !seen.has(k)) { seen.add(k); alts.push(v) }
  }
  if (alts.length && code) out.alts = alts.slice(0, 10)
  return out
}

/** Every code an accessory goes by: its own, then its other codes. */
export const accessoryCodes = (a) => [a?.code, ...(a?.alts || [])].map((c) => String(c || '').trim()).filter(Boolean)

/** The list item a code is (its own code or one of its other codes, dashes and spaces aside), or null. */
export function accessoryByCode(code, list = []) {
  const k = accKey(code)
  if (!k) return null
  return cleanAccessoryList(list).find((a) => accessoryCodes(a).some((c) => accKey(c) === k)) || null
}

/** The list tidied: each item once (by code, else by name; a later one wins), by group then name. */
export function cleanAccessoryList(items) {
  const by = new Map()
  for (const x of Array.isArray(items) ? items : []) { const a = cleanAccessoryItem(x); if (a) by.set(accessoryKey(a), a) }
  return [...by.values()].sort((a, b) => (a.group || '~').localeCompare(b.group || '~') || (a.name || a.code).localeCompare(b.name || b.code)).slice(0, ACCESSORY_LIST_MAX)
}

// A spreadsheet's headings, however they're written ("Part No.", "Item code", "Description", "Fits"…).
const HEAD = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim()
const ACC_HEADINGS = [
  ['code', /^(code|item code|part ?(no|number|#)|part|product code|sku|cat(alogue)? ?(no|number)|order code|ref(erence)?|mindray code|accessory code)$/],
  ['name', /^(name|accessory|accessory name|item|item name|product|product name|description|item description)$/],
  ['group', /^(group|category|type|kind|section)$/],
  ['models', /^(fits|fits models?|models?|for|for models?|compatible( with)?|monitors?|devices?|used with)$/],
  ['set', /^(set|set name|accessory set|kit|kit name|package|bundle)$/],
  ['qty', /^(qty|quantity|count|how many|amount)$/],
  ['alts', /^(other codes?|alt(ernative)?( codes?)?|alias(es)?|also known as|aka|old codes?|supplier codes?|replaces)$/],
]

/**
 * An imported sheet's rows (objects by heading, as SheetJS and PapaParse give them) as list items. A column
 * the list doesn't keep (price, stock…) is left out. A sheet with a Set column is sets as well: each row is a
 * line of its set, with its Qty (1 if none), and its item goes on the list too.
 * { items, sets, skipped: rows with neither code nor name, columns, problem? }
 */
export function accessoryListFromRows(rows) {
  const heads = [...new Set((rows || []).flatMap((r) => Object.keys(r || {})))]
  const col = {}
  for (const [field, re] of ACC_HEADINGS) {
    const hits = heads.filter((h) => re.test(HEAD(h)))
    // A sheet with both a Name and a Description: the name.
    const h = field === 'name' ? hits.find((x) => !/description/.test(HEAD(x))) || hits[0] : hits[0]
    if (h) col[field] = h
  }
  if (!col.code && !col.name) return { items: [], skipped: (rows || []).length, columns: col, problem: 'No Code or Name column found. The first row should be headings, such as Code, Name, Group, Fits.' }
  const items = [], seen = new Map(), sets = new Map()
  let skipped = 0
  for (const r of rows || []) {
    const a = cleanAccessoryItem({ code: r?.[col.code], name: r?.[col.name], group: r?.[col.group], models: r?.[col.models], alts: r?.[col.alts] })
    if (!a) { skipped++; continue }
    const k = accessoryKey(a)
    if (seen.has(k)) { const was = items[seen.get(k)]; items[seen.get(k)] = fillFrom(a, was) } else { seen.set(k, items.length); items.push(a) }
    const setName = col.set ? cut(r?.[col.set], 80) : ''
    if (setName) {
      if (!sets.has(setName.toLowerCase())) sets.set(setName.toLowerCase(), { name: setName, lines: [] })
      sets.get(setName.toLowerCase()).lines.push({ code: a.code, name: a.name, qty: col.qty ? r?.[col.qty] : 1 })
    }
  }
  return { items, sets: cleanAccessorySets([...sets.values()]), skipped, columns: col }
}

// An imported item with a blank field keeps what the list had there (a sets sheet may have codes and nothing else).
const fillFrom = (a, old) => (old ? cleanAccessoryItem({ code: a.code || old.code, name: a.name || old.name, group: a.group || old.group, models: a.models.length ? a.models : old.models || [], alts: a.alts?.length ? a.alts : old.alts || [] }) : a)

// MoneyWorks' notes in a description: this code is sold under another ("-USE CODE CHS101037", "Sell under CODE
// CHS100293"), or it replaces an older one ("*** Replaces part number : 040-000332-00").
const USE_CODE = /\b(?:use|sell\s+under|now)\s+code\s*:?\s*([A-Z]{0,4}\d[A-Z0-9-]{3,})/i
const REPLACES = /\breplaces\s+(?:part\s*(?:number|no\.?|#)?|code)\s*:?\s*([A-Z]{0,4}\d[A-Z0-9-]{3,})/i
const NOTE_TAIL = /\s*[-*]*\s*(?:-?\s*order\s+under\s+this\s+code\b.*|\b(?:use|sell\s+under|now)\s+code\b.*|\breplaces\s+(?:part|code)\b.*)$/i

/**
 * The list with MoneyWorks' notes acted on: an item whose description says it's sold under another listed code
 * becomes one of that item's other codes, and a code an item "replaces" is one of its other codes (that item, if
 * listed, folded in). The note comes off the name of the item it's folded into. { items, folded: how many items went }
 */
export function foldAccessoryCodes(items) {
  const list = cleanAccessoryList(items).map((a) => ({ ...a, alts: [...(a.alts || [])], grew: false }))
  const byKey = new Map()
  list.forEach((a) => { if (a.code) byKey.set(accKey(a.code), a) })
  const gone = new Set()
  const fold = (from, into) => {
    if (!from || !into || from === into || gone.has(from) || gone.has(into)) return
    into.alts.push(from.code, ...from.alts); into.grew = true
    gone.add(from)
  }
  for (const a of list) {
    const use = USE_CODE.exec(a.name)
    const into = use && byKey.get(accKey(use[1]))
    if (into && into !== a && !USE_CODE.test(into.name)) fold(a, into)
  }
  for (const a of list) {
    if (gone.has(a)) continue
    const r = REPLACES.exec(a.name)
    if (!r) continue
    const old = byKey.get(accKey(r[1]))
    if (old && old !== a) fold(old, a)
    else if (!a.alts.some((c) => accKey(c) === accKey(r[1]))) { a.alts.push(r[1]); a.grew = true }
  }
  const kept = list.filter((a) => !gone.has(a)).map(({ grew, ...a }) => (grew ? { ...a, name: a.name.replace(NOTE_TAIL, '').trim() || a.name } : a))
  return { items: cleanAccessoryList(kept), folded: gone.size }
}

/**
 * An import put into the list: added to it (an item already there by code, or by name if it has no code, is
 * updated; a blank in the sheet keeps what it had) or replacing it. { items, added, updated, unchanged, removed }
 */
export function mergeAccessoryList(existing, incoming, { replace = false } = {}) {
  const was = new Map(cleanAccessoryList(existing).map((a) => [accessoryKey(a), a]))
  const next = replace ? new Map() : new Map(was)
  let added = 0, updated = 0, unchanged = 0
  for (const x of incoming || []) {
    let a = cleanAccessoryItem(x)
    if (!a) continue
    const k = accessoryKey(a), old = was.get(k)
    a = fillFrom(a, old)
    if (!old) added++
    else if (JSON.stringify(old) === JSON.stringify(a)) unchanged++
    else updated++
    next.set(k, a)
  }
  const removed = replace ? [...was.keys()].filter((k) => !next.has(k)).length : 0
  const { items, folded } = foldAccessoryCodes([...next.values()])
  return { items, added, updated, unchanged, removed, folded }
}

/* Accessory sets (Manage › Accessories): a named set of accessories with quantities, such as "ED monitoring"
   or "Children's / SCBU", added to a loan in one tap. Kept beside the list in its document:
   sets: [{ id, name, lines: [{ code, name, qty }] }]. A line is known by its code (or its name with none). */

export const ACCESSORY_SETS_MAX = 50

/** The sets tidied: a name needed, each name once (a later one wins), lines as a loan's (cleanAccessories), by name. */
export function cleanAccessorySets(sets) {
  const by = new Map()
  for (const x of Array.isArray(sets) ? sets : []) {
    const name = cut(x?.name, 80)
    if (!name) continue
    const lines = cleanAccessories(x?.lines).slice(0, 200)
    const id = cut(x?.id, 40) || 'set_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30)
    by.set(name.toLowerCase(), { id, name, lines })
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, ACCESSORY_SETS_MAX)
}

/** A set's lines with the list's current names (a line whose item has gone from the list keeps the name it had). */
export function setLines(set, list = []) {
  const items = new Map(cleanAccessoryList(list).map((a) => [accessoryKey(a), a]))
  return cleanAccessories(set?.lines).map((l) => ({ ...l, name: items.get(accessoryKey(l))?.name || l.name }))
}

/** A set added to a loan's accessories: its lines put in, quantities added to any of the same already there. */
export const addSet = (value, set, list = []) => cleanAccessories([...(value || []), ...setLines(set, list)])

/* addSet, hasSet, removeSet: a set's chip on a loan's accessories, not shown since 17 Dec 2026 (each loan's are
   different); kept, with their tests, for if it comes back. */

/** Whether a loan's accessories have a set in them: every line of it, at least its quantity. Its chip showed it added. */
export function hasSet(value, set) {
  const lines = cleanAccessories(set?.lines)
  if (!lines.length) return false
  const have = new Map(cleanAccessories(value).map((a) => [accessoryKey(a), a.qty]))
  return lines.every((l) => (have.get(accessoryKey(l)) || 0) >= l.qty)
}

/**
 * A set taken back off: each of its lines' quantities taken from the same line on the loan, a line
 * left with none dropped; what else was added stays. (From stock is never more than what's left.)
 */
export function removeSet(value, set) {
  const take = new Map(cleanAccessories(set?.lines).map((l) => [accessoryKey(l), l.qty]))
  return cleanAccessories(value).flatMap((a) => {
    const qty = a.qty - (take.get(accessoryKey(a)) || 0)
    if (qty === a.qty) return [a]
    if (qty <= 0) return []
    const { stock, ...rest } = a
    return [{ ...rest, qty, ...(stock ? { stock: Math.min(stock, qty) } : {}) }]
  })
}

/** How big a set is, for its button: lines and pieces. */
export const setSize = (set) => { const lines = cleanAccessories(set?.lines); return { lines: lines.length, pieces: lines.reduce((n, l) => n + l.qty, 0) } }

/**
 * Sets put in: a set with the same name (case aside) as one there is replaced, the rest added.
 * { sets, added, replaced }
 */
export function mergeAccessorySets(existing, incoming) {
  const now = cleanAccessorySets(existing), names = new Set(now.map((s) => s.name.toLowerCase()))
  const fresh = cleanAccessorySets(incoming)
  return { sets: cleanAccessorySets([...now, ...fresh]), added: fresh.filter((s) => !names.has(s.name.toLowerCase())).length, replaced: fresh.filter((s) => names.has(s.name.toLowerCase())).length }
}

/**
 * What the picker offers: the accessory list (listed: true) and every code used on a loan's form, each once,
 * with how many loans used it. A code only ever used on loans keeps the name it was last given.
 * [{ code, name, models, group, uses, listed }]
 */
export function accessoryCatalogue(loanDocs = {}, list = []) {
  const by = new Map(), also = new Map() // also: an item's other codes, to the item
  for (const a of cleanAccessoryList(list)) { const e = { ...a, uses: 0, listed: true }; by.set(accessoryKey(a), e); for (const c of a.alts || []) also.set(accKey(c), e) }
  const docs = Object.values(loanDocs || {}).filter((d) => d && Array.isArray(d.accessories))
    .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')))
  for (const d of docs) {
    for (const a of d.accessories) {
      if (!a || !a.code) continue
      const k = accKey(a.code), cur = by.get(k) || also.get(k)
      if (cur) { cur.uses++; if (!cur.listed && a.name) cur.name = a.name }
      else by.set(k, { code: String(a.code).trim(), name: a.name || '', models: [], group: '', uses: 1, listed: false })
    }
  }
  return [...by.values()]
}

/**
 * The picker's list, opened: everything (or what matches what's typed: a code however it's typed, or every
 * word in its name, group or models), in sections: those that fit the monitors on the loan first, then each
 * group A–Z (Other last), then codes only used on earlier loans. [{ title, items }]
 */
export function accessoryChoices(catalogue, q = '', { models = [], group = '', tags = {} } = {}) {
  const text = String(q || '').trim().toLowerCase(), words = text.split(/\s+/).filter(Boolean), key = accKey(text)
  const fits = (a) => (a.models || []).some((m) => models.some((x) => modelKey(x) === modelKey(m)))
  const match = (a) => !text || (key && accessoryCodes(a).some((c) => accKey(c).includes(key))) || words.every((w) => `${a.name} ${a.group} ${(a.models || []).join(' ')}`.toLowerCase().includes(w))
  const byName = (a, b) => (a.name || a.code).localeCompare(b.name || b.code)
  // A grouping chosen (accessoryGroups): only the list's accessories in it.
  const g = String(group || '').trim().toLowerCase()
  const inGroup = (a) => !g || (a.listed && (a.group || 'Other').toLowerCase() === g)
  // Options chosen within it (3-lead, Neonatal…; accessoryFacets): only accessories whose names say so.
  const shown = catalogue.filter((a) => inGroup(a) && hasTags(a, tags) && match(a))
  const sections = []
  const fitting = shown.filter((a) => a.listed && fits(a)).sort(byName)
  if (fitting.length) sections.push({ title: `Fits the ${[...new Set(models.filter(Boolean))].join(', ')}`, items: fitting })
  const groups = new Map()
  for (const a of shown.filter((x) => x.listed && !fits(x))) { const g = a.group || 'Other'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a) }
  for (const g of [...groups.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b))) sections.push({ title: g, items: groups.get(g).sort(byName) })
  const earlier = shown.filter((a) => !a.listed).sort((a, b) => (b.uses || 0) - (a.uses || 0) || byName(a, b))
  if (earlier.length) sections.push({ title: 'Used on earlier loans (not in the list)', items: earlier })
  return sections
}

/*
 * Options within a grouping (17 Dec 2026, Peter): once ECG is chosen, 3-lead, 5-lead or 12-lead, Adult,
 * Paediatric or Neonatal, Reusable or Disposable, Clip or Snap; Mounting by GCX, Amico or VESA and arm,
 * bracket, shelf…; SpO2 and temperature by site. Read from the accessories' names, as the list has no field
 * for them ("ECG Electrode+cable+wires: 3-lead, Neo, Clip, Defib-proof, AHA"). A name can say more than one
 * ("Adu/Ped", "3/5 Lead"). For the lead count, what a name says after " for " is what it fits, not what it
 * is ("…, AHA For 3/5L ECG Trunk Cable"), so it's left out. `only`: the groups a facet is offered in.
 */
const LEAD_COUNTS = ['3', '4', '5', '6', '10', '12']
const word = (w) => new RegExp(`(?<![a-z])(?:${w})(?![a-z])`, 'i') // a whole word, digits either side allowed ("CMA05Vet")
export const ACCESSORY_FACETS = [
  { key: 'leads', label: 'Leads', values: LEAD_COUNTS.map((n) => ({ value: n, label: `${n}-lead` })),
    read: (name) => [...name.split(/\s+for\s+/i)[0].matchAll(/\b(\d{1,2}(?:\s*\/\s*\d{1,2})*)\s*-?\s*lead/gi)].flatMap((m) => m[1].split('/').map((x) => String(Number(x)))).filter((n) => LEAD_COUNTS.includes(n)) },
  { key: 'patient', label: 'Patient', values: [
    { value: 'adult', label: 'Adult', re: word('adu|adult|adults|thigh') },
    { value: 'paed', label: 'Paediatric', re: word('ped|paed|pd|pediatric|paediatric|child|children') },
    { value: 'infant', label: 'Infant', re: word('inf|infant') },
    { value: 'neo', label: 'Neonatal', re: word('neo|neonate|neonatal|neonates') },
    { value: 'vet', label: 'Vet', re: word('vet|veterinary|vetal|veta|animals?|animial') }] },
  { key: 'use', label: 'Use', values: [
    { value: 'reusable', label: 'Reusable', re: word('re-?usable|reuseable|resusable|resuable') },
    { value: 'disposable', label: 'Disposable', re: word('disposable|single[- ]patient|single[- ]use') }] },
  { key: 'site', label: 'Site', only: /spo2|masimo|nellcor|temp/i, values: [
    { value: 'finger', label: 'Finger', re: word('finger|digit') },
    { value: 'foot', label: 'Foot or toe', re: word('foot|toe') },
    { value: 'ear', label: 'Ear', re: word('ear|tymp|truetymp') },
    { value: 'skin', label: 'Skin', re: word('skin|patch') },
    { value: 'oral', label: 'Oral or axillary', re: word('oral|axill?ary') },
    { value: 'rectal', label: 'Rectal or oesophageal', re: word('rectal|eso|esophageal|oesophageal') }] },
  { key: 'ends', label: 'Lead ends', only: /ecg|telemetry/i, values: [
    { value: 'clip', label: 'Clip', re: word('clips?') },
    { value: 'snap', label: 'Snap', re: word('snaps?') }] },
  { key: 'colour', label: 'Colour code', only: /ecg|telemetry/i, values: [
    { value: 'aha', label: 'AHA', re: word('aha') },
    { value: 'iec', label: 'IEC', re: word('iec') }] },
  { key: 'system', label: 'System', only: /mount/i, values: [
    { value: 'gcx', label: 'GCX', re: word('gcx') },
    { value: 'amico', label: 'Amico', re: word('amico') },
    { value: 'vesa', label: 'VESA', re: word('vesa') }] },
  { key: 'kind', label: 'Kind', only: /mount/i, values: [
    { value: 'arm', label: 'Arm', re: word('arms?') },
    { value: 'bracket', label: 'Bracket', re: word('brackets?') },
    { value: 'shelf', label: 'Shelf', re: word('shelf|shelves') },
    { value: 'basket', label: 'Basket or bin', re: word('baskets?|bins?') },
    { value: 'channel', label: 'Channel', re: word('channels?') },
    { value: 'bedrail', label: 'Bedrail', re: word('bed ?rail') },
    { value: 'pole', label: 'Pole or clamp', re: word('poles?|crosslock|cross lock|pole clamp') },
    { value: 'adapter', label: 'Adapter or plate', re: word('adapters?|adaptors?|plates?') }] },
]
/** What an accessory's name says it is: { leads: ['3'], patient: ['adult', 'paed'], … }, only facets it says. */
export function accessoryTags(a) {
  const name = String(a?.name || ''), out = {}
  for (const f of ACCESSORY_FACETS) {
    const got = f.read ? [...new Set(f.read(name))] : f.values.filter((v) => v.re.test(name)).map((v) => v.value)
    if (got.length) out[f.key] = got
  }
  return out
}
const hasTags = (a, tags = {}) => Object.entries(tags || {}).every(([k, v]) => !v || (accessoryTags(a)[k] || []).includes(v))

/**
 * The options offered within a grouping: each facet whose values split it (two or more of them said by its
 * accessories), with how many each would show given the other options chosen (`tags`). [] with no grouping,
 * or one too small to need narrowing (under FACET_MIN accessories).
 */
const FACET_MIN = 6
export function accessoryFacets(catalogue, group = '', tags = {}) {
  const g = String(group || '').trim().toLowerCase()
  if (!g) return []
  const items = (catalogue || []).filter((a) => a.listed && (a.group || 'Other').toLowerCase() === g).map((a) => ({ a, t: accessoryTags(a) }))
  if (items.length < FACET_MIN) return []
  const out = []
  for (const f of ACCESSORY_FACETS) {
    if (f.only && !f.only.test(g)) continue
    const present = f.values.filter((v) => items.some((x) => (x.t[f.key] || []).includes(v.value)))
    if (present.length < 2 && !tags?.[f.key]) continue
    const others = Object.fromEntries(Object.entries(tags || {}).filter(([k]) => k !== f.key))
    const pool = items.filter((x) => Object.entries(others).every(([k, v]) => !v || (x.t[k] || []).includes(v)))
    out.push({ key: f.key, label: f.label, values: present.map((v) => ({ value: v.value, label: v.label, count: pool.filter((x) => (x.t[f.key] || []).includes(v.value)).length })) })
  }
  return out
}
/** An option chosen within a grouping, or taken off again (the same one tapped twice). */
export const chooseFacet = (tags, key, value) => { const next = { ...(tags || {}) }; if (!value || next[key] === value) delete next[key]; else next[key] = value; return next }

/**
 * The groupings the picker can be narrowed to: each group on the accessory list once (case aside, named as
 * most of its items spell it, a capital first when even), with how many, by name ('Other' last).
 */
export function accessoryGroups(catalogue) {
  const by = new Map()
  for (const a of catalogue || []) {
    if (!a.listed) continue
    const g = a.group || 'Other', k = g.toLowerCase()
    const x = by.get(k) || { count: 0, spellings: new Map() }
    x.count++; x.spellings.set(g, (x.spellings.get(g) || 0) + 1); by.set(k, x)
  }
  const capital = (t) => (/^[A-Z]/.test(t) ? 1 : 0)
  const name = (sp) => [...sp].sort((a, b) => b[1] - a[1] || capital(b[0]) - capital(a[0]))[0][0]
  return [...by.values()].map((x) => ({ group: name(x.spellings), count: x.count }))
    .sort((a, b) => (a.group === 'Other') - (b.group === 'Other') || a.group.localeCompare(b.group))
}

/**
 * The picker's matches for what was typed: a code however it's typed (dashes and spaces ignored), or every
 * word in its name. Those suiting the loan's monitors (`models`) first, then the most used.
 */
export function searchAccessories(catalogue, q, { models = [], limit = 8 } = {}) {
  const text = String(q || '').trim().toLowerCase()
  if (!text) return []
  const words = text.split(/\s+/), key = accKey(text)
  const suits = (a) => (a.models || []).some((m) => models.some((x) => String(x || '').toLowerCase() === String(m || '').toLowerCase()))
  return catalogue
    .filter((a) => (key && accessoryCodes(a).some((c) => accKey(c).includes(key))) || words.every((w) => `${a.name} ${a.group}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(suits(b)) - Number(suits(a)) || (b.uses || 0) - (a.uses || 0) || a.code.localeCompare(b.code))
    .slice(0, limit)
}

/**
 * Accessories written into a loan's notes, which belong in its accessory list instead (packed, printed and
 * checked back by code and quantity): the words found, each once, as written. [] when there are none.
 */
const ACC_WORDS = /\b(cuffs?|spo2|sp02|nibp|ibp|ecg|ekg|(?:3|5|6|10|12)[- ]?leads?|lead ?sets?|leads?|cables?|sensors?|probes?|transducers?|electrodes?|pucks?|sampling lines?|water ?traps?|adaptors?|adapters?|hoses?|masks?|circuits?)\b/gi
export function accessoryWordsIn(text) {
  const seen = new Map()
  for (const m of String(text || '').matchAll(ACC_WORDS)) { const k = m[0].toLowerCase().replace(/s$/, ''); if (!seen.has(k)) seen.set(k, m[0]) }
  return [...seen.values()].slice(0, 6)
}

/** The list item a loan's accessory line is (by its code or one of its other codes, else by name), or null: a listed line is shown, not typed. */
export function listedAccessory(line, list = []) {
  const code = String(line?.code || '').trim()
  if (code) return accessoryByCode(code, list)
  const k = accessoryKey({ code: '', name: line?.name })
  return cleanAccessoryList(list).find((a) => accessoryKey(a) === k) || null
}

// The group an accessory's name puts it in (the first that fits), for one going on the list by itself.
const GROUP_WORDS = [
  ['NIBP', /\b(nibp|cuffs?|bladderless)\b/i],
  ['IBP', /\b(ibp|transducers?|invasive pressure)\b/i],
  ['SpO2', /\b(spo2|sp02|oximetry|masimo|nellcor)\b/i],
  ['ECG', /\b(ecg|ekg|\d+-?leads?|lead ?wires?|leadwires?|electrodes?)\b/i],
  ['Temp', /\b(temp|temperature)\b/i],
  ['CO2', /\b(co2|etco2|capno\w*|sampling lines?|water ?traps?)\b/i],
]
/** A group for an accessory from its name (NIBP, IBP, SpO2, ECG, Temp, CO2), spelt as the list spells it; '' if none fits. */
export function accessoryGroupFor(name, list = []) {
  const hit = GROUP_WORDS.find(([, re]) => re.test(String(name || '')))
  if (!hit) return ''
  return cleanAccessoryList(list).map((a) => a.group).find((g) => g && g.toLowerCase() === hit[0].toLowerCase()) || hit[0]
}

/**
 * Accessories typed on a loan or a set (not chosen from the list), as items to put on the list so the picker
 * offers them next time. A line needs a name (a code alone says too little). One already on the list (by
 * code, else by name) isn't new, and nor is one in `before` (what was saved last time: someone may have taken
 * it off the list since, on purpose). Its group is guessed from its name. [{ code, name, group, models: [] }]
 */
export function newListItems(lines, list = [], before = []) {
  const listed = cleanAccessoryList(list)
  const known = new Set([...listed, ...cleanAccessories(before).map(cleanAccessoryItem).filter(Boolean)].map(accessoryKey))
  for (const a of listed) for (const c of a.alts || []) known.add(accKey(c)) // another code for a listed one isn't new
  const out = new Map()
  for (const l of cleanAccessories(lines)) {
    const a = cleanAccessoryItem({ code: l.code, name: l.name })
    if (!a?.name) continue
    const k = accessoryKey(a)
    if (known.has(k) || out.has(k)) continue
    out.set(k, { ...a, group: accessoryGroupFor(a.name, list) })
  }
  return [...out.values()]
}

/**
 * "As last time": the accessories on the newest loan whose devices include this model, for one button that
 * adds them all. null if no loan with that model had any. { loanTo, startDate, accessories }
 */
export function lastAccessoriesFor(model, loanDocs = {}, { not = '' } = {}) {
  const m = String(model || '').trim().toLowerCase()
  if (!m) return null
  let best = null
  for (const [key, d] of Object.entries(loanDocs || {})) {
    if (!d || key === not || !cleanAccessories(d.accessories).length) continue
    if (!(d.items || []).some((i) => String(i?.Model || '').trim().toLowerCase() === m)) continue
    if (!best || String(d.startDate || '') > String(best.startDate || '')) best = d
  }
  return best ? { loanTo: best.loanTo || '', startDate: best.startDate || '', accessories: cleanAccessories(best.accessories) } : null
}

/* ── Checklists on the loan form (Manage › Checklists): what's packed and checked for a kind of loan, such
   as the anaesthetic machine checklist for a clinical trial. Kept beside the accessory list in its document,
   settings/equipmentAccessories.checklists: [{ id, name, demoType, items: [{ id, text, models }] }]. A loan's
   ticks are on its form: checks ['<checklist id>/<item id>', …], what the loan needs, ticked by the account
   manager on New loan as soon as a machine a checklist is for is picked (or later on the loan form), and
   printed as Needed. An item's models are as the team writes them ("A9", "A3-A7"); one with none fits every
   loan the checklist is for. ── */

export const CHECKLISTS_MAX = 30
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
// A model as written in brackets ("A9", "ePM 12M", "A3-A7"), not words such as "O2 + Nitrous + Air".
const MODEL_WORD = /^[a-z]{1,6}\s?\d{1,4}[a-z]{0,3}(\s?(-|–|to)\s?[a-z]{0,6}\s?\d{1,4}[a-z]{0,3})?$/i

/** Models as a spreadsheet writes them after an item: "A9, A3, A7", "For A3-A7" (a range stays a range). [] if they aren't models. */
export function parseChecklistModels(s) {
  const parts = String(s || '').replace(/^\s*\(|\)\s*$/g, '').split(/[,;]+/).map((p) => p.replace(/^\s*(for|on|only)\s+/i, '').trim()).filter(Boolean)
  if (!parts.length || !parts.every((p) => MODEL_WORD.test(p))) return []
  return [...new Set(parts.map((p) => cut(p.replace(/\s*–\s*|\s+to\s+/i, '-').replace(/\s*-\s*/, '-'), 40)))].slice(0, 20)
}
// A cell that's only a tick box (a spreadsheet's first column).
const TICK_BOX = /^(?:[-*•☐□▢✓✔]|\[\s?x?\s?\])$/i

/**
 * A checklist's items as typed or pasted, one a line ("Scavenging unit (A3, A7)", or a spreadsheet's two
 * columns, the models in the second): the text, and the models in brackets at its end. A tick box or
 * number at the start is dropped. [{ id, text, models }]
 */
export function checklistItemsFromText(text) {
  const items = [], ids = new Set()
  for (const raw of String(text || '').split(/\r?\n/)) {
    const cells = raw.split('\t').map((c) => c.trim()).filter((c) => c && !TICK_BOX.test(c))
    let line = (cells.length > 1 ? cells[0] : raw).replace(/^\s*(?:[-*•☐□▢✓✔]|\[\s?x?\s?\]|\d+[.)])\s*/i, '').trim()
    let models = cells.length > 1 ? parseChecklistModels(cells.slice(1).join(', ')) : []
    const m = cells.length > 1 ? null : /\(([^()]*)\)\s*$/.exec(line)
    if (m && parseChecklistModels(m[1]).length) { models = parseChecklistModels(m[1]); line = line.slice(0, m.index).trim() }
    const t = cut(line, 120)
    if (!t) continue
    let id = slug(t) || 'item'
    for (let n = 2; ids.has(id); n++) id = (slug(t) || 'item') + '-' + n
    ids.add(id)
    items.push({ id, text: t, models })
    if (items.length >= 100) break
  }
  return items
}

/** A checklist as the editor shows it: one item a line, its models in brackets. */
export const checklistText = (c) => (c?.items || []).map((i) => i.text + (i.models?.length ? ` (${i.models.join(', ')})` : '')).join('\n')

/** The checklists tidied: a name and an item needed, ids kept (an item's from its text), by name. */
export function cleanChecklists(list) {
  const by = new Map()
  for (const c of Array.isArray(list) ? list : []) {
    const name = cut(c?.name, 80)
    if (!name) continue
    const items = [], ids = new Set()
    for (const i of Array.isArray(c?.items) ? c.items : []) {
      const text = cut(i?.text, 120)
      if (!text) continue
      const base = cut(i?.id, 50) || slug(text) || 'item'
      let id = base
      for (let n = 2; ids.has(id); n++) id = base + '-' + n
      ids.add(id)
      items.push({ id, text, models: [...new Set((Array.isArray(i?.models) ? i.models : []).map((x) => cut(x, 40)).filter(Boolean))].slice(0, 20) })
      if (items.length >= 100) break
    }
    if (!items.length) continue
    const id = cut(c?.id, 40) || 'cl_' + (slug(name) || 'list')
    by.set(id, { id, name, demoType: cut(c?.demoType, 60), items })
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, CHECKLISTS_MAX)
}

/** A loan's ticks tidied: '<checklist id>/<item id>', each once. */
export const cleanChecks = (checks) => [...new Set((Array.isArray(checks) ? checks : []).map((k) => cut(k, 100)).filter((k) => k.includes('/')))].sort().slice(0, 500)

/** One item ticked or not ('<checklist id>/<item id>'), the rest kept. */
export const tickCheck = (checks, key, on) => cleanChecks(on ? [...cleanChecks(checks), key] : cleanChecks(checks).filter((k) => k !== key))

/** Select all (or clear) one checklist as a loan shows it (checklistsFor): every item it shows, the other checklists' ticks kept. */
export function tickAll(checks, list, on) {
  const keys = new Set((list?.items || []).map((i) => list.id + '/' + i.id))
  const rest = cleanChecks(checks).filter((k) => !keys.has(k))
  return cleanChecks(on ? [...rest, ...keys] : rest)
}

/** The ticks a loan keeps: only those for items its checklists show (checklistsFor), so one for a machine taken off New loan is dropped. */
export const shownChecks = (lists) => cleanChecks((lists || []).flatMap((c) => c.items.filter((i) => i.ticked).map((i) => c.id + '/' + i.id)))

/** Whether a device's model is one an item names: the same model ("A9" and "A9 Anaesthesia" too), or in a range ("A3-A7" has A5). */
export function checklistModelFits(word, model) {
  const m = String(model || '').trim()
  if (!m) return false
  const keys = [modelKey(m), modelKey(m.split(/[\s(,/]+/)[0])]
  const r = /^([a-z]+)(\d+)-([a-z]*)(\d+)$/i.exec(String(word || '').replace(/\s+/g, ''))
  if (r && (!r[3] || r[3].toLowerCase() === r[1].toLowerCase())) {
    return keys.some((k) => { const x = new RegExp('^' + r[1].toLowerCase() + '(\\d+)$').exec(k); return !!x && Number(x[1]) >= Number(r[2]) && Number(x[1]) <= Number(r[4]) })
  }
  const w = modelKey(word)
  return !!w && keys.includes(w)
}

/**
 * The checklists a loan's form shows: each one for its demo type (one with no demo type: every loan) with
 * the items that fit a device on it (an item with no models fits any). A checklist whose items name models
 * shows only when one of those fits, so an anaesthetic checklist stays off a monitoring trial.
 * [{ id, name, items: [{ id, text, models, ticked }], done }]
 */
export function checklistsFor(checklists, { demoType = '', models = [] } = {}, checks = []) {
  const ticked = new Set(cleanChecks(checks)), dt = String(demoType || '').trim().toLowerCase()
  const out = []
  for (const c of cleanChecklists(checklists)) {
    if (c.demoType && c.demoType.toLowerCase() !== dt) continue
    const items = c.items.filter((i) => !i.models.length || i.models.some((w) => models.some((m) => checklistModelFits(w, m))))
    if (!items.length || (c.items.some((i) => i.models.length) && !items.some((i) => i.models.length))) continue
    const shown = items.map((i) => ({ ...i, ticked: ticked.has(c.id + '/' + i.id) }))
    out.push({ id: c.id, name: c.name, items: shown, done: shown.filter((i) => i.ticked).length })
  }
  return out
}

/* ── Mounting (New loan and the loan form): how each patient monitor on a loan is to be set up, so the right
   stand or wall mounts go out with it: on a roll stand, or wall mounted, on GCX or Amico. Asked once per monitor
   model on the loan ("N17", "ePM 12M"), and optional. Kept on the form as mounts: [{ family, how }], printed,
   emailed and in the RTF. ── */

/** What each answer says. 'wall' is wall mounted with GCX or Amico not said yet. */
export const MOUNTS = { roll: 'Roll stand', wall: 'Wall mount', gcx: 'Wall mount, GCX', amico: 'Wall mount, Amico' }

/**
 * The monitor a model asks about, or '': the N-series bedside monitors once whatever the part ("N22 Screen" and
 * "N22 CPU" are both N22; "BeneVision N12" is N12), ePM, iPM and uMEC monitors, VS vital signs monitors and the
 * vet monitors (ePM 12M Vet, Vetal 3). Not the N1 transport module or its dock, chargers or modules.
 */
export function mountFamily(model) {
  const m = String(model || '').trim().replace(/\s+/g, ' ')
  const n = /^(?:BeneVision )?N(\d{1,2})(?=\s|$)/i.exec(m)
  if (n) return Number(n[1]) > 1 ? 'N' + Number(n[1]) : ''
  if (/^(?:ePM|iPM|uMEC) ?\d{1,2}[a-z]{0,2}(?: Vet)?$/i.test(m) || /^VS ?\d{1,4}$/i.test(m) || /^Vetal ?\d{1,2}$/i.test(m)) return cut(m, 40)
  return ''
}

/** Mounting answers tidied: [{ family, how }], each monitor once, by name. */
export function cleanMounts(list) {
  const by = new Map()
  for (const x of Array.isArray(list) ? list : []) {
    const family = cut(x?.family, 40), how = String(x?.how || '')
    if (family && MOUNTS[how]) by.set(family, { family, how })
  }
  return [...by.values()].sort((a, b) => a.family.localeCompare(b.family)).slice(0, 50)
}

/** The mounting questions for a loan's devices: each monitor once, with what's been said ('' for nothing). [{ family, value }] */
export function mountQuestions(models = [], mounts = []) {
  const said = new Map(cleanMounts(mounts).map((x) => [x.family, x.how]))
  return [...new Set(models.map(mountFamily).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((family) => ({ family, value: said.get(family) || '' }))
}

/** One monitor's answer changed ('' takes it off), the others kept. */
export const setMount = (mounts, family, how) => cleanMounts([...cleanMounts(mounts).filter((x) => x.family !== family), ...(how ? [{ family, how }] : [])])

/** The answers a loan keeps: only for the monitors on it, so one for a monitor taken off New loan is dropped. */
export const shownMounts = (questions) => cleanMounts((questions || []).filter((q) => q.value).map((q) => ({ family: q.family, how: q.value })))

/**
 * The loan form as an RTF file to open in Word (old: exportLoanRTF): the header, the device rows
 * as fixed columns, the notes, and the ESC reminder. (The old one escaped its own bold marks, so
 * its labels came out as "{\b Customer:}" text; here they're bold.) Returns { name, rtf }.
 */
export function loanFormRtf(doc) {
  const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/[^\x00-\x7F]/g, (c) => '\\u' + c.charCodeAt(0) + '?')
  const b = (s) => '{\\b ' + esc(s) + '}'
  const line = (...parts) => '{\\pard ' + parts.join('') + '\\par}\n'
  const rule = '{\\pard \\brdrb\\brdrs\\brdrw10\\brdr0 \\par}\n', gap = '{\\pard\\par}\n'
  const d = (v) => oldDate(toISO(v || ''))
  const rows = (doc.rows || []).filter((r) => r.some((c) => String(c || '').trim()))
    .map((r) => [String(r[0] || '').padEnd(12), String(r[1] || '').padEnd(18), String(r[2] || '').padEnd(30), String(r[3] || '')].join('  '))
  let rtf = '{\\rtf1\\ansi\\deff0\n{\\fonttbl{\\f0 Arial;}}\n{\\f0\\fs20\n'
  rtf += '{\\pard\\fs28\\b CMCHS Demo Equipment Loan Form\\par}\n' + gap
  rtf += line(b('Customer:'), '  ', esc(doc.loanTo)) + line(b('Address:'), '  ', esc(doc.location))
  rtf += line(b('Loan Date:'), '  ', esc(d(doc.startDate)), '     ', b('Loan Ends:'), '  ', esc(doc.longTerm ? 'Long term' : d(doc.endDate)))
  rtf += line(b('Account Manager:'), '  ', esc(doc.accountManager), doc.contactNumber ? '     ' + b('Contact:') + '  ' + esc(doc.contactNumber) : '')
  rtf += gap + rule + line(b('CHS ASSET #'.padEnd(12) + '  ' + 'MODEL'.padEnd(18) + '  ' + 'DESCRIPTION'.padEnd(30) + '  SERIAL/PART #')) + rule
  for (const r of rows) rtf += line(esc(r))
  rtf += rule
  const acc = cleanAccessories(doc.accessories)
  if (acc.length) {
    const fromStock = acc.some((a) => a.stock) // how many of each line came out of stock (Stock tab, stockOnLoan)
    rtf += gap + line(b('ACCESSORIES')) + rule + line(b('CODE'.padEnd(18) + '  ' + 'ACCESSORY'.padEnd(40) + '  ' + (fromStock ? 'QTY'.padEnd(5) + '  FROM STOCK' : 'QTY'))) + rule
    for (const a of acc) rtf += line(esc(String(a.code).padEnd(18) + '  ' + String(a.name).padEnd(40) + '  ' + (fromStock ? String(a.qty).padEnd(5) + '  ' + (a.stock || '') : a.qty)))
    rtf += rule
  }
  // Mounting (mountQuestions): each monitor on the loan and how it's to be set up.
  if ((doc.mounting || []).length) {
    rtf += gap + line(b('MOUNTING')) + rule
    for (const q of doc.mounting) rtf += line(esc(q.family + ':  ' + (MOUNTS[q.value] || 'Not said')))
    rtf += rule
  }
  for (const c of doc.checklists || []) {
    rtf += gap + line(b(String(c.name).toUpperCase()), '   ', esc('[x] = needed')) + rule
    for (const i of c.items) rtf += line(esc((i.ticked ? '[x] ' : '[  ] ') + i.text + (i.models?.length ? '  (' + i.models.join(', ') + ')' : '')))
    rtf += rule
  }
  if (String(doc.notes || '').trim()) { rtf += gap + line(b('Notes:')); for (const n of String(doc.notes).split('\n')) rtf += line(esc(n)) }
  rtf += gap + rule + '{\\pard\\i Please ensure this form accompanies demo stock throughout trial and is returned to Connected Healthcare. Check all units have current ESC.\\par}\n}}'
  const who = String(doc.loanTo || 'loan').replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_') || 'loan'
  return { name: `CHS_Loan_${who}_${toISO(doc.startDate || '') || nzDate()}.rtf`, rtf }
}

const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The loan form as plain HTML for the email and for printing (old: _getLoanFormHtml / printLoanDoc). The accessories
    table has a From stock column when any line came out of stock (recorded from the Stock tab, stockOnLoan): how many
    of that line's Qty, blank for one that didn't. */
export function loanFormHtml(doc, { logo = 'https://internal.chsnz.co.nz/brand/logo-full-colour.png' } = {}) {
  const td = (v, extra = '') => `<td style="border:1px solid #ccc;padding:2px 6px;font-size:11px;${extra}">${escHtml(v)}</td>`
  const th = (v, extra = '') => `<th style="border:1px solid #ccc;padding:2px 6px;font-size:11px;text-align:left;background:#f5f5f5;${extra}">${escHtml(v)}</th>`
  const box = '<td style="border:1px solid #ccc;text-align:center"><div style="width:12px;height:12px;border:1.5px solid #333;margin:0 auto"></div></td>'
  const rows = (doc.rows || []).map((r) => `<tr>${r.map((c) => td(c)).join('')}${box}</tr>`).join('')
  const pre = (v) => escHtml(v).replace(/\n/g, '<br>')
  const acc = cleanAccessories(doc.accessories) // optional: only a loan that has some gets the table
  const fromStock = acc.some((a) => a.stock)
  // A checklist (checklistsFor): Needed ticked as on the form (what the account manager ticked on New loan, or
  // since), Packed and Back left to tick by hand, as the accessories are.
  const ticked = '<td style="border:1px solid #ccc;text-align:center"><div style="width:12px;height:12px;border:1.5px solid #333;margin:0 auto;font-size:11px;line-height:12px;font-weight:700">&#10003;</div></td>'
  const lists = (doc.checklists || []).map((c) => `<table style="width:100%;border-collapse:collapse;margin-top:10px"><tr>${th(c.name)}${th('For', 'width:16%')}${th('Needed', 'text-align:center;width:9%')}${th('Packed', 'text-align:center;width:9%')}${th('Back', 'text-align:center;width:9%')}</tr>${c.items.map((i) => `<tr>${td(i.text)}${td((i.models || []).join(', '))}${i.ticked ? ticked : box}${box}${box}</tr>`).join('')}</table>`).join('')
  // Mounting (mountQuestions): each monitor on the loan and how it's to be set up, so the right stand or mounts go out.
  const mounting = (doc.mounting || []).length ? `<table style="width:100%;border-collapse:collapse;margin-top:10px"><tr>${th('Monitor')}${th('Mounting')}</tr>${doc.mounting.map((q) => `<tr>${td(q.family, 'width:30%')}${td(MOUNTS[q.value] || 'Not said')}</tr>`).join('')}</table>` : ''
  return `<div style="font-family:Arial,sans-serif;max-width:760px;margin:0 auto;color:#1a1917">
<table style="width:100%;border-collapse:collapse;margin-bottom:10px"><tr>
<td style="font-size:26px;font-weight:700;line-height:1.1">CMCHS Demo Equipment Loan Form</td>
<td style="text-align:right;width:260px"><img src="${escHtml(logo)}" alt="Connected Healthcare Systems" height="64" style="height:64px;width:auto"></td></tr></table>
<div style="border-top:2px solid #333;border-bottom:1px solid #ccc"></div>
<table style="width:100%;border-collapse:collapse"><tr>${th('Event and/or Customer Name')}${th('Customer Address')}${th('Loan Date')}${th('Loan Ends Date' + (doc.longTerm ? ' — long term' : ''))}${th('Account Manager')}${th('Contact Number')}</tr>
<tr>${td(doc.loanTo)}${td(doc.location)}${td(oldDate(doc.startDate))}${td(doc.longTerm ? '' : oldDate(doc.endDate))}${td(doc.accountManager)}${td(doc.contactNumber)}</tr></table>
<table style="width:100%;border-collapse:collapse;margin-top:10px"><tr>${th('CHS Asset #')}${th('Model')}${th('Description')}${th('Serial/Part #')}${th('Notes/Additional Info')}${th('Data cleared on return', 'text-align:center')}</tr>${rows}</table>
${acc.length ? `<table style="width:100%;border-collapse:collapse;margin-top:10px"><tr>${th('Accessory code')}${th('Accessory')}${th('Qty', 'text-align:right;width:8%')}${fromStock ? th('From stock', 'text-align:right;width:10%') : ''}${th('Packed', 'text-align:center;width:9%')}${th('Back', 'text-align:center;width:9%')}</tr>${acc.map((x) => `<tr>${td(x.code)}${td(x.name)}${td(x.qty, 'text-align:right')}${fromStock ? td(x.stock || '', 'text-align:right') : ''}${box}${box}</tr>`).join('')}</table>` : ''}${mounting}${lists}
<table style="width:100%;border-collapse:collapse"><tr><td style="border:1px solid #ccc;padding:2px 6px;font-size:11px;font-weight:700;width:14%;text-align:right">Notes:</td><td style="border:1px solid #ccc;padding:4px 6px;font-size:12px">${pre(doc.notes)}</td></tr>
<tr><td style="border:1px solid #ccc;padding:2px 6px;font-size:11px;font-weight:700;text-align:right">Shipping Details:</td><td style="border:1px solid #ccc;padding:4px 6px;font-size:12px">${pre(doc.shipping)}</td></tr></table>
<table style="width:100%;border-collapse:collapse"><tr>
<td style="border:1px solid #ccc;padding:8px 12px;width:28%;vertical-align:top;font-size:11px"><b>Loan authorised by:</b><br><br>Name (print):<br><br>Signature:<br><br>Date:</td>
<td style="border:1px solid #ccc;padding:8px 12px;text-align:center;font-size:12px"><b style="color:#554596">Please ensure this form accompanies<br>demo stock throughout trial and<br>is returned to Connected Healthcare</b><br><b style="color:#dc2626;font-size:11px">Check all units have current ESC</b></td>
<td style="border:1px solid #ccc;padding:8px 12px;width:28%;vertical-align:top;font-size:11px"><b>Return checked by:</b><br><br>Signed:<br><br>Name (print):<br><br>Date:</td></tr></table></div>`
}

/**
 * A new loan's form email, queued on its meta (loans/{key}.meta.formEmail)
 * until it has gone. The browser sends it when the loan form is finished, and
 * marks it sent (formEmailSent); if that never happens (the tab was closed,
 * EmailJS failed), the proxy's sendMissedLoanEmails sends this copy itself
 * after a while (backend/apps-script/proxy/Code.js). The form is kept as the
 * HTML the browser would have sent, so both look the same. Nothing for test
 * mode or a loan with no email address.
 */
export function queuedFormEmail(form, { to = '', name = '', ts = nzNow(), ms = Date.now() } = {}) {
  if (!to) return null
  return {
    pending: true, queuedAt: ts, queuedMs: ms, to, name, loanTo: form.loanTo || '',
    startDate: toISO(form.startDate) || '', endDate: form.longTerm ? '' : (toISO(form.endDate) || ''), longTerm: !!form.longTerm,
    html: loanFormHtml({ ...form, startDate: toISO(form.startDate), endDate: toISO(form.endDate) }),
  }
}
/** The queued email marked as gone: the form's HTML dropped, who sent it kept. */
export const formEmailSent = (by = 'tracker', ts = nzNow()) => ({ pending: false, sentAt: ts, by })

/**
 * A date as the old tracker writes it into stored text (history notes,
 * Counted, audit summaries, Simpro notes, the printed form): DD/MM/YYYY (old:
 * formatDisplayDate). The screens here show 16-Oct-2026 (fmtDate); stored
 * text keeps the old way so both trackers' records read alike, and the old
 * count overview still recognises "Counted DD/MM/YYYY".
 */
export function oldDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s || '')
}

/* ── Counting (old: getCountCategory, submitCount, submitCountKeepLoan) ── */

/** never counted, counted here ("Counted DD/MM/YYYY": 'new'), or counted under the old spreadsheet ('old'). */
export function countCategory(e) {
  const c = String(e?.Counted || '').trim()
  if (!c || c === 'No') return 'never'
  return /^Counted\s+\d{2}\/\d{2}\/\d{4}/.test(c) ? 'new' : 'old'
}

/**
 * An item counted. As the old Count: counted and back in the office (its
 * loan cleared, as a return); or, with keepOnLoan, counted where it is.
 * A Count entry in its history either way.
 */
export function countEquipment(equipment, history, id, { keepOnLoan = false, today = nzDate(), ts = nzNow(), operator = '' } = {}) {
  const idx = equipment.findIndex((e) => e && e.id === id)
  if (idx < 0) return null
  const e = equipment[idx]
  const counted = 'Counted ' + oldDate(today)
  const was = { id: e.id, CHSAssetNo: e.CHSAssetNo, batchId: e.BatchID || '', loanTo: e.OnLoanTo || '', endDate: e.LoanEndDate || '', out: isOut(e) }
  const next = keepOnLoan ? { ...e, Counted: counted }
    : { ...e, Counted: counted, OnLoanTo: '', Location: '', LoanStartDate: '', LoanEndDate: '', Returned: 'Yes', BatchID: '', _transferNote: null }
  const entry = { operator, id: newId(), ts, chsAssetNo: e.CHSAssetNo, model: e.Model, action: 'Count', loanTo: e.OnLoanTo, location: e.Location, notes: counted + (keepOnLoan ? ' (kept on loan)' : '') }
  const eq = [...equipment]; eq[idx] = next
  return { equipment: eq, history: [entry, ...history], was }
}

/* ── Calendar, history, audit (old: renderCalendar, renderHistory, renderAuditLog) ── */

/** Days from `start`, `n` of them, as YYYY-MM-DD (UTC arithmetic on the date itself, so no time zone drift). */
export function dayList(start, n) {
  const t = Date.parse(start + 'T00:00:00Z')
  return Array.from({ length: n }, (_, i) => new Date(t + i * 86400000).toISOString().slice(0, 10))
}

/**
 * The calendar's rows (old: renderCalendar): loans and bookings that touch
 * the window, long-term ones left out (no end to draw), sorted as chosen.
 * state: overdue | active | scheduled | booking.
 */
export function calendarRows(sections, { from, to, sort = 'start-asc', today = nzDate() } = {}) {
  const rows = [...sections.needsReassign, ...sections.current, ...sections.upcoming]
    .filter((g) => !g.longTerm && (g.kind !== 'booking' || g.pending.length))
    .filter((g) => !(g.endDate && g.endDate < from) && !(g.startDate && g.startDate > to))
    .map((g) => ({ ...g, state: g.kind === 'booking' ? 'booking' : g.kind === 'scheduled' ? 'scheduled' : g.endDate && g.endDate < today ? 'overdue' : 'active' }))
  const dur = (g) => (g.startDate && g.endDate ? Math.max(0, daysBetween(g.startDate, g.endDate)) : 0)
  const by = {
    'start-asc': (a, b) => ((a.startDate || '9999') < (b.startDate || '9999') ? -1 : 1),
    'start-desc': (a, b) => ((a.startDate || '0000') > (b.startDate || '0000') ? -1 : 1),
    'end-asc': (a, b) => ((a.endDate || '9999') < (b.endDate || '9999') ? -1 : 1),
    'end-desc': (a, b) => ((a.endDate || '0000') > (b.endDate || '0000') ? -1 : 1),
    'dur-asc': (a, b) => dur(a) - dur(b), 'dur-desc': (a, b) => dur(b) - dur(a),
    'name-asc': (a, b) => (a.loanTo || '').localeCompare(b.loanTo || ''), 'name-desc': (a, b) => (b.loanTo || '').localeCompare(a.loanTo || ''),
  }[sort]
  return by ? rows.sort(by) : rows
}

/**
 * Which loan's form a History entry's Loan form link opens, or '' for none: a loan made on New loan says so
 * (_pdfKey); a device added to a loan later, or a booking's, names its loan only by batchId, and opens the same
 * form (21 Dec 2026, Peter: the devices added to a trial had no link).
 */
export const historyFormKey = (h) => (h && h.action === 'Loan' ? String(h._pdfKey || h.batchId || '') : '')

/** History, searched and filtered (old: renderHistory): asset, model, customer, location, notes. */
export function filterHistory(history, { q = '', action = '' } = {}) {
  const s = q.trim().toLowerCase()
  return history.filter((h) => h && (!action || h.action === action) &&
    (!s || [h.chsAssetNo, h.model, h.loanTo, h.location, h.notes, h.operator].join(' ').toLowerCase().includes(s)))
}

/** The audit log's kinds of entry, labelled as the old one, and its three filters. */
export const AUDIT_LABELS = {
  loan_created: 'Loan created', loan_deleted: 'Loan deleted', scheduled_deleted: 'Scheduled deleted', loan_extended: 'Extended', loan_edited: 'Edited', loan_form_saved: 'Loan form saved',
  loan_longterm_on: 'Made long-term', loan_longterm_off: 'Returned to active', items_returned: 'Returned', item_removed: 'Item removed', items_added: 'Items added',
  orphan_recovered: 'Orphan recovered', orphan_deleted: 'Orphan deleted', items_transferred: 'Transferred', loan_reassigned: 'Moved',
  simpro_created: 'Simpro created', simpro_updated: 'Simpro updated', simpro_closed: 'Simpro closed',
  asset_added: 'Asset added', asset_edited: 'Asset edited', asset_deleted: 'Asset deleted', asset_retired: 'Asset retired',
  upcoming_loan_deleted: 'Booking cancelled', upcoming_item_removed: 'Item removed', am_removed: 'AM removed', am_added: 'AM added', am_role: 'AM role changed',retired_asset_deleted: 'Retired asset deleted', retired_import: 'Sold / Retired import',
  kit_created: 'Kit added', kit_deleted: 'Kit deleted', kit_trigger_added: 'Kit trigger added', kit_trigger_removed: 'Kit trigger removed', kit_accessory_added: 'Kit accessory added', kit_accessory_removed: 'Kit accessory removed', accessory_list: 'Accessory list', checklist_changed: 'Checklist', loan_accessories: 'Accessories', test_report_uploaded: 'Test report uploaded', test_report_deleted: 'Test report deleted', history_deleted: 'History deleted',
}
export const AUDIT_KINDS = {
  loans: ['loan_created', 'loan_deleted', 'loan_extended', 'loan_edited', 'loan_form_saved', 'loan_accessories', 'loan_longterm_on', 'loan_longterm_off', 'items_returned', 'item_removed', 'items_added', 'items_transferred', 'loan_reassigned', 'scheduled_deleted', 'orphan_recovered', 'orphan_deleted', 'upcoming_loan_deleted', 'upcoming_item_removed'],
  database: ['asset_added', 'asset_edited', 'asset_deleted', 'asset_retired', 'retired_import', 'accessory_list'],
  simpro: ['simpro_created', 'simpro_updated', 'simpro_closed'],
}
/**
 * An audit entry's `detail.items` when it's a list (asset numbers, "100201 — N22"), else []. Not every entry's is: a
 * checklist change keeps how many items as `items: 3` (ManageChecklists), and spreading that crashed the audit log's
 * search on every search while one was among the newest 300 (21-Dec-2026).
 */
const auditItems = (d) => (Array.isArray(d?.items) ? d.items : [])

export function filterAudit(entries, { q = '', kind = '' } = {}) {
  const s = q.trim().toLowerCase(), types = kind ? AUDIT_KINDS[kind] : null
  // An equipment entry's asset number too (old: detail.assetNo), so searching a number finds it being added, edited, retired;
  // and a kit change's kit name (kitAudit: its summary hasn't got it).
  return entries.filter((e) => e && (!types || types.includes(e.type)) &&
    (!s || [e.summary, e.operator, e.type, e.detail?.assetNo, e.detail?.kitName, ...auditItems(e.detail)].join(' ').toLowerCase().includes(s)))
}

/**
 * The line under an audit entry's summary in the tracker's audit log (History, Audit): its asset numbers, and for a
 * kit change which kit ("Vet ICU cabin: 100568"), since its summary says neither (kitAudit). '' when there's nothing.
 */
export function auditDetailLine(e) {
  const d = e?.detail || {}, kit = /^kit_/.test(String(e?.type || '')), items = auditItems(d)
  const nos = (items.length ? items : kit && d.assetNo ? [d.assetNo] : []).join(', ')
  const name = kit ? String(d.kitName || '').trim() : ''
  return name && nos ? `${name}: ${nos}` : name || nos
}

/** A loan's own changes, newest first (old: getLoanAuditHistory): by its BatchID, else its customer. The new tracker's transfers are loan_reassigned. */
const LOAN_UPDATE_TYPES = ['items_added', 'item_removed', 'items_returned', 'loan_extended', 'loan_longterm_on', 'loan_longterm_off', 'items_transferred', 'loan_reassigned', 'simpro_created', 'simpro_updated', 'simpro_closed']
export function loanUpdates(audit = [], g) {
  return audit.filter((e) => e && LOAN_UPDATE_TYPES.includes(e.type) && ((g.batchId && e.detail?.batchId === g.batchId) || e.detail?.loanTo === g.loanTo
    || (e.type === 'loan_reassigned' && (e.detail?.from === g.loanTo || e.detail?.to === g.loanTo))))
}

/** "just now", "5m ago", "3h ago", "2d ago" (old: _relativeTime). */
export function relTime(ts, now = Date.now()) {
  const t = stampMs(ts)
  if (!ts || Number.isNaN(t)) return ''
  const mins = Math.floor((now - t) / 60000)
  return mins < 1 ? 'just now' : mins < 60 ? mins + 'm ago' : mins < 1440 ? Math.floor(mins / 60) + 'h ago' : Math.floor(mins / 1440) + 'd ago'
}

/**
 * When Tile sync last saw an item's Tile ({ ago: "3h ago", at: "15 Oct, 17:40" }): worked out from
 * the Tile's own timestamp (lastTimestamp, UTC), so it stays right between daily syncs. The
 * sync's own text ("25 min ago", frozen at sync time) is only the fallback for a record with none.
 */
export function tileSeen(tile, now = Date.now()) {
  if (!tile) return { ago: '', at: '' }
  const ago = relTime(tile.lastTimestamp, now)
  return ago ? { ago, at: fmtWhen(tile.lastTimestamp) } : { ago: String(tile.lastUpdated || ''), at: '' }
}

/** Each kind of audit entry's colour, as the old badges (old: _auditBadge): made / back green, gone red, changed purple, taken off orange. */
export function auditTone(type) {
  const t = String(type || '')
  if (/^(loan_created|items_returned|simpro_created|asset_added|test_report_uploaded|kit_created|kit_trigger_added|kit_accessory_added)$/.test(t)) return 'green'
  if (/deleted$|^am_removed$/.test(t)) return 'critical'
  if (/^(item_removed|upcoming_item_removed|orphan_recovered|kit_trigger_removed|kit_accessory_removed)$/.test(t)) return 'orange'
  if (/^(loan_extended|items_added|items_transferred|loan_reassigned|simpro_updated|asset_edited|asset_retired)$/.test(t)) return 'purple'
  return 'neutral'
}

/* ── Equipment records, retired items, import and export, kits, Simpro job
   health (old: saveItem, deleteItem, confirmRetire, the retired tab,
   processFile / confirmImport, exportCSV / downloadExcel, kit groups,
   findLoansMissingSimproJob) ── */

/** Every field an item can have, in the old edit form's order (old: MF). */
export const ITEM_FIELDS = ['CHSAssetNo', 'Model', 'Description', 'SerialNo', 'BatterySerialNo', 'PartNo', 'MfgDate', 'PurchaseDate', 'USPrice', 'NZPrice', 'TileNo',
  'OnLoanTo', 'Location', 'LoanStartDate', 'LoanEndDate', 'Returned', 'Counted', 'Notes', 'ShelfLocation', 'DeviceID', 'LanMAC', 'WlanMAC', 'OldCHS', 'TileType', 'TileUUID', 'BorrowerEmail']
const LOAN_FIELDS = { OnLoanTo: 'On Loan To', Location: 'Location', LoanStartDate: 'Start date', LoanEndDate: 'Due date', Returned: 'Returned' }

/** Why an item can't be saved, or ''. (The old one allowed a second item with the same asset number, which breaks every lookup.) */
export function itemProblem(equipment, obj, editingId = null) {
  const no = String(obj.CHSAssetNo || '').trim()
  if (!no) return 'The CHS asset number is needed.'
  const other = equipment.find((e) => e && e.id !== editingId && String(e.CHSAssetNo || '').trim().toLowerCase() === no.toLowerCase())
  if (other) return `${no} is already in the list (${other.Model || 'another item'}).`
  return ''
}

/** The fields of each asset on the Add assets form, in the old one's order (old: maAddSlot), with the LAN and WLAN MAC after the Device ID (read from the screen with it). */
export const ADD_FIELDS = ['CHSAssetNo', 'Model', 'Description', 'SerialNo', 'BatterySerialNo', 'PartNo', 'MfgDate', 'PurchaseDate', 'USPrice', 'NZPrice', 'ShelfLocation', 'DeviceID', 'LanMAC', 'WlanMAC', 'Notes']

/**
 * Several assets added at once (old: maSaveAll): each needs an asset number
 * not already on the list (nor twice in this one). Returns { items } or { problem }.
 */
export function planAddAssets(equipment, slots, { makeId = newId } = {}) {
  const items = [], seen = new Set()
  for (const [i, slot] of (slots || []).entries()) {
    const no = String(slot.CHSAssetNo || '').trim()
    if (!no) return { problem: `Asset ${i + 1} needs its CHS asset number.` }
    const p = itemProblem(equipment, { CHSAssetNo: no })
    if (p) return { problem: p }
    if (seen.has(no.toLowerCase())) return { problem: `${no} is on this form twice.` }
    seen.add(no.toLowerCase())
    items.push({ id: makeId(), ...Object.fromEntries(ADD_FIELDS.map((f) => [f, String(slot[f] ?? '').trim()])), CHSAssetNo: no })
  }
  return items.length ? { items } : { problem: 'Add at least one asset.' }
}

/**
 * The kit the Add assets form makes from them (old: maSaveAll's kit part): a
 * new one (a name, the trigger, the rest its accessories), or the rest added to
 * an existing kit's accessories. Returns { kits, label } or { problem }.
 */
export function kitFromNewAssets(kits = {}, items, { trigger = '', existing = '', name = '', key = 'kit_' + Date.now() } = {}) {
  if (!trigger || !items.some((i) => i.CHSAssetNo === trigger)) return { problem: 'Choose the kit’s trigger device.' }
  const acc = items.filter((i) => i.CHSAssetNo !== trigger).map((i) => ({ assetNo: i.CHSAssetNo, model: i.Model || '', desc: i.Description || '' }))
  if (existing && kits[existing]) {
    const k = kits[existing], have = k.accessories || []
    return { kits: { ...kits, [existing]: { ...k, accessories: [...have, ...acc.filter((a) => !have.some((h) => h.assetNo === a.assetNo))] } }, label: k.label || existing }
  }
  if (!String(name).trim()) return { problem: 'Give the kit a name.' }
  return { kits: { ...kits, [key]: { label: String(name).trim(), triggers: [trigger], accessories: acc } }, label: String(name).trim() }
}

/**
 * An item added or edited (old: saveItem). An edit that changes its loan
 * fields leaves an Edited entry in its history saying what changed. `base` is
 * the item as the form opened: only what was changed on the form is saved, so
 * a return or loan made meanwhile stands.
 */
export function saveItemEquipment(equipment, history, obj, { editingId = null, base = null, ts = nzNow(), operator = '' } = {}) {
  const text = (v) => String(v ?? '').trim()
  const clean = Object.fromEntries(ITEM_FIELDS.filter((f) => f in obj && !(editingId && base && text(obj[f]) === text(base[f]))).map((f) => [f, String(obj[f] ?? '').trim()]))
  if (!editingId) return { equipment: [{ id: newId(), ...clean }, ...equipment], history, item: null }
  const idx = equipment.findIndex((e) => e && e.id === editingId)
  if (idx < 0) throw new Error('That item has gone: someone may have deleted it.')
  const prev = equipment[idx]
  // Someone else changed the very same box while the form was open: say so rather than pick one.
  const clash = base ? Object.keys(clean).filter((f) => text(prev[f]) !== text(base[f]) && text(prev[f]) !== clean[f]) : []
  if (clash.length) {
    const label = Object.fromEntries(FIELDS)
    throw new Error(`Someone else has changed ${clash.map((f) => label[f] || f).join(', ')} since you opened this. Close it and open it again to see their change.`)
  }
  const changed = Object.keys(LOAN_FIELDS).filter((f) => f in clean && (prev[f] || '') !== (clean[f] || ''))
  const next = { ...prev, ...clean }
  const eq = [...equipment]; eq[idx] = next
  const entry = changed.length ? [{ operator, id: newId(), ts, chsAssetNo: next.CHSAssetNo, model: next.Model, action: 'Edited',
    notes: changed.map((f) => `${LOAN_FIELDS[f]}: '${prev[f] || '—'}' → '${clean[f] || '—'}'`).join('; ') }] : []
  return { equipment: eq, history: [...entry, ...history], item: next }
}

export const RETIRE_REASONS = ['Sold', 'Retired / End of life', 'Lost', 'Damaged / Written off', 'Returned to manufacturer', 'Other']

/** A sale is the reason that asks who bought it and the invoice number. */
export const isSale = (reason) => String(reason || '').trim().toLowerCase() === 'sold'

/**
 * What a retired item's record is missing, or '' (18 Dec 2026, Peter: until
 * then only "why" was asked, optional, and the date was always the day it was
 * done, so a sale's buyer and invoice went in the notes). Retiring needs why
 * and the date (not after today) and, for a sale, who it was sold to and the
 * invoice number. `editing` (a record already retired, many from before these
 * were asked) needs only a good date.
 */
export function retireProblem({ reason = '', date = '', soldTo = '', invoice = '' } = {}, { today = nzDate(), editing = false } = {}) {
  if (!editing && !String(reason).trim()) return 'Choose why it’s being retired.'
  const d = String(date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) return isSale(reason) ? 'Give the date it was sold.' : 'Give the date it was retired.'
  if (d > today) return 'The date can’t be after today.'
  if (!editing && isSale(reason)) {
    if (!String(soldTo).trim()) return 'Say who it was sold to.'
    if (!String(invoice).trim()) return 'Give the invoice number.'
  }
  return ''
}

/**
 * An item out of the equipment list and onto the retired list (old: confirmRetire),
 * dated as given (today if not), with who bought it and the invoice for a sale.
 */
export function retireEquipment(equipment, id, { reason = '', notes = '', date = '', soldTo = '', invoice = '', today = nzDate() } = {}) {
  const item = equipment.find((e) => e && e.id === id)
  if (!item) throw new Error('That item has gone: someone may have deleted it.')
  const sale = isSale(reason) ? { RetiredSoldTo: String(soldTo).trim(), RetiredInvoice: String(invoice).trim() } : {}
  return { equipment: equipment.filter((e) => e && e.id !== id),
    retired: { ...item, RetiredDate: String(date || '').trim() || today, RetiredReason: reason, ...sale, RetiredNotes: String(notes).trim() } }
}

/** Retired items back into the equipment list, without their retired details (old: restoreFromRetiredSelection). */
export function restoreRetired(retired, ids) {
  const want = new Set(ids)
  const back = retired.filter((r) => want.has(r.id)).map(({ RetiredDate, RetiredReason, RetiredNotes, RetiredSoldTo, RetiredInvoice, ...rest }) => rest)
  return { retired: retired.filter((r) => !want.has(r.id)), back }
}

/** The retired list, searched across every field and sorted (old: renderRetired). */
export function filterRetired(retired, { q = '', sort = 'RetiredDate', dir = -1 } = {}) {
  const s = q.trim().toLowerCase()
  return retired.filter((e) => e && (!s || Object.values(e).join(' ').toLowerCase().includes(s)))
    .sort((a, b) => { const av = String(a[sort] || '').toLowerCase(), bv = String(b[sort] || '').toLowerCase(); return av < bv ? -dir : av > bv ? dir : 0 })
}

/** The retired import's headings (old: processRetiredImport's retiredColMap). */
const RETIRED_IMPORT = {
  'chs asset no.': 'CHSAssetNo', 'chs asset no': 'CHSAssetNo', 'chs asset number': 'CHSAssetNo', model: 'Model', description: 'Description',
  'serial number': 'SerialNo', 'serial no.': 'SerialNo', 'serial no': 'SerialNo', 'part number': 'PartNo', 'part no.': 'PartNo',
  'nz$ price': 'NZPrice', 'nz price': 'NZPrice', 'retired date': 'RetiredDate', date: 'RetiredDate', reason: 'RetiredReason', 'retired reason': 'RetiredReason',
  'retired notes': 'RetiredNotes', notes: 'Notes', 'sold to': 'RetiredSoldTo', 'invoice': 'RetiredInvoice', 'invoice no.': 'RetiredInvoice',
  'invoice no': 'RetiredInvoice', 'invoice number': 'RetiredInvoice', 'invoice #': 'RetiredInvoice', 'inv#': 'RetiredInvoice', 'inv #': 'RetiredInvoice', 'inv no.': 'RetiredInvoice', 'inv no': 'RetiredInvoice', 'manufacture date': 'MfgDate', 'purchase date': 'PurchaseDate', 'us$ price': 'USPrice',
  'shelf location': 'ShelfLocation', 'tile no.': 'TileNo', 'tile no': 'TileNo', 'device id': 'DeviceID', 'lan mac': 'LanMAC', 'wlan mac': 'WlanMAC',
  'old chs #': 'OldCHS', 'tile type': 'TileType',
}

/**
 * A spreadsheet of sold / retired items (old: processRetiredImport): a row
 * needs an asset number or a model; a known asset number is updated, a new
 * one added at the top. A new one with no date is dated today, with no reason
 * "Imported". An update changes only what its row gives: an empty cell or a
 * missing column keeps what's there (21 Dec 2026; the old one reset an
 * updated item's date to today and its reason to "Imported", and blanked
 * fields from empty cells). Returns { retired, added, updated, assetNos }.
 */
export function importRetiredRows(retired, rows, { today = nzDate(), makeId = newId } = {}) {
  let list = [...retired], added = 0, updated = 0
  const assetNos = []
  for (const row of rows || []) {
    const m = {}
    for (const [k, v] of Object.entries(row || {})) {
      const f = RETIRED_IMPORT[String(k).toLowerCase().trim()]
      if (f && String(v ?? '').trim() !== '') m[f] = typeof v === 'string' ? v.trim() : v
    }
    if (!m.CHSAssetNo && !m.Model) continue
    m.CHSAssetNo = String(m.CHSAssetNo || '').trim()
    if (m.RetiredDate) m.RetiredDate = importDate(m.RetiredDate) // DD/MM/YYYY or a day number from a sheet, as YYYY-MM-DD
    const i = m.CHSAssetNo ? list.findIndex((e) => e && e.CHSAssetNo && e.CHSAssetNo.toLowerCase() === m.CHSAssetNo.toLowerCase()) : -1
    if (i >= 0) { list[i] = { ...list[i], ...m }; updated++ } else { list = [{ id: makeId(), ...m, RetiredDate: m.RetiredDate || today, RetiredReason: m.RetiredReason || 'Imported' }, ...list]; added++ }
    if (m.CHSAssetNo) assetNos.push(m.CHSAssetNo)
  }
  return { retired: list, added, updated, assetNos }
}

/* Import and export (old: COL_MAP, mapRow, confirmImport, exportCSV, downloadExcel) */

export const EXPORT_COLUMNS = [['Model', 'Model'], ['Description', 'Description'], ['SerialNo', 'Serial Number'], ['MfgDate', 'Manufacture Date'], ['CHSAssetNo', 'CHS Asset Number'],
  ['TileNo', 'TILE Number'], ['OnLoanTo', 'On Loan To'], ['Location', 'Location'], ['LoanStartDate', 'Loan Start Date'], ['LoanEndDate', 'Loan End Date'], ['Returned', 'Returned'],
  ['Counted', 'Counted'], ['PartNo', 'Part Number'], ['PurchaseDate', 'Purchase date'], ['USPrice', 'US$ Price'], ['NZPrice', 'NZ$ Purchase Price'], ['ShelfLocation', 'Shelf Location'],
  ['Notes', 'Notes'], ['DeviceID', 'Device ID'], ['LanMAC', 'LAN MAC'], ['WlanMAC', 'WLAN MAC'], ['OldCHS', 'Old CHS #'], ['TileType', 'Tile Type']]
export const HISTORY_COLUMNS = [['ts', 'Date/Time'], ['chsAssetNo', 'CHS Asset No.'], ['model', 'Model'], ['action', 'Action'], ['loanTo', 'On Loan To'], ['location', 'Location'], ['loanStart', 'Loan Start'], ['loanEnd', 'Loan End'], ['notes', 'Notes']]
export const RETIRED_COLUMNS = [['CHSAssetNo', 'CHS Asset No.'], ['Model', 'Model'], ['Description', 'Description'], ['SerialNo', 'Serial Number'], ['PartNo', 'Part Number'], ['NZPrice', 'NZ$ Price'],
  ['RetiredDate', 'Retired Date'], ['RetiredReason', 'Reason'], ['RetiredSoldTo', 'Sold To'], ['RetiredInvoice', 'Invoice No.'], ['RetiredNotes', 'Retired Notes'], ['Notes', 'Notes'], ['MfgDate', 'Manufacture Date'], ['PurchaseDate', 'Purchase Date'],
  ['USPrice', 'US$ Price'], ['ShelfLocation', 'Shelf Location'], ['TileNo', 'Tile No.'], ['DeviceID', 'Device ID'], ['LanMAC', 'LAN MAC'], ['WlanMAC', 'WLAN MAC'], ['OldCHS', 'Old CHS #'], ['TileType', 'Tile Type']]

/**
 * The overdue demos as a list for chasing: one row per device on a started loan that is past its end date (a long-term
 * loan has none), with its account manager and, from the team, their email. Account manager by name (those with none
 * last), then the longest overdue first, then customer and asset number.
 */
export const OVERDUE_COLUMNS = [['am', 'Account manager'], ['amEmail', 'Account manager email'], ['loanTo', 'On loan to'], ['location', 'Location'], ['contact', 'Contact number'],
  ['CHSAssetNo', 'CHS Asset No.'], ['Model', 'Model'], ['Description', 'Description'], ['SerialNo', 'Serial Number'], ['start', 'Loan start'], ['end', 'Due back'], ['daysOver', 'Days overdue']]
export function overdueRows(sections, { today = nzDate(), team = [] } = {}) {
  const emailOf = (name) => (team.find((m) => (m.name || '').trim().toLowerCase() === String(name || '').trim().toLowerCase())?.email) || ''
  const rows = []
  for (const g of [...(sections.needsReassign || []), ...(sections.current || [])]) {
    if (!g.overdue) continue
    for (const e of g.items) {
      rows.push({ am: g.am || '', amEmail: emailOf(g.am), loanTo: g.loanTo, location: g.location, contact: g.doc?.contactNumber || '',
        CHSAssetNo: e.CHSAssetNo || '', Model: e.Model || '', Description: e.Description || '', SerialNo: e.SerialNo || '',
        start: fmtDate(g.startDate), end: fmtDate(g.endDate), daysOver: daysBetween(g.endDate, today), _end: g.endDate })
    }
  }
  const byNo = (a, b) => String(a.CHSAssetNo).localeCompare(String(b.CHSAssetNo), undefined, { numeric: true })
  return rows.sort((a, b) => (!a.am - !b.am) || a.am.localeCompare(b.am) || b.daysOver - a.daysOver || a.loanTo.localeCompare(b.loanTo) || byNo(a, b))
}

/** Rows as CSV, every cell quoted (old: exportCSV). */
export function toCsv(rows, columns) {
  const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  return [columns.map(([, h]) => h).join(','), ...rows.map((r) => columns.map(([k]) => cell(r[k])).join(','))].join('\n')
}

/* ── Stock removal (Form 39, "Items removed from stock"): accessories taken for a demo or something else, read from photos of
   their bag labels. The photo is read on the device (shared/ocr.js) and readLabelText picks the part numbers out of what
   was read, checking them against the accessory list (Manage › Accessories): a photo of a rotated, shiny label comes back
   with digits missing ("200-30-09688" for 6200-30-09688), so a number is trusted when the list has it, and a near miss is
   offered as the list's own code, marked to check. A form is { id, kind: 'demo' | 'other', reason, loan: { key, label },
   date, by, job, items: [{ id, pn, desc, qty, lot, note, check, label }], recorded: { loanKey, at, applied } }. ── */

const STOCK_PN = '[0-9OoIl|]{3}[\\s]?[-–—_.][\\s]?[0-9OoIl|]{6}[\\s]?[-–—_.][\\s]?[0-9OoIl|]{2}' // Mindray's usual 040-001235-00 (O for 0, l and | for 1 are read wrongly most often)
const STOCK_STD = new RegExp(`\\b${STOCK_PN}\\b`, 'g')
const STOCK_LABEL = /\b(?:P\s?[/\\|I1l]\s?N|PN|P\.N\.?|Part\s*(?:No\.?|Number|#))\s*[:;#.\-]?\s*([^\n]{0,40})/gi
const STOCK_ODD = /^[A-Z0-9][A-Z0-9\-–—/._]{4,}$/i
const STOCK_CODE = /^\d{3,4}[-–—]\d{2,6}[-–—]\d{1,5}$/ // 040-001235-00, 0010-30-42731, 6200-30-09688
const STOCK_DATE = /^(19|20)\d{2}[-–—.]\d{2}[-–—.]\d{2}$/
const stockKey = (pn) => String(pn || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const NOT_TITLE = /(p\s?[/\\|]\s?n|\bmodel\b|\blot\b|\bqty\b|\bref\b|\bsn\b|made in|china|shenzhen|nanshan|bio-?\s?medical|co\.?,?\s*ltd|www\.|\.com|\.cn|steril|latex|rx only|manufactur|expir|use by|\bdate\b|caution|warning|\bce\b|barcode|\bgs1\b|\bud[i1]\b|recycle|disposal|building|\broad\b|industrial|\bpark\b|hamburg|germany|eiffel|international|holding|gmbh|electronics|\btel\b|\bfax\b|keji|\bmd\b)/i
const PRODUCT_WORDS = /\b(cables?|leads?|leadset|cuffs?|sensors?|hose|tubing|probes?|adapt[eo]rs?|electrodes?|wires?|trunk|extension|sampling|lines?|traps?|filters?|masks?|transducers?|thermometers?|temp|spo2|nibp|ecg|ibp)\b/i
const STOCK_FORMAT_NOTE = 'Different format from the usual 040-xxxxxx-00. Check against SimPro.'

// "O40-OO1235-OO" → "040-001235-00"; fixed says a look-alike was put right.
function fixStdPn(raw) {
  const digits = raw.replace(/[\s\-–—_.]/g, '')
  const fixed = digits.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1')
  return { pn: `${fixed.slice(0, 3)}-${fixed.slice(3, 9)}-${fixed.slice(9)}`, fixed: fixed !== digits }
}

/** A code with the characters a photo confuses made the same (O/0, I/L/1, B/8, S/5, Z/2), for comparing a read code with the list's. */
const fuzzKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9|]/g, '').replace(/O/g, '0').replace(/[IL|]/g, '1').replace(/B/g, '8').replace(/S/g, '5').replace(/Z/g, '2')

/** The edit distance between two short strings, or max + 1 once it is certain to be more. */
function within(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return dp[a.length][b.length]
}

/**
 * A part number read from a photo, found on the accessory list by any code an item goes by (its own, or another such
 * as the Mindray P/N of one sold under a CHS code). `exact`: the list has it (a look-alike character aside). `near`:
 * one list code is one character away (a missing digit, a misread one). `fragment`: what was read is part of exactly
 * one list code ("42731" for 0010-30-42731). `ambiguous`: more than one fits (`candidates`). Otherwise `none`.
 * `code`: the code it matched, as the list writes it (the bag's own code when it's one of an item's other codes);
 * each candidate is the list item with `code` that code and `of` its own code when that's different.
 * { status, item, code, candidates: [at most 3] }
 */
export function matchAccessory(read, list = []) {
  const k = fuzzKey(read)
  const none = { status: 'none', item: null, code: '', candidates: [] }
  if (k.length < 5) return none
  const keyed = (list || []).filter((a) => a && a.code).flatMap((a) => accessoryCodes(a).map((code) => ({ a, code, k: fuzzKey(code) })))
  const as = (x) => (x.code === x.a.code ? x.a : { ...x.a, code: x.code, of: x.a.code })
  const exact = keyed.find((x) => x.k === k)
  if (exact) return { status: 'exact', item: exact.a, code: exact.code, candidates: [as(exact)] }
  const one = (found) => found.filter((x, i) => found.findIndex((y) => y.a === x.a) === i)
  const pick = (found, status) => { found = one(found); return found.length === 1 ? { status, item: found[0].a, code: found[0].code, candidates: [as(found[0])] } : { status: 'ambiguous', item: null, code: '', candidates: found.slice(0, 3).map(as) } }
  if (k.length >= 8) { const near = keyed.filter((x) => within(k, x.k, 1) <= 1); if (near.length) return pick(near, 'near') }
  const frag = keyed.filter((x) => x.k.length > k.length && x.k.includes(k))
  return frag.length ? pick(frag, 'fragment') : none
}

/** Stock tab: whether what's typed in a part number box is a code (a digit in every word), not words of a description to
    search the accessory list with. "040-000973-00", "CHS100293": yes; "trunk cable", "LNCS 3m": no. */
export function looksLikePartNumber(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  return words.length > 0 && words.every((w) => /\d/.test(w))
}

/**
 * Stock tab: the accessory list's matches for what's typed in a part number box, to pick from: a code however it's typed
 * (any of an item's codes, dashes and spaces aside) or every word in its name, group or models. [{ item, code }]: `code` is
 * the other code typed when it was one of those (the code on the bag, which stock is held under), else the item's own.
 * Codes that start with what's typed first, then other code matches, then the rest by name. Items without a code are left
 * out: a stock form needs one.
 */
export function stockPartChoices(list, q, { limit = 8 } = {}) {
  const text = String(q || '').trim().toLowerCase()
  if (!text) return []
  const words = text.split(/\s+/), key = accKey(text)
  const out = []
  for (const a of cleanAccessoryList(list)) {
    if (!a.code) continue
    const byCode = key ? accessoryCodes(a).find((c) => accKey(c).includes(key)) : null
    if (!byCode && !words.every((w) => `${a.name} ${a.group} ${(a.models || []).join(' ')}`.toLowerCase().includes(w))) continue
    out.push({ item: a, code: byCode || a.code, rank: byCode ? (accKey(byCode).startsWith(key) ? 2 : 1) : 0 })
  }
  return out.sort((x, y) => y.rank - x.rank || (x.item.name || x.item.code).localeCompare(y.item.name || y.item.code))
    .slice(0, limit).map(({ item, code }) => ({ item, code }))
}

/**
 * How much of a label's own wording a read holds (Mindray's name, its address, "Rx Only", "Made in China", Qty, LOT, P/N…): a photo
 * is read the way up it was taken and sideways, and the way that holds the most is the right way up.
 */
export function labelEvidence(text) {
  const t = String(text || '')
  return [/\bmindray\b/i, /bio-?\s?medical/i, /electronics/i, /made in china/i, /\brx\s*only\b/i, /\bqty\b/i, /\blot\b/, /\bp\s?\/\s?n\b/i, /shenzhen|nanshan|hamburg|germany|eiffel/i, /industrial park/i, /latex/i]
    .reduce((n, re) => n + (re.test(t) ? 1 : 0), 0)
}

/** What a label's text holds: the part numbers (with model, lot and a description built from the label) and whether the
    photo shows patient details. With the accessory list, a number is looked up there (see matchAccessory).
    { patient, items: [{ pn, read, match, item, candidates, model, lot, desc, titled, fixed, formatNote, labelled }] } */
export function readLabelText(text, list = []) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const all = lines.join('\n')
  if (/\bNHI\b|\bDOB\b|date of birth/i.test(all)) return { patient: true, items: [] } // QP33: patient details must not be in the photo

  // Every code-like run of characters, with the line it is on.
  const tokens = []
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/[A-Za-z0-9|]+(?:\s?[-–—]\s?[A-Za-z0-9|]+)*/g)) {
      const sq = m[0].replace(/[^A-Za-z0-9|]/g, '')
      if (sq.length >= 5 && sq.length <= 16 && (sq.match(/\d/g) || []).length >= 3) tokens.push({ raw: m[0], line: i })
    }
  })

  const found = [] // { pn, read, line, match, item, candidates, fixed, odd, labelled }
  const seen = new Set()
  const take = (c) => { const k = c.item ? stockKey(c.item.code) : stockKey(c.pn); if (!k || seen.has(k)) return; seen.add(k); found.push(c) }

  // 1. What the accessory list has: exact, then a character out, then a piece of a code (a piece only when nothing better).
  const rank = { exact: 3, near: 2, fragment: 1 }
  const hits = new Map()
  for (const t of tokens) {
    const m = list.length ? matchAccessory(t.raw, list) : { status: 'none' }
    if (!rank[m.status]) continue
    const k = stockKey(m.item.code), was = hits.get(k)
    if (!was || rank[m.status] > rank[was.match]) hits.set(k, { pn: m.code || m.item.code, read: t.raw.trim(), line: t.line, match: m.status, item: m.item, candidates: m.candidates, fixed: false, odd: false, labelled: false })
  }
  const best = Math.max(0, ...[...hits.values()].map((h) => rank[h.match]))
  for (const h of hits.values()) if (rank[h.match] === best || (best === 3 && rank[h.match] === 2)) take(h)

  // 2. Nothing on the list: the number beside P/N, then any number in the shape of Mindray's.
  if (!found.length) {
    lines.forEach((line, i) => {
      for (const m of line.matchAll(STOCK_LABEL)) {
        const rest = m[1]
        const std = new RegExp(STOCK_PN).exec(rest)
        if (std) { const f = fixStdPn(std[0]); take({ pn: f.pn, read: std[0], line: i, match: 'none', item: null, candidates: [], fixed: f.fixed, odd: false, labelled: true }); continue }
        const tok = (rest.match(/^[^\s]+/) || [''])[0].replace(/[,;]+$/, '')
        if (STOCK_ODD.test(tok) && /\d/.test(tok)) take({ pn: tok.toUpperCase(), read: tok, line: i, match: 'none', item: null, candidates: [], fixed: false, odd: !STOCK_CODE.test(tok), labelled: true })
      }
    })
    lines.forEach((line, i) => {
      for (const m of line.matchAll(STOCK_STD)) { const f = fixStdPn(m[0]); take({ pn: f.pn, read: m[0], line: i, match: 'none', item: null, candidates: [], fixed: f.fixed, odd: false, labelled: false }) }
    })
    for (const t of tokens) {
      const raw = t.raw.replace(/\s/g, '')
      if (STOCK_CODE.test(raw) && !STOCK_DATE.test(raw)) take({ pn: raw, read: t.raw.trim(), line: t.line, match: 'none', item: null, candidates: [], fixed: false, odd: false, labelled: false })
    }
  }

  found.sort((a, b) => a.line - b.line)
  const items = found.map((c, n) => {
    // The lines that belong to this label: half way to the neighbouring part numbers, at most five either side.
    // One part number: the whole text is its label (a photo is read twice over, so its lines are not in one order).
    const from = found.length === 1 ? 0 : Math.max(n ? Math.ceil((found[n - 1].line + c.line) / 2) : 0, c.line - 5)
    const to = found.length === 1 ? lines.length - 1 : Math.min(n < found.length - 1 ? Math.floor((c.line + found[n + 1].line) / 2) : lines.length - 1, c.line + 5)
    const near = lines.slice(from, to + 1)
    const nearText = near.join('\n')
    const model = (/\bModel\s*(?:No\.?)?\s*[:;#.]?\s*([A-Z0-9][A-Z0-9\-/.]{2,})/i.exec(nearText) || [])[1]
      || (near.find((l) => /^(?:[A-Z]{1,4}\d{2,5}[A-Z]?|\d{3,4}[A-Z])$/.test(l)) || '')
    const lot = (/\b(?:LOT|BATCH)\s*(?:No\.?)?\s*[:;#.]?\s*([A-Z0-9][A-Z0-9\-]{2,})/i.exec(nearText) || [])[1] || (near.find((l) => /^\d{9,10}$/.test(l)) || '')
    const title = near
      .map((l) => l.replace(/^\W*mindray\b[\s:,\-]*/i, '').replace(/^(?:\S{1,2}\s+)+/, '').replace(/(?:\s+\S{1,2})+$/, '').trim()) // and the stray marks the Chinese lines beside it leave
      .filter((l) => l.length >= 6 && l.length <= 70 && !NOT_TITLE.test(l) && (l.match(/[A-Za-z]/g) || []).length / l.length >= 0.6 && PRODUCT_WORDS.test(l)
        && l.split(/\s+/).filter((w) => /^[A-Za-z]{1,2}$/.test(w) || /[^A-Za-z0-9()/.,&\-]/.test(w)).length <= 1) // not a line of noise
      .sort((a, b) => b.length - a.length)[0] || ''
    const desc = ['Mindray', title || 'accessory'].join(' ') + (model ? ` (${model.toUpperCase()})` : '')
    return { pn: c.pn, read: c.read, match: c.match, item: c.item, candidates: c.candidates, model: model.toUpperCase(), lot: lot.toUpperCase(), desc, titled: !!title, fixed: c.fixed, formatNote: c.odd ? STOCK_FORMAT_NOTE : '', labelled: c.labelled }
  })
  return { patient: false, items }
}

/** A read item as a form's row. A number the list has is described by the list (its own name, nothing to check); a near
    miss becomes the list's code, marked to check; one the list hasn't got is kept as read, marked to check. */
export function stockItemFrom(read, qty, list = [], id = '') {
  const notes = []
  let pn = read.pn, desc = read.desc
  const found = read.match && read.match !== 'none' ? null : read.pn ? matchAccessory(read.pn, list) : null
  const m = found ? { match: found.status, item: found.item, code: found.code } : { match: read.match || 'none', item: read.item || null, code: read.item ? read.pn : '' }
  // The code the bag has (one of a listed item's other codes stays as it is: stock is held under it).
  if (m.match === 'exact' && m.item) { pn = m.code || m.item.code; desc = m.item.name || read.desc }
  else if ((m.match === 'near' || m.match === 'fragment') && m.item) {
    pn = m.code || m.item.code; desc = m.item.name || read.desc
    notes.push(`Read as “${read.read || read.pn}”. The closest accessory-list item is ${pn}${pn !== m.item.code ? ` (${m.item.code})` : ''}: check it against the label.`)
  } else {
    if (list.length) notes.push('Not on the accessory list (Manage › Accessories). Check the part number against the label.')
    if (read.fixed) notes.push('A look-alike character was put right in the part number: check it against the label.')
    if (!read.labelled && read.pn) notes.push('No P/N line was found beside this number: check it is the part number.')
    if (read.formatNote) notes.push(read.formatNote)
    if (!read.titled) notes.push('The description wasn’t on the label’s text: check it.')
  }
  return { id, pn, desc, qty: Math.min(999, Math.max(1, Math.round(Number(qty) || 1))), lot: read.lot || '', label: read.titled ? read.desc : '', note: notes.join(' '), check: notes.length > 0 }
}

/**
 * Photo results put on a form: a part number not there yet is added; one already there with a different lot (or this
 * lot read for the first time) is more of the same, so its quantity goes up; one already there with the same lot, or
 * no lot read either time, might be the same bag again, so it is returned in `ask` for the person to decide.
 * { items, added: [pn], bumped: [{ pn, qty }], ask: [{ pn, qty, lot, total }] }
 */
export function addStockItems(items, reads, qty, list = [], newId = () => Math.random().toString(36).slice(2, 10)) {
  const out = items.map((i) => ({ ...i })), added = [], bumped = [], ask = []
  for (const r of reads || []) {
    const row = stockItemFrom(r, qty, list, newId())
    const at = out.find((i) => row.pn && stockKey(i.pn) === stockKey(row.pn))
    if (!at) { out.push(row); added.push(row.pn); continue }
    const add = Math.min(999, Math.max(1, Math.round(Number(qty) || 1)))
    if (r.lot && at.lot && r.lot.toLowerCase() !== at.lot.toLowerCase()) { at.qty = Math.min(999, at.qty + add); bumped.push({ pn: at.pn, qty: at.qty }) }
    else if (r.lot && !at.lot) { at.lot = r.lot; ask.push({ pn: at.pn, qty: add, lot: r.lot, total: at.qty + add }) }
    else ask.push({ pn: at.pn, qty: add, lot: r.lot || at.lot || '', total: at.qty + add })
  }
  return { items: out, added, bumped, ask }
}

/** The reason as written on the form: "Demo – Whanganui Hospital" for a demo (the loan, once chosen), else what was typed.
    (A form kept before there was a kind: a reason typed is "other", none is a demo.) */
export const isStockDemo = (form) => (form?.kind ? form.kind === 'demo' : !String(form?.reason || '').trim())
export function stockReasonText(form) {
  if (!isStockDemo(form)) return String(form?.reason || '').trim()
  return form?.loan?.label ? `Demo – ${form.loan.label}` : 'Demo'
}

export const STOCK_COLUMNS = [['date', 'Date taken'], ['pn', 'Item’s part number'], ['desc', 'Item description'], ['qty', 'Quantity taken'], ['reason', 'Reason for taking'], ['job', 'SimPro Job Number'], ['by', 'Taken by']]

/** The form as rows for the sheet or the paper form: one row an item, the shared fields repeated. */
export function stockRows(form) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(form?.date || '') // dd-mmm-yyyy
  const date = d ? `${d[3]}-${MONTHS[Number(d[2]) - 1]}-${d[1]}` : String(form?.date || '')
  const reason = stockReasonText(form)
  return (form?.items || []).filter((i) => String(i.pn || '').trim() || String(i.desc || '').trim())
    .map((i) => ({ date, pn: String(i.pn || '').trim(), desc: String(i.desc || '').trim(), qty: Math.max(1, Math.round(Number(i.qty) || 1)), reason, job: form.job || '', by: form.by || '' }))
}

/** What stops a form being handed in, as short sentences (empty when it is complete). */
export function stockProblems(form, list = []) {
  const rows = stockRows(form), out = []
  const demo = isStockDemo(form)
  if (!rows.length) out.push('No items yet.')
  if (demo && !form?.loan?.key) out.push('Choose the loan this demo is for.')
  if (!demo && !String(form?.reason || '').trim()) out.push('Say what they are being taken for.')
  if (!String(form?.by || '').trim()) out.push('Add who took them.')
  if (!String(form?.job || '').trim()) out.push('The SimPro job number is still blank.')
  const off = (form?.items || []).filter((i) => String(i.pn || '').trim() && list.length && matchAccessory(i.pn, list).status !== 'exact').length
  if (off) out.push(`${off} part number${off === 1 ? ' isn’t' : 's aren’t'} on the accessory list.`)
  if ((form?.items || []).some((i) => i.check)) out.push('Some items are marked to check.')
  return out
}

/**
 * The loans a demo's stock can be recorded on: every loan and booking, the ones that match what was typed (matchLoan).
 * Stock is taken before a demo goes out, so the loans not yet started (scheduled, bookings) come first, soonest start
 * first; then the current loans, most recently started first. [{ key, label, g }] (at most `limit`)
 */
export function stockLoanChoices(sections, q = '', { limit = Infinity } = {}) {
  const order = ['upcoming', 'needsReassign', 'current', 'longTerm']
  const all = order.flatMap((sec, n) => (sections?.[sec] || []).map((g) => ({ g, n })))
  const start = (g) => String(g.startDate || '')
  return all.filter(({ g }) => matchLoan(g, q))
    .sort((a, b) => a.n - b.n || (a.n === 0 ? (start(a.g) || '9999').localeCompare(start(b.g) || '9999') : start(b.g).localeCompare(start(a.g))))
    .slice(0, limit).map(({ g }) => ({ key: g.key, label: g.loanTo || 'a loan', g }))
}

/**
 * Stock taken for a demo recorded on its loan's accessories: each accessory taken has `stock` on the loan's line, how many
 * of that line came out of stock. One already on the loan keeps its Qty (raised to the stock taken if that is more); one not
 * on the loan is added with both. `applied` is what an earlier recording of this form put there ({ code key: how many }), so
 * recording again after a change moves the number by the difference and never counts twice. A part number the accessory list
 * hasn't got, and the loan's lines don't have, is left out (`problems`): it may be a misread.
 * { lines, changes: [{ code, name, taken, added, before: { qty, stock } | null, after: { qty, stock } }], problems: [{ code }], applied }
 */
export function stockOnLoan(accessories, items, { applied = {}, list = [] } = {}) {
  const lines = cleanAccessories(accessories)
  // One accessory under two codes (a CHS code and the Mindray P/N on its bag) is one line: keyed by the list's own code.
  const keyOf = (code) => accKey(accessoryByCode(code, list)?.code || code)
  const at = new Map(lines.map((a, i) => [(a.code && keyOf(a.code)) || 'name:' + a.name.toLowerCase(), i]))
  const want = new Map()
  for (const i of items || []) {
    const code = String(i?.pn || '').trim()
    if (!code) continue
    const k = keyOf(code), w = want.get(k) || { code, name: String(i.desc || '').trim(), qty: 0 }
    w.qty += Math.min(999, Math.max(1, Math.round(Number(i.qty) || 1)))
    want.set(k, w)
  }
  const changes = [], problems = [], next = {}
  for (const k of new Set([...want.keys(), ...Object.keys(applied || {})])) {
    const w = want.get(k), was = Number(applied?.[k]) || 0, taken = w ? w.qty : 0
    const delta = taken - was
    const idx = at.get(k)
    const listed = w ? listedAccessory({ code: w.code }, list) : null
    if (taken) next[k] = taken
    if (idx == null) {
      if (!w || !taken) continue
      if (!listed) { problems.push({ code: w.code }); delete next[k]; continue }
      lines.push({ code: listed.code || w.code, name: listed.name || w.name, qty: taken, stock: taken })
      at.set(k, lines.length - 1)
      changes.push({ code: listed.code || w.code, name: listed.name || w.name, taken, added: true, before: null, after: { qty: taken, stock: taken } })
      continue
    }
    if (!delta) continue
    const line = lines[idx], before = { qty: line.qty, stock: line.stock || 0 }
    const stock = Math.min(999, Math.max(0, before.stock + delta))
    if (stock) { line.stock = stock; line.qty = Math.max(line.qty, stock) } else delete line.stock
    changes.push({ code: line.code, name: line.name, taken, added: false, before, after: { qty: line.qty, stock } })
  }
  return { lines, changes, problems, applied: next }
}

const COL_MAP = {
  model: 'Model', description: 'Description', 'serial number': 'SerialNo', 'serial no': 'SerialNo', serial: 'SerialNo',
  'battery serial number': 'BatterySerialNo', 'battery serial no': 'BatterySerialNo', 'battery serial': 'BatterySerialNo',
  'manufacture date': 'MfgDate', 'manufacturing date': 'MfgDate', 'mfg date': 'MfgDate',
  'chs asset number': 'CHSAssetNo', 'chs asset no': 'CHSAssetNo', 'chs asset': 'CHSAssetNo', 'asset number': 'CHSAssetNo', 'asset no': 'CHSAssetNo',
  'tile number': 'TileNo', 'tile no': 'TileNo', tile: 'TileNo', 'on loan to': 'OnLoanTo', 'loaned to': 'OnLoanTo', location: 'Location',
  'loan start date': 'LoanStartDate', 'loan start': 'LoanStartDate', 'loan end date': 'LoanEndDate', 'loan end': 'LoanEndDate',
  returned: 'Returned', counted: 'Counted', 'part number': 'PartNo', 'part no': 'PartNo', 'purchase date': 'PurchaseDate',
  'us$ price': 'USPrice', 'us price': 'USPrice', 'usd price': 'USPrice', 'us$': 'USPrice',
  'nz$ purchase price': 'NZPrice', 'nz$ price': 'NZPrice', 'nz price': 'NZPrice', 'nzd price': 'NZPrice', 'nz$': 'NZPrice',
  'shelf location': 'ShelfLocation', notes: 'Notes', 'device id': 'DeviceID', deviceid: 'DeviceID', 'lan mac': 'LanMAC', 'lan mac address': 'LanMAC',
  'wlan mac': 'WlanMAC', 'wlan mac address': 'WlanMAC', 'wifi mac': 'WlanMAC', 'old chs #': 'OldCHS', 'old chs': 'OldCHS', 'old chs number': 'OldCHS', 'tile type': 'TileType',
}
/**
 * A spreadsheet date as YYYY-MM-DD: already that, DD/MM/YYYY, or an Excel day number (old: normaliseDate).
 * A day number counts from 30 Dec 1899, as Excel's do (45580 is 15-Oct-2024; the old tracker's sum made it a
 * day early). Only five digits are a day number (1927 to 2173): four are a year typed alone ("2024"), kept.
 */
export function importDate(v) {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30 + Number(s))).toISOString().slice(0, 10)
  return s
}
/** A spreadsheet row as an item's fields, by its column names (old: mapRow). */
export function importRow(row) {
  const out = {}
  for (const [k, v] of Object.entries(row || {})) {
    const f = COL_MAP[String(k).toLowerCase().trim()]
    if (f) out[f] = ['MfgDate', 'PurchaseDate', 'LoanStartDate', 'LoanEndDate'].includes(f) ? importDate(v) : v
  }
  return out
}
/** Imported rows applied (old: confirmImport): a known asset number is updated, a new one added. */
export function applyImport(equipment, rows) {
  const eq = [...equipment]
  let added = 0, updated = 0
  for (const row of rows) {
    const m = importRow(row)
    if (!m.CHSAssetNo) continue
    m.CHSAssetNo = String(m.CHSAssetNo).trim()
    const idx = eq.findIndex((e) => e && String(e.CHSAssetNo || '').toLowerCase() === m.CHSAssetNo.toLowerCase())
    if (idx >= 0) { eq[idx] = { ...eq[idx], ...m }; updated++ } else { eq.unshift({ id: newId(), BatterySerialNo: '—', ...m }); added++ }
  }
  return { equipment: eq, added, updated }
}

/* Kits: a device that, when loaned, usually goes with accessories (old: kitGroups, checkKitSuggestion).
   Offered by model, not by unit: any device of a trigger's model starts the kit, and each accessory is
   offered as its model, with every unit of that model to choose from, so another one can go when the
   kit's own is out (three EP30s, each with its own ES30 and charger; two A9s sharing the vaporisers). */

/** A model as kits compare it: case, spaces and dashes ignored ('SP5-1S' is 'SP5-1s'). */
export const modelKey = (m) => String(m || '').toLowerCase().replace(/[\s\-_.]/g, '')
const assetKey = (no) => String(no || '').trim().toLowerCase()

/** Every device of a model in the equipment list. */
export const unitsOfModel = (equipment, model) => {
  const k = modelKey(model)
  return k ? (equipment || []).filter((e) => e && e.CHSAssetNo && modelKey(e.Model) === k) : []
}

/**
 * The kit a device starts and what it offers, by model. The kit whose trigger devices include this one;
 * failing that, every kit whose trigger is the same model (an EP30 in no kit gets what the EP30 kits
 * have). Each accessory model says how many go with each trigger (`qty`), how many are still wanted on
 * this loan (`need`: one set per trigger of that model picked, less those of the model already picked),
 * and every unit of the model not yet picked, with what it would do on this loan's dates (`ctx`, as
 * assetStatus): 'free' (goes now), 'clash' (free, but another booking is waiting for it on these dates)
 * or 'out' (on loan or booked over these dates). `pick` is what is ticked to start with: the kit's own
 * units that are free, and only for the device's own kit; any other unit is the person's choice.
 * Returns null when the device starts no kit.
 */
export function kitFor(kits, equipment, assetNo, picked = [], ctx = {}) {
  const device = findAsset(equipment, assetNo)
  const no = assetKey(device?.CHSAssetNo || assetNo)
  const all = Object.entries(kits || {}).filter(([, k]) => k && typeof k === 'object')
  const own = all.find(([, k]) => (k.triggers || []).some((t) => assetKey(t) === no))
  const model = modelKey(device?.Model)
  const triggerModel = (t) => modelKey(findAsset(equipment, t)?.Model)
  const found = own ? [own] : model ? all.filter(([, k]) => (k.triggers || []).some((t) => triggerModel(t) === model)) : []
  if (!found.length) return null
  const pickedKeys = new Set(picked.map(assetKey))
  const pickedItems = picked.map((p) => findAsset(equipment, p)).filter(Boolean)
  const triggersPicked = Math.max(1, model ? pickedItems.filter((e) => modelKey(e.Model) === model).length : 1)

  // The accessories, model by model: the most of a model any one of these kits has is how many go with each trigger.
  const groups = new Map()
  for (const [, k] of found) {
    const inKit = new Map()
    for (const a of k.accessories || []) {
      const item = findAsset(equipment, a.assetNo)
      const name = item?.Model || a.model || ''
      const key = modelKey(name) || 'asset:' + assetKey(a.assetNo)
      if (key === model) continue // another of the trigger itself isn't an accessory of it
      const g = inKit.get(key) || { key, model: name || String(a.assetNo || ''), qty: 0, own: [] }
      g.qty++
      if (item) g.own.push(item.CHSAssetNo)
      inKit.set(key, g)
    }
    for (const g of inKit.values()) {
      const have = groups.get(g.key)
      if (!have) groups.set(g.key, { ...g, own: own ? g.own : [] })
      else have.qty = Math.max(have.qty, g.qty)
    }
  }

  const rank = { free: 0, clash: 1, out: 2 }
  const models = [...groups.values()].map((g) => {
    const units = (g.key.startsWith('asset:') ? [] : unitsOfModel(equipment, g.model))
      .filter((e) => assetKey(e.CHSAssetNo) !== no)
    const already = units.filter((e) => pickedKeys.has(assetKey(e.CHSAssetNo))).length
    const offered = units.filter((e) => !pickedKeys.has(assetKey(e.CHSAssetNo))).map((e) => {
      const st = assetStatus(equipment, ctx.upcoming || [], e.CHSAssetNo, ctx)
      const status = st.will === 'follow' ? 'out' : st.waiting?.length ? 'clash' : 'free'
      return { no: e.CHSAssetNo, item: e, status, own: g.own.includes(e.CHSAssetNo), will: st.will, next: st.next || null, waiting: st.waiting || [] }
    }).sort((a, b) => rank[a.status] - rank[b.status] || Number(b.own) - Number(a.own) || String(a.no).localeCompare(String(b.no), undefined, { numeric: true }))
    const need = Math.max(0, g.qty * triggersPicked - already)
    const pick = offered.filter((u) => u.own && u.status === 'free').slice(0, need).map((u) => u.no)
    return { key: g.key, model: g.model, qty: g.qty, need, units: offered, pick }
  })
  const [key, kit] = found[0]
  return { key, label: found.length === 1 ? kit.label || key : device?.Model || kit.label || key, own: !!own, models }
}

/** Every asset number a kit names, as a trigger or an accessory (compared as kits do: case and spaces ignored). */
const kitAssetKeys = (kit) => new Set([...(kit?.triggers || []), ...(kit?.accessories || []).map((a) => a?.assetNo)].map(assetKey).filter(Boolean))

/** Each change to a kit kitAudit knows: [audit type, what the activity line says]. */
const KIT_CHANGES = {
  trigger_added: ['kit_trigger_added', 'Trigger device added to a kit'],
  accessory_added: ['kit_accessory_added', 'Accessory added to a kit'],
  trigger_removed: ['kit_trigger_removed', 'Trigger device removed from a kit'],
  accessory_removed: ['kit_accessory_removed', 'Accessory removed from a kit'],
  added: ['kit_created', 'Kit added'],
  made: ['kit_created', 'Kit made'],
  deleted: ['kit_deleted', 'Kit deleted'],
}
const kitCount = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * The audit entry for a change to a kit ([type, summary, detail], as changeKits takes): in Manage, Kits a device
 * added or removed (`assetNo`), a kit added (New kit) or deleted; in Equipment, one made from the ticked devices.
 * The summary is also the hub's activity line (store.jsx audit → logActivity), so it says only what was done, in
 * words and counts ("Kit deleted: 1 trigger device, 2 accessories"): never a kit's name or an asset number. Those
 * are in `detail` (kit: its key, kitName, items: the asset numbers, assetNo for one device), kept in the tracker's
 * own audit log, which shows them under the summary (auditDetailLine) and finds the entry by either.
 */
export function kitAudit(change, kitKey, kit, assetNo = '') {
  const [type, words] = KIT_CHANGES[change] || []
  if (!type) throw new Error(`No such kit change: ${change}`)
  const whole = change === 'made' || change === 'deleted'
  const triggers = (kit?.triggers || []).map((t) => String(t || '').trim()).filter(Boolean)
  const accessories = (kit?.accessories || []).map((a) => String(a?.assetNo || '').trim()).filter(Boolean)
  const one = String(assetNo || '').trim()
  const detail = { kit: kitKey, kitName: String(kit?.label || '').trim(), items: whole ? [...triggers, ...accessories] : one ? [one] : [] }
  if (!whole && one) detail.assetNo = one
  const counts = triggers.length || accessories.length
    ? `${kitCount(triggers.length, 'trigger device', 'trigger devices')}, ${kitCount(accessories.length, 'accessory', 'accessories')}` : 'no devices'
  return [type, whole ? `${words}: ${counts}` : words, detail]
}

/**
 * How many devices matching what's typed are already in this kit (kitDeviceChoices leaves them out), so a box with
 * no matches can say they're all in the kit rather than that nothing matches. 0 under two characters.
 */
export function kitMatchesInKit(equipment, kits, kitKey, q) {
  if (String(q || '').trim().length < 2) return 0
  const inThis = kitAssetKeys(kits?.[kitKey])
  return searchEquipment((equipment || []).filter((e) => e && e.CHSAssetNo && inThis.has(assetKey(e.CHSAssetNo))), q).length
}

/** Whether a kit already has this device, as a trigger or an accessory. */
export const kitHas = (kit, assetNo) => !!assetKey(assetNo) && kitAssetKeys(kit).has(assetKey(assetNo))

/**
 * The devices offered as a kit's trigger or accessory box is typed into (Manage, Kits), so the asset number
 * needn't be known first: the equipment search (searchEquipment: model, description, serial, asset number…,
 * forgiving as it is everywhere), less the devices already in this kit either way, best first, at most `limit`.
 * Each says which other kits already have it (`kits`, their names), which tells units of one model apart.
 * Nothing until two characters are typed.
 */
export function kitDeviceChoices(equipment, kits, kitKey, q, { limit = 8 } = {}) {
  if (String(q || '').trim().length < 2) return []
  const inThis = kitAssetKeys(kits?.[kitKey])
  const others = Object.entries(kits || {}).filter(([k, v]) => k !== kitKey && v && typeof v === 'object').map(([k, v]) => [v.label || k, kitAssetKeys(v)])
  const list = (equipment || []).filter((e) => e && e.CHSAssetNo && !inThis.has(assetKey(e.CHSAssetNo)))
  return searchEquipment(list, q).slice(0, limit)
    .map((item) => ({ item, kits: others.filter(([, has]) => has.has(assetKey(item.CHSAssetNo))).map(([label]) => label) }))
}

/* Simpro job health (old: findLoansMissingSimproJob, _isPreWindDownLoan) */

/** Loans out with no Simpro job: only ones started before job creation was switched off, unless it's on. */
export function loansMissingJobs(sections, loanDocs = {}, cfg = {}, today = nzDate(), equipment = []) {
  const before = (key, start) => {
    if (cfg.createJobs || !cfg.windDownFrom) return true
    const m = /^(?:test)?batch_(\d{10,})$/.exec(key || '')
    if (m) return new Date(Number(m[1])).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' }) < cfg.windDownFrom
    return !start || start < cfg.windDownFrom
  }
  // Bookings with no loan yet too, their devices from the equipment list (old: the "Upcoming" rows); soonest start first.
  const live = (i) => equipment.find((e) => e && (e.id === i.id || e.CHSAssetNo === i.CHSAssetNo)) || i
  return [...sections.needsReassign, ...sections.current, ...sections.upcoming]
    .filter((g) => g.loanTo && g.loanTo.trim() && !g.longTerm)
    .map((g) => ({ ...g, docKey: loanDocKey(g), ...(g.kind === 'booking' ? { items: (g.pending || []).map(live) } : {}) }))
    .filter((g) => !loanDocs[g.docKey]?.simproJobId && before(g.docKey, g.startDate))
    .map((g) => ({ ...g, type: g.kind === 'booking' ? 'Upcoming' : g.startDate && g.startDate > today ? 'Scheduled' : 'Active' }))
    .sort((a, b) => ((a.startDate || '') < (b.startDate || '') ? -1 : 1))
}

/* ── Links in (old: handleReturnLink, openLoanFromProjectTracker, openStuckLoanReassign) ── */

/** A loan's return / extend token, as the old one makes them for its emails: base64 of "customer|||endDate". */
export const loanToken = (loanTo, endDate) => btoa(encodeURIComponent(loanTo + '|||' + (endDate || ''))).replace(/=/g, '')

/**
 * Where an address from outside lands, from its query (old links, kept
 * working): ?tab=…; ?newLoan=1&ref=…&loanTo=…&location=…&start=…&end=…&notes=…
 * (the project tracker); ?return= / ?extend= (a loan's token: that loan, its
 * Return or Extend open); ?handover=<BatchID> (a loan or booking that has started and waits on devices:
 * that loan, "I have the devices" open); ?reassign=<booking> (a booking waiting on devices:
 * the loan they're on, Transfer open with them ticked and the booking chosen);
 * ?open=<BatchID> (a reminder about one loan: that loan, open).
 * Returns { view, params, note } or null for nothing to do.
 */
export function linkTarget(search, sections, upcoming = [], equipment = [], today = nzDate()) {
  const p = new URLSearchParams(search || '')
  const all = [...sections.needsReassign, ...sections.current, ...sections.longTerm, ...sections.upcoming]
  const tabs = { loans: 'loans', database: 'equipment', scan: 'scan', calendar: 'calendar', history: 'history', retired: 'manage', import: 'manage', settings: 'manage' }
  if (p.get('newLoan') === '1') {
    const params = { ref: p.get('ref') || '', loanTo: p.get('loanTo') || '', location: p.get('location') || '', start: p.get('start') || '', end: p.get('end') || '', notes: p.get('notes') || '' }
    return { view: 'new', params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) }
  }
  // ?handover=<booking or loan BatchID> (the stuck-loan push, Overview): that loan, "I have the devices" open.
  const handover = p.get('handover')
  if (handover) {
    const g = all.find((x) => x.batchId === handover || x.key === handover)
    if (!g) return { view: 'loans', params: {}, note: 'That booking has gone: it may already be sorted.' }
    if (!handoverFor(g, all, equipment, today).due) return { view: 'loans', params: { open: g.kind + ':' + g.key }, note: `Nothing is holding up ${g.loanTo} any more.` }
    return { view: 'loans', params: { open: g.kind + ':' + g.key, act: 'handover' } }
  }
  const reassign = p.get('reassign')
  if (reassign) {
    const u = upcoming.find((x) => x.id === reassign)
    if (!u) return { view: 'loans', params: {}, note: 'That booking has gone: it may already be sorted.' }
    const blocked = (u.items || []).map((i) => equipment.find((e) => e && (e.id === i.id || e.CHSAssetNo === i.CHSAssetNo))).filter((e) => e && isOut(e) && e.OnLoanTo !== u.loanTo)
    const from = blocked.length && all.find((g) => g.kind !== 'booking' && g.items.some((e) => e.id === blocked[0].id))
    const to = all.find((g) => g.batchId === u.id)
    if (!from || !to) return { view: 'loans', params: to ? { open: to.kind + ':' + to.key } : {}, note: `Nothing is holding up ${u.loanTo}’s booking any more.` }
    // Other loans holding devices it waits on follow, one after another (queue).
    const rest = reassignGroups(to, all, equipment).filter((x) => x.key !== from.kind + ':' + from.key)
    return { view: 'loans', params: { open: from.kind + ':' + from.key, act: 'transfer', to: to.kind + ':' + to.key, nos: blocked.filter((e) => from.items.some((x) => x.id === e.id)).map((e) => e.CHSAssetNo).join(','), ...(rest.length ? { queue: encodeQueue(rest) } : {}) } }
  }
  const open = p.get('open')
  if (open) {
    const g = all.find((x) => x.batchId === open || x.key === open)
    return g ? { view: 'loans', params: { open: g.kind + ':' + g.key } } : { view: 'loans', params: {}, note: 'That loan isn’t out any more: it may already be back.' }
  }
  const token = p.get('return') || p.get('extend')
  if (token) {
    let loanTo = '', endDate = ''
    try { [loanTo, endDate] = decodeURIComponent(atob(token)).split('|||') } catch { return { view: 'loans', params: {}, note: 'That link couldn’t be read.' } }
    const loans = all.filter((g) => g.kind === 'loan' && g.loanTo === loanTo)
    const g = loans.find((x) => (x.endDate || '') === (endDate || '')) || loans[0]
    if (!g) return { view: 'loans', params: {}, note: `${loanTo}’s loan isn’t out any more: it may already be back.` }
    return { view: 'loans', params: { open: g.kind + ':' + g.key, act: p.get('return') ? 'return' : (g.longTerm ? '' : 'extend'), ...(p.get('return') && p.get('nos') ? { nos: p.get('nos') } : {}) } }
  }
  const tab = p.get('tab')
  if (tab) return { view: tabs[tab] || 'overview', params: tab === 'retired' ? { part: 'retired' } : tab === 'settings' ? { part: 'kits' } : {} }
  return null
}

/**
 * The tracker's team (step 5A): the hub's people who have a tracker role
 * (users.trackerRole, 'am' or 'service', set in Settings, People and access),
 * signed in or not. A person is { uid, name, email, role, notify? }; the name
 * is their hub display name (else email), which is what a loan's account
 * manager holds. `notify: false` when they switched demo reminders off.
 */
export function teamFrom(users = []) {
  return users
    .filter((u) => u && !u.pending && (u.trackerRole === 'am' || u.trackerRole === 'service'))
    .map((u) => {
      const m = { uid: u.uid, name: String(u.displayName || u.email || '').trim(), email: u.email || '', role: u.trackerRole }
      if (u.notifications?.demoReminders === false) m.notify = false
      return m
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
