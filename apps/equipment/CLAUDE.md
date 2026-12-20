# Demo tracker — read this before changing anything here

Claude loads this file when working under `apps/equipment/`. It is the short map; the detail lives in:

- `README.md` (repo root): the `/equipment/` and `/demo/` rows, **Settings** (tracker roles, demo reminders) and
  **Checking the live-only parts** (test push, reminders, Simpro job).
- `STEP-5-PLAN.md` — the move of the tracker's data to Firestore: the cutover runbook (done 4 Nov 2026), the old
  database's paths, the Firestore shape, and **what is still to do (5C)**.
- `INTEGRATION-PLAN.md` — step 4 (the rebuild) and **"Links between tools that must keep working"**.
- `../chs-equipment/PROJECT-CONTEXT.md` — the old tracker's history and traps. The old tracker itself is the git tag
  `old-tracker-final` in `chs-equipment`; never change it.

## What it is

The demo equipment tracker ("Demo" in the hub header), live at `internal.chsnz.co.nz/equipment/`: CHS's demo devices,
loans to hospitals, bookings, scanning (return, count, stocktake), the calendar, history and audit log, retired items,
kits, QR asset labels, Simpro jobs for loans. Used by account managers (often on phones, on site) and Service & Projects.
Rebuilt here as a section of the hub's one app; it replaced the old tracker on **19 Oct 2026**. `/demo/` forwards
every visit here, old links (`?return=`, `?extend=`, `?reassign=`, `?newLoan=`, `?open=`, `?tab=`) with their query and
hash (`apps/demo/build.mjs` writes that page; there is nothing else in `apps/demo`). Nothing should link to `/demo/`.
demo.chsnz.co.nz is the chs-equipment repo's own page and still forwards everything.

## The map

| File | What it owns |
|---|---|
| `src/section.jsx` → `App.jsx` | The section and its views. View and filters live in the hash (`#/loans?am=…`): overview, new, scan, equipment, history, loans, calendar, manage (+ `labels`, not a tab). The Demo tab's badge (`shared/badges.js`). |
| `src/model.js` (~1,600 lines) | **Every rule, pure**: statuses, loan sections, readiness, new loan / add / transfer / return / reassign plans, the loan form (HTML/RTF), kits offered by model (`kitFor`: any device of a trigger's model starts a kit, each accessory model offers every unit of it; Manage, Kits' trigger and accessory boxes search the equipment as they're typed, leaving out what's in the kit: `kitDeviceChoices`, `kitHas`; every change to a kit logs one audit entry from `kitAudit`, its summary, which is also the hub's activity line, in words and counts only, the kit and asset numbers in its detail), import/export, `linkTarget` (old addresses), `teamFrom`, and the forgiving search (`searchEquipment`, `matchLoan`, `searchAll`: ignores spacing and accents, forgives a slip in plain words but never in a word with a digit). Ported from the old tracker; each rule names its old function (`old: …`). Tested in `tests/model.test.mjs` and friends. |
| `src/store.jsx` | The data in React, every change (`write`, audit entry, `logActivity`), Simpro through the proxy, the loan confirmation email (EmailJS), test push, permissions (`can`). |
| `src/db.js` | Where the data is: reads `settings/equipmentCutover` and sends `read`/`write`/`watch` to the old Realtime Database or to `db-paths.js`. Also `readTiles`. |
| `src/db-paths.js` → `db-firestore.js` → `fs-shape.js` | The old database's paths answered from Firestore; one transaction per change, only the documents that changed; documents ⇄ the shapes `model.js` uses. |
| `src/db-local.js` | Made-up data for `npm run dev` with no `.env` (also the emulator seed's equipment). |
| `src/Accessories.jsx`, `src/ManageAccessories.jsx` | A loan's accessories (cuffs, sensors, leads…) by code and quantity, optional (an **Add accessories** button on New loan and the loan form, then Remove accessories: `AccessoriesSwitch`), kept on its form as `accessories` and printed/emailed as a packing list. The picker opens **the accessory list**, kept by the team in Manage, Accessories (import a spreadsheet: Code, Name, Group, Fits; add, change, remove, export), stored in its own Firestore document `settings/equipmentAccessories` (`db-firestore.js` watch/changeAccessoryList), never in the code. **Sets** (`sets` in the same document: a name and lines with quantities, e.g. ED monitoring) are made there or imported from a sheet with Set and Qty columns; they are **not offered on loans** since 17 Dec 2026 (Peter: each loan's accessories are different; `addSet` / `hasSet` / `removeSet` are kept, tested, for if the chips come back). **Choose a grouping** (17 Dec 2026) is a dropdown of the list's own groups (Anaesthesia Accessories, ECG, NIBP Cuffs…, each once with how many, `accessoryGroups`) that narrows the picker to one group, typing searching within it (`accessoryChoices` `group`); × or All groupings shows the whole list again. Then **options within it**, read from the accessories' names as the list has no field for them (`ACCESSORY_FACETS`, `accessoryTags`, `accessoryFacets`, `chooseFacet`; `accessoryChoices` `tags`): Leads (3/4/5/6/10/12-lead; what a name says after " for " is what it fits, so it's left out of the lead count), Patient (Adult, Paediatric, Infant, Neonatal, Vet), Use (Reusable, Disposable), and in some groups only Site (SpO2, temperature), Lead ends and Colour code (ECG), System and Kind (Mounting: GCX/Amico/VESA, arm, bracket, shelf…). Only facets that split the group, in groups of 6 or more, each value with how many it would show given the others; one value a facet, tapped again to take it off. An accessory whose name says none of a facet is hidden once that facet is chosen, so a name worth finding should say it; `store.jsx changeAccessoryDoc` saves items and sets keeping each other. An accessory typed on a loan or into a set (not chosen from the list) goes on the list by itself when it's saved with a name, its group guessed from the name (`newListItems`, `accessoryGroupFor`; `store.jsx listTypedAccessories`, called by the loan form, New loan and a loan's Accessories); one on that loan before isn't added back, so taking one off the list sticks. The rules are `accessoryListFromRows`, `mergeAccessoryList`, `mergeAccessorySets`, `addSet`, `accessoryCatalogue`, `accessoryChoices`, `cleanAccessories`, `lastAccessoriesFor` in `model.js`. **Other codes** (`alts` on an item, 30 Nov 2026): an accessory sold under a CHS code whose bag has a Mindray P/N (MoneyWorks: "040-005973-00 … Sell under CODE CHS100293") is one item with the P/N as another code; the picker search, `listedAccessory`, `newListItems`, the Stock tab (`matchAccessory` gives `code`, the one matched; the form keeps the bag's code) and `stockOnLoan` (one line, under the list's own code) all go by `accessoryByCode`. Edited in Manage (Other codes), imported from an Other codes column, or folded from a MoneyWorks export's "use code" / "sell under code" / "replaces part number" notes (`foldAccessoryCodes`, run by `mergeAccessoryList`); the Stock tab's "It's another code for…" links one. Tested in `tests/accessory-other-codes.test.mjs`. |
| `src/ManageChecklists.jsx` | **Loan form checklists** (30 Nov 2026), Manage › Checklists: what's packed and checked for a kind of loan, e.g. the anaesthetic machine checklist for a clinical trial. A checklist has a name, a demo type (or every loan) and items, each naming the models it's for in brackets ("Suction (A3, A7)", ranges such as "A3-A7"); the items are typed or pasted from a spreadsheet's two columns (`checklistItemsFromText`). Kept in the accessory list's document as `checklists` (`store.jsx changeChecklists`; no rules change: that document takes other fields). **New loan** shows them too, as soon as a device a checklist is for is picked (17 Dec 2026), for the account manager to tick what the loan needs, with **Select all** / Clear all (`ChecklistTicks.jsx`, shared with the loan form; `tickCheck`, `tickAll`; `createLoan` saves only the ticks for items still shown, `shownChecks`, so the loan form opens with them ticked). The loan form shows the checklists for its demo type with the items for the machines on it (`checklistsFor`, `checklistModelFits`: "A9" fits "A9 Anaesthesia"), as tick boxes kept on the form as `checks` (`'<checklist id>/<item id>'`; an item's id is from its text, so ticks survive an edit that keeps the text) and printed, emailed and in the RTF with **Needed** ticked and Packed and Back to tick by hand. "Every loan" suits a checklist for a kind of machine: one whose items all name models still only shows with one of them. A checklist whose items all name models stays off a loan with none of them. Not in the nightly backup yet. Tested in `tests/checklists.test.mjs`. |
| `src/MountingQuestions.jsx` | **Mounting** (17 Dec 2026): for each patient monitor on a loan, how it's set up, so the right stand or wall mounts go out: Roll stand, or Wall mount and then GCX or Amico. Asked once per monitor model (`mountFamily`: the N-series once whatever the part, "N22 Screen" and "N22 CPU" are N22; ePM, iPM, uMEC; VS vital signs monitors; vet monitors, ePM 12M Vet and Vetal 3; not the N1 module or its dock, chargers or modules) on New loan, as soon as one is picked, and on the loan form. **Optional** (Peter's choice): the loan is made without it. Kept on the form as `mounts: [{ family, how }]` (`roll` / `wall` / `gcx` / `amico`; `cleanMounts`, `setMount`; `createLoan` keeps only the monitors still on it, `shownMounts`), carried by `formDoc` / `formFromDoc` / `formOverStored`, said in the audit as "mounting", and printed, emailed and in the RTF as a Monitor / Mounting table (`mountQuestions`, `MOUNTS`). Tested in `tests/mounting.test.mjs`. |
| Screens | `Overview`, `Items`/`BrowseEquipment`/`AssetPicker`, `Loans` (its "Export overdue" button downloads a CSV of every overdue device with its account manager: `overdueRows`) + `LoanActions` (every action on a loan; **I have the devices** (17 Dec 2026): when a loan or booking has started and still waits on devices held by earlier loans, its account manager gets one confirm that moves every ticked device onto it, holder after holder (`model.js` `handoverFor`, `store.jsx` `handover` = `transfer` per holder, then the booking starts for what's now on it); what went back to the office is returned by scanning, as before. Overview's "Confirm devices" rows and `?handover=<BatchID>` open it; the stuck-loan push still says "tap to reassign" and links `?reassign=` (the older Transfer dialog), until `processStuckLoan` in the proxy is changed to link `?handover=`), `NewLoan` + `LoanForm`, `AddToLoan`, `Scan` + `Scanner` (camera: QR with `jsqr`; with `barcodes`, makers' barcodes too, with `@zxing/library` where the browser has no BarcodeDetector, i.e. iPhones: then a 1080p picture, 2× zoom and a torch button where the phone allows, a guide box with only what's in it read, and **Take a photo instead** read in pieces at full detail, `scan-area.js`; call ZXing's `decodeWithState`, as plain `decode()` drops its hints and TRY_HARDER), the camera buttons on Add assets and the item form's asset number and serial boxes (touch screens only; `Items.jsx` `useScanBoxes`; what a scan fills, incl. a maker's GS1/UDI barcode's serial and manufacture date, is `model.js` `scanFill` / `readGs1`; the Device ID box's button reads a photo of the device's network screen on the phone instead, with the Test Bench MAC reader's rules, `shared/ocr.js` + `shared/macRead.js`, filling only empty boxes: `networkFill`; all in `tests/scan-fill.test.mjs`), `Calendar`, `History`, `Manage`, `StockRemoval` + `stock-read.js` (the Stock tab: Form 39 filled in from photos of bag labels, read on the device with `shared/ocr.js` in up to four turns, each part number checked against the accessory list; the part number box searches that list as it's typed, by any code or by words of the description, and picking fills in the code and name (`PartNumberField`, `model.js` `stockPartChoices`, `looksLikePartNumber`); for a demo, **Record on the loan** writes `stock` (how many of an accessory line came out of stock) onto the loan's accessories through `saveAccessories`, shown as **From stock** on the loan card, in the loan form's accessories and on the printed, emailed and RTF form (a column only when some line has it; `loanFormHtml`, `loanFormRtf`); rules in `model.js` `readLabelText` / `matchAccessory` / `stockOnLoan` / `stockRows`; forms kept in localStorage `equipment:stockRemoval`, never in the tracker's data; see README "Stock removal"), `Labels` (lazy, `qrcode-generator`), `TestReports`. Styles in `equipment.css`, components from `shared/ui`. |

Header comments in `db-firestore.js`, `fs-shape.js` and `store.jsx` still say "not used yet" / "both trackers side by
side": **stale**. The tracker has run on Firestore since the cutover and the old tracker is gone.

## Where data lives

- **Firestore, the staff schedule's project** (since 4 Nov 2026; `settings/equipmentCutover.source = 'firestore'`):
  `equipment`, `retiredEquipment` (each with `RetiredDate`, `RetiredReason`, `RetiredNotes` and, for a sale, `RetiredSoldTo` and
  `RetiredInvoice`; retiring has asked for why, the date and a sale's buyer and invoice, all needed, since 18 Dec 2026:
  `retireProblem`; Edit there needs only the date, as older ones lack the rest; its Import updates a known asset number
  with only what the row gives, since 21 Dec 2026, and logs one `retired_import` audit line), `loans/{batchId}` (meta + form + booking, with `status`, `waitingFor`, `assetNos`…; `meta.pastForm` is the form copied
  as its devices come back, every device it listed with the day each came back (`back`) and `returnedOn` once all are,
  since 21 Dec 2026: `model.js keepPastForm` in `store.jsx returnItems`, opened by History's Loan form link once the
  loan's own form is gone, read-only, `PastLoanForm.jsx`. In meta because meta stays when the form goes and older open
  copies of the tracker keep it whole: **they rebuild each loan's document from meta, form and booking and write it
  whole, so a new top-level field on a loan's document is dropped by their next save**;
  test reports in `loans/{id}/reports/{id}/chunks/{n}`, ~900 KB chunks; which loans have any is one collection-group
  query over every `reports`, `allReports`, needing the rule `{path=**}/reports`), `equipmentHistory`, `equipmentAudit`,
  `equipmentKits`, `settings/equipment` (`simproConfig`, demo types), `tileLocations` (written only by Tile sync),
  `equipmentReminders` (the proxy's), `settings/equipmentAccessories` (the accessory list: its own document because copies of the
  tracker from before it rewrite `settings/equipment` whole on every change; **never add a field there that older copies don't know**). Rules: the tracker block in `rules/firestore.rules`, tested by
  `rules/tests/equipment-rules.test.mjs`. **A push doesn't publish rules** — paste the whole file in the console and say so.
- **Old Realtime Database** (`chs-equipment` project): frozen read-only since 5 Nov. Still in the code as the `rtdb`
  side of the switch ("Back to the old database" in Manage) until 5C removes it. Don't write new code against it.
- **People:** the team is `users/{uid}.trackerRole` (`'am'` | `'service'`, set by admins in Settings → People and
  access, `apps/admin/src/tracker.js`); `trackerTester` for test mode; `notifications.demoReminders` per person.
  `accountManagers` is no longer read (5A).
- **Per device:** localStorage `testMode` (`'1'` = test mode), `dev:equipment-db`, `dev:equipment-cutover`.

Keys and formats: a loan is keyed by its `BatchID` (`batch_<ms>`; `testbatch_<ms>` in test mode); loans from before
BatchIDs by `loandoc_` + the encoded `customer|||endDate` (`legacyLoanDocKey`, `metaKey`). Stored dates in loan
records are DD/MM/YYYY (`oldDate`). Timestamps are NZ clock time with NZ's offset then (`nzNow`: `+13:00` in daylight
saving, `+12:00` otherwise); until 24 Nov 2026 every one was marked `+12:00`, so summer ones from before then are an hour
out if read as a moment. Read them with `stampMs` / `fmtWhen` (they take an NZ stamp's clock time as written), never
`new Date(ts)`. Keep the clock time first: stamps are sorted (`orderBy('ts')`) and compared with days as text. Keep both
formats: the proxy, the backup and the project tracker read them.

## Who else reads or writes this data

Change a field and check each of these:

- **Apps Script proxy** (`backend/apps-script/proxy/Code.js`): Simpro job create/update/close, writes `simproJobId`
  back to the loan, demo/stuck/return reminders (pushes open `/equipment/…`), `testPush`, `trackerTeam_`.
  Deploying it is `clasp push` **and** `clasp deploy -i <id>`, then check the live `/exec` (`backend/README.md`).
- **Nightly backup** (`backend/apps-script/backup`), **Tile sync** (`backend/tile-sync`, GitHub Action),
  **migration** (`backend/tracker-migration`, only for the cutover; never run against live data without Jonathan's yes).
- **Project tracker's demo feed**: `apps/projects/src/feed.js` through `apps/admin/src/tracker.js`.
- **Old links that must keep landing** (`linkTarget` in `model.js`, `tests/links.test.mjs`): `?return=`, `?extend=`,
  `?reassign=`, `?handover=`, `?newLoan=`, `?tab=`, via `/demo/` or demo.chsnz.co.nz, from old emails, bookmarks and pushes.
- **Project tracker → New loan**: "Create loan form" opens `/demo/?newLoan=1&ref=…` in a pop-up; `NewLoan.jsx` posts
  `{ type: 'chs-demo-loan-created', ref, batchId, … }` back, same origin only. Change both sides together.
- **Deliveries** (`apps/deliveries`, `src/Trucks.jsx` here): New loan's Delivery truck ticks and a loan's Delivery truck
  button make trips in `deliveries/{id}` that name the loan by `batchId` and follow its `startDate` / `endDate` /
  `longTerm` / `status` (read from `loans/{batchId}` by the Deliveries page and the proxy). Keep those fields' meaning.
- **QR labels** encode `https://internal.chsnz.co.nz/equipment/#/equipment?item=<assetNo>` (`labelUrl`). Labels are
  stuck on devices: never change that address form, only add to what it accepts.

## Rules for changes

- **Rules go in `model.js`, pure, with a test.** Screens and `store.jsx` call them; don't put a rule in a component.
- **Saves are transactions on the documents a change touches** (`db-firestore.js`): when someone else changed one first,
  their version is taken and the rule re-run. Don't add direct `setDoc` calls that bypass that from screens.
- **The loan form email goes only to staff, never a customer.** New loan and Edit show the **Account manager email**
  filled in from the team (`managerEmail`), read-only; `store.jsx emailForm` refuses any address not on the team
  (`isTeamEmail`), as the proxy's catch-up copy does (`sendMissedLoanEmailsRun_`). Don't add a typed recipient.
- **Test mode** (`testbatch_` loans) and the dev server never tell Simpro or send email/pushes (`simpro()` in
  `store.jsx`). Keep that true for anything new that reaches outside.
- **Permissions** are `can(profile, 'equipment.admin' | 'equipment.testMode')` (`shared/can.js`); the old admin password
  is not asked for anywhere and must not come back.
- **Activity log:** every data change logs one line (`logActivity(..., { app: 'equipment' })`, `shared/activity.js`)
  with counts and actions only — never customer names, asset details or note text — beside the tracker's own audit log.
- **Phones first:** account managers use it on site; check the narrow layout (`useNarrow.js`) and dark mode.
- **5C (removing the old database from the code, deleting `/config.adminPassword`, archiving `chs-equipment`) needs
  Jonathan's yes in the chat.** So do moving the cutover switch and anything else people would notice and can't undo.

## Verify

```bash
npm test -w apps/equipment
```

plus the repo's `npm run build`, `npm test -w apps/schedule`, `npm test -w apps/hub`; for a rules change,
`rules/tests/equipment-rules.test.mjs` on the emulator (`rules/README.md`). `npm run dev` with no `.env` runs on
made-up local data; the test copy (`npm run dev:emulators`, README "Test copy") runs it as different people. Simpro,
pushes and email only exist live — check those with README's **Checking the live-only parts**. After pushing, reload
`/equipment/` on the live site and confirm the change (the app updates itself when idle or reopened).
