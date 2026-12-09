/* The IMPAX reader's first tab: what the log covers, activity and errors over time, the most frequent errors, quiet
   periods, start / stop lines and programs. Everything clicks through to the lines it is about. */
import { useMemo, useState } from 'react'
import { Switch, Button } from '../../../../shared/ui/index.jsx'
import { fmtTime } from '../lines.js'
import { LEVEL_NAME } from './parse.js'
import { activity, fmtDuration, quietPeriods, stepFor } from './analyse.js'
import { ActivityChart } from './ActivityChart.jsx'

const fmtN = (n) => n.toLocaleString('en-NZ')
const pct = (a, b) => (b ? (a / b) * 100 : 0)
const LETTERS = { ERROR: 'E', WARN: 'W', INFO: 'I', DEBUG: 'D', A: 'A' }
const QUIET = [1, 2, 5, 15, 60]

export function Overview({ s, quietMin, setQuietMin, onLevel, onRange, onKind, onLine, onProgram, toTab }) {
  const { lines, span, kinds, progs, levelCounts, starts } = s
  const [log, setLog] = useState(null) // null: decided below
  const act = useMemo(() => activity(lines, span.from, span.to, stepFor(span.from, span.to, 120)), [lines, span])
  // a burst can flatten everything else: start on the log scale when one step holds 20 times the average
  const burst = useMemo(() => act.bars.reduce((m, b) => Math.max(m, b.lines), 0) > 20 * (lines.length / Math.max(1, act.bars.length)), [act, lines])
  const useLog = log ?? burst
  const quiet = useMemo(() => quietPeriods(lines, quietMin * 60e3), [lines, quietMin])
  const errKinds = kinds.filter(k => k.lvl === 'ERROR' || k.lvl === 'WARN')
  const errors = levelCounts.find(x => x.lvl === 'ERROR')?.count || 0
  const pick = (b) => onRange({ from: b.t, to: b.t + act.step - 1000 })

  return (
    <div className="ix-over">
      <div className="ix-tiles">
        <div className="ix-tile"><span className="ix-tile-n">{fmtN(lines.length)}</span><span className="ix-tile-l">lines</span></div>
        {levelCounts.map(x => (
          <button key={x.lvl} type="button" className={'ix-tile ix-tile-btn ix-tile-' + x.lvl} onClick={() => onLevel(x.lvl)} title={`Read only the ${(LEVEL_NAME[x.lvl] || x.lvl).toLowerCase()} lines`}>
            <span className="ix-tile-n">{fmtN(x.count)}</span>
            <span className="ix-tile-l">{LEVEL_NAME[x.lvl] || x.lvl} ({LETTERS[x.lvl] || x.lvl}) · {pct(x.count, lines.length) < 1 && x.count ? '<1' : Math.round(pct(x.count, lines.length))}%</span>
          </button>
        ))}
        <div className="ix-tile ix-tile-wide">
          <span className="ix-tile-n ix-tile-span">{fmtTime(span.from)} → {fmtTime(span.to)}</span>
          <span className="ix-tile-l">{fmtDuration(span.to - span.from)} of log, as the server’s clock wrote it</span>
        </div>
      </div>
      {levelCounts.some(x => x.lvl === 'A') && <p className="ix-fine">IMPAX marks each line with a letter: E error, I info, D debug, W warning. What “A” stands for isn’t confirmed yet.</p>}

      <section className="ix-card">
        <div className="ix-card-h">
          <h3>Activity</h3>
          <Switch checked={useLog} onChange={setLog} label="Log scale" />
          <span className="lr-muted">{burst ? 'One burst dwarfs the rest, so this starts on a log scale. ' : ''}Click a bar to read that stretch of the log.</span>
        </div>
        <ActivityChart title="All lines" bars={act.bars} step={act.step} value={b => b.lines} log={useLog} onPick={pick} />
        <ActivityChart title="Errors" bars={act.bars} step={act.step} value={b => b.errors} tone="critical" log={useLog} onPick={pick} unit="errors" />
      </section>

      <div className="ix-grid2">
        <section className="ix-card">
          <div className="ix-card-h">
            <h3>Most frequent errors</h3>
            <span className="lr-muted">{fmtN(errors)} error lines, {fmtN(errKinds.length)} kinds</span>
            <span className="lr-spacer" />
            <Button variant="ghost" size="sm" onClick={() => toTab('errors')}>All errors</Button>
          </div>
          {errKinds.length ? (
            <ol className="ix-list">
              {errKinds.slice(0, 8).map(k => (
                <li key={k.id}>
                  <button type="button" className="ix-row" onClick={() => onKind(k)}>
                    <span className="ix-row-n">{fmtN(k.count)}</span>
                    <span className="ix-row-t"><span className="ix-pat">{k.pattern || '(no message)'}</span><span className="lr-muted">{k.prog}{k.src ? ' · ' + k.src : ''} · {fmtTime(k.first).slice(5, 16)} → {fmtTime(k.last).slice(5, 16)}</span></span>
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="lr-muted">No errors in this log.</p>}
        </section>

        <section className="ix-card">
          <div className="ix-card-h">
            <h3>Quiet periods</h3>
            <label className="lr-field">No line for
              <select className="input" value={quietMin} onChange={e => setQuietMin(+e.target.value)}>
                {QUIET.map(m => <option key={m} value={m}>{m} min or more</option>)}
              </select>
            </label>
          </div>
          <p className="ix-fine">IMPAX writes all the time, so a long silence can mean a service stopped or the server was busy or down.</p>
          {quiet.length ? (
            <ol className="ix-list">
              {quiet.slice().sort((a, b) => b.ms - a.ms).slice(0, 12).map(g => (
                <li key={g.after}>
                  <button type="button" className="ix-row" onClick={() => onLine(lines[g.after], { from: g.from - 60e3, to: g.to + 60e3 })}>
                    <span className="ix-row-n">{fmtDuration(g.ms)}</span>
                    <span className="ix-row-t"><span>{fmtTime(g.from)} → {fmtTime(g.to).slice(11)}</span><span className="lr-muted">next line: {lines[g.after].prog}</span></span>
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="lr-muted">None that long.</p>}
          {quiet.length > 12 && <p className="ix-fine">The 12 longest of {fmtN(quiet.length)}. In the timeline, “Marked lines only” shows the line after each one.</p>}
        </section>

        <section className="ix-card">
          <div className="ix-card-h">
            <h3>Start and stop</h3>
            <span className="lr-muted">{fmtN(starts.length)} lines</span>
          </div>
          <p className="ix-fine">Info, warning, error and A lines that say something started, stopped, restarted, initialised, terminated or exited. Debug lines are left out: they say it thousands of times.</p>
          {starts.length ? (
            <ol className="ix-list">
              {starts.slice(0, 40).map(i => { const l = lines[i]; return (
                <li key={i}>
                  <button type="button" className="ix-row" onClick={() => onLine(l)}>
                    <span className="ix-row-n ix-row-time">{fmtTime(l.t).slice(5)}</span>
                    <span className="ix-row-t"><span className="ix-pat">{l.msg.split('\n')[0].slice(0, 200)}</span><span className="lr-muted">{l.prog}{l.src ? ' · ' + l.src : ''}</span></span>
                  </button>
                </li>
              ) })}
            </ol>
          ) : <p className="lr-muted">None found.</p>}
          {starts.length > 40 && <p className="ix-fine">The first 40. In the timeline, “Marked lines only” shows them all.</p>}
        </section>

        <section className="ix-card">
          <div className="ix-card-h"><h3>Programs</h3><span className="lr-muted">{progs.length}</span></div>
          <table className="lr-table ix-table ix-progs">
            <thead><tr><th>Program</th><th className="ix-num">Lines</th><th className="ix-num">Errors</th></tr></thead>
            <tbody>
              {progs.map(p => (
                <tr key={p.name} tabIndex={0} onClick={() => onProgram(p.name)} onKeyDown={e => { if (e.key === 'Enter') onProgram(p.name) }} title="Read this program’s lines">
                  <td>{p.name}</td><td className="ix-num">{fmtN(p.lines)}</td><td className={'ix-num' + (p.errors ? ' ix-err' : '')}>{fmtN(p.errors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
