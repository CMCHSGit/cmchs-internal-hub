// Website stats (Enquiries > Website stats): visits to the public CHS website, counted by the
// website's own tracker (webstats.js). Counts only: nothing about any visitor is kept.
import { useEffect, useState } from 'react'
import { DEVICE_LABELS, EVENT_LABELS, RANGES, donutSegments, duration, loadStats, percent, sectionLabel, summarise } from './webstats.js'

const number = n => Number(n).toLocaleString('en-NZ')
const average = n => (n === null ? '–' : n.toFixed(1))
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** '2026-12-10' as '10-Dec-2026' (dd-mmm-yyyy), or '10-Dec' when short. */
const niceDay = (day, short = false) => {
  const [y, m, d] = day.split('-')
  return `${Number(d)}-${MONTHS[Number(m) - 1]}${short ? '' : `-${y}`}`
}

// The pie's ring: radius and thickness in the 160 x 160 drawing, and its length round.
const RING = 56
const RING_LENGTH = 2 * Math.PI * RING
const sliceClass = slot => `ws-c${slot < 0 ? 'x' : slot}`

function Kpi({ label, value, hint, hero }) {
  return (
    <div className={`card ws-kpi${hero ? ' ws-kpi-hero' : ''}`}>
      <span className="chs-overline">{label}</span>
      <span className="ws-kpi-value">{value}</span>
      {hint && <span className="caption">{hint}</span>}
    </div>
  )
}

/** A list of the biggest few: the name, its figure and share, and a thin bar against the biggest of them. */
function Meters({ title, note, rows, whole, name = k => k, extra, extraTitle, empty = 'Nothing counted yet.' }) {
  const max = Math.max(1, ...rows.map(r => r.n))
  return (
    <div className="card ws-card">
      <div className="ws-card-head">
        <span className="chs-overline">{title}</span>
        {note && <span className="caption">{note}</span>}
      </div>
      {rows.length ? (
        <ul className="ws-meters">
          {rows.map(r => (
            <li key={r.key} className="ws-meter">
              <span className="ws-meter-name" title={r.key}>{name(r.key, r)}</span>
              <span className="ws-meter-fig">
                <b>{number(r.n)}</b>
                {whole > 0 && <i>{percent(r.n, whole)}</i>}
                {extra && <i title={extraTitle}>{extra(r)}</i>}
              </span>
              <span className="ws-meter-track" aria-hidden="true"><span className="ws-meter-fill" style={{ width: `${(r.n / max) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      ) : <span className="caption">{empty}</span>}
    </div>
  )
}

/** Page views by product area as a ring. The legend beside it gives every figure, so nothing depends on colour or hover. */
function Pie({ products }) {
  const [on, setOn] = useState(null)
  const segs = donutSegments(products.slices, RING_LENGTH)
  const active = segs.find(s => s.key === on)
  const describe = s => `${sectionLabel(s.key)}${s.parts ? ` (${s.parts.map(sectionLabel).join(', ')})` : ''}: ${number(s.n)} views, ${percent(s.n, products.total)}`
  return (
    <div className="card ws-card">
      <div className="ws-card-head">
        <span className="chs-overline">Product interest by area</span>
        <span className="caption">page views on product pages</span>
      </div>
      {!segs.length ? <span className="caption">No product pages viewed in this period yet.</span> : (
        <div className="ws-pie" onMouseLeave={() => setOn(null)}>
          <div className="ws-donut">
            <svg viewBox="0 0 160 160" role="img" aria-label="Page views by product area, as shares of all product page views. The same figures are listed below.">
              <g transform="rotate(-90 80 80)" fill="none" strokeWidth="22">
                {segs.map(s => (
                  <circle key={s.key} cx="80" cy="80" r={RING} className={`ws-slice ${sliceClass(s.slot)}${on && on !== s.key ? ' dim' : ''}`}
                    strokeDasharray={`${s.len} ${RING_LENGTH - s.len}`} strokeDashoffset={s.offset} onMouseEnter={() => setOn(s.key)}>
                    <title>{describe(s)}</title>
                  </circle>
                ))}
              </g>
            </svg>
            <div className="ws-donut-centre" aria-hidden="true">
              <b>{number(active ? active.n : products.total)}</b>
              <span>{active ? sectionLabel(active.key) : 'product views'}</span>
            </div>
          </div>
          <ul className="ws-legend">
            {segs.map(s => (
              <li key={s.key} className={`ws-legend-row${on === s.key ? ' on' : ''}`} tabIndex={0}
                onMouseEnter={() => setOn(s.key)} onFocus={() => setOn(s.key)} onBlur={() => setOn(null)} title={describe(s)}>
                <span className={`ws-swatch ${sliceClass(s.slot)}`} aria-hidden="true" />
                <span className="ws-legend-name">
                  {sectionLabel(s.key)}
                  {s.parts && <small>{s.parts.map(sectionLabel).join(', ')}</small>}
                </span>
                <span className="ws-meter-fig"><b>{number(s.n)}</b><i>{percent(s.n, products.total)}</i></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Page views per day as thin columns on a hairline grid, with the busiest day marked and a table of the same figures. */
function Daily({ daily, days }) {
  const peak = Math.max(1, ...daily.map(d => d.views))
  const busiest = daily.find(d => d.views === peak)
  const half = Math.round(peak / 2)
  return (
    <div className="card ws-card">
      <div className="ws-card-head">
        <span className="chs-overline">Page views per day</span>
        <span className="caption">busiest: {number(peak)} on {niceDay(busiest.day)}</span>
      </div>
      <div className="ws-plot">
        <div className="ws-yaxis" aria-hidden="true"><span>{number(peak)}</span><span>{number(half)}</span><span>0</span></div>
        <div className="ws-bars" role="img" aria-label={`Page views per day over the last ${days} days. The same figures are in the table below.`}>
          {daily.map(d => (
            <span key={d.day} className="ws-col" title={`${niceDay(d.day)}: ${number(d.views)} views, ${number(d.sessions)} visits`}>
              <span className="ws-bar" style={{ height: `${Math.max(d.views ? 2 : 0, (d.views / peak) * 100)}%` }} />
            </span>
          ))}
        </div>
      </div>
      <span className="caption ws-axis"><span>{niceDay(daily[0].day, true)}</span><span>{niceDay(daily[daily.length - 1].day, true)}</span></span>
      <details className="ws-tableview">
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th>Day</th><th>Page views</th><th>Visits</th></tr></thead>
          <tbody>
            {[...daily].reverse().map(d => <tr key={d.day}><td>{niceDay(d.day)}</td><td>{number(d.views)}</td><td>{number(d.sessions)}</td></tr>)}
          </tbody>
        </table>
      </details>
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
  const visitorDays = s ? s.totals.newVisitors + s.totals.returning : 0

  return (
    <div className="stack-16 ws-root">
      <div className="ws-head">
        <span className="body-sm ws-sub">Visits to the public website. Counts only: nothing about any visitor is kept.</span>
        <div className="ws-seg" role="group" aria-label="Period">
          {RANGES.map(r => (
            <button key={r.days} type="button" aria-pressed={days === r.days} onClick={() => setDays(r.days)}>Last {r.label}</button>
          ))}
        </div>
      </div>
      {error && <div className="alert">{error}</div>}
      {!s && <span className="caption">Loading…</span>}
      {s && !error && !s.totals.views && <div className="card pp-empty">Nothing counted in this period yet. Counts appear once the website’s tracker is switched on.</div>}
      {s && s.totals.views > 0 && (
        <>
          <div className="ws-kpis ws-kpis-hero">
            <Kpi hero label="Page views" value={number(s.totals.views)} hint={`${average(s.perVisit)} pages per visit`} />
            <Kpi hero label="Visits" value={number(s.totals.sessions)} hint="a visit is one sitting on the site" />
            <Kpi hero label="Unique visitors this week" value={number(s.unique.week)} hint={`today ${number(s.unique.today)} · this month ${number(s.unique.month)}`} />
            <Kpi hero label="Enquiries sent" value={number(s.totals.formSent)} hint={s.conversion === null ? '' : `${(s.conversion * 100).toFixed(1)}% of visits`} />
          </div>
          <div className="ws-kpis ws-kpis-small" aria-label="Averages and taps">
            <Kpi label="Daily visitors" value={number(visitorDays)} hint={`${number(s.totals.newVisitors)} new, ${number(s.totals.returning)} returning; a person counts once a day`} />
            <Kpi label="Pages per visitor" value={average(s.perVisitor)} hint="page views ÷ daily visitors" />
            <Kpi label="Time on a page" value={duration(s.timePerPage)} hint="average on screen, up to 5 minutes" />
            <Kpi label="Phone taps" value={number(s.totals.phone)} />
          </div>
          <div className="ws-split">
            <Daily daily={s.daily} days={days} />
            <Pie products={s.products} />
          </div>
          <div className="ws-grid">
            <Meters title="Top pages" note="views, share of all views, average time on the page" rows={s.pages} whole={s.totals.views}
              name={(k, r) => r.label} extra={r => duration(r.avgSec)} extraTitle="Average time on the page" />
            <Meters title="Views by section" note="every part of the site, products and others" rows={s.sections} whole={s.totals.views} name={sectionLabel} />
            <Meters title="Where visits came from" rows={s.refs} whole={s.totals.sessions} name={k => (k === 'direct' ? 'Direct (typed, bookmark or an app)' : k)} />
            <Meters title="Devices" note="by the width of the browser window" rows={s.devices} whole={s.totals.sessions} name={k => DEVICE_LABELS[k] || k} />
            <Meters title="Clicks" rows={s.events} whole={0} name={k => EVENT_LABELS[k] || k} empty="No clicks counted yet." />
            <Meters title="What was clicked" rows={s.labels} whole={0} empty="Nothing yet." />
          </div>
          <details className="card ws-about">
            <summary>About these numbers</summary>
            <p className="body-sm">
              The website counts itself with its own small tracker. No name, email or IP address is kept. A random code in the browser only tells us whether someone is new or returning.
              Visitors who have Do Not Track switched on, and search-engine bots, aren’t counted. The figures are indicative, not audited.
            </p>
            <p className="body-sm">
              To keep your own browser out of the numbers, add <code>?chs_ignore=1</code> to any page address of the website once (<code>?chs_ignore=0</code> turns counting back on).
            </p>
          </details>
        </>
      )}
    </div>
  )
}
