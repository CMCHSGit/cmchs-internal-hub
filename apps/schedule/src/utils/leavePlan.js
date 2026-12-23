// Which days of which weeks a leave booking sets and clears, worked out before anything is saved, so each week is
// saved once. (Setting the new days and clearing the old ones used to be two saves, and the second undid the first.)
import { normalizeSchedule, weekdaysInRange } from './week.js'
import { holidayOn } from './holidays.js'
import { describeDay } from './status.js'

/**
 * [{ weekStart, set: [day index], clear: [day index] }]. `book` is the new { from, to }, `drop` the old one being
 * replaced or removed; either may be missing. A day in both is set. Public holidays are left alone. Weeks with days
 * to set come first, so if a save fails part-way the old booking is still there.
 */
export function planLeave({ book = null, drop = null }) {
  const weeks = new Map()
  const days = (range) => (range ? weekdaysInRange(range.from, range.to).filter(d => !holidayOn(d.iso)) : [])
  const at = (w) => { if (!weeks.has(w)) weeks.set(w, { weekStart: w, set: [], clear: [] }); return weeks.get(w) }
  for (const d of days(book)) at(d.weekStart).set.push(d.dayIdx)
  for (const d of days(drop)) if (!weeks.get(d.weekStart)?.set.includes(d.dayIdx)) at(d.weekStart).clear.push(d.dayIdx)
  return [...weeks.values()].sort((a, b) => (b.set.length > 0) - (a.set.length > 0))
}

/** A week's days with the plan applied. A day to clear that no longer holds leave or training is someone's later change: kept. */
export function applyLeave(days, { set, clear }, type) {
  return normalizeSchedule(days).map((d, i) => {
    if (set.includes(i)) return { location: type, onCall: false }
    if (clear.includes(i) && ['leave', 'training'].includes(describeDay(d).status)) return { location: '', onCall: d.onCall }
    return d
  })
}
