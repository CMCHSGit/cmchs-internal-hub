# Deliveries (`/deliveries/`) — read this before changing anything here

Truck deliveries and collections: for demo loans (asked for in the demo tracker) and anything else. Under Service in the
hub (`tools.json` id `deliveries`). A section of the hub's one app (`src/section.jsx`, registered like the others in
`apps/hub/src/router.js`, `section-sources.js`, `App.jsx`, `sw.js`, `tools.js` and `public/404.html`). No `package.json`
on purpose (as `apps/qr`): its tests run with the hub's, `npm test -w apps/hub`.

Asked for 10-Dec-2026: an account manager starting a loan says whether it needs a truck at the start and/or the end, and
the operations manager is told to book it, ideally a week before. The paper "Delivery Process" sheet is each trip's sheet.

| File | What it does |
|---|---|
| `src/model.js` | **Every rule, pure:** a trip's day (a loan's trip follows the loan: its start for a delivery, its end for a collection, none while long term), where it stands (`tripState`: book now within a week, overdue once its day has passed), the morning reminder (`remindToday`), the list's views and search, a loan's trips (`tripsForLoan`), the activity lines (words and counts, never who it's for), the company (`BRANDS`, `brandOf`: Cass Medical unless `brand: 'chs'`, Connected Healthcare; the logo on the sheet, both in `apps/hub/public/brand/`), the Simpro job (`simproJobNo`, `simproJobUrl`; a loan's trip falls back to the loan's `simproJobId`), the rep contacts (`reps: [{ uid, name, mobile }]`, up to `MAX_REPS`; `repsOf` reads an older trip's `repContact` line back, `repText` makes the sheet's line, saved beside them), the printed sheet (`sheetHtml`: two copies to one A4 page, each an exact 148 mm half with no page margin so the browser adds no header or footer and nothing spills onto a second page; long text is cut off, not grown; beside the route's QR code `MAPS_HOW` tells the driver to open it in Google Maps; text escaped). |
| `src/store.js` | Firestore: `deliveries/{id}`, `settings/deliveries` (`bookers`), the loans the trips come from (read only). A change someone should hear about carries an `event` and only the ids go to the proxy (`notifyDelivery`). With no `.env` it keeps made-up trips in memory; `npm run dev` never tells anyone; nor does a test-mode loan's trip (`test`). |
| `src/App.jsx`, `deliveries.css` | The page: the list (`#/`), a trip (`#/<id>`: book it, the sheet kept as typed until **Save** (asked before leaving with changes; Print saves first), print, done, cancel), New delivery (`#/new`: the whole sheet on one page, one Save), Who books (`#/settings`, an admin changes it). `SheetFields` is the sheet's boxes for both; `RepRows` the rep contacts (a name on the staff list fills in their work mobile and keeps their uid). |
| A trip's fields | Beside the sheet's: `booking` `{ day, time, company, driver, ref }` (the truck delivery's day and time, the hire company; **at most 5 keys**, the rules' limit), `truck` `{ size, fuel: 'diesel' \| 'ev', collectDay, collectTime }` (the rest of the booking, kept apart so the rules needn't change), `driverUid` (the driver, one of our staff, picked from the list; a new booking starts with the last trip's driver), `emails` (the **email trail**: the chain already sent about it, pasted for reference; never printed, never sent, never logged; no patient details). The sheet prints the hire truck and when it's collected on its own Truck line. Booking a booked trip again is a `rebooked` event. |
| `src/dockets.js` | **Delivery dockets** (optional): a PDF or a photo, up to 5 MB, kept as Asks keeps files (`apps/asks/src/files.js`): `deliveries/{id}/dockets/{did}` `{ uid, name, type, bytes, parts, atMs }` and its `parts/{0..9}` `{ data }`, written in one batch. A big photo is made a smaller JPEG first. Attached at once (not with the sheet's Save); New delivery attaches them once the trip is saved. Whoever added one, or an admin, removes it. Logged as attached / removed, never the file's name. |
| `../equipment/src/Trucks.jsx` | The tracker's side: New loan's Delivery truck ticks, a loan's Delivery truck button, the truck line on a loan card. |

**Who is told** (`backend/apps-script/proxy/Code.js`, "Deliveries"): a truck asked for → the bookers; booked or its booking
changed (`rebooked`) → everyone on it (whoever asked, the rep contacts on the staff list, the driver, the bookers);
cancelled → the bookers, and everyone on it if it had been booked; each morning at 08:00, trips still to book whose day is within a week → the bookers, once a day
(`remindedOn`). Push, else email. Never the person who made the change. Anyone's switch is
`users/{uid}.notifications.deliveries` (Settings → Notifications). The proxy's day and reminder rules are a copy of
`model.js`'s, between its two "Deliveries, pure" lines: `apps/hub/tests/deliveries-proxy.test.mjs` checks they agree.
Change both together, then deploy the proxy (`clasp push` **and** `clasp deploy -i <id>`, `backend/README.md`).

**Rules** (`rules/firestore.rules`, `isDelivery`; `rules/tests/deliveries-rules.test.mjs`): staff read and change trips,
nobody deletes one, who asked and the loan never change, an `event` is the caller's own; only an admin sets who books;
a docket is added in its adder's name with no more parts than it says, never changed, removed by its adder or an admin.
A push doesn't publish them: paste the whole file into the Firebase console.

**Privacy:** a trip holds a customer, a site contact and an address for the driver; never patient details (QP33). Logs
and the activity log say what was done and how many, never who it's for.

Not yet (ask first): a calendar of trucks, costs and invoices, the carriers' own booking systems, a driver's view.
