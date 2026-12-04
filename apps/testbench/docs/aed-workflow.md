# AED workflow (Mindray BeneHeart) — context for bringing it into the hub

Written 04-Dec-2026 from SOP30 (BeneHeart AED procedure), the two AED checklists, the AED Device List workbook and this
repo's code. The first quick wins landed the same day (see "Plan"). Read this before building any part of the AED flow;
tick items under "Plan" as they land, with the PR.

**This repo is public.** Keep customer names, staff names, serial numbers, fleet sizes and any password out of this
file, commits and logs. Roles only ("the AED account manager", "a workshop engineer").

## The process today

Source: SOP30 in `CMCHS Files\Service\Customer Data\Human\Mindray\AED` (SharePoint), with `AED Checklist.docx` and
`AED Test Checklist.docx` beside it.

**Before testing.** A sales order for AEDs comes in. Admin raises a Simpro job for the workshop to do the verification,
picks the units from stock and tapes the job card and order to them. More than 5 units go on a trolley; fewer go on the
AED shelf outside the workshop.

**For each unit:**

1. **Unbox.** Put an English Quick Guide in the box next to the Te Reo Māori one. Keep the screws for later.
2. **Asset sticker.** A CHS asset sticker goes on the front. Reseller orders get the reseller's own info sticker instead,
   and no CHS asset number.
3. **Record it** as a new row in the **AED Device List** (see below).
4. **Configure it** with *Mindray AED Tools* on a PC, over micro USB, with the customer battery in. Load the standard
   configuration (below). Turn 4G off by clearing WLAN Setup, unless the order says to keep it. If 4G stays on, run the
   wireless test until AED Alert shows "Normal Network". Screenshot the Device Info tab and the whole configuration into
   a Word file named after the serial number. Save it in the customer's folder, or in `Tested AEDs\<model>` if the
   customer isn't known yet.
5. **Test it.**
   - Visual inspection, using an Ansur template, with the **test battery** fitted.
   - User test, with the **customer battery** fitted. Hold Shock for 5 s and toggle Child → Adult. Fully automatic
     units use the language button instead.
   - Performance test on the **Fluke Impulse 7000DP** (DEFIB → Energy → VFib): three shocks in Child mode, then three
     in Adult mode, each within ±10 %.
   - Save the `.mtr` and a **signed, dated PDF** in the customer folder. Folders hold files like
     `<serial> - Beneheart C1A Visual, PVT <dd.mm.yyyy> Signed.pdf`.
   - Put on a Tested sticker for the month of testing, and screw the back cover on.
6. **Box it.**
   - The AED serial and battery serial on the unit must match the box.
   - Put in the printed signed report and the rescue kit.
   - Tape it, tick the box, and put it on the dispatch table.

**Into Simpro (done by hand today).**

1. Import the assets from `AED Device List.csv`: Import → Assets, asset type **AEDs**, "Update and Create". Map Site ID,
   and match on serial number.
2. Then, on the job:
   - put the AED serial and battery serial in its notes;
   - add the asset to the job's customer assets;
   - attach the test report;
   - set the stage to **Complete** and the status to **Completed**.

**After dispatch.** Admin emails the AED account manager with the device serial, battery serial and tracking. The
account manager adds the unit to **AED Alert** (Mindray's MIOT portal) and forwards the tracking to the customer.

Reseller orders work a little differently:

- Tested rows are highlighted yellow until the unit is in AED Alert.
- When the reseller names the end user, the engineer fills in *Device Admin Username* and changes *Date Installed* to
  the dispatch date.

**Battery or pads replaced later.**

1. Do a user test.
2. In the list, move the old battery serial to Notes, with "battery replaced" and the date.
3. Update the battery serial and expiry, and the pads shelf life.

### Standard configuration (Dec 2024)

From SOP30 and the workbook's *Device Config* sheet:

| Setting | Value |
|---|---|
| Shock series | 1 |
| Adult energies | 200 J, 360 J, 360 J |
| Paediatric energies | 100 J, 100 J, 200 J |
| CPR ratio (adult and paediatric) | 30:2 |
| Language | English |
| Self-test | 03:00, weekly |
| ECG trace | Off, unless ordered. The C2 has it on as standard. |
| 4G / WLAN | Off (details cleared), unless ordered |

## The AED Device List workbook

`AED Device List.xlsx`, in the same SharePoint folder. One workbook for **every customer** (not one per customer like
the monitor asset lists).

The main sheet is **AED Device List**, an Excel table (`Table3`) with one row per unit:

| Column | How it's filled |
|---|---|
| Site ID | Formula: looks up Customer Name in the Reference sheet. This is the Simpro site ID. |
| Serial Number | Typed or scanned |
| Device Model | List: `Device_Model` = Reference!A. BeneHeart C1, C1 Fully Auto, C1A, C1A Fully Auto, C2, C2 Fully Auto, D1, D60, Trainer IIs. |
| Customer Name (required) | List: `Customer_Name` = Reference!C. A new customer is added to Reference with its Simpro site ID. |
| Date Installed (required) | The dispatch date |
| Asset Number | CHS asset number. Not used on reseller units. |
| Asset Owner | Rarely used (staff-held units) |
| Device Admin Username (required) | The end user, when known |
| Manufacturing Date | Typed. The serial number gives it (below). |
| Battery Serial Number, Battery Expiry Date | From the battery |
| Pads Shelf Life | From the pads |
| Email, Username, Password | **Customer portal logins. Never read these into the hub, never copy them anywhere, never log them.** They belong in LastPass. |
| Supplier, Manufacturer | "Mindray". Some rows hold the formula `="Mindray"`. |
| Description/Notes | Free text: battery and pads replacements, faults |
| End of Warranty Date | Formula: Manufacturing Date + 5 years |
| Simpro Job | **Exists but is empty today.** This is the column Simpro Asset Sync reads to attach the units to a job and close it. |

The other sheets:

- **Reference:** Device Model; Site ID + Customer Name.
- **Device Config:** the standard configuration above.
- **Tested - Not Installed:** empty.
- **Faulty_Retired units**
- **AED recall list 2026**
- **Demo AEDs:** only a pointer to the demo register.

Data quirks a reader has to cope with:

- Some *Date Installed* values are text (`27/07/2021`, d/mm/yyyy) rather than dates.
- Site ID and End of Warranty are formulas, so read their **cached values**. Asset Sync's `reader.js` does.
- The other sheets also have a "Serial Number" header. Retired and recall rows must not be pushed to Simpro as if they
  were live units.

### Manufacture date from the serial

Mindray serials carry the year and month: `AF1-5C000000` is December 2025. After the product code comes one digit for
the year's last digit, then 1–9 or A/B/C for the month.

Checked against the list's own Manufacturing Dates on 04-Dec-2026:

- 73 % fall in the same month;
- 86 % are within 2 months;
- trainer serials don't decode.

Good enough to **pre-fill** the field for a person to confirm, and End of Warranty follows from it.

## What the hub already covers

| Step | Today | Already in the hub | Gap |
|---|---|---|---|
| Record the unit | Typed into Excel | **Test Bench:** reads an asset list and says Found / Not found for a serial. **Customers tab:** pending rows, **Copy rows** in the sheet's own column order (`src/newequip/`). | Pending rows have no fields for battery serial or expiry, pads, customer name, admin username or supplier (`FIELDS` in `pending.js`, and the `isPendingAsset` rule). The AED list holds every customer, but the Customers tab expects one list per customer. |
| Configure | AED Tools, screenshots into Word | — | No check of the configuration in the test record |
| Test | Ansur + Impulse 7000DP | **Test Bench template "Mindray BeneHeart C / S Series AED"**, in SOP30's order since 04-Dec-2026: configuration check, visual, battery-load test, ESA612 enclosure and patient leakage and MAP, AED (Child 100/100/200 J, Adult 200/360/360 J, typed in), user and power-on test, boxing up | The Impulse isn't driven, so readings are typed. |
| Report | Ansur PDF, signed by hand, printed | Bench PDF and `.mtr`, print, Saved reports, zip | No signature on the bench PDF |
| Asset into Simpro | Simpro CSV import | **Simpro Asset Sync:** Preview, then Apply. Creates or updates on Serial Number within Site ID; "only these serials" box. Since 04-Dec-2026 the "AED Device List" tab is ticked by itself and starts on the **AEDs** type (`sheetTicked`, `sheetTypeNames` in `core.js`). | A column goes to the Simpro custom field of the **same name**. If the AEDs type has fields called Email, Username or Password, those columns would be copied too: check Preview's columns before the first Apply. |
| Close the job | By hand in Simpro | **Asset Sync:** a **Simpro Job** column attaches the units, appends a note (model and serial), and sets Complete / Job : Completed. **Saved reports:** attach the PDFs, add notes, set stage and status (outbox). | The battery serial in the note was fixed on 04-Dec-2026: a row with no device type (as in the AED list), or one typed AED, gets it. The job must be on the assets' own site or Asset Sync leaves it alone (open decision 2). Reports have to be attached before Asset Sync closes the job. |
| Tell the account manager | Email from admin | — | No notification |
| Battery or pads due | Nobody is reminded | — | The expiry dates are in the list but unused |

## Decisions

Made by Peter on 04-Dec-2026:

1. **Test energies: SOP30 and the Device Config sheet are right.** Test in the delivered configuration: Child
   100/100/200 J, then Adult 200/360/360 J, each ±10%.
   - `AED Checklist.docx` (paediatric 100/100/100 J, adult 200/200/360 J) is out of date.
   - The bench template no longer follows Service Manual 4.4, which rewrites the configuration to 200/300/360 J.
2. **Electrical safety: keep the ESA612 leakage steps** (enclosure, patient, MAP), even though SOP30's Ansur reports
   were visual + PVT only. The C & S series service manual's report sheet includes them.

## Open decisions (Jonathan / Peter)

1. **Where the master list lives.**
   - Excel stays the master: the hub reads it and gives rows to paste.
   - Or the hub becomes the master (Firestore) and exports the workbook and CSV.

   The second removes the Excel step and makes expiry reminders possible. It also changes who edits the list.
2. **Which site the workshop job is on.** In Simpro every asset sits on one customer site, and the list's Site ID is
   that site. A job belongs to one site too.

   Before Asset Sync touches a job from the **Simpro Job** column, it checks that every unit's Site ID is the job's
   site (`apps/simprosync/app.js`, the `wrong` check in the job plan). If even one differs, the whole job is left
   alone: nothing attached, no note, not closed. The preview says why.
   - **Job raised on the end customer's site:** one Apply attaches the units, writes the note and closes the job.
   - **Job raised on a workshop, stock or reseller site**, while the rows carry the end customer's Site ID: Asset Sync
     skips it, so attaching and closing stay manual.

   Which way are AED verification jobs raised?
3. **Signatures.** Is a typed "Tested by <name>, <date>" on the bench PDF enough, or must the PDF carry a signature
   image?

## Plan (proposed 04-Dec-2026; the quick wins were chosen first)

There are no new tools (`INTEGRATION-PLAN.md`, decision 4). The flow lives in the **Test Bench**: its template, Orders
and the Customers tab. Simpro writes still go only through **Asset Sync's Preview + Apply**, and reports through the
Saved reports outbox.

**Quick wins (small, low risk)**

- [x] Asset Sync: an AED's job note carries its battery serial.
      - `isDefib` in `core.js` now also counts a row with no device type (the AED list) and a row typed AED.
      - A row typed as something else still leaves the battery out.
      - Tests: `apps/hub/tests/simpro-notes.test.mjs`, with the AED list's real headers.
- [x] Asset Sync: the "AED Device List" tab is ticked by itself and starts on the **AEDs** asset type.
      - If the company has no AEDs type, it falls back to the default type.
      - The workbook's other tabs stay unticked.
      - Tests: `apps/hub/tests/simpro-sheet-defaults.test.mjs`.
      - Checked live only once someone opens the list in `/simprosync/`.
- [ ] SOP30: fill in the workbook's **Simpro Job** column when the row is recorded. One Apply in Asset Sync, with the
      day's serials in "only", then creates the assets, attaches them, writes the note and closes the job.
- [x] Test Bench AED template (`tools/make-beneheart-templates.mjs`), following decisions 1 and 2:
      - a new configuration check (`config`): energies, CPR, self-test, language, ECG, 4G;
      - the test battery from the visual inspection to the AED test, then the customer battery back in for the user test;
      - the AED step at SOP30's six energies on the Impulse 7000DP;
      - a new boxing checklist (`boxing`): serials match the box, stickers, screws, English guide, rescue kit.

      Engineers only get it once the regenerated file is copied into the SharePoint `Templates` folder. The SharePoint
      copy was identical to the repo copy on 04-Dec-2026.

**The AED flow (medium)**

- [ ] An **AED order**: a Test Bench Order on the Simpro job, listing the units and models.
  - Each unit shows Recorded → Tested → Report saved → In Simpro → Job closed.
  - When every unit has passed, one **Finish job** does two things:
    1. queues the PDFs to the job (outbox);
    2. hands the units, with the job number, to Asset Sync (the existing hand-off, `handoff.js`).
  - The person still presses Preview and Apply there.
- [ ] Record the AED fields during the test, on the bench start screen:
  - serial (barcode);
  - battery serial, battery expiry, pads expiry;
  - manufacture date, pre-filled from the serial.

  Copy them out as a row in the AED Device List's own column order. This means pending rows gain the AED fields: change
  `FIELDS` and the `isPendingAsset` rule together, and the rule needs publishing.
- [ ] When the job closes, tell the AED account manager: serial, battery serial and job. Use a hub notification or
      email with its own switch (`apps/settings/CLAUDE.md`). This replaces admin's email.

**Later (bigger, needs open decision 1)**

- [ ] The AED list in the hub. The workbook and Simpro CSV become exports.
- [ ] Battery and pads expiry reminders to the account manager, 60 days ahead.
- [ ] Replacements recorded in one step, with the old battery serial kept in the history.

## Rules for whoever builds it

- Read the workbook only through `apps/simprosync/reader.js` / `core.js`, never a spreadsheet library. **Never write
  to it.** Graph has `Files.Read.All` only, and a write scope needs IT admin consent.
- **The Email, Username and Password columns are never read, stored, shown or logged.** Skip them by header.
- Match units on serial number with `serialKey` (trim, upper case). Test records can hold several serials
  (`splitSerials`).
- Simpro changes go through Asset Sync's Preview + Apply (assets, notes, stage) or the Saved reports outbox (PDFs),
  never a new direct call. A new Simpro call needs a proxy allowlist entry and a deploy (`backend/README.md`).
- Activity log lines give counts only: no customer names, serials or file names.
