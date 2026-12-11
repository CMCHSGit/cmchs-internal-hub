import { useEffect, useMemo, useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { BarChart3 } from 'lucide-react'
import { db } from '../../schedule/src/firebase'
import { monthStart, nzDay, rangeDays, summariseUsage, usageToCsv, USAGE_COLLECTION } from '../../../shared/usage-core.js'
import { Alert, Button, Loading } from '../../schedule/src/components/ui'

/*
 * Tool usage, its own page of Settings (Admin → Tool usage, /settings/usage): which tools get opened, how often and by
 * how many people, from the counters the shell adds to (shared/usage.js → `toolUsage`, rules: only admins read). Counts only:
 * nothing says who opened what. Behind the admin password like the Activity log (apps/settings/src/App.jsx).
 */
const RANGES = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }]

const number = (n) => Number(n || 0).toLocaleString('en-NZ')
const percent = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`)
/** "11 Dec" from a yyyy-mm-dd day. */
const niceDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function ToolUsage() {
  const [rows, setRows] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(true)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    setBlocked(false)
    setError('')
    try {
      // Far enough back for the longest range, and for the start of this month (the "people this month" figure).
      const since = [rangeDays(RANGES[RANGES.length - 1].days)[0], monthStart(nzDay())].sort()[0]
      const snap = await getDocs(query(collection(db, USAGE_COLLECTION), where('day', '>=', since)))
      setRows(snap.docs.map(d => d.data()))
    } catch (e) {
      console.error('Failed to load tool usage:', e)
      if (e.code === 'permission-denied') setBlocked(true)
      else setError('Could not load the counts. Try Refresh.')
      setRows(prev => prev || [])
    } finally {
      setLoading(false)
    }
  }

  const s = useMemo(() => (rows ? summariseUsage(rows, days) : null), [rows, days])
  const max = s ? Math.max(1, ...s.tools.map(t => t.n)) : 1
  const busiest = s ? s.daily.reduce((a, d) => (d.n > a.n ? d : a), s.daily[0]) : null

  function download() {
    const blob = new Blob([usageToCsv(s)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `hub-tool-usage-${days}-days-${nzDay()}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <div className="page admin-page usage-page">
      <p className="st-note usage-intro">
        Nothing here says who opened what, and nothing is kept about a person. Phones and computers that haven't updated to the latest version yet aren't counted.
      </p>
      <div className="activity-toolbar">
        <div className="usage-seg" role="group" aria-label="Period">
          {RANGES.map(r => (
            <button key={r.days} type="button" className={`usage-seg-btn${days === r.days ? ' on' : ''}`} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>{r.label}</button>
          ))}
        </div>
        <div className="activity-buttons">
          <Button variant="secondary" size="sm" onClick={load} disabled={loading}>Refresh</Button>
          <Button variant="secondary" size="sm" onClick={download} disabled={!s || !s.totals.visits}>Download CSV</Button>
        </div>
      </div>

      {blocked && (
        <Alert tone="warning" icon={<BarChart3 size={20} />} title="Counts not switched on yet">
          The database rules need updating before tool usage can be counted or read — publish the
          latest <code>firestore.rules</code> in the Firebase Console (Firestore → Rules).
        </Alert>
      )}
      {error && <Alert tone="warning" title="Something went wrong">{error}</Alert>}
      {!rows ? <Loading /> : s && !blocked && (
        <>
          {!s.totals.visits ? (
            <div className="card usage-empty">Nothing counted in this period yet. Counting starts when the hub's latest version is open on people's phones and computers, so give it a few days.</div>
          ) : (
            <>
              <div className="usage-kpis">
                <div className="card usage-kpi"><span className="chs-overline">Visits</span><span className="usage-kpi-value">{number(s.totals.visits)}</span><span className="caption">in the last {days} days</span></div>
                <div className="card usage-kpi"><span className="chs-overline">On a phone or tablet</span><span className="usage-kpi-value">{percent(s.totals.phoneShare)}</span><span className="caption">of visits</span></div>
                <div className="card usage-kpi"><span className="chs-overline">From the installed app</span><span className="usage-kpi-value">{percent(s.totals.installedShare)}</span><span className="caption">of visits</span></div>
                <div className="card usage-kpi"><span className="chs-overline">Busiest day</span><span className="usage-kpi-value">{number(busiest.n)}</span><span className="caption">visits on {niceDay(busiest.day)}</span></div>
              </div>
              <div className="card usage-list">
                <table className="usage-table">
                  <thead>
                    <tr>
                      <th scope="col">Tool</th>
                      <th scope="col" className="usage-bar-col">Visits ({days} days)</th>
                      <th scope="col" className="usage-num" title="Browsers that opened it this week (a person on two devices counts twice)">This week</th>
                      <th scope="col" className="usage-num" title="Browsers that opened it this month">This month</th>
                      <th scope="col" className="usage-num">Phone</th>
                      <th scope="col" className="usage-num">Last used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.tools.map(t => (
                      <tr key={t.app} className={t.n ? '' : 'idle'}>
                        <th scope="row">{t.label}</th>
                        <td className="usage-bar-col">
                          <span className="usage-bar-track" aria-hidden="true"><span className="usage-bar-fill" style={{ width: `${(t.n / max) * 100}%` }} /></span>
                          <span className="usage-fig">{number(t.n)}</span>
                        </td>
                        <td className="usage-num" data-label="This week">{number(t.week)}</td>
                        <td className="usage-num" data-label="This month">{number(t.month)}</td>
                        <td className="usage-num" data-label="Phone">{t.n ? percent(t.ph / t.n) : '–'}</td>
                        <td className="usage-num" data-label="Last used">{t.lastDay ? niceDay(t.lastDay) : 'Not yet'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {s.unused.length > 0 && (
                <p className="st-note">Not opened in the last {days} days: {s.unused.join(', ')}.</p>
              )}
            </>
          )}
          <details className="card usage-about">
            <summary>How this is counted</summary>
            <p className="st-note">
              A visit is a tool being opened, or the app coming back to the front, with the same tool not counted again within half an
              hour in the same browser. People are counted per browser, once for the day, week (from Monday) and month, without keeping who:
              someone using a phone and a computer counts twice, and a shared computer counts once per person who signs in on it.
              Visits made while offline, or before the latest version of the hub reached a phone, are not counted, so the figures run a little low.
              Days are New Zealand days.
            </p>
          </details>
        </>
      )}
    </div>
  )
}
