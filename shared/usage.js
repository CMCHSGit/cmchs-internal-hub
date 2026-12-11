// Counts a tool being opened (shared/usage-core.js says what is counted and why nothing says who).
//
// The shell calls recordVisit(section) when a section is shown and when the app comes back to the front, so the
// tools themselves do nothing. Fire-and-forget, like the activity log: a failure (offline, rules not yet published)
// only means that one visit is not counted, and never blocks or slows the page. The browser's memory of what it has
// counted is per person (`hub:usage:<uid>`), so a shared phone counts each person once.
import { doc, getDoc, increment, setDoc } from 'firebase/firestore'
import { auth } from './firebase.js'
import { firestore } from './firestore.js'
import { planVisit, teamSlug, teamUsageId, TEAM_COLLECTION, USAGE_COLLECTION } from './usage-core.js'

export { USAGE_COLLECTION } from './usage-core.js'

const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const installed = () =>
  (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (typeof navigator !== 'undefined' && navigator.standalone === true)

/** Counts one visit to `app` (a section id: 'asks', 'schedule', 'hub'…) unless this browser has just counted it. */
export async function recordVisit(app) {
  try {
    const user = auth?.currentUser
    if (!user?.uid) return
    const key = `hub:usage:${user.uid}`
    let state = {}
    try { state = JSON.parse(localStorage.getItem(key) || '{}') } catch { /* private mode or damaged: count as a new browser */ }
    const plan = planVisit({ app, state, phone: touch(), installed: installed() })
    if (!plan) return
    // Remembered before the write, so a refusal (rules not published yet) is not retried on every click.
    try { localStorage.setItem(key, JSON.stringify(plan.next)) } catch { /* private mode: it may count again next time */ }
    const add = plan.add
    await setDoc(doc(firestore(), USAGE_COLLECTION, plan.id), {
      day: plan.day, app: plan.app,
      n: increment(add.n), ph: increment(add.ph), pw: increment(add.pw), u: increment(add.u), uw: increment(add.uw), um: increment(add.um),
    }, { merge: true })
    await recordTeamVisit(user.uid, plan)
  } catch (e) {
    console.warn('[usage] not counted', e?.code || e)
  }
}

/**
 * The same visit counted against the person's team (their `users` record's team), in its own document so the totals above never
 * depend on it. Nothing says who: a team's counter is shared by everyone in it. A person with no team yet is left out here only.
 */
async function recordTeamVisit(uid, plan) {
  try {
    const db = firestore()
    const team = String((await getDoc(doc(db, 'users', uid))).data()?.team || '').trim().slice(0, 40)
    if (!teamSlug(team)) return
    const add = plan.add
    await setDoc(doc(db, TEAM_COLLECTION, teamUsageId(plan.day, plan.app, team)), {
      day: plan.day, app: plan.app, team,
      n: increment(add.n), u: increment(add.u), uw: increment(add.uw), um: increment(add.um),
    }, { merge: true })
  } catch (e) {
    console.warn('[usage] team not counted', e?.code || e)
  }
}
