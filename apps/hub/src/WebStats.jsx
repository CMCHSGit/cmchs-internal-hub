// Website stats (Enquiries > Website stats): visits to the public CHS website, counted by the
// website's own tracker (webstats.js). Counts only: nothing about any visitor is kept.
import { useEffect, useState } from 'react'
import { DEVICE_LABELS, EVENT_LABELS, RANGES, duration, loadStats, percent, sectionLabel, summarise } from './webstats.js'

const number = n => Number(n).toLocaleString('en-NZ')
const average = n => (n === null ? '–' : n.toFixed(1))

function Kpi({ label, value, hint }) {
  return (
    <div className="card ws-kpi">
      <span className="chs-overline">{label}</span>
      <span className="ws-kpi-value">{value}</span>
      {hint && <span className="caption">{hint}</span>}
    </div>
  )
}

/** A short table of the biggest few: name, count and share of the whole. */
function Table({ title, rows, whole, name = k => k, extra, empty = 'Nothing counted yet.' }) {
  return (
    <div className="card ws-table">
      <span className="chs-overline">{title}</span>
      {rows.length ? (
        <table>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td className="ws-key" title={r.key}>{name(r.key, r)}</td>
                <td className="ws-n">{number(r.n)}</td>
                {whole > 0 && <td className="ws-share">{percent(r.n, whole)}</td>}
                {extra && <td className="ws-share ws-extra">{extra(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <span className="caption">{empty}</span>}
    </div>
  )
}

export default function WebStats() {
  const [days, setDays] = useState(30)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    setRows(null); setError('')
    loadStats(days).then(r => { if (alive) setRows(r) }).catch(e => {
      console.error(e)
      if (!alive) return
      setError(e?.code === 'permission-denied' ? 'The statistics can’t be read yet: the Firestore rules for them haven’t been published.' : 'Couldn’t load the statistics. Refresh to try again.')
      setRows([])
    })
    return () => { alive = false }
  }, [days])

  const s = rows ? summarise(rows, days) : null
  const peak = s ? Math.max(1, ...s.daily.map(d => d.views)) : 1
  const visitorDays = s ? s.totals.newVisitors + s.totals.returning : 0

  return (
    <div className="stack-16">
      <div className="card mg-note">
        <span className="body-sm">
          Visits to the public website, counted by its own small tracker. Nothing about any visitor is kept: no name, email or IP address.
          A random code in the browser only tells us whether someone is new or returning. Visitors who have Do Not Track switched on, and search-engine bots, aren’t counted.
          To keep your own browser out of the numbers, add <code>?chs_ignore=1</code> to any page address of the website once (<code>?chs_ignore=0</code> turns counting back on).
        </span>
      </div>
      <div className="mg-actions" role="group" aria-label="Period">
        {RANGES.map(r => (
          <button key={r.days} className={`btn ${days === r.days ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>Last {r.label}</button>
        ))}
      </div>
      {error && <div className="alert">{error}</div>}
      {!s && <span className="caption">Loading…</span>}
      {s && !error && !s.totals.views && <div className="card pp-empty">Nothing counted in this period yet. Counts appear once the website’s tracker is switched on.</div>}
      {s && s.totals.views > 0 && (
        <>
          <div className="ws-kpis">
            <Kpi label="Page views" value={number(s.totals.views)} />
            <Kpi label="Visits" value={number(s.totals.sessions)} hint="a visit is one sitting on the site" />
            <Kpi label="Daily visitors" value={number(visitorDays)} hint={`${number(s.totals.newVisitors)} new, ${number(s.totals.returning)} returning; each person counted once a day, added up over the period`} />
            <Kpi label="Enquiries sent" value={number(s.totals.formSent)} hint={s.conversion === null ? '' : `${(s.conversion * 100).toFixed(1)}% of visits`} />
            <Kpi label="Phone taps" value={number(s.totals.phone)} />
          </div>
          <div className="ws-kpis" aria-label="Unique visitors and averages">
            <Kpi label="Unique visitors today" value={number(s.unique.today)} />
            <Kpi label="Unique visitors this week" value={number(s.unique.week)} hint="since Monday; each browser counted once" />
            <Kpi label="Unique visitors this month" value={number(s.unique.month)} hint="since the 1st; each browser counted once" />
            <Kpi label="Pages per visit" value={average(s.perVisit)} hint="page views ÷ visits" />
            <Kpi label="Pages per visitor" value={average(s.perVisitor)} hint="page views ÷ daily visitors" />
            <Kpi label="Time on a page" value={duration(s.timePerPage)} hint="average with the page on screen, up to 5 minutes" />
          </div>
          <div className="card">
            <span className="chs-overline">Page views per day</span>
            <div className="ws-bars" role="img" aria-label={`Page views per day over the last ${days} days`}>
              {s.daily.map(d => (
                <span key={d.day} className="ws-bar" title={`${d.day}: ${d.views} views, ${d.sessions} visits`} style={{ height: `${Math.max(2, (d.views / peak) * 100)}%` }} />
              ))}
            </div>
            <span className="caption ws-axis"><span>{s.daily[0].day}</span><span>{s.daily[s.daily.length - 1].day}</span></span>
          </div>
          <div className="ws-grid">
            <Table title="Views by area of the site" rows={s.sections} whole={s.totals.views} name={sectionLabel} />
            <Table title="Top pages: views, share, average time" rows={s.pages} whole={s.totals.views} name={(k, r) => r.label} extra={r => duration(r.avgSec)} />
            <Table title="Where visits came from" rows={s.refs} whole={s.totals.sessions} name={k => (k === 'direct' ? 'Direct (typed, bookmark or an app)' : k)} />
            <Table title="Devices" rows={s.devices} whole={s.totals.sessions} name={k => DEVICE_LABELS[k] || k} />
            <Table title="Clicks" rows={s.events} whole={0} name={k => EVENT_LABELS[k] || k} empty="No clicks counted yet." />
            <Table title="What was clicked" rows={s.labels} whole={0} empty="Nothing yet." />
          </div>
        </>
      )}
    </div>
  )
}
