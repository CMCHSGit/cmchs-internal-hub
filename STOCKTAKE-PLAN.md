# Stock take: the plan

Drafted 02-Dec-2026. **Status: proposed. Nothing is built.** Read `INTEGRATION-PLAN.md` first, as for anything new.

## The goal

The stock take moves off paper. People count on their phones. The hub adds up the counts, finds the differences and
gives accounts a short list to type into MoneyWorks. **MoneyWorks stays the stock ledger.**

## Ground rules

- **The hub only reads from MoneyWorks and never writes to it** (Peter, 01-Dec-2026). We run MoneyWorks Gold, which has
  no API, so the link is a file: a person exports it from MoneyWorks and uploads it to the hub. Accounts types the
  differences into MoneyWorks' own stocktake, and MoneyWorks posts the stock journals.
- **No product data in the repo** (it is public). Exports stay out of git. Tests use made-up rows in the export's shape.
- **A count is never overwritten.** Each count is its own record, so two people counting the same shelf can't undo each
  other. Totals are added up from the records.
- **Activity log:** one line per change, counts only (`shared/activity.js`).

## What the MoneyWorks export gives us

Checked on 02-Dec-2026 against the export made on 01-Dec-2026: File › Export of the Products list, tab-delimited
text, UTF-8, 67 columns, 3,948 products. The columns a stock take needs:

| Column | Used for |
|---|---|
| `Code` | The product's key. |
| `Description`, `Category1`–`Category4` | What counters see and search; splitting the count into areas. |
| `SuppliersCode` | Another code to match, e.g. the Mindray P/N on a bag. |
| `BarCode` | Matching a scan. **Only 187 products have one** (all 14 digits, i.e. GS1). |
| `SOH/Count` | The quantity MoneyWorks expects. |
| `StockTakeStartQty` | MoneyWorks' snapshot. It was 0 for every product in this export because no stock take was running. In an export taken after Start Stocktake, a value that differs from `SOH/Count` means stock moved after the snapshot; the import flags it. |
| `CostPrice` | The value of each difference, shown in the review only. |
| `Flags` | Whether MoneyWorks stocks the product ("We stock it"). It looks like the 8 bit (3,578 products), **to confirm**. |
| `SellUnit` | The unit counted in: "ea" for all but six. |

- 1,355 products have stock on hand. **71 have negative stock**; the hub lists them so they can be fixed in
  MoneyWorks before the first count.
- **The Products export has no location column.** If MoneyWorks location tracking is on, locations come from a
  second export (the Inventory list). If it is off, areas are the hub's own (store room, shelf, van).

## How a stock take runs

1. **Before (accounts):** in MoneyWorks, Start Stocktake (it takes a snapshot), then export the products as above.
   Agree that no stock goes in or out until the count is finished, or note what does.
2. **Set up (stock admin):** Service › Stock take › New stock take, then upload the export. A preview shows what's in the file: products,
   how many are stocked, how many have stock, negatives, total value, which columns were found, and anything wrong
   (e.g. an export taken before the snapshot). Pick the scope (everything stocked, or some categories) and the areas,
   then start counting.
3. **Count (counters, on phones):** pick an area. Scan a barcode or shelf label, or search by code, description or
   supplier code, then say how many (one scan counts one; type a number for a full box). Each count saves straight
   away, and Firestore holds it until the phone has signal. **My counts** lists what you've done, with undo.
   - **Blind count:** counters don't see how many MoneyWorks expects, so they count what is really on the shelf.
   - **A barcode the list hasn't got:** pick the product once and the hub remembers that barcode, so next time it
     scans straight through.
   - **Something not on the list:** add it as "found, not on the list" with a description (and a photo, if decided).
4. **Review (stock admin):**
   - Progress by area and by category.
   - The differences, largest value first.
   - What hasn't been counted. Each such item is set to "count as zero" or "leave as it is" by a person; the hub never
     treats an item as zero by itself.
   - **Recount:** an item goes back to be counted again by someone else. The recount is what goes into the total, and
     both counts are kept.
5. **Sign off (approver, who wasn't a counter):** locks the counts.
6. **Into MoneyWorks (accounts):** the hub's **Differences for MoneyWorks** sheet lists code, description, expected,
   counted and difference, sorted by code as MoneyWorks lists them. Type the counted figures into the Counted column of
   MoneyWorks' Stocktake view (it starts at the snapshot, so only these rows need typing), then Commit and Finish.
   Back in the hub, mark the stock take **Entered in MoneyWorks**. The full record stays for audit: who counted what
   and when, the recounts and the sign-off.

## Where it lives

A new section of the hub's one app: **Stock** (`apps/stock`, at `/stock/`), added by the step 2 recipe in
`INTEGRATION-PLAN.md` (router, section sources, 404 page, service worker allowlist; nothing in the precache).
It doesn't go in the Demo tracker, because the stock take covers the whole store (spares, consumables, X-ray, IT),
not demo devices.

**It's listed in the Service menu** (decided 03-Dec-2026), in the "Orders and planning" group beside Service Orders,
Maintenance and On-call, as **Stock take**. Most of the store is service stock, and the people counting already use
that menu. A tool used once or twice a year doesn't get its own tab in the top bar. It is still its own section at
`/stock/`; being in the menu only means:
- `tools.json`: an entry with `"category": "Service"`, `"link": "/stock/"`, `"opens": "here"`.
- `apps/hub/src/tools.js`: `stock` in `SERVICE_TOOL_IDS`, and `stock: 'orders'` in `GROUP_OF`.
- `apps/hub/src/App.jsx`: `stock` in `SERVICE_TOOLS`, so the Service tab is lit while it's open.
- `apps/hub/src/service-dense.css`: `[data-section="stock"]` in the list, so Review and Sign off fit more rows on a
  desktop. Phones keep the full-size controls (the layer only applies with a mouse on a wide screen).

Service tools aren't on the home page grid. People from outside service (the approver, accounts) get there from the
link in their notification, or by searching (Ctrl+K). If Form 39 stock removal moves in (see Later), the sales team
would use it too, and it should then get its own tab.

## Data (Firestore, the staff schedule's project)

| Path | What | Who |
|---|---|---|
| `stocktakes/{id}` | Name, scope, areas, status (set up, counting, review, signed off, entered, cancelled), dates, who started and who signed off, totals | Counters read; stock admins write |
| `stocktakes/{id}/items/{n}` | What's being counted (code, description, category, barcode, other codes, unit), a few hundred products per document, so a phone reads a handful of documents rather than thousands | Counters read; stock admins write |
| `stocktakes/{id}/expected/{n}` | MoneyWorks' quantity and cost, in the same chunks | **Stock admins and approvers only** (blind count; costs) |
| `stocktakes/{id}/counts/{auto}` | One count: code (or "not on the list" plus a description), quantity, area, who, when, and which count it rechecks | Counters add their own while counting is open and change or remove their own until sign-off; stock admins change any |
| `stockCodes/{barcode}` | A learned barcode → product code | Counters add; stock admins change |

Permissions in `shared/can.js`: `stock.count`, `stock.manage` and `stock.signoff`. Each is given to admins, plus anyone
given that switch in Settings › People and access (as the Knowledge switch works). The rules go in
`rules/firestore.rules`, tested in `rules/tests/stock-rules.test.mjs`. **A person publishes them in the Firebase
console.**

## Scanning and labels

- **Reuse Checklists' scanner** (`apps/checklists/src/Scan.jsx`: the browser's BarcodeDetector, or ZXing on iPhones;
  Code 128, EAN, GS1 DataMatrix, QR). Move it to `shared/` so both sections use one copy.
- **Bluetooth scanner guns** type into the search box, so they work on any phone or PC.
- **GS1 codes** on medical consumables carry the product number (GTIN), lot and expiry. Read them; the GTIN is what
  gets matched.
- **Only 187 products have a barcode in MoneyWorks.** Two things close the gap: learned barcodes (above) and **shelf
  labels**. The hub prints a label for each product or bin with the MoneyWorks code as a barcode, as the Demo tracker
  prints QR asset labels (`apps/equipment/src/Labels.jsx`). Once the shelves are labelled, every later count is a scan.

## Build steps (one PR each)

0. **Answers to the decisions below.**
1. **Section and import:** `apps/stock`, listed in the Service menu (above), with `src/model.js` (pure: read the
   export, check it, scope it, total it) and tests on made-up rows; New stock take with its preview; the Firestore
   shape and rules with their tests (the rules need publishing).
2. **Counting on phones:** areas, scan / search / type, quantities, My counts with undo, not on the list, learned
   barcodes, poor signal. Check the phone layout and dark mode.
3. **Review and sign-off:** progress, differences by value, recounts, items not counted, the sign-off lock, and the two
   sheets (Differences for MoneyWorks; the full count record).
4. **Shelf labels:** product and bin labels with the code as a barcode.
5. **Dry run:** one area or category alongside the paper count; compare the two and fix what differs. Then the first
   real stock take.

**Later, not in this plan:**
- Cycle counts (a few categories each month instead of one big count).
- A check after Finish (export again; the hub confirms MoneyWorks now matches the counts).
- One product list shared with the Demo tracker's accessory list (both come from the same export).
- Form 39 stock removal (Demo › Stock) moving into Stock.
- Reorder alerts from `ReorderLevel` (these would need regular exports).

## Decisions (recommendation first)

1. **Blind count:** yes.
2. **People:** who counts, who signs off (not a counter), who types the differences into MoneyWorks.
3. **Areas:** where stock is kept (one store room, several rooms, vans, consignment stock at hospitals), and whether
   MoneyWorks location tracking is on.
4. **Serial or batch tracked products:** are there any? If so, they're counted per serial or lot, and the Inventory
   export is needed.
5. **The first real count:** everything stocked, after a dry run on one category.
6. **Who sees costs and values:** stock admins and approvers only.
7. **Photos of items not on the list:** keep them (shrunk, in Firestore, as Asks does) or skip them.
8. **"We stock it":** accounts confirms which `Flags` bit it is.
9. **The 71 negative-stock products:** fix them in MoneyWorks before the first count.
10. **Stock movements during a count:** none until sign-off, or noted on the stock take.

## Before each PR

`npm run build`, `npm test -w apps/stock`, `npm test -w apps/schedule`, `npm test -w apps/hub`; the rules tests on the
emulator when rules change; a phone and dark mode; one activity log line for each kind of change.
