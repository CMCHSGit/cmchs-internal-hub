# Database rules

The security rules for both Firebase databases behind internal.chsnz.co.nz.
They moved here on 16 Oct 2026 from the repos they grew up in (step 1 of
`INTEGRATION-PLAN.md`); their earlier history is in those repos.

| File | Database | Was |
|---|---|---|
| `firestore.rules` | Firestore in the staff schedule's Firebase project: `users`, `schedules`, `oncall`, `locations`, `activity`, `toolUsage` (11 Dec 2026: counts of which tools get opened, Settings → Admin → Tool usage; published), `toolUsageTeams` (the same by team; **not yet published**), `maintenance`, `serviceOrders`, `checklists` (27 Oct 2026), `project*`, People, Manage (news, tool requests, feedback), `asks` (9 Nov 2026: files on an ask, `asks/{id}/files` and their parts, published 9 Nov 2026), `pendingAssets` (6 Nov 2026: assets recorded on the new-equipment page; 9 Nov 2026: a recorded asset can be edited; published 9 Nov 2026), `benchOrders` and an `order` field on `benchTests` (6 Nov 2026: the Test Bench's Orders, published 6 Nov 2026), `benchTestStatus` (10 Nov 2026: which Simpro jobs a test's report is on and when it was downloaded, so every laptop shows the same; published 25 Nov 2026), `kbArticles`, `kbParts`, `kbDevices`, `kbJobs` and `users/{uid}.kbEditor` (6 Nov 2026: the Knowledge base, published 9 Nov 2026); and, not used until step 5's cutover, the demo tracker (`equipment`, `retiredEquipment`, `loans`, `equipmentHistory`, `equipmentAudit`, `equipmentKits`, `settings/equipment`, `tileLocations`; and `settings/equipmentAccessories`, the accessory list in Manage, Accessories, 24 Nov 2026, published 25 Nov 2026; and `{path=**}/reports`, staff listing every loan's test reports in one query so a loan card's Test reports button is marked, published 25 Nov 2026) | `cmchs-staff-schedule/firestore.rules` |
| `database.rules.json` | Realtime Database in the `chs-equipment` project: the old demo tracker's. **Locked: no reads, no writes** (published 11 Nov 2026) | `chs-equipment/database.rules.json` |
| `storage.rules` | Cloud Storage, Transfer files only (`photoInbox/{uid}/{id}`). **Not yet published** (15 Dec 2026) | new |

## Publishing: a push does NOT do it

Rules go live only when someone with access pastes them into the Firebase
console: Firestore → Rules, Realtime Database → Rules, or Storage → Rules, then Publish. `storage.rules` is a second paste, into Storage → Rules, and is not published with the Firestore file.

- **Paste the whole file, never a single block.** Publishing replaces every
  rule; a partial paste deletes the rest.
- **Say so in the commit** when a change needs publishing ("not yet
  published"), and add it to the to-do list until it is.
- **Ask before publishing a change people would notice** (anything that can
  stop someone reading or saving).

`database.rules.json` was first published on 20 Oct 2026; until then the
Realtime Database was open to anyone. Before publishing it, `checkDatabaseAuth()`
(proxy) and `checkBackupDatabaseAuth()` (backup) both said READY, and Tile sync's
`CHS_EQUIPMENT_SERVICE_ACCOUNT` secret was set. An unsigned read now gets 401.

Since the move to Firestore (4 Nov 2026) nothing current reads it as a signed-in
person. It was frozen read-only on 5 Nov, and on **11 Nov 2026 locked completely**
(`.read: false`): old copies of the tracker kept on phones by the old Demo app's
service worker could still load equipment and email a loan form, but their save
was refused, so loans were emailed that never existed. Locked, they can't load
anything. The nightly backup and Tile sync read it with service accounts, which
rules don't apply to; the hub's only remaining read (Tile locations, a fallback
when Firestore has none, `apps/equipment/src/db.js`) already copes with a refusal.
To undo: Realtime Database → Rules → history, publish the earlier version.

## Testing

**Automatic:** the workflow `.github/workflows/rules-tests.yml` runs every test
file on the emulator whenever `rules/`, the tracker's code (`apps/equipment/src/`)
or the workflow changes, and shows a green or red tick on the commit. It does not
publish anything and does not stop the site deploying. **On your computer** (needs
Java; run `npm ci` once at the repo root as well, for the tracker data-layer test):

```
cd rules
npm ci
npm test
```

(`rules/package.json` holds the test tools, kept apart from the hub's own install.
On Windows, see the Java "loopback" note below if the emulator stops at once.)

The manual way, which still works, is:

`tests/` runs the real rules engine (the Firestore emulator), not a mock. It
needs Java. From an empty folder outside the repo:

```
npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
```

then, with a `firebase.json` of
`{"emulators":{"firestore":{"host":"127.0.0.1","port":8085}}}` beside it:

```
npx firebase emulators:exec --only firestore --project rules-test "node <path to>/rules/tests/firestore-rules.test.mjs"
```

On Windows, if the emulator stops at once with "Fatal error" and
`firestore-debug.log` says "Unable to establish loopback connection", give
Java a short folder for its internal pipe first:
`JAVA_TOOL_OPTIONS="-Djdk.net.unixdomain.tmpdir=C:/Users/<you>/.uds"` (any
existing folder).

The tests read `../firestore.rules` relative to themselves, so the copy here is
always the one tested.

`firestore.rules` with the home page layout (`users/{uid}.homeLayout`, the Customise button on the home page) was published on 23 Oct 2026. The header toolbar (`users/{uid}.toolbarLayout`, the pencil in the header, `isToolbarLayout`) was published on 14 Dec 2026 (with the Simpro Jobs rules from #216).
`firestore.rules` as of commit `f4a48f3` (the tracker's collections, `settings/equipmentCutover`, `tileLocations`, Checklists) was published on 29 Oct 2026, reported by Jonathan in chat.
`firestore.rules` with the tightened `activity` rule (the hub-wide activity log: the time must be the server's, only these fields, a line of at most 500 characters) was published on 9 Nov 2026 (see below). The log works without it (the old rule accepts every line the apps now write); publish it to stop a person backdating or padding a line.
`firestore.rules` with files on asks (`asks/{id}/files/{fid}` and its `parts`, `fileCount` on an ask, `fileIds` on a comment) was published on 9 Nov 2026 (see below). Until it is, Asks refuses an ask or comment with a file attached ("Missing or insufficient permissions"); everything without a file works as before.

`firestore.rules` with the Simpro Jobs Dashboard (14 Dec 2026: `simproJobReads`, the team-wide "marked as read" notes, and `simproJobWatch`, the morning timer's time-in-stage records, both for admins and `simproAccess` only via `hasSimproAccess()`; and `notifications.simproJobs`, a person's switch for the month alert; tests `tests/simprojobs-rules.test.mjs`, run on the emulator, 34 checks) is **NOT YET PUBLISHED**: paste the whole file into the Firebase console. Until then the Dashboard says it can't read or save "read" marks (and turns the "Needs a look" pin off), and the switch can't be saved; the timer's writes are unaffected (a service account bypasses the rules).

`firestore.rules` with `webEnquiries` (5 Dec 2026: what the website's contact form saves through `backend/apps-script/web-enquiries`, read and worked in the Enquiries tab by Sales, Management and admins; nobody creates one from a browser; tests `tests/webenquiries-rules.test.mjs`, written but **not run** on the machine that wrote them: its sandbox blocked the emulator's local sockets, so `rules-tests.yml` and `npm test` in `rules/` are the check) is **NOT YET PUBLISHED**: paste the whole file into the Firebase console. Until then the Website enquiries tab says it can't read them, and the web app's writes are unaffected (a service account bypasses the rules).

`firestore.rules` with Engineers seeing the Service request enquiries (11 Dec 2026: `isServiceTeam()`, `canSeeEnquiry(topic)` on `webEnquiries` and its `files`/`parts`; an Engineer's list must ask for `topic == 'Service request'`; tests in `tests/webenquiries-rules.test.mjs`) is **NOT YET PUBLISHED**: until it is, an Engineer's Enquiries tab can't read the service requests.

`firestore.rules` with `webStats` (10 Dec 2026: the counters behind Enquiries > Website stats, added to by the `web-enquiries` Apps Script and read by the Sales and Management teams and admins; nobody writes them from a browser; tests in `tests/webenquiries-rules.test.mjs`, **not run** on the machine that wrote them, so `rules-tests.yml` is the check) is **NOT YET PUBLISHED**: paste the whole file into the Firebase console. Until then the Website stats view says it can’t read the statistics, and the Apps Script’s counting is unaffected (a service account bypasses the rules).

`firestore.rules` for Transfer as of 15 Dec 2026 (anyone signed in, not only a Bench team; `isFile()` for a file record of at most 1 GB whose `storagePath` is `photoInbox/{uid}/{id}`; tests `tests/photoinbox-rules.test.mjs`) is **NOT YET PUBLISHED**. `rules/storage.rules` (the file's bytes, owner only, at most 1 GB, no update) is a separate paste into **Storage → Rules** and is **NOT YET PUBLISHED** either. Until the Firestore file is published, a Bench-team photo still sends (the page falls back to the shape the published Photos rules know) but a note, a file, and anyone not on a Bench team are refused. Until the Storage rules are published, a file is refused and pictures and notes still send. Also set a Cloud Storage lifecycle of 31 days on the `photoInbox/` prefix (Google Cloud console): the page deletes an object when its record expires, and the lifecycle is the backstop. The Firestore TTL policies on `shots` and `shotParts` do not delete Storage objects.

`firestore.rules` with notes in `photoInbox` (1 Dec 2026: the Test Bench's Photos tab became the **Transfer** tab: text, pasted screenshots and which device an item came from, both ways between a person's devices; new `kind` and `from` fields and the `isNote` rule; tests `tests/photoinbox-rules.test.mjs`) is **NOT YET PUBLISHED**: paste the whole file into the Firebase console. Until then **photos still send** (the page falls back to the shape the rules published for Photos know) but **sending text is refused** with a plain message, and nothing shows the device. The TTL policies on `shots` and `shotParts` already cover notes; nothing new to set there.

`firestore.rules` with `photoInbox` (1 Dec 2026: the Test Bench's Photos tab, photos sent from a phone to the same person's PC; tests `tests/photoinbox-rules.test.mjs`) was **published on 1 Dec 2026** (Jonathan, in chat: it worked end to end), and the **TTL policies on `expiresAt` for the collection groups `shots` and `shotParts` were set the same day** in the Google Cloud console (Firestore → Time-to-live; from a command line: `gcloud firestore fields ttls update expiresAt --collection-group=shots --enable-ttl --project=<project id>`, and the same with `--collection-group=shotParts`; it needs a role that can edit indexes). The page already hides and deletes expired items for anyone who opens the tab, so the policy is the backstop for items nobody opens again; Firestore deletes within about a day of the time.

`firestore.rules` with `macInbox` (25 Nov 2026: the Test Bench MAC reader's inbox, one document per person holding the Device ID and MACs read on their phone; tests `tests/macinbox-rules.test.mjs`) is **NOT YET PUBLISHED**: paste the whole file into the Firebase console. It also drops `deviceReadings`, which nothing uses any more. Until `macInbox` is published the MAC reader's panel says it can't be shown and a phone's read says it wasn't sent; reading and copying on the same device still work.

`firestore.rules` with `deviceReadings` (25 Nov 2026: a device's Device ID and MACs read on a phone and shown on its row on the Test Bench's Customers tab; tests `tests/readings-rules.test.mjs`, written but **not run** on the machine that wrote them: its sandbox blocked the emulator's local sockets; run `npm test` in `rules/`) was published on 25 Nov 2026, with the whole file as of commit `642d7ae` (next paragraph); its tests have since passed in CI (Rules tests).

`firestore.rules` as of commit `642d7ae` was published whole on 25 Nov 2026, reported by Peter in chat: everything above that was waiting (`benchTestStatus`, `settings/equipmentAccessories`, `deviceReadings`) and `{path=**}/reports` (staff list every loan's test reports in one query, so a loan card's Test reports button is marked). Checked live the same day: the tracker's query is allowed and loans with reports show ✔ Test reports.

`firestore.rules` as of commit `c0adcf7` was published whole on 9 Nov 2026, reported by Peter in chat: everything above that was waiting (the tightened `activity` rule, files on asks, the Knowledge base's `kb*` and `users.kbEditor`, `pendingAssets` with editing) and the tracker's step 5 rules. The emulator tests for `pendingAssets` editing (`tests/pending-rules.test.mjs`) have not been run (no Java on that PC).

`firestore.rules` with `benchTests` and `benchTestData` (the Test Bench's shared previous tests) was published on 4 Nov 2026, reported by Jonathan in chat. Tested in the emulator: `tests/bench-rules.test.mjs`.
