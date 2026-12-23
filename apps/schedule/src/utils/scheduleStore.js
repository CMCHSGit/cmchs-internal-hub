import { doc, setDoc, addDoc, collection, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase'
import { scheduleId, normalizeSchedule, normalizeCalls } from './week'
import { applyLeave, planLeave } from './leavePlan'
import { withCalls } from './status'

/**
 * Saves one person's week. `editorUid` is whoever is signed in — when that's
 * not the person themselves (an admin filling in for someone), the schedule
 * is marked needsConfirm so they still get Thursday's reminder and a
 * "check this" note on My week, rather than it silently counting as done.
 * Their own next save clears it. The Excel copy happens separately: a
 * GitHub Action picks up anything saved since its last run (scripts/sync-excel.mjs).
 * `onlyIfNew` saves only when there is no week yet, checked as it saves; otherwise it returns { kept: the week there }.
 */
export async function writeSchedule({ onlyIfNew = false, ...week }) {
  const data = weekData(week)
  const ref = doc(db, 'schedules', scheduleId(week.weekStart, week.person.uid))
  if (onlyIfNew) {
    const there = await runTransaction(db, async tx => {
      const snap = await tx.get(ref)
      if (snap.exists()) return snap.data()
      tx.set(ref, data)
      return null
    })
    return there ? { kept: there } : { ...data, submittedAt: new Date() }
  }
  // merge keeps fields this doesn't know about (e.g. importedFromExcel);
  // days is an array, so it's still replaced wholesale, not merged.
  await setDoc(ref, data, { merge: true })
  return { ...data, submittedAt: new Date() }
}

/** One person's week as it is stored. */
function weekData({ person, weekStart, days, comments, editorUid, existing, extra = {} }) {
  const own = person.uid === editorUid
  return {
    uid:          person.uid,
    displayName:  person.displayName || null,
    email:        person.email || null,
    team:         person.team || null,
    weekStart,
    days:         days.map(d => ({ location: (d.location || '').trim(), onCall: !!d.onCall })),
    comments:     (comments || '').trim(),
    submittedAt:  serverTimestamp(),
    needsConfirm: own ? false : (existing ? !!existing.needsConfirm : true),
    ...(own ? {} : { editedBy: editorUid }),
    ...extra,
  }
}

/**
 * Books, moves or removes one person's leave (or training). `book` { from, to } gets the type as its location;
 * `drop` { from, to } is the booking it replaces, or the one to remove. Each week is read and saved
 * once, in one transaction (leavePlan.js); weekends, public holidays and every other day are left exactly as they were.
 * Returns one { weekStart, saved } per week changed, so the caller can update what's on screen.
 */
export async function writeLeave({ person, book = null, drop = null, type = '', editorUid }) {
  const written = []
  for (const week of planLeave({ book, drop })) {
    const { weekStart } = week
    const ref = doc(db, 'schedules', scheduleId(weekStart, person.uid))
    const data = await runTransaction(db, async tx => {
      const snap = await tx.get(ref)
      if (!snap.exists() && !week.set.length) return null // nothing there to clear
      const existing = snap.exists() ? snap.data() : null
      const next = weekData({ person, weekStart, days: applyLeave(existing?.days, week, type), comments: existing?.comments, editorUid, existing })
      tx.set(ref, next, { merge: true })
      return next
    })
    if (data) written.push({ weekStart, saved: { ...data, submittedAt: new Date() } })
  }
  return written
}

/**
 * Anything typed that isn't a known location yet becomes a shared
 * suggestion for everyone (and shows up in Settings → Staff schedule → Locations). Failures
 * are swallowed — never let this block saving the schedule itself.
 */
export async function addNewLocations(names, known) {
  const isKnown = n => known.some(k => k.toLowerCase() === n.toLowerCase())
  const fresh = [...new Set(names.map(n => (n || '').trim()).filter(Boolean))].filter(n => !isKnown(n))
  if (!fresh.length) return []
  try {
    await Promise.all(fresh.map(name => addDoc(collection(db, 'locations'), {
      name, order: Date.now(), active: true, createdAt: serverTimestamp(),
    })))
  } catch (e) {
    console.error('Failed to save new location(s):', e)
  }
  return fresh
}

/** Sets (or, with person = null, clears) the weekly on-call engineer. */
export async function writeOnCall(weekStart, person, editorUid, existing) {
  return patchOnCall(weekStart, existing, {
    uid: person?.uid || null,
    displayName: person?.displayName || null,
  }, editorUid)
}

/**
 * Customer calls are typed into a person's own entry ("Customer Calls", coloured yellow by the text), not
 * rostered. Weeks saved while the On-call page took calls (cover on the week's roster doc, or a day's own
 * flag) are moved into that text here, so nothing changes on screen and the old route can go.
 * Returns what to show — { schedules: [{ uid, saved }], oncall } — or null when the week has nothing to
 * move. The roster's cover is cleared last, so a failed write loses nothing.
 */
export async function foldRosterCalls({ weekStart, oncall, schedules, users, editorUid }) {
  const cover = normalizeCalls(oncall?.calls)
  const writes = []
  for (const u of users) {
    const existing = schedules[u.uid]
    const days = normalizeSchedule(existing?.days)
    if (!days.some((d, i) => d.onCall || cover[i] === u.uid)) continue
    writes.push({ person: u, existing, days: days.map((d, i) => (d.onCall || cover[i] === u.uid ? withCalls(d) : d)) })
  }
  const stale = cover.some(Boolean)
  if (!writes.length && !stale) return null
  const out = { schedules: [], oncall: null }
  for (const w of writes) {
    // Not the person's own change, so it must not turn into a "check this" note for them.
    const saved = await writeSchedule({
      person: w.person, weekStart, days: w.days, comments: w.existing?.comments || '', editorUid, existing: w.existing,
      extra: { needsConfirm: !!w.existing?.needsConfirm },
    })
    out.schedules.push({ uid: w.person.uid, saved })
  }
  if (stale) out.oncall = await patchOnCall(weekStart, oncall, { calls: normalizeCalls(null) }, editorUid)
  return out
}

/**
 * One week's roster doc holds the on-call engineer (and, on older weeks, the
 * customer-calls cover that foldRosterCalls clears), so every write merges
 * into what's already there and hands the whole doc back for the caller to cache.
 */
async function patchOnCall(weekStart, existing, change, editorUid) {
  const data = {
    uid: null,
    displayName: null,
    ...existing,
    calls: normalizeCalls(existing?.calls),
    ...change,
    updatedBy: editorUid,
    updatedAt: serverTimestamp(),
  }
  await setDoc(doc(db, 'oncall', weekStart), data, { merge: true })
  return { ...data, updatedAt: new Date() }
}
