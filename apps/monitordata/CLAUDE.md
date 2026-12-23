# uMEC12 Patient Data (`/monitordata/`, and for customers `/monitor-review/`)

Named "Monitor Data Review" until 10-Dec-2026; renamed because it has only been checked against **uMEC12** exports.
Its addresses kept their old names so links don't break. Name it for another monitor only once that monitor's export
has been checked.

**Inside the hub it is a block of the Log Viewer** (since 10-Dec-2026): `/logreader/#umec12`, rendered by
`apps/logreader/src/LogViewer.jsx` (see `apps/logreader/CLAUDE.md`), which may hand it files through the `incoming`
prop. `/monitordata/` forwards there; there is no separate section or Service menu entry any more. The customer page
below is unchanged and still its own page.

## Customer page (`/monitor-review/`) — read before changing anything here

The same tool, built a second time as a stand-alone page to share with customers: **no sign-in, no hub header or
menu, no service worker, nothing else from the hub**. Asked for 08-Dec-2026.

- **One codebase, two editions** (`src/edition.js`): the hub (the Log Viewer's uMEC12 block) renders `<App />`; `customer/main.jsx` renders
  the same `<App />` inside `EditionContext` = `'customer'`. **Every change to the tool reaches both** (the owner's
  rule): never copy code into `customer/`, never fork a component for the customer page. Where the two must differ,
  branch on `useEdition()` / `isCustomer()` in place, and check both pages before merging.
- **What the customer edition changes:** its own wording (no QP33, no "hub", no "send us a test export"), the company
  logo and a theme switch, a clinical-use note (start page and footer: for reviewing recorded data, not for diagnosis
  or treatment decisions), and it **never shows an unconfirmed name**: no inferred parameters (ST leads, PI), no
  "values not yet named", no info fields by number (`columnShown` in `edition.js`, the alarm readings filter).
- **Not approved yet.** `CUSTOMER_APPROVED = false` in `edition.js` shows a "Preview for review and sign-off" banner.
  The page is not to be shared with customers until the tool has been tested and **signed off by a manager**; set it
  to `true` only when the owner says that has happened. Adding contact details or claims for customers is the owner's
  call.
- **Build:** `vite.customer.config.js` (base `/monitor-review/`, the logo files copied from `apps/hub/public/brand`)
  into `apps/monitordata/dist`, which the `APPS` entry in `scripts/build.mjs` copies to `/monitor-review/`; it is in
  `globIgnores` there so staff phones don't precache it. `noindex` in `customer/index.html`. Local:
  `npm run dev:customer --prefix apps/monitordata` (port 5190).
- **Guard:** `tests/customer.test.mjs` follows every import from `customer/main.jsx` and fails if it reaches
  `apps/hub/`, Firebase, sign-in, the activity log or the service worker, and checks the build entries stay in place.

Opens a **Mindray uMec** monitor's patient data export (the `PAT` folder it writes to USB; Mindray's PC program
"Patient Data Management and Review" (PDMR) keeps the same folders in `DATA\PAT`) and reviews it: patient details, trends over
any time range (Mindray's viewer only draws a fixed 12-hour window), a trend table, NIBP, alarms and arrhythmia events
with their waveform clips. Built 02-Dec-2026 to do everything Mindray's viewer does plus the adjustable trend range.

**Matched to PDMR tab by tab (17-Dec-2026)**, from the owner's screenshots and PDMR's own manual: All patients with
PDMR's search (name, medical ID, export date; More options: doctor, office, comment, admit date; a date range with only
a start or only an end works as PDMR's), every Patient Mgt. field editable (BSA worked out, DuBois), Trend Review's
resolutions (5/15/30/60 min made from the finest kept, `src/resample.js`), cursor buttons and parameter order, Alarm
Review's type and level tick boxes, sortable columns, row colours, n/N counter, Rename (arrhythmia events only) and
Delete, Setup (units, colours, hospital and office names on printouts), and Print, Print preview and Save as (CSV,
Excel, web page) on every tab. **Checked again 21-Dec-2026** against PDMR screenshots of three more test patients:
the Patient tab starts from what PDMR shows (name, medical ID, gender, patient type, height, weight, export date; BSA to
six places, 1.809708 for 170 cm / 70 kg; birthday and admit date blank, as PDMR leaves them), and Alarm Review lists
only the events PDMR lists, in its order (parameter alarms newest first, then arrhythmia events), with its reading
panel (HR, PVCs, RR, SpO2, PR, T1, NIBP S/M/D, CO2, INS, AwRR, "---" for none) and its −5 s to +3 s clip window (the
whole clip on request; the times line up with PDMR's). PACE is matched too (below). Still to come: Wave Review (full disclosure) and 12-lead, which need test data
(folders `0000000019` and `1000000019` of the test patients have full disclosure; no export has had 12-lead).

## Human and vet uMEC12 (21-Dec-2026)

The tool works for both, as the owner asked. **A vet uMEC12's export is the same as a human one's** and holds no marker
of which it came from (three test animals, PDMR's `DATA\PAT` folders 09 to 11): it stores Canine as patient type 0 (ADU's
number) and Feline as 1 (PED's), and Mindray's PDMR, which has no vet categories, shows them as ADU and PED and works BSA
out with DuBois. So **Setup → Monitor** ("Human" or "Vet", a preference in localStorage, `setup.monitor`) says how to read
the type (`typeFromCode` in `src/patient.js`); the Patient tab's type list has Human (ADU, PED, NEO) and Vet (Canine,
Feline, Other animal) groups, and the type can be changed by hand. BSA: DuBois for human types (PDMR's figure), Meeh from
weight alone for Canine (K = 10.1) and Feline (K = 10.0), none for Other animal. **Not seen in an export yet:** Other and
NEO (presumably 2), so they start blank. PACE: fields 47 and 53 are both 1 when Paced is on and both 0 when off (PDMR's
ON / OFF). Also confirmed that day: FEMALE (gender 2), arrhythmia code 2 = VFIB/VTAC with field 133 = 7 = HIGH, the
reading panel's temperature slot shows the temperature the event saved (T2 when T1 was off), NIBP Review lists newest
first, and an alarm's limit is kept in the monitor's scale (a T2 limit of 36.0 °C is 360; `limitOf` in `umec/events.js`).

## Edited details: kept only where the person saves them

Everything a person changes (patient fields, alarms renamed or deleted, a patient deleted from the list) is kept
**only if they choose Save details**, in `edited-details.json` in that patient's folder on their own computer
(`src/patient.js`, `src/save.js`). It holds only what differs from the export, plus which export it belongs to (folder
and medical ID; `belongsTo`). When the folder is opened again the file is read and the edits come back. **The
monitor's export is never changed**: Delete only hides. Saving goes, in order: straight into the folder (Chrome and
Edge, when the folder came from "Open folder" or a drop: `showDirectoryPicker` / `getAsFileSystemHandle`, the browser
asks once), else a Save As dialog, else a download the person moves into the folder; "Open saved details…" on the
Patient tab loads one by hand. **Chrome won't hand over folders under Program Files** (PDMR's own `DATA\PAT`), so
there the classic file chooser is used and saving falls back to Save As. Unsaved changes are flagged, and Close,
opening another folder or leaving the page asks first.

**Password managers:** LastPass puts an icon beside a box called Name, and on 24-Dec-2026 that extra element pushed every
later label on the Patient tab one place along. So each control sits in its own cell (`.md-pm-c`), and every box for
patient details carries `NO_FILL` (`src/format.js`), which asks browsers and password managers to leave it alone.

PDMR itself keeps its edits in Windows' VirtualStore copy of its folder
(`%LOCALAPPDATA%\VirtualStore\Program Files (x86)\Patient Data Management and Review\Data\PAT\<id>\`: `_info` with
encrypted fields, `_alarm`, `_arr`, and rewritten `alarm` / `arr` / `nibp` / `trend_1m`). This tool does not read or
write that copy: what someone deleted in PDMR still shows here from the export.

**Setup** (units, colours, hospital and office names, trend order, human or vet monitor) is a preference, not patient data, so it is kept in
this browser's localStorage (`umec12_setup`, `src/setup.js`). Nothing about a patient ever goes there. All of PDMR's Unit
and Color Setup can be set (22-Dec-2026); the ones for IBP, C.O., gas and CCO (`later` in `UNIT_CHOICES`, `LATER_COLOURS`)
**change nothing yet**, because no export seen holds those readings and none is decoded: Setup says so in its folded
section. When one is decoded, give its group in `PRESSURE` / `GROUP_CLASS` and take `later` off. PDMR's **Language** is
not matched: the page is English only.

## The patient folder, Refresh and Import (22-Dec-2026)

PDMR's Storing Directory, Refresh and Import Data File, on both editions, beside dropping or opening a folder
(`src/folder.js`, `src/Folder.jsx`). The person chooses a folder (start page, Setup, or "Use as my patient folder"); **this
browser keeps only the folder's handle** (IndexedDB `umec12-folder`), never a file, name or ID, and the browser asks again
before a later visit may read it. Chrome and Edge only (`canKeepFolder`): elsewhere the start page is as it was and Setup says so.
**The browser refuses some folders** ("can't open this folder because it contains system files"): anything under Program
Files, Documents and Downloads themselves (a folder inside them is fine) and a whole drive. That message is the browser's
own and can't be changed, so the start page says beforehand to make a folder inside Documents.

- **Refresh** (any folder the browser gave a handle for, a dropped one included) reads it again. A patient whose files are
  unchanged keeps its `id`, so edits and the open patient carry on; a new one, or one whose files changed, gets a new
  `id` (`refreshPatients`). **Ids are not list positions any more:** find a patient by `id`. Unsaved changes to a patient
  whose files changed are asked about first.
- **Import** copies patients from a chosen folder (the USB stick's PAT) into the patient folder. It only adds folders:
  an export already there (compared byte for byte) is not offered, and a folder number already used gets the next free
  whole number (`freeName`), since monitors reuse numbers and PDMR reads only whole-number names. `info` is written last,
  so a copy cut short is never listed.
- Because an export can also be copied by hand over an older one with the same number, `belongsTo` refuses a details file
  whose medical ID (or name) is another patient's, even when the folder matches.
- To test without the real folder dialog: the browser's private file system (`navigator.storage.getDirectory()`) gives
  real handles; set `window.showDirectoryPicker = async () => handle` in the page.

**This is patient information (QP33).** It never leaves the tab: no upload, no Firestore, no localStorage / IndexedDB /
cache of it, no activity-log line naming a patient. Only two things are ever written, both on the person's own computer and
only when they ask: the details file, and copies made by Import in their patient folder. Never commit an export, not even a test patient's: the tests build
made-up files in code (`tests/fixture.mjs`). Never paste real exports into an AI tool; work from a test patient
(the person must say it is one).

## The format (worked out from test patients, checked against Mindray's own screens)

Every file starts `EB EC 12 34`, then a version (`0x2009` and `0x200A` seen; both read). Numbers are big-endian.
Times are seconds on **the monitor's clock**, shown with UTC getters (no time zone applied).

| File | What it holds | Decoder |
|---|---|---|
| `xxxDesp` | Descriptor: after 512 bytes, 20-byte rows (field, size, memory offset, file offset, index). Records are packed by it, so **read records through their descriptor**, never by fixed offsets: versions move fields. | `umec/desp.js` |
| `module` | Modules (count at 0x20C, rows from 0x210: slot, type, instances, offset), each instance's parameters (index, id, type, initial value, scale) and waves. | `umec/modules.js` |
| `trend_1s/_5s/_1m/_10m` | 36-byte header (record size 0x10, seconds 0x14), records oldest first: seq, time, 1 spare byte, then **the first instance of each module**: a status byte, then each parameter as int16 + status byte (type 2 = int32 + status). Status 3 = alarming. Ends 4 bytes before the record end: if it doesn't, the trend is refused, not guessed. | `umec/trend.js` |
| `alarm` / `arr` | Slot files (index rows 0x08, slot size 0x0C, first slot 0x18, admit time 0x20 in newer files): seq, record, snapshot (-3 block: [-1, slot] / [index, int32, status], ends -2), waveforms (-2 block: channels of slot, wave index, 12-byte label, rate, version-sized settings, sample bytes, int16 samples padded 0x5555 / 0xCDCD; 16 s centred on the event). Stale slots from an earlier patient are older than admit and dropped. | `umec/events.js` |
| `nibp` | Slot size 0x10, first slot 0x1C; record fields 80[0..3] = SYS, DIA, MEAN, PR; 81[n] = alarm flags. | `umec/records.js` |
| `info` | Record at 512: 35 last name + 36 first name (PDMR runs them together), 37 medical ID, 28 gender (1 = MALE, 2 = FEMALE), 29 height (cm) and 31 weight (kg) as 32-bit floats, 49 patient type (0 = ADU, 1 = PED; on a vet monitor 0 = Canine, 1 = Feline), 47 and 53 PACE (1 = ON, 0 = OFF), 43 export date (the first 8 bytes, a **little-endian** double: a Windows date, days since 30-Dec-1899; empty in an export straight from the monitor, and PDMR then shows it blank). Not confirmed: NEO and Other animal (presumably 2). 33 and 34 (12 bytes: six big-endian u16, sec, min, hour, day, month, year; 1899 = empty) are probably birthday and admit date, empty in every test patient. 50, 54 (text), 55 not matched yet. Other filled fields are shown by number (staff only) until matched. | `umec/records.js` |
| `ecg12`, `wave`/`waveidx`, `OxyEvent` | **Not decoded yet** (no test data had them): the page says when an export holds them. | `umec/export.js` |

Names (`umec/labels.js`) were matched to Mindray's screens for: HR, PVCs, RR, SpO2, PR, T1, T2, Td, NIBP S/M/D, CO2,
INS, AwRR. ST leads and PI are inferred (marked `*` on the page). Alarm priority (field 2) 3 = MED is confirmed. An
arrhythmia event's field 2 is always 3; its priority is **field 133** (6 = HIGH on ASYSTOLE, 7 = HIGH on VFIB/VTAC). Other values print
as "Level n". Arrhythmia codes 1 = ASYSTOLE and 2 = VFIB/VTAC are confirmed (PDMR's own text lists 18 names in that order, but the
rest are not confirmed on its screen yet); 22 and 23 (field 133 = 3) are not matched, and **PDMR leaves
them out of its Alarm Review** (a code-22 event on 17-Dec-2026, two code-23 events on 21-Dec-2026), so both editions
leave them out too (`listedByMindray` in `umec/events.js`); the hub can show them with a tick box, the customer page
never does. **Never give a parameter a guessed name:** an
unnamed one shows by number behind "Show values not yet named". To add a name, compare a test patient here with
Mindray's viewer (installed on a service team PC).

## Files

| File | What it does |
|---|---|
| `src/App.jsx` | Open a folder (button, drop, or files handed over by the Log Viewer), each patient's edits and saving them, tabs, Setup, the unsaved-changes guard. |
| `src/PatientForm.jsx`, `src/patient.js`, `src/save.js` | The Patient tab (PDMR's Patient Mgt.): every field, BSA, the details file (format, checks, reading back) and where it is saved. |
| `src/TrendView.jsx`, `src/resample.js` | Trend charts: range (From/To to the second, spans, zoom, pan, drag to zoom), resolution (with PDMR's 5/15/30/60 min made from the finest kept), per-chart scale, cursor (click, or « ‹ › »), parameter order, alarm marks, print and Save as. |
| `src/Tables.jsx` | NIBP list, trend table (follows the trend cursor), All patients with PDMR's search. |
| `src/AlarmsView.jsx` | Alarm / arrhythmia list: type and level tick boxes, sorting, row colours, Rename, Delete, waveform clip, readings at that moment, print and Save as for the list and each event. |
| `src/setup.js`, `src/SetupDialog.jsx` | Setup: units (converted for display; recorded values are never changed), colours, names on printouts, trend order. |
| `src/printdoc.js`, `src/Output.jsx`, `src/xlsx.js` | Every printout and saved page is one self-contained HTML page (A4, page numbers, hospital and office names), printed from a hidden frame; Print preview shows it first. Excel is a one-sheet .xlsx written without a library. |
| `src/WaveformsView.jsx`, `src/waveclip.js` | The **Waveforms** tab (3 Dec 2026): the clips saved with events as a viewer: channel ticks, time window (all / 8 / 4 / 2 / 1 s) with a slider, amplitude fit or zoom, grid, hover cursor reading every channel, two clicks to measure a time (shown as a rate), print, CSV. `waveclip.js` is the tested arithmetic. Only what the monitor saved with the event: **an event clip holds just the channels that were on the monitor's screen (3 in the test patient, II, Pleth, Resp) although the module file declares many more**; the test exports had no continuous (full-disclosure) wave data: `wave` was 520 bytes or missing, only `wavdesp` / `wavinfodesp`. The Full disclosure tab stays "not decoded yet" until an export with that data exists. |
| `src/folder.js`, `src/Folder.jsx` | The remembered patient folder, Refresh, Import. |
| `src/files.js`, `src/format.js` | Reading chosen or dropped files; times, CSV, axis ticks. |

Tests: `npm test --prefix apps/monitordata` (`patient.test.mjs`: the details file, search, BSA; `setup.test.mjs`: units,
resolutions, Excel; `folder.test.mjs`: Refresh and Import on an in-memory folder). Checked in the dev server with Mindray's test patients (made-up names). Vite won't serve files
from under Program Files, so to feed PDMR's test folder to a dev page serve it on `127.0.0.1` with a static server
and build `File`s (and, to test saving, a stand-in folder handle) in the page; never copy an export into the repo.
