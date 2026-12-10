/**
 * CMCHS Hub — Website enquiries
 * =====================================================
 * The contact form on the public website (chsnz.co.nz) posts here instead of
 * sending an email. Each enquiry is saved to the hub's Firestore as
 * `webEnquiries/{id}` (its attachments in `files/{n}/parts/{k}`, base64, the way
 * Asks keeps files), and the Sales and Management teams and the admins get a
 * push that opens the Enquiries tab. If ENQUIRY_EMAIL_TO is set, the team is also
 * emailed the details (no attachments; they stay in the hub), sent by Google's own
 * mail from the account that owns this script, with Reply-To set to the customer.
 *
 * A SEPARATE Apps Script project from ../proxy on purpose, like ../news-inbox:
 * this one is a PUBLIC web app (anyone on the internet can post to it, no
 * sign-in), so it must never hold the Simpro key or any of the proxy's
 * actions. It can do exactly three things: create an enquiry, push the team,
 * and add one to a page-view or click counter (below).
 *
 * WEBSITE STATISTICS. The website's own small tracker posts { t: 'hit', ... } here for a
 * page view or a click (phone, "Ask about"). Nothing is kept per visitor: each hit adds one to
 * a few counters, `webStats/{day}_{dim}_{key}` = { day, dim, key, n }, which the hub's
 * Enquiries > Website stats view reads. No IP address is seen (Apps Script isn't given it) and
 * no name or email is involved; the browser's random ID never leaves the browser, it only tells
 * the tracker whether to send "new visitor today" and "returning". Counting is capped per hour
 * and limited to our own site's host names (STATS_HOSTS), so it can't be used as a free counter.
 *
 * What it accepts is limited here, not in the browser, because anyone can post
 * to it: a text/plain JSON body (so the browser sends no pre-flight), the form's
 * own fields at their own lengths, up to 5 attachments of the form's file types
 * (5 MB each, 10 MB together), a honeypot field, a "filled in faster than a person
 * can" check, a limit on web links, the same message twice in ten minutes counted once, and
 * a ceiling on how many it takes an hour (cleanEnquiry_, duplicate_, rateLimited_). Over that,
 * it says to call. Submissions it throws away are counted (not kept) as the hub's
 * "Spam blocked" click count.
 *
 * WHEN SOMETHING BREAKS. If an enquiry can't be saved, the team is emailed the enquiry itself
 * (so nothing is lost) and told to look at the script; if the push or the email fails, the
 * alert addresses and the admins' phones hear (problem_, at most once an hour for each kind).
 * dailyCheck (installChecks, about 7am NZ time) also checks the key still works, the hub
 * database can be read, the day's mail allowance isn't nearly used up, and that no enquiry has
 * been waiting over a working day (the automatic reply promises one); only a problem sends
 * anything, except a short "all well" email on Mondays so a silent check can be told from a
 * dead one. It also reports to Settings > Background jobs (jobRuns).
 *
 * SETUP (once; the full walk-through is backend/README.md "Website enquiries"):
 *   Script Properties (Project settings → Script properties):
 *     FIREBASE_SERVICE_ACCOUNT_KEY   the same JSON key as the proxy's FCM_SERVICE_ACCOUNT_KEY
 *     FIREBASE_SCHEDULE_PROJECT_ID   optional; defaults to cmchsstaffschedule
 *     ENQUIRY_EMAIL_TO               optional; who is emailed each enquiry, addresses separated by commas
 *     AUTO_REPLY                     optional; the customer gets an automatic "we have your message" email
 *                                    unless this is "off"
 *     AUTO_REPLY_REPLY_TO            optional; where a customer's reply to that email goes (defaults to the
 *                                    first ENQUIRY_EMAIL_TO address)
 *     SERVICE_EMAIL_TO               optional; extra addresses emailed the "Service request" enquiries
 *                                    (the Engineers team also sees those in the hub and hears the push)
 *     ENQUIRY_ALERT_TO               optional; who is told when something breaks (defaults to ENQUIRY_EMAIL_TO)
 *   Then run installChecks() once, and approve the new permission.
 *   Deploy → New deployment → Web app: Execute as Me, Who has access: Anyone.
 *   Put the /exec address in FORM_ENDPOINT in the website's tools/build.mjs.
 *
 * Code changes: `npx clasp push --force` does NOT make them live. Deploy a new
 * version to the SAME deployment (`npx clasp deploy -i <deploymentId>`) and check
 * the /exec address, exactly as for the proxy (backend/README.md).
 *
 * Logs give counts only, never names, addresses or messages.
 */

const SCHEDULE_PROJECT_ID_DEFAULT = 'cmchsstaffschedule';
const HUB_URL = 'https://internal.chsnz.co.nz/#/enquiries';
// Who is told, and who may read them (rules/firestore.rules isEnquiryTeam must match).
const ENQUIRY_TEAMS = ['Sales', 'Management'];
// "Service request" enquiries are also seen, and pushed, to these teams (the Sales and Management teams still see everything).
const SERVICE_TOPIC = 'Service request';
const SERVICE_TEAMS = ['Engineers'];

// The form's "What is your enquiry about?" choices (js/site.js on the website, apps/hub/src/enquiries.js).
const TOPICS = ['Sales enquiry', 'Product enquiry', 'Demonstration', 'Education booking', 'Service request', 'Something else'];
const LIMITS = { name: 120, organisation: 160, email: 200, phone: 60, message: 5000, product: 200, page: 200 };
const MAX_FILES = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const PART_CHARS = 700000; // one Firestore document each (1 MiB at most)
const FILE_NAME = /\.(pdf|docx?|xlsx?|txt|png|jpe?g)$/i;
// At most this many enquiries in an hour in all, and from one email address.
const MAX_PER_HOUR = 40;
const MAX_PER_EMAIL_HOUR = 5;
// The customer's automatic reply is skipped when fewer emails than this are left today (the team's email comes first).
const AUTO_REPLY_KEEP_QUOTA = 20;
// Spam: a form filled in and sent in under this many seconds is a program, not a person; more than this many web links
// in a message is refused; the same message from the same address within this many minutes is counted once; at most this
// many thrown-away submissions are counted an hour.
const MIN_FORM_SECONDS = 3;
const MAX_LINKS = 3;
const DUPLICATE_MINUTES = 10;
const MAX_SPAM_COUNTS_PER_HOUR = 200;
// The daily check: an enquiry nobody has taken for this long is a problem (the automatic reply promises one working day;
// a Monday allows the weekend too); fewer emails than this left in the day's allowance is a problem; this many days
// with no enquiry at all is mentioned in Monday's email.
const UNPICKED_HOURS = 24;
const MAIL_QUOTA_LOW = 30;
const QUIET_DAYS = 14;
// Website statistics: only hits from our own site's host names count, at most this many an hour in all
// (over that, hits are dropped: the counts go a little low, and nothing else is affected).
const STATS_HOSTS = ['chsnz.co.nz', 'www.chsnz.co.nz', 'cmchsgit.github.io'];
const MAX_HITS_PER_HOUR = 1200; // a page view can send two: the view, and how long the page was on screen
const MAX_SECONDS = 300; // time on a page counts up to 5 minutes, so a tab left open doesn't skew the averages
const DEVICES = ['mobile', 'tablet', 'desktop'];
const MAX_JOURNEY = 15; // pages kept with an enquiry: the ones viewed in that visit

// ── Pure helpers (also checked by apps/hub/tests/web-enquiries.test.mjs) ──

function clip_(v, max) {
  // Control characters out (keep new lines and tabs), then trimmed and cut.
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

// Bytes in a base64 string.
// How many web addresses (http://, https://, www.) a text has.
function linkCount_(text) {
  return (String(text || '').match(/https?:\/\/|www\./gi) || []).length;
}

function base64Bytes_(b64) {
  const pad = b64.slice(-2) === '==' ? 2 : b64.slice(-1) === '=' ? 1 : 0;
  return Math.floor(b64.length * 3 / 4) - pad;
}

/**
 * The posted body, checked and cleaned. { ok: true, data, files, spam } or
 * { ok: false, error }. `spam` means the honeypot was filled: the caller
 * pretends all is well and saves nothing.
 */
function cleanEnquiry_(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: 'Bad request' };
  if (clip_(p.website, 50)) return { ok: true, spam: true, reason: 'honeypot' };
  // How long the form was open before it was sent (the website says). A person can't read, type and send in a few
  // seconds; but a very quick person must not lose their message, so this is an error they can act on, not a silent drop.
  // Left out (an older page, a program posting straight here) it isn't checked.
  const took = Number(p.took);
  if (p.took !== undefined && p.took !== '' && isFinite(took) && took >= 0 && took < MIN_FORM_SECONDS) {
    return { ok: false, error: 'Please check your message and send it again.' };
  }
  const data = {
    name: clip_(p.name, LIMITS.name),
    organisation: clip_(p.organisation, LIMITS.organisation),
    email: clip_(p.email, LIMITS.email).toLowerCase(),
    phone: clip_(p.phone, LIMITS.phone),
    topic: clip_(p.topic, 40),
    message: clip_(p.message, LIMITS.message),
    product: clip_(p.product, LIMITS.product),
    page: clip_(p.page, LIMITS.page),
    journey: cleanJourney_(p.journey),
  };
  // A web address in the name or organisation is what spam looks like; in the message, a few are fine.
  if (linkCount_(data.name) || linkCount_(data.organisation)) return { ok: true, spam: true, reason: 'link in a name' };
  if (linkCount_(data.message) > MAX_LINKS) return { ok: false, error: 'Please leave out the web links, or send no more than ' + MAX_LINKS + ', and try again.' };
  if (!data.name) return { ok: false, error: 'Please enter your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return { ok: false, error: 'Please enter a valid email address.' };
  if (TOPICS.indexOf(data.topic) < 0) return { ok: false, error: 'Please choose what your enquiry is about.' };
  const given = Array.isArray(p.files) ? p.files : [];
  if (given.length > MAX_FILES) return { ok: false, error: 'Please attach no more than ' + MAX_FILES + ' files.' };
  const files = [];
  let total = 0;
  for (let i = 0; i < given.length; i++) {
    const f = given[i] || {};
    const name = clip_(f.name, 200);
    const b64 = String(f.data || '');
    if (!FILE_NAME.test(name)) return { ok: false, error: (name || 'A file') + ' is not a supported file type.' };
    if (!b64 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(b64)) return { ok: false, error: name + ' could not be read.' };
    const bytes = base64Bytes_(b64);
    if (bytes > MAX_FILE_BYTES) return { ok: false, error: name + ' is over 5 MB.' };
    total += bytes;
    if (total > MAX_TOTAL_BYTES) return { ok: false, error: 'The attachments are over 10 MB in total.' };
    const parts = [];
    for (let at = 0; at < b64.length; at += PART_CHARS) parts.push(b64.slice(at, at + PART_CHARS));
    files.push({ name: name, type: clip_(f.type, 120), bytes: bytes, parts: parts });
  }
  return { ok: true, data: data, files: files };
}

/**
 * A page address as the statistics and the journey keep it: no query or hash, lower case, plain
 * characters only, at most 100 long. '' if it isn't one.
 */
function cleanPath_(v) {
  const p = String(v == null ? '' : v).split('#')[0].split('?')[0].toLowerCase().trim();
  if (p.charAt(0) !== '/' || p.length > 100 || !/^[a-z0-9\/_.~%-]+$/.test(p)) return '';
  return p;
}

// The pages viewed in the visit that ended in an enquiry: valid addresses only, at most MAX_JOURNEY.
function cleanJourney_(v) {
  const out = [];
  (Array.isArray(v) ? v : []).forEach(function(x) {
    const p = cleanPath_(x);
    if (p && out.length < MAX_JOURNEY) out.push(p);
  });
  return out;
}

/**
 * One posted hit, checked and cleaned: { ok: true, hit } or { ok: false }. Only our own host names,
 * only a valid page address, and an event only if its name is plain lower-case letters.
 */
function cleanHit_(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false };
  if (STATS_HOSTS.indexOf(clip_(b.h, 100).toLowerCase()) < 0) return { ok: false };
  const path = cleanPath_(b.p);
  if (!path) return { ok: false };
  const ref = clip_(b.r, 100).toLowerCase();
  const yes = function(x) { return x === 1 || x === true; };
  const hit = {
    kind: b.k === 'event' ? 'event' : b.k === 'time' ? 'time' : 'view',
    path: path,
    title: clip_(b.ti, 100), // the page's title, for the hub's Top pages list (display text only)
    ref: /^[a-z0-9.-]+$/.test(ref) ? ref : '',
    device: DEVICES.indexOf(b.d) >= 0 ? b.d : 'desktop',
    newSession: yes(b.ns), newVisitorToday: yes(b.nv), returning: yes(b.rv), newWeek: yes(b.nw), newMonth: yes(b.nm),
    event: '', label: '', seconds: 0, first: false,
  };
  if (hit.kind === 'time') {
    // How long the page was on screen, whole seconds. `first` marks the first report for this page view, so views are counted once.
    const sec = Math.floor(Number(b.s));
    if (!(sec >= 1 && sec <= MAX_SECONDS)) return { ok: false };
    hit.seconds = sec;
    hit.first = yes(b.f);
  }
  if (hit.kind === 'event') {
    const name = clip_(b.e, 30);
    if (!/^[a-z_]{1,30}$/.test(name)) return { ok: false };
    hit.event = name;
    hit.label = clip_(b.l, 80).replace(/[^A-Za-z0-9 .+\-\/()]/g, '').trim();
  }
  return { ok: true, hit: hit };
}

/**
 * The counters one hit adds one to, as [dimension, key] (or [dimension, key, amount, title]). A view counts as a view and a page; the
 * first view of a visit also counts the visit, where it came from and the device; the first view
 * of the day by a browser counts a new or returning visitor, and the first of the week and of the
 * month count once each for unique visitors that week and month. A click counts by name and by label.
 */
function hitCounters_(h) {
  // Time on a page: the seconds are added to the page's total (dwell), and each page view with a time to dwelln,
  // so the hub can show the average. A counter is [dimension, key] or [dimension, key, amount to add].
  if (h.kind === 'time') return [['dwell', h.path, h.seconds]].concat(h.first ? [['dwelln', h.path, 1]] : []);
  if (h.kind === 'event') {
    const out = [['event', h.event]];
    if (h.label) out.push(['evlabel', h.event + ': ' + h.label]);
    return out;
  }
  // A page counter also carries the page's title, as a 4th item, so the hub can show it instead of the address.
  const out = [['view', 'all'], h.title ? ['page', h.path, 1, h.title] : ['page', h.path]];
  if (h.newSession) out.push(['session', 'all'], ['ref', h.ref || 'direct'], ['dev', h.device]);
  if (h.newVisitorToday) out.push(['visitor', h.returning ? 'returning' : 'new']);
  // First view by this browser this week / this month: adding these up over a week or a month gives
  // the unique visitors for it (each browser counts once), without any visitor code reaching us.
  if (h.newWeek) out.push(['visitorw', 'all']);
  if (h.newMonth) out.push(['visitorm', 'all']);
  return out;
}

// A counter's key in a document ID: letters, digits, _ and - stay, anything else becomes ~hex~ (no slashes, no dots).
function idPart_(s) {
  return String(s).replace(/[^A-Za-z0-9_-]/g, function(ch) { return '~' + ch.charCodeAt(0).toString(16) + '~'; });
}

/**
 * The Firestore writes for those counters: each creates its document if it isn't there yet
 * (day, dim, key) and adds one to n, in one atomic step, so hits arriving together never lose a count.
 * docBase is 'projects/<id>/databases/(default)/documents/'.
 */
function counterWrites_(counters, day, docBase) {
  return counters.map(function(c) {
    const fields = { day: fsValue_(day), dim: fsValue_(c[0]), key: fsValue_(c[1]) };
    const mask = ['day', 'dim', 'key'];
    if (c[3]) { fields.title = fsValue_(c[3]); mask.push('title'); }
    return {
      update: {
        name: docBase + 'webStats/' + day + '_' + c[0] + '_' + idPart_(c[1]),
        fields: fields,
      },
      updateMask: { fieldPaths: mask },
      updateTransforms: [{ fieldPath: 'n', increment: { integerValue: String(c[2] || 1) } }],
    };
  });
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

/** The enquiry's Firestore fields. status starts at 'new'; the team changes it in the hub. */
function enquiryFields_(d, fileCount, nowMs) {
  return {
    name: fsValue_(d.name), organisation: fsValue_(d.organisation), email: fsValue_(d.email), phone: fsValue_(d.phone),
    topic: fsValue_(d.topic), message: fsValue_(d.message), product: fsValue_(d.product), page: fsValue_(d.page),
    journey: fsValue_(d.journey || []),
    status: fsValue_('new'), note: fsValue_(''), fileCount: fsValue_(fileCount),
    createdAt: { timestampValue: new Date(nowMs).toISOString() },
  };
}

/**
 * Whose phones hear about it: the enquiry teams and admins, with a phone, not still
 * waiting for a first sign-in. users: [{ team, role, pending, tokens }].
 */
function enquiryTokens_(users, topic) {
  let tokens = [];
  users.forEach(function(u) {
    if (u.pending) return;
    const service = topic === SERVICE_TOPIC && SERVICE_TEAMS.indexOf(u.team) >= 0;
    if (u.role !== 'admin' && ENQUIRY_TEAMS.indexOf(u.team) < 0 && !service) return;
    tokens = tokens.concat(u.tokens || []);
  });
  return tokens.filter(function(t, i) { return tokens.indexOf(t) === i; });
}

// The admins' phones only (for "the website form has a problem").
function adminTokens_(users) {
  let tokens = [];
  users.forEach(function(u) { if (!u.pending && u.role === 'admin') tokens = tokens.concat(u.tokens || []); });
  return tokens.filter(function(t, i) { return tokens.indexOf(t) === i; });
}

/** The push: the topic and the sender's first name; never the message. */
function pushText_(d) {
  const first = String(d.name || '').split(/\s+/)[0] || 'Someone';
  return { title: 'New website enquiry', body: d.topic + ' from ' + first };
}

/**
 * The addresses to email, from the ENQUIRY_EMAIL_TO property ("a@x.nz, b@x.nz"): the valid ones, once each.
 * Empty when nothing is set, which turns the email off.
 */
// Who is emailed this topic: ENQUIRY_EMAIL_TO, and for a service request SERVICE_EMAIL_TO as well.
function recipientsFor_(topic) {
  let raw = props_().getProperty('ENQUIRY_EMAIL_TO') || '';
  if (topic === SERVICE_TOPIC) raw += ',' + (props_().getProperty('SERVICE_EMAIL_TO') || '');
  return recipients_(raw);
}

function recipients_(raw) {
  const out = [];
  String(raw || '').split(/[,;\s]+/).forEach(function(a) {
    a = a.trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) && out.indexOf(a) < 0) out.push(a);
  });
  return out;
}

/** The email: the form's details and a link to the hub. Attachments stay in the hub. */
function emailMessage_(d, fileCount) {
  const oneLine = function(v) { return String(v || '').replace(/\s+/g, ' ').trim(); };
  const lines = [
    'A new enquiry came in through the website contact form.',
    '',
    'Topic: ' + d.topic,
    'Name: ' + d.name,
  ];
  if (d.organisation) lines.push('Organisation: ' + d.organisation);
  lines.push('Email: ' + d.email);
  if (d.phone) lines.push('Phone: ' + d.phone);
  if (d.product) lines.push('Product: ' + d.product);
  lines.push('', 'Message:', d.message || '(none)', '');
  if (fileCount > 0) lines.push('Attachments: ' + fileCount + ' (open the enquiry in the hub to view them)');
  lines.push('Open it in the hub: ' + HUB_URL, '', 'Reply to this email to answer the customer. Please do not forward patient information.');
  return { subject: 'Website enquiry: ' + oneLine(d.topic) + ' from ' + oneLine(d.name), body: lines.join('\n') };
}

/**
 * The first name for the greeting, or '' if there isn't a safe one. Anyone can type anything into the
 * form and this email goes to the address they typed, so only letters, apostrophes and hyphens get through:
 * a web address or a sentence in the name field can't turn this into a way to send our readers a link.
 */
function firstName_(name) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const clean = first.replace(/[^\p{L}'’-]/gu, '');
  return clean.length >= 1 && clean.length <= 40 && clean === first ? clean : '';
}

/**
 * The automatic reply to the customer: we have it, and we aim to reply within 1 working day. Fixed wording,
 * the topic (always one of TOPICS) and a safe first name; nothing else they typed is repeated back.
 */
function autoReplyMessage_(d) {
  const first = firstName_(d.name);
  const lines = [
    first ? 'Kia ora ' + first + ',' : 'Kia ora,',
    '',
    'Thank you for getting in touch with Connected Healthcare Systems.',
    'We have received your message and aim to reply within 1 working day.',
    '',
    'Your enquiry: ' + d.topic,
    '',
    'If it is urgent, please call us on 0800 424 797.',
    'Please do not send patient information by email.',
    '',
    'Ngā mihi,',
    'Connected Healthcare Systems',
    'https://chsnz.co.nz',
    '',
    'This is an automatic reply to confirm we have your message.',
  ];
  return { subject: 'We have received your message', body: lines.join('\n') };
}

// ── The web app ───────────────────────────────────────────────────────────

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// A health check, nothing more: a link can't make it save anything.
function doGet() {
  return respond_({ status: 'CHS website enquiries is live' });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '';
    if (!raw) return respond_({ success: false, error: 'Empty body' });
    let body;
    try { body = JSON.parse(raw); } catch (err) { return respond_({ success: false, error: 'Bad request' }); }
    if (body && body.t === 'hit') return recordHit_(body);
    const c = cleanEnquiry_(body);
    if (!c.ok) return respond_({ success: false, error: c.error });
    if (c.spam) { Logger.log('Enquiry ignored (' + (c.reason || 'spam') + ').'); countSpam_(); return respond_({ success: true }); }
    // The same message again (a double click, a bot repeating itself): it is already in, so say so and do nothing more.
    if (sentRecently_(c.data)) { Logger.log('Enquiry ignored (sent twice).'); return respond_({ success: true }); }
    if (rateLimited_(c.data.email)) {
      Logger.log('Enquiry refused (too many this hour).');
      return respond_({ success: false, error: 'We have had a lot of messages from this address. Please call us on 0800 424 797.' });
    }
    const id = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    try {
      save_(id, c.data, c.files);
    } catch (err) {
      saveFailed_(c.data, c.files.length, err);
      throw err;
    }
    markSent_(c.data); // only now: if saving failed, sending it again must work
    Logger.log('Enquiry saved: ' + c.files.length + ' file(s).');
    try { push_(c.data); } catch (err) { Logger.log('Enquiry push failed: ' + err); problem_('push', 'The phone notification for a new website enquiry failed. The enquiry is saved in the hub.'); }
    try { email_(c.data, c.files.length); } catch (err) { Logger.log('Enquiry email failed: ' + err); problem_('email', 'The team email for a new website enquiry failed (the day\'s mail allowance may be used up). The enquiry is saved in the hub.'); }
    try { autoReply_(c.data); } catch (err) { Logger.log('Enquiry auto-reply failed: ' + err); }
    return respond_({ success: true });
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return respond_({ success: false, error: 'We could not save your message. Please call us on 0800 424 797.' });
  }
}

// One page view or click: add one to its counters (today, New Zealand time). Nothing is saved per visitor.
function recordHit_(b) {
  const c = cleanHit_(b);
  if (!c.ok) return respond_({ success: false });
  const cache = CacheService.getScriptCache();
  const key = 'hits:' + Math.floor(Date.now() / 3600000);
  const seen = Number(cache.get(key) || 0);
  if (seen >= MAX_HITS_PER_HOUR) return respond_({ success: false });
  cache.put(key, String(seen + 1), 3700);
  const day = Utilities.formatDate(new Date(), 'Pacific/Auckland', 'yyyy-MM-dd');
  const docBase = 'projects/' + projectId_() + '/databases/(default)/documents/';
  const r = UrlFetchApp.fetch(docsUrl_().replace(/\/$/, '') + ':commit', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken_() },
    payload: JSON.stringify({ writes: counterWrites_(hitCounters_(c.hit), day, docBase) })
  });
  if (r.getResponseCode() !== 200) throw new Error('Firestore refused the statistics (' + r.getResponseCode() + ')');
  return respond_({ success: true });
}

// How many have come in this hour, all together and from this address.
function rateLimited_(email) {
  const cache = CacheService.getScriptCache();
  const hour = String(Math.floor(Date.now() / 3600000));
  const keys = ['enq:all:' + hour, 'enq:' + hour + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email)).slice(0, 20)];
  const caps = [MAX_PER_HOUR, MAX_PER_EMAIL_HOUR];
  const seen = keys.map(function(k) { return Number(cache.get(k) || 0); });
  if (seen[0] >= caps[0] || seen[1] >= caps[1]) return true;
  keys.forEach(function(k, i) { cache.put(k, String(seen[i] + 1), 3700); });
  return false;
}

// Whether this exact message from this address was already taken in the last few minutes. Only a SAVED enquiry is
// remembered (markSent_), so one that failed can be sent again.
function dupKey_(d) {
  return 'dup:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d.email + '|' + d.message)).slice(0, 24);
}
function sentRecently_(d) { return !!CacheService.getScriptCache().get(dupKey_(d)); }
function markSent_(d) { CacheService.getScriptCache().put(dupKey_(d), '1', DUPLICATE_MINUTES * 60); }

// One more in the hub's "Spam blocked" click count (a counter, never what was sent), capped per hour.
function countSpam_() {
  try {
    const cache = CacheService.getScriptCache();
    const key = 'spam:' + Math.floor(Date.now() / 3600000);
    const seen = Number(cache.get(key) || 0);
    if (seen >= MAX_SPAM_COUNTS_PER_HOUR) return;
    cache.put(key, String(seen + 1), 3700);
    const day = Utilities.formatDate(new Date(), 'Pacific/Auckland', 'yyyy-MM-dd');
    const docBase = 'projects/' + projectId_() + '/databases/(default)/documents/';
    UrlFetchApp.fetch(docsUrl_().replace(/\/$/, '') + ':commit', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + accessToken_() },
      payload: JSON.stringify({ writes: counterWrites_([['event', 'spam_blocked']], day, docBase) })
    });
  } catch (err) { Logger.log('Spam count failed: ' + err); }
}

// ── When something breaks ─────────────────────────────────────────────────

// Who is told: ENQUIRY_ALERT_TO, else the people who get the enquiries by email.
function alertRecipients_() {
  const set = recipients_(props_().getProperty('ENQUIRY_ALERT_TO'));
  return set.length ? set : recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'));
}

function shortError_(err) {
  return String((err && err.message) || err || '').replace(/\s+/g, ' ').slice(0, 160);
}

/** The text of an alert email: the points, then where to look. No names or messages, ever. */
function alertBody_(lines) {
  return 'Hello,\n\n' + lines.map(function(l) { return '- ' + l; }).join('\n') + '\n\nThe hub: ' + HUB_URL +
    '\nThe script: CMCHS Hub website enquiries, in Apps Script (Executions shows what failed).\n';
}

// Email to the alert addresses and a push to the admins' phones; each tried separately, because either may be what is broken.
function alert_(subject, lines) {
  const to = alertRecipients_();
  if (to.length) {
    try { MailApp.sendEmail({ to: to.join(','), subject: subject, body: alertBody_(lines), name: 'CHS website enquiries' }); }
    catch (err) { Logger.log('Alert email failed: ' + err); }
  }
  try {
    const tokens = adminTokens_(loadUsers_());
    if (tokens.length) sendPush_(tokens, { title: subject, body: String(lines[0] || '').slice(0, 140) });
  } catch (err) { Logger.log('Alert push failed: ' + err); }
}

// An event-time problem, told once an hour for each kind so a run of failures doesn't flood anyone.
function problem_(kind, text) {
  try {
    const cache = CacheService.getScriptCache();
    const key = 'problem:' + kind + ':' + Math.floor(Date.now() / 3600000);
    if (cache.get(key)) return;
    cache.put(key, '1', 3700);
    alert_('Website form problem', [text]);
  } catch (err) { Logger.log('Problem alert failed: ' + err); }
}

/**
 * The enquiry could not be saved in the hub. The visitor is told to call; the team is emailed the enquiry itself,
 * so it is not lost, and told there is a problem. (The same people who get an enquiry's email would have seen it.)
 */
function saveFailed_(d, fileCount, err) {
  Logger.log('Enquiry could not be saved: ' + shortError_(err));
  try {
    const to = recipientsFor_(d.topic);
    if (to.length) {
      const m = emailMessage_(d, fileCount);
      MailApp.sendEmail({
        to: to.join(','), replyTo: d.email, name: 'CHS website enquiries', subject: 'NOT SAVED IN THE HUB: ' + m.subject,
        body: 'The website form could not save this enquiry in the hub (' + shortError_(err) + '), so it is only in this email. ' +
          'Please follow it up, and tell whoever looks after the hub. Any attachments are lost; ask the customer to send them again.\n\n' + m.body
      });
    }
  } catch (mailErr) { Logger.log('The not-saved email failed: ' + mailErr); }
  problem_('save', 'The website form could not save an enquiry in the hub (' + shortError_(err) + '). The enquiry was emailed to the team instead, if email is set up.');
}

// ── Firestore ─────────────────────────────────────────────────────────────

function props_() { return PropertiesService.getScriptProperties(); }

function projectId_() {
  return props_().getProperty('FIREBASE_SCHEDULE_PROJECT_ID') || SCHEDULE_PROJECT_ID_DEFAULT;
}

function docsUrl_() {
  return 'https://firestore.googleapis.com/v1/projects/' + projectId_() + '/databases/(default)/documents/';
}

// An access token for the service account, for Firestore and for pushes; cached for 50 minutes.
function accessToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('webEnquiriesToken');
  if (hit) return hit;
  const raw = props_().getProperty('FIREBASE_SERVICE_ACCOUNT_KEY');
  if (!raw) throw new Error('Script Property FIREBASE_SERVICE_ACCOUNT_KEY is not set');
  let key;
  try { key = JSON.parse(raw); } catch (err) { throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON'); }
  const b64url = function(obj) { return Utilities.base64EncodeWebSafe(JSON.stringify(obj)).replace(/=+$/, ''); };
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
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
  if (!json.access_token) throw new Error('Service account token exchange failed (' + resp.getResponseCode() + ')');
  cache.put('webEnquiriesToken', json.access_token, 50 * 60);
  return json.access_token;
}

function createRequest_(collectionPath, documentId, fields) {
  return {
    url: docsUrl_() + collectionPath + '?documentId=' + encodeURIComponent(documentId),
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken_() },
    payload: JSON.stringify({ fields: fields })
  };
}

// Attachments first, then the enquiry itself, so the team never sees one whose files are missing.
function save_(id, d, files) {
  const base = 'webEnquiries/' + id;
  files.forEach(function(f, n) {
    const reqs = f.parts.map(function(data, k) { return createRequest_(base + '/files/' + n + '/parts', String(k), { data: fsValue_(data) }); });
    for (let at = 0; at < reqs.length; at += 5) {
      UrlFetchApp.fetchAll(reqs.slice(at, at + 5)).forEach(function(r) {
        if (r.getResponseCode() !== 200) throw new Error('Firestore refused an attachment (' + r.getResponseCode() + ')');
      });
    }
    const metaReq = createRequest_(base + '/files', String(n), {
      name: fsValue_(f.name), type: fsValue_(f.type), bytes: fsValue_(f.bytes), parts: fsValue_(f.parts.length)
    });
    const meta = UrlFetchApp.fetch(metaReq.url, metaReq);
    if (meta.getResponseCode() !== 200) throw new Error('Firestore refused an attachment (' + meta.getResponseCode() + ')');
  });
  const r = UrlFetchApp.fetch(docsUrl_() + 'webEnquiries?documentId=' + encodeURIComponent(id), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken_() },
    payload: JSON.stringify({ fields: enquiryFields_(d, files.length, Date.now()) })
  });
  if (r.getResponseCode() !== 200) throw new Error('Firestore refused the enquiry (' + r.getResponseCode() + ')');
}

// Everyone on the hub with a phone: [{ team, role, pending, tokens }].
function loadUsers_() {
  const base = docsUrl_() + 'users?pageSize=300&mask.fieldPaths=team&mask.fieldPaths=role&mask.fieldPaths=fcmTokens&mask.fieldPaths=pending';
  const users = [];
  let pageToken = '';
  do {
    const resp = UrlFetchApp.fetch(base + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), {
      headers: { Authorization: 'Bearer ' + accessToken_() }, muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) throw new Error('Firestore read refused (' + resp.getResponseCode() + ')');
    const json = JSON.parse(resp.getContentText());
    (json.documents || []).forEach(function(d) {
      const f = d.fields || {};
      users.push({
        team: (f.team && f.team.stringValue) || '',
        role: (f.role && f.role.stringValue) || '',
        pending: !!(f.pending && f.pending.booleanValue === true),
        tokens: ((f.fcmTokens && f.fcmTokens.arrayValue && f.fcmTokens.arrayValue.values) || []).map(function(v) { return v.stringValue; }).filter(Boolean)
      });
    });
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return users;
}

// The hub's push icons (the same as the proxy's).
const PUSH_ICON = 'https://internal.chsnz.co.nz/icons/icon-192.png';
const PUSH_BADGE = 'https://internal.chsnz.co.nz/icons/badge-96.png';

function push_(d) {
  const tokens = enquiryTokens_(loadUsers_(), d.topic);
  if (!tokens.length) { Logger.log('Enquiry push: nobody has a phone turned on.'); return; }
  sendPush_(tokens, pushText_(d));
}

// One push, { title, body }, to each phone; opens the Enquiries tab. Counts only in the log.
function sendPush_(tokens, text) {
  const endpoint = 'https://fcm.googleapis.com/v1/projects/' + projectId_() + '/messages:send';
  const results = UrlFetchApp.fetchAll(tokens.map(function(token) {
    return {
      url: endpoint, method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + accessToken_() },
      payload: JSON.stringify({ message: { token: token, notification: { title: text.title, body: text.body }, data: { url: HUB_URL },
        webpush: { notification: { icon: PUSH_ICON, badge: PUSH_BADGE } } } })
    };
  }));
  const sent = results.filter(function(r) { return r.getResponseCode() < 300; }).length;
  Logger.log('Enquiry push: ' + sent + ' sent, ' + (results.length - sent) + ' failed.');
}

// Emails the details to ENQUIRY_EMAIL_TO, if it's set. A failure never loses the enquiry: it is already saved.
function email_(d, fileCount) {
  const to = recipientsFor_(d.topic);
  if (!to.length) return;
  const m = emailMessage_(d, fileCount);
  MailApp.sendEmail({ to: to.join(','), replyTo: d.email, subject: m.subject, body: m.body, name: 'CHS website enquiries' });
  Logger.log('Enquiry email: sent to ' + to.length + ' address(es).');
}

// On unless the AUTO_REPLY property is "off".
function autoReplyOn_() {
  return String(props_().getProperty('AUTO_REPLY') || '').trim().toLowerCase() !== 'off';
}

// A customer's reply to the automatic email goes to AUTO_REPLY_REPLY_TO, else to the first ENQUIRY_EMAIL_TO address, else nowhere in particular.
function autoReplyReplyTo_() {
  const set = recipients_(props_().getProperty('AUTO_REPLY_REPLY_TO'));
  return set[0] || recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'))[0] || '';
}

/**
 * Tells the customer we have their message. The address is whatever they typed, so this is limited:
 * fixed wording (autoReplyMessage_), at most one per address in six hours, and never when the day's mail
 * allowance is nearly used, so the team's own email still gets through.
 */
function autoReply_(d) {
  if (!autoReplyOn_()) return;
  if (MailApp.getRemainingDailyQuota() < AUTO_REPLY_KEEP_QUOTA) { Logger.log('Auto-reply skipped (mail allowance nearly used).'); return; }
  const cache = CacheService.getScriptCache();
  const key = 'reply:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d.email)).slice(0, 20);
  if (cache.get(key)) { Logger.log('Auto-reply skipped (already sent to this address recently).'); return; }
  cache.put(key, '1', 21600);
  const m = autoReplyMessage_(d);
  const opts = { to: d.email, subject: m.subject, body: m.body, name: 'Connected Healthcare Systems' };
  const replyTo = autoReplyReplyTo_();
  if (replyTo) opts.replyTo = replyTo;
  MailApp.sendEmail(opts);
  Logger.log('Enquiry auto-reply: sent.');
}

// ── The daily check ───────────────────────────────────────────────────────

// How long, in words: '5 hours', '2 days'.
function ageText_(ms) {
  const hours = Math.floor(ms / 3600000);
  return hours < 48 ? hours + ' hour' + (hours === 1 ? '' : 's') : Math.floor(hours / 24) + ' days';
}

// 'Sales enquiry x2, Service request' for a list of { topic }.
function topicsText_(list) {
  const counts = {};
  list.forEach(function(u) { counts[u.topic || 'Other'] = (counts[u.topic || 'Other'] || 0) + 1; });
  return Object.keys(counts).map(function(t) { return counts[t] > 1 ? t + ' x' + counts[t] : t; }).join(', ');
}

/**
 * What is wrong and what is worth mentioning, from the facts the daily check gathers:
 * { nowMs, weekday (1 Monday to 7 Sunday, NZ), quotaLeft, emailTo (how many addresses), tokenOk, firestoreOk, error,
 *   unpicked: [{ topic, createdMs }] (enquiries nobody has taken), newestMs (the latest enquiry, 0 if none) }.
 * Only problems send anything; notes go in Monday's email.
 */
function healthReport_(f) {
  const problems = [];
  const notes = [];
  if (!f.tokenOk) problems.push('The script cannot sign in to Firebase (' + f.error + '). Its FIREBASE_SERVICE_ACCOUNT_KEY may have been removed or replaced, so no enquiry can be saved.');
  else if (!f.firestoreOk) problems.push('The script cannot read the hub database (' + f.error + ').');
  if (f.quotaLeft < MAIL_QUOTA_LOW) problems.push('Only ' + f.quotaLeft + ' emails are left in today\'s mail allowance, so team emails and automatic replies may stop.');
  if (f.firestoreOk && f.weekday >= 1 && f.weekday <= 5) {
    const allowed = (f.weekday === 1 ? 72 : UNPICKED_HOURS) * 3600000;
    const late = (f.unpicked || []).filter(function(u) { return f.nowMs - u.createdMs > allowed; });
    if (late.length) {
      const oldest = Math.max.apply(null, late.map(function(u) { return f.nowMs - u.createdMs; }));
      problems.push(late.length + (late.length === 1 ? ' website enquiry has' : ' website enquiries have') + ' not been taken yet and ' +
        (late.length === 1 ? 'is' : 'are') + ' over a working day old (the oldest is ' + ageText_(oldest) + '). Topics: ' + topicsText_(late) + '.');
    }
  }
  if (!f.emailTo) notes.push('No ENQUIRY_EMAIL_TO is set, so enquiries reach phones and the hub but not anyone\'s email.');
  if (f.firestoreOk && f.newestMs && f.nowMs - f.newestMs > QUIET_DAYS * 86400000) {
    notes.push('No enquiry has arrived for ' + Math.floor((f.nowMs - f.newestMs) / 86400000) + ' days. If that is a surprise, send a dummy one from the website.');
  }
  return { problems: problems, notes: notes };
}

// The enquiries' { topic, createdMs } out of a Firestore runQuery answer.
function queryDocs_(rows) {
  return (rows || []).filter(function(r) { return r && r.document; }).map(function(r) {
    const f = r.document.fields || {};
    return { topic: (f.topic && f.topic.stringValue) || '', createdMs: f.createdAt && f.createdAt.timestampValue ? Date.parse(f.createdAt.timestampValue) : 0 };
  });
}

function runQuery_(structuredQuery) {
  const r = UrlFetchApp.fetch(docsUrl_().replace(/\/$/, '') + ':runQuery', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken_() },
    payload: JSON.stringify({ structuredQuery: structuredQuery })
  });
  if (r.getResponseCode() !== 200) throw new Error('Firestore refused a query (' + r.getResponseCode() + ')');
  return queryDocs_(JSON.parse(r.getContentText()));
}

// Enquiries nobody has taken, how many came in the last 7 days, and when the latest one came.
function readHealth_(nowMs) {
  const from = [{ collectionId: 'webEnquiries' }];
  const select = { fields: [{ fieldPath: 'createdAt' }, { fieldPath: 'topic' }] };
  const unpicked = runQuery_({ from: from, select: select, limit: 200,
    where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'new' } } } });
  const week = runQuery_({ from: from, select: select, limit: 500,
    where: { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(nowMs - 7 * 86400000).toISOString() } } } });
  const newest = runQuery_({ from: from, select: select, limit: 1, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }] });
  return { unpicked: unpicked, lastWeek: week.length, newestMs: newest.length ? newest[0].createdMs : 0 };
}

// One line in Settings > Background jobs (jobRuns/{id}), like the backup and the proxy write. Plain words and counts only.
function reportJob_(id, ok, message) {
  try {
    const url = docsUrl_() + 'jobRuns/' + encodeURIComponent(id);
    const headers = { Authorization: 'Bearer ' + accessToken_() };
    const now = String(Date.now());
    const text = String(message || '').replace(/[^\s@]+@[^\s@]+/g, '…').replace(/\s+/g, ' ').trim().slice(0, 300);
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
  } catch (err) { Logger.log('Job report failed: ' + err); }
}

/**
 * Runs about 7am NZ time (installChecks). Tells people only when something is wrong; on Mondays a short
 * "all well" email as well, so no email is never mistaken for a check that has stopped.
 */
function dailyCheck() {
  const nowMs = Date.now();
  const f = {
    nowMs: nowMs, weekday: Number(Utilities.formatDate(new Date(nowMs), 'Pacific/Auckland', 'u')),
    quotaLeft: MailApp.getRemainingDailyQuota(), emailTo: recipients_(props_().getProperty('ENQUIRY_EMAIL_TO')).length,
    tokenOk: true, firestoreOk: true, error: '', unpicked: [], newestMs: 0, lastWeek: 0
  };
  try { CacheService.getScriptCache().remove('webEnquiriesToken'); accessToken_(); } catch (err) { f.tokenOk = false; f.error = shortError_(err); }
  if (f.tokenOk) {
    try { const h = readHealth_(nowMs); f.unpicked = h.unpicked; f.newestMs = h.newestMs; f.lastWeek = h.lastWeek; }
    catch (err) { f.firestoreOk = false; f.error = shortError_(err); }
  }
  const r = healthReport_(f);
  if (r.problems.length) {
    alert_('The website form needs attention', r.problems.concat(r.notes));
    reportJob_('web-enquiries-check', false, r.problems[0]);
    Logger.log('Daily check: ' + r.problems.length + ' problem(s) reported.');
    return;
  }
  if (f.weekday === 1) {
    const to = alertRecipients_();
    if (to.length) {
      try {
        MailApp.sendEmail({ to: to.join(','), name: 'CHS website enquiries', subject: 'Website form: weekly check, all well',
          body: alertBody_(['Everything the daily check looks at is working.', f.lastWeek + ' enquir' + (f.lastWeek === 1 ? 'y' : 'ies') + ' in the last 7 days; ' +
            f.unpicked.length + ' not taken yet. Emails left today: ' + f.quotaLeft + '.'].concat(r.notes)) });
      } catch (err) { Logger.log('Weekly email failed: ' + err); }
    }
  }
  reportJob_('web-enquiries-check', true, 'Checked: ' + f.lastWeek + ' enquiries in the last 7 days, ' + f.unpicked.length + ' not taken yet.');
  Logger.log('Daily check: all well.');
}

// Run once from the editor (and approve the permission): the daily check at about 7am New Zealand time.
function installChecks() {
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'dailyCheck') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(7).inTimezone('Pacific/Auckland').create();
  Logger.log('The daily check is set to run at about 7am New Zealand time. Run dailyCheck() now to see it work.');
}

// Run once from the editor after setting the Script Properties: checks the key works and who would hear.
function checkWebEnquiries() {
  accessToken_();
  const users = loadUsers_();
  Logger.log('The service account key works. Phones that would hear about a new enquiry: ' + enquiryTokens_(users).length +
    ', and about a service request: ' + enquiryTokens_(users, SERVICE_TOPIC).length + '. Admins\' phones for problems: ' + adminTokens_(users).length + '.');
  Logger.log('Problems and the daily check go to ' + alertRecipients_().length + ' address(es) (ENQUIRY_ALERT_TO, else ENQUIRY_EMAIL_TO) and the admins\' phones. ' +
    (ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === 'dailyCheck'; }) ? 'The daily check is scheduled.' : 'The daily check is NOT scheduled: run installChecks().'));
  const service = recipientsFor_(SERVICE_TOPIC).length - recipients_(props_().getProperty('ENQUIRY_EMAIL_TO')).length;
  if (service > 0) Logger.log('Service requests are also emailed to ' + service + ' more address(es) (SERVICE_EMAIL_TO).');
  const to = recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'));
  Logger.log(to.length ? 'Each enquiry will also be emailed to ' + to.length + ' address(es). Emails left today: ' + MailApp.getRemainingDailyQuota() + '.' : 'No ENQUIRY_EMAIL_TO set, so no email is sent.');
  Logger.log(autoReplyOn_()
    ? 'Customers get an automatic reply saying we aim to reply within 1 working day. Replies to it go to: ' + (autoReplyReplyTo_() || '(nobody set: the sender account)') + '.'
    : 'AUTO_REPLY is off, so customers get no automatic reply.');
}
