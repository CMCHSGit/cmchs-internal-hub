// The phone's notifications prompt, a card at the bottom of every page (the shell
// renders it in App.jsx) on a phone that doesn't have them on yet:
//   ask      "Turn on notifications?": one tap, the phone asks, and this phone is
//            added to users/{uid}.fcmTokens. The same opt-in as Settings and the
//            schedule's card.
//   install  an iPhone using the hub in Safari: iOS only offers notifications to
//            the hub added to the Home Screen and opened from there, so it says how.
//   blocked  turned off for the hub in the phone's settings: says where to allow them.
// It checks when the hub opens and again each time it's come back to (switched
// back to from another app, or the screen turned back on). "Not now" hides it for
// the rest of that day, so it asks again the next day, until that phone is on.
// The rules are in push-prompt.js (tested).
//
// This card is never shown on a PC (it would nag people who only use the hub at a
// desk). A PC turns notifications on in Settings → Your notifications (see
// settingsStatusFor) and only receives them while its browser is running.
// Each device registers separately, so a PC that's on doesn't stop a phone being
// asked. One phone registration covers every tool; the switches in Settings →
// Your notifications (and an admin's, in Everyone's notifications) decide which
// a person actually gets.
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { iosDevice, isIOS, isPhone, promptFor, settingsStatusFor, snoozedToday, statusFor } from './push-prompt.js'

const SNOOZE_KEY = 'hub:push_prompt_snoozed'
// The schedule's "on for this device" flag (apps/schedule/src/utils/push.js).
// Its checks are repeated here, not imported: that file brings the schedule's
// whole Firebase setup with it, which the hub's first load doesn't need.
const ENABLED_KEY = 'schedule:push_enabled'

/** This device, as push-prompt.js reads it. */
function deviceEnv() {
  let enabled = false
  try { enabled = localStorage.getItem(ENABLED_KEY) === '1' } catch { /* private mode: not on */ }
  const notification = 'Notification' in window
  return {
    ua: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints || 0,
    standalone: window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    notification,
    serviceWorker: 'serviceWorker' in navigator,
    permission: notification ? Notification.permission : 'default',
    enabled,
  }
}

function canUsePush() {
  const env = deviceEnv()
  return env.notification && env.serviceWorker && !(isIOS(env) && !env.standalone) // phones and PCs; iOS: Home Screen only
}

// On here already, whether turned on from this prompt, Settings or the schedule's card.
export function pushEnabledOnThisDevice() {
  try { return Notification.permission === 'granted' && localStorage.getItem(ENABLED_KEY) === '1' } catch { return false }
}

/**
 * This device and notifications, for Settings: 'on', 'off' (can be turned on),
 * 'install' (an iPhone that hasn't added the hub to its Home Screen),
 * 'blocked' (turned off for the hub) or 'browser' (a browser that can't show
 * them). Phones and computers alike: see settingsStatusFor. (The card above
 * uses statusFor, which is phones only.)
 */
export function pushStatus() {
  return settingsStatusFor(deviceEnv())
}

/** 'phone' or 'computer', for Settings' wording. */
export const deviceKind = () => (isPhone(deviceEnv()) ? 'phone' : 'computer')

function snoozed() {
  try { return snoozedToday(localStorage.getItem(SNOOZE_KEY)) } catch { return false }
}

function snooze() {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now())) } catch { /* shows again next visit */ }
}

// Turned on from Settings while the card shows: the card goes.
const ON_EVENT = 'hub:push-on'

// Firestore and messaging are loaded on demand, like today.js, and only for
// someone the cheap checks above haven't already ruled out.
async function firebaseParts() {
  const [{ getApp }, fs, msg] = await Promise.all([import('firebase/app'), import('firebase/firestore'), import('firebase/messaging')])
  const app = getApp() // the one shared/session.js signed in with
  return { app, fs, msg, db: (await import('../../../shared/firestore.js')).firestore(app) }
}

/** What the card should show now: 'ask', 'install', 'blocked', or null. */
async function whatToShow(uid) {
  const kind = promptFor(deviceEnv())
  if (!kind || snoozed()) return null
  if (kind !== 'ask') return kind
  // Turning on saves this phone on the person's record, so only once there is one
  // (read once, not on every return to the app).
  if (recordFor !== uid) {
    const { fs, db } = await firebaseParts()
    if (!(await fs.getDoc(fs.doc(db, 'users', uid))).exists()) return null
    recordFor = uid
  }
  return 'ask'
}
let recordFor = ''

// Same steps as the schedule's enablePush(), against the hub's Firebase app.
// A step that never answers shows as an error naming it, not "Turning on…" forever.
function within(ms, step, promise) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out ${step}. Try again.`)), ms))])
}

/**
 * The app's service worker, once it is running. Just after the app is installed (or reinstalled: deleting the app
 * from a phone deletes its worker too) the worker is still downloading the app, about 1 MB, which on mobile data can
 * take well over the 15 s this used to wait, and the person saw "Timed out… Try again." So: make sure it has been
 * asked to install (shared/register-sw.js only does that once the page has finished loading; registering it again is
 * a no-op), then give it a minute.
 */
async function appWorker(onStep) {
  const sw = navigator.serviceWorker
  if (import.meta.env.PROD && !(await sw.getRegistration('/'))) sw.register('/sw.js', { scope: '/' }).catch(() => {})
  const slow = setTimeout(() => onStep('installing'), 3000)
  try { return await within(60000, 'waiting for the app to finish installing', sw.ready) }
  finally { clearTimeout(slow) }
}

/**
 * This phone's registration. The first one on a newly installed app can be slow to come back, so a request that
 * times out is asked once more, for longer, before giving up.
 */
async function phoneToken(msg, app, registration, onStep) {
  const ask = (ms) => within(ms, 'registering this device', msg.getToken(msg.getMessaging(app), {
    vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  }))
  try { return await ask(20000) }
  catch (e) {
    if (!/^Timed out/.test(e?.message || '')) throw e
    onStep('registering')
    return ask(40000)
  }
}

// What the steps that can take a while say, for the prompt and Settings (onStep).
export const ENABLE_STEPS = {
  installing: 'Still setting up the app on this device…',
  registering: 'Still registering this device…',
}

// The permission question comes FIRST, before anything is awaited: iOS only
// shows it while the tap still counts, and loading Firebase first used it up,
// so the question never appeared and this waited forever.
// onStep(id) says when it is taking a while (ENABLE_STEPS), so it doesn't just sit on "Turning on…".
export async function enable(uid, onStep = () => {}) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications weren’t allowed. They can be turned on in this device’s settings for the hub.')
  const { app, fs, msg, db } = await within(30000, 'loading', firebaseParts())
  if (!(await msg.isSupported())) throw new Error('This browser can’t show notifications.')
  const registration = await appWorker(onStep)
  const token = await phoneToken(msg, app, registration, onStep)
  if (!token) throw new Error('Couldn’t register this device.')
  await within(15000, 'saving', fs.updateDoc(fs.doc(db, 'users', uid), { fcmTokens: fs.arrayUnion(token) }))
  try { localStorage.setItem(ENABLED_KEY, '1') } catch { /* the schedule's card may show once more */ }
  window.dispatchEvent(new Event(ON_EVENT))
}

/**
 * A phone that turned notifications on keeps saying so (this device's own flag), so it is never asked again, but its
 * registration can be missing from the person's record: removed as dead, or lost when the record was rewritten. Then
 * nothing is ever sent to that phone and nobody can tell why. So once a visit, a phone that is on gets its current
 * registration put back; adding one that is already there changes nothing.
 */
async function restoreRegistration(uid) {
  if (!pushEnabledOnThisDevice() || !canUsePush()) return
  try { if (sessionStorage.getItem('hub:push_restored') === uid) return; sessionStorage.setItem('hub:push_restored', uid) } catch { /* private mode: once per load */ }
  const { app, fs, msg, db } = await firebaseParts()
  if (!(await msg.isSupported())) return
  const registration = await within(15000, 'waiting for the app', navigator.serviceWorker.ready)
  const token = await within(20000, 'checking this phone', msg.getToken(msg.getMessaging(app), {
    vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  }))
  if (token) await fs.updateDoc(fs.doc(db, 'users', uid), { fcmTokens: fs.arrayUnion(token) })
}

// The card's states that a fresh check may replace (not one mid-way through turning on).
const RESTING = ['hidden', 'ask', 'install', 'blocked']

export default function PushPrompt({ user }) {
  const [state, setState] = useState('hidden') // hidden | ask | install | blocked | busy | done | error
  const [error, setError] = useState('')
  const [step, setStep] = useState('')

  useEffect(() => {
    if (!user?.uid || user.uid === 'dev') return
    let live = true
    restoreRegistration(user.uid).catch(e => console.warn('[hub] could not re-check this phone for notifications', e))
    const check = () => whatToShow(user.uid)
      .then(kind => { if (live) setState(s => (RESTING.includes(s) ? kind || 'hidden' : s)) })
      .catch(e => console.warn('[hub] notification prompt skipped', e))
    check()
    // Coming back to the hub (from another app, or the phone woken up) checks again: so it asks the next day after a
    // "Not now" without the app being closed, and goes once notifications were allowed in the phone's settings.
    const onShow = () => { if (document.visibilityState === 'visible') check() }
    const onOn = () => setState(s => (RESTING.includes(s) ? 'hidden' : s))
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener(ON_EVENT, onOn)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener(ON_EVENT, onOn)
    }
  }, [user?.uid])

  useEffect(() => {
    if (state !== 'done') return
    const t = setTimeout(() => setState('hidden'), 3000)
    return () => clearTimeout(t)
  }, [state])

  if (state === 'hidden') return null

  async function turnOn() {
    setState('busy')
    setStep('')
    try {
      await enable(user.uid, setStep)
      setState('done')
    } catch (e) {
      console.error(e)
      setError(e.message || 'Couldn’t turn notifications on.')
      setState('error')
    }
  }

  function notNow() {
    snooze()
    setState('hidden')
  }

  // Nothing to tap here: the next step is in the phone's own menus.
  if (state === 'install' || state === 'blocked') {
    const env = deviceEnv()
    const ios = isIOS(env)
    return (
      <div className="push-prompt" role="status">
        <Icon name="bell" size={20} />
        <div className="push-prompt-text">
          {state === 'install'
            ? <><strong>Get notifications on this {iosDevice(env)}</strong>
              <span>Add the Internal Hub to your Home Screen: tap Share <Icon name="share-ios" size={14} />, then “Add to Home Screen”. Open it from there and turn notifications on.</span></>
            : <><strong>Notifications are blocked on this phone</strong>
              <span>{ios
                ? 'To get your reminders, turn them on in the iPhone’s Settings: Notifications, then Internal Hub.'
                : 'To get your reminders, allow notifications for the Internal Hub in the phone’s settings (or the site settings in your browser).'} Then come back here.</span></>}
        </div>
        <div className="push-prompt-actions">
          <button className="btn-ghost-sm" onClick={notNow}>Not now</button>
        </div>
      </div>
    )
  }

  return (
    <div className="push-prompt" role="status">
      <Icon name="bell" size={20} />
      <div className="push-prompt-text">
        {state === 'done' ? <strong>Notifications are on for this device.</strong>
          : state === 'error' ? <><strong>Notifications aren’t on</strong><span>{error}</span></>
          : state === 'busy' && step ? <><strong>Turning on notifications</strong><span>{ENABLE_STEPS[step]} This can take a minute just after installing.</span></>
          : <><strong>Turn on notifications?</strong><span>So your reminders, asks and news reach you on this phone.</span></>}
      </div>
      {state !== 'done' && (
        <div className="push-prompt-actions">
          <button className="btn btn-primary" onClick={turnOn} disabled={state === 'busy'}>{state === 'busy' ? 'Turning on…' : state === 'error' ? 'Try again' : 'Turn on'}</button>
          <button className="btn-ghost-sm" onClick={notNow}>{state === 'error' ? 'Close' : 'Not now'}</button>
        </div>
      )}
    </div>
  )
}
