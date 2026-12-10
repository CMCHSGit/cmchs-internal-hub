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
 * (5 MB each, 10 MB together), a honeypot field, and a ceiling on how many it
 * takes an hour (cleanEnquiry_, rateLimited_). Over that, it says to call.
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
 *     GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, GRAPH_SENDER
 *                                    optional but recommended: all four send the team's email and the customer's
 *                                    automatic reply through Microsoft 365 from the shared mailbox GRAPH_SENDER,
 *                                    so they come from a real cass.co.nz address. Without them email goes out
 *                                    through Google as the account that owns this script, which Microsoft 365
 *                                    and other receivers may reject when that address is on our own domain.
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
// Website statistics: only hits from our own site's host names count, at most this many an hour in all
// (over that, hits are dropped: the counts go a little low, and nothing else is affected).
const STATS_HOSTS = ['chsnz.co.nz', 'www.chsnz.co.nz', 'cmchsgit.github.io'];
const MAX_HITS_PER_HOUR = 600;
const DEVICES = ['mobile', 'tablet', 'desktop'];
const MAX_JOURNEY = 15; // pages kept with an enquiry: the ones viewed in that visit

// ── Pure helpers (also checked by apps/hub/tests/web-enquiries.test.mjs) ──

function clip_(v, max) {
  // Control characters out (keep new lines and tabs), then trimmed and cut.
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

// Bytes in a base64 string.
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
  if (clip_(p.website, 50)) return { ok: true, spam: true };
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
    kind: b.k === 'event' ? 'event' : 'view',
    path: path,
    ref: /^[a-z0-9.-]+$/.test(ref) ? ref : '',
    device: DEVICES.indexOf(b.d) >= 0 ? b.d : 'desktop',
    newSession: yes(b.ns), newVisitorToday: yes(b.nv), returning: yes(b.rv), newWeek: yes(b.nw), newMonth: yes(b.nm),
    event: '', label: '',
  };
  if (hit.kind === 'event') {
    const name = clip_(b.e, 30);
    if (!/^[a-z_]{1,30}$/.test(name)) return { ok: false };
    hit.event = name;
    hit.label = clip_(b.l, 80).replace(/[^A-Za-z0-9 .+\-\/()]/g, '').trim();
  }
  return { ok: true, hit: hit };
}

/**
 * The counters one hit adds one to, as [dimension, key]. A view counts as a view and a page; the
 * first view of a visit also counts the visit, where it came from and the device; the first view
 * of the day by a browser counts a new or returning visitor, and the first of the week and of the
 * month count once each for unique visitors that week and month. A click counts by name and by label.
 */
function hitCounters_(h) {
  if (h.kind === 'event') {
    const out = [['event', h.event]];
    if (h.label) out.push(['evlabel', h.event + ': ' + h.label]);
    return out;
  }
  const out = [['view', 'all'], ['page', h.path]];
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
    return {
      update: {
        name: docBase + 'webStats/' + day + '_' + c[0] + '_' + idPart_(c[1]),
        fields: { day: fsValue_(day), dim: fsValue_(c[0]), key: fsValue_(c[1]) },
      },
      updateMask: { fieldPaths: ['day', 'dim', 'key'] },
      updateTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }],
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
function enquiryTokens_(users) {
  let tokens = [];
  users.forEach(function(u) {
    if (u.pending) return;
    if (u.role !== 'admin' && ENQUIRY_TEAMS.indexOf(u.team) < 0) return;
    tokens = tokens.concat(u.tokens || []);
  });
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
    'Thank you for getting in touch.',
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
    if (c.spam) { Logger.log('Enquiry ignored (honeypot).'); return respond_({ success: true }); }
    if (rateLimited_(c.data.email)) {
      Logger.log('Enquiry refused (too many this hour).');
      return respond_({ success: false, error: 'We have had a lot of messages from this address. Please call us on 0800 424 797.' });
    }
    const id = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    save_(id, c.data, c.files);
    Logger.log('Enquiry saved: ' + c.files.length + ' file(s).');
    try { push_(c.data); } catch (err) { Logger.log('Enquiry push failed: ' + err); }
    try { email_(c.data, c.files.length); } catch (err) { Logger.log('Enquiry email failed: ' + err); }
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
  const tokens = enquiryTokens_(loadUsers_());
  if (!tokens.length) { Logger.log('Enquiry push: nobody has a phone turned on.'); return; }
  const text = pushText_(d);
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
  const to = recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'));
  if (!to.length) return;
  const m = emailMessage_(d, fileCount);
  const via = sendMail_({ to: to, replyTo: d.email, subject: m.subject, body: m.body, name: 'CHS website enquiries' });
  Logger.log('Enquiry email: sent to ' + to.length + ' address(es) via ' + via + '.');
}

// ── Sending email ────────────────────────────────────────────────────────
// With the four GRAPH_ properties set, email goes out through Microsoft 365 (Microsoft Graph) from the shared
// mailbox GRAPH_SENDER, using an app registration that is limited to that one mailbox. Without them it falls
// back to Google's MailApp, which sends as the account that owns this script.
function graphReady_() {
  const p = props_();
  return !!(p.getProperty('GRAPH_TENANT_ID') && p.getProperty('GRAPH_CLIENT_ID') && p.getProperty('GRAPH_CLIENT_SECRET') && p.getProperty('GRAPH_SENDER'));
}

// An app-only access token for Graph; cached for 50 minutes. Errors carry the status and Microsoft's error name, never the secret.
function graphToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('webEnquiriesGraphToken');
  if (hit) return hit;
  const p = props_();
  const resp = UrlFetchApp.fetch('https://login.microsoftonline.com/' + encodeURIComponent(p.getProperty('GRAPH_TENANT_ID').trim()) + '/oauth2/v2.0/token', {
    method: 'post', contentType: 'application/x-www-form-urlencoded', muteHttpExceptions: true,
    payload: {
      grant_type: 'client_credentials',
      client_id: p.getProperty('GRAPH_CLIENT_ID').trim(),
      client_secret: p.getProperty('GRAPH_CLIENT_SECRET').trim(),
      scope: 'https://graph.microsoft.com/.default'
    }
  });
  let json = {};
  try { json = JSON.parse(resp.getContentText()); } catch (err) { /* not JSON */ }
  if (!json.access_token) throw new Error('Microsoft 365 sign-in failed (' + resp.getResponseCode() + (json.error ? ' ' + json.error : '') + ')');
  cache.put('webEnquiriesGraphToken', json.access_token, 50 * 60);
  return json.access_token;
}

// What Graph's sendMail wants: plain-text body, the recipients, an optional Reply-To, a copy kept in the mailbox's Sent Items.
function graphMessage_(m) {
  const addr = function(a) { return { emailAddress: { address: a } }; };
  const message = { subject: m.subject, body: { contentType: 'Text', content: m.body }, toRecipients: m.to.map(addr) };
  if (m.replyTo) message.replyTo = [addr(m.replyTo)];
  return { message: message, saveToSentItems: true };
}

// Sends one email, m = { to: [addresses], subject, body, replyTo, name }. Returns 'microsoft365' or 'google'. Throws if refused.
function sendMail_(m) {
  if (!graphReady_()) {
    const o = { to: m.to.join(','), subject: m.subject, body: m.body, name: m.name };
    if (m.replyTo) o.replyTo = m.replyTo;
    MailApp.sendEmail(o);
    return 'google';
  }
  const url = 'https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(props_().getProperty('GRAPH_SENDER').trim()) + '/sendMail';
  const post = function() {
    return UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + graphToken_() },
      payload: JSON.stringify(graphMessage_(m))
    });
  };
  let resp = post();
  if (resp.getResponseCode() === 401) { CacheService.getScriptCache().remove('webEnquiriesGraphToken'); resp = post(); } // a stale cached token: sign in again once
  if (resp.getResponseCode() !== 202) {
    let code = '';
    try { code = JSON.parse(resp.getContentText()).error.code || ''; } catch (err) { /* not JSON */ }
    throw new Error('Microsoft 365 refused the email (' + resp.getResponseCode() + (code ? ' ' + code : '') + ')');
  }
  return 'microsoft365';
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
  if (!graphReady_() && MailApp.getRemainingDailyQuota() < AUTO_REPLY_KEEP_QUOTA) { Logger.log('Auto-reply skipped (mail allowance nearly used).'); return; }
  const cache = CacheService.getScriptCache();
  const key = 'reply:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d.email)).slice(0, 20);
  if (cache.get(key)) { Logger.log('Auto-reply skipped (already sent to this address recently).'); return; }
  cache.put(key, '1', 21600);
  const m = autoReplyMessage_(d);
  const via = sendMail_({ to: [d.email], replyTo: autoReplyReplyTo_(), subject: m.subject, body: m.body, name: 'Connected Healthcare Systems' });
  Logger.log('Enquiry auto-reply: sent via ' + via + '.');
}

// Run once from the editor after setting the Script Properties: checks the key works and who would hear.
function checkWebEnquiries() {
  accessToken_();
  Logger.log('The service account key works. Phones that would hear about a new enquiry: ' + enquiryTokens_(loadUsers_()).length + '.');
  const to = recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'));
  Logger.log(to.length ? 'Each enquiry will also be emailed to ' + to.length + ' address(es). Emails left today: ' + MailApp.getRemainingDailyQuota() + '.' : 'No ENQUIRY_EMAIL_TO set, so no email is sent.');
  if (graphReady_()) {
    graphToken_();
    Logger.log('Microsoft 365 sign-in works. Email goes out from ' + props_().getProperty('GRAPH_SENDER').trim() + '. Run testEnquiryEmail to send one.');
  } else {
    Logger.log('The GRAPH_ properties are not all set, so email goes out through Google as the account that owns this script. Microsoft 365 may reject that when the address is on our own domain.');
  }
  Logger.log(autoReplyOn_()
    ? 'Customers get an automatic reply saying we aim to reply within 1 working day. Replies to it go to: ' + (autoReplyReplyTo_() || '(nobody set: the sender account)') + '.'
    : 'AUTO_REPLY is off, so customers get no automatic reply.');
}

// Run from the editor: sends one short test email by the same route as the real ones, to the first ENQUIRY_EMAIL_TO
// address (else the first AUTO_REPLY_REPLY_TO address). Fixed wording, nothing about any customer.
function testEnquiryEmail() {
  const to = recipients_(props_().getProperty('ENQUIRY_EMAIL_TO'))[0] || recipients_(props_().getProperty('AUTO_REPLY_REPLY_TO'))[0];
  if (!to) { Logger.log('Set ENQUIRY_EMAIL_TO first: there is nobody to send the test to.'); return; }
  const via = sendMail_({ to: [to], subject: 'Website enquiries: test email', body: 'This is a test from the website enquiries script. If you can read it, email is working.', name: 'CHS website enquiries' });
  Logger.log('Test email sent via ' + via + '.');
}
