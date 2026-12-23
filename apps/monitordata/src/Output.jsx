/* The buttons every tab shares for getting things out, as Mindray has them under each tab: Print (straight to the
   browser's print dialog), Print preview (the page as it will print, with the tab's print setup), and Save as (CSV,
   Excel or a web page). The pages themselves are built in printdoc.js. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, Eye, Printer, ZoomIn, ZoomOut } from 'lucide-react'
import { Button, Dialog } from '../../../shared/ui/index.jsx'
import { download } from './format.js'
import { outName, printHtml, SAVE_FORMATS } from './printdoc.js'

/** A tab's print setup and whether its preview is open. */
export function usePrint(defaults) {
  const [opts, setOpts] = useState(defaults)
  const [preview, setPreview] = useState(false)
  return { opts, setOpts, preview, open: () => setPreview(true), close: () => setPreview(false) }
}

export function PrintButtons({ onPrint, onPreview, disabled, label = 'Print' }) {
  return (
    <span className="md-btns">
      <Button variant="ghost" size="sm" iconLeft={<Printer size={15} />} onClick={onPrint} disabled={disabled}>{label}</Button>
      <Button variant="ghost" size="sm" iconLeft={<Eye size={15} />} onClick={onPreview} disabled={disabled}>Print preview</Button>
    </span>
  )
}

/** A button with a short list under it. `items`: [[key, label]]. */
export function MenuButton({ label, icon, items, onPick, disabled, variant = 'secondary' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <span className="md-menu" ref={ref}>
      <Button variant={variant} size="sm" iconLeft={icon} onClick={() => setOpen(o => !o)} disabled={disabled} aria-haspopup="menu" aria-expanded={open}>
        {label} <ChevronDown size={14} aria-hidden />
      </Button>
      {open && (
        <span className="md-menu-list" role="menu">
          {items.map(([k, l]) => <button key={k} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(k) }}>{l}</button>)}
        </span>
      )}
    </span>
  )
}

/** Save as CSV, Excel or a web page. */
export function SaveAsMenu({ onSave, disabled, label = 'Save as' }) {
  return <MenuButton label={label} icon={<Download size={15} />} items={SAVE_FORMATS} onPick={onSave} disabled={disabled} />
}

/**
 * The print preview: the tab's print setup at the top (`options`: [{ key, label, choices: [[value, label]] }]),
 * the page below at the zoom chosen, and Print / Save as web page. `build(opts)` gives the page's HTML.
 */
export function PrintPreview({ title, build, options = [], value, onChange, onClose, who, landscape = false }) {
  const html = useMemo(() => build(value), [build, value])
  const [zoom, setZoom] = useState(landscape ? 0.75 : 0.9)
  const [height, setHeight] = useState(1123)
  const frame = useRef(null)
  const pageW = landscape ? 1123 : 794 // A4 at 96 dots an inch
  const fit = () => { try { setHeight(Math.max(400, frame.current.contentDocument.documentElement.scrollHeight + 8)) } catch { /* same page, always readable */ } }
  return (
    <Dialog title={`Print preview: ${title}`} onClose={onClose} width={1180} className="md-pv">
      <div className="md-pv-bar">
        {options.map(o => (
          <label key={o.key} className="md-field">{o.label}
            <select value={value[o.key]} onChange={e => onChange({ ...value, [o.key]: e.target.value })}>
              {o.choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ))}
        <span className="md-spacer" />
        <span className="md-btns">
          <Button variant="ghost" size="sm" onClick={() => setZoom(z => Math.max(0.4, +(z - 0.1).toFixed(2)))} aria-label="Zoom out"><ZoomOut size={16} /></Button>
          <span className="md-pv-zoom">{Math.round(zoom * 100)}%</span>
          <Button variant="ghost" size="sm" onClick={() => setZoom(z => Math.min(2, +(z + 0.1).toFixed(2)))} aria-label="Zoom in"><ZoomIn size={16} /></Button>
        </span>
        <Button variant="secondary" size="sm" iconLeft={<Download size={15} />} onClick={() => download(outName(who, title, 'html'), html, 'text/html', false)}>Save as web page</Button>
        <Button size="sm" iconLeft={<Printer size={15} />} onClick={() => printHtml(html)}>Print</Button>
      </div>
      <p className="md-fine md-pv-note">The print dialog that opens next shows the exact pages and lets you choose the printer and number of copies.</p>
      <div className="md-pv-stage">
        <div style={{ width: pageW * zoom, height: height * zoom }}>
          <iframe ref={frame} sandbox="allow-same-origin" title={`Preview of ${title}`} srcDoc={html} onLoad={fit} style={{ width: pageW, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }} />
        </div>
      </div>
    </Dialog>
  )
}
