/* A loan's checklists as tick boxes (Manage › Checklists; model.js checklistsFor), e.g. the anaesthetic
   machine checklist once an anaesthetic machine is on the loan. The account manager ticks what the loan needs
   on New loan, and the loan form shows the same ticks (kept on it as `checks`, printed and emailed as Needed).
   Each checklist has Select all (Clear all once every item is ticked). */
import { Button } from '../../../shared/ui/index.jsx'
import { tickAll, tickCheck } from './model.js'

export default function ChecklistTicks({ lists, checks, onChange, disabled = false }) {
  return lists.map((c) => {
    const all = c.items.length > 0 && c.done === c.items.length
    return (
      <fieldset key={c.id} className="eq-lf-checklist">
        <legend className="field-label">{c.name} <span className="eq-small">{c.done} of {c.items.length} needed</span></legend>
        <div className="eq-cl-all">
          <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onChange(tickAll(checks, c, !all))} aria-label={`${all ? 'Clear all' : 'Select all'}: ${c.name}`}>
            {all ? 'Clear all' : 'Select all'}
          </Button>
        </div>
        {c.items.map((i) => (
          <label key={i.id} className="eq-check">
            <input type="checkbox" checked={i.ticked} disabled={disabled} onChange={(e) => onChange(tickCheck(checks, c.id + '/' + i.id, e.target.checked))} /> {i.text}
            {i.models.length > 0 && <span className="eq-small"> ({i.models.join(', ')})</span>}
          </label>
        ))}
      </fieldset>
    )
  })
}
