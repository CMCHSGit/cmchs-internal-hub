/* Print, print preview and "Save as": every tab builds one self-contained HTML page of what it prints (tables,
   charts as SVG, the patient's name, the hospital and office names from Setup in the footer, as Mindray prints
   them). The same page is printed (from a hidden frame), shown in the preview, or saved as an .html file. Tables can
   also be saved as CSV or Excel. All of it happens in this browser: nothing is sent anywhere. */
import { csv, download } from './format.js'
import { xlsx } from './xlsx.js'
import { wavePath } from './waveclip.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
// Inside a CSS string, itself inside <style>: a < is written as CSS's own escape, so a name can't end the <style>.
export const cssText = (s) => String(s ?? '').replace(/[\\"]/g, '\\$&').replace(/</g, '\\3c ').replace(/[\r\n\f]+/g, ' ')

/** The PC's own time now, dd-Mmm-yyyy hh:mm (when something was printed; not the monitor's clock). */
export function nowText(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getDate())}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const STYLE = `
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;padding:18px 22px;font:10pt/1.35 "Segoe UI",Arial,sans-serif;color:#111;background:#fff}
@media print{body{padding:0}}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:18px;border-bottom:2px solid #444;padding-bottom:6px;margin-bottom:10px}
h1{margin:0;font-size:15pt}
h2{margin:14px 0 6px;font-size:11.5pt}
.who{margin:0;font-size:11pt;font-weight:600;text-align:right}
.sub{margin:2px 0 0;color:#444;text-align:right}
p{margin:4px 0}
.fine{color:#555;font-size:8.5pt}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #999;padding:3px 6px;text-align:left;vertical-align:top}
th{background:#eee}
thead{display:table-header-group}
tr{break-inside:avoid}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.alarm{color:#b00020;font-weight:700}
.lv-HIGH{background:#d0021b;color:#fff;font-weight:700}
.lv-MED{background:#ffe14d}
.lv-LOW{background:#bfe8ff}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}
dt{color:#444}dd{margin:0;font-weight:600;white-space:pre-wrap}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.chart{break-inside:avoid;margin:0 0 4px}
.chart svg{display:block;width:100%;height:auto}
.snap{display:grid;grid-template-columns:repeat(4,1fr);gap:3px 12px;margin-top:8px;font-variant-numeric:tabular-nums}
.end{margin-top:14px;padding-top:6px;border-top:1px solid #bbb;display:flex;justify-content:space-between;color:#555;font-size:8.5pt}
.pb{break-before:page}
`

/**
 * One printable page. `title`: what it is ("Trend table"); `who`: the patient; `sub`: the period or detail line;
 * `body`: HTML (escape any text with esc()); `setup`: for the hospital and office names; `landscape` for wide charts.
 */
export function printDoc({ title, who, sub = '', body, setup = {}, landscape = false }) {
  const names = [setup.hospital, setup.office].filter(Boolean).join(' · ')
  const printed = `Printed ${nowText()} from uMEC12 Patient Data. Times are the monitor's clock.`
  return `<!doctype html><html lang="en-NZ"><head><meta charset="utf-8"><title>${esc(`${who} - ${title}`)}</title><style>${STYLE}
@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:12mm 11mm 14mm;
@bottom-left{content:"${cssText(who + ' · ' + title)}";font:8pt sans-serif;color:#555}
@bottom-right{content:"${cssText(names ? names + ' · ' : '')}Page " counter(page) " of " counter(pages);font:8pt sans-serif;color:#555}}
</style></head><body>
<header><h1>${esc(title)}</h1><div><p class="who">${esc(who)}</p>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div></header>
${body}
<div class="end"><span>${esc(printed)}</span><span>${esc(names)}</span></div>
</body></html>`
}

/** An HTML table. `cell(r, c)` may return { text, cls } to colour a cell; `num` right-aligns every column but the first. */
export function htmlTable(head, rows, { num = false, cell } = {}) {
  const cls = (c, extra) => [num && c > 0 ? 'n' : '', extra || ''].filter(Boolean).join(' ')
  return `<table><thead><tr>${head.map((h, c) => `<th class="${cls(c)}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, ri) => `<tr>${r.map((v, c) => {
    const x = cell ? cell(ri, c, v) : null
    return `<td class="${cls(c, x?.cls)}">${esc(x?.text ?? v)}</td>`
  }).join('')}</tr>`).join('')}</tbody></table>`
}

/** Prints a page from a hidden frame (the browser's own print dialog, with its printer, copies and page choices). */
export function printHtml(html) {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.setAttribute('sandbox', 'allow-same-origin allow-modals') // no scripts run in it; allow-modals is the print dialog
  f.style.cssText = 'position:fixed;left:-12000px;top:0;width:1100px;height:1400px;border:0'
  const done = () => setTimeout(() => f.remove(), 1000)
  f.onload = () => {
    const w = f.contentWindow
    w.addEventListener('afterprint', done)
    setTimeout(() => { try { w.focus(); w.print() } catch { done() } }, 50)
    setTimeout(() => f.isConnected && f.remove(), 10 * 60e3) // in case the browser never says it has finished
  }
  f.srcdoc = html
  document.body.appendChild(f)
}

/** A file name without characters Windows refuses: "<patient> - <what>.<ext>". */
export const outName = (who, what, ext) => `${(who || 'Monitor export').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${String(what).replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${ext}`

export const SAVE_FORMATS = [['csv', 'CSV (.csv)'], ['xlsx', 'Excel (.xlsx)'], ['html', 'Web page (.html)']]

/**
 * Saves a table as CSV, Excel or a web page. `rows` includes the heading row first. `html()` builds the web page
 * (usually the printDoc of the same table).
 */
export function saveTable(format, { who, what, rows, html }) {
  if (format === 'csv') return download(outName(who, what, 'csv'), csv(rows))
  if (format === 'xlsx') return downloadBytes(outName(who, what, 'xlsx'), xlsx(rows, what), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  return download(outName(who, what, 'html'), html(), 'text/html', false)
}

/** Hands the person a file of bytes they asked for. */
export function downloadBytes(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/* Charts for printing: plain SVG with fixed colours, drawn from the data (not copied from the screen). */
export const PRINT_COLOURS = { ecg: '#1d8a35', st: '#0f766e', resp: '#a17800', spo2: '#0277b6', nibp: '#554596', temp: '#c2410c', co2: '#be185d', other: '#6b6e72' }

/** One chart strip: `pts` [[t, v]] (NaN breaks the line), x from `from` to `to`; label and unit on the left; y range auto. */
export function stripSvg({ pts, from, to, label, unit, colour, width = 1000, height = 90, marks = [], dots = [], fmtTick }) {
  const left = 120, plotW = width - left - 8
  let mn = Infinity, mx = -Infinity
  for (const [, v] of pts) if (Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v }
  for (const d of dots) for (const v of d.vs) if (Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v }
  if (mn === Infinity) { mn = 0; mx = 1 }
  if (mx - mn < 1e-9) { mn -= 1; mx += 1 }
  const pad = (mx - mn) * 0.1; mn -= pad; mx += pad
  const X = (t) => left + ((t - from) / (to - from || 1)) * plotW
  const Y = (v) => height - 6 - ((v - mn) / (mx - mn)) * (height - 12)
  let d = '', pen = false
  const per = pts.length / plotW
  if (per <= 2) for (const [t, v] of pts) { if (!Number.isFinite(v)) { pen = false; continue } d += `${pen ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`; pen = true }
  else { // min/max per pixel column keeps the file small
    let col = null, lo = 0, hi = 0
    const flush = () => { if (col === null) return; d += `${pen ? 'L' : 'M'}${col},${Y(hi).toFixed(1)}L${col},${Y(lo).toFixed(1)}`; pen = true }
    for (const [t, v] of pts) {
      if (!Number.isFinite(v)) { flush(); col = null; pen = false; continue }
      const c = Math.round(X(t))
      if (c !== col) { flush(); col = c; lo = hi = v } else { if (v < lo) lo = v; if (v > hi) hi = v }
    }
    flush()
  }
  const mid = (mn + mx) / 2
  const ticks = [mn + pad, mid, mx - pad].map(v => `<text x="${left - 6}" y="${Y(v) + 3}" font-size="9" text-anchor="end" fill="#555">${esc(fmtTick ? fmtTick(v) : +v.toFixed(1))}</text><line x1="${left}" x2="${width - 8}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ddd"/>`).join('')
  const m = marks.map(t => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${height}" stroke="#b00020" stroke-opacity=".45" stroke-dasharray="3 2"/>`).join('')
  const dt = dots.map(o => `<g stroke="${colour}" fill="${colour}">${o.vs[0] != null && o.vs[1] != null ? `<line x1="${X(o.t)}" x2="${X(o.t)}" y1="${Y(o.vs[0])}" y2="${Y(o.vs[1])}" stroke-width="2"/>` : ''}${o.vs.filter(v => v != null).map(v => `<circle cx="${X(o.t)}" cy="${Y(v)}" r="2.5"/>`).join('')}</g>`).join('')
  return `<div class="chart"><svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><rect x="${left}" y="0" width="${plotW}" height="${height}" fill="none" stroke="#bbb"/>${ticks}${m}<text x="4" y="16" font-size="12" font-weight="700" fill="${colour}">${esc(label)}</text><text x="4" y="30" font-size="10" fill="#555">${esc(unit || '')}</text><path d="${d}" fill="none" stroke="${colour}" stroke-width="1.3" stroke-linejoin="round"/>${dt}</svg></div>`
}

/** A time axis under the strips: `ticks` [[t, text]]. */
export function axisSvg({ from, to, ticks, width = 1000 }) {
  const left = 120, plotW = width - left - 8
  const X = (t) => left + ((t - from) / (to - from || 1)) * plotW
  return `<div class="chart"><svg viewBox="0 0 ${width} 30" xmlns="http://www.w3.org/2000/svg">${ticks.map(([t, s]) => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="5" stroke="#888"/><text x="${X(t)}" y="17" font-size="9" text-anchor="middle" fill="#333">${esc(s)}</text>`).join('')}</svg></div>`
}

/** A waveform clip for printing: samples at `rate` a second, starting `start` s from the event. */
export function waveSvg({ label, rate, samples, start, colour, width = 1000, height = 110, grid = true, w0 = null, w1 = null }) {
  const n = samples.length
  if (!n) return ''
  // the time across the strip: the window asked for (so channels line up), else the channel's own samples
  const t0 = w0 ?? start, t1 = w1 ?? start + n / rate
  let mn = Infinity, mx = -Infinity
  for (const v of samples) { if (v < mn) mn = v; if (v > mx) mx = v }
  if (mx - mn < 1) { mn -= 1; mx += 1 }
  const X = (s) => ((s - t0) / (t1 - t0)) * width
  const Y = (v) => height - 14 - ((v - mn) / (mx - mn)) * (height - 24)
  const d = wavePath({ rate, samples, start }, t0, t1, width, Y)
  const secs = []
  for (let s = Math.ceil(t0); s <= t1; s++) secs.push(s)
  return `<div class="chart"><svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height - 10}" fill="#fafafa" stroke="#ccc"/>${grid ? secs.map(s => `<line x1="${X(s)}" x2="${X(s)}" y1="0" y2="${height - 10}" stroke="#e3e3e3"/>`).join('') : ''}<line x1="${X(0)}" x2="${X(0)}" y1="0" y2="${height - 10}" stroke="#b00020" stroke-dasharray="4 3"/>${secs.map(s => { const x = X(s), a = x < 10 ? 'start' : x > width - 10 ? 'end' : 'middle'; return `<text x="${a === 'start' ? 1 : a === 'end' ? width - 1 : x}" y="${height - 1}" font-size="9" text-anchor="${a}" fill="#555">${s > 0 ? '+' : ''}${s}s</text>` }).join('')}<text x="6" y="14" font-size="11" font-weight="700" fill="${colour}">${esc(label)}</text><path d="${d}" fill="none" stroke="${colour}" stroke-width="1.1"/></svg></div>`
}
