/* The Export tab: the bulk, read-only tools that used to be Simpro Deep Search's. Export every job (for the knowledge base), export every
   customer asset (for an asset list), and a check of what Simpro will search. Nothing here changes Simpro. */
import { useState } from 'react'
import { Button } from '../../../shared/ui/index.jsx'
import { friendly } from './lookups.js'
import { VERDICT_TEXT, checkSearch } from './search/search.js'
import BulkExport from './search/BulkExport.jsx'
import AssetExport from './search/AssetExport.jsx'

function CheckResults({ check }) {
  const kinds = [['job', 'Jobs'], ['asset', 'Customer assets (by serial number)']]
  return (
    <div className="ds-check-out">
      {kinds.map(([kind, title]) => (
        <div key={kind}>
          <h3 className="ds-h3">{title}</h3>
          <ul className="ds-verdicts">
            {check.results.filter((r) => r.kind === kind).map((r) => (
              <li key={r.key} className={'ds-verdict ds-' + r.verdict}><strong>{r.label}</strong> {VERDICT_TEXT[r.verdict]}</li>
            ))}
          </ul>
        </div>
      ))}
      <p className="ds-muted">
        {check.notesColumn === true && 'Simpro puts the notes in each result row, so results can show where the words were found.'}
        {check.notesColumn === false && 'Simpro doesn’t put the notes in a result row, so results say “in notes” without showing the words; open the job to read them.'}
        {check.notesColumn === null && 'Whether Simpro puts the notes in a result row could not be told.'}
      </p>
    </div>
  )
}

function SearchCheck({ call, companyId }) {
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState(null)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true); setError(''); setCheck(null)
    try { setCheck(await checkSearch(call, companyId)) } catch (e) { setError(friendly(e)) } finally { setBusy(false) }
  }
  return (
    <details className="sj-card ds-check">
      <summary>What can Simpro search?</summary>
      <p className="ds-muted">Simpro decides which fields it will search, and it doesn’t say. This asks it about each one with a harmless test word and tells you which really work. It only reads, and shows counts, never job details.</p>
      <Button variant="secondary" onClick={run} disabled={busy}>{busy ? 'Checking…' : 'Check now'}</Button>
      {error && <p className="sj-pick-error" role="alert">{error}</p>}
      {check && <CheckResults check={check} />}
    </details>
  )
}

export default function ExportTab({ call, companyId }) {
  return (
    <div className="sj-export-tab">
      <p className="sj-sub sj-tab-intro">Save what is in Simpro to a file: every job’s title, description and notes (for the knowledge base), or every customer asset (for an asset list). Nothing here changes Simpro. To export some jobs, search for them on Find a job.</p>
      <BulkExport call={call} companyId={companyId} />
      <AssetExport call={call} companyId={companyId} />
      <SearchCheck call={call} companyId={companyId} />
    </div>
  )
}
