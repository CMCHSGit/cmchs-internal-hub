/* Settings → You: what anyone sets for themselves. */
import { useEffect, useState } from 'react'
import { doc, getDoc, updateDoc } from 'firebase/firestore'
import { db } from '../../schedule/src/firebase'
import { useAuth } from '../../schedule/src/contexts/AuthContext'
import { Alert, Button, Loading, Switch, Toast, useToast } from '../../../shared/ui/index.jsx'
import { setTheme } from '../../../shared/tool-chrome.js'
import { START_KEY, START_PAGES } from '../../hub/src/router.js'
import { ENABLE_STEPS, deviceKind, enable, pushStatus } from '../../hub/src/PushPrompt.jsx'

const THEME_KEY = 'css_theme' // shared/tool-chrome.js, and the boot script in index.html
const read = (k) => { try { return localStorage.getItem(k) || '' } catch { return '' } }

/* ── Appearance ── */
export function Appearance() {
  const [theme, setChoice] = useState(() => read(THEME_KEY) || 'device')
  const [start, setStart] = useState(() => read(START_KEY))
  const [toastMsg, toast] = useToast()

  function chooseTheme(t) {
    setChoice(t)
    if (t === 'device') {
      // Back to following the device: forget the choice, show what it is now.
      try { localStorage.removeItem(THEME_KEY) } catch { /* private mode */ }
      document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    } else setTheme(t)
    toast('Saved for this device')
  }
  function chooseStart(href) {
    setStart(href)
    try { href ? localStorage.setItem(START_KEY, href) : localStorage.removeItem(START_KEY) } catch { /* private mode */ }
    toast('Saved for this device')
  }

  return (
    <div className="st-body">
      <section className="card st-card">
        <h2 className="st-card-title">Light or dark</h2>
        <div className="st-choices" role="radiogroup" aria-label="Light or dark">
          {[['light', 'Light'], ['dark', 'Dark'], ['device', 'Match this device']].map(([id, label]) => (
            <label key={id} className={`st-choice${theme === id ? ' on' : ''}`}>
              <input type="radio" name="theme" checked={theme === id} onChange={() => chooseTheme(id)} />{label}
            </label>
          ))}
        </div>
        <p className="st-note st-wide">The moon and sun in the header switch it too.</p>
      </section>
      <section className="card st-card">
        <h2 className="st-card-title">Open the hub on</h2>
        <select className="input st-select" value={start} onChange={e => chooseStart(e.target.value)} aria-label="Open the hub on">
          {START_PAGES.map(([href, label]) => <option key={href} value={href}>{label}</option>)}
        </select>
        <p className="st-note">Where this device lands when you open the hub from its icon or a bookmark. The Home tab is always there.</p>
      </section>
      <Toast message={toastMsg} />
    </div>
  )
}

/* ── Your notifications ── */
// `kind` is 'phone' or 'computer' (deviceKind()).
const statusText = (status, kind) => ({
  on: `On for this ${kind}.`,
  off: `Off for this ${kind}.`,
  install: 'On an iPhone, add the hub to your Home Screen first (Share, then Add to Home Screen), then turn them on from there.',
  blocked: kind === 'phone'
    ? 'Blocked for this site. Turn them on in your phone’s settings for this app, then come back here.'
    : 'Blocked for this site. Click the padlock beside the address, set Notifications to Allow, then reload this page.',
  browser: kind === 'phone'
    ? 'This browser can’t show notifications (an app’s built-in browser, say). Open the hub in Safari or Chrome, or from its icon on your Home Screen.'
    : 'This browser can’t show notifications. Try Chrome or Edge, or open this page on your phone.',
}[status])

// users/{uid}.notifications: missing means on (as in Everyone's notifications).
const MINE = [
  ['scheduleReminder', 'Staff schedule reminder', 'Thursday’s reminder to fill in next week, if you haven’t yet.'],
  ['asksSummary', 'Asks morning summary', 'At 8:30 on weekdays, if you have asks waiting. Pushes about a single ask always come.'],
  // Step 5D: the demo tracker's reminders (due back soon, a booking waiting on a transfer, a demo starting), sent by the Simpro proxy.
  ['demoReminders', 'Demo tracker reminders', 'Loans due back soon, bookings waiting on a transfer, and (for Service & Projects) demos starting.'],
  // Deliveries (apps/deliveries), sent by the proxy's notifyDelivery_ and the 8am delivery reminders.
  ['deliveries', 'Delivery trucks', 'When a truck you asked for is booked. If you book the trucks: when one is asked for or cancelled, and each morning from a week before until it’s booked.'],
  // Simpro Jobs (apps/simprojobs): the 8am alert for jobs left a month, sent by the proxy's simproJobAlertRun_ to people who may use Simpro.
  ['simproJobs', 'Simpro jobs left a month', 'If you can use Simpro Jobs: a weekday morning message when jobs have sat in Pending or In progress for over a month. Counts only.'],
]

export function MyNotifications() {
  const { user } = useAuth()
  const [status, setStatus] = useState(pushStatus)
  const kind = deviceKind()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState('') // a slow step of turning on (ENABLE_STEPS)
  const [prefs, setPrefs] = useState(null)
  const [toastMsg, toast] = useToast()

  useEffect(() => {
    if (!db || !user?.uid) return setPrefs({})
    getDoc(doc(db, 'users', user.uid))
      .then(s => setPrefs(s.data()?.notifications || {}))
      .catch(() => setPrefs({}))
  }, [user?.uid])

  async function turnOn() {
    setBusy(true); setError(''); setStep('')
    try { await enable(user.uid, setStep); setStatus(pushStatus()); toast(`Notifications are on for this ${kind}`) }
    catch (e) { setError(e.message || 'Couldn’t turn notifications on.') }
    finally { setBusy(false); setStep('') }
  }

  async function setMine(key, on) {
    const before = prefs
    setPrefs({ ...prefs, [key]: on })
    try {
      await updateDoc(doc(db, 'users', user.uid), { ['notifications.' + key]: on })
      toast(on ? 'Turned on' : 'Turned off')
    } catch (e) {
      setPrefs(before)
      toast(e?.code === 'permission-denied'
        ? 'Not saved: this needs a rules change that isn’t published yet. An admin can change it in Everyone’s notifications.'
        : 'Not saved: ' + (e?.message || 'try again'))
    }
  }

  return (
    <div className="st-body">
      <section className="card st-card">
        <h2 className="st-card-title">{kind === 'phone' ? 'This phone' : 'This computer'}</h2>
        <p className="st-status">{statusText(status, kind)}</p>
        {status === 'off' && <div><Button onClick={turnOn} disabled={busy}>{busy ? 'Turning on…' : 'Turn on notifications'}</Button></div>}
        {busy && step && <p className="st-note" role="status">{ENABLE_STEPS[step]} This can take a minute just after installing.</p>}
        {error && <Alert tone="critical" title="Not turned on">{error}</Alert>}
        <p className="st-note">One device covers every tool: the staff schedule, Asks and the demo tracker. Each phone or computer is turned on separately.</p>
        {kind === 'computer' && <p className="st-note">On a computer, notifications arrive while your browser is running (it can be minimised). Nothing needs installing. If you also use the hub on a phone, turn it on there too.</p>}
      </section>
      <section className="card st-card">
        <h2 className="st-card-title">What you get</h2>
        {prefs === null ? <Loading /> : (
          <div className="st-rows">
            {MINE.map(([key, label, hint]) => (
              <div key={key} className="st-row">
                <div className="st-row-text"><span className="st-row-label">{label}</span><span className="st-note">{hint}</span></div>
                <Switch checked={prefs[key] !== false} onChange={on => setMine(key, on)} label={label} />
              </div>
            ))}
          </div>
        )}
      </section>
      <Toast message={toastMsg} />
    </div>
  )
}
