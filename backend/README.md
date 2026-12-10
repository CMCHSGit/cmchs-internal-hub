# Back end

The parts of the site that aren't web pages. They moved here from the
`chs-equipment` repo on 16 Oct 2026, with their git history (INTEGRATION-PLAN.md
step 1). Their earlier history is reached through the merge commits that brought
them in (`git log --oneline 0798b65^2` for the proxy).

| Folder | What | Runs |
|---|---|---|
| `apps-script/proxy/` | The Apps Script web app every tool calls (`shared/proxy.js`): the demo tracker's database pass (`rtdbToken`), Simpro (`simproSync`, the tracker's job create/update/close), pushes (`notifyHubRequest`, `notifyAsk`, `testPush`), and the demo tracker's reminder timers | Google, as a web app |
| `apps-script/backup/` | Nightly 3am backup to Google Drive: the demo tracker (a spreadsheet, and its whole database as JSON to restore from), the project tracker, Asks, and the hub's activity log (a spreadsheet a month, and a JSON file a night; kept for good) | Google, on a timer |
| `apps-script/news-inbox/` | Every 10 minutes: the weekly team update email, saved to a Drive folder by a Power Automate flow, into Manage → News as drafts to check (`newsInbox`) | Google, on a timer |
| `apps-script/web-enquiries/` | The contact form on the public website: a public web app that saves each enquiry (and its attachments) to `webEnquiries` and pushes Sales, Management and the admins; the Enquiries tab is where they work it (`apps/hub/src/enquiries.js`) | Google, when the form is sent |
| `tile-sync/` | Hourly Tile tracker locations into the demo tracker's database, and which devices are newly back at the office | GitHub Actions, `.github/workflows/tile-sync.yml` |

Secrets are never here: the Simpro key and the service-account key are Apps
Script **Script Properties**; Tile's login and the chs-equipment service account
are this repo's **Actions secrets**. The repo is public.

## Apps Script: `clasp push` does NOT make code live

Pushing only updates the project's source. The `/exec` address keeps serving the
deployment version last cut, so a pushed fix isn't running until it is deployed.
This has bitten twice. And the other way round: deploying from a checkout that is
behind GitHub ships without fixes that are already merged.

So, every time:

```bash
git pull                                   # this repo, right before
cd backend/apps-script/proxy
npx clasp push --force                     # --force: a non-interactive shell skips the overwrite prompt
npx clasp deploy -i AKfycbzKLt_IP3GPRiNQkYkCep-_Yee06rDwc3uJGnQQuzjVuCSJOImJnaqDgU-3W3q9Y4OHUw
```

`-i` keeps the same `/exec` address (`shared/proxy.js`). The proxy is at
deployment **@67**. Then check what is actually live:

```bash
PROXY="https://script.google.com/macros/s/AKfycbzKLt_IP3GPRiNQkYkCep-_Yee06rDwc3uJGnQQuzjVuCSJOImJnaqDgU-3W3q9Y4OHUw/exec"
curl -s -L "$PROXY"                                        # {"status":"CHS Simpro Proxy is live"}
```

The backup isn't a web app, so it has no deployment: `npx clasp push --force`
from `apps-script/backup/` is enough, then run `checkProjectsBackup()` in the
editor. A new timer or new permissions need `setupBackups()` run once in the
editor and approved.

The longer story (Script Properties, the IAM roles push needs, how SimproSync
batches calls) is in `chs-equipment/PROJECT-CONTEXT.md` §2–§3.

## Background jobs page

Settings → Background jobs (admins only) lists every timed job and how its last
run went. The list is `shared/jobs.js`; each job writes one document,
`jobRuns/{id}`, when it finishes, and the page reads them. Counts and plain
words only, never names.

- **GitHub workflows:** the last step runs `scripts/report-job.mjs <id> <job status>`
  (the deploy workflow has a final `report` job). A workflow skipped by its `if:`
  reports nothing and shows as "No report yet" or "Overdue". A dry run reports nothing.
- **Apps Script:** `reportJob_(id, ok, message)` in the backup and the proxy; the proxy's
  timers go through `trackJob_`. New permissions: none (same service account).
- **The PC (Excel copies):** `apps/schedule/scripts/jobStatus.mjs`, with the same Firebase key.
- **Adding a job:** add it to `shared/jobs.js` (with how long it may stay quiet), and make it
  report under the same id.
- **Rules:** `jobRuns` is admin-read and has no client writes (`rules/firestore.rules`; must be
  published). The writers are service accounts, which the rules don't apply to.

## News inbox

The weekly team update email reaches Manage → News without anyone pasting it,
forwarding it or asking the writer for anything. No Gmail, and no IT or Microsoft
admin is involved:

1. A **Power Automate** flow in the receiver's own Outlook ("When a new email
   arrives", from the writer, with the usual subject) saves the email's body as an
   `.html` file in a Google Drive folder of `internal@cass.co.nz` (the Google
   account that owns the scripts). Nothing is forwarded, so Exchange's block on
   automatic forwarding doesn't apply.
2. `apps-script/news-inbox/`, running as that account, checks the folder every 10
   minutes. It saves each new `.html` / `.txt` file to `newsInbox/drive-<file id>`
   and moves the file into the folder's `Imported` subfolder.
3. Manage → News shows "The team update email arrived" with **Make drafts** (Paste an
   email, already split) and **Put away**. Nothing is posted until a person presses
   Post.

Who can put a file in the folder is who can send news drafts, so keep the folder
private to that account. It is its own Apps Script project, not part of the proxy, so
the public `/exec` web app never has Drive access. Pictures inside the email are
dropped (the splitter doesn't use them). A forwarded email splits from what was
forwarded. Logs and the Background jobs page give counts only.

### Setting it up (once)

**A. The Drive folder** (signed in to Google as `internal@cass.co.nz`)

1. drive.google.com → New → New folder → `Hub news inbox`. Don't share it.
2. Open it. Its address is `https://drive.google.com/drive/folders/<id>`: copy the
   `<id>` part.

**B. The script** (same account, at script.google.com)

1. Make the project: New project, name it `CMCHS Hub news inbox`. Paste in
   `Code.js`. In Project Settings, tick "Show appsscript.json", then paste that file
   over the editor's `appsscript.json`. If an earlier Gmail version was pasted, replace
   both files whole. (With clasp signed in as that account:
   `npx clasp create --type standalone --title "CMCHS Hub news inbox" --rootDir .` then
   `npx clasp push --force` from this folder, and commit the `.clasp.json`.)
2. Script Properties (Project Settings → Script properties):
   - `NEWS_INBOX_FOLDER_ID`: the folder id from A2.
   - `FIREBASE_SERVICE_ACCOUNT_KEY`: copy the whole value of the proxy's
     `FCM_SERVICE_ACCOUNT_KEY` (same key). Never paste it anywhere else.
   - `FIREBASE_SCHEDULE_PROJECT_ID`: only if not `cmchsstaffschedule`.
   - Delete `NEWS_INBOX_TO` / `NEWS_INBOX_FROM` if they were added for the Gmail
     version. They are no longer used.
3. Choose `setupNewsInbox` in the function menu and press **Run**. Approve the
   permissions (Drive, external requests, timers). On "Google hasn't verified this
   app": Advanced → Go to CMCHS Hub news inbox (it's your own script). It makes the
   `Imported` subfolder and the 10-minute timer.

**C. The rules:** paste the whole of `rules/firestore.rules` into Firebase console →
cmchsstaffschedule → Firestore → Rules → Publish (`match /newsInbox`). Until then
Manage simply doesn't show the card.

**D. The flow** (make.powerautomate.com, signed in with your own Microsoft account,
the one that receives the weekly email)

1. Create → **Automated cloud flow**. Name it `Team update to the hub`. Trigger:
   **When a new email arrives (V3)** (Office 365 Outlook) → Create.
2. In the trigger, open **Show all** (advanced parameters):
   - Folder: `Inbox`.
   - From: the writer's address. Add more, separated by `;`, if someone covers for them.
   - Subject Filter: a phrase that is always in the subject. The match is "contains",
     not case sensitive.
   - Include Attachments: No.
3. **+ New step** → search "Google Drive" → **Create file**. Sign in as
   `internal@cass.co.nz` when it asks, and allow access.
   - Folder path: pick `/Hub news inbox` with the folder icon.
   - File name: in the **Expression** tab, paste
     `concat(replace(triggerOutputs()?['body/subject'], '/', '-'), '.html')`
     (the subject, with any `/` made safe, plus `.html`).
   - File content: **Body** from the trigger's dynamic content.
4. **Save.** If Power Automate refuses because of a "data loss prevention" (DLP)
   policy, the company blocks Outlook-to-Google flows. Fall back to "Paste an
   email", or ask IT.

**E. Check**

1. To test before the real email: add your own address to the trigger's From
   (`writer@…;you@…`), save, and send yourself an email with the subject phrase in
   its subject. Take your address out again afterwards. Or just wait for the real one.
2. A `.html` file appears in the folder within a minute or two.
3. In the script editor, run `checkNewsInbox`. It says "Firestore key works" and
   counts what's waiting, changing nothing.
4. Within 10 minutes the file moves to `Imported`. Manage → News shows the card, and
   Settings → Background jobs shows "Team update email". Put a test away with **Put
   away**.

**Changing the code:** paste the new `Code.js` into the editor (or `git pull`, then
`npx clasp push --force` from `apps-script/news-inbox/`). It isn't a web app, so there
is no `clasp deploy`: the next run uses the new code. New permissions in
`appsscript.json` need `setupNewsInbox` run and approved again. **To stop it:** turn the
flow off, or delete the script's trigger (the clock icon in the editor). **To bring a
file in again:** move it back out of `Imported`.

## Website enquiries

The contact form on the public website (the chs-website repository, `FORM_ENDPOINT` in
`tools/build.mjs`) posts to `apps-script/web-enquiries/` instead of sending an email.

1. The browser posts one JSON body (as `text/plain`, so there is no pre-flight) with the
   form's fields and up to 5 attachments as base64.
2. The script checks it (fields at their own lengths, the topic one of the form's, file
   types pdf / doc / docx / xls / xlsx / txt / png / jpg, 5 MB each and 10 MB together, a
   hidden honeypot field, a form sent in under 3 seconds, more than 3 web links in the message or
   any in the name, the same message from the same address twice in 10 minutes counted once, at
   most 40 an hour in all and 5 an hour from one address). Over the limit it replies with a message
   that says to call 0800 424 797; a honeypot, a link in the name and a repeat are answered "sent"
   and thrown away, and the first two are counted (never kept) as **Spam blocked** in Website stats.
3. It writes the attachments' parts, then `webEnquiries/{id}`, and pushes the phones of the
   **Sales** and **Management** teams and the **admins**, and for a **Service request** the
   **Engineers** team too ("New website enquiry", the topic and the sender's first name, never the message). If `ENQUIRY_EMAIL_TO` is set it also **emails** them the details (name, organisation, email, phone, topic, product and the message, plus a link to the hub; no attachments, which stay in the hub), sent by Google's own mail from the account that owns the script, with Reply-To set to the customer so replying answers them. An email that fails never loses the enquiry: it is already saved. The **customer** also gets an automatic reply ("we have received your message and aim to reply within 1 working day", with 0800 424 797 for anything urgent) unless the property `AUTO_REPLY` is `off`. It is fixed wording plus the topic and a first name that is plain letters; nothing else they typed is repeated. Because the address is whatever the visitor typed, it is sent at most once per address in six hours and is skipped when fewer than 20 emails are left in the day's allowance, so the team's own email comes first. A customer who replies to it reaches `AUTO_REPLY_REPLY_TO`, or the first `ENQUIRY_EMAIL_TO` address if that isn't set.
4. They work it in the Enquiries tab: **I'll take this**, a private note, Done. The
   hub never sends the customer anything; they reply from Outlook.

**Why its own project.** It is a PUBLIC web app (no sign-in), so it must not be part of the
proxy, which holds the Simpro key and every signed-in action. This one can only create an
enquiry and push the team. It uses the same service-account key as the proxy, kept in its own
Script Properties. Logs give counts only, never names, addresses or messages.

**Who sees them:** `isEnquiryTeam()` in `rules/firestore.rules` (Sales, Management, admins; the
same list as `ENQUIRY_TEAMS` in the script and `apps/hub/src/enquiries.js`; a test checks they
agree). The **Engineers** team (`isServiceTeam()`, `SERVICE_TEAMS`) sees and works the **Service request**
enquiries only: their list asks for `topic == 'Service request'` (the rules refuse a list that doesn't),
they get that tab and its red count and no Website stats. Nobody creates one from a browser: the script's
service account bypasses the rules. The people who can see one set status, note and who has it; only an
admin deletes. **The rules must be published** (paste the whole `firestore.rules` into the Firebase
console) or the tab says it can't read them.

### When something breaks, and the nightly backup

- **At the moment it happens:** if an enquiry can't be saved, the visitor is told to call, and the
  team is emailed **the enquiry itself** ("NOT SAVED IN THE HUB: …", attachments lost) so nothing is
  lost, plus an alert. A failed phone push or team email also alerts. Alerts go to `ENQUIRY_ALERT_TO`
  (else `ENQUIRY_EMAIL_TO`) and to the admins' phones, at most once an hour for each kind.
- **Every day about 7am (`dailyCheck`, set up by running `installChecks()` once):** checks the service-account
  key still works, the hub database can be read, the day's mail allowance isn't nearly used up (under 30
  left), and that no enquiry has been waiting over a working day (the automatic reply promises one; a
  Monday allows the weekend). Only a problem sends anything, plus a short "all well" email on Mondays
  (with a note if no enquiry has arrived for 14 days, or no `ENQUIRY_EMAIL_TO` is set), so a silent
  check can be told from a dead one. It reports to Settings → Background jobs as **Website form check**
  (shows "Overdue" if the check itself stops). Alerts carry counts and topics only, never names or messages.
- **Nightly backup:** `apps-script/backup` copies `webEnquiries` (and each attachment once) to Drive at 3am: folder
  **CMCHS Website Enquiries Backups**, a JSON and a spreadsheet a night, kept a year, **Files/** for the
  attachments. It holds customers' names, emails and messages, so keep that folder's sharing to the people who
  need it. Run `checkWebEnquiriesBackup()` once and then `setupBackups()` is already covering it. It shows in
  Background jobs as **Backup: website enquiries**. Restoring is by hand from the JSON.

### Setting it up (once)

1. script.google.com (signed in as the account that owns the other scripts) → New project →
   `CMCHS Hub website enquiries`. Paste in `Code.js` and `appsscript.json` (Project settings →
   "Show appsscript.json"), or `npx clasp create --type standalone --title "CMCHS Hub website enquiries" --rootDir .`
   then `npx clasp push --force`, from `apps-script/web-enquiries/`.
2. Project settings → Script properties: `FIREBASE_SERVICE_ACCOUNT_KEY` = the same JSON key as the
   proxy's `FCM_SERVICE_ACCOUNT_KEY`. (`FIREBASE_SCHEDULE_PROJECT_ID` only if it isn't
   `cmchsstaffschedule`.) Store it in LastPass as the other keys are; never paste it in chat.
   Also `ENQUIRY_EMAIL_TO` = the addresses to email each enquiry to, separated by commas (leave it out for no email). Optional: `SERVICE_EMAIL_TO` = more addresses for the Service requests, and `ENQUIRY_ALERT_TO` = who hears when something breaks (the enquiry addresses otherwise). Optional: `AUTO_REPLY` = `off` to stop the customer's automatic reply (it is on otherwise), and `AUTO_REPLY_REPLY_TO` = where their replies to it go.
3. Run `checkWebEnquiries` in the editor and approve the permissions (including sending email). It says whether
   the key works, how many phones would be told (and for a service request), whether email and the customer's automatic reply are on, who hears about problems, and whether the daily check is scheduled; it saves nothing. Then run `installChecks()` once (approve the permission to set up a timer) and `dailyCheck()` once to see it work.
4. Deploy → New deployment → Web app: **Execute as: Me**, **Who has access: Anyone**. Copy the
   `/exec` address (opening it in a browser should say "CHS website enquiries is live").
5. Put that address in `FORM_ENDPOINT` in the website's `tools/build.mjs`, rebuild and push.
   It is public by design, like `PROXY_URL`.
6. Publish `rules/firestore.rules`.
7. Test with a **dummy enquiry** (never real patient or customer details): it appears in the Enquiries
   tab within seconds, the Sales, Management and admin phones get the push, and the address you typed gets the automatic reply.
   Try one with a PDF attached and open it from the card.

**Changing the code:** `npx clasp push --force` does NOT make it live. Deploy a new version to the
SAME deployment (`npx clasp deploy -i <deploymentId>`) and check the `/exec` address, as for the
proxy. Not covered yet: a per-person switch to mute the push, and a CAPTCHA (Cloudflare Turnstile would be the
free one; worth adding only if spam gets past the checks above).

### Website statistics

The same web app also counts visits for the hub’s **Enquiries > Website stats** view. The website’s own tracker (`js/site.js`, switched on by `ANALYTICS = { provider: 'hub' }` in the website’s `tools/build.mjs`) posts `{ t: 'hit', … }` for each page view and for clicks on the phone number, email address and “Ask about” links. The script adds one to a few counters, `webStats/{day}_{dim}_{key}` = `{ day, dim, key, n }` (days are New Zealand days), and keeps nothing per visitor: it is never given the visitor’s IP address, and no name or email is involved. A random ID kept in the visitor’s own browser only lets the tracker say “new” or “returning” once a day; it is never sent. Visitors with Do Not Track on, and bots, are not counted by the tracker. Unique visitors come from three flags the tracker sends on a browser’s first view of the day, the week (from Monday) and the month (`visitor`, `visitorw`, `visitorm` counters): adding them up since the Monday or the 1st gives unique visitors this week and this month without any visitor code reaching us. Each page counter also keeps the page’s `title` (as the tracker last reported it, trimmed to 100 characters), so the hub’s Top pages list shows titles instead of addresses; pages counted before titles were sent show a tidied version of the address. Time on a page is the number of seconds the page was on screen (counted only while the tab is visible, up to 5 minutes a view), sent when the visitor leaves or hides the page and added to `dwell` (seconds) and `dwelln` (page views that reported a time) for that page; the hub shows dwell ÷ dwelln as the average. Staff can leave their own browser out by opening any page of the website with `?chs_ignore=1` once (`?chs_ignore=0` turns it back on).

Limits to know: only hits from `STATS_HOSTS` in `Code.js` (the live site’s host names and the GitHub Pages staging host; add the live one if it differs) are counted; at most `MAX_HITS_PER_HOUR` (1200) an hour in all (a page view can send two hits: the view, and how long the page was on screen), after which hits are dropped and the counts run a little low, nothing else is affected; each hit is one Firestore request, so the Apps Script account’s daily URL-fetch allowance (check Google’s current limits for your account type) is the ceiling on page views per day. The numbers are indicative, not audited: anyone who knows the address could send fake hits. Publish `rules/firestore.rules` (`webStats`) and redeploy the script (new version, same deployment) before switching the website tracker on.
The enquiry the form saves also keeps `journey`: the pages viewed in that visit (at most 15, valid addresses only), shown on the card.

## Tile sync

Runs every hour (at 20 past) once the repository variable `TILE_SYNC_HERE` is
`true`; a manual run from the Actions tab always works. Needs the secrets
`TILE_EMAIL`, `TILE_PASSWORD`, `CHS_EQUIPMENT_SERVICE_ACCOUNT` (the
chs-equipment project's service-account JSON, for the old Realtime Database) and
the staff schedule's `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
(already set: the Thursday reminder uses them), for Firestore.

**It writes where the tracker reads.** It reads `settings/equipmentCutover` in the hub's
Firestore: while the tracker is on the old database it writes `/tileLocations` there, as
before; once the switch says `firestore` it writes Firestore's `tileLocations/{tileNo}`
(each tile set whole, tiles no longer on the account removed, nothing removed if
the fetch found none). If the switch can't be read it stays on the old database.
A manual run has a `target` choice: `both` fills Firestore ahead of the cutover.
The Firestore side is `hub_firestore.py` (tests: `python -m unittest test_hub_firestore`
in this folder, also run by the workflow). The tracker shows the places in the
Equipment list and an item's record (`readTiles` in `apps/equipment/src/db.js`).
Logs give counts only. An address is only looked up again when the Tile has moved, so an
hourly run is short.

**Back at the office** (`tile_arrivals.py`, tests `test_tile_arrivals` and `test_tile_sync`).
Each run compares every Tile with its record from the run before and adds `atOffice`
(its address contains a piece of `TILE_OFFICE_PLACES`, default `Jack Conway`; separate
several with `;`), `atOfficeFresh` (and it reported in the last `TILE_FRESH_HOURS`, default
6) and, on the run that first sees it at the office with a new report, `arrivedAt`. A Tile
last heard of at the office long ago (a flat battery) is never an arrival, and a record from
before this existed, or a Tile's first sight, only records where it is. Set the two as
repository variables and pass them to the step if the defaults need changing.

**The notice** is the proxy's `sendTileArrivalNotices` (an Apps Script timer, every 30
minutes, told between 7am and 7pm NZ time; an arrival not told within 12 hours is
dropped): for a Tile whose device the tracker has out on a started loan, it pushes the loan's
account manager and the Service team "Back at the office", once (a record in
`tileArrivalNotices`), with a link that opens that loan's Return with the device ticked.
Someone who switched demo reminders off in Settings gets none. Run
`installTileArrivalTrigger()` once in the Apps Script editor after deploying (as
`internal@`: check `npx clasp show-authorized-user` first). The Background jobs page lists it
as "Tile arrival notices".

## `tracker-migration/`: the demo tracker into Firestore

Step 5B of `STEP-5-PLAN.md`: copies the tracker's Realtime Database into the
hub's Firestore, run by hand (`node migrate.mjs`, a dry run unless `--write`).
It needs service-account keys for both projects, given as paths in `HUB_SA`
and `CHS_SA`; keep the key files outside the repo and delete them after. It
prints counts only.
