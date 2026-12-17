/* Mounting (model.js mountQuestions): for each patient monitor on a loan (N17, ePM 12M, VS9…), how it's to be set
   up, so the right stand or wall mounts go out with it. Roll stand, or Wall mount and then GCX or Amico. Optional:
   on New loan and the loan form, kept on the form as `mounts` and printed and emailed with it. Tapping a chosen
   answer again takes it off. */
import { setMount } from './model.js'

const Choice = ({ on, onClick, disabled, children }) => (
  <button type="button" className={`tag${on ? ' tag-selected' : ''}`} aria-pressed={on} onClick={onClick} disabled={disabled}>{children}</button>
)

export default function MountingQuestions({ questions, mounts, onChange, disabled = false }) {
  return (
    <div className="eq-mounts">
      {questions.map((q) => {
        const wall = q.value === 'wall' || q.value === 'gcx' || q.value === 'amico'
        const to = (how) => onChange(setMount(mounts, q.family, how))
        return (
          <div key={q.family} className="eq-mount" role="group" aria-label={`How the ${q.family} will be mounted`}>
            <span className="eq-strong eq-mount-name">{q.family}</span>
            <span className="eq-mount-choices">
              <Choice on={q.value === 'roll'} disabled={disabled} onClick={() => to(q.value === 'roll' ? '' : 'roll')}>Roll stand</Choice>
              <Choice on={wall} disabled={disabled} onClick={() => to(wall ? '' : 'wall')}>Wall mount</Choice>
              {wall && (
                <>
                  <span className="eq-small eq-mount-on">on</span>
                  <Choice on={q.value === 'gcx'} disabled={disabled} onClick={() => to(q.value === 'gcx' ? 'wall' : 'gcx')}>GCX</Choice>
                  <Choice on={q.value === 'amico'} disabled={disabled} onClick={() => to(q.value === 'amico' ? 'wall' : 'amico')}>Amico</Choice>
                </>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
