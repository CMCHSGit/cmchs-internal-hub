/* The roster by year, from the imported sheets (parse.js).

   The workbook's sheets overlap: each runs a few weeks into the next year, and 2023 appears twice
   (its revised sheet replaced the first). A week belongs to the year its Thursday falls in and is
   taken from that year's own sheet (the revised one if there is one). A named week carried in on
   the previous sheet still counts when this year's sheet has no row for that Monday, or left the
   name blank. Anything on a sheet that isn't a week (stray labels) is kept as that year's notes. */

const DAY = 86400000

/** The year a week belongs to: where its Thursday falls (so 29 Dec to 4 Jan is the new year's week 1). */
export const yearOfWeek = start => new Date(Date.parse(start) + 3 * DAY).getUTCFullYear()

/**
 * The week after `last`, for "Add the next week": { existing } when it is already on the roster (carried in on another
 * sheet, say), else { start, year, sheet, week }: the sheet of the year it falls in, null when that year has none yet,
 * and its number, which starts again at 1 in a new year.
 */
export function weekAfter(last, years, sheets) {
  const start = new Date(Date.parse(last.start) + 7 * DAY).toISOString().slice(0, 10)
  const year = yearOfWeek(start)
  const existing = years.find(y => y.year === year)?.weeks.find(w => w.start === start)
  if (existing) return { existing, year }
  const sheet = sheets.filter(s => s.year === year).sort((a, b) => rank(a) - rank(b))[0] || null
  const count = years.find(y => y.year === yearOfWeek(last.start))?.weeks.length || 0
  return { start, year, sheet, week: String(year === yearOfWeek(last.start) ? (Number(last.week) || count) + 1 : 1) }
}

/** How much a sheet is trusted for its own year: the revised sheet first. */
const rank = sheet => (/revised/i.test(sheet.name) ? 0 : 1)

/** [{ year, weeks, extras, sources }] newest year first. */
export function byYear(sheets) {
  const ordered = [...sheets].sort((a, b) => rank(a) - rank(b))
  const own = new Map() // year -> the sheet that is that year's own (the revised one if there are two)
  for (const sheet of ordered) if (!own.has(sheet.year)) own.set(sheet.year, sheet)
  const years = new Map()
  const add = (y, w, source) => {
    if (!years.has(y)) years.set(y, { year: y, weeks: [], extras: [], sources: new Set(), seen: new Set() })
    const e = years.get(y)
    if (e.seen.has(w.start)) return
    e.seen.add(w.start); e.weeks.push({ ...w, source }); e.sources.add(source)
  }
  // A year's weeks come from its own sheet. Other sheets fill a year that has no sheet of its own.
  for (const sheet of ordered) {
    for (const w of sheet.weeks || []) {
      const y = yearOfWeek(w.start)
      if (own.get(y) === sheet || !own.has(y)) add(y, w, sheet.name)
    }
  }
  // The sheet people are filling often runs on into the next year, while next year's tab is still
  // empty (or starts on a different day). A named week from that carry-over is kept.
  for (const sheet of ordered) {
    for (const w of sheet.weeks || []) {
      const y = yearOfWeek(w.start)
      if (own.get(y) === sheet || !own.has(y) || !personOf(w.engineer)) continue
      const e = years.get(y)
      if (!e) { add(y, w, sheet.name); continue }
      const i = e.weeks.findIndex(x => x.start === w.start)
      if (i < 0) {
        e.seen.add(w.start)
        e.weeks.push({ ...w, source: sheet.name })
        e.sources.add(sheet.name)
      } else if (!personOf(e.weeks[i].engineer)) {
        e.weeks[i] = { ...w, source: sheet.name }
        e.sources.add(sheet.name)
      }
    }
  }
  for (const sheet of sheets) {
    const e = years.get(sheet.year)
    if (e) for (const x of sheet.extras || []) if (!e.extras.includes(x)) e.extras.push(x)
  }
  return [...years.values()]
    .map(({ seen, ...e }) => ({ ...e, weeks: e.weeks.sort((a, b) => (a.start < b.start ? -1 : 1)), sources: [...e.sources] }))
    .sort((a, b) => b.year - a.year)
}

/** A name as one person: "Sam (Kai)" and " Alex" are Sam and Alex; blank is nobody. */
export const personOf = engineer => String(engineer || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim()

/** An engineer entry with one person renamed ("Sam (Kai)" with Kai to Kit is "Sam (Kit)"); whole names only. */
export function renameEngineer(engineer, from, to) {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return String(engineer).replace(new RegExp('(?<![A-Za-z0-9])' + escaped + '(?![A-Za-z0-9])', 'g'), to)
}

/** Weeks per person in a year: [{ name, weeks, holidayWeeks }], most weeks first. */
export function tally(weeks) {
  const by = new Map()
  for (const w of weeks) {
    const name = personOf(w.engineer)
    if (!name) continue
    const e = by.get(name) || { name, weeks: 0, holidayWeeks: 0 }
    e.weeks += 1
    if (w.holidays) e.holidayWeeks += 1
    by.set(name, e)
  }
  return [...by.values()].sort((a, b) => b.weeks - a.weeks || a.name.localeCompare(b.name))
}
