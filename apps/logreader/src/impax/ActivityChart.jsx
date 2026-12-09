/* A small bar chart of one count per time step (the IMPAX overview has two: all lines, and errors, each on its own
   scale rather than one chart with two axes). Hover a bar for its numbers; click it to read those lines. */
import { useLayoutEffect, useRef, useState } from 'react'
import { fmtTime } from '../lines.js'

const H = 96 // plot height in px
const fmtN = (n) => n.toLocaleString('en-NZ')
const short = (t) => fmtTime(t).slice(5, 16) // "12-08 10:15"

/** A bar with a 4px rounded top, anchored to the baseline. */
function bar(x, w, h, base) {
  if (h <= 0) return ''
  const r = Math.min(4, w / 2, h)
  return `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + w - r}Q${x + w},${base - h} ${x + w},${base - h + r}V${base}Z`
}

export function ActivityChart({ title, bars, step, value, tone = 'brand', log = false, onPick, unit = 'lines' }) {
  const box = useRef(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState(-1)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(Math.max(200, el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  let max = 0, total = 0
  for (const b of bars) { const v = value(b); total += v; if (v > max) max = v }
  const scale = (v) => !max || v <= 0 ? 0 : log ? Math.max(2, (Math.log10(v + 1) / Math.log10(max + 1)) * H) : Math.max(v ? 2 : 0, (v / max) * H)
  const n = bars.length
  const slot = width / n
  const gap = slot >= 6 ? 2 : slot >= 3 ? 1 : 0
  const w = Math.max(1, slot - gap)
  const top = 14, base = top + H
  const hb = hover >= 0 ? bars[hover] : null
  const label = `${title}: ${fmtN(total)} in all, at most ${fmtN(max)} in one ${Math.round(step / 60e3)}-minute step${log ? ' (log scale)' : ''}.`

  return (
    <figure className="ix-chart">
      <figcaption className="ix-chart-h"><b>{title}</b> <span className="lr-muted">{fmtN(total)} · per {step >= 864e5 ? `${step / 864e5} d` : step >= 36e5 ? `${step / 36e5} h` : `${step / 60e3} min`}{log ? ' · log scale' : ''}</span></figcaption>
      <div className="ix-chart-plot" ref={box} onMouseLeave={() => setHover(-1)}>
        <svg width={width} height={base + 18} role="img" aria-label={label}>
          <line x1="0" x2={width} y1={top} y2={top} className="ix-grid" />
          <text x="2" y={top - 3} className="ix-axis">{fmtN(max)}</text>
          {bars.map((b, i) => {
            const v = value(b)
            const h = scale(v)
            return <path key={i} d={bar(i * slot + gap / 2, w, h, base)} className={'ix-bar ix-bar-' + tone + (hover === i ? ' on' : '')} />
          })}
          <line x1="0" x2={width} y1={base} y2={base} className="ix-base" />
          {n > 0 && <text x="0" y={base + 14} className="ix-axis">{short(bars[0].t)}</text>}
          {n > 2 && <text x={width / 2} y={base + 14} className="ix-axis" textAnchor="middle">{short(bars[Math.floor(n / 2)].t)}</text>}
          {n > 1 && <text x={width} y={base + 14} className="ix-axis" textAnchor="end">{short(bars[n - 1].t + step)}</text>}
          {/* hit targets: the whole column, bigger than the bar */}
          {bars.map((b, i) => (
            <rect key={'h' + i} x={i * slot} y={0} width={slot} height={base} className="ix-hit"
              onMouseEnter={() => setHover(i)} onClick={() => onPick && onPick(b)}>
              <title>{`${fmtTime(b.t).slice(0, 16)} to ${fmtTime(b.t + step).slice(11, 16)}: ${fmtN(value(b))} ${unit}`}</title>
            </rect>
          ))}
        </svg>
        {hb && (
          <div className="ix-tip" style={{ left: Math.min(Math.max(0, hover * slot + slot / 2 - 90), width - 180) }} aria-hidden>
            <b>{fmtTime(hb.t).slice(0, 16)} – {fmtTime(hb.t + step).slice(11, 16)}</b>
            <span>{fmtN(hb.lines)} lines · {fmtN(hb.errors)} errors</span>
            <span className="lr-muted">Click to read them</span>
          </div>
        )}
      </div>
    </figure>
  )
}
