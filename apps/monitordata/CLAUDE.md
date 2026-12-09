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
"Patient Data Management and Review" keeps the same folders in `DATA\PAT`) and reviews it: patient details, trends over
any time range (Mindray's viewer only draws a fixed 12-hour window), a trend table, NIBP, alarms and arrhythmia events
with their waveform clips. Built 02-Dec-2026 to do everything Mindray's viewer does plus the adjustable trend range.

**This is patient information (QP33).** It never leaves the tab: no upload, no Firestore, no localStorage / IndexedDB /
cache, no activity-log line naming a patient. Never commit an export, not even a test patient's: the tests build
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
| `info` | Record at 512: 35 last name, 36 first name, 37 medical ID. Other filled fields are shown by number until matched. | `umec/records.js` |
| `ecg12`, `wave`/`waveidx`, `OxyEvent` | **Not decoded yet** (no test data had them): the page says when an export holds them. | `umec/export.js` |

Names (`umec/labels.js`) were matched to Mindray's screens for: HR, PVCs, RR, SpO2, PR, T1, T2, Td, NIBP S/M/D, CO2,
INS, AwRR. ST leads and PI are inferred (marked `*` on the page). Alarm priority 3 = MED is confirmed; others print as
"Level n". Arrhythmia events are a code (1, 22, 23 seen) until matched. **Never give a parameter a guessed name:** an
unnamed one shows by number behind "Show values not yet named". To add a name, compare a test patient here with
Mindray's viewer (installed on a service team PC).

## Files

| File | What it does |
|---|---|
| `src/App.jsx` | Open a folder (button or drop), the patient list, tabs, Patient and "not decoded yet" tabs. |
| `src/TrendView.jsx` | Trend charts: range (From/To to the second, spans, zoom, pan, drag to zoom), resolution, per-chart scale, alarm marks, CSV. |
| `src/Tables.jsx` | NIBP list, trend table, patient list. |
| `src/AlarmsView.jsx` | Alarm / arrhythmia list with filters, waveform clip, readings at that moment. |
| `src/WaveformsView.jsx`, `src/waveclip.js` | The **Waveforms** tab (3 Dec 2026): the clips saved with events as a viewer: channel ticks, time window (all / 8 / 4 / 2 / 1 s) with a slider, amplitude fit or zoom, grid, hover cursor reading every channel, two clicks to measure a time (shown as a rate), print, CSV. `waveclip.js` is the tested arithmetic. Only what the monitor saved with the event: **an event clip holds just the channels that were on the monitor's screen (3 in the test patient, II, Pleth, Resp) although the module file declares many more**; the test exports had no continuous (full-disclosure) wave data: `wave` was 520 bytes or missing, only `wavdesp` / `wavinfodesp`. The Full disclosure tab stays "not decoded yet" until an export with that data exists. |
| `src/files.js`, `src/format.js` | Reading chosen or dropped files; times, CSV, axis ticks. |

Tests: `npm test --prefix apps/monitordata`. Checked in the dev server with Mindray's test patients (made-up names).
