# Knowledge base — read this before changing anything here

Claude loads this file when working under `apps/knowledge/`. It is the short map; the detail lives in:

- `README.md` (repo root), section **Knowledge base**: what people see and how each import behaves, in full.
- `src/model.js`: the header comment lists the four kinds; `SHAPE` lists every field and its length cap.
- `rules/firestore.rules`: `canEditKb`, `isKbArticle` / `isKbPart` / `isKbDevice` / `isKbJob` and the four `kb*` matches,
  tested in `rules/tests/kb-rules.test.mjs`.

## What it is

Service's look-up tool at `internal.chsnz.co.nz/knowledge/`: one search box over four lists.

- **Articles**: quirks, faults, fixes and how-to guides (typed in, or imported from Word).
- **Parts**: part number, the other names people use for it, the models it fits, status and what replaced it.
- **Installed devices**: a customer's asset list (site, department, model, serial, software, plus any other column).
- **Past jobs**: from a Simpro export a person makes and uploads.

Everyone signed in reads. Admins and anyone given the **Knowledge** switch (`users/{uid}.kbEditor`, set by an admin only, in
Settings → People and access) add, change, import and remove. Search runs **on the device** over what is loaded: no server, no
AI. "How many N17 in Waikato CCU" is typed as `N17 waikato ccu`, and the device count is the answer.

It is a **section of the hub's one app** (no build and no `package.json` of its own): `src/section.jsx` is lazy-loaded by
`apps/hub/src/App.jsx`. An entry's address is `/knowledge/#/<article|part|device|job>/<id>` (an entry's **Copy link**). People
share those links, so **keep them working**.

## Map

| File | What it owns |
|---|---|
| `src/model.js` | Pure (no React or Firebase, tested). `KINDS`, `SHAPE`, `buildRecord` (makes the `search` string). Search: `queryTerms`, `searchRecords`, `alsoMatching`, `highlightRegex`, `splitHits`, `snippet`. Device counts: `countBy`, `groupFields`. Links between kinds: `relatedParts`, `mentioning`, `partInfo`. Spreadsheet import: `HEADINGS`, `mapHeaders`, `findHeaderRow`, `rowsToRecords`, `enrichPart`, `enrichJob`, `parseCsv`, `cell`. Also `recordId`, `richBlocks` and `canEditKb`. |
| `src/synonyms.js` | `SYNONYM_GROUPS` `[name, kind, same, narrower]`, made from the team's synonyms list. To add a group, add a line. |
| `src/docx.js` | Word guides into articles. It has its own small XML reader (node has no DOMParser, so the tests run outside Vite). It handles Word numbering, tables and links, and marks each picture with its page (`[Picture p.3]`). A guide over ~18,000 characters is cut at its headings. Ids are `w-<file name>`. `folderLinkProblem` / `fileLink` handle the SharePoint folder of PDF copies. jszip loads only when a guide is imported. |
| `src/store.js` | Firestore. `watch` keeps one live listener per kind. `saveRecord`, `removeRecord`, `removeRecords` and `importRecords` write in batches of 400. The activity-log lines are here. With no `.env`, an in-memory stand-in runs on `sample.js`. |
| `src/App.jsx` | The page: the search box, tabs, the "Count by" panel for devices, results (40 at a time), Select and Remove, and hash routing. |
| `src/Detail.jsx`, `src/Hl.jsx` | One entry in a dialog (`Rich` draws a body through `richBlocks`), and the marking of matched words. |
| `src/Editor.jsx` | The add and change form (`FIELDS`, `NEEDS`), and the Import dialog for Word guides, parts lists, asset lists and past jobs. |
| `src/Bulk.jsx` | Removing several at once: it asks first and offers a JSON copy. From 20 entries, the person must type "remove". |
| `src/knowledge.css` | Its own styles. The desktop "dense" layer (`apps/hub/src/service-dense.css`) leaves Knowledge out on purpose. |
| `tests/` | `knowledge.test.mjs` covers search, counts, ids and the body. `csv-import.test.mjs` covers parts and jobs CSVs, synonyms and highlighting. `docx.test.mjs` covers Word. |

**Outside this folder:**

- **Hub registration:** `tools.json` (id `knowledge`, category Service), `apps/hub/src/router.js`, `section-sources.js`, `App.jsx`
  (`SERVICE_TOOLS`), `tools.js` (`SERVICE_TOOL_IDS`; group `docs`, "Documents and reference"), `sw.js` (`APP_SECTIONS`),
  `public/404.html` (`SECTIONS`) and `tool-news.js`. Renaming or moving the route touches all of them.
- **The editor switch:** `apps/admin/src/Admin.jsx` (`KbEditor` and its activity line) and `rules/firestore.rules` (only an
  admin sets it). It is also listed in `apps/settings/CLAUDE.md` (row `kbEditor`) and `apps/hub/PEOPLE.md`.
- `shared/activity-core.js` (the label `knowledge: 'Knowledge base'`), and the `titleNode` prop of `Dialog` in
  `shared/ui/index.jsx` (added so an open entry's heading can show highlighted words).
- **`apps/simprosearch` (Deep Search):** "Export every job (for the knowledge base)" (`BulkExport.jsx`, `bulk.js`) makes the
  files a person then imports here as past jobs. Nothing in Knowledge reads Simpro itself.

## Where data lives

- **Firestore, in the staff schedule's project:** `kbArticles`, `kbParts`, `kbDevices` and `kbJobs`. Each is a collection of
  small flat documents, each with `search` (≤ 9,000 characters), `updatedBy` (must be the writer), `updatedByName` and `updatedAt`
  (the server's time).
- **Ids** (`recordId`): parts are `p-<number>`, jobs `j-<number>`, devices `d-<site>-<serial>`. Articles from Word are
  `w-<file name>`; typed articles get a random id. Importing the same file again therefore replaces its entries instead of
  duplicating them. **Changing `recordId` or `titleFromFile` would make the next import duplicate everything.**
- **Device copy:** `shared/firestore.js`'s persistent cache, so reopening the page downloads only what changed. Nothing of the
  section is in the service worker's precache.
- **Not backed up.** The nightly backup (`backend/apps-script/backup/Code.js`) covers the tracker, projects, asks and the
  activity log, not `kb*`. The only other copies are the files people imported, and the JSON that a bulk remove offers.

## Rules for changes

- **Changing a record's shape means three changes together:** `SHAPE` in `model.js`, `isKb*` in the rules, and
  `rules/tests/kb-rules.test.mjs`. The rules use `hasOnly`, so a new field is refused until the rules are published (pasted
  whole into the Firebase console, `rules/README.md`). Publish them **before** merging code that needs them, and say so.
- **Prefer no rules change.** Extra spreadsheet columns already go into a part's or job's notes as "Label: value" lines
  (`enrichPart`, `enrichJob`) or into a device's `extra` (≤ 24 columns). That is why the parts and repair-history import needed
  no rules change.
- **Never draw text as HTML.** Bodies go through `richBlocks` and are drawn as React text, and only http(s) links become
  links. Nothing typed or imported can inject markup.
- **Activity log:** one line a change, in words and counts ("Imported 120 parts into the knowledge base"). Never titles, part
  names, sites or text.
- **Customer data stays out of git.** Asset lists and Simpro exports hold customer sites and serials. `sample.js` and the tests
  use made-up values (Example Hospital, EX-1001). Everyone signed in can search an imported guide, so remove passwords and
  logins from a guide before importing it.
- **Search stays on the device.** That is fine for tens of thousands of short records; beyond that, search should move to a
  server. Keep `search` capped, with each word stored once.
- **Synonyms:** "same" terms find each other; "narrower" terms are found by the general word only. Swapping them makes
  "masimo" find every SpO2 board, or "d60" find the D30.
- **The rules decide who edits.** Hiding a button is only a convenience.

## What has been done

| Date | Commit | What |
|---|---|---|
| 06-Nov-2026 | `97baadb` | First version: four kinds, one search, Count by, Excel and CSV import, the editor switch, rules and rules tests. |
| 07-Nov-2026 | `42c6921` | Word (.docx) guides imported as articles, several at once. |
| 07-Nov-2026 | `4e95da1` | Each Word guide links to its PDF copy in SharePoint; picture marks carry their page. |
| 09-Nov-2026 | `184ee34` | Parts and repair-history CSVs keep their extra columns (status, replaced by, faults, jobs); search uses synonyms. |
| 09-Nov-2026 | `e744ae8` | Deep Search: export every Simpro job, for importing here. |
| 09-Nov-2026 | `de15672` | Matched words highlighted; editors can remove many entries at once. |
| 09-Nov-2026 | `512d407` | Matched words highlighted in an open entry's heading too. |
| 09-Nov-2026 | `9d09f50` | The `kb*` rules and `kbEditor` recorded as published (`firestore.rules` as of `c0adcf7`). |
| 11-Nov-2026 | `5d34ef3` | The desktop dense layer for Service tools, with Knowledge deliberately left out. |

Nothing in `apps/knowledge` has changed since 09-Nov-2026.

## Open threads (not built)

- **Listed in the README as not built:** importing PDFs and pulling part numbers and diagrams out of manuals, keeping a guide's
  pictures, a "suggest a change" button, last-checked reminders (`reviewedAt` is stored, but nothing reminds anyone), and
  results in the hub's Ctrl+K (`apps/hub/src/Palette.jsx`; `apps/asks/src/search-source.js` is the pattern to copy).
- **Its tests are not in CI.** "Build and test" runs every app that has a `package.json` with a `test` script, and
  `apps/knowledge` has none, so its 38 tests are skipped. Run them by hand (below). Adding a `package.json` fixes this, but it
  makes the PR one that needs the owner's approval (the gate holds `package.json` and lock-file changes).
- **No backup** of `kb*` (see "Where data lives").
- **AI assistant (proposed 12-Nov-2026, not built):** an Ask tab here. The page would run `searchRecords` and send the question
  with the best 10–20 records to the Apps Script proxy (a new `askAssistant` action). The proxy would call Claude with a key held
  in Script Properties and answer only from those records, with links to them. Admins and an "Assistant" switch first, a daily
  limit a person, counts-only logs, nothing stored. **Blocked on two things only a person can do:** management's OK to send
  customer sites, serials and job notes to Anthropic, and a company API key put into Script Properties by a person (never into
  the repo or a chat). It touches `backend/`, so the PR needs the owner's approval and a `clasp deploy` afterwards.
- **Manuals & software (13-Nov-2026, paused):** a separate tool for the latest service manual, operator's manual and software
  of each product, from SharePoint `Service\SoftwareAndManuals`. Only `apps/manuals/src/model.js` exists, and it is
  **untracked** (never committed). It is a scanner that turns the folder tree into products. It skips unpacked installers and
  "Old" folders, reads each file's type, version and language from its name, and picks the newest. `canScan` gives it the same
  editors as Knowledge (`kbEditor`), which is why `apps/settings/CLAUDE.md` already names "Manuals". A first run over the whole
  store found about 403 products, keeping about 2,900 of 19,000 files. It was then narrowed to Mindray, and the session stopped
  mid-edit. There is no page, store, rules, tests or route. Still to decide: how to scan (Graph with `Files.Read.All` consent,
  or a script on a PC over the synced folder), which folders, and who edits. Graph's `preview` was chosen for viewing PDFs.

## Run and verify

```bash
node --test apps/knowledge/tests/*.test.mjs
```

38 tests, all passing on 03-Dec-2026. The rules tests (`rules/tests/kb-rules.test.mjs`) run in their own workflow
(`rules-tests.yml`; they need Java and the emulator). Before a PR, also run `npm run build`, `npm test -w apps/schedule` and
`npm test -w apps/hub`.

Locally, `npm run dev` (the hub) without a `.env` runs `/knowledge/` on made-up entries in memory, signed in as a dev admin
who can edit. `npm run dev:emulators` runs it against the Firestore emulators with the real rules. After a merge, reload
`/knowledge/` live and check the change.
