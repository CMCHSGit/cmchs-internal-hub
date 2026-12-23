/* Setup (Mindray's Setup menu): the patient folder (its Storing Directory), units, parameter colours, the hospital and
   office names printed on every printout and saved page, and whether the exports come from a human or vet uMEC12. Kept in
   this browser (setup.js; the folder: folder.js); OK applies, Cancel leaves things as they were. */
import { useState } from 'react'
import { Button, Dialog } from '../../../shared/ui/index.jsx'
import { COLOUR_GROUPS, DEFAULT_SETUP, LATER_COLOURS, MONITOR_CHOICES, UNIT_CHOICES, cleanSetup } from './setup.js'
import { PRINT_COLOURS } from './printdoc.js'
import { NO_FILL } from './format.js'
import { canKeepFolder, pickFolder } from './folder.js'
import { isCustomer, useEdition } from './edition.js'

/** `home`: the patient folder's handle, or null; `onHome(handle | null)` when it was changed. */
export default function SetupDialog({ setup, home, onSave, onHome, onClose }) {
  const customer = isCustomer(useEdition()) // ST leads are inferred: never named on the customer page (edition.js)
  const [s, setS] = useState(setup)
  const [folder, setFolder] = useState(home)
  const [folderError, setFolderError] = useState('')
  const browse = async () => {
    setFolderError('')
    try { const h = await pickFolder(); if (h) setFolder(h) } catch (e) { setFolderError(`Your browser wouldn’t open that folder: ${e.message || e}`) }
  }
  const unit = (k, v) => setS(x => ({ ...x, units: { ...x.units, [k]: v } }))
  const colour = (k, v) => setS(x => ({ ...x, colours: { ...x.colours, [k]: v } }))
  const resetColour = (k) => setS(x => { const c = { ...x.colours }; delete c[k]; return { ...x, colours: c } })
  const units = Object.entries(UNIT_CHOICES)
  const unitRow = ([k, { label, choices }]) => (
    <label key={k} className="md-setup-row">{label}
      <select value={s.units[k]} onChange={e => unit(k, e.target.value)}>{choices.map(c => <option key={c}>{c}</option>)}</select>
    </label>
  )
  const colourRow = ([k, label, standard]) => (
    <label key={k} className="md-setup-row">{label}
      <span>
        <input type="color" value={s.colours[k] || standard} onChange={e => colour(k, e.target.value)} aria-label={`${label} colour`} />
        {s.colours[k] ? <Button variant="ghost" size="sm" onClick={() => resetColour(k)}>Default</Button> : <span className="md-fine md-setup-def">Default</span>}
      </span>
    </label>
  )
  return (
    <Dialog title="Setup" description="Kept in this browser on this computer. No patient details are kept here." onClose={onClose} width={640}>
      <div className="md-setup">
        <section className="md-setup-wide">
          <h3>Patient folder</h3>
          {canKeepFolder() ? (
            <>
              <p className="md-fine">Where you keep the monitor’s exports on this computer (Mindray’s “Storing Directory”). Next time it opens with one click, and Refresh shows the patients added since. Only which folder it is gets remembered; the browser shows its name, not its full path. Folders under Program Files can’t be used: Windows and the browser protect them.</p>
              <div className="md-setup-row">
                <span className="md-setup-folder">{folder ? <b>{folder.name}</b> : 'None chosen'}</span>
                <span>
                  <Button variant="secondary" size="sm" onClick={browse}>Browse…</Button>
                  {folder && <Button variant="ghost" size="sm" onClick={() => setFolder(null)}>Forget it</Button>}
                </span>
              </div>
              {folderError && <p className="md-warn">{folderError}</p>}
            </>
          ) : <p className="md-fine">This browser can’t remember a folder. Use Chrome or Edge on a computer for that; here, drop or choose the export each time.</p>}
        </section>
        <section>
          <h3>Units</h3>
          {units.filter(([, u]) => !u.later).map(unitRow)}
          <label className="md-setup-row" title="Used for CO2 in %">Atmospheric pressure
            <span><input type="number" min="400" max="900" value={s.atm} onChange={e => setS(x => ({ ...x, atm: e.target.value }))} /> mmHg</span>
          </label>
          <Button variant="ghost" size="sm" onClick={() => setS(x => ({ ...x, units: { ...DEFAULT_SETUP.units }, atm: DEFAULT_SETUP.atm }))}>Default units</Button>
        </section>
        <section>
          <h3>Colours</h3>
          {COLOUR_GROUPS.filter(([k]) => !(customer && k === 'st')).map(([k, label]) => colourRow([k, label, PRINT_COLOURS[k]]))}
          <Button variant="ghost" size="sm" onClick={() => setS(x => ({ ...x, colours: {} }))}>Default colours</Button>
        </section>
        <details className="md-setup-wide md-setup-more">
          <summary>IBP, C.O. and gas units and colours</summary>
          <p className="md-fine">Mindray’s Setup has these too. No uMEC12 export checked so far has held these measurements and this page can’t show them yet, so they are kept here but change nothing for now.</p>
          <div className="md-setup">
            <section>{units.filter(([, u]) => u.later).map(unitRow)}</section>
            <section>{LATER_COLOURS.map(colourRow)}</section>
          </div>
        </details>
        <section className="md-setup-wide">
          <h3>Monitor</h3>
          <p className="md-fine">A vet uMEC12 saves Canine and Feline as the same numbers a human one uses for ADU and PED, and its export doesn’t say which kind of monitor it is (Mindray’s software shows a dog as ADU and a cat as PED). Choose the kind of monitor here and each patient type is read as it was set on the monitor; for a dog or cat, BSA is then worked out from weight. The type can still be changed by hand on the Patient tab.</p>
          <label className="md-setup-row">Exports come from
            <select value={s.monitor} onChange={e => setS(x => ({ ...x, monitor: e.target.value }))}>{MONITOR_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </section>
        <section className="md-setup-wide">
          <h3>Names on printouts</h3>
          <p className="md-fine">Printed at the foot of every page and saved web page, as in Mindray’s software.</p>
          <label className="md-setup-row">Hospital name <input type="text" {...NO_FILL} maxLength={120} value={s.hospital} onChange={e => setS(x => ({ ...x, hospital: e.target.value }))} /></label>
          <label className="md-setup-row">Office name <input type="text" {...NO_FILL} maxLength={120} value={s.office} onChange={e => setS(x => ({ ...x, office: e.target.value }))} /></label>
        </section>
      </div>
      <div className="dialog-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={() => { onSave(cleanSetup(s)); onClose(); if (folder !== home) onHome(folder) }}>OK</Button>
      </div>
    </Dialog>
  )
}
