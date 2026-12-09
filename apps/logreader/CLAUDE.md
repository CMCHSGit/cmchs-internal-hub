# Mindray Log Reader (`/logreader/`)

Named "Log Reader" until 10-Dec-2026. **Which devices:** BeneHeart defibrillators (the only device it recognises by
name: `defib.js`, with the shock-to-print table) and the **A-series anaesthesia machines: A3, A5, A7 and A9 all write
the same logs** (the owner, 10-Dec-2026; the A5 is the one seen in a test export), which open in the shared viewer with
the Alarms tab; TMS80 telemetry logs open too. An anaesthesia profile (a file like `defib.js`) has not been written yet.

**In the Service menu** (since 01-Dec-2026): the `logreader` card in `tools.json` (category Service), its id in
`SERVICE_TOOL_IDS` and the "Testing and checks" group (`GROUP_OF`) in `apps/hub/src/tools.js`.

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
