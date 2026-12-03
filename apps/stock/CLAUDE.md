# Stock take — read this before changing anything here

`internal.chsnz.co.nz/stock/`, a section of the one app, listed in the **Service menu** (Orders and planning) as
**Stock take**. The plan, the decisions still open and the build steps are in `STOCKTAKE-PLAN.md` (repo root): read it
first. Built so far: **step 1**, setting a stock take up from the export. Counting on phones (step 2), review and
sign-off (3), shelf labels (4) and the dry run (5) come next. `tools.json` has it `"visible": false` until counting
works, so it is reached at `/stock/` and not yet in the menu.

## The ground rules

- **MoneyWorks is only read, never written.** It's MoneyWorks Gold: no API. A stock take starts from its product export
  (tab-delimited text, after Start Stocktake), and ends with accounts typing the differences into MoneyWorks' own
  stocktake. Nothing here may write to MoneyWorks, even if an edition with an API turns up.
- **Blind counts.** Counters never see what MoneyWorks expects or what anything costs: those are only in
  `stocktakes/{id}/expected/`, which the rules let stock admins and approvers read. Don't put a quantity, total or value
  on the stock take itself or in `items/` (everyone counting reads those). The model test checks this.
- **Counts are never overwritten.** Each count is its own record; totals are added up from them (step 2).
- **No product data in the repo** (it's public): tests and `src/sample.js` use made-up products.
- **Activity log** (`store.js`): what was done, in counts. Never product names, quantities or costs.

## The map

| File | What it owns |
|---|---|
| `src/model.js` | Plain, tested: reading the export (`readExport`; columns by name, `COLUMNS`), the snapshot (`hasSnapshot`, `expectedOf`), what to count (`scopeProducts`, `WHICH`, categories), the preview (`summarise`), chunks, and what a new stock take saves (`buildStocktake`). `STOCKED_FLAG` is MoneyWorks' "We stock it" bit (8), **unconfirmed by accounts**. |
| `src/store.js` | Firestore: `watchStocktakes`, `createStocktake` (one batch: the stock take and its chunks), `setStatus`, `loadItems`, `loadExpected`. In memory without a database. |
| `src/App.jsx` | The list (`#/`), one stock take (`#/t/<id>`: tiles, what it counts, MoneyWorks' numbers for stock admins and approvers, cancel). |
| `src/New.jsx` | Set up (`#/new`): what to export, the file, the preview and checks (snapshot, moved since, negatives, missing columns), which products and categories, areas, name. |
| `src/sample.js` | A made-up export for `npm run dev` without a `.env` ("Use a made-up export"). |
| `src/stock.css` | `.st-` styles. On a desktop with a mouse, the Service density layer applies too. |

## Who

`users/{uid}.stockRole`, set by an admin in Settings › People and access (`apps/admin/src/Admin.jsx` `StockRole`):
`counter` counts; `admin` (a stock admin) sets up, reviews and asks for recounts; `approver` signs off. Hub admins do all
three. `shared/can.js` (`stock.count`, `stock.manage`, `stock.signoff`) and the rules (`rules/firestore.rules`, "Stock
take") make the same checks. **A change to the rules is published by pasting the whole file into the Firebase console.**

## Data

| Path | What | Who |
|---|---|---|
| `stocktakes/{id}` | name, status, areas, scope, source (file name, snapshot), productCount, chunkCount, who and when | stock roles read; stock admins write; approvers sign off |
| `stocktakes/{id}/items/{n}` | `{ n, rows: [{ code, desc, cat?, barcode?, other?, unit? }] }`, 400 a chunk | stock roles read; written only while set up |
| `stocktakes/{id}/expected/{n}` | `{ n, rows: [{ code, qty, cost }] }`, the same chunks | stock admins and approvers only |
| `stocktakes/{id}/counts/{cid}` | one count (step 2) | see the rules |
| `stockCodes/{barcode}` | a barcode a counter taught the hub (step 2) | see the rules |

Status: `setup` → `counting` → `review` → `signoff` → `signedoff` → `entered`, or `cancelled` before sign-off.
Never deleted.

## Verify

```bash
npm test --prefix apps/stock
```

Plus `npm run build`, `npm test -w apps/hub` (permissions) and the rules tests (`rules/tests/stock-rules.test.mjs`, on
the emulator: `npm test` in `rules/`, or the Rules tests check on the pull request). `npm run dev` without a `.env` runs
in memory with the made-up export.
