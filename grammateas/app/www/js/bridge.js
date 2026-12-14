// Talking to the bridge on the office computer (bridge/bridge.ps1): pairing, issuing invoices
// through the installed invoicing program, backups to the computer, customers from the program.
import * as db from './db.js';
import * as L from './logic.js';
import { tr } from './i18n.js';
import { toast } from './ui.js';
import { applyJob, buildInvoicePayload, canRequestIssue, isIssueLocked, mergeCustomers, normalizeUrl } from './invoicing.js';

export { normalizeUrl };

export class BridgeError extends Error {
  constructor(code, message, data) { super(message || code); this.code = code; this.data = data; }
}

export const isConnected = (s) => !!(s && s.bridgeUrl && s.bridgeToken);
const isNative = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());

async function call(baseUrl, path, { method = 'GET', body, token, timeout = 15000 } = {}) {
  if (!baseUrl) throw new BridgeError('not-connected');
  // A page opened over https may not call an http address (the phone app may: it uses native networking).
  if (location.protocol === 'https:' && baseUrl.startsWith('http:') && !isNative()) throw new BridgeError('mixed-content');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    res = await fetch(baseUrl + path, {
      method, headers, cache: 'no-store', signal: ctrl.signal,
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    });
  } catch (e) {
    throw new BridgeError('offline', e && e.message);
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 401) throw new BridgeError('unauthorized', 'unauthorized', data);
  if (!res.ok) throw new BridgeError((data && data.error) || 'http-' + res.status, (data && data.error) || 'HTTP ' + res.status, data);
  return data || {};
}

export function errorText(settings, e) {
  const t = (el, en) => tr(settings, el, en);
  switch (e && e.code) {
    case 'offline': return t('Ο υπολογιστής δεν απαντά. Είναι ανοιχτή η γέφυρα και είσαι στο ίδιο δίκτυο;', 'The computer is not answering. Is the bridge running, and are you on the same network?');
    case 'unauthorized': return t('Ο υπολογιστής δεν αναγνωρίζει πια αυτό το κινητό. Σύνδεσέ το ξανά από τις Ρυθμίσεις.', 'The computer no longer knows this phone. Connect it again in Settings.');
    case 'mixed-content': return t('Άνοιξε την εφαρμογή από τη διεύθυνση της γέφυρας (http://…:8787) ή σύνδεσε τη γέφυρα με https.', 'Open the app from the bridge address (http://…:8787), or reach the bridge over https.');
    case 'bad-code': return t('Λάθος κωδικός. Δες τον κωδικό στην οθόνη του υπολογιστή.', 'Wrong code. Check the code on the computer screen.');
    case 'pairing-closed': return t('Ο κωδικός έληξε. Πάτα «Σύνδεση νέου κινητού» στον υπολογιστή για νέο κωδικό.', 'The code has expired. Press “Connect a new phone” on the computer for a new one.');
    case 'not-connected': return t('Δεν έχεις συνδέσει υπολογιστή (Ρυθμίσεις → Υπολογιστής).', 'No computer is connected (Settings → Computer).');
    case 'not-bridge': return t('Σε αυτή τη διεύθυνση δεν απαντά η γέφυρα του Γραμματέα.', 'The Secretary bridge is not at that address.');
    case 'bad-url': return t('Η διεύθυνση δεν είναι σωστή. Γράψ’ την όπως φαίνεται στον υπολογιστή, π.χ. 192.168.1.20:8787', 'That address doesn’t look right. Type it as shown on the computer, e.g. 192.168.1.20:8787');
    case 'needs-check': return t('Δεν είναι σίγουρο αν το πρόγραμμα το εξέδωσε. Έλεγξέ το πρώτα στον υπολογιστή.', 'It is not certain whether the program issued it. Check on the computer first.');
    case 'not-supported': return t('Το πρόγραμμα τιμολόγησης δεν δίνει αυτή τη δυνατότητα.', 'The invoicing program doesn’t offer this.');
    default: return (e && e.message) || String(e);
  }
}

// ---------- Pairing ----------
function deviceName() {
  const ua = navigator.userAgent || '';
  const m = ua.match(/Android [\d.]+;\s*([^;)]+)/);
  if (m && m[1].trim().length > 2) return m[1].trim();
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad/.test(ua)) return 'iPhone';
  return 'Browser';
}

// Is this page itself served by the bridge? Then its address is the bridge address.
export async function probeSameOrigin() {
  if (!/^https?:$/.test(location.protocol) || isNative()) return false;
  try { return (await call(location.origin, '/api/ping', { timeout: 3000 })).app === 'secretary-bridge'; } catch { return false; }
}

export async function pair(ctx, urlInput, code) {
  let url;
  try { url = normalizeUrl(urlInput); } catch { throw new BridgeError('bad-url'); }
  if (!url) throw new BridgeError('bad-url');
  const ping = await call(url, '/api/ping', { timeout: 8000 });
  if (ping.app !== 'secretary-bridge') throw new BridgeError('not-bridge');
  const r = await call(url, '/api/pair', { method: 'POST', body: { code: String(code || '').replace(/\D/g, ''), deviceName: deviceName() } });
  const values = { bridgeUrl: url, bridgeToken: r.token, bridgeDeviceId: r.deviceId, bridgeName: r.name || '' };
  for (const [k, v] of Object.entries(values)) { await db.setSetting(k, v); ctx.settings[k] = v; }
  kickSync();
  return r;
}

// Forgets the computer on this phone. (The computer keeps the phone listed until it is removed there.)
export async function unpair(ctx) {
  for (const k of ['bridgeToken', 'bridgeDeviceId', 'bridgeName', 'bridgeLastBackup']) { await db.setSetting(k, ''); ctx.settings[k] = ''; }
}

export const status = (s) => call(s.bridgeUrl, '/api/status', { token: s.bridgeToken, timeout: 8000 });

// ---------- Issuing ----------
export async function requestIssue(ctx, invoiceId) {
  const inv = await db.get('invoices', invoiceId);
  if (!inv) throw new BridgeError('not-found', tr(ctx.settings, 'Δεν βρέθηκε το τιμολόγιο.', 'Invoice not found.'));
  if (isIssueLocked(inv)) return inv;
  if (!canRequestIssue(inv)) throw new BridgeError('needs-check');
  if (!isConnected(ctx.settings)) throw new BridgeError('not-connected');
  const contact = await db.get('contacts', inv.contactId);
  inv.issue = {
    jobId: db.newId(), status: 'pending', requestedAt: new Date().toISOString(),
    payload: buildInvoicePayload(inv, contact, ctx.settings),
    supersedes: (inv.issue && inv.issue.jobId) || '', needsCheck: false, error: '', lastError: '',
  };
  // Saved before sending: if the phone loses the connection, the same request (same id) is sent again
  // and the computer recognises it — it is never issued twice.
  await db.put('invoices', inv);
  const out = await sendIssue(ctx, inv);
  if (out.issue.status === 'pending' || out.issue.status === 'waiting') kickSync();
  return out;
}

async function sendIssue(ctx, inv) {
  const s = ctx.settings;
  const now = new Date().toISOString();
  let updated;
  try {
    const r = await call(s.bridgeUrl, '/api/jobs', {
      method: 'POST', token: s.bridgeToken, timeout: 60000,
      body: { id: inv.issue.jobId, type: 'issueInvoice', payload: inv.issue.payload, supersedes: inv.issue.supersedes || undefined },
    });
    updated = applyJob(inv, r.job, now);
  } catch (e) {
    if ((e.code === 'previous-active' || e.code === 'previous-needs-check') && e.data && e.data.job) {
      // The earlier request is still alive on the computer (issued, or being checked): follow that one.
      updated = applyJob({ ...inv, issue: { ...inv.issue, supersedes: '' } }, e.data.job, now);
    } else if (['offline', 'unauthorized', 'mixed-content', 'not-connected'].includes(e.code) || /^http-5/.test(e.code) || e.code === 'server-error') {
      updated = { ...inv, issue: { ...inv.issue, lastError: e.code, updatedAt: now } }; // stays pending, sent again later
    } else {
      updated = { ...inv, issue: { ...inv.issue, status: 'failed', needsCheck: false, error: errorText(s, e), updatedAt: now } };
    }
  }
  await db.put('invoices', updated);
  return updated;
}

async function fetchJob(ctx, inv) {
  const s = ctx.settings;
  try {
    const r = await call(s.bridgeUrl, '/api/jobs/' + encodeURIComponent(inv.issue.jobId), { token: s.bridgeToken });
    return applyJob(inv, r.job);
  } catch (e) {
    if (e.code === 'not-found') {
      return applyJob(inv, { status: 'failed', needsCheck: true, error: tr(s, 'Ο υπολογιστής δεν βρίσκει πια αυτό το αίτημα. Έλεγξε στο πρόγραμμα τιμολόγησης αν εκδόθηκε.', 'The computer no longer has this request. Check in the invoicing program whether it was issued.') });
    }
    return { ...inv, issue: { ...inv.issue, lastError: e.code } };
  }
}

// Sends what is pending and asks about what is waiting. Returns what changed.
let syncing = null;
export function syncIssues(ctx, { includeFailed = false, only = null } = {}) {
  if (syncing) return syncing;
  syncing = (async () => {
    const res = { changed: [], pending: 0, offline: false };
    if (!isConnected(ctx.settings)) return res;
    for (const inv of await db.all('invoices')) {
      const is = inv.issue;
      if (!is || (only && inv.id !== only)) continue;
      const ask = is.status === 'waiting' || (includeFailed && is.status === 'failed' && is.needsCheck);
      if (is.status !== 'pending' && !ask) continue;
      const after = is.status === 'pending' ? await sendIssue(ctx, inv) : await fetchJob(ctx, inv);
      if (is.status !== 'pending' && JSON.stringify(after) !== JSON.stringify(inv)) await db.put('invoices', after);
      if (after.issue.status !== is.status || after.number !== inv.number) res.changed.push({ before: inv, after });
      if (['pending', 'waiting'].includes(after.issue.status)) res.pending++;
      if (after.issue.lastError === 'offline') { res.offline = true; break; }
    }
    return res;
  })().finally(() => { syncing = null; });
  return syncing;
}

// Others (the voice) can hear about invoices the computer has just answered for.
const listeners = new Set();
export function onAnnounce(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function announce(ctx, changes) {
  for (const fn of listeners) { try { fn(changes); } catch (e) { console.warn(e); } }
  for (const { after } of changes) {
    const is = after.issue;
    const who = L.contactName(ctx.data.contacts, after.contactId);
    if (is.status === 'done') toast(is.result && is.result.number
      ? tr(ctx.settings, `Εκδόθηκε ${is.result.number} — ${who}`, `Issued ${is.result.number} — ${who}`)
      : tr(ctx.settings, `Παραδόθηκε στο πρόγραμμα τιμολόγησης — ${who}`, `Delivered to the invoicing program — ${who}`));
    else if (is.status === 'failed') toast(tr(ctx.settings, `Δεν εκδόθηκε (${who}): ${is.error}`, `Not issued (${who}): ${is.error}`));
  }
}

// ---------- Background work while the app is open ----------
let kick = null;
export function kickSync() { if (kick) kick(false); }

export function startBridgeSync(ctx) {
  let timer = null;
  const run = async (includeFailed) => {
    clearTimeout(timer);
    if (!isConnected(ctx.settings)) return;
    let r = null;
    try { r = await syncIssues(ctx, { includeFailed }); } catch (e) { console.warn('bridge sync', e); }
    if (r && r.changed.length) { await ctx.refresh(); announce(ctx, r.changed); }
    try { if (await maybeAutoBackup(ctx)) console.info('Backup saved on the computer'); } catch (e) { console.warn('bridge backup', e); }
    if (r && r.pending && !document.hidden) timer = setTimeout(() => run(false), r.offline ? 30000 : 4000);
  };
  kick = run;
  window.addEventListener('online', () => run(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) run(true); });
  run(true);
}

// ---------- Backups and customers ----------
export async function backupToPC(ctx) {
  const s = ctx.settings;
  const data = await db.exportAll();
  const r = await call(s.bridgeUrl, '/api/backup', { method: 'POST', token: s.bridgeToken, body: JSON.stringify(data), timeout: 60000 });
  const now = new Date().toISOString();
  for (const k of ['bridgeLastBackup', 'lastBackup']) { await db.setSetting(k, now); ctx.settings[k] = now; }
  return r;
}

export async function maybeAutoBackup(ctx) {
  const s = ctx.settings;
  if (!isConnected(s) || s.bridgeAutoBackup === false) return false;
  const last = s.bridgeLastBackup ? Date.parse(s.bridgeLastBackup) : 0;
  if (Date.now() - last < 12 * 3600 * 1000) return false;
  const d = ctx.data;
  if (!(d.contacts.length + d.money.length + d.invoices.length + d.reminders.length)) return false;
  await backupToPC(ctx);
  return true;
}

export async function importCustomers(ctx) {
  const s = ctx.settings;
  const r = await call(s.bridgeUrl, '/api/customers', { token: s.bridgeToken, timeout: 30000 });
  const { add, update } = mergeCustomers(ctx.data.contacts, r.customers || [], ctx.today, db.newId);
  for (const c of [...add, ...update]) await db.put('contacts', c);
  return { added: add.length, updated: update.length };
}
