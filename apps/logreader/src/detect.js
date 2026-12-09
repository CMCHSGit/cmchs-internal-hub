/* The Log Viewer's "drop anything here": sorts what was chosen or dropped by the reader that can open it.

   - uMEC12 patient data: a folder holding "module", "info" and "infoDesp" (apps/monitordata). Every file in
     that folder belongs to it, so none of them is offered to the log reader as well.
   - Mindray device logs (anaesthesia machines, defibrillators): everything else the log reader recognises
     (an archive, or loose .log / .txt / .lzo files: folder.js).

   Items are `{ file, path, size }`. Nothing is read here: only names and folders are looked at. */
import { findExports } from './folder.js'
import { findPatients } from '../../monitordata/src/umec/export.js'

const norm = (p) => p.replace(/\\/g, '/')
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/** `{ umec12: { items, count }, mindray: { items, count } }`, each null when that kind is not there. */
export function sortByKind(items) {
  const patients = findPatients(items)
  const patientDirs = new Set(patients.map(p => p.dir))
  const inPatient = (it) => patientDirs.has(dirOf(norm(it.path)))
  const umec = items.filter(inPatient)
  const rest = items.filter(it => !inPatient(it))
  const logs = findExports(rest)
  return {
    umec12: patients.length ? { items: umec, count: patients.length } : null,
    mindray: logs.exports.length ? { items: rest, count: logs.exports.length + logs.more } : null,
  }
}
