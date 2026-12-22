## The folders' place on this PC (21/12/2026)
_Added the same day: the Test Bench folder's path is suggested from the library path (`CMCHS Files\Service\Test Software\CHS Test Bench`), and the start screen has **Copy the customer's folder path**. Choose Human or Vet and Public or Private, and it looks for the customer typed in `CMCHS Files\Service\Customer Data\<Human|Vet>\<Public|Private>\<region or DHB>\<customer>` (then directly under Public or Private), asks which if several fit, and copies the customer folder's path or its EST reports folder's. It needs the library folder picked once (Chrome or Edge) and reads folder names only. If nothing fits, the Public or Private folder's path is copied instead._

A browser can't open a folder in File Explorer, so the hub works out where a SharePoint folder is on this PC and copies that path to paste into Explorer's address bar. **Projects:** under a job's green Project folder button, **Copy PC path** (first time: **Set up PC path**, once per person, kept in this browser only). The path is the person's own SharePoint library folder plus the folder named in the job's SharePoint link. **Test Bench:** the **Choose the CHS Test Bench folder** window has a **Where it is on this PC** box (optional, remembered on this PC, offered the library path set in Projects), with a Copy button to paste into the folder window's address bar. If the shared folder or the Results folder is later moved, renamed or not synced here, the bench says so ("can't be found"), shows where it was, offers **Copy that path** and **Choose it again**, and reports are downloaded in the meantime instead of failing. The Download folder is forgotten if it has gone, so it asks next time. Pasted paths are checked (drive paths only; no network addresses, "..", quotes or characters Windows refuses) because Explorer's address bar also runs commands. Code: hub `shared/pc-folder.js`; the bench keeps its own copy between the `PcPath begin/end` markers, and `tests/pcpath.test.mjs` keeps the two the same.

## Model variants (02/11/2026)
A template can cover several models. Template settings → **Models this template covers** (comma-separated, e.g. `D30, D60`). Each step then has **Applies to** tick boxes; a step limited to some models shows a "D60 only" badge in the builder. When a test starts, the model is taken from the Model device-detail field if it matches (e.g. "D60" or "BeneHeart D60"); otherwise the bench asks which model and fills the Model field. Steps for other models are removed from that test (logged), so they don't appear in the run, summary, PDF or Ansur export; the report shows "Tests for model". JSON import/export and copying steps keep the model settings (`models` on the template and on each step).

**Source note:** the cloud workspace holding the split source files was reset on 02/11/2026. From then on the built `CHS Test Bench.html` is the master source and is edited directly.

## Probes marked under Device details (01/12/2026)
A test started before the bench knew about probes (an open bench page loaded before 30/11/2026, with the new template) had its probes as plain devices and one probe test. On a test with per-probe steps, **Device details** now has a **Probe** box on each device: ticking them adds each probe's steps (probe test, patient leakage) and keeps every result already recorded (an unsplit step's results become probe 1's). **Reload template** keeps the steps split per probe.

## Mindray BeneHeart D30 / D60 Defibrillator template (02/11/2026)
File `Mindray D30-D60 Defibrillator - Test Bench template.json`, one template for both models (`models: D30, D60`), 31 steps (26 for a D30). Built from the CHS Ansur template `0000 - D30-D60 AS-NZS 3551 EST and PVT DD.MM.YYYY Template`, a completed D60 record (FP1-34000106, 22/09/2025) and the BeneHeart D30 (0656B, V1.0) and D60 (0658B, V1.0) service manuals, chapter 4.
- Both models: visual; power-on, user test and recorder; ESA612 auto sequence (mains, PE ≤0.2 Ω, five insulation tests, enclosure 100/500/500 µA, earth 500/1000 µA, patient leakage and MAP) with two applied-part groups — "ECG, SpO2, Temp" type CF on RA and "Paddles" type B on LA (MAP measured for the CF group only); manual defibrillation (typed energies 1 J 0–3, 100 J 90–110, 360 J 324–396 + battery and pads checks); energy disarming; synchronised cardioversion (10 J 8–12 J, delay ≤60 ms); AED (200/300/360 J ±10%); pacing (70 ±1 PPM, 30 ±5 mA, 170 ±2 PPM, 200 ±10 mA); RT impedance 500 ±75; ProSim ECG (HR 59–61, lead off, calibration ≤5%), paced, respiration (19–21 rpm per the manual); SpO2 (95–100%); NIBP (largest difference ≤3 mmHg, leak, overpressure); sidestream CO2 (leak, displayed minus cylinder within ±0.2%); network and battery.
- D60 only (per the manuals, the D30 has none of these): temperature (36.9–37.1 °C), IBP static (198–202 mmHg per the manual) and ART/LV waveforms, mainstream CO2 (43–47 mmHg with 6%), IR ear thermometer / camera / ultrasound.
- Where sources disagree: 100 J limit 90–110 J (manuals; Ansur 85–115); resp ±1 rpm (manuals; Ansur ±2); sidestream CO2 ±0.2% (manuals; Ansur 6.0 ±0.3%); IBP ±2 mmHg (manual and Ansur template; the completed record used ±4); enclosure and earth leakage use AS/NZS 3551 (Mindray's manual: 100/300 µA and 300/1000 µA). Patient auxiliary current left out (the bench can't run it).

## Medical power supply (isolated DC output), Class I template (02/11/2026)
File `Medical power supply (isolated output) - Class I - Test Bench template.json`, 8 steps, for a sealed Class I power supply brick with an isolated (SELV) DC output on a 4-pin metal-shelled DIN plug:
1. Visual inspection (AC lead, brick, DC cable and DIN plug, labels including the "ISO" marking; don't open the brick).
2–3. ESA612: mains voltage, then **AC lead earth continuity** on the cord alone (plug earth to the C13 earth contact, ≤0.2 Ω).
4. Checklist: PC disconnected; earth pin to DC output pins and shell reads open (expected for an isolated output); protective earth continuity to the DC output recorded **N/A** (isolated SELV output, no earth-bonded accessible parts).
5–8. ESA612 auto sequence: insulation mains–PE ≥1 MΩ; insulation mains–DC output and shell ≥1 MΩ (red lead on the linked output pins and shell; the isolation barrier); touch leakage on the output 100/500/500 µA; earth leakage 500/1000 µA (skip either leakage step if the site procedure doesn't need it).
New template setting **Always show N/A items in the report** (`showNA`), on for this template, so the N/A earth-continuity line and its reason appear in the PDF and summary by default.

## Where the master file lives (02/11/2026)
The working copy is `CHS Test Bench.html` in SharePoint/OneDrive: `Cass Medical Limited\Cass & CHS SharePoint - Documents (1)\CMCHS Files\Service\CHS Test Bench.html`. Updates are made to this file and overwrite it in place. (An older copy, `Service\Mindray\Test Templates\CHS Test Bench_2.html`, dated 16/10/2026, is out of date.)
Imported templates and saved tests are kept in each PC's browser (IndexedDB for `file://` pages), not inside the HTML, so overwriting the HTML keeps them; other PCs and other browsers don't see them unless templates are exported/imported as JSON.

## Shared templates folder (02/11/2026)
Templates live as files in `Service\Test Software\CHS Test Bench\Templates\` (SharePoint). The HTML stays at `Service\CHS Test Bench.html`.
- **Shared templates folder** (Templates page) picks the folder once with the browser's folder picker (File System Access API, works on `file://` pages in Chrome/Edge). The handle is remembered in the browser (IndexedDB `kv` store, DB version 2). On later opens the bench loads automatically if the browser still allows it, otherwise a **Load templates** banner on the Run a test page asks for one click.
- Loading reads every `.json` template in the folder and subfolders (files/folders starting with `_`, `.`, `~` and a folder called `Old` are ignored). New files are added, changed files (newer modified time) replace the copy in the browser, deleted files are removed. Results files and invalid JSON are skipped and listed.
- **Ansur `.mtt` / `.mtr` files in the folder are converted automatically** (same converter as Import). Once a converted template is saved back, a `.json` of the same name is written next to it and is used from then on; the Ansur file is never overwritten.
- Templates from the folder show **Shared** in the list. Editing one keeps the change on that PC only ("Shared, changed here") until **Save to shared folder** (banner button, or the upload icon in the template header) writes it back as JSON. Local edits are never overwritten by a newer shared copy; saving then asks whether to keep yours or use the folder's. Any local template can be saved to the folder as a new `.json`. A same-name template imported by hand earlier is replaced by the shared one.
- Deleting a shared template only removes it from that browser; it returns on the next load unless the file is deleted.

## Database upgrade blocked by another tab (02/11/2026)
The shared-folder update raised the browser database to version 2. If another tab on the same PC and browser still has an older copy of the bench open (for example `CHS Test Bench_2.html`), the upgrade waits, and the new tab used to look frozen: nothing clickable, no templates. The bench now shows "Close the other Test Bench tabs" and carries on by itself once they're closed. Each open copy also gives way to a newer one (it stops saving and shows "A newer Test Bench is open" with a Reload button), so future upgrades won't block. This is per PC and browser only: several engineers using the file at once on their own PCs don't affect each other.

## Reports match the Ansur-record layout; Results folder; Reload template (02/11/2026)
**Report layout.** Reports from tests run on the bench now follow the same layout as reports of imported Ansur records (reference: `100176, 100068, 100356 - A9, AG, Sevo 27.10.2026.pdf`). This applies to the summary, Print and the PDF.
- Details are in Ansur order: Serial number, Manufacturer, Model, Location, Customer, Asset # (the CHS asset #), then Testing engineer and Testing company (CHS), Safety analyser (with S/N when the analyser reports one), and Applied parts ("name – type BF").
- Customer asset # appears only when it has been filled in.
- Section titles are title case, and "ECG: paced signals" becomes "ECG – Paced Signals".
- Electrical safety sections use the standard names: Mains Voltage, Protective Earth Resistance, Insulation Resistance, Enclosure Leakage Current, Earth Leakage Current, Patient Leakage Current and Mains on Applied Parts.
- The five insulation steps are combined into one Insulation Resistance section. Rows read "Applied Parts to Protective Earth – <applied parts> (BF)". A template's own wording is kept, for example the PSU's "Mains to DC Output and Shell".
- Mains rows are Live to Neutral / Neutral to Earth / Live to Earth.
- Leakage rows read "Normal Condition", "Open Neutral" and so on. Patient leakage and MAP rows read "Condition – <applied part> (class)".
- Readings without a limit show Pass instead of Recorded. "(lead not zeroed)" is left off the PE row.
- Reports of imported Ansur records are unchanged.
- Applied-part names in the A7/A9 templates are now title case ("Airway Hoses, …").
- Patient leakage limits for single fault conditions stay at the standard 500 µA (BF). The Ansur A9 record used 100 µA for all conditions.
- Reopening a results file now keeps the ESA612 S/N.

**Results folder.** `Service\Test Software\CHS Test Bench\Results`.
- Save PDF, Save results file and the Ansur file (.mtr) all write there, all named `Serial - Model DD.MM.YYYY.pdf/.json/.mtr`.
- If a file with that name already exists, the bench asks whether to replace it or keep both ("(2)").
- **Set-up:** Shared templates folder now asks for the **CHS Test Bench** folder. Templates come from its Templates subfolder and results go to Results (created if missing), with one permission for both.
- **Older set-up:** if the Templates folder itself was chosen, the first save asks for the Results folder once.
- If there's no folder or no permission, the file downloads as before.

**Reload template** (button in the test header and on the summary). Reloads the latest version of the test's template, first checking the shared folder. Everything already recorded is kept:
- Steps are matched by id, then by type and title. Checklist answers are matched by item wording, then by position for reworded items. New items or steps are left to do.
- Readings are re-judged against the latest limits.
- Steps no longer in the template keep their results at the end of the test, unless "Keep those results" is unticked.
- The applied parts used for the test are kept.

## D30/D60 readings as checklist items (02/11/2026)
In the D30/D60 template, every typed reading is now a pass/fail checklist item with its target in the wording, for example "Delivered energy at 100 J (paddles, AC) is between 90 and 110 J". This covers defib energies, sync delay, AED, pacing, RT impedance, the ProSim monitor checks (HR, calibration, resp, temperature, IBP), SpO2, NIBP and CO2. The two sidestream CO2 readings are combined into one item, "Displayed CO2 is within ±0.2% of the cylinder CO2 concentration".

The conversion was built on the shared copy as Jonathan edited it (02/11/2026 2:33 pm):
- Applied parts: "Pads", type BF, on LA, so MAP is now measured for the pads (max 5000 µA).
- AED items typed by hand. Corrected: 200 J limit 180–220 J (was typed as 180–200), and the 300 J and 360 J lines (both said "at 200 J").

## Autosave of the test in progress (02/11/2026)
The test in progress is saved in the browser (IndexedDB `runs`, `inProgress: true`) after every answer, measurement, step change and details edit. Saves happen straight away, not on a timer, and once more when the page is hidden or closed. Nothing is saved until the first step has a result.

When the Test Bench opens and finds one, it asks "Carry on with the unfinished test?" and shows the template, serial/model, steps done and when it was last saved:
- **Carry on** returns to the first step not done. Step photos come back from the template, and the test equipment is reconnected if the browser already knows the ports.
- **Not now** leaves the test under Previous tests, marked "In progress", and the question isn't asked again for it. Open it there and click **Continue test** to carry on.

Finishing or stopping a test clears the in-progress mark.

## Readings finish early (03/11/2026)
The ESA612 settle wait (2 s mains, 3 s earth resistance, 4 s leakage, 5 s insulation) is now a longest time. The bench records as soon as the recent readings have stopped moving (isSteady: 3 or more readings over a 1 s window, 1.5 s for insulation, all within 2 % or a small fixed step: 0.01 Ω, 1 µA, 1 V, 0.05 MΩ; steady over-range counts). A reading still changing waits the full time; Record now still ends it at once. The Log says how long each reading took.

## Details from a customer spreadsheet (03/11/2026)
The start screen can read a customer's equipment spreadsheet (.xlsx, one row per device, headers like Serial Number / Device Model / CHS Asset Number / Ward/Location / Room / Bed / Customer Asset Number) from the synced SharePoint folder, using the same file-handle approach as the shared folder (the handle is kept in IndexedDB key sheetHandle, read-only permission). Find a device, or type/scan its serial or asset number, and the template's details are filled from the row (Sheet.valueFor); the spreadsheet wins over what was there, except Testing engineer. The customer is the file name (editable, key sheetCustomer). Reading is a copy of SimproSync's dependency-free reader (XlsxLite), extended to find red header fonts (the asset list's mandatory columns), sheet by sheet (Retired Assets skipped).

Saving the red columns back (same day): `XlsxLite.write` edits only the touched sheet's XML (`setCells`: inline strings and numbers/date serials, existing cell style kept, a new cell takes the style of the cell above; `<dimension>` and any Excel table/autoFilter `ref` grow) and the table parts, rebuilds the zip copying every other entry's bytes as they were. `Sheet.save` re-reads the file, finds the device row again (same sheet, row and serial/asset keys, else refuses), makes a dated backup (Results\Asset list backups, else a download), builds the new file, reads it back to check (cell values, device count), then writes it with createWritable (atomic). A new device goes under the sheet's last used row (a spare with no serial counts; a stray value more than 50 empty rows away doesn't); it refuses if that row isn't empty. Needs readwrite permission, asked on Start. Tried on a copy of the Waitemata asset list: all 39 zip entries inflate with matching CRCs, the XML is well formed, and Excel opens it with the table extended.

## Shared previous tests and charging after the electrical tests (04/11/2026)
Finished tests are also kept in Firestore (benchTests: a summary line; benchTestData: the run as one JSON string, step photos already stripped by Runner.storedRun) by the hub, on the bench's postMessage (chs-bench:run, sent 1.5 s after a finish, skip-rest or template reload; never for tests in progress, imported from a file/Ansur, or opened from someone else's share: run.sharedBy). The hub sends the list (chs-bench:shared-list, latest 500 by finished time) and answers chs-bench:get-run / delete-run. Previous tests merges this PC's tests with shared ones not on it; Open fetches and stores locally. PDFs and .mtr are rebuilt from the run, not stored.

Power for charging: Runner.chargeAfterTests() calls Power.start(true) at the end of the auto electrical sequence and at finish (not when stopped), unless the setting chargeAfter is off, the ESA612 is not connected, or any ESA step failed; it waits 2.5 s, reads Power.amps, and warns under 0.01 A. Test another device switches the outlet off first.

## ESA612 "REMOTE: error 02: Illegal command" on connecting (04/11/2026)
The ESA612 refuses REMOTE (error 02) while it is still in remote mode from a session that was not closed with LOCAL, which showed as a toast and left the connection in an error state. Devices.connect now answers error 02 with LOCAL, a 0.4 s wait and REMOTE again; any other error (or a second refusal) is reported as before. The simulator has opts.stillRemote to mimic it.

## Both files on save, asking where, and no duplicate tests (04/11/2026)
Save PDF + Ansur file (saveReportFiles) writes both into a folder from showDirectoryPicker (id chs-test-bench-save), else downloads both; Saved reports' download does the same per ticked test and makes a missing PDF (bench message chs-bench:build-pdf, from the results file or the Ansur record) or Ansur record. reports.js: saveReport replaces an older file of the same kind from the same run (same meta.testedAt); groupReports merges groups with the same start time (mergeSameTest: newest of each kind in files, the rest in stale) and gives every test of a serial number the customer of its latest saved test (oneCustomerPerDevice). Reports.jsx removes stale copies with the test.

## Templates for the Mindray monitors, modules, VS monitors and BeneHeart defibrillators (04/11/2026)
19 templates (files in apps/testbench/templates and in the SharePoint Templates folder). The monitors, VS monitors, Exergen and the 11 modules were converted from the CHS Ansur .mtt/.mtr files with the bench's own converter, then tidied: the duplicate "applied parts to protective earth" insulation step Ansur nests inside earth leakage was removed; earth leakage 5000 / 10000 µA (B11.6) and mains to applied parts over 1 MΩ (B9.3), as the other templates; typos and font-symbol junk fixed; ECG, respiration and temperature checks became ProSim 8 steps (copied from the Patient Monitor template) for the R700, TM80 and VS8/VS9; the CCO/SvO2 output voltages got limits from "5 ±0.015" and so on.
- **Monitors:** BeneVision R700 / R12; TM80 (battery powered: patient leakage and mains on applied parts only); PM-60 (SpO2 reading limit 95–100 %, Ansur's file had 94–101); VS8 / VS9 (from the Ansur "VS Series" file: an assumption that it is the VS8/VS9 one); Exergen thermometer.
- **VS-600 / VS-900 in one template** (models VS-600, VS-900): electrical safety from the Ansur VS file, performance tests from the two service manuals (SpO2 finger and simulator, NIBP leakage and ±3 mmHg at 0/50/200, SmarTemp resistor points, battery); VS-900-only: beep and alarm lamp, infrared ear / Exergen temperature, CO2 5.0 ±0.3 %, touchscreen, recorder, nurse call, barcode, network. The Exergen points in the VS-900 manual disagree between procedure and report form: the procedure's were used.
- **Modules (11):** sidestream CO2, AG + O2 (+BIS), NMT+, NMT / BIS / BeneLink, rSO2, C.O., CCO / SvO2, CO2 + O2, EEG, IBP (N1 / N17), PiCCO. The Ansur rSO2 and IBP files have a "Patient auxiliary current" test the bench has no step type for: left out.
- **BeneHeart D1 (Pro / Public) and C / S series AED** (tools/make-beneheart-templates.mjs, from the service manuals): internally powered, so enclosure leakage (100 µA), patient leakage and mains on applied part (normal and reversed) only. Limits as the manuals give them (C: AED 200/300/360 J at 180–220 / 270–330 / 324–396; D1: 1 / 100 / 360 J at 0–3 / 85–115 / 306–414, sync 10 J ±2 J and delay under 60 ms, ECG 80 ±1 bpm). The D1 manual's own AED test prints the 1/100/360 J table by mistake: its ±15 % was applied to 200/300/360 J. Neither manual says the applied part types (pads BF, ECG CF assumed like the D30: check the D1 Operator's Manual 046-004673-00 or the label) or cites AS/NZS 3551.
- **Not cross-checked against the manuals:** R700, TM80, PM-60, VS8 / VS9 (the Ansur templates are the source). tests/templates.test.mjs checks every template in the folder.

## Compact template tiles (04/11/2026)
The tiles on Run a test show the name and the ESA612 / ProSim 8 badges only; the description is the tile's hover text (and still in Templates). Tiles are smaller (210 px minimum, 8 px gap), so more fit on a row.

## Shorter template titles (04/11/2026)
The " – AS/NZS 3551 EST and PVT" (and EST / PVT) ending was dropped from every template title (the files in the Templates folder, the repo copies, the generators and the bench's two starter templates); the standard is still in each description. The 8 existing Templates-folder files were copied to Templates\Old first. The bench matches shared templates by file, so nothing is duplicated; tests already saved keep the old title.

## Modules group and highlighted patient monitors (04/11/2026)
Run a test now has a **Modules** group (after Monitoring) for the module templates (any template with "Module" in its name that is not a monitor), set with `category: "Modules"` in the file. A template can be **highlighted** (`highlight: true`, or the tick box in Templates → settings "Highlight this template on the Run a test page"): its tile has a purple edge, a tinted background and a purple name. The general patient monitors (R700/R12, TM80, PM-60, VS8/VS9, VS-600/VS-900, Patient Monitor and OR Modules) and the two starter monitor templates are highlighted. The 8 changed Templates-folder files were copied to Templates\Old first ("before groups and highlight 04.11.2026").

## Arrange the Run a test page, and search it (05/11/2026)
Every engineer can arrange the Run a test page for themselves (**Arrange templates**): drag a template onto another (or onto a group heading) or use the ← → arrows and the group list; pick a highlight colour (purple, green, orange, blue, red, grey) and a text size for each template; move, rename and add groups; set a page-wide text size; and give each template a **Models covered** list. A **search box** finds templates by name, description, group, the template's own models and the models covered: "N1" finds Patient Monitor, "N-Series" in the list matches N1, N12, N17…, "uMEC" matches uMEC12, "V5*" is a wildcard, every word typed must match, and Enter picks a single match. The layout is the user's own, kept in the browser (IndexedDB key `layout`); **Publish as team layout** writes `_Run a test layout.json` to the shared Templates folder (leading underscore, so the template loader skips it), and that is the starting point for everyone, with each person's own changes on top. **Reset my layout** goes back to the team layout. Templates and their files are not changed (a `highlight: true` template is purple unless the user picks otherwise; the Templates page tick box and group box take over again when used). `Patient Monitor and OR Modules` already covers ePM, uMEC, N-Series and V-Series (V200, V500, V700, VMAX) in the team layout file in the Templates folder.

## "Test this device" links from the customer asset lists (05/11/2026)
A hyperlink beside each asset opens the Test Bench with the right template and the device's details filled in: `https://internal.chsnz.co.nz/testbench/?model=BeneHeart%20D30&serial=FP5-6A036796&manufacturer=Mindray&asset=CHS-1&custasset=…&ward=…&site=…` (`&template=` can name a template). Sign-in is kept (the hub returns to the same address). The bench picks the template whose name, models or **Models covered** fit the model (a word with a digit, like D30 or N12, must match; the plain words only add to the score), fills Serial number, Manufacturer, Model, CHS asset #, Customer asset # (and Customer or Site, if the template has those fields), and runs the same spreadsheet lookup as typing the serial would. If no single template fits, the search box is filled with the model and the details are filled in when a template is picked. A test in progress is not replaced (a message says so).

The column for each customer asset list (a table, so it fills down and into new rows; add it as the last column, header "Test this device"; needs Excel for Windows/365 for ENCODEURL):
```
=IF([@[Serial Number]]="","",HYPERLINK("https://internal.chsnz.co.nz/testbench/?model="&ENCODEURL([@[Device Model]])&"&serial="&ENCODEURL([@[Serial Number]])&"&manufacturer="&ENCODEURL([@Manufacturer])&"&asset="&ENCODEURL([@[CHS Asset Number]])&"&custasset="&ENCODEURL([@[Customer Asset Number]])&"&ward="&ENCODEURL([@[Ward/Location]]),"Test this device"))
```
Put it in the master asset list template ("New Template 27.07.2026") so every new customer list has it; for the existing lists add the column once per table.

## Add the "Test this device" link column from the bench (05/11/2026)
On the start screen's spreadsheet bar: **Add test links** (this asset list) and **Add test links to another…** (any workbook, such as the master template "New Template 27.07.2026"; also offered before a spreadsheet is chosen). It adds a last column "Test this device" to every Excel table that has a Serial Number column (all four tables of the Waitemata list: T_NSH, T_WTH, T_Totara, T_Retired): a calculated column, so new rows get the link, with the formula above (stored as `_xlfn.ENCODEURL` and structured references to the table's own columns), a 18-wide column, the style of a non-red header (red means mandatory, so the column is never mandatory), and `fullCalcOnLoad` so Excel works the links out when the file is opened. A dated copy is kept first (ResultsAsset list backups), and before the file is replaced every other cell is read back and must be unchanged. Tables with a totals row, an existing "Test this device" column, something in the next column, or only red headers are skipped and listed. Tried on a copy of the Waitemata list in real Excel: opens without repair, the four tables get the column, a D30 row gives `…testbench/?model=BeneHeart%20D30&serial=FP5-6A036789&manufacturer=Mindray…`, rows with no serial number are blank. A "-" in the list (nothing) is not put into the start screen from a link.

## "Test this device" as the first column, by Excel (05/11/2026)
`apps/testbench/tools/add-test-link-column.ps1` (PowerShell, needs Excel on the PC): inserts the column as the **first** column of every table that has a Serial Number column, with Excel doing the insert (so every formula, filter, validation, the summary sheets and the frozen panes are adjusted by Excel, which the bench's own file writer can't do safely). A copy goes to an `Old` folder next to the file first; `-OutPath` writes to another file to try it; `-Recurse` does every `*Asset List*.xlsx` under a folder. Tried on a copy of the Waitemata list: the four tables get the column in A, the header is black (red means mandatory), a D30 row's link gives `…?model=BeneHeart%20D30&serial=FP5-6A036789…`, and all 339,754 cells of the workbook's sheets are identical to the original (shifted one column on the table sheets). The sheets without a table (NSH IT, WTH IT, Totara IT) get no column. The bench's own "Add test links" button adds the column at the END instead (it can't shift columns safely) and also now downloads the backup copy if the Results folder can't be written (that failed once: "A requested file or directory could not be found").

## Templates in Firefox (05/11/2026)
Firefox has no folder picker, so it could not load the shared SharePoint Templates folder. The build now publishes a copy of the templates at `/bench-app/templates/` (a file per template, the team layout, and an `index.json` with a short fingerprint per file), and a browser with no folder picker loads them by itself when the bench opens: read-only copies marked "Published with the hub", updated when the hub's copy changes, kept if changed on that PC. The ESA612 and ProSim still need Web Serial (Chrome or Edge), so in Firefox the manual and checklist steps work and the instrument steps do not.
**SharePoint is still the master.** After changing a template there: `node apps/testbench/tools/sync-templates.mjs` (copies the Templates folder, including the team layout, into `apps/testbench/templates/`), then commit and push. The older Ansur-derived templates (A7, A9, D30/D60, Patient Monitor and OR Modules, the power supply) are in the repo now too; their tests check structure only.

## Save and Download on the summary (05/11/2026)
The summary's buttons are now **Save** (purple: the PDF and the Ansur record (.mtr) go to Saved reports, nothing asked), **Download** (both into a folder chosen each time, not added to Saved reports) and Print. "Ansur file only" and "Results file (.json)" are gone. Opened on its own (not in the hub) Save says so and Download still works.

## "Test this device" is a first-column button, made only by the Excel script (05/11/2026)
The bench's own "Add test links" buttons are gone: they put the column last, and in the first real list every link showed #VALUE! (the formula used ENCODEURL, which not every Excel has; a copy opened in Excel here did not show it, so the cause on that PC was not seen). `tools/add-test-link-column.ps1` is now the one way: the column goes first (Excel inserts it), the link is built with plain SUBSTITUTE calls (% space & # + / = are encoded), rows with a link look like buttons (white bold text on CHS purple, white edge) by a conditional format and rows with no serial number stay plain, and a "Test this device" column that is already there is replaced, so running it on a list that has the old last column fixes it. `Add test links.cmd` next to it asks for the workbook in a window, so nothing has to be typed. Tried on copies of the Waitemata list (a fresh one, and the one the bench had written): the four tables get exactly one link column, first; no errors; "BeneHeart D30" gives `…?model=BeneHeart%20D30&serial=…`; a ward of "Ward 4/5 & ICU #2" gives `Ward%204%2F5%20%26%20ICU%20%232`. A list the bench wrote the old column into: run the script on it (it replaces that column).

## Logo and Test Bench go back to Choose a template (05/11/2026)
On a finished test's summary, clicking the bench's logo or "Test Bench" (or the hub's Test Bench tab, when it is already the open tab) goes to Choose a template with nothing picked and the search cleared. A test in progress is never left (it just shows it); a finished one is already saved. The device is switched off first, as for "Test another device".

## Serial number looks the device up by itself; no Find box, nothing to fill in (05/11/2026)
With an asset list chosen, the start screen no longer has "Find a device". When the serial number (or CHS or customer asset number) is typed or scanned (on leaving the box, or after a short pause), the list is searched by itself and the details are filled in; a box under the details says **Found in the asset list** (sheet and row), or in red **Not found**, or in red that a number belongs to several devices. Any red (mandatory) columns that device is missing are listed in red. The boxes for filling those in, the "add as a new device" step, the gate on Start test and the write-back to the workbook (with its backup) are gone: it was not syncing, so the bench only reads the asset list now (`XlsxLite.write` stays in the file, unused).

## A file the browser won't write into the folder no longer stops the save (05/11/2026)
Saved reports → Save to a folder… showed "Not saved: Aborted due to security policy" (the browser's own security check on a file written into a chosen folder; the cause on that PC was not found) and wrote nothing more. Each file is now written on its own; any the browser refuses are downloaded instead (one file, or one zip), and the note says how many and why (the error name and message). The bench's Download does the same. If every file fails the same way, try a different folder; the reason shown (and `chrome://policy`, e.g. DownloadRestrictions or FileSystemWriteBlockedForUrls) says whether it is a rule on that PC.

## Save to a folder: skip what is there, retry, zip button (05/11/2026)
Of 30 files, 3 were refused ("Aborted due to security policy") and came down as a zip: the three that OneDrive was uploading at that moment (blue sync arrows in the folder), because the bench was rewriting files that were already there. Now a file already in the folder with exactly the same bytes is left alone (no rewrite, no new upload; the note says "N already there, unchanged"), a refused file is tried once more after 1.5 s, and only then downloaded. **Download as zip** is a separate button beside Save to a folder…, for all the ticked files in one zip with nothing written into a synced folder.

## Choose the files: both, PDF only, Ansur record only (05/11/2026)
On a finished test's summary a **Files** list beside Save and Download chooses what they make: PDF and Ansur record (the default), PDF only, or Ansur record (.mtr) only. It is remembered on that PC. A PDF-only Save no longer adds the Ansur record by itself. In Saved reports the same choice is the "Include" ticks (Reports (PDF), Ansur records, and Results files for older saved tests) used by Save to a folder, Download as zip and Attach to a Simpro job.

## Rerun test (05/11/2026)
The summary has a **Rerun test** button: the same template (its latest version) on the same device with the same details, from the first step. It is a new test (the finished one stays in Previous tests and in Saved reports, so saving the rerun gives a second set of files for the same serial number), unlike Test another device, which clears the serial number, and Continue test, which carries on an unfinished one.

## D30/D60 template order (05/11/2026)
Mindray BeneHeart D30 / D60 Defibrillator: after the visual and power-on checks and the electrical safety block (unchanged), the monitoring tests now come first (ECG, paced signals, respiration, temperature, IBP, SpO2, NIBP, sidestream and mainstream CO2, the D60 options), then the defibrillation tests (manual, disarming, synchronised, pacing, RT impedance), then Network and battery, and the **AED test last**. Only the order changed: step text, limits and the D30/D60 model settings are as they were, and the ESA612 steps are still one block. The earlier file is in SharePoint TemplatesOld ("before monitoring first, AED last 05.11.2026"); a test already started keeps its old order (Reload template picks up the new one).

## Shorter waits again (05/11/2026)
The longest an electrical measurement waits for a reading to settle is now 3 s for insulation (was 5), earth and enclosure leakage, patient leakage and mains on applied parts (was 4); protective earth stays 3 s, mains voltage 2 s. A reading that has stopped moving is still recorded as soon as it does: insulation needs 3 readings over 1.2 s within 2 % (was 1.5 s), the others 1 s. So an insulation step now takes about 3 s plus the ESA612's own switching, instead of 5 to 6. The standard sets no minimum time.

## A rerun keeps the first test's results and files (05/11/2026)
A rerun the same day has the same serial number, model and date, so its PDF and Ansur record would have had the same names as the first test's and replaced them in Saved reports (and in a folder). Now the rerun's files end "(rerun 2)" (3, 4… for more): `FP5-6A036789 - BeneHeart D30 05.11.2026 (rerun 2).pdf`. Saved reports lists the two as separate tests (the second shows "· rerun 2"); Previous tests already kept each run on its own.

## Mindray BatteryFeed 20 charger station template (06/11/2026)
File `Mindray BatteryFeed 20 Charger Station - Test Bench template.json` (made by `tools/make-batteryfeed-template.mjs`, in the Defibrillation group; found by "charger", "BatteryFeed", "D30 battery" or "D60 battery"), 12 steps, from the BatteryFeed 20 Instructions For Use V1.0 (Class I, IPX1, AC 100–240 V 50/60 Hz or DC, two bays for BeneHeart D30 / D60 batteries, no applied parts). Visual inspection (cords, case, contact pins looked at and not touched, stoppers, labels); ESA612 block: mains voltage, AC cord earth continuity ≤0.2 Ω, earth bond from the AC socket ≤0.1 Ω (skip if there is no accessible earthed metal), insulation mains–earth and mains–accessible non-earthed parts (DC socket metal and foil on the case) over 1 MΩ, touch current 100/500/500 µA, earth leakage 5000/10000 µA (AS/NZS 3551:2012+A2); then power-on and indicators (power green, self-test, status off; DC input N/A unless a DC supply is on hand), charging bay 1 and bay 2 (click-in, charge indicator yellow or green, status off, latch release) and finish. The text layer of the PDF lost digits 3–9, so the DC voltage range, current and charging time are not used; the unit's label gives the ratings. Not checked on a real unit: whether the case has an accessible earthed part, and the best place to clip the red lead for the accessible-parts tests.

## Rerun keeps all the past results as they were (06/11/2026)
**Rerun test** no longer starts blank: the new test begins with every result of the last one kept exactly as it was (each step's status, the readings, the checklist answers; the same steps, so a template changed since is not mixed in; Reload template brings it in), and opens on the first step that did not pass (the first step if all did). The finished test is not touched (it stays in Previous tests, and its report files keep their names; the rerun's are "(rerun N)"). Redo any step from the step list; the rerun's own summary, PDF and Ansur record then show the kept results with the redone ones replaced.

## Connecting again after the device dropped out (06/11/2026)
A device that dropped out on its own (switched off, cable knocked, USB reset) left its port open in the browser, so connecting again failed ("port in use") until **Disconnect** was pressed and the device connected again. The bench now does that itself: a dropped device's port is closed at once; connecting (the Connect and Reconnect buttons, and the automatic connect when a test step needs the ESA612) first closes any earlier hold on the port and any device that stopped answering, and if the browser still says the port is open it closes it and opens it once more. No goodbye commands are sent to a device that is gone, so this does not wait on timeouts.

## Saved reports: add your own files (06/11/2026)
**Saved reports** has an "Add your own files" box (like the Ansur PVT Report Builder's): drop Ansur records (.mtr), PDFs or results files (.json) on it, or **Choose files**, or **Open a folder…** (the folder and one level inside it). They are kept on this laptop with the bench's own, ticked, marked "Added by you", and can be attached to a Simpro job, downloaded or removed like the others; an Ansur record with no PDF gets one made when it is downloaded or attached. An Ansur record is read for its serial number, model, customer, template and test date (`mtrMeta` in `reports.js`), so it is listed under the right customer and day; a PDF is told apart by its name ("serial - model dd.mm.yyyy"). Files over 30 MB, other file types, and files that are not what their name says are refused with a reason. An added file never deletes a copy the bench saved. Not included: the Ansur builder's signature block.

## Saved reports: by device model, tested totals, downloaded, more colours (06/11/2026)
- **Sort by → Device model** (A to Z, "No model recorded" last).
- **Each model in its template's colour.** The bench (kept loaded behind the Saved reports tab) answers `chs-bench:model-colours` with the highlight colour the signed-in engineer gave the template that fits each model (`Layout.bestFor`, the same match as "Test this device"), plus the colour table (`HL_HEX`). Model headings, the totals table and each test's left edge use it; a model that fits no single template, or whose template has no colour, stays plain.
- **More highlight colours** for templates (Arrange templates): Teal, Aqua, Lime, Yellow, Pink, Magenta, Brown, Navy, Indigo, beside the six before (15 in all).
- **Tested totals per customer and model** (open by default, follows the filters): devices (different serial numbers), tests (a rerun or a later test of a device counts as another test), how many were downloaded and how many sent to Simpro, with a total.
- **Downloaded or not:** every test says "Downloaded" (hover for when) or "Not downloaded"; **Not yet downloaded** filters. A test counts as downloaded once any of its files was saved to a folder, downloaded as a zip, or downloaded on its own from the list; saving a file again makes a new, not-downloaded copy. (Files the bench itself saves to a folder from the test summary are not counted: Saved reports doesn't see those.)

## PDF report like the Ansur PVT Report Builder's; Simpro gets only PDFs; PDFs in their own folder (06/11/2026)
- **The PDF report** (`ReportPdf` in the bench) now has the Ansur PVT Report Builder's layout: logo top right, the title **Performance Verification Test Report** (not the template's name; "AS/NZS 3551" under it), the Test Passed / Failed / Incomplete banner with the date and time, **Device under test**, "Standards performed", **Test equipment** (safety analyser, patient simulator, applied parts), **Signatures** (Tested by / Date; the engineer's signature saved in the Ansur builder on this PC, else their name in a handwriting font; off if "Add signature block" was switched off there), then **Results** one block per test with Item / Result / Limits / Status, and the same footer and fonts (Ω and ≤ in the Symbol font). The simulation warning is kept. Applies to every PDF the bench makes: Save, Download, Saved reports and the ones made on the spot. The template name is now only in the file's properties.
- **Attach to a Simpro job sends only the PDFs** (a PDF is made for a test that has only a results file or Ansur record); the button says "Attach N PDFs".
- **Downloaded PDFs go in their own folder:** "PDF reports" inside the folder chosen, or in the zip; the Ansur records stay beside it. Same for the bench's own Download.

## Fold groups, colour whole groups, colour in the template editor, defib colours in Saved reports (06/11/2026)
- **Groups fold and open** (the little arrow on a group heading, plus Collapse all / Expand all) on the Run a test page and in the Templates list of Build a test template. Kept on this PC per person; a search shows everything it finds; in Templates the group of the template being edited stays open.
- **Whole device types can have a colour:** Arrange templates puts a colour selector on each group heading. Its templates take it unless the template has its own colour, or this engineer's own choice for it, which win. "No group colour" set by an engineer beats the team's. Group colours are part of the layout, so Publish as team layout shares them. The group's heading and its templates in Build a test template show it too.
- **Build a test template has a Colour selector** (replacing the Highlight tick): Same as its group, No colour, or any of the 15 colours. It is saved in the template (`color`, with `highlight` kept for older benches), so it travels with the shared file. Arrange templates' per-template selector gained "Group or template colour".
- **Defibrillators had no colour in Saved reports** because "BeneHeart D30" fitted two templates equally (the D30/D60 defibrillator, and the BatteryFeed charger that covers "D30 battery"), so the match gave up. A template that lists the model itself (D30) now beats one that only covers a part of it, and when templates still tie, the model takes their colour if they share one. The same match is used by "Test this device" links.

## Delete a template: this browser, or permanently from the shared folder (06/11/2026)
Delete on a template in the shared folder now asks which: **Delete from this browser** (as before: it comes back when the folder is next loaded) or **Delete permanently for everyone** (Chrome or Edge with the folder connected: asks for write access, then deletes the file from the shared SharePoint folder; other benches drop it when they next load the folder; OneDrive's recycle bin may still hold it). Templates that came with the hub (Firefox) can only be removed from the browser. A copy in the repo's `apps/testbench/templates/` is removed with `tools/sync-templates.mjs`.

## Saved reports: no "rerun" label; a device with parts takes its device type's colour (06/11/2026)
A test's title no longer says "· rerun N" (the files keep their "(rerun N)" names). A model recorded with parts, such as "D30, MR6502 Internal Defib Paddles", is coloured by whichever comma-separated part is a device type (the whole name is tried first, then each part), so it takes the colour of the D30/D60 template.

## Saved reports: progress bar while saving (06/11/2026)
Saving or downloading shows a bar with "N of M done, K left". Each file also gets three tries, with the "PDF reports" folder looked up again each time (a failure on one file, such as a file name that is too long, still doesn't stop the rest).

## Save goes straight to the remembered folder (06/11/2026)
The browser's folder window can take a long time to open (a synced OneDrive folder in particular), so Saved reports' **Save to …** and the bench's **Download** now remember the folder chosen and write straight into it next time (at most a quick "allow" prompt from the browser, never the folder window). The first time, or when the remembered folder can't be used any more, the folder window opens as before; **Other folder…** (beside both buttons) chooses a different one. The button names the folder: Save to “Reports”.

## PDF report: the bench's own layout again, titled Performance Verification Test Report (06/11/2026)
The report is back to the bench's own layout (Test record overline, the green banner, the details table, numbered tests with Item / Result / Limit / Status, the printed-by footer), and the only change from before is the title: **Performance Verification Test Report** replaces the template's name above the banner (the template's name stays in the file's properties and the footer). The Ansur PVT Report Builder layout tried earlier the same day is gone.

## Ansur PVT Report Builder makes the same PDF as the Test Bench (06/11/2026)
The Ansur PVT Report Builder (/ansurtopdf/) now lays its PDFs out exactly like the Test Bench's: Test record, the title **Performance Verification Test Report**, the colour bar, the Test passed / failed banner, the details table (asset number, testing company and the rest in the same order), numbered tests with Item / Result / Limit / Status, and the footer (both footers now read "Connected Healthcare Systems · printed …"). Checked by running one Ansur record through both. The layout code is the same in both files, and a test in `bench-tests.test.mjs` compares them line for line, so a change to one has to be made in the other. The Ansur builder's signature block is gone with its old layout (its controls are hidden; the signature code is still in `builder.js`).

## Orders: how many of each model, counted across engineers (06/11/2026)
A new **Orders** tab (beside Test Bench and Saved reports) for large jobs. **New order**: the Simpro job (picked with the same finder as Attach, or just its number), the customer, how many of each model ("15 D30, 2 D60") and the date to count tests from. The order then shows a progress bar and a table per model (needed, tested, passed, failed, to go), the tests so far with who did them and when, and warnings for devices of a model not on the order and tests left incomplete. **Close order** asks if devices are still to go; **Review and attach PDFs** opens Saved reports on the order's devices with its job already chosen.
- **Any engineer, any laptop:** a finished test counts toward an order when it was started against it (the new **Order** selector under the device details on the bench, which offers the open orders, chooses the one that fits the customer typed, and keeps your choice), or, with none chosen, when its customer matches the order's (a name inside the other counts: "Waikato" and "Waikato District Health Board") and it finished on or after the start date. A test for another order never counts. The count uses the shared finished tests, so nothing is copied and nothing needs entering twice.
- **A device is a serial number:** its latest finished test counts (a retest or rerun replaces the earlier one); a test left incomplete doesn't count yet; "D30" counts "BeneHeart D30" and "D30, MR6502 Internal Defib Paddles" (whole words, longest name first).
- **Rules: not yet published.** `benchOrders` (new) and an optional `order` on `benchTests` are in `rules/firestore.rules` and must be pasted, whole, into the Firebase console (Firestore → Rules → Publish) before orders work; until then the Orders tab says so, and tests still share (without the `order`, so they count by customer). `rules/tests/orders-rules.test.mjs` covers them; the emulator wouldn't start on this PC (Java), so run `npm test` in `rules/` first.

The orders rules were published in the Firebase console on 6 Nov 2026 (confirmed by Jonathan); the emulator tests in `rules/tests/orders-rules.test.mjs` have still not been run.

## Orders form: a row for each model; Simpro job search looks in descriptions and notes (06/11/2026)
- **New order** now has a row for each model, with a **Device model** field (suggests models already tested) and a **Quantity** field, a spare row to type into, and × to remove a row. A model with no quantity is named when saving. (It was one line, "15 D30, 2 D60".)
- **Simpro job search** (Attach to job in Saved reports, New order, and the Ansur PVT Report Builder) now looks for the text **anywhere** in the job's name, description, notes, site and customer, not only at the start of the name, so a unit's serial number that is only in a description or a note finds its job. Each field is searched separately; if Simpro won't search the notes the picker says so when nothing is found (this couldn't be tried against the live Simpro from here: the name, description, site and customer searches are the same kind as the serial search in Service Orders, which works).

## Read again looks the serial up by itself (09/11/2026)
After **Read again** (or any re-read of the asset list), the serial number already in the form is looked up straight away, so the Found / Missing alert and the filled-in details come back without typing it again (`Sheet.relookup`). Not while a test is running (the form is hidden then).

## A refresh in the middle of typing brings you back to the device (09/11/2026)
While the Device under test form is open, the template picked and everything typed (and the order chosen) is kept on this PC as it is typed (`Draft` in the bench page). When the page opens again, a refresh or a reload for an update, the bench goes back to that template with the details filled in, looks the serial up in the asset list again, and says "Back to where you were". It is dropped when the test starts, when you go back to choose a template, or after twelve hours, and it never replaces a test in progress. If the templates are still loading it tries again after three seconds.

## Remove works on every ticked test (09/11/2026)
**Remove** was greyed out for a test that only had its results file (the Include choices are PDF and Ansur record by default, so such a test had "no files" and could never be removed, downloaded or not). It now removes every file of the ticked tests whatever Include says, and the confirmation names the tests and the number of files.

## Saved reports lists everyone's tests (09/11/2026)
Saved reports kept files only on the laptop that made them, so two engineers on one order could each attach only their own. It now also lists the tests other engineers have finished (the shared finished tests, the same ones Orders counts), marked "Tested by Peter", with their report and Ansur record "made when needed". Tick them like any other: on **Attach** (PDFs only) or **Save/Download** the bench fetches the whole shared test, keeps it here as a results file and makes the PDF (and Ansur record) on this laptop, with the same layout as any other. A test this laptop already has files for is listed once, not twice. They filter, search, sort by model and count in the totals like the rest, and **Orders → Review and attach PDFs** now includes the whole team's tests for the order.
- **Not shared:** whether a test has been **sent to Simpro** or **downloaded** is still per laptop, so a test Peter already attached shows "Not sent" here; attaching it again is harmless (Simpro says it is already on the job). **Remove** only clears files on this laptop; a shared test is removed by whoever shared it (or an admin) under Previous tests.
- Tests that were too big to share, or finished before sharing was switched on, exist only on the laptop that ran them.

## Shared tests can be removed from Saved reports (09/11/2026)
Tests listed from the shared finished tests had no files here, so **Remove** was greyed out for them, and a test whose files had been removed earlier came back as a shared one that couldn't be removed again. **Remove** now works on them: the shared test is only **hidden from this list on this laptop** (nothing is deleted: it stays under Previous tests and counts in Orders for everyone), and the confirmation says so. Removing a test's files here also hides its shared copy, so it doesn't reappear as "made when needed". **Show the N shared tests you removed again** brings them back. (Deleting a shared test for everyone is still done from Previous tests, by whoever shared it or an admin.)

## Not found: add the device to the asset list as a pending row (09/11/2026)
Under the red **Not found** box the bench (inside the hub) offers **Add to the asset list…**. The form is filled from the start screen (serial, manufacturer, model, CHS asset number, ward), from another device of the same model in the list (device type, description) and from the sheet picked (its most common Site ID). The hub (`section.jsx`, `newequip/from-bench.js`) works out the New equipment customer (remembered per file name on the laptop, else the only name match on the report's customer or the file name, else chosen), checks the serial isn't already pending, writes `pendingAssets` (waits on the laptop when offline) and logs one activity line. The row then shows on the New equipment page to paste or send through Asset Sync. The bench still writes nothing into the workbook.

## Saved reports: update the job, and sync the loaded asset list to Simpro (09/11/2026)
- **Update the job** (under the Attach row, once a job is chosen): add **notes** (to the end of the job's existing notes, re-read first, so nothing is overwritten), set its **stage** (Pending, Progress, Complete, Archived) and **status** (the company's own list), as the Ansur report builder does. The job's current stage and status are shown. One button does both: "Attach 3 PDFs to #209653 and update it", or just "Update #209653" with nothing ticked. Each change is its own request, so one Simpro refuses doesn't stop the others; an open job is locked in Simpro (422), and the message says to close it. Needs a connection and Simpro access.
- **Read it again and sync to Simpro…** (the Asset list row): the asset list loaded in the bench is read again first, then handed to Simpro Asset Sync, which opens on it. Asset Sync reads Simpro and previews what would change; nothing changes in Simpro until Apply is pressed there (the same hand-off the New equipment page uses). The bench tells Saved reports which list is loaded (`chs-bench:sheet-state`); the hub asks for the file with `chs-bench:get-sheet`, answered by `chs-bench:sheet-file`. If the bench needs your OK to read the file again, the row says to click Reconnect on its asset list bar. The page changes to Asset Sync, so a test in progress is kept by the bench's autosave and offered back.

## One test for a set of devices (09/11/2026)
A test often covers several devices (a monitor with its dock and handle, a set of modules), but the bench took one serial number, so
the others looked untested on New equipment and couldn't be added from Not found. The start screen now has **Other devices in this
test**: one line per extra device (serial number, model, asset #), each looked up in the asset list by itself. One report lists them all
(Device 2, 3… after the main device's details, in the PDF and the Ansur record); they can be corrected under Device details.
- **Stored** on the test as `run.devices = [{ serial, model, asset }]` (results file too, as `devices`).
- **Shared:** `benchTests.serial` holds every serial joined by " + " (`serialsOf`, `splitSerials` in `src/bench-tests.js`). The
  Firestore rules allow no new field, so nothing needs publishing. New equipment (`benchByUnit`, `reportsByUnit`) and Saved reports
  (`filterGroups`) split it; file names use the main device's serial.
- Not checked on the live hub with a real asset list: the hub's Add to the asset list… for an extra device uses the same path as the main one.

## Model and type drop-downs (09/11/2026)
So a model or device type is spelt the way the asset list already spells it:
- **Add to the asset list…** (bench) and **Record an asset** (New equipment): Device model and Device type (and Manufacturer on New
  equipment) drop down the values the customer's list already has; any other value can still be typed. Picking a model the list has
  fills in its device type, description and manufacturer where those are still empty (`choicesFor`, `fillFromModel` in `pending.js`).
- The start screen's **Model** box (and the other devices' Model boxes) drops down the template's models, then the asset list's.

## An order closes when its Simpro job is Complete (10/11/2026)
Orders only closed when someone pressed **Close order**. Now the hub closes an open order by itself once its Simpro job's stage is
**Complete** (or Archived): each open order's job is looked up once each time the hub opens with Simpro access (online, signed in), and
again straight after the job's stage is changed from Saved reports → Update the job. Only the order's own job closes it: the same job
number in the Simpro company chosen, and a customer that agrees with the order's (`jobClosesOrder` in `src/orders.js`). It is recorded
as closed by whoever's hub noticed, with one activity line; **Reopen** still works. Also fixed: **Review and attach PDFs** on an order
now finds a set's report by any of its serials.

## "Sent" counts what Simpro already has, from anywhere (10/11/2026)
A test showed **Sent to #job** only when its file went to Simpro through this laptop's hub, so reports attached from another laptop, by
another engineer, or straight in Simpro stayed **Not sent**. Now the hub reads the job's attached files (`listJobFiles`, a new read-only
route in the Apps Script proxy: GET `/jobs/{id}/attachments/files/`, plain query) and every test whose file is there (same serial, same
test day, from the file name "SERIAL - model dd.mm.yyyy") shows as sent to that job. It looks when a job is chosen in Saved reports
(including from an order's **Review and attach PDFs**), and for each open order, and each order closed in the last 30 days, when the hub
opens with Simpro access. Kept on this laptop in localStorage `testbench.onJob` (`addOnJob`, `withOnJob` in `src/reports.js`).
Also: a results file never goes to Simpro, so it no longer keeps a sent test "Not sent".

## Start-screen defaults, and every serial in a set's file name (10/11/2026)
- Empty **Manufacturer** starts as Mindray, **Testing company** as CHS, **Testing engineer** as the engineer signed in to the hub (the
  hub sends `meName` with `chs-bench:shared-list`; kept in localStorage `chsBench.engineer` for offline). Replaces the built-in name.
- A set's files are named with every serial, comma separated ("AA3F46248926, AA3D58264234 - N1 Handle 10.11.2026.pdf"); past about
  110 characters the rest become "and N more" (Simpro takes 180). `splitSerials` reads ", " as well as " + "; shared tests' files are
  named the same way (`sharedFileBase`).

## Masimo templates and the N1 set (10/11/2026)
Made by `tools/make-masimo-n1-templates.mjs` from the CHS Ansur templates carried in completed records; copied into the SharePoint Templates folder.
- **Masimo Rad-97** (12 steps), **Radical-7** (10), **Root** (17), **Rad-G** (9), in their own group Promed, `manufacturer: Masimo`. Each follows its Ansur
  template: visual; ESA612 block; SpO2 on a healthy finger (Pleth and PR shown, alarms) with the Ansur limits (94–101 % Rad-97 / Radical-7 / Rad-G,
  95–100 % Root); Rad-97 touchscreen gestures, NIBP (module vs manometer ≤3 mmHg, leak ≤6 mmHg, overpressure) and battery; Root temperature,
  NIBP (≤3 mmHg, ≤6 mmHg/min, release ≤15 s), SedLine / O3 and battery capacity ≥4000 mAh; Rad-G simulator at 95 % (94–96 %), temperature,
  battery, touchscreen and speaker.
- Electrical: Rad-97, Radical-7, Root Class I (PE 0.2 ohm; Rad-97 / Radical-7 insulation mains–PE only, as in Ansur; Root all five, mains to
  applied parts over 1 Mohm); Rad-G Class II on its charger (Ansur "CL2"): insulation mains–accessible parts, no PE or earth leakage. Enclosure
  100/500/500 µA. **Where they differ from Ansur:** earth leakage 5000/10000 µA (B11.6, as the other templates; Ansur Radical-7 and Root had
  500/1000); applied parts **type BF** on RA (the records' ESA612 module measured BF; some Ansur templates also listed CF limits 10/50 that were
  never applied) — for Jonathan to confirm against the Masimo labels; patient auxiliary current left out (no bench step).
- **Mindray N1 with N1 TDS and N1 Handle** (23 steps): the N1 set as one test (TDS and Handle under "Other devices in this test"); CF "SpO2, ECG, Temp"
  on RA; mains lead on the TDS; five insulation tests, enclosure, earth 5000/10000 µA; ProSim ECG / paced / resp / temp / IBP steps copied from the
  Patient Monitor template; SpO2 95–100 % and NIBP; sidestream CO2 (skip if not fitted); a new TDS and Handle check (docking, power and charging,
  handle latches; not in the Ansur template); network, battery, production test.
- **Manufacturer per template:** `manufacturer` on a template (Templates page field) fills an empty Manufacturer box instead of Mindray. Switching
  templates swaps a value that was only the last template's default; anything typed is kept.

## Print from Saved reports (10/11/2026)
- **Print** prints the report (PDF) of each ticked test: several are joined into one PDF (pdf-lib, loaded only then), so there is one print
  dialog. A report is made first for a test that has only its results file or Ansur record, as for attaching. `src/print.js`.
- **Print as booklet**: the browser's print dialog has no booklet option (that is Acrobat's), so the hub lays the pages out itself: two to each
  side of a landscape sheet of the same paper (A4 reports become A5 halves), in fold order, padded with blank pages to a multiple of 4.
  Print on both sides, flipping on the short edge, and fold. Logged with a count only.

## Other engineers' tests are hidden until looked for (10/11/2026)
Saved reports and the bench's Previous tests no longer list everyone's finished tests. They show this laptop's tests and the signed-in engineer's own
(from any laptop). Another engineer's tests appear when: you **search** (Saved reports: serial, model, customer, date; Previous tests: also the engineer's
name), you open Saved reports from a Simpro Asset Sync list (its devices), you tick **Include other engineers' tests**, or you **choose a Simpro job** in
Saved reports — then every test for that job is listed whoever ran it (tests started against that job number, and tests an order for that job counts by
customer), so the job can be closed and the reports attached. A line says how many are hidden. Nothing is deleted or changed in Firestore, and Orders
still counts everyone's tests. `sharedGroups` now carries `order` and `rawCustomer`; `Reports` takes `orders`.

## Free up storage: clear the stored details of tests already sent and downloaded (10/11/2026)
Each shared test keeps its whole record in `benchTestData` (about 50–100 KB). Saved reports now shows **Free up storage: clear the stored details of N tests
already sent and downloaded** when this laptop holds the files of tests the signed-in engineer ran (matched by start time) and each is downloaded and on
a Simpro job. After a confirmation it deletes those `benchTestData` documents and sets the one-line `benchTests` summary's `size` to 0 (`clearTestData`):
the summary stays so Orders still count the test and **no rules change is needed**. A test with `size: 0` is no longer listed in Saved reports or Previous
tests (nothing to make a report from); drag its results file or Ansur record into the bench or Saved reports to open it again. Only your own tests (or an
admin's, by the rules) can be cleared. **It also happens by itself**: while the hub is open, signed in and online, section.jsx clears every test that
qualifies (`clearableIds`, each tried once per page load), so the button only shows what that could not clear. Logged with a count only.

## "Sent to" and "Downloaded" shared between laptops; a storage panel (10/11/2026)
- **Shared status.** Which Simpro jobs a test's report is on and when it was downloaded were known only to the laptop that did it. Each laptop now writes
  what it knows to `benchTestStatus/{testId}` (`sentJobs`, `downloadedAt`, `updatedBy`, `updatedAt`; `src/bench-status.js`, `bench-status-firebase.js`) and
  every laptop reads it, so a test Peter attached shows "Sent to #job" on everyone's list, tests made on demand from another engineer's test included.
  Matching is by the test's start time (`meta.testedAt` on a laptop's files = the shared test's `started`). Any Bench team member may write a status
  (it is bookkeeping, and whoever attaches or downloads is the one who knows). A write is one line to the activity log, with a count only.
- **Clearing uses it.** A test of yours is cleared when its status says on a job and downloaded, or (before the rules are published) when this laptop's own
  files say so. It no longer needs the laptop that holds the files: any of your laptops that opens the hub clears it.
- **Storage panel** at the foot of Saved reports: tests stored for everyone and their size, how many were cleared, yours still stored, ready to clear,
  waiting to be sent and downloaded (and how many of those are over a year old), with the Free up storage button.
- **Rules: NOT YET PUBLISHED.** `benchTestStatus` is new in `rules/firestore.rules`: paste the whole file into the Firebase console (Firestore → Rules → Publish).
  Until then the status is refused, each laptop shows only what it knows itself (as before) and nothing else breaks. Tests for it and for clearing a
  record are in `rules/tests/bench-rules.test.mjs` (run by the Rules tests workflow on the pull request).
- **CI.** The Rules tests workflow already ran every rules test file, orders included, on the emulator; its failure on 9 Nov was a syntax slip (an unescaped
  apostrophe) in `pending-rules.test.mjs`, fixed here.

## Customers tab: the New equipment page moved into the Test Bench (11/11/2026)
- **New Customers tab** beside Test Bench, Saved reports and Orders. It is the old New equipment page's body, unchanged in behaviour: the customer
  picker (add a customer, set its **Asset list** and **Reports folder** links with Edit links), **Recorded assets** (rows not in the workbook yet,
  Copy / Download .csv / Preview in Simpro), and the asset list with each unit's bench test and report. Code: `src/newequip/Customers.jsx`.
- **`/new-equipment/` now only forwards** to `/testbench/?tab=customers` (old links, bookmarks and the Service menu entry keep working).
- **Test this device** from this tab hands the device to the bench and switches to the Test Bench tab in the same page (`open-device.js`), so a test in
  progress and the USB link are not lost (the old page reloaded `/testbench/`).
- The bench's "Not found → Add to the asset list…" now points at the Customers tab. No data, rules or storage changed.

## Dragging a step to another template (18/11/2026)
- A dragged step used to carry only its position ("step 14"). Dropped into another template (another bench window), that template's own
  step at that position was moved instead. Now the drag carries the step itself, its template and its window: dropped in the same template it
  moves; dropped in another template (another window's canvas, or on a template's name in the Templates list) a copy is added (new id, photos
  and settings kept, the source's applied-part groups if the template has none, model limits dropped if the template lacks those models).

## IBP zero step (18/11/2026)
- New "IBP: zero" step (ProSim custom commands `IBPS=1,+000`, `IBPS=2,+000`, then "channel 1 / 2 zeroed on the monitor", channel 2 N/A on a
  one-channel monitor) right before the IBP static-pressure step, so IBP is zeroed without leaving remote mode (the ProSim has no IBP zero
  command; its own Zero is a 0 mmHg static). Added in SharePoint to Patient monitor, Patient Monitor and OR Modules, the N1 set, D30-D60 (D60
  only) and the IBP Module (whose static-pressure check is still typed by hand). Only lines were added to those files.
- The four Masimo templates had lost `manufacturer: Masimo` (saved from a bench tab opened before 10 Nov, which didn't know the field): put back.
- Synced every template from SharePoint. The BatteryFeed template was saved from the bench (blue highlight), which gives steps fresh ids, so its
  test now matches steps by title. "Patient monitor.json" (an engineer's own template, earth leakage 500/1000 µA) is checked for structure only.

## Testing engineer on every template (18/11/2026)
- "Patient monitor" (an engineer's template started from the built-in sample) had no Location, Testing company or Testing engineer, so the
  start screen and Device details had nowhere for them. Added in SharePoint (lines added only). The built-in samples and a "New template" now
  start with the same fields as the other monitor templates. A test checks every shared template has Testing engineer.

## Mindray Vetal 3 Veterinary Monitor template (18/11/2026)
File `Mindray Vetal 3 Veterinary Monitor - Test Bench template.json` (made by `tools/make-vetal3-template.mjs`), 16 steps, in a new group
**Vet patient monitors**. From the CHS Ansur template "SN-Vetal 3 AS-NZS 3551 EST and PVT" (record AW2-58004046A, 17.12.2025), performance per
the Vetal 3 service manual 5.4.1–5.4.6: visual (6 items, battery); mains, PE, insulation mains–PE, enclosure, earth leakage, patient leakage,
MAP normal and reversed; self-test; ProSim ECG 80 bpm (79–81) and square wave (95–105 % of the scale), respiration 40 rpm (38–42), temperature
37.0 °C (36.9–37.1, two channels); typed SpO2 (95–100 %), NIBP at 50 (47–53) and 200 mmHg (197–203), CO2 leak (max 10 ml/min) and accuracy
(5.7–6.3 %). **Differs from Ansur:** PE 0.2 ohm added (Ansur had none for this Class I monitor); enclosure 100/500/500 µA (Ansur's were
swapped, 500/100/500); earth leakage 5000/10000 µA (B11.6; Ansur 500/1000); applied parts CF on RA as for the Mindray human monitors (Ansur
measured patient leakage as type B but MAP with CF limits) — for Jonathan to confirm against the label.

## Mindray ePM12 Patient Monitor template (18/11/2026)
File `Mindray ePM12 Patient Monitor - Test Bench template.json` (made by `tools/make-epm12-template.mjs`), 24 steps, group Monitoring. From the
CHS Ansur record AC6-69082858 (30.09.2026), which used the generic "Patient Monitor AS-NZS 3551 EST and PVT" template (as the N1 set): visual;
ESA612 block with five insulation tests, earth leakage 5000/10000 µA (B11.6), CF "SpO2, ECG, Temp" on RA; ProSim ECG, calibration, paced,
respiration and temperature (copied from Patient Monitor and OR Modules); IBP zero, static 200 mmHg, ART wave 120/80 and LV wave 120/0 on both
ProSim channels (as the engineers set up in their Patient monitor template); SpO2 (finger, 95–100 %) and NIBP; sidestream CO2 (skip if not
fitted); network, battery and production test. `IBPP` (dynamic pressure) is from the ProSim 8 manual; first used on the real ProSim 18/11.

## ProSim as a pressure gauge; Vetal 3 SpO2 and NIBP on the ProSim (19/11/2026)
- New simulator step **Pressure gauge (ProSim)** (`ps_gauge`): sends nothing; while it is on screen the bench reads the ProSim's pressure
  (`PRESSX`, about once a second, kept out of the log) and shows it large, above the typed monitor readings. For static NIBP accuracy checks
  with the ProSim as the reference gauge: the monitor's accuracy mode and a hand bulb make the pressure; the ProSim's own pump (`PS`/`PST`)
  stays blocked. The simulated ProSim answers `PRESS`/`PRESSX` with a slowly rising pressure. Not yet tried on the real ProSim.
- Vetal 3 (in SharePoint, kept the engineer's edits): NIBP accuracy (5.4.4) is a gauge step (monitor reading with the ProSim at 50 mmHg,
  47–53; at 200 mmHg, 197–203). SpO2 is a ProSim step (97 %, Mindray type, 95–100 %), as the engineer had already set it.

## Buttons that seemed not to work (19/11/2026)
- While the device was powered from the ESA612 outlet (after the electrical tests, to charge), the power button was rebuilt on every current
  reading, so most presses on its icon were lost (1 in 6 got through in a test; now 6 in 6). Only its text changes now.
- Next step, Back, Skip and changing step no longer do nothing without a word while a measurement or the electrical safety sequence is
  running: they say to wait and write a line in the Log ("… waited: …"), so a stuck state shows up in a copied log.
- Stop test says "Stopping the measurement…" if the ESA612 takes more than a few seconds to finish, instead of looking dead.
- After marking a reading N/A the cursor no longer goes back into that empty box.

## Ansur records froze Ansur's test guide (25/11/2026)
- The `.mtr` the bench saves opened in Ansur 3.1.4 and printed fine, but stepping through it (Test → Start Test, then Next) froze Ansur
  ("Not Responding") at Mains voltage: a list of readings with no limits was written with no limit entries at all, which Ansur never does.
- Every reading in a numerical list now gets a limit entry as Ansur writes them; a reading with no limit carries only its unit. No limits
  were added or changed. Checked by stepping a Vetal 3 record through to the end in Ansur.
- Records saved before this still freeze in the test guide (viewing, printing and Export to PDF are fine): download them again from
  Previous tests, or repair them.

## Zero the earth lead from a failed result (19/11/2026)
When protective earth resistance fails in the auto sequence and the lead wasn't zeroed (the default), the failure box has a **Zero lead and re-test** button: it asks for the red lead on the ESA612 null post, zeroes it (`IDLE`, `ERES`, `ZERO`, as the "Zero the test lead" setting does) and measures again. The ESA612 stays in remote mode. The setting itself is unchanged (off by default).

## Rad-97: NomoLine capnography step (19/11/2026)
The Masimo Rad-97 template has a **Capnography (NomoLine)** check after SpO2, from the CHS Ansur template "Rad-97 Nomoline AS-NZS 3551 EST and PVT" (record 1.10.2021): the LEGI connector shows steady green; breathing into the sampling line gives a valid CO2 waveform and values; blocking the line gives an occlusion alarm with the LEGI connector flashing red. Skipped on a Rad-97 without CO2. The plain Rad-97 Ansur template (used for the 2025 records) has no CO2 test.

## Ansur import sets templates up the CHS way (20/11/2026)
Templates → Import of an Ansur .mtt / .mtr now opens a review before saving (`ansurReview`, with the pure functions `ansurCleanName`, `ansurLimitIssues`, `ansurProsimSuggestions`, `ansurDuplicates`, `ansurApplyReview` next to `ansurToTemplate`):
- name without the serial, standard and date, prefixed with the make from a record (`info.manufacturer` / `info.model`; never serial, customer or engineer); group; manufacturer; the CHS device details;
- applied part types (B / BF / CF);
- electrical safety limits against AS/NZS 3551 as the templates use it (PE 0.2 Ω; insulation mains–PE and mains–non-earthed 1 MΩ, the others recorded; enclosure 100/500/500 µA; earth leakage 5000/10000 µA, B11.6) and a protective earth test added for a Class I device that has none. Each is **AS/NZS 3551** or **Keep Ansur**; both lists go in the description ("Changed from Ansur", "Kept as in Ansur … for Jonathan to confirm");
- typed checks to ProSim steps by title or by Ansur section ("5.4.1 ECG Test and Calibration: HR Value"): ECG → normal sinus at the middle of the HR limits, respiration, SpO2 (97 %, probe from the make; unticked when measured on a finger), NIBP → pressure gauge, IBP static, temperature (unticked for IR / ear). The first reading becomes the monitor check, the rest and the items stay as extra checks; sections left typed are gathered in their original order;
- a container repeated in the file (Vetal 3 has "Performance Testing" twice, the second with Temperature Channel 2) is left out, the fuller copy kept;
- optional save to the shared templates folder (`Shared.save`). **Import as it is** keeps the old straight conversion.
Checked in the preview with the Vetal 3 (17.12.2025) and Rad-97 (11.07.2025) records: the Vetal 3 result matches the hand-made template's structure (PE added, limits corrected, ECG/resp/NIBP gauge/temp as ProSim steps, SpO2 typed, CO2 typed). Saving to the shared folder goes through the existing Save to shared folder code, not tried from the review here.

## Sidestream and Microstream CO2 modules: electrical safety (24/11/2026)
The CHS Ansur template "Side Stream CO2 module AS-NZS 3551 PVT" (records for a Sidestream module and Microstream CFF65523043, 30.07.2026) runs the Class I AS/NZS 3551 sequence with the module in its monitor; the Sidestream template had left it out. Both templates now have it, after the visual inspection: mains; PE 0.2 Ω; insulation mains–PE 1 MΩ, applied parts–PE recorded, mains–applied parts 1 MΩ (Ansur no limit; as on the CO2 + O2 module, B9.3); enclosure 100/500/500 µA; earth leakage 5000/10000 µA (B11.6; Ansur listed 500/1000 and 5000/10000); patient leakage and mains on applied parts (normal polarity) for applied part "CO2", type BF, on RA. The mains step says to fit the module in a monitor and plug the monitor into the ESA612.
- **Mindray Sidestream CO2 Module**: edited in SharePoint in place; Testing company added to the device details.
- **Mindray Microstream CO2 Module** (new, Modules): the same, with the Microstream leak test from the CHS CO2+O2 module Ansur template (bend the sample line; flow under 10 ml/min and a CO2 purging error), since CHS tested the Microstream module on the Sidestream Ansur template; accuracy 6.0 ±0.3 % with the calibration gas.
Also synced: "TM80 Central Charger", an engineer's template from the shared folder.

## ProSim 8: every setting, changeable while testing (25/11/2026)
- The simulator steps now offer every option in Fluke's ProSim 8 Communications Interface (rev 3.17): all rhythms (grouped), detection tests, both pacer chambers, ECG axis / ST / artifact, respiration wave, ratio, amplitude, baseline and apnoea, SpO2 perfusion, transmission, ambient light and probe types, NIBP volume and envelope shift, dynamic IBP, cardiac output. New steps: ECG detection test, IBP (dynamic), Cardiac output. A new setting left on "Leave as is" sends nothing, so existing templates send what they always did (a test checks every shipped template).
- While testing, each simulator step has **Change what is sent** (this test only; the template is not changed). Changing a setting pauses the step's timer and marks the step "Changed, not sent yet" until Send.
- A Custom commands step has an **Add a command** picker with every ProSim 8 command and its allowed values.
- Not verified on the real ProSim 8: see the "Every setting" paragraph in esa612-protocol-notes.md.

## Masimo Root with Radical-7 template (25/11/2026)
File `Masimo Root with Radical-7 - Test Bench template.json` (Promed), 18 steps: the Root and its docked Radical-7 as one test and one report (Root is the main device; the Radical-7 goes under "Other devices in this test"). Built from the Masimo Root and Radical-7 templates: the Root's electrical safety sequence and limits (from the Ansur "Root + Rad 7" template), set-ups naming the Root's mains lead, applied parts SpO2 / SedLine / O3 type BF on RA; SpO2 95–100 % as in the Root template (the Radical-7 template allows 94–101). New step "Radical-7 undocked": the Radical-7 template's battery checks plus undock/redock checks (no Ansur source). The Root's battery reading (min 4000 mAh) is the last step.

## Back from the front panel (25/11/2026)
- A device taken back to local control (a key pressed on the ESA612 or ProSim 8) is taken over again by the next command, without Disconnect and connect. Verified with the built-in simulator only. See esa612-protocol-notes.md.

## Add a device to a set after testing (25/11/2026)
**Edit details** (Device details) always has **+ Another device in this test**, so a device not entered at the start (a dock, a handle, a docked Radical-7) can be added during or after the test; it goes on the summary, report, results file and the shared serial field like one entered at the start.

## Device details on an old test are saved (25/11/2026)
**Edit details** on a test's summary page (a finished or stopped test, or one opened from Previous tests) now saves the change on the PC and shares a finished test again, so a device added after testing stays on it and its serial joins the shared line. Before, the change was only on screen. An imported results file or Ansur record is still only changed on screen. Reports already saved keep the old details: save the report again.

## Saved reports renamed when a device is added after testing (25/11/2026)
When **Edit details** changes the file name of a test whose report is already in Saved reports (saved automatically or with Save), the PDF and Ansur record are saved again under the new name, e.g. "2000240705, 1000353956 - Root 25.11.2026.pdf", and the hub drops the old-named copies (same test, same kind). A replaced copy forgets which Simpro job it was sent to, so send it again if it had been. A test saved before this change has no record of being saved: press Save once after editing. Files already downloaded or written to the Results folder keep their names.

## No "(rerun N)" in report file names (27/11/2026)
A rerun's PDF, Ansur record and results file are named like any other test's ("AB1 - A9 02.11.2026.pdf"); the "(rerun 2)" ending (05/11/2026) is gone. A rerun on the same day as the first test therefore has the same names and takes the place of the earlier files of that device in Saved reports; a folder save still asks Replace or Keep both. Files saved earlier with "(rerun N)" still read and group (`describeFile`). Test: `tests/testbench.test.mjs` (outName), `tests/reports.test.mjs`.

## Asset list bar shows while the list is read (27/11/2026)
The asset list bar on Device under test stayed hidden until the saved spreadsheet had been read at start-up. A read that never finished (a OneDrive workbook still downloading, for example) left no bar at all and no way to choose another list. It now shows "Reading the asset list…" with **Choose another** and **Stop using** straight away; a read overtaken by either is dropped. A list that is already loaded stays usable while it is read again.

## Show everyone's tests in Previous tests (30/11/2026)
Other engineers' shared tests were only listed when searched for. Under the table, **Show everyone’s tests** now lists them all the time (each marked "Shared by …"), and **Show only mine** hides them again. The choice is kept on that laptop (`prevAll` in the bench settings). Nothing changes in what is shared or who can read it.

## A rerun replaces the first test's files, even on a later day (01/12/2026)
Since 27/11/2026 a rerun on the same day has the same file names as the first test, so its report and Ansur record replace the earlier ones. A rerun on a later day was still named with its own day and sat beside them. A rerun now keeps the first test's date in its file names (`fileDay`, from the test it reruns), so it replaces the first test's files whatever the day. The date inside the report is still the rerun's.

## Ultrasound patient leakage for each probe (01/12/2026)
Patient leakage (and mains on applied parts, where the template has it) is now measured once for each probe in the ultrasound templates, as the probe test is: each step is named for its probe, and both steps are done for probe 1 before probe 2. The ESA612 auto sequence stops where the probe changes, so the next probe can be connected; its leakage tests are a sequence of their own. The **Repeat for each probe** toggle is on the patient leakage and mains on applied parts steps in the template editor too. Report and Ansur names keep the standard name with the probe after it ("Patient Leakage Current – Probe 1: …"). Templates updated in SharePoint and the repo (Chison EBit and ECO 3, Mindray DP-10, DP-50, DP-50 Vet, M8, MX5, Resona, TE5, TE9, TEX20, Vetus 80, E3, E7 and Z60, Aixplorer); the limits are unchanged. TE Air, the probe leakage test and the ECO 3 Installation test (no patient leakage) are unchanged.

## Ultrasound probe test for each probe (30/11/2026)
Ultrasound templates now ask for every probe's model and serial number before the test starts (**Probes** on the start screen, **+ Another probe**), and the probe test is done once for each probe, its step named for the probe. A checklist step becomes per-probe with **Repeat for each probe** in the template editor (`perProbe`). Added a **Probe test (phantom)** step (readings: axial and transverse resolution in mm, detection depth in cm, longitudinal and horizontal geometric accuracy in %, blackout area in mm; items: all targets resolved for axial, transverse and blackout area) to the Chison EBit, ECO 3 and ECO 3 Installation, Mindray MX5, Resona, TE5, TE9, TEX20 and Z60, and Aixplorer templates. The Mindray DP-10, DP-50, DP-50 Vet, M8 and Vetus 80, E3 and E7 templates already had a phantom performance test: it is now per probe, renamed Probe test (phantom), and has the same readings (their instructions said to write the values in the comments). The readings have no limits (they depend on the probe model); the template checker and tests allow that only on a per-probe step. TE Air (the device is the probe) and the Ultrasound probe leakage test are unchanged. Templates updated in SharePoint and the repo.

## Mindray uMEC12 Patient Monitor template (02/12/2026)
File `Mindray uMEC12 Patient Monitor - Test Bench template.json` (made by `tools/make-umec12-template.mjs`), 27 steps, group Monitoring. From the
CHS Ansur record KQ-83010416 (04.11.2026), made with the CHS Ansur template "uMEC Series AS-NZS 3551 EST and PVT": visual and power-on; ESA612
block with five insulation tests, earth leakage 5000/10000 µA (B11.6; the Ansur AS limits are 500/1000), mains to applied parts over 1 Mohm (B9.3),
CF "SpO2, ECG, Temp, NIBP, IBP" on RA; ProSim ECG 60 ±1 bpm, square wave, lead off, paced; respiration 20 ±2 rpm; SpO2 on a finger (95–100 %);
NIBP leakage, then accuracy through the ProSim gauge at 0, 50 and 200 mmHg (±3); temperature 37 ±0.1 °C on both channels; IBP zero, 200 ±4 mmHg,
ART and LV waves on both channels; sidestream CO2 leak and 6.0 ±0.3 %; recorder; network, battery and production test. Laid out as the uMEC12 Vet
template (same procedure, checked against the service manual); IBP, CO2, a second channel and the recorder are N/A when not fitted.

## Attach to a Simpro job: progress and a clear result (02/12/2026)
**Attach N PDFs to #job and update it** in the bar now shows a progress bar under the button while it works (making the reports, each PDF
sent, then adding the notes, setting the stage, setting the status), and when it ends a coloured box in the same place: green "Done on #job"
with a tick line for each part, orange "Not everything worked" with the failing parts in red and why (Simpro's own message, the file name
for a PDF that could not be sent), blue when the PDFs only went into the outbox (offline), red "Not done" for an error. Before, the result
was one small line at the foot of the bar. **Close** clears it. (`Reports.jsx` attach, `updateJob` onStep, `drain` errors.)

## Vet templates: product groups and the Cass Medical logo (03/12/2026)
The 34 templates in the one "Vet" group (and Vetal 3 in "Vet patient monitors") are now in five groups, in SharePoint and here: Vet patient
monitors (3), Vet ultrasound (19, with the probe leakage test), Vet anaesthesia (2), Vet infusion pumps (7), Other vet (4: AS/NZS 3760 Class I and II,
PM-60 Vet charger, Vocera charger). The report (PDF and printed page) of any template whose group has "vet" in its name carries the Cass Medical
logo (from the Cass branding guideline in SharePoint Sales & Marketing, 600 px JPEG, 15 KB in the page) instead of the CHS logo (`isVetTemplate`,
`reportBrand`). The footer still reads "Connected Healthcare Systems · printed …", the same as the Ansur PVT Report Builder's PDF.

## Vet reports: Cass Medical in the footer too (03/12/2026)
The footer of a vet template's PDF now reads "Cass Medical · printed …" (and the PDF's author, when no engineer is entered, is Cass Medical),
matching its logo. Other templates, and the Ansur PVT Report Builder (which has no template group), keep "Connected Healthcare Systems".

## Ultrasound: its own group, and the report logo chosen for each test (03/12/2026)
The 19 templates in "Vet ultrasound" are now in "Ultrasound" (SharePoint and here): an ultrasound can be a vet or a human one. A template in a
group with "ultrasound" in its name asks on the start screen whose logo and name the report carries (**Report logo**: Connected Healthcare Systems
or Cass Medical (vet)); Start waits for the choice, the test keeps it (`run.brand`, kept by a rerun), and **Edit details** can change it (a saved
report is saved again). A test with no choice (an older one) gets CHS; the vet groups always get Cass Medical. (`asksBrand`, `brandOf`, `reportBrand(run)`.)

## Red test lead placement: steps grouped, each step says where the lead goes (04/12/2026)
Every template's electrical safety steps are now in the order that keeps the same red-test-lead placement together, so the lead moves **once** in an auto sequence (the bench already pauses only when it has to move): mains voltage; protective earth (**earthed metal**); mains to PE, applied parts to PE and mains to applied parts insulation (**lead not used**); mains to non-earth and applied parts to non-earth insulation and enclosure leakage (**a non-earthed part, or foil about 10 × 20 cm held against a plastic case**); then earth leakage, patient leakage and mains on applied parts (**lead not used; it stays on the foil**). Insulation still comes before leakage. Each ESA step's instructions start with a "Red test lead:" line unless they already say where it goes; limits and step ids are unchanged.
- `tools/group-esa-by-lead.mjs` does this to a file or folder (run on the SharePoint Templates folder, then `sync-templates.mjs`); running it again changes nothing. The order is `LEAD_RANK` in `tools/template-lib.mjs` and in the bench page (`tests/esa-leads.test.mjs` keeps them the same). `check-templates.mjs` warns about a template that isn't grouped.
- An Ansur import is grouped the same way (a note says so); its repeated steps are still offered for removal in the import review.
- The sequence's "move the lead" pause now names the foil.
- Vetus 80: its two protective earth steps (added in SharePoint 04/12/2026) are titled "probe connection" and "earth terminal".
- Not synced from SharePoint, because the engineers' edits there break the repo's checks (left for whoever made them): `Mindray Microstream CO2 Module` (highlighted, but modules aren't) and `Patient monitor.json` (renamed VS600/VS900, IBP zero step gone). Their repo copies have only the lead changes.
- The method (lead placement and order) still needs Jonathan's confirmation.

## PMV checklist items added to the ultrasound and Veta 3 templates (04/12/2026)
The Word PMV checklists in `Service\Customer Data\Templates\PMV` were compared with the bench templates. Items the templates did not cover were added in a new last step, **PMV checklist: cleaning, software and handover** (id `pmv-checklist`), so rows already recorded keep their places. Each template's `desc` notes it.
- **Mindray MX5, Resona, TE5, TE9, TEX20, Z60** (16 items, from the Resona and TEX20 checklists): overall condition and wipe-down, dust filters, display and touch screen, trackball, probes and holders, handle/control panel/supports, system diagnostics, Test Main Monitor, touch accuracy, gel warmer, ECG module, network and DICOM, export logs, back up presets, software revision, customer advised.
- **Mindray DP-10, DP-50, DP-50 Vet, M8, Vetus 80, E3, E7** (11–13 items): the same list without what their service-manual steps already have (mechanical checks, monitor test, DICOM; ECG on the M8 and Vetus; touch screen on the Vetus 80 and E7).
- **Chison ECO 3 and EBit** (7 items, from the Chison checklists): case, display and probes cleaned, trolley and docking bay, software revision, presets backed up, customer advised.
- **Mindray Veta 3**: soda lime tank cover assembly (end of PM kit and cleaning) and a **Final checks and handover** step (customer told of any issues).
- Already covered, not changed: Veta 5 (the v2 checklist matches the template), the pump templates (the Mindray pump testing sheet's test points). **For Jonathan:** that sheet tests the BeneFusion SP3 with 5, 10, 20, 30 and 50 mL syringes (and occlusion for each), the template only 10, 20 and 50 mL from the service manual; no limits were added.
- No bench template for the X-ray, CR, NX/SE, VetiPad, Vetix, Sedecal, dental, theatre light and Chison Sonobook checklists.

## Search in the Templates tab list (08/12/2026)
The Templates tab has a search box above its list of templates, with the same matching as Run a test (name, models, keywords). Only the matching templates show, their groups open even if folded; Esc clears it; Enter opens the template when only one matches.

## Groups get a colour automatically (08/12/2026)
A group nobody has given a colour (Arrange templates, on this laptop or in the team layout) now gets one: Anaesthesia purple, Monitoring green, Modules teal, Defibrillation red, Power supplies grey, Computers navy, Ultrasound blue, Promed aqua, Vet patient monitors lime, Vet anaesthesia magenta, Vet infusion pumps orange, Other vet brown; any other new group gets yellow, pink or indigo, picked from its name (the same on every laptop). "Other" has none. A colour chosen in Arrange templates, or "no colour", still wins (`GROUP_AUTO_COLOURS`, `autoGroupColor`).

## Templates and Test library tabs (08/12/2026)
The left panel of the Templates tab shows the templates or the test library, switched by two tabs at its top, instead of the library below the whole list. The choice is remembered on the laptop (localStorage `chsBench.libTab`).

## ePM12: a Microstream CO2 step beside Sidestream CO2 (09/12/2026)
An ePM12 can have Microstream CO2 instead of sidestream. The ePM12 template now has a **Microstream CO2** step straight after **Sidestream CO2** (taken from the Mindray Microstream CO2 Module template: FilterLine bent, flow under 10 ml/min and a purging error; 6 % gas reads 6.0 ±0.3 %). Each says "only if fitted; otherwise skip". Results are kept by step id, so **Reload template** in a test already running adds the step and keeps what was recorded.

## Save to the OneDrive folder before a job is closed (17/12/2026)
When the Saved reports bar is about to close a Simpro job (stage Complete or Archived, or a status named complete or closed), it checks the tests on that job: ticked now, sent to it before, or matched to it by an order. Any never saved to a folder or downloaded are listed, and it asks first: OK closes the job anyway, Cancel stops with nothing sent or changed, so they can be saved (Download, or Attach in Chrome or Edge, which files them in the customer's year folder). Tests the same Attach is filing are not asked about. The bench's own Download now tells the hub (`chs-bench:downloaded`), so files saved from the summary page count too. (`closesJob`, `unfiledOnJob` in `src/reports.js`.)

## Fitted options: tick what the device has when the test starts (21/12/2026)
A template can list **options a device may have** (Templates → Template settings), such as Sidestream CO2, Microstream CO2 and IBP, and each step can be tied to some of them (**Only with option**; a badge "IBP only" on the step). When a test starts, **Options fitted** on the start screen has a tick for each: steps for options not ticked are left out of the test and the report, so there is no more "skip if not fitted". A step tied to no option is always done; a step tied to two (e.g. a CO2 check for either kind) is done when either is ticked.
- **During a test**, Device details has the same ticks: unticking puts that option's steps aside with their results, ticking adds its steps in the template's order (and brings back what was put aside, results and all). Not on a finished test.
- The summary and PDF show **Options fitted**; the line under the test's name shows them; Reload template and a rerun keep them.
- **Mindray ePM12** is the first template with options: Sidestream CO2, Microstream CO2 and IBP (the four IBP steps). The other templates are unchanged until someone gives them options.
- The template checker accepts `options` and refuses a step that names an option the template doesn't list. Tests: `tests/fitted-options.test.mjs`.

## Attaching: the customer folder opens for every customer (21/12/2026)
Attach and Report folders stopped with "ID … contains invalid characters" for customers with a space in their name (e.g. "Animal Care Vet") or a long one: Chrome only accepts letters, numbers, - and _ (at most 32) in the folder window's id, and it was made from the name. The id is now made safe (`pickerId`, e.g. `chs-cust-animal-care-vet`; a long name is cut short with a code). Folders already saved for a customer are unaffected.

## Report folders tab opens again (23/12/2026)
The change of 21/12/2026 left out an import (`folderKey`), so the Report folders tab failed as soon as there was a customer to list. Attaching was not affected. A test now checks that the pages import every report-folder helper they use.

## Saved reports: one place for the files (23/12/2026)
The bar had two ways of saving into OneDrive: **Save to “last folder”** (PDFs in a "PDF reports" folder there) and **Attach**, which files into the customer's year folder by PO number. Now there is one place: the customer's year folder, then the PO number. **Save to customer folder** puts the ticked files there without sending anything; **Attach** does the same and sends the PDFs. **Other folder…** is gone (a customer's folder is changed on the Report folders tab) and **Download as zip** stays. A test with no PO number is not saved. Files already in the old folders are not moved. The Download button on a test's own summary in the bench is unchanged.
