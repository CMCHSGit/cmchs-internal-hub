/**
 * CHS Simpro Integration - Google Apps Script Web App
 * =====================================================
 * Receives loan data from the CMCHS tracker (demo.chsnz.co.nz)
 * and creates or updates jobs in Simpro.
 *
 * DEPLOYMENT SETTINGS (critical):
 *   Execute as:    Me  (NOT "User accessing the web app")
 *   Who has access: Anyone  (NOT "Anyone with a Google Account")
 *
 * HOW TO DEPLOY:
 *   1. Paste this code into script.google.com
 *   2. Click Deploy → New deployment → Web app
 *   3. Set the two settings above
 *   4. Click Deploy, authorise when prompted
 *   5. Copy the Web App URL into the tracker's SIMPRO_PROXY_URL constant
 *   6. After any code change: Deploy → Manage deployments → Edit → New version → Deploy
 *
 * DEMO REMINDER SETUP (one-off, run manually from the Apps Script editor):
 *   Run the installDemoReminderTrigger() function once to install a daily
 *   time-driven trigger. It pushes to every Service & Projects team member's
 *   phone as soon as a Demo-type loan enters its notice window — North
 *   Island gets 3 business days, South Island a full business week (5), to
 *   cover the extra inter-island freight time (see
 *   isStartingSoonBusinessDays()). Mirrors the tracker's own
 *   isStartingSoon() so a Monday start notifies Wednesday (North) or the
 *   preceding Monday (South), not mid-weekend. (The matching email and .ics
 *   calendar invite were removed 2026-10-05 along with every other email
 *   this project sent — the Gmail account this script runs as was quarantined under company IT security policy, and mobile
 *   push had already fully replaced email as the real notification channel.)
 *
 * STUCK-LOAN REMINDER SETUP (one-off, run manually from the Apps Script editor):
 *   Run the installStuckLoanReminderTrigger() function once to install a
 *   trigger that runs every 4 hours. It pushes the responsible Account
 *   Manager directly whenever their upcoming booking's start date has
 *   arrived but the equipment it needs is still checked out on another
 *   loan — with a link that opens the tracker straight into the Reassign
 *   modal for that booking. This is the AM-driven replacement for the old
 *   same-batch auto-transfer (which used to move equipment automatically,
 *   client-side, with no server component at all). (The matching email was
 *   removed 2026-10-05 — see the note under DEMO REMINDER SETUP above.)
 *
 * RETURN REMINDER SETUP (one-off, run manually from the Apps Script editor):
 *   Run the installReturnReminderTrigger() function once to install a daily
 *   time-driven trigger covering the OTHER end of a loan — its due-back
 *   date. It pushes the responsible Account Manager (and pushes Service &
 *   Projects) once a loan enters the same island-aware notice window as the
 *   outbound demo reminder — South Island gear needs just as much runway to
 *   ship BACK in time. Repeating overdue pushes (fired daily, every 7 days
 *   once past the due date) were removed 2026-09-23. The due-back .ics
 *   calendar invite that briefly replaced it (sent once, at loan creation)
 *   was itself removed 2026-10-05 — see the note under DEMO REMINDER SETUP
 *   above — so a loan's due date now relies solely on this push reminder.
 *
 * PUSH NOTIFICATIONS SETUP (one-off, required before sendPushToPerson_()
 * does anything — see getFcmAccessToken_() below for why a service account
 * is needed instead of the simpler Web Push VAPID approach):
 *   1. Firebase Console → Project settings → Service accounts →
 *      "Generate new private key" — downloads a JSON file. Keep it private.
 *   2. In THIS Apps Script project: Project Settings (gear icon, left
 *      sidebar) → Script Properties → Add script property.
 *        Name:  FCM_SERVICE_ACCOUNT_KEY
 *        Value: the entire contents of that downloaded JSON file, pasted
 *               as-is (one line is fine, Apps Script doesn't care).
 *      Never paste that key into this source file — it's a private
 *      credential and this file lives in a shared git repo.
 *
 * SIMPRO JOB CREATION WIND-DOWN:
 *   New jobs are no longer created by default — see the /simproConfig.json
 *   read in handlePayload()'s create branch below. The tracker's Settings →
 *   Simpro Job Health toggle writes {createJobs, windDownFrom, changedBy,
 *   changedAt} to that path; this proxy reads it live on every create
 *   request rather than trusting a client-side flag, so an already-open tab
 *   or installed PWA running old JS is refused too, not just fresh page
 *   loads. Updating and closing existing jobs are untouched — those are
 *   separate branches above and must keep working until every outstanding
 *   job has been closed out.
 */

// ── Configuration ─────────────────────────────────────────────────────────────
const SIMPRO_BASE_URL = 'https://cass.simprosuite.com/api/v1.0';
const SIMPRO_COMPANY  = 3;
const SIMPRO_SITE_ID  = 2377;
const SIMPRO_CUSTOMER = 2027;
const SIMPRO_COST_CTR = 15;

const SIMPRO_CUSTOM_FIELDS_STATIC = [
  [8, 'Standard'],
  [4, 'Internal']
];
const SIMPRO_JOB_TYPE_FIELD   = 44;
const SIMPRO_JOB_TYPE_DEFAULT = 'Demo';

const FIREBASE_BASE = 'https://chs-equipment-default-rtdb.asia-southeast1.firebasedatabase.app';

// Script Properties (Apps Script → Project Settings → Script Properties),
// not committed constants — this repo is public, and these values previously
// sat in plain text here. SIMPRO_API_KEY is the same key the tracker already
// uses. FIREBASE_SCHEDULE_PROJECT_ID is cmchs-staff-schedule's own Firebase
// project id (Firebase console → Project settings, or the GitHub Actions
// secret VITE_FIREBASE_PROJECT_ID) — a different, unrelated Firebase project
// from this tracker's own RTDB — used only to check SimproSync callers' ID
// tokens were really issued by that project, not to access any of its data.
function simproKey_() {
  const k = PropertiesService.getScriptProperties().getProperty('SIMPRO_API_KEY');
  if (!k) throw new Error('SIMPRO_API_KEY script property is not set');
  return k;
}

function scheduleFirebaseProjectId_() {
  const id = PropertiesService.getScriptProperties().getProperty('FIREBASE_SCHEDULE_PROJECT_ID');
  if (!id) throw new Error('FIREBASE_SCHEDULE_PROJECT_ID script property is not set');
  return id;
}

function apiHeaders_() {
  return {
    'Authorization': 'Bearer ' + simproKey_(),
    'Content-Type':  'application/json',
    'Accept':        'application/json'
  };
}

// ── POST handler — called by the tracker ──────────────────────────────────────
function doPost(e) {
  try {
    const raw = (e.postData && e.postData.contents) ? e.postData.contents : '';
    if (!raw) {
      Logger.log('doPost: empty body');
      return respond({ success: false, error: 'Empty body' });
    }
    const payload = JSON.parse(raw);
    // The action only: the body carries the sign-in token and loan details.
    Logger.log('doPost: ' + (payload.action || (payload.close ? 'close' : payload.jobId ? 'update' : 'create')));
    return handlePayload(payload);
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return respond({ success: false, error: err.toString() });
  }
}

// ── GET handler — a health check, nothing more ──────────────────────────────
// This used to run any payload passed as ?data=, which made every action the
// POST handler takes — closing or updating a Simpro job — something a plain
// link could do: pasted in a chat, prefetched by a mail scanner, or opened
// by a crawler. Nothing used it (the tracker and the tools all POST), so it
// now only answers whether the proxy is up.
function doGet() {
  return respond({ status: 'CHS Simpro Proxy is live' });
}

// ── Core logic ────────────────────────────────────────────────────────────────
function handlePayload(payload) {
  // Test-notification panel (desktop Settings / mobile More → Test
  // notifications) isn't a Simpro job action at all, so it's dispatched
  // before anything below ever looks at jobId.
  // The demo tracker trades a hub (staff schedule) sign-in for a pass to its
  // own database — see rtdbTokenProxy_.
  if (payload.action === 'rtdbToken') return rtdbTokenProxy_(payload);

  // SimproSync checks its own (stricter) access below. Everything else needs a
  // hub sign-in that has finished signing up — always: every caller (the
  // tracker, Asks, news, Manage, the tools) sends one, and the old tracker
  // that didn't has been retired. (This used to be soft until the Script
  // Property REQUIRE_TRACKER_SIGNIN was set; that setting no longer matters.)
  let caller = null;
  if (payload.action !== 'simproSync') {
    caller = tryVerifyStaff_(payload.idToken);
    if (!caller) {
      Logger.log('Refused a request without a valid sign-in (' + (payload.action || (payload.close ? 'close' : payload.jobId ? 'update' : 'create')) + ').');
      return respond({ success: false, error: 'Sign in to use this.' });
    }
  }

  if (payload.action === 'testPush') return sendTestPush_(payload, caller);

  // The hub's Manage → Tool requests / Feedback: tell the engineering team.
  if (payload.action === 'notifyHubRequest') return notifyHubRequest_(payload);

  // Someone signed in with no team: match them to the entry an admin made for them, if there's one.
  if (payload.action === 'claimPlaceholder') return claimPlaceholder_(caller);

  // Someone signed in to the hub for the first time: tell the admins (Settings → People and access).
  if (payload.action === 'notifyNewUser') return notifyNewUser_(payload, caller);

  // The hub's Asks: tell the people an ask's latest change concerns.
  if (payload.action === 'notifyAsk') return notifyAsk_(payload);

  // Checklists: tell the people (and teams) a checklist has just been shared with.
  if (payload.action === 'notifyChecklistShared') return notifyChecklistShared_(payload, caller);

  // Deliveries: a truck asked for, booked or cancelled; tell whoever books them, or whoever asked.
  if (payload.action === 'notifyDelivery') return notifyDelivery_(payload, caller);

  // The hub's company news: a new post to everyone, a comment to the thread.
  if (payload.action === 'notifyNews') return notifyNews_(payload);

  // SimproSync (schedule.chsnz.co.nz/simprosync/) relaying Simpro calls
  // through this proxy instead of holding the Simpro key itself — see
  // simproSyncProxy_() below.
  if (payload.action === 'simproSync') return simproSyncProxy_(payload);

  // Anything else is the demo tracker's own Simpro job: close, update or create.
  if (payload.action) return respond({ success: false, error: 'Unknown action' });

  // jobId may be a pending-placeholder object { status:'pending', ts:... }
  // from the tracker's duplicate guard — treat that the same as no jobId
  const rawId = payload.jobId;
  const jobId = (rawId && typeof rawId === 'object') ? null : (rawId || null);
  if (jobId !== null && !/^\d{1,10}$/.test(String(jobId))) return respond({ success: false, error: 'Bad job number' });
  // pdfKey names a loan in the tracker's database (a path segment there).
  if (payload.pdfKey != null && !/^[A-Za-z0-9_.:-]{1,200}$/.test(String(payload.pdfKey))) return respond({ success: false, error: 'Bad loan key' });

  Logger.log('handlePayload: ' + (jobId ? (payload.close ? 'close' : 'update') + ' job ' + jobId : 'create'));

  // Closing and updating: any staff member does these as they return or edit
  // a loan, but only on the tracker's own demo jobs, never any other Simpro job.
  if (jobId && !isDemoJob_(jobId)) {
    Logger.log('Refused: job ' + jobId + ' is not a demo loan job.');
    return respond({ success: false, error: 'Job ' + jobId + ' is not a demo loan job' });
  }

  if (jobId && payload.close) {
    // ── Close completed loan ─────────────────────────────────────────────────
    closeJob(jobId);
    Logger.log('Job closed: ' + jobId);
    return respond({ success: true, action: 'closed', jobId: jobId });
  } else if (jobId) {
    // ── Update existing job ──────────────────────────────────────────────────
    updateJob(jobId, payload);
    Logger.log('Job updated: ' + jobId);
    return respond({ success: true, action: 'updated', jobId: jobId });
  } else {
    // ── Create new job ───────────────────────────────────────────────────────
    // Job creation is being wound down (see SIMPRO_CFG in index.html — the
    // client gates this too, but a tab or installed PWA that was already
    // open keeps running whatever JS it loaded, for days, without
    // re-fetching, so it can still send a create request long after the
    // client-side gate shipped. This is the backstop for that case.
    //
    // allowCreate is sent only by the tracker's manual "Create Job" button
    // (Settings → Simpro Job Health) — the deliberate exception kept for the
    // wind-down. An older cached client never sends it, so it's refused here
    // even though its own gate is missing.
    //
    // The manual button is in the tracker's Manage, for admins: allowCreate is
    // only honoured from a hub admin, so it can't be used to make jobs at will.
    const simproCfg = fetchFirebaseJson('/simproConfig.json');
    const createJobsEnabled = !!(simproCfg && simproCfg.createJobs === true);
    const manualCreate = payload.allowCreate === true && caller && caller.admin;
    if (!createJobsEnabled && !manualCreate) {
      Logger.log('Job creation disabled — refused create' + (payload.allowCreate === true ? ' (manual, not an admin)' : '') + '.');
      // An old client writes a {status:'pending'} placeholder before POSTing
      // and then polls for a real ID; clear it so the loan reads as "no job"
      // rather than stuck pending forever, which would hide it from both the
      // Job # badge and Missing Simpro Jobs.
      if (payload.pdfKey) {
        putFirebaseJson('/loanDocs/' + encodeURIComponent(payload.pdfKey) + '/simproJobId.json', null);
      }
      return respond({ success: false, action: 'creation-disabled' });
    }
    const newId = createJob(payload);
    Logger.log('Job created: ' + newId);
    if (newId && payload.pdfKey) {
      writeJobIdToFirebase(payload.pdfKey, newId);
    }
    return respond({ success: true, action: 'created', jobId: newId });
  }
}

// ── Create a full Simpro job ──────────────────────────────────────────────────
function createJob(data) {
  const description = buildDescription(data);

  // Step 1 — create the job
  const jobResp = simproFetch(
    '/companies/' + SIMPRO_COMPANY + '/jobs/',
    'post',
    {
      Type:        'Service',
      Site:        SIMPRO_SITE_ID,
      Customer:    SIMPRO_CUSTOMER,
      Name:        'Demo Loan - ' + (data.loanTo || 'Unknown'),
      DateIssued:  data.startDate || today(),
      DueDate:     data.endDate || data.startDate || today(),
      Stage:       'Pending',
      Description: description
    }
  );
  if (!jobResp.ok) throw new Error('Job creation failed (' + jobResp.code + '): ' + jobResp.body);
  const jobId = jobResp.json.ID;

  // Step 2 — add a section
  const secResp = simproFetch('/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId + '/sections/', 'post', {});
  if (!secResp.ok) throw new Error('Section creation failed (' + secResp.code + '): ' + secResp.body);
  const sectionId = secResp.json.ID;

  // Step 3 — add cost centre
  simproFetch(
    '/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId + '/sections/' + sectionId + '/costCenters/',
    'post',
    { CostCenter: SIMPRO_COST_CTR }
  );

  // Step 4 — set static custom fields
  SIMPRO_CUSTOM_FIELDS_STATIC.forEach(function(cf) {
    simproFetch(
      '/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId + '/customFields/' + cf[0],
      'patch',
      { Value: cf[1] }
    );
  });

  // Step 5 — set job type field (field 44), default to 'Demo'
  var jobType = (data.jobType && data.jobType.trim()) ? data.jobType.trim() : SIMPRO_JOB_TYPE_DEFAULT;
  simproFetch(
    '/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId + '/customFields/' + SIMPRO_JOB_TYPE_FIELD,
    'patch',
    { Value: jobType }
  );

  return jobId;
}

// Whether a Simpro job is one of the tracker's demo loan jobs: made by
// createJob above (the internal customer, named "Demo Loan - …"). Remembered
// for six hours either way, so a return doesn't cost an extra Simpro call each time.
function isDemoJob_(jobId) {
  const cache = CacheService.getScriptCache();
  const key = 'demojob:' + jobId;
  const hit = cache.get(key);
  if (hit) return hit === '1';
  const resp = simproFetch('/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId, 'get');
  if (!resp.ok) { Logger.log('isDemoJob_: could not read job ' + jobId + ' (' + resp.code + ')'); return false; }
  const job = resp.json || {};
  const ok = /^Demo Loan - /.test(String(job.Name || '')) && Number(job.Customer && job.Customer.ID) === SIMPRO_CUSTOMER;
  cache.put(key, ok ? '1' : '0', 21600);
  return ok;
}

// ── Close a completed Simpro job ──────────────────────────────────────────────
function closeJob(jobId) {
  const resp = simproFetch(
    '/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId,
    'patch',
    { Stage: 'Complete' }
  );
  Logger.log('Job close (' + jobId + '): ' + resp.code + ' ' + resp.body);
  if (!resp.ok) Logger.log('Job close failed (' + resp.code + '): ' + resp.body);
}

// ── Update an existing Simpro job ─────────────────────────────────────────────
function updateJob(jobId, data) {
  const resp = simproFetch(
    '/companies/' + SIMPRO_COMPANY + '/jobs/' + jobId,
    'patch',
    {
      Name:        'Demo Loan - ' + (data.loanTo || 'Unknown'),
      DueDate:     data.endDate || data.startDate || today(),
      Description: buildDescription(data)
    }
  );
  if (!resp.ok) Logger.log('Job update failed (' + resp.code + '): ' + resp.body);
}

// ── Demo reminder — daily check + .ics calendar invite ─────────────────────────
// Run installDemoReminderTrigger() once (from the Apps Script editor) to schedule this.
function installDemoReminderTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendDemoReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendDemoReminders')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .inTimezone('Pacific/Auckland')
    .create();
  Logger.log('Daily demo reminder trigger installed (8am NZ time).');
}

// The 08:00 trigger also sends Deliveries' morning reminders (sendDeliveryReminders, below), even when the demo
// reminders fail: each reports to the jobs page on its own.
function sendDemoReminders() {
  try { trackJob_('demo-reminders', sendDemoRemindersRun_); }
  finally { sendDeliveryReminders(); }
}

function sendDemoRemindersRun_() {
  const todayStr = today();
  // NOTE: equipment lives under /data/equipment, not /equipment — this was
  // originally querying a path that has never existed, so this function has
  // never actually found any items or sent a single reminder since it was
  // written. Fixed 2026-08-14.
  const raw = fetchFirebaseJson('/data/equipment.json') || {};
  const items = Array.isArray(raw) ? raw : Object.values(raw);
  const ams = trackerTeam_();
  const serviceTeam = ams.filter(function(a) { return a && amEffectiveRole_(a) === 'service'; });

  // NOTE: the notice window now depends on shipping island (see
  // isStartingSoonBusinessDays()), and island lives on the loan's loanDoc,
  // not on the equipment record — so the businessDays check can't happen
  // here any more. Group first by on-loan equipment starting today or later
  // (todayStr <= LoanStartDate), then check each group's actual window once
  // its loanDoc (and island) has been fetched below — a same-day start skips
  // that window check entirely (see below) rather than being excluded here,
  // since silence isn't the right call for something starting today.
  const groups = {};
  items.filter(function(e) {
    return e && e.OnLoanTo && e.Returned !== 'Yes' && e.LoanStartDate && e.LoanStartDate >= todayStr;
  }).forEach(function(e) {
    const key = e.OnLoanTo + '|||' + e.LoanStartDate;
    if (!groups[key]) groups[key] = { loanTo: e.OnLoanTo, startDate: e.LoanStartDate, batchId: e.BatchID || null, items: [] };
    groups[key].items.push(e);
  });

  Object.keys(groups).forEach(function(key) {
    const g = groups[key];
    try {
      if (fetchFirebaseJson('/demoReminders/' + encodeURIComponent(key) + '.json')) {
        Logger.log('Demo reminder already sent for ' + key);
        return;
      }
      const loanDoc = g.batchId ? (fetchFirebaseJson('/loanDocs/' + encodeURIComponent(g.batchId) + '.json') || {}) : {};
      const jobType = (loanDoc.jobType && loanDoc.jobType.trim()) ? loanDoc.jobType.trim() : SIMPRO_JOB_TYPE_DEFAULT;
      if (jobType !== 'Demo') {
        Logger.log('Skipping non-demo job for ' + key + ' (' + jobType + ')');
        return;
      }
      // Long-term loans are an indefinite equipment hold, not a scheduled
      // demo — this fires on LoanStartDate (unlike the due-back reminder
      // below, which already excludes them simply by their blank
      // LoanEndDate), so it needs its own explicit check. loanDoc is already
      // fetched above for jobType/island, so this is a one-line check with
      // no extra round-trip.
      if (loanDoc.longTerm) {
        Logger.log('Skipping long-term loan for ' + key);
        return;
      }
      // isStartingSoonBusinessDays() treats "starts today" as past the point
      // of needing advance notice and returns false — right for every other
      // day, wrong for today: a same-day booking still deserves an immediate
      // heads-up instead of silently never being mentioned at all.
      const startsToday = g.startDate === todayStr;
      if (!startsToday && !isStartingSoonBusinessDays(todayStr, g.startDate, loanDoc.island)) {
        return; // not yet within this loan's notice window
      }
      sendDemoReminderPush(g, loanDoc, serviceTeam, startsToday);
      putFirebaseJson('/demoReminders/' + encodeURIComponent(key) + '.json', { sentAt: new Date().toISOString() });
      Logger.log('Demo reminder sent for ' + g.loanTo + ' starting ' + g.startDate);
    } catch (err) {
      Logger.log('Demo reminder failed for ' + key + ': ' + err);
    }
  });
}

// The demo tracker's team (step 5A): the hub's people with a tracker role
// (users/{uid}.trackerRole, set in Settings → People and access), not the old
// accountManagers list. Read once per run. A person is { name, email, role }; the
// name is the hub display name, which is what a loan's account manager holds.
// Throws if Firestore can't be read, so the job shows as failed in Settings,
// Background jobs rather than quietly sending nothing.
let trackerTeam__ = null;
function trackerTeam_() {
  if (trackerTeam__ === null) {
    trackerTeam__ = fsList_('users', ['displayName', 'email', 'pending', 'trackerRole'])
      .filter(function(u) { return u.pending !== true && (u.trackerRole === 'am' || u.trackerRole === 'service'); })
      .map(function(u) { return { name: String(u.displayName || u.email || '').trim(), email: String(u.email || '').trim(), role: u.trackerRole }; });
  }
  return trackerTeam__;
}
// The team member a loan's account manager is: by name, else by the email the
// loan was made with (BorrowerEmail on its items, borrowerEmail on a booking).
// Loans keep the name typed or picked when made, which can differ from the
// person's hub name ("Jessica Broughan" vs "Jess Broughan"); the email doesn't.
// The tracker does the same (teamMemberFor in apps/equipment/src/model.js).
function amFor_(ams, name, email) {
  const lower = function(s) { return String(s || '').trim().toLowerCase(); };
  const n = lower(name), e = lower(email);
  return (n && ams.find(function(a) { return a && lower(a.name) === n; }))
    || (e && ams.find(function(a) { return a && lower(a.email) === e; }))
    || null;
}
function amEffectiveRole_(am) {
  return am.role === 'service' ? 'service' : 'am';
}

// Push notification for a demo loan entering its notice window — to the
// Service & Projects team's phones, since they're the ones actually
// testing/dispatching the gear. (Used to have an emailed .ics calendar
// invite twin too — removed 2026-10-05, see the note at the top of this
// file under DEMO REMINDER SETUP.) startsToday says this with more urgency
// ("Starting TODAY" rather than a date that happens to be today, easy to
// read past in a notification) — see the comment above its caller.
function sendDemoReminderPush(g, loanDoc, serviceTeam, startsToday) {
  if (!serviceTeam || !serviceTeam.length) return;
  const islandNote = loanDoc.island ? (loanDoc.island === 'North' ? ' (North Island)' : ' (South Island)') : '';
  const title = (startsToday ? 'Demo starting TODAY: ' : 'Upcoming demo: ') + g.loanTo;
  const body = (startsToday ? 'Starts today' : 'Starts ' + fmtDate(g.startDate)) + islandNote +
    (loanDoc.location ? ' — ' + loanDoc.location : '') + ' — ' + g.items.length + ' item' + (g.items.length !== 1 ? 's' : '');
  serviceTeam.forEach(function(am) {
    // Opens that loan in the tracker (?open=<BatchID>; the list for a loan from before BatchIDs).
    try { sendPushToPerson_(am, title, body, TRACKER_URL + (g.batchId ? '?open=' + encodeURIComponent(g.batchId) : '?mobile=1')); }
    catch (err) { Logger.log('Demo reminder push failed for ' + am.name + ': ' + err); }
  });
}

// ── Stuck-loan reminder — periodic check + push to the responsible AM ──────────
// Replaces the same-batch auto-transfer that used to run client-side: rather
// than the system silently moving equipment off a loan that was never
// returned, the AM gets notified and reassigns it themselves via a link
// straight into the app's Reassign modal (see index.html's handleReturnLink,
// ?reassign=<upcomingId>). Run installStuckLoanReminderTrigger() once (from
// the Apps Script editor) to schedule this. Runs every few hours — a stuck
// loan is an active problem, not a heads-up for something days away — but
// only notifies once per AM per booking per day, so re-running the check
// doesn't spam the same day's notifications. (Used to also email — removed
// 2026-10-05, see the note at the top of this file under DEMO REMINDER SETUP.)
const TRACKER_URL = 'https://demo.chsnz.co.nz/';

function installStuckLoanReminderTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendStuckLoanReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendStuckLoanReminders')
    .timeBased()
    .everyHours(4)
    .create();
  Logger.log('Stuck-loan reminder trigger installed (every 4 hours).');
}

function sendStuckLoanReminders() { trackJob_('stuck-loans', sendStuckLoanRemindersRun_); }

function sendStuckLoanRemindersRun_() {
  const todayStr = today();
  const upcomingRaw = fetchFirebaseJson('/upcomingLoans.json') || {};
  const upcoming = Object.keys(upcomingRaw).map(function(k) {
    const v = upcomingRaw[k];
    if (v && !v.id) v.id = k;
    return v;
  });
  const equipRaw = fetchFirebaseJson('/data/equipment.json') || [];
  const equipment = Array.isArray(equipRaw) ? equipRaw : Object.values(equipRaw);
  const ams = trackerTeam_();

  upcoming.filter(function(u) {
    return u && u.startDate && u.startDate <= todayStr && u.items && u.items.length;
  }).forEach(function(u) {
    try {
      processStuckLoan(u, equipment, ams, todayStr);
    } catch (err) {
      Logger.log('Stuck-loan reminder failed for ' + u.id + ': ' + err);
    }
  });
}

// Mirrors the tracker's client-side isBlocked check in _tryActivateUpcomingLoan().
function processStuckLoan(u, equipment, ams, todayStr) {
  const blocked = [];
  (u.items || []).forEach(function(uItem) {
    const eq = equipment.find(function(e) {
      return e && (e.id === uItem.id || e.CHSAssetNo === uItem.CHSAssetNo);
    });
    if (eq && eq.OnLoanTo && eq.OnLoanTo !== u.loanTo && eq.Returned !== 'Yes') {
      // A long-term loan is a known, deliberate state — not something to
      // chase daily. Without this, a booking blocked by long-term gear would
      // otherwise email + push its AM every morning indefinitely (the dedup
      // below is per-day, with no cap on how many days it repeats).
      const blockingLoanDoc = eq.BatchID ? (fetchFirebaseJson('/loanDocs/' + encodeURIComponent(eq.BatchID) + '.json') || {}) : {};
      if (blockingLoanDoc.longTerm) return;
      blocked.push({ assetNo: eq.CHSAssetNo, model: eq.Model || '', blockingLoanTo: eq.OnLoanTo });
    }
  });
  if (!blocked.length) return; // not actually stuck — either free already, long-term, or not found yet

  if (!u.accountManager && !u.borrowerEmail) { Logger.log('Stuck loan ' + u.id + ' has no AM set — skipping'); return; }
  const am = amFor_(ams, u.accountManager, u.borrowerEmail);
  if (!am) { Logger.log('No account manager on the team for stuck loan ' + u.id + ' — skipping'); return; }

  const dedupPath = '/stuckLoanReminders/' + encodeURIComponent(u.id) + '_' + todayStr + '.json';
  if (fetchFirebaseJson(dedupPath)) {
    Logger.log('Stuck-loan reminder already sent today for ' + u.id);
    return;
  }

  sendPushToPerson_(am, 'Action needed: ' + u.loanTo, blocked.length + ' item' + (blocked.length !== 1 ? 's are' : ' is') + ' still on another loan — tap to reassign.', TRACKER_URL + '?reassign=' + encodeURIComponent(u.id));
  putFirebaseJson(dedupPath, { sentAt: new Date().toISOString(), blockedCount: blocked.length });
  Logger.log('Stuck-loan reminder sent to ' + am.email + ' for ' + u.loanTo);
}

// ── Return reminders — due-soon, keyed off a loan's END date ───────────────────
// Reuses the exact same island-aware business-day window as
// sendDemoReminders() (see isStartingSoonBusinessDays()), just applied to
// LoanEndDate instead of LoanStartDate — South Island equipment needs just
// as much runway to ship BACK in time as it does to ship out. Applies to
// every loan (not just Demo jobs — getting gear back matters regardless of
// what it went out for), and fires once per loan/end-date.
//
// This used to also repeat an "overdue" email/push every 7 days once a loan
// passed its due date (replacing index.html's old client-side
// checkOverdueNotifications()) — removed 2026-09-23 in favour of a due-back
// .ics calendar invite every new loan got at creation time instead, which
// put a standing reminder on the AM's own calendar. That invite was itself
// removed 2026-10-05 along with every other email this project sent — see
// the note at the top of this file under DEMO REMINDER SETUP.
function installReturnReminderTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendReturnReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendReturnReminders')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .inTimezone('Pacific/Auckland')
    .create();
  Logger.log('Daily return-reminder trigger installed (8am NZ time).');
}

function sendReturnReminders() { trackJob_('return-reminders', sendReturnRemindersRun_); }

function sendReturnRemindersRun_() {
  const todayStr = today();
  const raw = fetchFirebaseJson('/data/equipment.json') || {};
  const items = Array.isArray(raw) ? raw : Object.values(raw);
  const ams = trackerTeam_();
  const serviceTeam = ams.filter(function(a) { return a && amEffectiveRole_(a) === 'service'; });

  // Test loans (BatchID prefixed "testbatch_" — see index.html's
  // isTestBatch()) never get real reminders, same as the tracker itself
  // hides them from view outside test mode. OnLoanTo/LoanEndDate get set
  // on the equipment record the moment a booking is created — not when it's
  // actually picked up — so a short Scheduled loan can have its due date
  // fall inside the notice window before it's even started. Found live:
  // a 1-day booking (19–20 Oct) got a "due back soon" push on the 15th,
  // four days before the gear was due to leave the building. Require
  // LoanStartDate to have actually arrived, same as every other check in
  // this file that distinguishes Active from merely Scheduled.
  const groups = {};
  items.filter(function(e) {
    return e && e.OnLoanTo && e.Returned !== 'Yes' && e.LoanEndDate &&
      e.LoanStartDate && e.LoanStartDate <= todayStr &&
      !(e.BatchID && e.BatchID.indexOf('testbatch_') === 0);
  }).forEach(function(e) {
    const key = e.OnLoanTo + '|||' + e.LoanEndDate;
    if (!groups[key]) groups[key] = { loanTo: e.OnLoanTo, endDate: e.LoanEndDate, batchId: e.BatchID || null, items: [] };
    groups[key].items.push(e);
  });

  Object.keys(groups).forEach(function(key) {
    const g = groups[key];
    try {
      if (g.endDate < todayStr) return; // overdue emails removed — see the comment above installReturnReminderTrigger()
      const loanDoc = g.batchId ? (fetchFirebaseJson('/loanDocs/' + encodeURIComponent(g.batchId) + '.json') || {}) : {};
      // Belt-and-braces — the truthy LoanEndDate filter above already
      // excludes long-term loans (blank by design), but check the flag too
      // in case an end date is ever left on one through a path this didn't
      // anticipate.
      if (loanDoc.longTerm) return;
      const am = amFor_(ams, loanDoc.accountManager, (g.items[0] || {}).BorrowerEmail);
      sendReturnDueSoonReminder_(g, loanDoc, am, serviceTeam, todayStr, key);
    } catch (err) {
      Logger.log('Return reminder failed for ' + key + ': ' + err);
    }
  });
}

function sendReturnDueSoonReminder_(g, loanDoc, am, serviceTeam, todayStr, key) {
  if (!isStartingSoonBusinessDays(todayStr, g.endDate, loanDoc.island)) return; // not in the window yet
  const dedupPath = '/returnDueSoonReminders/' + encodeURIComponent(key) + '.json';
  if (fetchFirebaseJson(dedupPath)) return; // already sent once for this loan/end-date

  const islandNote = loanDoc.island ? (loanDoc.island === 'North' ? ' (North Island)' : ' (South Island)') : '';
  const link = TRACKER_URL + '?return=' + loanReturnToken_(g.loanTo, g.endDate);

  if (am) {
    try { sendPushToPerson_(am, 'Due back soon: ' + g.loanTo, g.items.length + ' item' + (g.items.length !== 1 ? 's' : '') + ' due ' + fmtDate(g.endDate) + islandNote, link); }
    catch (err) { Logger.log('Return-due-soon push failed for ' + am.name + ': ' + err); }
  } else {
    Logger.log('Return-due-soon: no AM record found for ' + g.loanTo + ' — still notifying service team');
  }
  serviceTeam.forEach(function(svcAm) {
    try {
      sendPushToPerson_(svcAm, 'Return due soon: ' + g.loanTo,
        'Due ' + fmtDate(g.endDate) + islandNote + (loanDoc.location ? ' — ' + loanDoc.location : '') + ' — ' + g.items.length + ' item' + (g.items.length !== 1 ? 's' : ''),
        TRACKER_URL + (g.batchId ? '?open=' + encodeURIComponent(g.batchId) : '?mobile=1'));
    } catch (err) { Logger.log('Return-due-soon push failed for ' + svcAm.name + ': ' + err); }
  });
  putFirebaseJson(dedupPath, { sentAt: new Date().toISOString() });
  Logger.log('Return-due-soon reminder sent for ' + g.loanTo + ' due ' + g.endDate);
}

// Mirrors index.html's client-side loanReturnToken() (both are plain
// base64 of the same ASCII-safe encodeURIComponent string) so a link
// emailed/pushed from here opens the tracker into the exact same
// return/extend deep link handleReturnLink() already knows how to read.
function loanReturnToken_(loanTo, endDate) {
  return Utilities.base64Encode(encodeURIComponent(loanTo + '|||' + endDate)).replace(/=/g, '');
}

// ── Tile arrivals — a loaned device's Tile shows it back at the office ─────────
// Tile sync (backend/tile-sync/tile_arrivals.py, hourly) marks each Tile that has
// just come back to the office with a new report: tileLocations/{tileNo} gets
// atOffice and arrivedAt. A Tile that was last heard of at the office long ago
// (a flat battery) is never marked. This turns an arrival into a push, once, to the
// loan's account manager and the Service team, for a device the tracker has out on
// loan, with a link that opens that loan's Return with the device ticked.
// Run installTileArrivalTrigger() once (from the Apps Script editor) to schedule it.
const TILE_ARRIVAL_MAX_AGE_MS = 12 * 60 * 60 * 1000; // an arrival not told within this is dropped (it is held overnight)
const TILE_ARRIVAL_FROM_HOUR = 7, TILE_ARRIVAL_TO_HOUR = 19; // NZ time

function installTileArrivalTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendTileArrivalNotices') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendTileArrivalNotices').timeBased().everyMinutes(30).create();
  Logger.log('Tile-arrival trigger installed (every 30 minutes, told between 7am and 7pm NZ time).');
}

function sendTileArrivalNotices() { trackJob_('tile-arrivals', sendTileArrivalNoticesRun_); }

// The recent arrivals in tileLocations (an object by tile number, or the array the
// old database hands back when the numbers run 1, 2, 3...): [{ no, key }].
function tileArrivals_(tiles, nowMs) {
  const out = [];
  Object.keys(tiles || {}).forEach(function(no) {
    const t = tiles[no];
    if (!t || !t.atOffice || !t.arrivedAt) return;
    const at = Date.parse(t.arrivedAt);
    if (isNaN(at) || nowMs - at > TILE_ARRIVAL_MAX_AGE_MS || at - nowMs > 5 * 60 * 1000) return;
    out.push({ no: String(no).trim(), key: String(no).trim() + '_' + t.arrivedAt });
  });
  return out;
}

// The loans those Tiles' devices are out on: [{ loanTo, endDate, batchId, borrowerEmail, items: [{ no, model }] }].
// Only started loans, never a test loan (as the return reminders).
function tileArrivalGroups_(arrivals, equipment, todayStr) {
  const nos = {};
  arrivals.forEach(function(a) { nos[a.no] = true; });
  const groups = {}, order = [];
  equipment.forEach(function(e) {
    if (!e || !nos[String(e.TileNo === undefined || e.TileNo === null ? '' : e.TileNo).trim()]) return;
    if (!e.OnLoanTo || e.Returned === 'Yes' || !e.LoanStartDate || e.LoanStartDate > todayStr) return;
    if (e.BatchID && String(e.BatchID).indexOf('testbatch_') === 0) return;
    const key = e.OnLoanTo + '|||' + (e.LoanEndDate || '');
    if (!groups[key]) { groups[key] = { loanTo: e.OnLoanTo, endDate: e.LoanEndDate || '', batchId: e.BatchID || null, borrowerEmail: e.BorrowerEmail || '', items: [] }; order.push(key); }
    groups[key].items.push({ no: e.CHSAssetNo, model: e.Model || '' });
  });
  return order.map(function(k) { return groups[k]; });
}

function tileArrivalMessage_(g) {
  const n = g.items.length;
  const label = function(i) { return i.no + (i.model ? ' ' + i.model : ''); };
  const shown = g.items.slice(0, 4).map(label).join(', ') + (n > 4 ? ' and ' + (n - 4) + ' more' : '');
  return {
    title: 'Back at the office: ' + g.loanTo,
    body: n === 1 ? 'Its Tile shows ' + shown + ' back at the office. Tap to return it.'
      : 'Their Tiles show ' + n + ' items back at the office (' + shown + '). Tap to return them.',
    url: TRACKER_URL + '?return=' + loanReturnToken_(g.loanTo, g.endDate) + '&nos=' + encodeURIComponent(g.items.map(function(i) { return i.no; }).join(','))
  };
}

function tileArrivalMarkerPath_(key) { return '/tileArrivalNotices/' + encodeURIComponent(key) + '.json'; }

function sendTileArrivalNoticesRun_() {
  const hour = Number(Utilities.formatDate(new Date(), 'Pacific/Auckland', 'H'));
  if (hour < TILE_ARRIVAL_FROM_HOUR || hour >= TILE_ARRIVAL_TO_HOUR) return; // held until morning
  const arrivals = tileArrivals_(fetchFirebaseJson('/tileLocations.json'), Date.now())
    .filter(function(a) { return !fetchFirebaseJson(tileArrivalMarkerPath_(a.key)); });
  if (!arrivals.length) return;

  const equipRaw = fetchFirebaseJson('/data/equipment.json') || [];
  const equipment = Array.isArray(equipRaw) ? equipRaw : Object.values(equipRaw);
  const ams = trackerTeam_();
  const serviceTeam = ams.filter(function(a) { return a && amEffectiveRole_(a) === 'service'; });
  const groups = tileArrivalGroups_(arrivals, equipment, today());

  let failed = 0, sent = 0;
  groups.forEach(function(g) {
    try {
      const loanDoc = g.batchId ? (fetchFirebaseJson('/loanDocs/' + encodeURIComponent(g.batchId) + '.json') || {}) : {};
      const am = amFor_(ams, loanDoc.accountManager, g.borrowerEmail);
      const people = [], seen = {};
      [am].concat(serviceTeam).forEach(function(p) {
        const id = p && String(p.email || p.name).toLowerCase();
        if (id && !seen[id]) { seen[id] = true; people.push(p); }
      });
      const m = tileArrivalMessage_(g);
      people.forEach(function(p) {
        try { sendPushToPerson_(p, m.title, m.body, m.url); sent++; }
        catch (err) { failed++; Logger.log('Tile-arrival push failed for ' + p.name + ': ' + err); }
      });
    } catch (err) { failed++; Logger.log('Tile-arrival notice failed: ' + err); }
  });
  // Told (or nothing was out on it): never again for this arrival. After a failure they stay open, to try next time.
  if (!failed) arrivals.forEach(function(a) { putFirebaseJson(tileArrivalMarkerPath_(a.key), { sentAt: new Date().toISOString() }); });
  Logger.log('Tile arrivals: ' + arrivals.length + ' new, ' + groups.length + ' loan(s) with devices out, ' + sent + ' push(es), ' + failed + ' failure(s).');
}

// ── Push notifications (Firebase Cloud Messaging) ───────────────────────
// The sole notification channel for the three reminder types above (demo,
// stuck-loan, return due-soon) since the matching emails were removed
// 2026-10-05 — see the note at the top of this file under DEMO REMINDER
// SETUP. Only reaches a device the person turned notifications on for at
// internal.chsnz.co.nz (users/{uid}.fcmTokens, see HUB PUSH below): someone
// who hasn't gets nothing from any of these three, with no email fallback.
//
// Raw Web Push needs VAPID (ES256/ECDSA) JWT signing, which Apps Script
// has no native support for. A Google service-account JWT (RS256/RSA,
// signed with Utilities.computeRsaSha256Signature — a standard, documented
// Apps Script pattern) can authenticate to FCM's HTTP v1 API instead,
// which then handles the actual per-browser push delivery itself. See the
// PUSH NOTIFICATIONS SETUP note at the top of this file for the one-off
// Script Properties setup this depends on.
// The chs-equipment service account (Script Property FCM_SERVICE_ACCOUNT_KEY,
// downloaded from Firebase console → Project settings → Service accounts).
// Named for push because that is what it was first added for; it now also
// signs this script's database requests.
function serviceAccountKey_() {
  const raw = PropertiesService.getScriptProperties().getProperty('FCM_SERVICE_ACCOUNT_KEY');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (err) { Logger.log('FCM_SERVICE_ACCOUNT_KEY is not valid JSON: ' + err); return null; }
}

// An OAuth access token for the service account with the given scopes.
function serviceAccountAccessToken_(key, scope) {
  const b64url = function(obj) { return Utilities.base64EncodeWebSafe(JSON.stringify(obj)).replace(/=+$/, ''); };
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url({
    iss: key.client_email,
    scope: scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  });
  const signature = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, key.private_key)).replace(/=+$/, '');
  const resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature },
    muteHttpExceptions: true
  });
  const json = JSON.parse(resp.getContentText());
  if (!json.access_token) { Logger.log('Service account token exchange failed (' + scope + '): ' + resp.getContentText()); return null; }
  return json.access_token;
}

function getFcmAccessToken_() {
  const key = serviceAccountKey_();
  if (!key) { Logger.log('FCM_SERVICE_ACCOUNT_KEY script property is not set — push notifications are not configured yet.'); return null; }
  const token = serviceAccountAccessToken_(key, 'https://www.googleapis.com/auth/firebase.messaging');
  return token ? { accessToken: token, projectId: key.project_id } : null;
}

// Database access for this script. The tracker's Realtime Database used to be
// open to anyone; it is being locked so only signed-in staff and these
// back-office jobs can read or write it. This token is the jobs' way in — an
// admin service account, so security rules do not apply to it.
//
// Cached for 50 of its 60 minutes: the reminder triggers make dozens of calls
// per run and should not each sign a JWT.
//
// If the key is missing or the exchange fails this returns null and callers
// carry on unauthenticated. That keeps everything working while the database
// is still open, and fails loudly in the log rather than silently once it is
// locked.
function firebaseDbToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('rtdbAccessToken');
  if (hit) return hit;
  const key = serviceAccountKey_();
  if (!key) { Logger.log('No service account key — database calls are unauthenticated.'); return null; }
  const token = serviceAccountAccessToken_(key,
    'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email');
  if (token) cache.put('rtdbAccessToken', token, 50 * 60);
  return token;
}

// The one place this script talks to the database, so no call can be left
// unsigned.
//
// If the signed request is refused (401/403) it is retried unsigned and the
// refusal logged. While the database is still open that keeps every reminder
// working even if the service account turned out to lack database rights;
// once the database is locked the unsigned retry fails too, which is correct.
// checkDatabaseAuth() below is the way to confirm signing works BEFORE the lock.
function firebaseFetch_(path, opts) {
  opts = Object.assign({ muteHttpExceptions: true }, opts || {});
  const url = FIREBASE_BASE + path;
  const token = firebaseDbToken_();
  if (token) {
    const signed = UrlFetchApp.fetch(url + (url.indexOf('?') === -1 ? '?' : '&') + 'access_token=' + encodeURIComponent(token), opts);
    const code = signed.getResponseCode();
    if (code !== 401 && code !== 403) return signed;
    Logger.log('Database refused the service account token (' + code + ') for ' + path + ' — retrying unsigned.');
    CacheService.getScriptCache().remove('rtdbAccessToken');
  }
  return UrlFetchApp.fetch(url, opts);
}

// Run this from the Apps Script editor before the database is locked. It reads
// one small path signed and unsigned and says whether the lock is safe.
function checkDatabaseAuth() {
  CacheService.getScriptCache().remove('rtdbAccessToken');
  const token = firebaseDbToken_();
  if (!token) { Logger.log('NOT READY — no service account token. Check FCM_SERVICE_ACCOUNT_KEY.'); return; }
  const url = FIREBASE_BASE + '/simproConfig.json';
  const signed = UrlFetchApp.fetch(url + '?access_token=' + encodeURIComponent(token), { muteHttpExceptions: true }).getResponseCode();
  const unsigned = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getResponseCode();
  Logger.log('Signed read: ' + signed + '   Unsigned read: ' + unsigned);
  Logger.log(signed === 200
    ? (unsigned === 200 ? 'READY — signing works. The database is still open (unsigned 200), so it is safe to lock.'
                        : 'LOCKED and working — signed reads succeed, unsigned are refused.')
    : 'NOT READY — the service account cannot read the database. Do not lock it.');
}

// url is delivered via the FCM message's "data" field, not
// webpush.fcm_options.link — the latter is only honoured by Firebase's own
// default background-message handler, which this app doesn't use (sw.js
// has its own push/notificationclick listeners instead), so it would
// silently do nothing here. Returns a per-token result array — every real
// reminder caller ignores it (same as when this returned nothing), but
// sendTestPush_() surfaces it in its response so a test send can show
// exactly which of a person's devices actually accepted the push, without
// needing Cloud Logging wired up to read the alternative (Logger.log).
//
// users/{uid}.notifications.demoReminders === false: the person (Settings → Your
// notifications) or an admin (Settings → Notifications) switched demo reminders
// off, so every reminder skips them. Missing means on. `force` is for the test
// sends only, which an admin uses to check someone's phone works whatever their
// reminders are set to.
function sendPushToPerson_(am, title, body, url, force) {
  if (!am) return [];
  if (!force && hubDemoOff_(am)) { Logger.log('Push skipped: someone switched their demo reminders off in Settings'); return []; }
  // Phones turned on at internal.chsnz.co.nz (see HUB PUSH below). The phones that
  // were registered on demo.chsnz.co.nz (the old accountManagers list) are no longer used (step 5A).
  const hubTokens = hubTokensFor_(am);
  if (!hubTokens.length) return [];
  return sendHubPush_(hubTokens, title, body, hubDemoUrl_(url));
}

// ── HUB PUSH ──────────────────────────────────────────────────────────────
// Demo reminders go to the phones people turned notifications on for at
// internal.chsnz.co.nz (the hub's "Turn on notifications?" prompt, or the
// staff schedule's own card). Those phones are registered with the staff
// schedule's Firebase project, not this one: users/{uid}.fcmTokens in its
// Firestore. So this reads that list and sends through that project.
//
// It uses the same chs-equipment service account as everything else here. That
// works once the account is granted, in the STAFF SCHEDULE's Google Cloud
// project → IAM:
//   - Firebase Cloud Messaging API Admin  (to send)
//   - Cloud Datastore Viewer              (to read users/{uid}.fcmTokens)
// Until then the read fails, hubTokensFor_ returns nothing, and every reminder
// goes to the demo.chsnz.co.nz phones exactly as before. checkHubPush() below
// says whether both roles are in place.
//
// A person is matched to their hub profile the way the hub's Admin matches
// them (apps/admin/src/tracker.js findMember): by email, then by name.

// The demo tracker in the hub. /equipment/ since the switch on 19 Oct 2026; it
// reads the old links (?return=, ?extend=, ?reassign=). Phones still registered
// on demo.chsnz.co.nz get TRACKER_URL links, which that site forwards here.
const HUB_DEMO_URL = 'https://internal.chsnz.co.nz/equipment/';
let hubUsers_ = null; // once per execution: a reminder run sends many pushes

// The same link, on the hub's tracker.
function hubDemoUrl_(url) {
  url = String(url || '');
  return url.indexOf(TRACKER_URL) === 0 ? HUB_DEMO_URL + url.slice(TRACKER_URL.length) : HUB_DEMO_URL;
}

function hubAccessToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('hubAccessToken');
  if (hit) return hit;
  const key = serviceAccountKey_();
  if (!key) return null;
  const token = serviceAccountAccessToken_(key,
    'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging');
  if (token) cache.put('hubAccessToken', token, 50 * 60);
  return token;
}

// Everyone on the hub with at least one phone: [{ email, name, tokens }].
// Throws if the staff schedule's Firestore can't be read.
function loadHubUsers_() {
  const token = hubAccessToken_();
  if (!token) throw new Error('no service account token');
  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/users' +
    '?pageSize=300&mask.fieldPaths=email&mask.fieldPaths=displayName&mask.fieldPaths=fcmTokens&mask.fieldPaths=pending&mask.fieldPaths=notifications&mask.fieldPaths=role&mask.fieldPaths=simproAccess';
  const users = [];
  let pageToken = '';
  do {
    const resp = UrlFetchApp.fetch(base + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), {
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) throw new Error('Firestore read refused (' + resp.getResponseCode() + ')');
    const json = JSON.parse(resp.getContentText());
    (json.documents || []).forEach(function(d) {
      const f = d.fields || {};
      if (f.pending && f.pending.booleanValue === true) return;
      const tokens = ((f.fcmTokens && f.fcmTokens.arrayValue && f.fcmTokens.arrayValue.values) || [])
        .map(function(v) { return v.stringValue; }).filter(Boolean);
      if (!tokens.length) return;
      users.push({
        email: ((f.email && f.email.stringValue) || '').trim().toLowerCase(),
        name: ((f.displayName && f.displayName.stringValue) || '').trim().toLowerCase(),
        tokens: tokens,
        // Settings → Your notifications: their own demo reminders switch (step 5D). Missing means on.
        demoOff: !!(f.notifications && f.notifications.mapValue && f.notifications.mapValue.fields && f.notifications.mapValue.fields.demoReminders &&
          f.notifications.mapValue.fields.demoReminders.booleanValue === false),
        // Simpro Jobs' morning alert goes to people who may use Simpro in the hub (admins and simproAccess, the relay's own rule) and
        // haven't switched it off (Settings → Your notifications). Missing means on.
        simpro: !!((f.role && f.role.stringValue === 'admin') || (f.simproAccess && f.simproAccess.booleanValue === true)),
        simproJobsOff: !!(f.notifications && f.notifications.mapValue && f.notifications.mapValue.fields && f.notifications.mapValue.fields.simproJobs &&
          f.notifications.mapValue.fields.simproJobs.booleanValue === false)
      });
    });
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return users;
}

// This person's hub phones, or [] (none, no match, or hub push not set up yet).
// Whether this person switched their demo reminders off themselves (Settings → Your notifications).
function hubDemoOff_(am) {
  hubTokensFor_(am); // loads hubUsers_ once
  const email = String(am.email || '').trim().toLowerCase(), name = String(am.name || '').trim().toLowerCase();
  const u = (email && hubUsers_.find(function(x) { return x.email === email; })) || (name && hubUsers_.find(function(x) { return x.name === name; }));
  return !!(u && u.demoOff);
}

function hubTokensFor_(am) {
  if (hubUsers_ === null) {
    try { hubUsers_ = loadHubUsers_(); }
    catch (err) { Logger.log('Hub push unavailable, using demo.chsnz.co.nz devices: ' + err.message); hubUsers_ = []; }
  }
  const email = String(am.email || '').trim().toLowerCase();
  const name = String(am.name || '').trim().toLowerCase();
  const u = (email && hubUsers_.find(function(x) { return x.email === email; }))
    || (name && hubUsers_.find(function(x) { return x.name === name; }));
  return u ? u.tokens : [];
}

// Dead hub tokens are left for the staff schedule's own sender to prune: this
// account can only read that project's Firestore, not write it.
// The Firebase SDK shows hub pushes itself (apps/hub/src/sw.js), so the icon
// has to come with the message; without it Android shows a grey letter.
const HUB_PUSH_ICON = 'https://internal.chsnz.co.nz/icons/icon-192.png';
// The small icon in the banner and status bar: Android draws only its shape, so it is a white-on-clear mark (the coloured icon shows as a white box).
const HUB_PUSH_BADGE = 'https://internal.chsnz.co.nz/icons/badge-96.png';

function sendHubPush_(tokens, title, body, url) {
  const accessToken = hubAccessToken_();
  if (!accessToken) return [];
  const endpoint = 'https://fcm.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/messages:send';
  return tokens.map(function(token) {
    try {
      const resp = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + accessToken },
        payload: JSON.stringify({ message: { token: token, notification: { title: title, body: body }, data: { url: url },
          webpush: { notification: { icon: HUB_PUSH_ICON, badge: HUB_PUSH_BADGE } } } }),
        muteHttpExceptions: true
      });
      const ok = resp.getResponseCode() < 300;
      const detail = ok ? null : resp.getContentText();
      if (!ok) Logger.log('Hub FCM send failed for token ' + token.slice(0, 12) + '...: ' + detail);
      return { token: token.slice(0, 12) + '...', ok: ok, detail: detail, via: 'hub' };
    } catch (err) {
      Logger.log('Hub FCM send error: ' + err);
      return { token: token.slice(0, 12) + '...', ok: false, detail: String(err), via: 'hub' };
    }
  });
}

// ── Hub tool requests and feedback ───────────────────────────────────────
// internal.chsnz.co.nz → Manage: someone asks for a tool or rates one, and the
// engineering team (the Engineers team, plus admins) gets a push. The browser
// sends only the new request's id. This reads the request back from the
// staff schedule's Firestore and checks the caller made it, in the last ten
// minutes, and that it hasn't been announced already, so nobody can use the
// proxy to push their own text to the team. Logs counts only.
function notifyHubRequest_(payload) {
  const caller = tryVerifyStaff_(payload.idToken);
  if (!caller) return respond({ success: false, error: 'Sign in to use this.' });
  const id = String(payload.id || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return respond({ success: false, error: 'Bad request id' });
  const cache = CacheService.getScriptCache();
  if (cache.get('hubreq:' + id)) return respond({ success: true, already: true });
  const token = hubAccessToken_();
  if (!token) return respond({ success: false, error: 'Hub push is not set up' });

  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/';
  const resp = UrlFetchApp.fetch(base + 'hubRequests/' + id, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return respond({ success: false, error: 'Request not found' });
  const f = JSON.parse(resp.getContentText()).fields || {};
  const str = function(k) { return (f[k] && f[k].stringValue) || ''; };
  const created = f.createdAt && f.createdAt.timestampValue ? Date.parse(f.createdAt.timestampValue) : 0;
  if (str('uid') !== caller.uid || !created || Date.now() - created > 10 * 60 * 1000) {
    Logger.log('notifyHubRequest_: refused (not the caller’s, or not new).');
    return respond({ success: false, error: 'Not a new request of yours' });
  }
  cache.put('hubreq:' + id, '1', 21600);

  // The engineering team's phones, minus the requester's own
  const list = UrlFetchApp.fetch(base + 'users?pageSize=300&mask.fieldPaths=team&mask.fieldPaths=role&mask.fieldPaths=fcmTokens&mask.fieldPaths=pending',
    { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (list.getResponseCode() !== 200) return respond({ success: false, error: 'Could not read the team' });
  let tokens = [];
  (JSON.parse(list.getContentText()).documents || []).forEach(function(d) {
    const u = d.fields || {};
    const uid = d.name.split('/').pop();
    if (uid === caller.uid || (u.pending && u.pending.booleanValue)) return;
    const team = u.team && u.team.stringValue;
    const role = u.role && u.role.stringValue;
    if (team !== 'Engineers' && role !== 'admin') return;
    ((u.fcmTokens && u.fcmTokens.arrayValue && u.fcmTokens.arrayValue.values) || []).forEach(function(v) { if (v.stringValue) tokens.push(v.stringValue); });
  });
  tokens = tokens.filter(function(t, i) { return tokens.indexOf(t) === i; });

  const name = String(str('name') || 'Someone').split(/\s+/)[0];
  const kind = str('kind');
  const title = kind === 'tool' ? 'New tool request' : 'New feedback';
  const body = kind === 'tool'
    ? name + ': ' + str('title').slice(0, 120)
    : name + ' rated a tool ' + ((f.rating && (f.rating.integerValue || f.rating.doubleValue)) || '?') + '/5';
  const url = 'https://internal.chsnz.co.nz/#/manage/' + (kind === 'tool' ? 'requests' : 'feedback');
  const results = sendHubPush_(tokens, title, body, url);
  const sent = results.filter(function(r) { return r.ok; }).length;
  Logger.log('notifyHubRequest_: ' + kind + ', push ' + sent + ' sent/' + (results.length - sent) + ' failed.');
  return respond({ success: true, sent: sent });
}

// ── Matching a new sign-in to the entry an admin made for them ──────────
// Settings → People and access (and People → Add employee) make "pending" placeholders for
// staff who haven't signed in yet, with their team. A first sign-in adopts one in the browser
// when the work email matches (apps/schedule/src/profile.js); this is the rest: a Microsoft
// account whose name differs from the entry's ("Jessica Broughan" for "Jess Broughan"). The
// browser can't be trusted to hand itself a team, so it asks here and the proxy, which
// reads both records itself, does the merge: the person's record takes the entry's team,
// excelName and work mobile, the weeks already filled in for the entry move across, and the
// entry is removed, as an email claim does. Only a person with no team yet, and only a
// confident match: the same last name, a first name that is the same, shortens to it
// ("Jess" for "Jessica") or is a common nickname, and exactly one entry like that.
const NICKNAMES_ = { bob: 'robert', rob: 'robert', bill: 'william', will: 'william', jim: 'james', jimmy: 'james', jack: 'john', johnny: 'john', jon: 'jonathan', liz: 'elizabeth', beth: 'elizabeth', kate: 'katherine', katie: 'katherine', cathy: 'catherine', dick: 'richard', rick: 'richard', ricky: 'richard', ted: 'edward', ed: 'edward', meg: 'margaret', maggie: 'margaret', mike: 'michael', matt: 'matthew', chris: 'christopher', dan: 'daniel', ben: 'benjamin', sam: 'samuel', alex: 'alexander', nick: 'nicholas', tom: 'thomas', andy: 'andrew', tony: 'anthony', steve: 'stephen', pete: 'peter', joe: 'joseph', greg: 'gregory', jess: 'jessica', jenny: 'jennifer', becky: 'rebecca', sue: 'susan', vicky: 'victoria' };

function nameParts_(name) {
  return String(name || '').toLowerCase().replace(/['’-]/g, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
}

/** Whether two first names can be the same person's: equal, one starting the other (3+ letters), or a nickname. */
function firstNamesAlike_(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 3 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) return true;
  return NICKNAMES_[a] === b || NICKNAMES_[b] === a || (!!NICKNAMES_[a] && NICKNAMES_[a] === NICKNAMES_[b]);
}

/** The one placeholder that is this person, or null. person: { email, displayName }; placeholders: [{ email, displayName, ... }]. */
function placeholderFor_(person, placeholders) {
  const email = String(person.email || '').trim().toLowerCase();
  if (email) {
    const exact = placeholders.filter(function(x) { return String(x.email || '').trim().toLowerCase() === email; });
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
  }
  const me = nameParts_(person.displayName);
  if (me.length < 2) return null;
  const alike = placeholders.filter(function(x) {
    const them = nameParts_(x.displayName);
    return them.length >= 2 && them[them.length - 1] === me[me.length - 1] && firstNamesAlike_(me[0], them[0]);
  });
  return alike.length === 1 ? alike[0] : null;
}

/** Copies the weeks saved under a placeholder's made-up id to the real uid. Never overwrites a week the person already has. Returns the count. */
function copyPlaceholderSchedules_(placeholderId, uid) {
  const q = UrlFetchApp.fetch(fsBase_() + ':runQuery', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: fsAuth_(),
    payload: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'schedules' }],
      where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: placeholderId } } } } })
  });
  if (q.getResponseCode() !== 200) throw new Error('Could not read the entry\'s schedules (' + q.getResponseCode() + ')');
  let copied = 0;
  JSON.parse(q.getContentText()).forEach(function(r) {
    if (!r.document) return;
    const oldId = r.document.name.split('/').pop();
    const fields = JSON.parse(JSON.stringify(r.document.fields || {}));
    fields.uid = { stringValue: uid };
    const put = UrlFetchApp.fetch(fsBase_() + 'schedules/' + encodeURIComponent(oldId.replace(placeholderId, uid)) + '?currentDocument.exists=false', {
      method: 'patch', contentType: 'application/json', muteHttpExceptions: true, headers: fsAuth_(),
      payload: JSON.stringify({ fields: fields })
    });
    if (put.getResponseCode() < 300) copied++;
  });
  return copied;
}

function claimPlaceholder_(caller) {
  const me = fsGetDoc_('users/' + caller.uid);
  if (!me) return respond({ success: true, claimed: false });
  if (me.pending === true || String(me.team || '').trim()) return respond({ success: true, claimed: false });
  const placeholders = fsList_('users', ['displayName', 'email', 'team', 'pending', 'excelName', 'workMobile'])
    .filter(function(u) { return u.pending === true && String(u.team || '').trim(); });
  const hit = placeholderFor_({ email: me.email, displayName: me.displayName }, placeholders);
  if (!hit) return respond({ success: true, claimed: false });

  // Weeks first, the record next, the entry last: stopped part-way, the next sign-in finishes it.
  const weeks = copyPlaceholderSchedules_(hit.__id, caller.uid);
  const patch = { team: hit.team, claimedFrom: hit.__id };
  if (hit.excelName) patch.excelName = hit.excelName;
  if (hit.workMobile && !me.workMobile) patch.workMobile = hit.workMobile;
  fsPatch_('users/' + caller.uid, patch, true);
  UrlFetchApp.fetch(fsBase_() + 'users/' + encodeURIComponent(hit.__id), { method: 'delete', headers: fsAuth_(), muteHttpExceptions: true });
  Logger.log('claimPlaceholder_: matched an entry by name; ' + weeks + ' week(s) moved across.');
  return respond({ success: true, claimed: true, team: hit.team });
}

// ── New sign-ins ─────────────────────────────────────────────────────────
// A person's first sign-in makes their users record (apps/schedule/src/profile.js), and the
// browser then asks here to tell the admins, so someone can give them a team. The browser
// sends only its sign-in. This reads the record back from the staff schedule's Firestore and
// checks it is the caller's and under ten minutes old, and announces each person once, so the
// proxy can't be used to push anything else. The admins are the users whose role is admin (the
// ones Settings → People and access lists), minus the new person. Logs counts only.
function notifyNewUser_(payload, caller) {
  const cache = CacheService.getScriptCache();
  if (cache.get('newuser:' + caller.uid)) return respond({ success: true, already: true });
  const token = hubAccessToken_();
  if (!token) return respond({ success: false, error: 'Hub push is not set up' });

  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/';
  const resp = UrlFetchApp.fetch(base + 'users/' + encodeURIComponent(caller.uid), { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return respond({ success: false, error: 'No record yet' });
  const f = JSON.parse(resp.getContentText()).fields || {};
  const str = function(k) { return (f[k] && f[k].stringValue) || ''; };
  const created = f.createdAt && f.createdAt.timestampValue ? Date.parse(f.createdAt.timestampValue) : 0;
  if (!created || Date.now() - created > 10 * 60 * 1000) {
    Logger.log('notifyNewUser_: refused (not new).');
    return respond({ success: false, error: 'Not a new sign-in' });
  }
  cache.put('newuser:' + caller.uid, '1', 21600);

  const list = UrlFetchApp.fetch(base + 'users?pageSize=300&mask.fieldPaths=role&mask.fieldPaths=fcmTokens&mask.fieldPaths=pending',
    { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (list.getResponseCode() !== 200) return respond({ success: false, error: 'Could not read the admins' });
  let tokens = [];
  (JSON.parse(list.getContentText()).documents || []).forEach(function(d) {
    const u = d.fields || {};
    if (d.name.split('/').pop() === caller.uid || (u.pending && u.pending.booleanValue)) return;
    if ((u.role && u.role.stringValue) !== 'admin') return;
    ((u.fcmTokens && u.fcmTokens.arrayValue && u.fcmTokens.arrayValue.values) || []).forEach(function(v) { if (v.stringValue) tokens.push(v.stringValue); });
  });
  tokens = tokens.filter(function(t, i) { return tokens.indexOf(t) === i; });

  const name = String(str('displayName') || str('email') || 'Someone').slice(0, 80);
  const body = name + ' signed in to the hub for the first time' + (str('team') ? ' and joined the ' + str('team') + ' team.' : '. They need a team.');
  const results = sendHubPush_(tokens, 'New person signed in', body, 'https://internal.chsnz.co.nz/settings/people');
  const sent = results.filter(function(r) { return r.ok; }).length;
  Logger.log('notifyNewUser_: push ' + sent + ' sent/' + (results.length - sent) + ' failed, to ' + tokens.length + ' device(s).');
  return respond({ success: true, sent: sent });
}

// ── Checklists ───────────────────────────────────────────────────────────
// internal.chsnz.co.nz/checklists/: a checklist is seen only by whoever made it and the people and
// teams it is shared with (`people`, `teams` on checklists/{id}). After the owner shares it, the
// browser sends only the list's id; this reads the list back, checks the caller made it, and tells
// each person who can now see it and hasn't been told (`notified` on the list remembers who), so
// sharing again with one more person tells only that person, and nobody can use the proxy to push
// anything but "<owner> shared a checklist with you".

/** Who to tell: everyone the list is shared with (named, or on a team it is shared with), not the owner, not placeholders, not yet told. */
function checklistShareRecipients_(list, users) {
  const told = list.notified || [];
  const teams = list.teams || [];
  const people = list.people || [];
  const out = {};
  users.forEach(function(u) {
    if (u.pending || !u.uid || u.uid === list.createdBy) return;
    if (people.indexOf(u.uid) >= 0 || (u.team && teams.indexOf(u.team) >= 0)) out[u.uid] = true;
  });
  told.forEach(function(uid) { delete out[uid]; });
  return Object.keys(out);
}

function notifyChecklistShared_(payload, caller) {
  const id = String(payload.id || '');
  if (!/^[A-Za-z0-9]{8,40}$/.test(id)) return respond({ success: false, error: 'Bad checklist id' });
  const cache = CacheService.getScriptCache();
  if (cache.get('clshare:' + id)) return respond({ success: true, already: true, pushed: 0, unreached: 0 });
  const list = fsGetDoc_('checklists/' + id);
  if (!list) return respond({ success: false, error: 'Checklist not found' });
  if (list.createdBy !== caller.uid) {
    Logger.log('notifyChecklistShared_: refused (not the owner).');
    return respond({ success: false, error: 'Only whoever made a checklist can share it' });
  }
  cache.put('clshare:' + id, '1', 20);

  const users = fsList_('users', ['displayName', 'team', 'pending', 'fcmTokens']).map(function(u) { u.uid = u.__id; return u; });
  const uids = checklistShareRecipients_(list, users);
  if (!uids.length) return respond({ success: true, pushed: 0, unreached: 0, people: 0 });

  const owner = String(caller.name || 'Someone').split(/\s+/)[0].slice(0, 40);
  const title = owner + ' shared a checklist with you';
  const body = String(list.name || 'Checklist').slice(0, 120);
  const url = 'https://internal.chsnz.co.nz/checklists/#/' + id;
  let pushed = 0, unreached = 0;
  uids.forEach(function(uid) {
    const u = users.filter(function(x) { return x.uid === uid; })[0] || {};
    const tokens = (u.fcmTokens || []).filter(function(t) { return typeof t === 'string' && t; });
    if (!tokens.length) { unreached++; return; }
    const results = sendHubPush_(tokens, title, body, url);
    if (results.some(function(r) { return r.ok; })) pushed++; else unreached++;
  });
  // Remember who has been told, so sharing again tells only the people added since.
  const told = (list.notified || []).concat(uids.filter(function(u) { return (list.notified || []).indexOf(u) < 0; }));
  fsPatch_('checklists/' + id, { notified: told }, true);
  Logger.log('notifyChecklistShared_: ' + uids.length + ' person(s): ' + pushed + ' pushed, ' + unreached + ' without a device.');
  return respond({ success: true, people: uids.length, pushed: pushed, unreached: unreached });
}

// ── Deliveries (internal.chsnz.co.nz/deliveries/, apps/deliveries) ──────────────────────────────
// Truck deliveries and collections: for demo loans (asked for in the tracker) and anything else. One trip is
// deliveries/{id}; who books them is settings/deliveries.bookers (uids, chosen in Deliveries by an admin).
//
// notifyDelivery_: after a change, the browser sends only the trips' ids. Each is read back and its latest `event`
// must be the caller's, new (ten minutes) and not told already (as notifyAsk_), and not a test-mode loan's. Then:
//   requested          -> the bookers ("Delivery truck to book")
//   booked, rebooked   -> everyone on it: whoever asked (the account manager), the rep contacts on the staff list
//                         (reps[].uid), the driver (driverUid) and the bookers
//   cancelled          -> the bookers; everyone on it too if it had been booked
// never the person who made the change. Push, else email (Resend) with no working device; anyone with
// notifications.deliveries === false is skipped (Settings -> You -> Notifications). Logs counts only.
//
// sendDeliveryRemindersRun_ (08:00, from sendDemoReminders): each trip still to book whose day is today or in the
// next 7 days, and not reminded today, goes to the bookers, one message per run; then its remindedOn is today.
// A trip from a loan follows the loan's dates (its start for a delivery, its end for a collection).
//
// The pure part (between the two "Deliveries, pure" lines) is read by apps/hub/tests/deliveries-proxy.test.mjs and
// checked against the page's own rules (apps/deliveries/src/model.js): change both together.
const DELIVERIES_URL = 'https://internal.chsnz.co.nz/deliveries/';

// ── Deliveries, pure ──
const DELIVERY_KIND_ = { deliver: 'Delivery', collect: 'Collection' };
const DELIVERY_FUEL_ = { diesel: 'Diesel', ev: 'Electric (EV)' };
const DELIVERY_MONTHS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DELIVERY_WEEKDAYS_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function deliveryIsoDay_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
function deliveryUtc_(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }
function deliveryDaysBetween_(from, to) { return Math.round((deliveryUtc_(to) - deliveryUtc_(from)) / 86400000); }
function deliveryFmtDay_(iso) {
  if (!iso) return 'no day yet';
  const d = new Date(deliveryUtc_(iso));
  return DELIVERY_WEEKDAYS_[d.getUTCDay()] + ' ' + d.getUTCDate() + '-' + DELIVERY_MONTHS_[d.getUTCMonth()];
}
// The trip's day: its loan's while the loan can be read (a long-term loan's collection has none), else its own.
function deliveryDay_(t, loan) {
  if (!t) return '';
  if (t.batchId && loan) {
    if (t.kind === 'deliver') return deliveryIsoDay_(loan.startDate);
    return loan.longTerm ? '' : deliveryIsoDay_(loan.endDate);
  }
  return deliveryIsoDay_(t.date);
}
function deliveryRemindToday_(t, loan, todayStr) {
  if (!t || t.test === true || t.status !== 'to-book' || t.remindedOn === todayStr) return false;
  if (t.batchId && loan && loan.status === 'closed') return false; // its devices are back, or it was deleted
  const day = deliveryDay_(t, loan);
  if (!day) return false;
  const n = deliveryDaysBetween_(todayStr, day);
  return n >= 0 && n <= 7;
}
function deliveryWhere_(t) {
  return String(t.customer || String(t.deliverTo || '').split('\n')[0] || 'no customer given').slice(0, 80);
}
function deliveryWhen_(n) { return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; }
// Everyone on a booked trip: whoever asked, its rep contacts on the staff list, its driver, the bookers.
function deliveryOnIt_(t, bookers) {
  const reps = (Array.isArray(t.reps) ? t.reps : []).map(function(r) { return r && r.uid; });
  return [t.requestedBy].concat(reps, [t.driverUid], bookers || []);
}
// Who hears about a change: uids, never the person who made it.
function deliveryRecipients_(type, t, bookers, byUid) {
  const to = type === 'requested' ? (bookers || [])
    : type === 'booked' || type === 'rebooked' ? deliveryOnIt_(t, bookers)
    : type === 'cancelled' ? (t.dateWhenBooked ? deliveryOnIt_(t, bookers) : (bookers || []))
    : [];
  const out = [];
  to.forEach(function(u) { if (u && u !== byUid && out.indexOf(u) < 0) out.push(u); });
  return out;
}
// The message about a change to some trips (several only when a loan asks for both at once): { title, body }.
// items: [{ t, day }]. actor: the first name of whoever made the change.
function deliveryMessage_(type, items, actor) {
  const t = items[0].t, b = t.booking || {};
  const what = function(x) {
    return DELIVERY_KIND_[x.t.kind] + (x.t.kind === 'collect' ? ' from ' : ' to ') + deliveryWhere_(x.t) + ', ' + deliveryFmtDay_(x.day);
  };
  if (type === 'requested') {
    return { title: (actor || 'Someone') + (items.length > 1 ? ' asked for ' + items.length + ' delivery trucks' : ' asked for a delivery truck'),
      body: items.map(what).join('; ') + '. Book it in Deliveries.' };
  }
  if (type === 'booked' || type === 'rebooked') {
    const tr = t.truck || {};
    const when = [deliveryFmtDay_(deliveryIsoDay_(b.day)), b.time].filter(Boolean).join(', ');
    const truck = [b.company, tr.size, DELIVERY_FUEL_[tr.fuel]].filter(Boolean).join(', ');
    const pickUp = [tr.collectDay ? deliveryFmtDay_(deliveryIsoDay_(tr.collectDay)) : '', tr.collectTime].filter(Boolean).join(', ');
    return { title: type === 'booked' ? 'Delivery truck booked' : 'Delivery truck booking changed',
      body: DELIVERY_KIND_[t.kind] + (t.kind === 'collect' ? ' from ' : ' to ') + deliveryWhere_(t) + ': ' + when + '.' +
        (truck ? ' Truck: ' + truck + (pickUp ? '; collect it ' + pickUp : '') + '.' : pickUp ? ' Collect the truck ' + pickUp + '.' : '') +
        (b.driver ? ' Driver: ' + b.driver + '.' : '') };
  }
  if (type === 'cancelled') {
    return { title: 'Delivery truck cancelled', body: what(items[0]) + ': no longer needed.' + (t.dateWhenBooked ? ' It was booked' + (b.company ? ' with ' + b.company : '') + ': cancel the truck.' : '') };
  }
  return null;
}
// The morning reminder for the trips due ([{ t, day, n }], soonest first): { title, body, id } (id: the trip to open, or '').
function deliveryReminder_(due) {
  if (due.length === 1) {
    const x = due[0];
    return { id: x.t.__id || '', title: 'Book a delivery truck: ' + deliveryWhen_(x.n),
      body: DELIVERY_KIND_[x.t.kind] + (x.t.kind === 'collect' ? ' from ' : ' to ') + deliveryWhere_(x.t) + ', ' + deliveryFmtDay_(x.day) + '.' };
  }
  return { id: '', title: due.length + ' delivery trucks to book', body: due.slice(0, 5).map(function(x) {
    return deliveryFmtDay_(x.day) + ': ' + DELIVERY_KIND_[x.t.kind].toLowerCase() + ', ' + deliveryWhere_(x.t);
  }).join('; ') + (due.length > 5 ? '; and ' + (due.length - 5) + ' more.' : '.') };
}
// ── Deliveries, pure (end) ──

function deliveryPeople_() {
  return fsList_('users', ['displayName', 'email', 'pending', 'fcmTokens', 'notifications']).map(function(u) {
    return { uid: u.__id, email: String(u.email || '').trim(), pending: u.pending === true,
      tokens: (u.fcmTokens || []).filter(function(x) { return typeof x === 'string' && x; }),
      off: !!(u.notifications && u.notifications.deliveries === false) };
  });
}
// Push, else email; counts only.
function tellDeliveryPeople_(uids, people, msg, url) {
  const emailOn = askEmailOn_();
  const out = { people: uids.length, pushed: 0, emailed: 0, unreached: 0, off: 0 };
  uids.forEach(function(uid) {
    const u = people.filter(function(p) { return p.uid === uid; })[0];
    if (!u || u.pending) { out.unreached++; return; }
    if (u.off) { out.off++; return; }
    if (u.tokens.length && sendHubPush_(u.tokens, msg.title, msg.body, url).some(function(r) { return r.ok; })) { out.pushed++; return; }
    if (emailOn && u.email) {
      try {
        if (sendAskEmail_(u.email, msg, url, { button: 'Open in Deliveries',
          why: 'You got this by email because notifications aren\'t turned on on your phone. Open the hub on your phone and turn them on (Settings, Notifications) to get them there instead.' })) { out.emailed++; return; }
      } catch (err) { /* counted below */ }
    }
    out.unreached++;
  });
  return out;
}
function addDeliveryCounts_(a, b) { Object.keys(b).forEach(function(k) { a[k] = (a[k] || 0) + b[k]; }); return a; }

function notifyDelivery_(payload, caller) {
  const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(String).filter(function(id) { return /^[A-Za-z0-9]{8,40}$/.test(id); }).slice(0, 4);
  if (!ids.length) return respond({ success: false, error: 'Bad trip id' });
  const cache = CacheService.getScriptCache();
  const fresh = [];
  let refused = 0;
  ids.forEach(function(id) {
    const t = fsGetDoc_('deliveries/' + id);
    if (!t) { refused++; return; }
    const ev = t.event || {};
    if (ev.by !== caller.uid || !ev.atMs || Math.abs(Date.now() - ev.atMs) > 10 * 60 * 1000 || !/^[a-z0-9]{6,24}$/.test(String(ev.id || ''))) { refused++; return; }
    if (t.test === true) return; // a test-mode loan's: nobody is told
    const key = 'delivery:' + id + ':' + ev.id;
    if (cache.get(key)) return;
    cache.put(key, '1', 21600);
    t.__id = id;
    fresh.push(t);
  });
  if (refused) Logger.log('notifyDelivery_: ' + refused + ' refused (not found, not the caller’s change, or not new).');
  const out = { people: 0, pushed: 0, emailed: 0, unreached: 0, off: 0 };
  if (!fresh.length) return respond(Object.assign({ success: !refused }, out));

  const bookers = ((fsGetDoc_('settings/deliveries') || {}).bookers || []).map(String);
  const people = deliveryPeople_();
  const actor = String(caller.name || '').split(/\s+/)[0].slice(0, 40);
  const loans = {};
  const dayOf = function(t) {
    if (t.batchId && !(t.batchId in loans)) loans[t.batchId] = fsGetDoc_('loans/' + t.batchId);
    return deliveryDay_(t, t.batchId ? loans[t.batchId] : null);
  };
  // A loan's two trips asked for together are one message; anything else, one each.
  const groups = {};
  fresh.forEach(function(t) {
    const k = t.event.type === 'requested' ? 'requested:' + (t.batchId || t.__id) : t.event.type + ':' + t.__id;
    (groups[k] = groups[k] || []).push({ t: t, day: dayOf(t) });
  });
  Object.keys(groups).forEach(function(k) {
    const items = groups[k], type = items[0].t.event.type;
    const msg = deliveryMessage_(type, items, actor);
    if (!msg) return;
    const to = deliveryRecipients_(type, items[0].t, bookers, caller.uid);
    addDeliveryCounts_(out, tellDeliveryPeople_(to, people, msg, DELIVERIES_URL + '#/' + items[0].t.__id));
  });
  Logger.log('notifyDelivery_: ' + fresh.length + ' change(s); ' + out.people + ' to tell: ' + out.pushed + ' pushed, ' + out.emailed + ' emailed, ' +
    out.off + ' switched off, ' + out.unreached + ' not reached.');
  return respond(Object.assign({ success: true }, out));
}

function sendDeliveryReminders() { trackJob_('delivery-reminders', sendDeliveryRemindersRun_); }

function sendDeliveryRemindersRun_() {
  const todayStr = today();
  const open = fsList_('deliveries').filter(function(t) { return t.status === 'to-book' && t.test !== true && t.remindedOn !== todayStr; });
  const loans = {};
  const due = [];
  open.forEach(function(t) {
    if (t.batchId && !(t.batchId in loans)) loans[t.batchId] = fsGetDoc_('loans/' + t.batchId);
    const loan = t.batchId ? loans[t.batchId] : null;
    t.__id = t.__id || '';
    if (!deliveryRemindToday_(t, loan, todayStr)) return;
    const day = deliveryDay_(t, loan);
    due.push({ t: t, day: day, n: deliveryDaysBetween_(todayStr, day) });
  });
  if (!due.length) { Logger.log('sendDeliveryReminders: nothing to book this week.'); return; }
  due.sort(function(a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
  const bookers = ((fsGetDoc_('settings/deliveries') || {}).bookers || []).map(String);
  if (!bookers.length) { Logger.log('sendDeliveryReminders: ' + due.length + ' to book, but nobody is chosen to book them (Deliveries, Who books).'); return; }
  const msg = deliveryReminder_(due);
  const out = tellDeliveryPeople_(bookers, deliveryPeople_(), msg, DELIVERIES_URL + (msg.id ? '#/' + msg.id : ''));
  due.forEach(function(x) { fsPatch_('deliveries/' + x.t.__id, { remindedOn: todayStr }, true); });
  Logger.log('sendDeliveryReminders: ' + due.length + ' to book; ' + out.people + ' booker(s): ' + out.pushed + ' pushed, ' + out.emailed + ' emailed, ' +
    out.off + ' switched off, ' + out.unreached + ' not reached.');
}

// ── Hub Asks ─────────────────────────────────────────────────────────────
// internal.chsnz.co.nz/asks/: quick requests between staff. After a change
// that should tell someone (a new ask, picked up, handed back, given to
// someone, waiting, done, reopened, people added, a comment) the browser
// sends only the ask's id. This reads the ask back from the staff schedule's
// Firestore and acts on its `event` only if the caller made it, in the last
// ten minutes, and it hasn't been sent already — so nobody can use the proxy
// to push their own text to anyone. Each person gets a push on their hub
// phones; anyone with no phone set up gets an email instead, once
// RESEND_API_KEY and RESEND_FROM are in Script Properties (the same Resend
// account as the staff schedule's reminders). Logs counts only.
const ASKS_URL = 'https://internal.chsnz.co.nz/asks/';

// A Firestore REST value as a plain value.
function fsPlain_(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsPlain_);
  if ('mapValue' in v) return fsFields_(v.mapValue.fields);
  return null;
}
function fsFields_(fields) {
  const o = {};
  Object.keys(fields || {}).forEach(function(k) { o[k] = fsPlain_(fields[k]); });
  return o;
}

// Who an ask's event is for — never the person who made the change. Pure, so
// it can be checked outside Apps Script (apps/asks/tests/notify.test.mjs).
// users: [{ uid, team, pending }]. People copied in (cc) hear when it's
// raised, when they're copied in later, and when it's done; and @mentions.
function askRecipients_(ask, ev, users, comment) {
  const assignees = ask.assignees || [];
  const cc = ask.cc || [];
  const teams = ask.teams || [];
  const people = ask.people || [];
  const out = {};
  const add = function(uids) { (uids || []).forEach(function(u) { if (u) out[u] = true; }); };
  const membersOf = function(ts) {
    return users.filter(function(u) { return !u.pending && u.team && ts.indexOf(u.team) >= 0; }).map(function(u) { return u.uid; });
  };
  switch (ev.type) {
    case 'created':  add(assignees); add(membersOf(teams)); add(cc); break;
    case 'added':    add((ev.to || []).filter(function(u) { return assignees.indexOf(u) >= 0; }));
                     add(membersOf((ev.teams || []).filter(function(t) { return teams.indexOf(t) >= 0; })));
                     add((ev.cc || []).filter(function(u) { return cc.indexOf(u) >= 0; })); break;
    case 'claimed':  add([ask.createdBy]); add(assignees); break;
    case 'handed':   add([ask.createdBy]); add(assignees); add(membersOf(teams)); break;
    case 'given':    add([ask.owner, ask.createdBy]); break;
    case 'waiting':  add([ask.createdBy]); break;
    case 'done':     add([ask.createdBy]); add(assignees); add(cc); break;
    case 'reopened': if (ask.owner) add([ask.owner]); else { add(assignees); add(membersOf(teams)); } break;
    case 'comment':
      add([ask.createdBy]);
      if (ask.owner) add([ask.owner]); else add(assignees);
      add(((comment && comment.mentions) || []).filter(function(u) { return people.indexOf(u) >= 0; }));
      break;
  }
  delete out[ev.by];
  return Object.keys(out);
}

// What each person is told. Pure, like askRecipients_.
function askMessage_(ask, ev, actor, recipientUid, comment) {
  const who = String(actor || 'Someone').split(/\s+/)[0];
  const what = String(ask.title || '').slice(0, 120);
  const ownerFirst = String(ask.ownerName || 'someone').split(/\s+/)[0];
  // Copied in, not sent it: told it's for their information.
  const copied = (ask.cc || []).indexOf(recipientUid) >= 0 && (ask.assignees || []).indexOf(recipientUid) < 0;
  if (copied && (ev.type === 'created' || ev.type === 'added')) return { title: who + ' copied you in on an ask', body: what };
  switch (ev.type) {
    case 'created':
    case 'added':    return { title: 'New ask from ' + who, body: what };
    case 'claimed':  return { title: who + ' has picked this up', body: what };
    case 'handed':   return { title: 'Back in the pool: nobody has it', body: what };
    case 'given':    return { title: who + ' gave ' + (recipientUid === ask.owner ? 'you' : ownerFirst) + ' an ask', body: what };
    case 'waiting':  return { title: 'Waiting on ' + (ask.waitingOn || 'someone else'), body: what };
    case 'done':     return { title: 'Done: ' + what, body: who + ' finished it' };
    case 'reopened': return { title: who + ' reopened an ask', body: what };
    case 'comment':  return { title: who + ' on “' + what.slice(0, 60) + '”', body: (comment && comment.text ? comment.text
                                         : comment && (comment.fileIds || []).length && !(comment.photoIds || []).length ? 'Added a file' : 'Added a photo').slice(0, 160) };
  }
  return { title: 'Asks', body: what };
}

// Everyone in the hub's users list: [{ uid, name, email, team, pending, tokens }].
function loadAskUsers_(token) {
  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/users' +
    '?pageSize=300&mask.fieldPaths=email&mask.fieldPaths=displayName&mask.fieldPaths=team&mask.fieldPaths=fcmTokens&mask.fieldPaths=pending';
  const users = [];
  let pageToken = '';
  do {
    const resp = UrlFetchApp.fetch(base + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''),
      { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) throw new Error('Firestore read refused (' + resp.getResponseCode() + ')');
    const json = JSON.parse(resp.getContentText());
    (json.documents || []).forEach(function(d) {
      const f = fsFields_(d.fields);
      users.push({ uid: d.name.split('/').pop(), name: f.displayName || '', email: String(f.email || '').trim(),
        team: f.team || '', pending: f.pending === true, tokens: (f.fcmTokens || []).filter(Boolean) });
    });
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return users;
}

function askEmailOn_() {
  const p = PropertiesService.getScriptProperties();
  return !!(p.getProperty('RESEND_API_KEY') && p.getProperty('RESEND_FROM'));
}

function sendAskEmail_(to, msg, url, opts) {
  const o = opts || {};
  const button = o.button || 'Open in Asks';
  const why = o.why || 'You got this by email because notifications aren\'t turned on for Asks on your phone. Open Asks on your phone and tap "Turn on" to get them there instead.';
  const p = PropertiesService.getScriptProperties();
  const esc = function(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  const html =
    '<div style="font-family:\'Source Sans 3\',\'Segoe UI\',Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#575756;">' +
    '<div style="height:4px;background:linear-gradient(90deg,#554596 33.3%,#80bd01 33.3% 66.6%,#ef7d00 66.6%);margin-bottom:24px;"></div>' +
    '<h2 style="font-size:20px;margin:0 0 8px;color:#1d1d1d;">' + esc(msg.title) + '</h2>' +
    '<p style="line-height:1.6;margin:0 0 24px;white-space:pre-wrap;">' + esc(msg.body) + '</p>' +
    '<a href="' + esc(url) + '" style="display:inline-block;background:#554596;color:#fff;text-decoration:none;padding:12px 24px;border-radius:6px;font-size:16px;font-weight:600;">' + esc(button) + '</a>' +
    '<p style="color:#747577;font-size:13px;margin-top:32px;">' + esc(why) + '</p>' +
    '</div>';
  const resp = UrlFetchApp.fetch('https://api.resend.com/emails', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + p.getProperty('RESEND_API_KEY') },
    payload: JSON.stringify({ from: p.getProperty('RESEND_FROM'), to: [to], subject: msg.title, html: html })
  });
  return resp.getResponseCode() < 300;
}

function notifyAsk_(payload) {
  const caller = tryVerifyStaff_(payload.idToken);
  if (!caller) return respond({ success: false, error: 'Sign in to use this.' });
  const id = String(payload.id || '');
  if (!/^[A-Za-z0-9]{8,40}$/.test(id)) return respond({ success: false, error: 'Bad ask id' });
  const token = hubAccessToken_();
  if (!token) return respond({ success: false, error: 'Hub push is not set up' });

  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/';
  const resp = UrlFetchApp.fetch(base + 'asks/' + id, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return respond({ success: false, error: 'Ask not found' });
  const ask = fsFields_(JSON.parse(resp.getContentText()).fields);
  const ev = ask.event || {};
  if (ev.by !== caller.uid || !ev.atMs || Math.abs(Date.now() - ev.atMs) > 10 * 60 * 1000 || !/^[a-z0-9]{6,24}$/.test(String(ev.id || ''))) {
    Logger.log('notifyAsk_: refused (not the caller’s change, or not new).');
    return respond({ success: false, error: 'Not a new change of yours' });
  }
  const cache = CacheService.getScriptCache();
  const key = 'ask:' + id + ':' + ev.id;
  if (cache.get(key)) return respond({ success: true, already: true });
  cache.put(key, '1', 21600);

  let comment = null;
  if (ev.type === 'comment') {
    const c = UrlFetchApp.fetch(base + 'asks/' + id + '/comments/' + encodeURIComponent(String(ev.ref || '')),
      { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (c.getResponseCode() !== 200) return respond({ success: false, error: 'Comment not found' });
    comment = fsFields_(JSON.parse(c.getContentText()).fields);
    if (comment.uid !== caller.uid) return respond({ success: false, error: 'Not your comment' });
  }

  const out = deliverAsk_(id, ask, ev, comment, token, caller.name);
  if (out.error) return respond({ success: false, error: out.error });
  return respond(out);
}

/**
 * Tells the people an ask's latest event concerns (push, else email) and returns counts only:
 * { success, people, pushed, failed, emailed, unreached } or { error }. Shared by notifyAsk_ (the
 * sender's page, right after saving) and sweepAsks (a timer, for asks that reached the server late).
 */
function deliverAsk_(id, ask, ev, comment, token, fallbackActor) {
  let users;
  try { users = loadAskUsers_(token); }
  catch (err) { Logger.log('deliverAsk_: could not read users: ' + err.message); return { error: 'Could not read the people list' }; }
  const byUid = {};
  users.forEach(function(u) { byUid[u.uid] = u; });
  const actor = (byUid[ev.by] && byUid[ev.by].name) || fallbackActor || '';
  const url = ASKS_URL + '#/mine?ask=' + id;
  const emailOn = askEmailOn_();
  let pushed = 0, failed = 0, emailed = 0, unreached = 0;
  const to = askRecipients_(ask, ev, users, comment);
  to.forEach(function(uid) {
    const u = byUid[uid];
    if (!u || u.pending) return;
    const msg = askMessage_(ask, ev, actor, uid, comment);
    if (u.tokens.length) {
      sendHubPush_(u.tokens, msg.title, msg.body, url).forEach(function(r) { if (r.ok) pushed++; else failed++; });
    } else if (emailOn && u.email) {
      try { if (sendAskEmail_(u.email, msg, url)) emailed++; else unreached++; } catch (err) { unreached++; }
    } else {
      unreached++;
    }
  });
  Logger.log('deliverAsk_: ' + ev.type + ', ' + to.length + ' to tell; push ' + pushed + ' sent/' + failed + ' failed; email ' +
    (emailOn ? emailed + ' sent' : 'off (Resend not set up)') + '; ' + unreached + ' not reached.');
  // Counts only, for the "Notified 2 people on 3 phones" line in Asks.
  return { success: true, people: to.length, pushed: pushed, failed: failed, emailed: emailed, unreached: unreached };
}

// ── Asks that reached the server late ─────────────────────────────────────────────────────────
// An ask written with no connection is kept on the sender's device and sent when it's back, perhaps
// hours later, and then notifyAsk_ refuses it (its event is more than ten minutes old) or the sender's
// page is gone. This timer covers that: every five minutes it looks at asks the SERVER saved since
// its last look (Firestore's own update time, not the sender's clock) and tells people about any
// latest event nobody has been told about yet. An event the sender's page already announced is
// skipped (same cache key as notifyAsk_), and each event is done once (ASK_SWEPT).
// Run installAskSweepTrigger() once from the Apps Script editor.
function installAskSweepTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sweepAsks') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sweepAsks').timeBased().everyMinutes(5).create();
  Logger.log('Ask sweep trigger installed (every 5 minutes).');
}

// The scheduled news posts ride on the same timer (sendScheduledNews below), so there is nothing more to install.
function sweepAsks() {
  try { trackJob_('ask-sweep', sweepAsksRun_); }
  finally { sendScheduledNews(); }
}

function sweepAsksRun_() {
  const token = hubAccessToken_();
  if (!token) { Logger.log('sweepAsks: hub push is not set up'); return; }
  const props = PropertiesService.getScriptProperties();
  const cache = CacheService.getScriptCache();
  const now = Date.now();
  const upTo = now - 2 * 60 * 1000; // the sender's own page has had its go at telling people
  const stored = Number(props.getProperty('ASK_SWEEP_AT') || 0);
  if (!stored) { props.setProperty('ASK_SWEEP_AT', String(upTo)); Logger.log('sweepAsks: first run, watching from now.'); return; }
  const from = Math.max(stored, now - 6 * 60 * 60 * 1000); // the "already told" cache lasts six hours
  const base = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents';
  const q = UrlFetchApp.fetch(base + ':runQuery', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token },
    // Created or changed (by the sender's clock) in the last week: an ask kept on a device that long is still found.
    payload: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'asks' }],
      where: { fieldFilter: { field: { fieldPath: 'updatedAtMs' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: String(now - 7 * 24 * 60 * 60 * 1000) } } },
      orderBy: [{ field: { fieldPath: 'updatedAtMs' }, direction: 'DESCENDING' }], limit: 300 } })
  });
  if (q.getResponseCode() !== 200) { Logger.log('sweepAsks: could not read asks (' + q.getResponseCode() + ')'); return; }
  let swept = {};
  try { swept = JSON.parse(props.getProperty('ASK_SWEPT') || '{}'); } catch (e) { swept = {}; }
  let told = 0, skipped = 0, failed = 0;
  JSON.parse(q.getContentText()).forEach(function(row) {
    const d = row.document;
    if (!d) return;
    const saved = Date.parse(d.updateTime);
    if (!(saved > from && saved <= upTo)) return;
    const ask = fsFields_(d.fields);
    const ev = ask.event || {};
    if (!ev.by || !/^[a-z0-9]{6,24}$/.test(String(ev.id || ''))) return;
    const id = d.name.split('/').pop();
    const key = 'ask:' + id + ':' + ev.id;
    if (swept[key] || cache.get(key)) { skipped++; swept[key] = 1; return; }
    let comment = null;
    if (ev.type === 'comment') {
      const c = UrlFetchApp.fetch(base + '/asks/' + id + '/comments/' + encodeURIComponent(String(ev.ref || '')),
        { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
      if (c.getResponseCode() !== 200) { failed++; return; }
      comment = fsFields_(JSON.parse(c.getContentText()).fields);
      if (comment.uid !== ev.by) { swept[key] = 1; return; }
    }
    const out = deliverAsk_(id, ask, ev, comment, token, '');
    if (out.error) { failed++; return; }
    cache.put(key, '1', 21600);
    swept[key] = 1;
    told++;
  });
  const keys = Object.keys(swept);
  if (keys.length > 150) keys.slice(0, keys.length - 150).forEach(function(k) { delete swept[k]; });
  props.setProperty('ASK_SWEPT', JSON.stringify(swept));
  if (!failed) props.setProperty('ASK_SWEEP_AT', String(upTo)); // a failure is looked at again next time
  Logger.log('sweepAsks: ' + told + ' told, ' + skipped + ' already told, ' + failed + ' failed.');
}

// ── Hub company news ─────────────────────────────────────────────────────
// internal.chsnz.co.nz: a new post ticked "Notify everyone" goes to every
// phone on the hub (a pasted team email as one "Team update" push for the
// lot); a comment goes to the post's author and everyone else who has
// commented. The browser sends only ids. This reads the post (and comment)
// back from the staff schedule's Firestore and acts only if the caller wrote
// it, in the last ten minutes, and it hasn't been sent already — so nobody
// can use the proxy to push their own text to anyone. Logs counts only.
const HUB_URL = 'https://internal.chsnz.co.nz/';

// Who hears about a comment: the post's author and earlier commenters, never
// the commenter. Pure (tested in apps/hub/tests/social.test.mjs).
function newsCommentRecipients_(post, commenterUids, byUid) {
  const out = {};
  if (post.authorUid) out[post.authorUid] = true;
  (commenterUids || []).forEach(function(u) { if (u) out[u] = true; });
  delete out[byUid];
  return Object.keys(out);
}

// What the push says. Pure, like newsCommentRecipients_.
function newsMessage_(kind, post, actor, extra) {
  const who = String(actor || 'Someone').split(/\s+/)[0];
  const title = String(post.title || '').slice(0, 100);
  if (kind === 'comment') {
    return { title: who + ' commented on “' + title.slice(0, 60) + '”', body: String((extra && extra.text) || '').slice(0, 160) };
  }
  if (kind === 'batch') {
    const n = (extra && extra.count) || 1;
    return { title: 'Team update from ' + who, body: n + ' new item' + (n === 1 ? '' : 's') + ': ' + title + (n > 1 ? ' and more' : '') };
  }
  const icon = { Announcements: '📣 ', Events: '📅 ', 'Tool updates': '🛠️ ', 'Team news': '🗺️ ' }[post.category] || '📣 ';
  const body = String(post.body || '').replace(/\s+/g, ' ').trim();
  return { title: icon + title, body: who + (body ? ': ' + body.slice(0, 140) : ' posted in ' + (post.category || 'Announcements')) };
}

function notifyNews_(payload) {
  const caller = tryVerifyStaff_(payload.idToken);
  if (!caller) return respond({ success: false, error: 'Sign in to use this.' });
  const id = String(payload.id || '');
  const cid = payload.cid ? String(payload.cid) : '';
  if (!/^[A-Za-z0-9_-]{6,60}$/.test(id) || (cid && !/^[A-Za-z0-9]{10,40}$/.test(cid))) return respond({ success: false, error: 'Bad post id' });
  const token = hubAccessToken_();
  if (!token) return respond({ success: false, error: 'Hub push is not set up' });
  const get = function(path) {
    const r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/' + path,
      { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null;
  };
  const doc = get('announcements/' + id);
  if (!doc) return respond({ success: false, error: 'Post not found' });
  const post = fsFields_(doc.fields);
  const tenMin = 10 * 60 * 1000;
  const cache = CacheService.getScriptCache();

  let users;
  try { users = loadAskUsers_(token); }
  catch (err) { Logger.log('notifyNews_: could not read users: ' + err.message); return respond({ success: false, error: 'Could not read the people list' }); }
  const byUid = {};
  users.forEach(function(u) { byUid[u.uid] = u; });
  const actor = (byUid[caller.uid] && byUid[caller.uid].name) || caller.name;

  let to, msg, url, kind;
  if (cid) {
    const c = get('announcements/' + id + '/comments/' + cid);
    const comment = c ? fsFields_(c.fields) : null;
    if (!comment || comment.uid !== caller.uid || !comment.atMs || Math.abs(Date.now() - comment.atMs) > tenMin) {
      Logger.log('notifyNews_: refused comment (not the caller’s, or not new).');
      return respond({ success: false, error: 'Not a new comment of yours' });
    }
    if (cache.get('newsc:' + cid)) return respond({ success: true, already: true });
    cache.put('newsc:' + cid, '1', 21600);
    const list = get('announcements/' + id + '/comments?pageSize=300&mask.fieldPaths=uid');
    const commenters = ((list && list.documents) || []).map(function(d) { return fsFields_(d.fields).uid; });
    kind = 'comment';
    to = newsCommentRecipients_(post, commenters, caller.uid);
    msg = newsMessage_('comment', post, actor, comment);
    url = HUB_URL + '#/news/' + encodeURIComponent(id) + '?c=1';
  } else {
    const created = post.createdAt || 0;
    // A scheduled post is sendScheduledNews's to send, at its time.
    if (post.publishAtMs) return respond({ success: false, error: 'A scheduled post is sent at its time' });
    if (post.authorUid !== caller.uid || post.notifyTeam !== true || !created || Date.now() - created > tenMin) {
      Logger.log('notifyNews_: refused post (not the caller’s, not ticked to notify, or not new).');
      return respond({ success: false, error: 'Not a new post of yours to notify' });
    }
    const batchId = /^email-/.test(String(post.batchId || '')) ? String(post.batchId) : '';
    const key = batchId ? 'newsb:' + batchId : 'newsp:' + id;
    if (cache.get(key)) return respond({ success: true, already: true });
    cache.put(key, '1', 21600);
    let count = 1;
    if (batchId) {
      const q = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents:runQuery', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token },
        payload: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'announcements' }],
          where: { fieldFilter: { field: { fieldPath: 'batchId' }, op: 'EQUAL', value: { stringValue: batchId } } },
          select: { fields: [{ fieldPath: 'batchId' }] } } })
      });
      if (q.getResponseCode() === 200) count = JSON.parse(q.getContentText()).filter(function(r) { return r.document; }).length || 1;
    }
    kind = batchId ? 'batch' : 'post';
    to = users.filter(function(u) { return !u.pending && u.uid !== caller.uid; }).map(function(u) { return u.uid; });
    msg = newsMessage_(kind, post, actor, { count: count });
    url = batchId ? HUB_URL : HUB_URL + '#/news/' + encodeURIComponent(id);
  }

  const sent = pushNews_(to, byUid, msg, url);
  Logger.log('notifyNews_: ' + kind + ', ' + to.length + ' to tell, ' + sent.phones + ' with phones; push ' + sent.pushed + ' sent/' + sent.failed + ' failed.');
  return respond({ success: true, people: to.length, pushed: sent.pushed, failed: sent.failed });
}

// One news push to each of these people's phones.
function pushNews_(to, byUid, msg, url) {
  const out = { phones: 0, pushed: 0, failed: 0 };
  to.forEach(function(uid) {
    const u = byUid[uid];
    if (!u || u.pending || !u.tokens.length) return;
    out.phones++;
    sendHubPush_(u.tokens, msg.title, msg.body, url).forEach(function(r) { if (r.ok) out.pushed++; else out.failed++; });
  });
  return out;
}

// ── Scheduled news posts ─────────────────────────────────────────────────
// Manage → News → Schedule saves the post with publishAtMs, and the hub hides it until then
// (apps/hub/src/news.js, "Scheduled posts"). The home page needs nothing from here; the phones do, as
// nobody's browser need be open at that moment. Every five minutes (on the sweepAsks timer) this
// looks for posts whose time has come, ticked "Notify everyone's phones" and not yet told, and sends
// the same push as a post made there and then. Each is marked notifiedAtMs BEFORE it is sent, and only
// if nobody changed it since it was read: everyone's phones twice is worse than not at all.

// Is this post's notification due? Not if its time was over six hours ago (the timer was off, say):
// a stale push helps nobody, and the post is on the home page anyway. Pure (tested in apps/hub/tests).
function scheduledNewsDue_(post, now) {
  const at = Number(post.publishAtMs) || 0;
  return post.notifyTeam === true && !post.deleted && !post.notifiedAtMs && at <= now && at > now - 6 * 60 * 60 * 1000;
}

function sendScheduledNews() { trackJob_('scheduled-news', sendScheduledNewsRun_); }

function sendScheduledNewsRun_() {
  const token = hubAccessToken_();
  if (!token) { Logger.log('sendScheduledNews: hub push is not set up'); return; }
  const now = Date.now();
  const at = function(op, ms) { return { fieldFilter: { field: { fieldPath: 'publishAtMs' }, op: op, value: { integerValue: String(ms) } } }; };
  const q = UrlFetchApp.fetch(fsBase_().replace(/\/$/, '') + ':runQuery', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: fsAuth_(),
    payload: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'announcements' }],
      where: { compositeFilter: { op: 'AND', filters: [at('GREATER_THAN', now - 6 * 60 * 60 * 1000), at('LESS_THAN_OR_EQUAL', now)] } } } })
  });
  if (q.getResponseCode() !== 200) throw new Error('Could not read the scheduled posts (' + q.getResponseCode() + ')');
  const due = JSON.parse(q.getContentText())
    .filter(function(r) { return r.document; })
    .map(function(r) { return { id: r.document.name.split('/').pop(), updateTime: r.document.updateTime, post: fsFields_(r.document.fields) }; })
    .filter(function(x) { return scheduledNewsDue_(x.post, now); });
  if (!due.length) return;

  const users = loadAskUsers_(token); // before anything is marked: if it can't be read, the next run tries again
  const byUid = {};
  users.forEach(function(u) { byUid[u.uid] = u; });
  const refused = [];
  due.forEach(function(x) {
    const mark = UrlFetchApp.fetch(fsBase_() + 'announcements/' + encodeURIComponent(x.id) +
      '?updateMask.fieldPaths=notifiedAtMs&currentDocument.updateTime=' + encodeURIComponent(x.updateTime), {
      method: 'patch', contentType: 'application/json', muteHttpExceptions: true, headers: fsAuth_(),
      payload: JSON.stringify({ fields: { notifiedAtMs: { integerValue: String(now) } } })
    });
    const code = mark.getResponseCode();
    if (code !== 200) {
      // Changed or deleted since it was read (a reaction, say): not a fault, the next run looks again.
      const changed = code === 404 || code === 409 || (code === 400 && mark.getContentText().indexOf('FAILED_PRECONDITION') >= 0);
      if (!changed) refused.push(code);
      Logger.log('sendScheduledNews: not marked (' + code + '), so not sent this time.');
      return;
    }
    const to = users.filter(function(u) { return !u.pending && u.uid !== x.post.authorUid; }).map(function(u) { return u.uid; });
    const actor = (byUid[x.post.authorUid] && byUid[x.post.authorUid].name) || x.post.author;
    const sent = pushNews_(to, byUid, newsMessage_('post', x.post, actor, null), HUB_URL + '#/news/' + encodeURIComponent(x.id));
    Logger.log('sendScheduledNews: ' + to.length + ' to tell, ' + sent.phones + ' with phones; push ' + sent.pushed + ' sent/' + sent.failed + ' failed.');
  });
  if (refused.length) throw new Error('Could not mark ' + refused.length + ' scheduled post(s) as sent (' + refused.join(', ') + ')');
}

// Run from the editor when moving the project to another Google account: says
// which account runs the project and which timers that account owns (a timer
// belongs to whoever installed it, so each account sees only its own). Sends
// nothing, changes nothing.
function migrationCheck() {
  try {
    Logger.log('Runs as: ' + Session.getEffectiveUser().getEmail());
  } catch (e) {
    Logger.log('Could not read the account: ' + e.message);
  }
  var ts = ScriptApp.getProjectTriggers();
  Logger.log(ts.length + ' timer(s) owned by the account running this:');
  ts.forEach(function(t) {
    Logger.log(' - ' + t.getHandlerFunction() + ' (' + t.getEventType() + ')');
  });
}

// Run from the editor after the IAM roles are granted. Sends nothing to
// anyone: it reads the hub's phone list and asks FCM to validate (not send) a
// message, then says whether demo reminders will go to hub phones.
function checkHubPush() {
  CacheService.getScriptCache().remove('hubAccessToken');
  let users;
  try { users = loadHubUsers_(); }
  catch (err) {
    Logger.log('NOT READY — cannot read the staff schedule\'s users (' + err.message + '). Grant the service account "Cloud Datastore Viewer" in that project\'s IAM.');
    return;
  }
  hubUsers_ = users;
  const ams = trackerTeam_();
  const matched = ams.filter(function(a) { return hubTokensFor_(a).length; }).length;
  const resp = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/messages:send', {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + hubAccessToken_() },
    payload: JSON.stringify({ validate_only: true, message: { token: 'check-hub-push', notification: { title: 'check' } } }),
    muteHttpExceptions: true
  });
  const code = resp.getResponseCode();
  if (code === 401 || code === 403) {
    Logger.log('NOT READY — reading works, but sending is refused (' + code + '). Grant the service account "Firebase Cloud Messaging API Admin" in the staff schedule project\'s IAM.');
    return;
  }
  Logger.log('READY — ' + users.length + ' hub user(s) with phones; ' + matched + ' of ' + ams.length +
    ' demo tracker people (those with a tracker role in Settings → People and access) have a phone turned on at the hub and will get reminders.');
}

// ── Manual test push ─────────────────────────────────────────────────────
// Desktop Settings' and mobile More's "Test notifications" panel — visible
// only to Service & Projects — calls this (via the same proxy every Simpro
// job request already uses, with action:'testPush' instead of a jobId) so
// someone can confirm delivery/wording/tap-through on a real device without
// waiting for a real trigger to fire or faking loan data. Re-checks that the
// sender is actually Service & Projects against Firebase itself (by
// requesterName — currentOperator/_mp.name on the client, whichever person
// is signed in on that device) rather than trusting the client's own role
// check — the client's check only decides whether to show the panel; this
// is what actually stops anyone who finds this proxy URL from pushing to
// someone else's phone. The client fetches this proxy with mode:'no-cors'
// (same as every other call here), so this response body is never actually
// read — it only shows up in the Executions log.
// The requester is whoever is signed in (caller, from handlePayload), matched
// to their account manager record by email, then name — never a name the
// request supplies, which anyone could set to someone in Service.
function sendTestPush_(payload, caller) {
  const ams = trackerTeam_();
  const lower = function(s) { return String(s || '').trim().toLowerCase(); };
  const requester = (caller && caller.email && ams.find(function(a) { return a && lower(a.email) === lower(caller.email); }))
    || (caller && ams.find(function(a) { return a && lower(a.name) === lower(caller.name); }));
  if (!requester || amEffectiveRole_(requester) !== 'service') {
    Logger.log('sendTestPush_: rejected — the signed-in person is not Service & Projects.');
    return respond({ success: false, error: 'Only Service & Projects can send test notifications.' });
  }
  const am = ams.find(function(a) { return a && a.name === payload.amName; });
  if (!am) return respond({ success: false, error: 'Account manager not found: ' + payload.amName });
  const deviceCount = hubTokensFor_(am).length;
  if (!deviceCount) {
    return respond({ success: false, error: am.name + ' has no registered device — they need to turn notifications on at internal.chsnz.co.nz on their phone first.' });
  }
  // Fixed wording: a test can't be used to put someone's own text on a colleague's phone.
  const first = String(requester.name || 'Someone').split(/\s+/)[0];
  const results = sendPushToPerson_(am, 'Test notification', first + ' sent this to check notifications reach your phone.', TRACKER_URL + '?mobile=1', true);
  Logger.log('Test push sent (' + deviceCount + ' device(s)).');
  return respond({ success: true, sentTo: am.name, deviceCount: deviceCount, results: results });
}


// Mirrors the tracker's client-side isStartingSoon(): counts weekdays
// between today and startDate (inclusive of startDate) so a Monday start
// enters the notice window on the preceding Wednesday (North Island) or the
// preceding Monday (South Island), not over the weekend. Ported here to
// keep the two in lockstep — see index.html's isStartingSoon().
//
// North Island ships in 3 business days; South Island needs a full business
// week (5 days) for the extra inter-island freight time, so shipping isn't
// caught out. Missing/unrecognized island (a loan created before this field
// existed) defaults to the longer, safer South Island window rather than
// risk under-notifying.
// ── Missed loan form emails: the server's catch-up ─────────────────────────
// A new loan's form is emailed to its account manager by the browser when the
// loan form is finished (EmailJS). If that never happens (the tab was closed,
// the signal dropped, EmailJS refused it), nobody hears of the loan. So the
// tracker queues the email on the loan when it's made (loans/{key}.meta.formEmail,
// queuedFormEmail in apps/equipment/src/model.js) and marks it sent once the
// browser sends it; this job sends any still unsent after LOAN_EMAIL_WAIT_MIN,
// through Resend (as the Asks emails; this script's Gmail is blocked), and
// marks it sent by 'server'. Run installLoanEmailTrigger() once from the editor.
// Script Properties: RESEND_API_KEY and RESEND_FROM (already set for Asks), and
// optionally LOAN_EMAIL_CC (comma-separated addresses, e.g. the Demo mailbox).
// Only to someone on the tracker's team, and never a loan queued over
// LOAN_EMAIL_MAX_DAYS ago. Logs counts only.
const LOAN_EMAIL_WAIT_MIN = 20;
const LOAN_EMAIL_MAX_DAYS = 3;

function installLoanEmailTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendMissedLoanEmails') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendMissedLoanEmails').timeBased().everyMinutes(10).create();
  Logger.log('Missed loan email trigger installed (every 10 minutes).');
}

function sendMissedLoanEmails() { trackJob_('loan-emails', sendMissedLoanEmailsRun_); }

// Which queued emails are due (pure: apps/equipment/tests/loan-email.test.mjs runs it).
function dueLoanEmails_(loans, nowMs) {
  return loans.filter(function(l) {
    const q = l && l.meta && l.meta.formEmail;
    if (!q || q.pending !== true || !q.to || !q.html) return false;
    if (String(l.__id || '').indexOf('testbatch_') === 0) return false;
    const age = nowMs - Number(q.queuedMs || 0);
    return age >= LOAN_EMAIL_WAIT_MIN * 60000 && age <= LOAN_EMAIL_MAX_DAYS * 86400000;
  });
}

function loanEmailHtml_(q) {
  const esc = function(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  const base = 'https://internal.chsnz.co.nz/equipment/';
  const token = loanReturnToken_(q.loanTo || '', q.endDate || '');
  const link = function(href, text) { return '<a href="' + esc(href) + '" style="color:#554596;font-weight:600;margin-right:16px;">' + esc(text) + '</a>'; };
  return '<div style="font-family:\'Source Sans 3\',\'Segoe UI\',Arial,sans-serif;color:#575756;">' +
    '<p style="margin:0 0 8px;">Loan form for ' + esc(q.loanTo || 'a demo loan') + '.</p>' +
    '<p style="margin:0 0 16px;">' + link(base + '#/loans', 'Open in the demo tracker') +
    (q.longTerm ? '' : link(base + '?return=' + token, 'Return it') + link(base + '?extend=' + token, 'Extend it')) + '</p>' +
    q.html + '</div>';
}

function sendMissedLoanEmailsRun_() {
  if (!trackerOnFirestore_()) { Logger.log('sendMissedLoanEmails: the tracker is not on Firestore; nothing to do.'); return; }
  const due = dueLoanEmails_(fsList_('loans', ['meta']), Date.now());
  if (!due.length) return;
  if (!askEmailOn_()) throw new Error(due.length + ' loan form email(s) waiting, but Resend is not set up (RESEND_API_KEY, RESEND_FROM).');
  const p = PropertiesService.getScriptProperties();
  const cc = String(p.getProperty('LOAN_EMAIL_CC') || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
  const team = trackerTeam_();
  const lower = function(x) { return String(x || '').trim().toLowerCase(); };
  let sent = 0, notOnTeam = 0, failed = 0;
  due.forEach(function(l) {
    const q = l.meta.formEmail;
    if (!team.some(function(m) { return lower(m.email) === lower(q.to); })) {
      fsPatch_('loans/' + l.__id, { 'meta.formEmail.pending': false, 'meta.formEmail.skipped': 'not on the team', 'meta.formEmail.html': '' }, true);
      notOnTeam++; return;
    }
    const resp = UrlFetchApp.fetch('https://api.resend.com/emails', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + p.getProperty('RESEND_API_KEY') },
      payload: JSON.stringify({ from: p.getProperty('RESEND_FROM'), to: [q.to], cc: cc, subject: 'Demo loan form: ' + (q.loanTo || 'new loan'), html: loanEmailHtml_(q) })
    });
    if (resp.getResponseCode() >= 300) { failed++; Logger.log('Loan form email refused by Resend (' + resp.getResponseCode() + ')'); return; }
    fsPatch_('loans/' + l.__id, { 'meta.formEmail.pending': false, 'meta.formEmail.sentAt': new Date().toISOString(), 'meta.formEmail.by': 'server', 'meta.formEmail.html': '' }, true);
    sent++;
  });
  Logger.log('Missed loan emails: ' + sent + ' sent, ' + notOnTeam + ' not on the team, ' + failed + ' failed.');
  if (failed) throw new Error(failed + ' loan form email(s) could not be sent (' + sent + ' sent).');
}

function isStartingSoonBusinessDays(todayStr, startDateStr, island) {
  if (!startDateStr || startDateStr <= todayStr) return false; // no advance notice for same-day/past starts
  let businessDays = 0;
  let cur = todayStr;
  while (cur < startDateStr) {
    const p = cur.split('-').map(Number);
    const next = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1));
    cur = Utilities.formatDate(next, 'Etc/UTC', 'yyyy-MM-dd');
    const dow = next.getUTCDay();
    if (dow !== 0 && dow !== 6) businessDays++;
  }
  const maxBusinessDays = island === 'North' ? 3 : 5;
  return businessDays <= maxBusinessDays;
}

function fetchFirebaseJson(path) {
  try {
    // After the cutover, the tracker's data is read from the hub's Firestore (below).
    if (trackerOnFirestore_()) { const r = trackerFsRead_(path); if (r.handled) return r.value; }
    const resp = firebaseFetch_(path);
    if (resp.getResponseCode() >= 300) return null;
    return JSON.parse(resp.getContentText());
  } catch (err) {
    Logger.log('fetchFirebaseJson failed for ' + path + ': ' + err);
    return null;
  }
}

function putFirebaseJson(path, obj) {
  if (trackerOnFirestore_()) {
    try { if (trackerFsWrite_(path, obj)) return; } catch (err) { Logger.log('Firestore write failed for ' + String(path).split('/')[1] + ': ' + err.message); return; }
  }
  firebaseFetch_(path, {
    method: 'put',
    headers: { 'Content-Type': 'application/json' },
    payload: JSON.stringify(obj)
  });
}

// ── Write job ID back to Firebase so the tracker can reference it ─────────────
function writeJobIdToFirebase(pdfKey, jobId) {
  try {
    if (trackerOnFirestore_()) {
      trackerFsWrite_('/loanDocs/' + encodeURIComponent(pdfKey) + '/simproJobId.json', jobId);
      Logger.log('Firestore write: a loan job number');
      return;
    }
    firebaseFetch_('/loanDocs/' + encodeURIComponent(pdfKey) + '/simproJobId.json', {
      method: 'put',
      headers: { 'Content-Type': 'application/json' },
      payload: JSON.stringify(jobId)
    });
    Logger.log('Firebase write: ' + pdfKey + ' = ' + jobId);
  } catch (err) {
    Logger.log('Firebase write failed: ' + err);
  }
}

// ── SimproSync proxy ──────────────────────────────────────────────────────────
// Lets the SimproSync tool (schedule.chsnz.co.nz/simprosync/) relay calls to
// the Simpro API without the browser ever holding the Simpro key. The caller
// sends its own Firebase ID token (from the staff-schedule's Firebase
// project — unrelated to this tracker's RTDB) instead of a shared secret;
// this checks that token really came from that project and that Firestore
// says that user is an admin, then runs an allowlisted batch of requests.
//
// Payload: { action:'simproSync', idToken, requests:[{method, path, body}] }

const FIREBASE_ISSUER_PREFIX = 'https://securetoken.google.com/';

// Only these Simpro method+path shapes may be relayed — this does not widen
// what an authorised SimproSync admin could already do with their own Simpro
// login, it just stops the proxy becoming an open "call anything on Simpro"
// tunnel. Query string, if present, is restricted to pageSize/page/display.
// Default query policy: pageSize/page/display style values only. Deliberately
// narrow — most of these routes need nothing else.
const SIMPRO_QUERY_PLAIN = /^[A-Za-z0-9=&]*$/;
// Job search needs more: "%" for Simpro's wildcard, "+"/"%20" for spaces, and
// ",()" for filters like Stage=in(Complete,Archived). Still no "#", "?", "/" or
// "\", so a query can never restructure the URL the path regex already fixed.
const SIMPRO_QUERY_SEARCH = /^[A-Za-z0-9=&%+,.()\-_: ]*$/;

// Simpro Jobs reads (below). A list endpoint also accepts record-level columns (Banking, Contacts...), so these are not the broad
// search policy: every "&"-separated piece of the query must be one of the listed ones (a repeated piece too), so a column or
// filter that is not named here can never be sent.
// Paging only: the setup lists a job is made with have nothing to filter or select.
const SIMPRO_QUERY_PAGING = /^(?:(?:pageSize=\d{1,3}|page=\d{1,5})(?:&|$))+$/;
// The customers list: the picker's columns and name filters only, and columns= must be there (rule[3]).
const SIMPRO_QUERY_CUSTOMER_LIST = /^(?=(?:.*&)?columns=)(?:(?:columns=ID(?:,(?:Type|CompanyName|GivenName|FamilyName|Archived))*|pageSize=\d{1,3}|page=\d{1,5}|orderby=-?(?:ID|CompanyName|GivenName|FamilyName)|search=(?:any|all)|(?:CompanyName|GivenName|FamilyName)=(?:[A-Za-z0-9.\-_]|%25|%20){1,200})(?:&|$))+$/;
// The sites list: paging (SimproSync), plus the new-job form's customer filter and its small column set.
const SIMPRO_QUERY_SITE_LIST = /^(?:(?:pageSize=\d{1,3}|page=\d{1,5}|columns=ID(?:,(?:Name|Customers|Archived))*|orderby=-?(?:ID|Name)|Customers\.ID=\d{1,9})(?:&|$))+$/;
// The staff list (the new-job form's optional technician): a staff member is only an ID, a name and a type, so that is all that can be
// selected; paging, an ordering and the staff type are the only other pieces.
const SIMPRO_QUERY_STAFF_LIST = /^(?:(?:pageSize=\d{1,3}|page=\d{1,5}|columns=ID(?:,(?:Name|Type|TypeId))*|orderby=-?(?:ID|Name)|Type=(?:employee|contractor|plant))(?:&|$))+$/;

const SIMPRO_SYNC_ALLOWLIST = [
  [['get'],        /^\/companies\/$/],
  [['get'],        /^\/companies\/\d+\/setup\/assetTypes\/(\d+\/customFields\/(\d+)?)?$/],
  [['get'],        /^\/companies\/\d+\/setup\/statusCodes\/projects\/$/],
  // Sites: paging as before, plus the new-job form's customer filter (SIMPRO_QUERY_SITE_LIST: nothing else is selectable).
  [['get'],        /^\/companies\/\d+\/sites\/$/, SIMPRO_QUERY_SITE_LIST],
  // Staff (name, id and type only: SIMPRO_QUERY_STAFF_LIST), for the new-job form's optional technician. Not a staff member's own record.
  [['get'],        /^\/companies\/\d+\/staff\/$/, SIMPRO_QUERY_STAFF_LIST],
  // Simpro Jobs (read only): the pickers of the new-job form. The customers list, and only that list (not the per-type ones), with
  // columns= required and limited to the picker's own (SIMPRO_QUERY_CUSTOMER_LIST). A customer's own record also holds banking and
  // contacts, so it is only readable for its linked sites: the query must be columns=ID,Sites (rule[3] = a query is required,
  // since a bare call would return the whole record).
  [['get'],        /^\/companies\/\d+\/customers\/$/, SIMPRO_QUERY_CUSTOMER_LIST, true],
  [['get'],        /^\/companies\/\d+\/customers\/(companies|individuals)\/\d+$/, /^columns=ID,Sites(,Archived)?$/, true],
  // Setup lists a job is made with: cost centres, response times (Simpro's name for a job's priority) and the job custom
  // fields (Job Type, Charge Category: a List field's options are in its ListItems). Paging only.
  [['get'],        /^\/companies\/\d+\/setup\/accounts\/costCenters\/$/, SIMPRO_QUERY_PAGING],
  [['get'],        /^\/companies\/\d+\/setup\/customFields\/projects\/(\d+)?$/, SIMPRO_QUERY_PAGING],
  // Company-wide asset list, read-only. Needs the search query policy for
  // filters like AssetType.ID=9, Site.ID=in(1,2) and columns=ID,Site,CustomFields.
  [['get'],        /^\/companies\/\d+\/customerAssets\/$/, SIMPRO_QUERY_SEARCH],
  [['get','post'], /^\/companies\/\d+\/sites\/\d+\/assets\/$/],
  // SimproSync's "Delete assets by type". Admins only — see SIMPRO_SYNC_ADMIN_ONLY.
  [['delete'],     /^\/companies\/\d+\/sites\/\d+\/assets\/\d+$/],
  [['get'],        /^\/companies\/\d+\/sites\/\d+\/assets\/\d+\/customFields\/$/],
  [['patch'],      /^\/companies\/\d+\/sites\/\d+\/assets\/\d+\/customFields\/\d+$/],
  // Job search, for the Ansur report builder's "find the job" box. Read-only,
  // and the looser query policy above applies only here.
  [['get'],        /^\/companies\/\d+\/jobs\/$/, SIMPRO_QUERY_SEARCH],
  [['get','patch'],/^\/companies\/\d+\/jobs\/\d+$/],
  [['get'],        /^\/companies\/\d+\/jobs\/\d+\/sections\/$/],
  [['get'],        /^\/companies\/\d+\/jobs\/\d+\/sections\/\d+\/costCenters\/$/],
  [['get','post'], /^\/companies\/\d+\/jobs\/\d+\/sections\/\d+\/costCenters\/\d+\/assets\/$/],
  // Simpro Jobs, making a job: one step per call, in this order (the same sequence the demo tracker's createJob uses). None takes a
  // query, and each body is checked by simproSyncJobWriteError_ below.
  [['post'],       /^\/companies\/\d+\/jobs\/$/, /^$/],
  [['post'],       /^\/companies\/\d+\/jobs\/\d+\/sections\/$/, /^$/],
  [['post'],       /^\/companies\/\d+\/jobs\/\d+\/sections\/\d+\/costCenters\/$/, /^$/],
  [['patch'],      /^\/companies\/\d+\/jobs\/\d+\/customFields\/\d+$/, /^$/],
  // Attach a generated PDF to a job (Ansur PVT reports), and list the files a job has (names only matter: the Test Bench shows a
  // test as sent when its report is already on the job, wherever it was attached from). Plain query only (pageSize).
  [['get','post'], /^\/companies\/\d+\/jobs\/\d+\/attachments\/files\/$/]
];
// Methods only a role:'admin' user may relay. A simproAccess grant (below)
// covers reading and syncing, never deleting.
const SIMPRO_SYNC_ADMIN_ONLY = ['delete'];
const SIMPRO_SYNC_JOB_PATCH_FIELDS = ['Stage', 'Status', 'Notes', 'Description', 'Name', 'Technicians'];   // Description: only ever added to; Name: a plain title; Technicians: only ever added to, alone (simproJobsScopeError_)
const SIMPRO_JOBS_MAX_TECHNICIANS = 30;   // a job's technicians in one list: far above a real job
// Simpro's four job stages (the Ansur and SimproSync pickers offer exactly these).
const SIMPRO_SYNC_STAGES = ['Pending', 'Progress', 'Complete', 'Archived'];
// A job's notes are replaced whole by a PATCH (Ansur appends to a fresh copy first), so
// this is a ceiling on one job's whole notes field, far above any real one.
const SIMPRO_SYNC_MAX_NOTES = 50000;

// Simpro Jobs: what making a job may carry. A new job is a Service job with a customer, a site and a description, and optionally
// notes; nothing else (no name, dates, stage, status, people or tags) can be set here.
const SIMPRO_JOBS_CREATE_FIELDS = ['Type', 'Name', 'Customer', 'Site', 'Description', 'Notes', 'Stage', 'Technicians'];
const SIMPRO_JOBS_MAX_HTML = 130000;   // the page caps typed text at 20,000 characters; escaped into HTML (a quote becomes &quot;) it is up to 6 times that, plus tags
const SIMPRO_JOBS_MAX_FIELD_VALUE = 200;

// A job's title (Simpro's "Name") is one short line of plain text: the page allows 100 characters and never "<" or ">" (it is not HTML).
const SIMPRO_JOBS_MAX_TITLE = 100;
function simproJobsTitleOk_(v) {
  if (typeof v !== 'string' || !v.trim().length || v.length > SIMPRO_JOBS_MAX_TITLE) return false;
  // Nothing hidden: no control or C1 control characters, zero-width and text-direction marks, line and paragraph separators, invisible
  // operators, fillers that draw as blank (Hangul, Braille), a byte-order mark, and no < or > (a title is plain text, not HTML).
  if (/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u115f\u1160\u17b4\u17b5\u180e\u2800\u3164\ufeff<>]/.test(v)) return false;
  // No broken surrogate halves and no Unicode tag characters (the U+E0000 block, whose high surrogate is DB40).
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/.test(v) || /\udb40/.test(v)) return false;
  return /[\p{L}\p{N}]/u.test(v);      // and something a person can read: a letter or a digit
}

function simproJobsPositiveInt_(v) {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v > 0 && v < 1e9;
}

// The technicians on a NEW job: a list of different staff ids (what Simpro wants: a bare number is a 422 "Must be an array"). A bare number
// is still accepted, from a page opened before this changed, and simproJobsCreateBody_ turns it into a list of one. A new job has nobody on
// it yet, so unlike assigning to an existing job there is no one to drop.
function simproJobsNewTechnicianOk_(v) {
  if (simproJobsPositiveInt_(v)) return true;
  if (!Array.isArray(v) || !v.length || v.length > SIMPRO_JOBS_MAX_TECHNICIANS) return false;
  const seen = {};
  for (var i = 0; i < v.length; i++) {
    if (!simproJobsPositiveInt_(v[i]) || seen[v[i]]) return false;
    seen[v[i]] = true;
  }
  return true;
}
function simproJobsCreateBody_(method, path, body) {
  if (method !== 'post' || !/^\/companies\/\d+\/jobs\/$/.test(path) || !body || typeof body !== 'object' || typeof body.Technicians !== 'number') return body;
  return Object.assign({}, body, { Technicians: [body.Technicians] });
}

// The body of each write that makes a job. Returns '' when fine (or when the call is not one of these), else why not. Like
// simproSyncJobPatchError_, this limits the values, so a call made from a browser console can't do anything the tool itself wouldn't.
function simproSyncJobWriteError_(method, path, body, requestCount) {
  const isJob = method === 'post' && /^\/companies\/\d+\/jobs\/$/.test(path);
  const isSection = method === 'post' && /^\/companies\/\d+\/jobs\/\d+\/sections\/$/.test(path);
  const isCentre = method === 'post' && /^\/companies\/\d+\/jobs\/\d+\/sections\/\d+\/costCenters\/$/.test(path);
  const isField = method === 'patch' && /^\/companies\/\d+\/jobs\/\d+\/customFields\/\d+$/.test(path);
  if (!isJob && !isSection && !isCentre && !isField) return '';
  if (requestCount > 1) return 'is one of several: each step of making a job is sent on its own';
  const isObj = body && typeof body === 'object' && !Array.isArray(body);
  if (!isObj) return 'has no body';
  const keys = Object.keys(body);
  if (isSection) return keys.length ? 'adds a section with fields, which is not allowed' : '';
  if (isCentre) {
    if (keys.length !== 1 || keys[0] !== 'CostCenter' || !simproJobsPositiveInt_(body.CostCenter)) return 'adds something other than a cost centre';
    return '';
  }
  if (isField) {
    const v = body.Value;
    if (keys.length !== 1 || keys[0] !== 'Value' || typeof v !== 'string' || !v.trim() || v.length > SIMPRO_JOBS_MAX_FIELD_VALUE || /[\x00-\x1f\x7f]/.test(v)) {
      return 'sets a custom field to something other than a short piece of text';
    }
    return '';
  }
  if (keys.some(function (k) { return SIMPRO_JOBS_CREATE_FIELDS.indexOf(k) === -1; })) return 'sets a job field that is not allowed';
  if (body.Type !== 'Service') return 'makes a job that is not a Service job';
  if ('Name' in body && !simproJobsTitleOk_(body.Name)) return 'has a title that is not one line of plain text up to ' + SIMPRO_JOBS_MAX_TITLE + ' characters';
  if (!simproJobsPositiveInt_(body.Customer) || !simproJobsPositiveInt_(body.Site)) return 'has no customer or site';
  if ('Technicians' in body && !simproJobsNewTechnicianOk_(body.Technicians)) return 'has a technician that is not a staff id';
  if (typeof body.Description !== 'string' || !body.Description.trim() || body.Description.length > SIMPRO_JOBS_MAX_HTML) return 'has no description, or one that is too long';
  if ('Notes' in body && (typeof body.Notes !== 'string' || body.Notes.length > SIMPRO_JOBS_MAX_HTML)) return 'has notes that are not text or are too long';
  if (!simproJobsPlainHtml_(body.Description) || ('Notes' in body && !simproJobsPlainHtml_(body.Notes))) return 'has markup other than paragraphs and line breaks';
  if ('Stage' in body && body.Stage !== 'Pending') return 'makes a job that does not start as Pending';
  return '';
}

// The page writes a description or note as <p>…</p> paragraphs with <br> line breaks and escapes everything else (&lt; &gt; &amp;), so
// those three tags are the only markup a call from this tool carries. Anything else with a "<" or ">" (a link, a script, an image, a
// style) is refused here, so a call made from a browser console can't put it into a job.
function simproJobsPlainHtml_(html) {
  return String(html).replace(/<\/?p>|<br>/g, '').indexOf('<') === -1 && String(html).replace(/<\/?p>|<br>/g, '').indexOf('>') === -1;
}

// ── Simpro Jobs: how far these writes reach ─────────────────────────────────────────────────────────────────────────────────
// The writes work through the company's one Simpro key, so they are held to what the tool does: add to a job that has just been made,
// and set only the three custom fields the form sets. A person's own Simpro login might allow more or less than this; the key is shared.
const SIMPRO_JOBS_NEW_JOB_HOURS = 12;          // a job is "just made" while it is Pending and was last touched within this long
const SIMPRO_JOBS_EDITABLE_STAGES = ['Pending', 'Progress', 'Complete'];   // a job past these (Invoiced, Archived) is not edited here
// The three custom fields the form sets, as they are named in CHS's Simpro ("Job Type", "Charge category - CHS", "Priority (incl callouts) - CHS");
// keep equal to FIELD_NAMES in apps/simprojobs/src/lookups.js.
const SIMPRO_JOBS_FIELD_NAMES = /^(job\s*type|charge\s*categor(y|ies)(\s*-\s*chs)?|priority(\s*\([^)]*\))?(\s*-\s*chs)?)$/i;
const SIMPRO_JOBS_CREATES_PER_HOUR = 20;       // per person: far above real use, a ceiling on a runaway or a hostile loop

function simproJobsCacheGet_(key) { try { return CacheService.getScriptCache().get(key); } catch (e) { return null; } }
function simproJobsCachePut_(key, value, seconds) { try { CacheService.getScriptCache().put(key, value, seconds); } catch (e) { /* no cache: the check is made every time */ } }

// The staff ids a Simpro job lists as its technicians (objects with an ID, or bare numbers).
function simproJobsTechnicianIds_(list) {
  const arr = Array.isArray(list) ? list : list ? [list] : [];
  const out = [];
  arr.forEach(function (x) {
    const id = Number(x && typeof x === 'object' ? x.ID : x);
    if (isFinite(id) && id > 0 && Math.floor(id) === id && out.indexOf(id) === -1) out.push(id);
  });
  return out;
}

// '' when this write may go ahead, else why not. Reads Simpro (with the shared key) to decide, and remembers a good answer briefly.
function simproJobsScopeError_(method, path, who, body) {
  var m;
  if (method === 'post' && /^\/companies\/\d+\/jobs\/$/.test(path)) {
    // One counter per person per clock hour, so the allowance resets on the hour (a counter whose life is renewed on every create
    // would be a sliding window that a steady, busy person could eventually hit).
    const key = 'simproJobsMade_' + String((who && (who.uid || who.email)) || 'unknown') + '_' + Math.floor(Date.now() / 3600000);
    const made = parseInt(simproJobsCacheGet_(key) || '0', 10) || 0;
    if (made >= SIMPRO_JOBS_CREATES_PER_HOUR) return 'has already made ' + SIMPRO_JOBS_CREATES_PER_HOUR + ' jobs this hour, which is the most this tool allows';
    simproJobsCachePut_(key, String(made + 1), 3600);
    return '';
  }
  // Assigning technicians (the Dashboard): only ever ADDING people. The relay reads the job itself and refuses a list that leaves out
  // anyone already on it, or adds no one, so a call made from a browser console can't take a person off a job. A job whose technicians
  // Simpro doesn't show is refused too: with no way to know who is on it, nobody is sure to be kept.
  if (method === 'patch' && (m = path.match(/^\/companies\/(\d+)\/jobs\/(\d+)$/)) && body && typeof body === 'object' && 'Technicians' in body) {
    const tj = simproFetch('/companies/' + m[1] + '/jobs/' + m[2], 'get');
    if (!tj.ok || !tj.json) return 'is for a job Simpro could not show (' + tj.code + ')';
    if (SIMPRO_JOBS_EDITABLE_STAGES.indexOf(tj.json.Stage) === -1) return 'is for a job that is ' + String(tj.json.Stage) + ', so its technicians can no longer be changed here';
    if (!Object.prototype.hasOwnProperty.call(tj.json, 'Technicians')) return 'is for a job whose technicians Simpro does not show, so it cannot be checked that nobody is taken off';
    // Anything Simpro shows that can't be read as a list of staff ids is a reason to stop, not to carry on with fewer people to keep.
    const rawTech = tj.json.Technicians;
    if (!Array.isArray(rawTech)) return 'is for a job whose technicians Simpro shows in a form that cannot be checked, so it cannot be checked that nobody is taken off';
    const have = simproJobsTechnicianIds_(rawTech);
    if (have.length !== rawTech.length) return 'is for a job whose technicians Simpro shows in a form that cannot be checked, so it cannot be checked that nobody is taken off';
    const wanted = body.Technicians;
    const missing = have.filter(function (id) { return wanted.indexOf(id) === -1; });
    if (missing.length) return 'would take ' + (missing.length === 1 ? 'a technician' : missing.length + ' technicians') + ' off the job: technicians can only be added here';
    if (wanted.length <= have.length) return 'adds no one to the job';
    return '';
  }
  // Changing a job's description or title (the Name): on a job that is not yet invoiced or archived, and a description only ever by adding
  // to the end of what is there (the page appends; it never replaces). The relay reads the job itself, so a call made from a browser
  // console can't rewrite a description.
  if (method === 'patch' && (m = path.match(/^\/companies\/(\d+)\/jobs\/(\d+)$/)) && body && typeof body === 'object' && ('Description' in body || 'Name' in body)) {
    const dj = simproFetch('/companies/' + m[1] + '/jobs/' + m[2], 'get');
    if (!dj.ok || !dj.json) return 'is for a job Simpro could not show (' + dj.code + ')';
    if (SIMPRO_JOBS_EDITABLE_STAGES.indexOf(dj.json.Stage) === -1) return 'is for a job that is ' + String(dj.json.Stage) + ', so its description or title can no longer be changed here';
    if ('Description' in body) {
      const current = String(dj.json.Description || '');
      // A description that already ends in an unfinished tag (text pasted into Simpro) would swallow the start of what is added and could
      // turn it into a live tag: nothing is added to it here.
      if (current.lastIndexOf('<') > current.lastIndexOf('>')) return 'is for a description that ends in the middle of a tag, so nothing can be added to it here';
      const next = String(body.Description);
      if (next.length <= current.length || next.indexOf(current) !== 0) return 'changes the description other than by adding to the end of it';
      if (!simproJobsPlainHtml_(next.slice(current.length))) return 'adds markup other than paragraphs and line breaks to the description';
    }
    return '';
  }

  m = path.match(/^\/companies\/(\d+)\/jobs\/(\d+)\/(?:sections\/(?:\d+\/costCenters\/)?|customFields\/(\d+))$/);
  if (!m || (method !== 'post' && method !== 'patch')) return '';
  const company = m[1], jobId = m[2], fieldId = m[3];

  if (fieldId) {                                  // only Job Type, Charge category and Priority, on a job that is not yet invoiced or archived
    const fkey = 'simproJobsField_' + company + '_' + fieldId;
    if (simproJobsCacheGet_(fkey) !== 'ok') {
      const f = simproFetch('/companies/' + company + '/setup/customFields/projects/' + fieldId, 'get');
      if (!f.ok || !f.json || !SIMPRO_JOBS_FIELD_NAMES.test(String(f.json.Name || '').trim())) return 'sets a custom field other than Job Type, Charge Category or Priority';
      simproJobsCachePut_(fkey, 'ok', 21600);
    }
    const okey = 'simproJobsOpen_' + company + '_' + jobId;
    if (simproJobsCacheGet_(okey) !== 'ok') {
      const oj = simproFetch('/companies/' + company + '/jobs/' + jobId, 'get');
      if (!oj.ok || !oj.json) return 'is for a job Simpro could not show (' + oj.code + ')';
      if (SIMPRO_JOBS_EDITABLE_STAGES.indexOf(oj.json.Stage) === -1) return 'is for a job that is ' + String(oj.json.Stage) + ', so its custom fields can no longer be changed here';
      simproJobsCachePut_(okey, 'ok', 60);
    }
    return '';
  }
  const jkey = 'simproJobsNew_' + company + '_' + jobId;
  if (simproJobsCacheGet_(jkey) !== 'ok') {       // only a job that has just been made
    const j = simproFetch('/companies/' + company + '/jobs/' + jobId, 'get');
    if (!j.ok || !j.json) return 'is for a job Simpro could not show (' + j.code + ')';
    if (j.json.Stage !== 'Pending') return 'is for a job that is no longer Pending, so this tool will not add to it';
    const touched = Date.parse(String(j.json.DateModified || ''));
    if (!isFinite(touched) || Date.now() - touched > SIMPRO_JOBS_NEW_JOB_HOURS * 3600 * 1000) return 'is for a job that was not made or changed in the last ' + SIMPRO_JOBS_NEW_JOB_HOURS + ' hours, so this tool will not add to it';
    simproJobsCachePut_(jkey, 'ok', 60);
  }
  return '';
}

// What a job PATCH may carry. Returns '' when fine, else why not. The fields are
// already limited to Stage/Status/Notes; this limits their values, so a call made
// from a browser console can't set anything the tools themselves wouldn't.
function simproSyncJobPatchError_(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'has no fields to update';
  const keys = Object.keys(body);
  if (!keys.length) return 'has no fields to update';
  if (keys.some(function (k) { return SIMPRO_SYNC_JOB_PATCH_FIELDS.indexOf(k) === -1; })) return 'updates a field that is not allowed';
  if ('Stage' in body && SIMPRO_SYNC_STAGES.indexOf(body.Stage) === -1) return 'sets a stage that is not one of Simpro’s four';
  if ('Status' in body) {
    // SimproSync sends the number, or {ID: n} as a retry; anything else is not a status code.
    const s = body.Status && typeof body.Status === 'object' ? body.Status.ID : body.Status;
    if (typeof s !== 'number' || !isFinite(s) || Math.floor(s) !== s || s < 0) return 'sets a status that is not a status code';
  }
  if ('Notes' in body && (typeof body.Notes !== 'string' || body.Notes.length > SIMPRO_SYNC_MAX_NOTES)) return 'sets notes that are not text or are too long';
  if ('Description' in body && (typeof body.Description !== 'string' || !body.Description.trim() || body.Description.length > SIMPRO_JOBS_MAX_HTML)) return 'sets a description that is not text or is too long';
  if ('Name' in body && !simproJobsTitleOk_(body.Name)) return 'sets a title that is not one line of plain text up to ' + SIMPRO_JOBS_MAX_TITLE + ' characters';
  if ('Technicians' in body) {
    // The Dashboard's "assign a technician": the job's whole list of staff ids, alone in the call (simproJobsScopeError_ then checks it
    // keeps everyone already on the job). A single number is refused: it could be read as "replace the list with this one person".
    if (keys.length !== 1) return 'sets technicians together with other fields: assigning is its own change';
    const t = body.Technicians;
    if (!Array.isArray(t) || !t.length || t.length > SIMPRO_JOBS_MAX_TECHNICIANS) return 'sets technicians to something other than a list of staff ids';
    const seen = {};
    for (var i = 0; i < t.length; i++) {
      if (!simproJobsPositiveInt_(t[i]) || seen[t[i]]) return 'sets technicians to a list that is not made of different staff ids';
      seen[t[i]] = true;
    }
  }
  return '';
}

// Attachments may be saved on the job but never published: Public:true would make a
// file visible outside the company. Both tools send false.
function simproSyncAttachmentPublicOk_(body) {
  return body.Public === undefined || body.Public === false;
}

// One line, in words and with no private content, for the hub activity log: what the
// writes in this call did. Job and site numbers and field names only, never note text,
// file names or customer details. '' when the call only read.
function simproSyncWriteSummary_(requests, results) {
  const groups = [];
  const find = function (text) {
    for (var g = 0; g < groups.length; g++) if (groups[g].text === text) return groups[g];
    const created = { text: text, n: 0, refused: 0 };
    groups.push(created);
    return created;
  };
  for (var i = 0; i < requests.length; i++) {
    const r = requests[i] || {};
    const method = String(r.method || 'get').toLowerCase();
    if (method === 'get') continue;
    const path = String(r.path || '').split('?')[0];
    var m, text;
    if (method === 'patch' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)$/))) {
      const body = r.body || {};
      text = 'changed job ' + m[1] + ': ' + Object.keys(body).map(function (k) { return k === 'Stage' ? 'Stage to ' + body.Stage : k; }).join(', ');
    } else if (method === 'post' && /^\/companies\/\d+\/jobs\/$/.test(path)) {
      const made = results && results[i] && results[i].data && results[i].data.ID;
      text = 'created a Service job' + (made ? ' (job ' + made + ')' : '');
    } else if (method === 'post' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)\/sections\/$/))) {
      text = 'added a section to job ' + m[1];
    } else if (method === 'post' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)\/sections\/\d+\/costCenters\/$/))) {
      text = 'added a cost centre to job ' + m[1];
    } else if (method === 'patch' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)\/customFields\/\d+$/))) {
      text = 'set a custom field on job ' + m[1];
    } else if (method === 'post' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)\/attachments\/files\/$/))) {
      text = 'attached a file to job ' + m[1];
    } else if (method === 'post' && (m = path.match(/^\/companies\/\d+\/jobs\/(\d+)\/sections\/\d+\/costCenters\/\d+\/assets\/$/))) {
      text = 'attached an asset to job ' + m[1];
    } else if (method === 'post' && (m = path.match(/^\/companies\/\d+\/sites\/(\d+)\/assets\/$/))) {
      text = 'added an asset to site ' + m[1];
    } else if (method === 'patch' && (m = path.match(/^\/companies\/\d+\/sites\/(\d+)\/assets\/\d+\/customFields\/\d+$/))) {
      text = 'updated an asset custom field on site ' + m[1];
    } else if (method === 'delete' && (m = path.match(/^\/companies\/\d+\/sites\/(\d+)\/assets\/\d+$/))) {
      text = 'deleted an asset on site ' + m[1];
    } else {
      text = 'made a ' + method.toUpperCase() + ' change';
    }
    const grp = find(text);
    grp.n++;
    const st = results && results[i] ? results[i].status : 0;
    if (!(st >= 200 && st < 300)) grp.refused++;
  }
  if (!groups.length) return '';
  const line = 'Simpro: ' + groups.map(function (g) {
    return g.text + (g.n > 1 ? ' (×' + g.n + ')' : '') + (g.refused ? ' — ' + (g.refused === g.n ? 'refused' : g.refused + ' refused') + ' by Simpro' : '');
  }).join('; ');
  return line.length > 450 ? line.slice(0, 449) + '…' : line;
}

// Adds that line to the hub activity log (Firestore `activity`, same shape as
// shared/activity.js) using the caller's own token, so the firestore.rules for
// that collection decide it exactly as they would for the browser: it can only be
// about themselves, with the server's time. Done here, not left to the pages, so a
// call made straight to this proxy is recorded too. A logging failure never fails
// the Simpro work it describes; it is noted in this script's own log.
function simproSyncAudit_(idToken, who, summary) {
  if (!summary) return;
  try {
    const parent = 'projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents';
    const fields = {
      uid:     { stringValue: String(who.uid) },
      name:    { stringValue: String(who.name || who.email || 'Someone') },
      summary: { stringValue: summary },
      app:     { stringValue: 'simprosync' }
    };
    if (who.email) fields.email = { stringValue: String(who.email) };
    const resp = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + parent + ':commit', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + idToken },
      payload: JSON.stringify({ writes: [{
        update: { name: parent + '/activity/' + Utilities.getUuid().replace(/-/g, ''), fields: fields },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false }
      }] }),
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) Logger.log('simproSync: activity line not written (' + resp.getResponseCode() + ')');
  } catch (err) {
    Logger.log('simproSync: activity line not written — ' + err);
  }
}
const SIMPRO_SYNC_ATTACHMENT_FIELDS = ['Filename', 'Public', 'Base64Data', 'Folder'];
// One attachment per batch, and a ceiling on each. Base64 is ~4/3 of the file,
// so this is roughly a 15 MB PDF — far above a PVT report, far below the point
// where Apps Script's own request limits start failing in confusing ways.
const SIMPRO_SYNC_MAX_BASE64 = 20 * 1024 * 1024;

// Checks a filename is a filename, rather than checking it against a list of
// characters someone thought filenames contain. The first version of this was
// an allowlist of [\w .()-] and it rejected five real PVT reports because their
// device names contain "+" ("HP Monitor Visual + EST"). Punctuation is not the
// risk here — path separators and traversal are, and Simpro can decide for
// itself what it will accept beyond that.
function simproSyncFilenameOk_(name) {
  const n = String(name == null ? '' : name);
  if (!n || n.length > 180) return false;
  if (n.indexOf('/') !== -1 || n.indexOf('\\') !== -1) return false;  // no paths
  if (n.indexOf('..') !== -1) return false;                           // no traversal
  if (n.charAt(0) === '.') return false;                              // no dotfiles
  if (/[\x00-\x1f\x7f]/.test(n)) return false;                        // no control characters
  return /\.[A-Za-z0-9]{1,8}$/.test(n);                               // must end in an extension
}

function simproSyncAllowed_(method, pathWithQuery) {
  const m = String(method || '').toLowerCase();
  const qIdx = String(pathWithQuery || '').indexOf('?');
  const path = qIdx === -1 ? pathWithQuery : pathWithQuery.slice(0, qIdx);
  const query = qIdx === -1 ? '' : pathWithQuery.slice(qIdx + 1);
  return SIMPRO_SYNC_ALLOWLIST.some(function (rule) {
    if (rule[0].indexOf(m) === -1 || !rule[1].test(path)) return false;
    if (rule[3] === true && !query) return false;   // this rule needs a query (see the customer record above)
    return !query || (rule[2] || SIMPRO_QUERY_PLAIN).test(query);
  });
}

function decodeFirebaseIdToken_(idToken) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');
  const json = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[1])).getDataAsString();
  return JSON.parse(json);
}

// Cheap pre-filter only (aud/iss/exp) — the real signature check happens
// when the Firestore request below is made using this same token: Firestore
// itself rejects an invalid, expired, or wrong-project token.
// ── Staff sign-in for the demo tracker ──────────────────────────────────────
//
// The tracker's Realtime Database lives in the chs-equipment Firebase project,
// but people sign in through the staff schedule's project (one Microsoft
// sign-in for every tool). A schedule ID token is not accepted by the
// chs-equipment database, so this proxy bridges them: it checks the schedule
// token, then mints a chs-equipment custom token carrying {staff:true}, which
// the tracker exchanges for an ID token its database will accept.
//
// "Staff" = someone with a real (non-placeholder) record in the schedule's
// users collection. Firestore does the signature check, the same way
// simproSyncVerifyAdmin_ does: the record is read using the caller's own token,
// so a forged or expired token gets a 401 from Firestore rather than a profile.

function verifyStaff_(idToken) {
  const decoded = verifyScheduleIdTokenShape_(idToken);
  const cache = CacheService.getScriptCache();
  const cacheKey = 'staff_' + Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, idToken)
  );
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const url = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() +
    '/databases/(default)/documents/users/' + encodeURIComponent(decoded.uid);
  const resp = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw new Error('Could not verify sign-in (' + resp.getResponseCode() + ')');
  const f = (JSON.parse(resp.getContentText()).fields) || {};
  if (f.pending && f.pending.booleanValue === true) throw new Error('This account has not finished signing in.');

  const staff = {
    uid: decoded.uid,
    email: decoded.email,
    name: (f.displayName && f.displayName.stringValue) || decoded.email,
    admin: !!(f.role && f.role.stringValue === 'admin'),
  };
  const ttl = Math.max(1, Math.min(600, decoded.exp - Math.floor(Date.now() / 1000)));
  cache.put(cacheKey, JSON.stringify(staff), ttl);
  return staff;
}

// Like verifyStaff_, but null instead of throwing — for the soft check in front
// of the tracker's job and push actions.
function tryVerifyStaff_(idToken) {
  if (!idToken) return null;
  try { return verifyStaff_(idToken); } catch (err) { Logger.log('Sign-in check failed: ' + err); return null; }
}

// A Firebase custom token for the chs-equipment project, signed with its
// service account. Claims are what the database rules check.
function mintChsCustomToken_(staff) {
  const key = serviceAccountKey_();
  if (!key) throw new Error('Service account key is not configured');
  if (key.project_id !== 'chs-equipment') throw new Error('Service account is for ' + key.project_id + ', not chs-equipment');
  const b64url = function(obj) { return Utilities.base64EncodeWebSafe(JSON.stringify(obj)).replace(/=+$/, ''); };
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url({
    iss: key.client_email,
    sub: key.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    uid: String(staff.uid).slice(0, 128),
    claims: { staff: true, admin: !!staff.admin, name: String(staff.name || '').slice(0, 100) }
  });
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, key.private_key)).replace(/=+$/, '');
  return unsigned + '.' + sig;
}

function rtdbTokenProxy_(payload) {
  let staff;
  try {
    staff = verifyStaff_(payload.idToken);
  } catch (err) {
    return respond({ success: false, error: 'Not signed in: ' + err.message });
  }
  try {
    return respond({ success: true, customToken: mintChsCustomToken_(staff), name: staff.name, admin: staff.admin });
  } catch (err) {
    Logger.log('rtdbToken: ' + err);
    return respond({ success: false, error: 'Could not issue a database pass: ' + err.message });
  }
}

// The chs-equipment web API key. Not a secret — it is the same public value in
// FIREBASE_CONFIG in index.html, and only identifies the project. Used solely
// by the self-test below to exchange a custom token the way the tracker does.
const CHS_WEB_API_KEY = 'AIzaSyB-A5wIEoqD9SBQPJnc6bs_qjHytZFDaBA';

// Run from the editor. Proves the whole path the tracker will use: mint a
// custom token, exchange it, read the database with the resulting ID token.
function checkCustomTokenMinting() {
  const token = mintChsCustomToken_({ uid: 'proxy-selftest', name: 'Proxy self-test', admin: false });
  const ex = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + CHS_WEB_API_KEY, {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ token: token, returnSecureToken: true }), muteHttpExceptions: true
  });
  const exJson = JSON.parse(ex.getContentText());
  if (!exJson.idToken) {
    Logger.log('NOT READY — exchange failed (' + ex.getResponseCode() + '): ' + ex.getContentText().slice(0, 300) +
      '\nIf it mentions CONFIGURATION_NOT_FOUND or a disabled API: Firebase console → chs-equipment → Authentication → Get started.');
    return;
  }
  const read = UrlFetchApp.fetch(FIREBASE_BASE + '/simproConfig.json?auth=' + encodeURIComponent(exJson.idToken), { muteHttpExceptions: true }).getResponseCode();
  Logger.log(read === 200
    ? 'READY — a staff pass can read the database (200).'
    : 'NOT READY — exchange worked but the database read returned ' + read + '.');
}

function verifyScheduleIdTokenShape_(idToken) {
  const claims = decodeFirebaseIdToken_(idToken);
  const projectId = scheduleFirebaseProjectId_();
  if (claims.aud !== projectId) throw new Error('Token is not for the expected Firebase project');
  if (claims.iss !== FIREBASE_ISSUER_PREFIX + projectId) throw new Error('Token issuer mismatch');
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error('Token expired');
  const uid = claims.user_id || claims.sub;
  if (!uid) throw new Error('Token has no user id');
  // Company accounts only: the second lock behind the tenant-only Microsoft
  // sign-in (firestore.rules isCompanyEmail checks the same).
  if (!/^[^@\s]+@(cass|chsnz)\.co\.nz$/i.test(String(claims.email || ''))) throw new Error('Not a company account');
  // And it must be a Microsoft sign-in: the email/password provider lets anyone
  // register any address, so an address alone proves nothing (firestore.rules
  // viaMicrosoft checks the same).
  if (!claims.firebase || claims.firebase.sign_in_provider !== 'microsoft.com') throw new Error('Not a Microsoft sign-in');
  return { uid: uid, email: claims.email || '', exp: claims.exp };
}

function simproSyncVerifyAdmin_(idToken) {
  const decoded = verifyScheduleIdTokenShape_(idToken);
  const cache = CacheService.getScriptCache();
  const cacheKey = 'simproSyncAdmin_' + Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, idToken)
  );
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const projectId = scheduleFirebaseProjectId_();
  const url = 'https://firestore.googleapis.com/v1/projects/' + projectId +
    '/databases/(default)/documents/users/' + encodeURIComponent(decoded.uid);
  const resp = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + idToken },
    muteHttpExceptions: true
  });
  if (resp.getResponseCode() !== 200) {
    throw new Error('Could not verify sign-in with Firestore (' + resp.getResponseCode() + ')');
  }
  const doc = JSON.parse(resp.getContentText());
  const fields = doc.fields || {};
  const role = fields.role && fields.role.stringValue;
  // Admins always; anyone else needs simproAccess granted on their user record
  // (set from the hub's people admin). Nobody has that flag until it's granted,
  // so this is admin-only until someone deliberately widens it.
  const granted = fields.simproAccess && fields.simproAccess.booleanValue === true;
  if (role !== 'admin' && !granted) {
    throw new Error((decoded.email || decoded.uid) + ' does not have Simpro access');
  }

  const name = fields.displayName && fields.displayName.stringValue;
  const result = { uid: decoded.uid, email: decoded.email, name: name || '', admin: role === 'admin' };
  const ttlSeconds = Math.max(1, Math.min(600, decoded.exp - Math.floor(Date.now() / 1000)));
  cache.put(cacheKey, JSON.stringify(result), ttlSeconds);
  return result;
}

function simproSyncProxy_(payload) {
  var who;
  try {
    who = simproSyncVerifyAdmin_(payload.idToken);
  } catch (err) {
    Logger.log('simproSync: auth rejected — ' + err);
    return respond({ success: false, error: 'Not authorised: ' + err.message });
  }

  const requests = Array.isArray(payload.requests) ? payload.requests.slice(0, 25) : [];
  if (!requests.length) return respond({ success: false, error: 'No requests' });

  const fetchRequests = [];
  for (var i = 0; i < requests.length; i++) {
    const r = requests[i] || {};
    const method = String(r.method || 'get').toLowerCase();
    const path = String(r.path || '');
    if (!simproSyncAllowed_(method, path)) {
      return respond({ success: false, error: 'Request ' + i + ' (' + method.toUpperCase() + ' ' + path + ') is not allowed' });
    }
    // who.admin is absent on a check cached before this flag existed, which
    // denies — harmless, the cache entry expires within 10 minutes.
    if (SIMPRO_SYNC_ADMIN_ONLY.indexOf(method) !== -1 && who.admin !== true) {
      return respond({ success: false, error: 'Request ' + i + ' (' + method.toUpperCase() + ') needs the admin role' });
    }
    if (method === 'patch' && /^\/companies\/\d+\/jobs\/\d+$/.test(path.split('?')[0])) {
      const why = simproSyncJobPatchError_(r.body);
      if (why) return respond({ success: false, error: 'Request ' + i + ' ' + why });
    }
    const jobWriteWhy = simproSyncJobWriteError_(method, path.split('?')[0], r.body, requests.length);
    if (jobWriteWhy) return respond({ success: false, error: 'Request ' + i + ' ' + jobWriteWhy });
    const jobScopeWhy = simproJobsScopeError_(method, path.split('?')[0], who, r.body);
    if (jobScopeWhy) return respond({ success: false, error: 'Request ' + i + ' ' + jobScopeWhy });
    if (method === 'post' && /^\/companies\/\d+\/jobs\/\d+\/attachments\/files\/$/.test(path.split('?')[0])) {   // a GET only lists the job's files
      const body = r.body || {};
      if (Object.keys(body).some(function (k) { return SIMPRO_SYNC_ATTACHMENT_FIELDS.indexOf(k) === -1; })) {
        return respond({ success: false, error: 'Request ' + i + ' sets an attachment field that is not allowed' });
      }
      if (!simproSyncAttachmentPublicOk_(body)) {
        return respond({ success: false, error: 'Request ' + i + ' tries to make an attachment public, which is not allowed' });
      }
      if (!simproSyncFilenameOk_(body.Filename)) {
        return respond({ success: false, error: 'Request ' + i + ' has an unusable attachment filename: ' + String(body.Filename).slice(0, 120) });
      }
      if (String(body.Base64Data || '').length > SIMPRO_SYNC_MAX_BASE64) {
        return respond({ success: false, error: 'Request ' + i + ' attachment is too large' });
      }
      // One at a time: 25 base64 PDFs in a single call would be a very large
      // POST, and a partial failure mid-batch is far harder to report usefully.
      if (requests.length > 1) {
        return respond({ success: false, error: 'Attachments must be sent one request at a time' });
      }
    }
    const opts = { method: method, headers: apiHeaders_(), muteHttpExceptions: true };
    if (r.body !== undefined && method !== 'get') opts.payload = JSON.stringify(simproJobsCreateBody_(method, path.split('?')[0], r.body));
    fetchRequests.push(Object.assign({ url: SIMPRO_BASE_URL + path }, opts));
  }

  Logger.log('simproSync: ' + (who.email || who.uid) + ' — ' +
    requests.map(function (r) { return String(r.method || 'GET').toUpperCase() + ' ' + r.path; }).join(', '));

  const responses = UrlFetchApp.fetchAll(fetchRequests);
  const results = responses.map(function (resp) {
    const text = resp.getContentText();
    var data = text;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}
    return { status: resp.getResponseCode(), data: data };
  });
  // After the work, so the line says what happened. Reads add nothing.
  simproSyncAudit_(payload.idToken, who, simproSyncWriteSummary_(requests, results));
  return respond({ success: true, results: results });
}

// ── Simpro API helper ─────────────────────────────────────────────────────────
function simproFetch(path, method, body) {
  var options = {
    method: method,
    headers: apiHeaders_(),
    muteHttpExceptions: true
  };
  if (method !== 'get') options.payload = JSON.stringify(body);
  const resp = UrlFetchApp.fetch(SIMPRO_BASE_URL + path, options);
  const code = resp.getResponseCode();
  const text = resp.getContentText();
  var json = null;
  try { json = JSON.parse(text); } catch(e) {}
  return { ok: code < 300, code: code, body: text, json: json };
}

// ── Build job description HTML ────────────────────────────────────────────────
function buildDescription(data) {
  const rows = (data.items || []).map(function(i) {
    return '<tr><td>' + x(i.CHSAssetNo) + '</td><td>' + x(i.Description || i.Model) + '</td><td>' + x(i.SerialNo || i.PartNo) + '</td></tr>';
  }).join('');

  return '<h3>CMCHS Demo Equipment Loan Form</h3>' +
    '<p>' +
      '<strong>Customer:</strong> ' + x(data.loanTo) + '<br>' +
      '<strong>Address:</strong> ' + x(data.location) + '<br>' +
      '<strong>Loan Date:</strong> ' + fmtDate(data.startDate) + ' &nbsp; <strong>Loan Ends:</strong> ' + fmtDate(data.endDate) + '<br>' +
      '<strong>Account Manager:</strong> ' + x(data.accountManager) +
      (data.contactNumber ? '<br><strong>Contact:</strong> ' + x(data.contactNumber) : '') +
    '</p>' +
    '<table>' +
      '<tr><th>CHS Asset #</th><th>Description</th><th>Serial/Part #</th></tr>' +
      rows +
    '</table>' +
    (data.notes ? '<p><strong>Notes:</strong><br>' + x(data.notes).replace(/\n/g, '<br>') + '</p>' : '') +
    (data.shippingDetails ? '<p><strong>Shipping Details:</strong><br>' + x(data.shippingDetails).replace(/\n/g, '<br>') + '</p>' : '');
}

// ── Response helper ───────────────────────────────────────────────────────────
function respond(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function x(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function fmtDate(d) {
  if (!d) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    var p = d.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  return d;
}

function today() {
  return Utilities.formatDate(new Date(), 'Pacific/Auckland', 'yyyy-MM-dd');
}

// ── The demo tracker's data in Firestore (step 5B's cutover) ─────────────────
// settings/equipmentCutover in the hub's Firestore says where the tracker's
// data is ({ source: 'rtdb' | 'firestore' }), the same switch the tracker
// follows (apps/equipment/src/db.js). Until it says 'firestore', nothing here
// changes. After, fetchFirebaseJson / putFirebaseJson / writeJobIdToFirebase
// answer the same paths from the hub's Firestore (the shapes are
// apps/equipment/src/fs-shape.js's): equipment, the bookings, a loan's form
// and Simpro settings are read there; a job number is written to the loan's
// document; the "already sent" records go in equipmentReminders. The team is
// the hub's users with a trackerRole (trackerTeam_), whichever side the switch
// is on. Writing to Firestore needs this script's service account
// given write access in the staff schedule's project (Cloud Datastore User).

let trackerSource_ = null; // once per run
function trackerOnFirestore_() {
  if (trackerSource_ === null) {
    trackerSource_ = 'rtdb';
    try {
      const d = fsGetDoc_('settings/equipmentCutover');
      if (d && d.source === 'firestore') trackerSource_ = 'firestore';
    } catch (err) { Logger.log('Cutover switch not read (' + err.message + '): using the old database.'); }
  }
  return trackerSource_ === 'firestore';
}

function fsBase_() { return 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/'; }
function fsAuth_() {
  const token = hubAccessToken_();
  if (!token) throw new Error('no service account token');
  return { Authorization: 'Bearer ' + token };
}
// A document path's parts, each encoded (a loan key can hold '%', '|' and spaces).
function fsPath_(p) { return p.split('/').map(encodeURIComponent).join('/'); }

// Arrays inside arrays are kept as { _a: [...] } (Firestore can't nest them).
function fsUnpack_(v) {
  if (Array.isArray(v)) return v.map(function(x) { return (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && Array.isArray(x._a)) ? fsUnpack_(x._a) : fsUnpack_(x); });
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach(function(k) { o[k] = fsUnpack_(v[k]); }); return o; }
  return v;
}
// A plain value as a Firestore REST value.
function fsValue_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue_) } };
  const fields = {};
  Object.keys(v).forEach(function(k) { fields[k] = fsValue_(v[k]); });
  return { mapValue: { fields: fields } };
}

/** One document's fields as plain values, or null if it isn't there. */
function fsGetDoc_(path) {
  const resp = UrlFetchApp.fetch(fsBase_() + fsPath_(path), { headers: fsAuth_(), muteHttpExceptions: true });
  if (resp.getResponseCode() === 404) return null;
  if (resp.getResponseCode() !== 200) throw new Error('Firestore read refused (' + resp.getResponseCode() + ') for ' + path.split('/')[0]);
  return fsUnpack_(fsFields_(JSON.parse(resp.getContentText()).fields));
}
/** Every document in a collection: [{ id, ...fields }]. */
function fsList_(collection, fields) {
  const mask = (fields || []).map(function(f) { return '&mask.fieldPaths=' + encodeURIComponent(f); }).join('');
  const out = [];
  let pageToken = '';
  do {
    const resp = UrlFetchApp.fetch(fsBase_() + collection + '?pageSize=300' + mask + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''),
      { headers: fsAuth_(), muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) throw new Error('Firestore read refused (' + resp.getResponseCode() + ') for ' + collection);
    const json = JSON.parse(resp.getContentText());
    (json.documents || []).forEach(function(d) { const o = fsUnpack_(fsFields_(d.fields)); o.__id = d.name.split('/').pop(); /* names come back as stored, not encoded */ out.push(o); });
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return out;
}
/** Some fields of a document set (a.b for one inside a map); with mustExist, only if it's there already. */
function fsPatch_(path, values, mustExist) {
  const fields = {}, masks = [];
  Object.keys(values).forEach(function(k) {
    masks.push('updateMask.fieldPaths=' + encodeURIComponent(k));
    const parts = k.split('.');
    let o = fields;
    for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = o[parts[i]] || { mapValue: { fields: {} } }; o = o[parts[i]].mapValue.fields; }
    o[parts[parts.length - 1]] = fsValue_(values[k]);
  });
  const resp = UrlFetchApp.fetch(fsBase_() + fsPath_(path) + '?' + masks.join('&') + (mustExist ? '&currentDocument.exists=true' : ''), {
    method: 'patch', contentType: 'application/json', headers: fsAuth_(), muteHttpExceptions: true,
    payload: JSON.stringify({ fields: fields })
  });
  if (resp.getResponseCode() >= 300) throw new Error('Firestore write refused (' + resp.getResponseCode() + ') for ' + path.split('/')[0]);
}

/** Removes one document (nothing happens if it is already gone). */
function fsDelete_(path) {
  const resp = UrlFetchApp.fetch(fsBase_() + fsPath_(path), { method: 'delete', headers: fsAuth_(), muteHttpExceptions: true });
  if (resp.getResponseCode() >= 300 && resp.getResponseCode() !== 404) throw new Error('Firestore delete refused (' + resp.getResponseCode() + ') for ' + path.split('/')[0]);
}

// Which Firestore place an old database path is (pure: apps/equipment/tests checks it).
//   { kind: 'equipment' | 'bookings' | 'form' | 'jobId' | 'simproConfig' | 'tiles' | 'marker' | 'old', key, mark }
function trackerFsPlace_(path) {
  const parts = String(path).replace(/^\//, '').replace(/\.json$/, '').split('/').map(decodeURIComponent);
  const top = parts[0];
  if (top === 'data' && parts[1] === 'equipment') return { kind: 'equipment' };
  if (top === 'upcomingLoans' && parts.length === 1) return { kind: 'bookings' };
  if (top === 'loanDocs' && parts.length === 2) return { kind: 'form', key: parts[1] };
  if (top === 'loanDocs' && parts.length === 3 && parts[2] === 'simproJobId') return { kind: 'jobId', key: parts[1] };
  if (top === 'simproConfig') return { kind: 'simproConfig' };
  if (top === 'tileLocations' && parts.length === 1) return { kind: 'tiles' };
  if (['demoReminders', 'stuckLoanReminders', 'returnDueSoonReminders', 'tileArrivalNotices'].indexOf(top) >= 0 && parts.length === 2) return { kind: 'marker', mark: top, key: parts[1] };
  return { kind: 'old' };
}
// A reminder record's document id: which reminder, and its key (encoded: a key can hold '/').
function trackerMarkerId_(mark, key) { return mark + '__' + encodeURIComponent(key); }

/** An old database path, read from Firestore. { handled: false } for one that stays in the old database. */
function trackerFsRead_(path) {
  const p = trackerFsPlace_(path);
  if (p.kind === 'equipment') {
    return { handled: true, value: fsList_('equipment').sort(function(a, b) { return (a._pos || 0) - (b._pos || 0); })
      .map(function(e) { delete e._pos; delete e.__id; return e; }) };
  }
  if (p.kind === 'bookings') {
    const out = {};
    fsList_('loans', ['booking']).forEach(function(l) { if (l.booking && l.booking.id) out[l.booking.id] = l.booking; });
    return { handled: true, value: out };
  }
  if (p.kind === 'form') { const l = fsGetDoc_('loans/' + p.key); return { handled: true, value: l && l.form ? l.form : null }; }
  if (p.kind === 'jobId') { const l = fsGetDoc_('loans/' + p.key); return { handled: true, value: l && l.form ? (l.form.simproJobId == null ? null : l.form.simproJobId) : null }; }
  if (p.kind === 'simproConfig') { const s = fsGetDoc_('settings/equipment'); return { handled: true, value: s ? (s.simproConfig || {}) : null }; }
  if (p.kind === 'tiles') { const out = {}; fsList_('tileLocations').forEach(function(t) { const id = t.__id; delete t.__id; out[id] = t; }); return { handled: true, value: out }; }
  if (p.kind === 'marker') { return { handled: true, value: fsGetDoc_('equipmentReminders/' + trackerMarkerId_(p.mark, p.key)) }; }
  return { handled: false };
}

/** An old database path, written to Firestore. False for one that stays in the old database. */
function trackerFsWrite_(path, value) {
  const p = trackerFsPlace_(path);
  if (p.kind === 'jobId') { fsPatch_('loans/' + p.key, { 'form.simproJobId': value, simproJobId: value }, true); return true; }
  if (p.kind === 'marker') { fsPatch_('equipmentReminders/' + trackerMarkerId_(p.mark, p.key), value || {}, false); return true; }
  if (p.kind !== 'old') throw new Error('The proxy doesn\'t write ' + p.kind + ' to the tracker\'s Firestore data');
  return false;
}

// ── Background jobs page ─────────────────────────────────────────────────────
// Settings → Background jobs (internal.chsnz.co.nz/settings/jobs) shows how each
// timed job last went. Each writes one document, jobRuns/{id}, when it finishes
// (the list is shared/jobs.js in the hub repo). Counts and plain words only,
// never names or emails. Never throws: a job that worked must not fail because
// this could not be written.
function jobStatusToken_() { return hubAccessToken_(); }

function cleanJobMessage_(message) {
  return String(message === undefined || message === null ? '' : message)
    .replace(/[^\s@]+@[^\s@]+/g, '…')
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}

function reportJob_(id, ok, message) {
  try {
    const token = jobStatusToken_();
    if (!token) return;
    const url = 'https://firestore.googleapis.com/v1/projects/' + scheduleFirebaseProjectId_() + '/databases/(default)/documents/jobRuns/' + encodeURIComponent(id);
    const headers = { Authorization: 'Bearer ' + token };
    const now = String(Date.now());
    const text = cleanJobMessage_(message);
    const fields = { id: { stringValue: id }, lastRunMs: { integerValue: now }, lastOk: { booleanValue: !!ok }, lastMessage: { stringValue: text } };
    if (ok) {
      fields.lastSuccessMs = { integerValue: now };
      fields.failuresInARow = { integerValue: '0' };
    } else {
      let streak = 0;
      const r = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
      if (r.getResponseCode() === 200) streak = Number((((JSON.parse(r.getContentText()).fields || {}).failuresInARow) || {}).integerValue || 0);
      fields.lastFailureMs = { integerValue: now };
      fields.lastFailureMessage = { stringValue: text };
      fields.failuresInARow = { integerValue: String(streak + 1) };
    }
    const mask = Object.keys(fields).map(function(k) { return 'updateMask.fieldPaths=' + k; }).join('&');
    UrlFetchApp.fetch(url + '?' + mask, { method: 'patch', contentType: 'application/json', headers: headers, payload: JSON.stringify({ fields: fields }), muteHttpExceptions: true });
  } catch (err) {
    Logger.log('Could not report the job run: ' + err);
  }
}

// Runs a timed job and reports how it went to the jobs page: an exception is a failure
// (and is rethrown, so Apps Script's own failure email still goes out).
function trackJob_(id, fn) {
  try {
    fn();
  } catch (err) {
    reportJob_(id, false, (err && err.message) || err);
    throw err;
  }
  reportJob_(id, true, 'Ran');
}

// ── Simpro jobs left a month: the morning alert ──────────────────────────────────────────────────────────────────────────────
// Every morning (installSimproJobAlertTrigger, once, from the editor) this reads every Pending and In progress job and writes down, for the
// Dashboard (apps/simprojobs) and for itself, the day it first saw each job in its stage (Firestore `simproJobWatch`, one document per job).
// Simpro doesn't say when a job entered its stage, so a job not seen before is judged by what Simpro does give: a Pending job from the day it
// was made, an In progress job from the day it was last changed (never later than it entered In progress, so that can only be late, never
// early). A job seen in a different stage than last time has moved on, and counts from today.
// A job that has been in its stage SIMPRO_ALERT_DAYS or more is told to people ONCE, as one push with counts only (no customer, site or
// job text): a push per job would bury the first run, when every old job qualifies at once. The first run therefore sends one message
// about the whole backlog, and after that only what newly crosses the line. People are the hub's users who may use Simpro (admins and
// simproAccess) and haven't switched it off (Settings → Your notifications, `notifications.simproJobs`). Weekends are skipped, not lost:
// the job stays unalerted and goes on Monday. Keep the number of days equal to STALE_DAYS in apps/simprojobs/src/dashboard.js.
const SIMPRO_ALERT_DAYS = 30;
const SIMPRO_ALERT_STAGES = ['Pending', 'Progress'];
const SIMPRO_ALERT_PAGE = 250;
const SIMPRO_ALERT_PAGES = 10;                    // 2,500 jobs a stage: far above the real number; more than that and nothing is removed
const SIMPRO_ALERT_URL = 'https://internal.chsnz.co.nz/simprojobs/#/dashboard?show=stale';

function installSimproJobAlertTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendSimproJobAlerts') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendSimproJobAlerts').timeBased().everyDays(1).atHour(8).inTimezone('Pacific/Auckland').create();
  Logger.log('Daily Simpro job alert trigger installed (8am NZ time).');
}

// Simpro's date or date-and-time text as milliseconds, or null.
function simproJobWhen_(s) {
  if (!s) return null;
  const t = Date.parse(String(s));
  return isFinite(t) ? t : null;
}

// What to write and what to tell people, from the open jobs [{ id, stage, issued, modified }] (milliseconds), what is already written
// (watch: { '<company>-<id>': { stage, since, alertedAt } }) and the time. Pure, so it is tested outside Apps Script
// (apps/simprojobs/tests/relay-alerts.test.mjs). Returns { writes: [{ key, id, stage, since }], dueKeys, due: { Pending, Progress },
// deletes: [keys no longer open] }. `complete` false (the list was cut short) means nothing is deleted.
function simproJobAlertPlan_(company, jobs, watch, nowMs, complete) {
  const DAY = 86400000;
  const writes = [], dueKeys = [], seen = {};
  const due = { Pending: 0, Progress: 0 };
  jobs.forEach(function(j) {
    if (SIMPRO_ALERT_STAGES.indexOf(j.stage) === -1 || !j.id) return;
    const key = company + '-' + j.id;
    seen[key] = true;
    const w = watch[key];
    const same = !!w && w.stage === j.stage && isFinite(w.since);
    let since;
    if (same) since = w.since;
    else if (w) since = nowMs;
    else if (j.stage === 'Pending') since = j.issued != null ? j.issued : nowMs;
    else since = j.modified != null ? j.modified : (j.issued != null ? j.issued : nowMs);
    const days = Math.floor((nowMs - since) / DAY);
    const isDue = days >= SIMPRO_ALERT_DAYS && !(same && w.alertedAt);
    if (isDue) { dueKeys.push(key); due[j.stage]++; }
    if (!same) writes.push({ key: key, id: j.id, stage: j.stage, since: since });
  });
  let deletes = complete ? Object.keys(watch).filter(function(k) { return !seen[k] && k.indexOf(company + '-') === 0; }) : [];
  // Simpro answering 200 with an empty or much shorter list (an outage, a changed filter) must not wipe the records: that would restart every
  // In progress job's clock and send the whole backlog again. Real closures are a few at a time.
  if (deletes.length > 20 && deletes.length * 2 > Object.keys(watch).length) deletes = [];
  return { writes: writes, dueKeys: dueKeys, due: due, deletes: deletes };
}

// The push's words, counts only: "3 Pending jobs and 2 In progress jobs have been there over a month."
function simproJobAlertMessage_(due) {
  const part = function(n, label) { return n + ' ' + label + (n === 1 ? ' job' : ' jobs'); };
  const bits = [];
  if (due.Pending) bits.push(part(due.Pending, 'Pending'));
  if (due.Progress) bits.push(part(due.Progress, 'In progress'));
  if (!bits.length) return null;
  const total = due.Pending + due.Progress;
  return { title: 'Simpro jobs need chasing', body: bits.join(' and ') + (total === 1 ? ' has' : ' have') + ' been there for over a month.' };
}

function sendSimproJobAlerts() { trackJob_('simpro-job-alerts', simproJobAlertRun_); }

function simproJobAlertRun_() {
  const company = SIMPRO_COMPANY;
  const nowMs = Date.now();
  // 1. Every open job. A refused read throws (the run is reported as failed and Google's own failure email goes out).
  const jobs = [];
  let complete = true;
  SIMPRO_ALERT_STAGES.forEach(function(stage) {
    for (var page = 1; page <= SIMPRO_ALERT_PAGES; page++) {
      const r = simproFetch('/companies/' + company + '/jobs/?columns=ID,Stage,DateIssued,DateModified&pageSize=' + SIMPRO_ALERT_PAGE + '&Stage=' + stage + (page > 1 ? '&page=' + page : ''), 'get');
      if (!r.ok || !Array.isArray(r.json)) throw new Error('Simpro refused the ' + stage + ' job list (' + r.code + ')');
      r.json.forEach(function(j) { if (j && j.ID) jobs.push({ id: j.ID, stage: j.Stage || stage, issued: simproJobWhen_(j.DateIssued), modified: simproJobWhen_(j.DateModified) }); });
      if (r.json.length < SIMPRO_ALERT_PAGE) return;
      if (page === SIMPRO_ALERT_PAGES) complete = false;
    }
  });
  // 2. What was written last time, and what to change.
  const watch = {};
  fsList_('simproJobWatch').forEach(function(d) { watch[d.__id] = d; });
  const plan = simproJobAlertPlan_(company, jobs, watch, nowMs, complete);
  plan.writes.forEach(function(w) { fsPatch_('simproJobWatch/' + w.key, { companyId: company, jobId: w.id, stage: w.stage, since: w.since, alertedAt: null }); /* a new stage starts unalerted */ });
  plan.deletes.forEach(function(k) { fsDelete_('simproJobWatch/' + k); });
  // 3. Tell people once about what has newly been there a month: not at the weekend (it waits for Monday), and only marked as told once a
  // phone really got it, so a day with nobody to tell is tried again tomorrow.
  const message = simproJobAlertMessage_(plan.due);
  const weekend = Number(Utilities.formatDate(new Date(), 'Pacific/Auckland', 'u')) >= 6;
  let reached = 0, tried = 0;
  if (message && !weekend) {
    loadHubUsers_().forEach(function(u) {
      if (!u.simpro || u.simproJobsOff) return;
      tried++;
      if (sendHubPush_(u.tokens, message.title, message.body, SIMPRO_ALERT_URL).some(function(x) { return x.ok; })) reached++;
    });
    if (reached) plan.dueKeys.forEach(function(k) { fsPatch_('simproJobWatch/' + k, { alertedAt: nowMs }); });
  }
  Logger.log('simproJobAlerts: ' + jobs.length + ' open job(s); ' + plan.writes.length + ' newly seen or moved; ' + plan.dueKeys.length + ' over ' + SIMPRO_ALERT_DAYS +
    ' days and not yet told' + (weekend && message ? ' (weekend: waits for Monday)' : '') + '; ' + reached + ' of ' + tried + ' people reached' + (plan.deletes.length ? '; ' + plan.deletes.length + ' no longer open' : '') + '.');
}
