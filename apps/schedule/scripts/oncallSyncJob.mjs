/**
 * One run of the on-call roster sync, with the database passed in so it can be tested without Firebase.
 * scripts/oncall-sync.mjs runs it on a PC (see EXCEL-IMPORT.md, "On-call roster").
 *
 * Reads "Oncall roster.xlsx" and, when the file changed, rewrites the hub's On-call roster page
 * (`oncallHistory`: a document a sheet). It does not write Schedule → On call (`oncall/{Monday}`).
 * That page is where the week is set, and the home page and Team week read it from there.
 * Nothing is written unless `apply` is set.
 *
 * store: { saveHistory(parsed), logActivity(summary) }
 * `history`: rewrite the hub's roster page (the file changed).
 */
import { parseWorkbook, sheetsFromExcelJS } from '../../oncall/src/parse.js'

/** → { status: 'dry-run' | 'nothing' | 'done', summary, writes: 0 } */
export async function runOnCallSync({ workbook, store, apply = false, history = true }) {
  const parsed = parseWorkbook(sheetsFromExcelJS(workbook))
  if (!parsed.sheets.length) throw new Error('No year sheets found in the on-call roster workbook.')
  const hub = `${parsed.sheets.length} roster sheet${parsed.sheets.length === 1 ? '' : 's'}`
  const summary = `Schedule → On call left as set there${history ? `; hub roster page: ${hub}` : ''}`
  if (!history) return { status: 'nothing', summary, writes: 0 }
  if (!apply) return { status: 'dry-run', summary, writes: 0 }
  await store.saveHistory(parsed)
  await store.logActivity(`On-call roster sync (automatic): ${hub} written to the hub's roster page. Schedule → On call was left as set there.`)
  return { status: 'done', summary, writes: 0 }
}
