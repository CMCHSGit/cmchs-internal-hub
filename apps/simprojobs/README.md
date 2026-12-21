# Simpro Jobs (`/simprojobs/`, Service menu)

Create, find, change and close Simpro jobs from a phone. Owner: Jonathan Nasrun. Visible to admins and anyone with Simpro access, the same
rule the Simpro relay applies. Mobile first: one column, 56px rows, a full-screen picker with the phone's Back button to leave it.

**This is also what Simpro Deep Search became (14-Dec-2026).** There was a separate read-only search tool at `/simprosearch/`; it is part of this one now,
so a search result opens straight into the job and its Add to it / Close buttons, with no copying of job numbers between tools. Four tabs:
**Dashboard**, **Find a job** (search by what is written in a job, or by a customer asset's serial or asset number; read; export; change; close),
**New job**, **Export** (every job, every customer asset, and what Simpro will search). See "Search, assets and export" below. Old
`/simprosearch/` links forward here (`movedTo` in `apps/hub/src/router.js`, `MOVED` in `apps/hub/public/404.html`); a job page keeps its number.

## Step 1: the new-job form's pickers (read only)

Customer (browse A to Z, or search, Show more), then one of its **Site**s, then **Cost centre** (starts on Service), **Job type**
(starts on Repair), **Charge category**, **Priority** (starts on Standard), and an optional **Technician** (see below). Every lookup is a `GET` through the existing `simproSync` relay, and
the tests fail if one isn't; only step 3 (below) writes.

Where each list comes from (Simpro's own API reference, developer.simprogroup.com/apidoc, v1.0, read 13 Nov 2026):

| Picker | Simpro | Notes |
|---|---|---|
| Customer | `GET /customers/` (`search=any`, `CompanyName`/`GivenName`/`FamilyName` filters, `columns`, `pageSize`, `page`, `orderby`) | company and individual customers; a refused way of asking falls back to the next (`CUSTOMER_VARIANTS`) |
| Site | the customer's own record, `GET /customers/{companies\|individuals}/{id}?columns=ID,Sites`; else `GET /sites/?Customers.ID=` checked row by row | only the `Sites` column is ever readable there (a customer's record also holds banking) |
| Cost centre | `GET /setup/accounts/costCenters/` | |
| Job type, Charge category, Priority | job **custom fields**: `GET /setup/customFields/projects/`, found by name, then `/{id}` for the `ListItems` | not built-in job fields. In CHS's Simpro (confirmed live on 13 Nov 2026 with **Check Simpro**) they are **Job Type**, **Charge category - CHS** and **Priority (incl callouts) - CHS**. Simpro's own "response times" list, which its docs suggest for priority, is empty there and is not used. If a build names them differently, **Check Simpro** shows the names that exist |

- `src/lookups.js`: what to ask and how to read the answer (no React; tested). `src/Sheets.jsx`: the pickers. `src/App.jsx`: the page.
- The form is kept in the browser for the session (a phone that switches apps and reloads the page keeps its choices); the setup lists
  are cached for 30 minutes so a reopened page is instant, and refreshed behind that.
- **Check Simpro** on the page asks every list once and says which worked (counts and list names, never a customer or site name).

### The relay (needs a deploy)

Step 1 widened `SIMPRO_SYNC_ALLOWLIST` in `backend/apps-script/proxy/Code.js`, read only, each rule with a **whitelist of query pieces** (a column or
filter not named can never be sent, repeats included; a list endpoint would otherwise also return record-level columns such as banking):
the customers list only (`columns=` required, limited to ID/Type/CompanyName/GivenName/FamilyName/Archived, plus the name filters, paging and
orderby), a customer's own record only for `columns=ID,Sites`, sites (paging, `Customers.ID`, a small column set), and paging only for
`setup/accounts/costCenters` and `setup/customFields/projects`. It goes live
only after `clasp deploy -i` from an up-to-date checkout (`backend/README.md`); until then each picker says the relay "doesn't allow this
lookup yet". `tests/relay.test.mjs` loads the real `Code.js` and checks what is allowed and what is still refused.

## Step 2: description and notes (no Simpro calls)

A **Title** (needed: one plain line up to 100 characters, no < or >, sent as the job's Name) and two text fields under the pickers (16px, so iOS does not zoom): **Description** (needed) and **Notes** (optional). They are kept with the rest of
the form for the session. `src/draft.js` holds the rules, tested: `missing()` (what the summary says is still to fill in), `toHtml()` (plain
text as the small HTML Simpro's description and notes hold: a blank line is a paragraph, a line break is `<br>`, anything typed that looks like
markup is escaped, never run; used when the job is created) and `hasWork()` (Start again asks first only when there is something to lose).
Jonathan chose description and notes only; asset or serial, contact and due date are left out for now (a serial can go in the notes).

## Step 3: create the job (the first thing here that writes to Simpro)

**Review and create job** opens a review screen, and its **Create job in Simpro** button is the only thing in the tool that sends a write.
- **Plan = preview = action** (`src/plan.js`): the form becomes six steps, the review screen is drawn from those steps (the exact words that
  will be stored, the cost centre, Job Type, Charge category and Priority), and the button runs those same steps. Nothing is sent before the tap.
- **The sequence** is the demo tracker's `createJob`, proven on this Simpro: `POST /jobs/` (`Type: "Service"`, `Name` (the title), `Customer`, `Site`, `Description`,
  `Notes`, `Stage: "Pending"`), `POST .../sections/`, `POST .../sections/{id}/costCenters/` (`CostCenter`), then `PATCH .../customFields/{id}`
  (`Value`) for Job Type, Charge category and Priority. No dates, status or people are set: Simpro's defaults apply. If this Simpro
  insists on a due date, the first step is refused (422) and nothing is created.
- **Never a second job.** Once tapped, the plan is frozen into the run (kept with the form for the session), a double tap can't start two runs,
  and a step that is done is never sent again. A step Simpro refuses stops the run; **Try the remaining steps** resumes from there. A step
  whose answer never came (a dropped connection, a 5xx, the page closed mid-step) is "not sure": the page says to look in Simpro (Find a job)
  before trying again.
- **Relay** (`simproSyncJobWriteError_` in `Code.js`, loaded by `tests/relay-write.test.mjs`): only these four writes, each alone in its call
  and with no query; a job must be a Service job with a customer, a site and a description (and optionally notes), starting as Pending, and no
  other field; a section is empty; a cost centre is only `{CostCenter: id}`; a custom field is only `{Value: short text}`. It also writes the
  activity line ("created a Service job (job N)", job numbers only, never the text). Needs the same deploy as the read rules.
- **How far the writes reach** (`simproJobsScopeError_`, added after the security session's review; `tests/relay-scope.test.mjs`): the relay uses
  the company's one Simpro key, so these writes are held to what the tool does. A section, cost centre or custom field is only added to a job
  that is **Pending** and was made or changed in the last 12 hours (the new job's own stage is sent as `Pending`), so an old or invoiced job
  can't be touched; a custom field is only one named **Job Type** or **Charge Category** in Simpro; a description or note carries only
  `<p>`, `</p>` and `<br>` (the page escapes everything else); one person can make **20 jobs per clock hour** (the count resets on the hour). If Simpro ever doesn't report a job's
  `DateModified` the add is refused rather than assumed fine, and the page shows the reason.
- **Same access as the rest of the tool** (admins and Simpro-access staff), not admin only (Jonathan's decision, 13 Nov 2026: this is a phone tool for the service team). Check who holds Simpro access (Settings, People and access) before the deploy. A job made by mistake can be archived in Simpro
  (the relay already allows `Stage: Archived`); there is no delete.

## Step 4: find, change and close existing jobs (the **Find a job** tab)

The page is "Simpro Jobs" with two tabs: **New job** (above) and **Find a job** (`#/find`, a job is `#/job/123`, its screens `#/job/123/edit` and
`/close`, so the phone's Back button works).
- **Search** is `src/search/search.js` (the old Deep Search's engine): every word typed must be in the job, each in any of
  its number, title, customer, site, description or notes (or an attached customer asset's serial or asset number: see below). Results are in **four sections** (`manage.js groupResults`): **job number and title**
  first (customer and site names go with it), then jobs found **only by their description**, then **only by their notes**, then **only by an attached asset**, newest first, with the
  matching words highlighted in a snippet. A stage chip narrows it. With nothing typed it lists the newest jobs.
- **A job** shows its stage and status, Job type / Charge category / Priority, and its description and notes drawn with the safe rich-text
  drawing (`src/search/SafeHtml.jsx`; the searched words are marked), and the customer assets attached to it. **Add to it or change it** and **Close job** are disabled with a reason when the job's stage doesn't allow them.
- **Add to it or change it**: the title can be changed (replaced, shown from → to; a job with no title can be given one); text is only ever **added to the end** of the description or notes (never replaced: a description can be rich text and tables,
  which a phone's plain text box would flatten), read fresh just before it is written so a note someone added in Simpro meanwhile is kept; and Job type,
  Charge category and Priority can be changed (each its own step, only if it differs). **Close job** is a small form: it starts on what SimproSync does, Stage Complete then Status
  "Job : Completed" (found by name), and you can add a note (to the end of the notes), pick another stage (Pending, Progress, Complete or Archived) and another status
  (Simpro's job statuses, or leave it as it is); only what differs is a step. Pending, Progress and Complete jobs can be changed; Invoiced and Archived jobs can't be.
- **Same rule as creating**: every change is previewed (the exact text; each field "from → to"), goes to Simpro only when the person taps the button on that screen,
  runs one step at a time (a double tap can't start it twice), and says what was and wasn't done if a step stops. Nothing is kept across a reload: the job is
  read again from Simpro, which is the truth.
- **Relay** (needs a deploy; `tests/relay-scope.test.mjs`): the job `PATCH` now also takes `Description`, but only as an **addition to the end of what Simpro holds**
  (the relay reads the job and refuses anything else, and refuses markup other than paragraphs and line breaks in what was added) on a job that is not Invoiced or
  Archived. The three custom fields can be changed on any Pending, Progress or Complete job of any age (a section or cost centre is still only for a job
  made in the last 12 hours). Stage, Status and Notes are as before for the other tools.

## From the Test Bench: a job for tested equipment that has none

The Test Bench's bar (ticked tests) has a **No job yet? Create one…** button beside the job picker when there is Simpro access, tests are ticked and no job is chosen. It only **fills in this form**
(`apps/testbench/src/jobDraft.js`): in the session's draft (`simprojobs.draft`) it puts a **title** ("Testing of new equipment", with the customer when all the tests share one) and a
**description** (the devices, serial and model, up to 40 lines) wherever the form has none yet; the customer, site and the rest are still chosen here, and the job is made only by the
Review screen's **Create job in Simpro**, exactly as above. It also leaves a note of which tests were ticked (`simprojobs.return`, kept six hours); once the job exists the done screen has
**Attach the test reports to job N**, which opens the Test Bench with those tests ticked and the job chosen. A job already made this session starts a fresh form; a run that has not finished is never touched.

## Search, assets and export (was Simpro Deep Search)

All of it is **read only**: every call is a `GET` through the existing `simproSync` relay (`SIMPRO_SYNC_ALLOWLIST`); no relay change was needed to merge. The code is in
`src/search/` (no React in the `.js` files, so the tests run them as they are; `tests/` holds invented jobs and assets only).

- `search.js`: what to ask Simpro and how to read the answer. Each field (Description, Notes, Name, Site, Customer) is its own request, so one Simpro refuses doesn't take the others down;
  the page says which were not searched. **Several words**: every word must be found, each in any place; a quoted phrase is one word. Up to 100 rows a page and 3 pages for each word and place.
- `html.js`, `SafeHtml.jsx`: Simpro's rich text to a small safe tree (a tag allowlist, no attributes but a link's `http(s)/mailto/tel` address, no script, style or frames), drawn as React
  elements. Raw HTML is never put on the page.
- **Serial and asset numbers** (`assetLookup.js`, `attached.js`): customer assets are searched by serial, CHS asset number or customer asset number (each filter in `ASSET_FILTERS` is tried, and a
  row is kept only if its own numbers contain the word, so a filter Simpro ignores can't flood the page). Simpro can't be asked which jobs an asset is attached to, so the jobs at the asset's site
  (the newest 400) are looked through: each job's sections, cost centres and attached assets, 25 requests to a trip. A job found that way joins the results as "On an attached asset", or
  carries an "Attached asset" line in its own section. It starts by itself when a typed word looks like a serial or asset number (a digit and at least four characters), after the text results
  are already showing; otherwise the Find tab offers "Also look at customer assets". If Simpro won't search assets at all, "Look through every customer asset for it" reads them all (up to 20,000, 250 a page) and
  looks here. Ten matching assets at most are looked up at once, and the page says when that or the 400-job limit cut anything off.
- **Export** (`export.js`, `ExportPanel.jsx`): from Find (the results shown) or from one job: number, title, stage, status, issue date, description and notes as plain text, in Markdown (best for
  Cowork), JSON or CSV; customer and site names only if ticked; a zip of 100 jobs a file above 150. One activity line with a count (tool key `simprojobs`).
- **The Export tab**: `BulkExport.jsx` / `bulk.js` export every job (or a stage, or issued since a date), listed 250 a page and read in full 25 to a trip when Simpro doesn't put notes in a list row;
  Stop saves what has been read. `AssetExport.jsx` / `assets.js` export every customer asset (or one asset type; archived only if ticked) with the fixed columns (asset ID, site, customer, type, archived,
  serial) then every custom field by name, as Excel (every cell text, plus a count by site) or CSV. "What can Simpro search?" asks Simpro about each field with a common and a made-up word and says which
  really filter, which ignore the filter and which refuse (counts only).
- Not shown yet: attachments and the job log (the relay doesn't allow reading them).

## Later

- Change other job fields (due date, a different site or customer), or reopen a closed job: not built; the same review-then-yes rule would apply.

## Tests

```bash
cd apps/simprojobs && npm test        # invented customers and sites only; nothing real in this public repo
```

## Technician (optional, on a new job)

The New job form has an optional **Technicians** (any number of Simpro staff: employees and contractors, not plant). It starts on **the person signed in** when they are
exactly one Simpro employee: their Microsoft name is matched to Simpro's staff names (words in any order, accents and case ignored), else the name part of their email
(`peter.lin@…`); two employees with the same name, or none, means no guess and it starts empty. They can pick someone else or "No technician" (a cleared choice stays
cleared). It goes in the create request as `Technicians`, **a list of staff ids** (a list even for one person: a bare number is refused by Simpro with 422 "Technicians: Must be an array"). The relay accepts a list of different ids, and still a bare number from a page opened before this changed (it wraps it).
Not on the Edit screen yet: Simpro's docs describe a job's technicians as a list, and replacing it could drop people, so that waits for a look at a real job.
- Relay: `GET /staff/` is read for the list with a whitelist of query pieces (columns `ID,Name,Type,TypeId` only, paging, ordering, staff type), never a staff member's own
  record; `Technicians` is accepted on create as a list of different whole-number ids (or one, from an older page). Needs the relay redeploy. Check Simpro shows how many staff were found and whether you were matched.

## Filtering jobs by technician (the Find tab)

A **Technician** dropdown on the Find tab (Anyone, **Me** when the person signed in is exactly one Simpro employee, then everyone) narrows the list to the jobs that
person is assigned to. With nothing typed it lists their newest jobs; with a search it keeps only the results that are theirs, in the same three sections; the stage
chips still apply. Nothing is written, and there is no relay change: the job list already takes this kind of filter.
- **How:** Simpro is asked to filter (`Technicians.ID=…`) and the answer is trusted only if **every row** lists that technician, because a filter Simpro silently ignores
  would hand back unrelated jobs. If it refuses or ignores the filter, the newest 750 jobs are read with their technicians and filtered here, and the page says so ("Simpro
  couldn't filter by technician itself, so the newest N jobs were checked"). If this Simpro doesn't list a job's technicians in the job list at all, the page says it can't
  be filtered. With a search, the technician's newest 1,000 jobs are checked against the results (and a note says if that cut anything off).
- **Check Simpro** has a "Jobs by technician" line saying which of those it is on this Simpro (counts only, tried on you or the first employee). Unproven until a real run:
  the docs don't say whether the job list takes this filter.

## Dashboard (the landing tab, `#/dashboard`)

A working list of every open job, for the engineers: **Dashboard | Find a job | New job**. `src/dashboard.js` (pure, tested) holds the rules, `src/Dashboard.jsx` the page,
`src/store.js` the two Firestore collections. Search, filter by stage (Open jobs / Pending / In progress / Complete, Complete loaded on demand and capped at the newest 250),
technician ("Anyone", "No one assigned", "Me", or a person), sort by age, customer, site, due date or technician, and bulk-select. Phones get the same rows as cards.

- **Needs a look.** A **Pending** job made 7 or more days ago that nobody has marked as read is pinned to the top in its own band, longest waiting first. "Opened" here means
  *marked as read in the hub*: Simpro doesn't say who has opened a job. **Mark as read** (per job, per selection, or "Mark all N") is **shared by the whole team** and is the hub's
  own note (`simproJobReads/{company}-{job}`, `by` and `byName` are the person who marked it); it never writes to Simpro. **Mark unread** takes it off. If the marks can't be
  read the pin is turned off and the page says so, rather than pinning everything.
- **Over a month.** Pending or In progress for 30 or more days. Simpro doesn't expose when a job entered its stage, so the morning timer (below) writes down the day it first saw each
  job in its stage (`simproJobWatch`); a job not seen yet is judged from `DateIssued` (Pending) or `DateModified` (In progress), which can only be late, never early.
- **Assign a technician** adds a person to a job (one at a time, never takes anyone off). It is previewed and sent only on the confirm button, like every write here
  (`buildAssignPlan` in `src/manage.js`: re-reads the job, checks the stage, sends `PATCH {Technicians:[...current, new]}`). **Unproven against live Simpro**: try it on a
  non-critical job first. The relay (`simproJobsScopeError_`) only lets a `Technicians` list through that keeps everyone already on the job and adds someone.
- **My people.** A switch under the filters, **Only show my people’s jobs**, keeps the table (and the numbers above it) to the jobs of the people chosen beside it — say Peter and Alex — and, with **Also show jobs with no technician** on (it starts on), to the jobs nobody is on. The switch, the people and that second switch are kept **on that computer** (`localStorage`, `simprojobs.dash.people.<company>`) until changed, unlike the other filters, which last only while the tab is open. While it is on it replaces the Technician list. A Simpro that doesn’t list technicians can’t say whose a job is, so then it is left off. Pure rules: `inPeopleView`, `readPeopleView`, `writePeopleView` in `src/dashboard.js`. Not shared between people or computers: it would need a Firestore rule.
- **Links in:** `#/dashboard?show=stale|look|unassigned` sets the filter (the alert opens `?show=stale`). A job opened from the Dashboard goes **back** to it.

### The month alert (needs the relay deployed and a trigger installed)

`sendSimproJobAlerts` (`backend/apps-script/proxy/Code.js`, `simproJobAlertRun_`, in `shared/jobs.js` as `simpro-job-alerts`) runs each morning at 8am NZ: it reads the Pending and
In progress jobs, updates `simproJobWatch`, and sends **one push** to admins and people with Simpro access who haven't switched it off (Settings → Your notifications, `notifications.simproJobs`):
counts only ("3 Pending jobs and 2 In progress jobs have been there for over a month"), never a customer, site or job text. Each job is told **once per stage**
(`alertedAt`; a job that changes stage starts again). Weekends are skipped, not lost. A job is only marked told if a phone was reached. **The first run sends one message about the
whole backlog.** `tests/relay-alerts.test.mjs`.

### To go live

1. Merge, then **paste `rules/firestore.rules` into the Firebase console** (the Dashboard's marks and the switch need `simproJobReads`, `simproJobWatch` and `notifications.simproJobs`; until then the Dashboard still works but says it can't read or save marks).
2. `git pull`; from `backend/apps-script/proxy`: `clasp push --force`, then `clasp deploy -i <deployment id>` (`backend/README.md`), and check the live `/exec` address.
3. In the Apps Script editor run `installSimproJobAlertTrigger()` once (approve permissions if asked).
4. Try **Assign** on a job nobody minds.
