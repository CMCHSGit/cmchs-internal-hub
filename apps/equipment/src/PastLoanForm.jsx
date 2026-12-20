/* A returned loan's form, as it was kept when its devices came back (model.js keepPastForm, 21 Dec 2026): opened
   from History's Loan form link once the loan itself has none. Every device that went out (each with the day it
   came back), the accessories with Packed and Back to tick, the checklists and mounting, as the form prints. Only
   to read, print or export: the loan is finished, so nothing here changes it. */
import { FileText, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, Button, Dialog } from '../../../shared/ui/index.jsx'
import { fmtDate, loanFormHtml, loanFormRtf, pastFormDoc } from './model.js'

export default function PastLoanForm({ s, past, onClose }) {
  const [error, setError] = useState('')
  const doc = useMemo(() => pastFormDoc(past, { equipment: s.equipment || [], checklists: s.checklists || [] }), [past, s.equipment, s.checklists])
  const html = useMemo(() => loanFormHtml(doc), [doc])
  const back = doc.returnedOn ? `Everything was back by ${fmtDate(doc.returnedOn)}.` : 'Some of its devices came back.'
  function print() {
    const w = window.open('', '_blank')
    if (!w) return setError('The print window was blocked. Allow pop-ups for this site and try again.')
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>CHS Loan Form</title><style>@page{size:A4 landscape;margin:0}body{margin:0;padding:10mm;font-family:Arial,sans-serif}body>div{max-width:none!important}td,th{font-size:12px!important;padding:3px 6px!important}</style></head><body>${html}<script>window.onload=function(){var d=document.body.firstElementChild,m=document.createElement('div');m.style.height='100mm';document.body.appendChild(m);var mm=m.offsetHeight/100;m.remove();d.style.zoom=Math.min(1,(210-20)*mm/d.offsetHeight*0.97);window.print()}<\/script></body></html>`)
    w.document.close()
  }
  function rtf() {
    const { name, rtf: text } = loanFormRtf(doc)
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/rtf' })); a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <Dialog title={`Loan form${doc.loanTo ? ' — ' + doc.loanTo : ''}`} description={`Kept as it was when its devices came back. ${back} Each device says the day it was returned.`} onClose={onClose} width={900}>
      {/* At the width it prints (a phone scrolls across it), on white as it prints. */}
      <iframe className="eq-past-form" title="The loan form" srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:8px;background:#fff}body>div{min-width:720px}</style></head><body>${html}</body></html>`} sandbox="" />
      {error && <Alert tone="critical" title="Something didn’t work">{error}</Alert>}
      <div className="dialog-actions">
        <Button variant="ghost" iconLeft={<Printer size={16} />} onClick={print}>Print</Button>
        <Button variant="ghost" iconLeft={<FileText size={16} />} onClick={rtf}>Export RTF</Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  )
}
