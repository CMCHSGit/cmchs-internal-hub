# Hub home page — read this before changing anything here

Claude loads this file when working under `apps/hub/`. That folder is two things: **the home page** (and the hub's
other own pages, People, Manage, a news post) and **the shell** every section runs inside (sign-in, header, router,
Ctrl+K, service worker). This is the short map, mostly of the home page; the detail lives in:

- `README.md` (repo root): **The home page** (what feeds each block, the `events.json` / old `announcements.json`
  formats), **Add a tool** (`tools.json`), **People**, **Manage**, **The app shell: one manifest, one service worker**.
- `INTEGRATION-PLAN.md` — step 2 (the shell and router) and how a tool moves in as a section.
- `design/CMCHS Internal Hub v2.dc.html` + `design/UPGRADE-v2.md` — the design the home page is built from.

## What it is

`internal.chsnz.co.nz/` once signed in: the first thing every staff member sees, on PCs and (installed as an app) on
phones. Top to bottom (`Home.jsx`):

1. **Hero** — date, "Kia ora, <first name>", a line with who's out today and who's on call (plus a public holiday), the
   tools-and-people search, and the round-icon **quick launch** row, which each person can **Customise**.
2. **Needs you** — one strip of what's waiting on this person; hidden when nothing is.
3. **At a glance** — In the office / On site / Remote / Out / On call this week; a card opens its list of people.
4. **Asks** panel — asks waiting for you and the latest activity on yours.
5. **News and announcements** (three cards, pinned first, filter tags, "Show all") and **Team news** (the project
   team's weekly update, by section and region).
6. **Who's where today** (directory, by team) beside **Calendar** ("Coming up").
7. **Tools** — every tool by category; then the footer.

Blocks that need data they can't read **hide themselves** rather than erroring (schedule unreadable → glance, directory
and hero line go; Asks unreadable → panel goes).

## The map

| File | What it owns |
|---|---|
| `src/Home.jsx` | The page and every block above: `Hero`, `HeroSearch`, `Glance`, `News`/`NewsCard`, `TeamNews`, `Directory`, `Tools`/`ToolCard`, `Footer`. Keeps what it last showed in a module-level `seen` so coming back from People/Manage doesn't flash. |
| `src/today.js` | Who's where: reads `users`, this week's `schedules`, `oncall` from Firestore and interprets them with **the schedule's own code** (`apps/schedule/src/utils`), so home and schedule never disagree. `buildToday` is pure (tested); weekends show Monday. Resolves `null` when unreadable. |
| `src/news.js` | Announcements: categories, sort/merge with the old `announcements.json`, Team news grouping, `canPost`/`canEdit`, photos (`announcementPhotos`), save/delete, email export, **scheduled posts** (`publishAtMs`: `loadNews()` leaves them out until their time, so anything new that reads `announcements` must too; the phones are told by the proxy's `sendScheduledNews`). `social.js`: reactions, comments, `notifyNews`. `NewsPost.jsx`: one post's page (`#/news/<id>`). |
| `src/tool-news.js` | New tools to announce: a tool in `tools.json` that isn't in `KNOWN_TOOLS`, no post's `toolId`, nor `settings/toolNews.dismissed` → a Tool updates draft in Manage → News. Never add to `KNOWN_TOOLS`. |
| `src/news-inbox.js` | The weekly team update email, saved to a Drive folder by a Power Automate flow and brought into `newsInbox` by `backend/apps-script/news-inbox` (backend README "News inbox"). Manage → News: **Make drafts** opens it split in Paste an email; posting marks it `used`, **Put away** `dismissed`. |
| `src/Enquiries.jsx`, `useEnquiriesBadge.js` | The Enquiries page (`#/enquiries`, its own header tab next to Manage; `#/manage/enquiries` still redirects) and the tab's live red count of `status == 'new'` enquiries, shown only to the enquiry team (it sets the `enquiries` badge, `needs.js` words it). |
| `src/enquiries.js` | Website enquiries (the Enquiries page; the tab shows for `isEnquiryTeam` (Sales, Management, admins: everything, and Website stats) and for the Engineers team, who see the Service request ones only: `enquiryScope` is `all`, `service` or null, and an Engineer’s list and red count must query `topic == 'Service request'` or the rules refuse them): statuses new / picked / done, sorting, load, **I'll take this**, the private note, admin delete (parts, then files, then the enquiry), attachments read back from `files/{n}/parts/{k}` through `apps/asks/src/files.js`. Written only by `backend/apps-script/web-enquiries` (backend README "Website enquiries"); `ENQUIRY_TEAMS` must match the script and `isEnquiryTeam()` in `rules/firestore.rules` (a test checks). The activity log gets a line when one is worked, never the customer's details. Tests: `tests/web-enquiries.test.mjs`. |
| `src/PictureViewer.jsx`, `pictureTrim.js` | An enquiry's picture attachment opens **in the page** (not `window.open` of a `blob:` address: some phones block a pop-up opened after the file loads, and the bare tab showed the customer's blank margin). `pictureTrim.js` (pure, tested in `tests/picture-trim.test.mjs`) finds the empty white margin on a small copy; the viewer crops to the content, zooms (buttons, +/−/0, double-tap) and scrolls, with "Show whole picture" to undo the crop. PDFs still open in a tab; other files download. Its styles (`.pv*`) are at the end of `hub.css`. |
| `src/WebStats.jsx`, `webstats.js` | Enquiries > **Website stats**: visits to the public website, from the `webStats` counters the web-enquiries Apps Script adds to (`{ day, dim, key, n }`; counts only, nothing per visitor). `webstats.js` has the pure parts (`summarise`, `rangeDays`, `top`, New Zealand days) and the read; `WebStats.jsx` the KPI tiles, daily bars and tables. A pie of page views by product area (`productAreas`, `donutSegments`; each area has a fixed colour, the dataviz default palette, so an area keeps its colour; the three smallest areas are grouped as Other products; its legend and the daily chart’s “Show as a table” carry every figure). Top pages show each page’s title (`pageName`: the `title` kept on the page counter, else the address tidied up). Shows average time on a page (overall and per page, from the `dwell` seconds and `dwelln` views counters, up to 5 minutes a view), unique visitors today / this week / this month (from the `visitor`, `visitorw`, `visitorm` counters), pages per visit and per visitor, and views by area of the site (`sectionOf`). Read only by the enquiry team (rules). Enquiries also carry `journey`, the pages viewed in the visit that sent them. |
| `src/asks.js`, `AsksPanel.jsx`, `useAsksBadge.js` | The Asks panel and header badge: same queries and `asks:seen` marks as Asks itself, via `apps/asks/src/model.js` (see `apps/asks/CLAUDE.md`). |
| `src/needs.js`, `NeedsYou.jsx` | "Needs you": pure `needsYou({ badges, asks })` over the header-tab counts (`shared/badges.js`) and the asks summary. A new section count shows automatically; add it to the list in `needs.js` to word it. |
| `src/tools.js` + root `tools.json` | The tool list: category order and stripe colours, `SERVICE_TOOL_IDS` (in the Service menu, not the home grid), search, recent tools (`hub:recent`), `opensInTab`, `openPhoneApp`. Icons must be in `Icon.jsx`'s map (Lucide; unknown → link icon). |
| `src/home-layout.js`, `HomeCustomise.jsx` | The quick-launch row: tool ids and `{ label, url }` links, max 30, `safeUrl` only (https or a path on this site). Saved to `users/{uid}.homeLayout = { quick: [...] }` and localStorage `hub:home-layout:<uid>`. |
| `src/toolbar-layout.js`, `toolbar-ops.js`, `ToolbarEditor.jsx` | Each person's own **header toolbar** (the pencil beside Settings, wide screens only; phones keep the bottom tabs). `toolbar-layout.js` has the catalogue (the hub's tabs, then every other tool in `tools.json`; `NAV` lives here), the default, and `useToolbarLayout`: `users/{uid}.toolbarLayout = { items, search: 'box'\|'icon', account: 'full'\|'icon' }` plus localStorage `hub:toolbar:<uid>`, read from Firestore once per tab session. `toolbar-ops.js` is pure and tested (`tests/toolbar.test.mjs`): `items` are ids or `{ folder, items }`, folders hold two or more tools (never the Service menu, never a folder), `applyDrop` (before / after / into). `ToolbarEditor.jsx` is the panel under the header (drag, or the small buttons for the keyboard). `Header.jsx` draws it live from the draft; `TabMenu` is the shared drop-down (Service and folders). Only ever read back for the signed-in person. |
| `src/Calendar.jsx` + root `events.json` | "Coming up": `events.json` plus NZ public holidays from the schedule's list (never type holidays in). |
| `src/PushPrompt.jsx`, `push-prompt.js` | The notifications card at the bottom of every page, on phones only, until that phone is registered (`users/{uid}.fcmTokens`): "Turn on", or on an iPhone in Safari how to add the hub to the Home Screen, or where to unblock them. Checked on opening and on every return to the app; "Not now" lasts the rest of the day. When it shows is `push-prompt.js` (pure, `tests/push-prompt.test.mjs`). |
| `src/People.jsx` / `people.js` | The staff directory and HR profiles (`#/people`). **Read `PEOPLE.md` (this folder) before changing it**: its data, who may edit what, the email-keyed private records, placeholders and first sign-in. |
| `src/Manage.jsx` (+ `emailSplit.js`, `suggest.js`, `requests.js`) | News / Tool requests / Feedback (`#/manage`). README has its rules. |
| Styles | `hub.css` (home look; `vite.config.js` scopes it inside `.hub-page` / `body[data-section="hub"]` so it can't restyle other sections), `shell.css`, `palette.css`; components and tokens from `shared/ui`, `shared/tokens`. |
| `src/dev-fixture.js` | Made-up people for `npm run dev` without a `.env` (never in real builds). |

**The shell, same folder:** `main.jsx` (redirect restore, start page `hub:start`, link interception, service worker),
`App.jsx` (sign-in, profile creation, header, lazy-loads every section by id through `sections.js`, `SectionBoundary` for chunks lost to a deploy;
**never `import()` a section's file there**: the shell must not name section files, or every deploy reloads everyone, see README "Updates: only what changed"),
`App.jsx` also counts each section opened (`shared/usage.js`, one effect; README "Tool usage": counts per tool per day, nothing about who, never the page address),
`sections.js` + `section-sources.js` (how a section's file is found, from `build-info.json`; the list of sections, checked against `router.js` by a test),
`router.js` (`SECTIONS`; hub pages still route on `#/people`, `#/manage`, `#/news/<id>`), `Header.jsx`, `Palette.jsx` +
`search.js` (Ctrl+K), `sw.js` (built separately by `vite.sw.config.js`), `public/404.html` (deep links, `MOVED`),
`public/manifest.webmanifest`. Changing these affects **every** section — read README's shell section first.

## Where data lives

- **Firestore, the staff schedule's project:** `users`, `schedules`, `oncall` (read only, by `today.js`);
  `users/{uid}.homeLayout` and `users/{uid}.toolbarLayout` (own record, `isHomeLayout` / `isToolbarLayout` in `rules/firestore.rules`); `announcements` (+ `/comments`)
  and `announcementPhotos`; `settings/toolNews` (new tools not to announce); `newsInbox` (emailed team updates; written only by the Apps Script); `asks` (read, via Asks' rules); `hubRequests` (Manage); `webEnquiries` (the Enquiries tab; written only by the Apps Script).
- **In the repo:** `tools.json`, `events.json`, the old `announcements.json` (until "Move into Manage"), photos in
  `apps/hub/public/news/`.
- **Per browser (localStorage, prefixed `hub:`):** `hub:home-layout:<uid>`, `hub:toolbar:<uid>`, `hub:recent`, `hub:start`;
  `asks:seen` is shared with Asks on purpose. Session: `hub:chunkReload`.

## Rules for changes

- **Read-only on other tools' data.** The home page shows the schedule, Asks and badges; it never writes them. Reuse
  their code (`apps/schedule/src/utils`, `apps/asks/src/model.js`) instead of re-deriving meaning here.
- **Fail quiet, per block.** A block whose source can't be read hides; it never takes the page down or shows a raw error.
- **Keep the first paint light.** Firestore is imported on demand (`today.js`, `asks.js`, `home-layout.js`); sections are
  `lazy()`; big or rare assets stay out of the service worker's precache (`globIgnores` in `scripts/build.mjs`).
- **Links into sections must keep landing:** `/asks/#/mine?ask=<id>`, `#/people/<uid>`, `#/news/<id>` and every tool
  path are in pushes, emails and bookmarks. Moving a tool's address → `MOVED` in `public/404.html`.
- **New `users` field (like `homeLayout`) → change the own-record rule** in `rules/firestore.rules`. A push doesn't
  publish rules: paste the whole file into the console and say so. Saves must still work on this device if refused.
- **Activity log:** posts, reactions/comments, edits, deletes and requests log one line through `src/log.js`
  (`shared/activity.js`, `app: 'hub'`; People through `people.js`) — never post text, comments,
  or who it's about. Customising your own icon row is a personal preference, not data.
- **Phones and dark mode:** check the narrow layout (glance goes to 2 columns under 760px) and both themes.

## Verify

```bash
npm test -w apps/hub
```

Covers `today` (who's where), news, social, needs, asks, search, people, the email splitter and more. Plus the repo's
`npm run build` and `npm test -w apps/schedule`. `npm run dev` with no `.env` runs on sample people; the test copy
(`npm run dev:emulators`, README "Test copy") runs it with real rules as different people. After pushing, reload `/`
on the live site and confirm the change (the app updates itself when idle or reopened).
