# Deliveries (`/deliveries/`) — read this before changing anything here

Truck deliveries and collections: for demo loans (asked for in the demo tracker) and anything else. Under Service in the
hub (`tools.json` id `deliveries`). A section of the hub's one app (`src/section.jsx`, registered like the others in
`apps/hub/src/router.js`, `section-sources.js`, `App.jsx`, `sw.js`, `tools.js` and `public/404.html`). No `package.json`
on purpose (as `apps/qr`): its tests run with the hub's, `npm test -w apps/hub`.

Asked for 10-Dec-2026: an account manager starting a loan says whether it needs a truck at the start and/or the end, and
the operations manager is told to book it, ideally a week before. The paper "Delivery Process" sheet is each trip's sheet.

| File | What it does |
|---|---|
| `src/model.js` | **Every rule, pure:** a trip's day (a loan's trip follows the loan: its start for a delivery, its end for a collection, none while long term), where it stands (`tripState`: book now within a week, overdue once its day has passed), the morning reminder (`remindToday`), the list's views and search, a loan's trips (`tripsForLoan`), the activity lines (words and counts, never who it's for), the printed sheet (`sheetHtml`: two copies to an A4 page, text escaped). |
| `src/store.js` | Firestore: `deliveries/{id}`, `settings/deliveries` (`bookers`), the loans the trips come from (read only). A change someone should hear about carries an `event` and only the ids go to the proxy (`notifyDelivery`). With no `.env` it keeps made-up trips in memory; `npm run dev` never tells anyone; nor does a test-mode loan's trip (`test`). |
| `src/App.jsx`, `deliveries.css` | The page: the list (`#/`), a trip (`#/<id>`: book it, the sheet saved as typed, print, done, cancel), New delivery (`#/new`), Who books (`#/settings`, an admin changes it). |
| `../equipment/src/Trucks.jsx` | The tracker's side: New loan's Delivery truck ticks, a loan's Delivery truck button, the truck line on a loan card. |

**Who is told** (`backend/apps-script/proxy/Code.js`, "Deliveries"): a truck asked for or cancelled → the bookers; booked →
whoever asked; each morning at 08:00, trips still to book whose day is within a week → the bookers, once a day
(`remindedOn`). Push, else email. Never the person who made the change. Anyone's switch is
`users/{uid}.notifications.deliveries` (Settings → Notifications). The proxy's day and reminder rules are a copy of
`model.js`'s, between its two "Deliveries, pure" lines: `apps/hub/tests/deliveries-proxy.test.mjs` checks they agree.
Change both together, then deploy the proxy (`clasp push` **and** `clasp deploy -i <id>`, `backend/README.md`).

**Rules** (`rules/firestore.rules`, `isDelivery`; `rules/tests/deliveries-rules.test.mjs`): staff read and change trips,
nobody deletes one, who asked and the loan never change, an `event` is the caller's own; only an admin sets who books.
A push doesn't publish them: paste the whole file into the Firebase console.

**Privacy:** a trip holds a customer, a site contact and an address for the driver; never patient details (QP33). Logs
and the activity log say what was done and how many, never who it's for.

Not yet (ask first): a calendar of trucks, costs and invoices, the carriers' own booking systems, a driver's view.
