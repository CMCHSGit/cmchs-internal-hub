# Log Viewer (`/logreader/`) and the Mindray log reader in it

**The Log Viewer** (10-Dec-2026, `src/LogViewer.jsx`, `logviewer.css`): one page for every kind of log, as **blocks**,
because the owner wanted them in one place rather than separate tools. The Service menu has one entry for it: the
`logreader` card in `tools.json` ("Log Viewer"), its id in `SERVICE_TOOL_IDS` and "Testing and checks" in
`apps/hub/src/tools.js`.

| Block (`#hash`) | Reader |
|---|---|
| Mindray device logs (`#mindray`) | `src/App.jsx`, the rest of this folder |
| Mindray uMEC12 patient data (`#umec12`) | `apps/monitordata/src/App.jsx` (its own `CLAUDE.md`; its customer page `/monitor-review/` stays a page of its own) |
| PACS / IMPAX logs (`#pacs`) | **Not built**: waiting for sample logs from a test system (they hold patient details, so never real ones), which IMPAX logs, and what to look for in them |

- **Adding a kind of log** = a reader of its own (its own folder or file), a row in `BLOCKS` in `LogViewer.jsx`, and a
  rule in `src/detect.js` so "drop anything" sends its files there (`tests/detect.test.mjs`). Readers take an optional
  `incoming` prop (`{ items, label }`) for files the start page sorted out for them.
- **Drop anything** on the start page: `detect.js` sorts the files by reader (every file in a uMEC12 patient folder is
  that reader's; the rest go to the Mindray reader if it recognises them), each reader gets its share, the first opens.
- A reader once opened stays mounted (hidden) while another block is shown, so switching loses nothing.
- **`/monitordata/` forwards to `/logreader/#umec12`** (`movedTo` in `apps/hub/src/router.js`, `MOVED` in
  `apps/hub/public/404.html`): it was its own section until 10-Dec-2026.

## The Mindray log reader (`#mindray`)

Named "Log Reader", then "Mindray Log Reader" until it became a block ("Mindray device logs"). **Which devices: any
Mindray log export** (the owner, 10-Dec-2026). The block lists the device types the service team exports logs from (the
names in SharePoint `CMCHS Files\Service\Mindray\Export Logs`, read by file and folder name only, never opened):
anaesthesia machines A3, A5, A7, A9 (one log format, per the owner), BeneHeart defibrillators D30 and D60, BeneVision N1
and N17 monitors, VS-9, SV800 ventilators, TM80 / TMS80 telemetry, central stations, workstations and eGateway (CMS).
Jonathan Nasrun's first version (20-Nov-2026) was tried on a defibrillator, an A5, TMS80s and a ward's central station
and workstation (his "7B" = Ward 7B, Dunedin CCU). Only defibrillators have device-specific extras (`defib.js`: the
shock-to-print table); everything else opens in the shared viewer with the Alarms tab. Add a profile like `defib.js` for
a device that needs more.

Opens a Mindray device's log export in the browser and lets you search it. **The logs
never leave the tab:** no upload, no Firestore, no localStorage / IndexedDB / cache. They are
customer logs (restricted); keep it that way, and never commit a real log or a
serial number (tests use made-up lines).

| File | What it does |
|---|---|
| `src/tar.js` | Reads a `log.tar` held in memory (ustar, GNU long names, pax). |
| `src/lzo.js` | `.lzo` (lzop) → bytes. Port of a small LZO1X decompressor, checked against a real export; corrupt data throws. |
| `src/folder.js` | Opening a folder (a dropped folder, or the "Open folder" button): `findExports` sorts files into exports (each archive is one; loose logs in a folder are one more), nothing is read until one is picked. |
| `src/zip.js` | Reads a `.zip` and gunzips `.gz` with the browser's own DecompressionStream (stored/deflate, no zip64, no passwords). |
| `src/alarms.js`, `AlarmsTab.jsx` | The Alarms tab: begin/end alarm records in `BackendLog` (priority High/Medium/Low/Prompt/Exclusive, type Technical/Physiological) paired into events, with filters. Shown as the device logs them. |
| `src/lines.js` | Parses `MM/DD/YY HH:MM:SS [thread] LEVEL- message [Src.cpp:12]` (thread optional, may be in brackets) and syslog (`Oct 14 21:32:54 HOST user.debug ...`, year taken from the file's date), merges files, time helpers, CSV cell. Times are "as the device wrote them" (UTC-ms only to avoid DST shifts). 01/01/70 lines are `early` and borrow a neighbour's time. |
| `src/filter.js` | Text / regex / level / time filter with context lines. |
| `src/load.js` | `openFiles` (tar, zip, .gz, nested archives, or loose files → log "families" = a log and its rotations) and `loadFamily` (decompress + parse on first use). |
| `src/profiles.js`, `src/defib.js` | Per-device knowledge: which logs to open first, which lines to mark, which tables to offer. **A new device type = a new file like `defib.js` plus a line in `profiles.js`;** the viewer is shared. |
| `src/LogView.jsx`, `ShockTable.jsx`, `App.jsx` | The page: virtualised timeline, the defibrillator's shock-to-print table, the shell. |

Tests: `npm test -w apps/logreader` (made-up tar / lzo / log lines). The shock table states what the
logs show; it does not claim a cause, and what the "power-off type" numbers mean is unknown.

**Never read:** screenshots, databases, binary data and crash dumps (`*.core*`, `coredump/`): memory images can hold anything. `load.js` `SKIP` lists them; the page says how many were left unopened. The text logs hold patient-record GUIDs (and on the A5 age/sex/height/weight), so the "nothing leaves the tab" rule matters.
