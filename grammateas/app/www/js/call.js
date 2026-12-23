// The secretary "calls" you: a ringing screen at the daily call time, and for reminders that have a time.
// In the phone app the call arrives as a notification at the right moment even when the app is closed
// (@capacitor/local-notifications); tapping it answers. In a browser it rings while the app is open.
import * as db from './db.js';
import { h, icon, toast } from './ui.js';
import { tr, uiLang } from './i18n.js';
import { dueCalls, dailyCallDue, urgentItems, inCallHours } from './briefing.js';
import { isNative, plugin } from './speech.js';
import { converse } from './voice.js';
import { isLocked } from './lock.js';

const CHANNEL = 'secretary-calls';
const DAILY_ID = 7001;
const URGENT_ID = 7002;
const REM_BASE = 100000, REM_RANGE = 900000000;
const RUNG_KEY = 'secretary-rung';
const pad = (n) => String(n).padStart(2, '0');
const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// ---------- Ringing ----------
let overlay = null, tone = null;

function startRingtone() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const ac = new AC();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const gain = ac.createGain();
      gain.gain.value = 0;
      gain.connect(ac.destination);
      const a = ac.createOscillator(), b = ac.createOscillator();
      a.frequency.value = 440; b.frequency.value = 480;
      a.connect(gain); b.connect(gain);
      a.start(); b.start();
      const t0 = ac.currentTime + 0.05;
      for (let i = 0; i < 10; i++) {
        const s = t0 + i * 4;
        gain.gain.setValueAtTime(0.12, s); gain.gain.setValueAtTime(0, s + 1.2);
        gain.gain.setValueAtTime(0.12, s + 1.5); gain.gain.setValueAtTime(0, s + 2.7);
      }
      tone = { stop: () => { try { a.stop(); b.stop(); ac.close(); } catch {} } };
    }
  } catch {}
  if (canVibrate()) { try { navigator.vibrate([900, 300, 900, 1900, 900, 300, 900, 1900, 900, 300, 900]); } catch {} }
}

// Browsers refuse to vibrate before the person has touched the page.
const canVibrate = () => !!navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive);

function stopRingtone() {
  if (tone) { tone.stop(); tone = null; }
  if (canVibrate()) { try { navigator.vibrate(0); } catch {} }
}

export const isRinging = () => !!overlay;

// info: { kind: 'daily' }, { kind: 'reminder', id } or { kind: 'urgent' }
export function ring(ctx, info = { kind: 'daily' }) {
  if (overlay) return;
  const t = (el, en) => tr(ctx.settings, el, en);
  const r = info.kind === 'reminder' ? ctx.data.reminders.find(x => x.id === info.id) : null;
  if (info.kind === 'reminder' && !r) return;
  const urgent = info.kind === 'urgent' ? urgentItems(ctx.data, ctx.today, uiLang(ctx.settings)) : null;
  if (urgent && !urgent.length) return;
  // Locked: it still rings, but says nothing about what — answering asks for the PIN first.
  const topic = isLocked() ? t('Ξεκλείδωσε για να δεις', 'Unlock to see')
    : r ? r.title
    : urgent ? `${urgent[0].title}${urgent.length > 1 ? t(` και άλλα ${urgent.length - 1}`, ` and ${urgent.length - 1} more`) : ''}`
    : t('Ενημέρωση της ημέρας', 'Your daily briefing');
  let timer = null;
  const end = () => { clearTimeout(timer); stopRingtone(); if (overlay) overlay.remove(); overlay = null; };
  const answer = h('button', { class: 'call-btn answer', type: 'button', onclick: () => { end(); converse(info); } }, icon('phone'), h('span', null, t('Απάντηση', 'Answer')));
  const decline = h('button', { class: 'call-btn decline', type: 'button', onclick: end }, icon('phone'), h('span', null, t('Απόρριψη', 'Decline')));
  overlay = h('div', { class: 'call-overlay' + (urgent ? ' urgent' : ''), role: 'alertdialog', 'aria-modal': 'true', 'aria-label': t('Εισερχόμενη κλήση από τον Γραμματέα', 'Incoming call from Secretary') },
    h('div', { class: 'call-card' },
      h('div', { class: 'call-avatar', 'aria-hidden': 'true' }, urgent ? '!' : t('Γ', 'S')),
      h('div', { class: 'call-name' }, t('Γραμματέας', 'Secretary')),
      h('div', { class: 'call-sub' }, urgent ? t('Επείγουσα κλήση', 'Urgent call') : t('Εισερχόμενη κλήση', 'Incoming call')),
      h('div', { class: 'call-topic' }, topic),
      h('div', { class: 'call-buttons' }, decline, answer)));
  document.body.appendChild(overlay);
  answer.focus();
  startRingtone();
  timer = setTimeout(() => {
    end();
    toast(urgent
      ? t(`Αναπάντητη επείγουσα κλήση: ${topic}`, `Missed urgent call: ${topic}`)
      : t('Αναπάντητη κλήση από τον Γραμματέα. Πες «ενημέρωσέ με» όποτε θέλεις.', 'Missed call from Secretary. Say “brief me” any time.'));
  }, 40000);
}

// ---------- Urgent pending items ----------
// Each urgent item calls once a day, inside the chosen hours; new urgent items call again.
const URGENT_KEY = 'secretary-urgent-rung';
function loadUrgent(today) {
  try { const o = JSON.parse(localStorage.getItem(URGENT_KEY) || '{}'); return new Set(o.date === today ? o.keys : []); } catch { return new Set(); }
}
function saveUrgent(today, set) {
  try { localStorage.setItem(URGENT_KEY, JSON.stringify({ date: today, keys: [...set] })); } catch {}
}

function urgentTick(ctx) {
  const s = ctx.settings;
  if (s.urgentCalls === false || overlay || document.hidden || document.querySelector('dialog[open]')) return false;
  if (!inCallHours(nowHM(), s.urgentFrom || '09:00', s.urgentTo || '21:00')) return false;
  const items = urgentItems(ctx.data, ctx.today, uiLang(s));
  const rung = loadUrgent(ctx.today);
  if (!items.some(x => !rung.has(x.key))) return false;
  for (const x of items) rung.add(x.key);
  saveUrgent(ctx.today, rung);
  ring(ctx, { kind: 'urgent' });
  return true;
}

// For Settings: ring now, to hear what an urgent call sounds like.
export function testUrgentCall(ctx) {
  if (!urgentItems(ctx.data, ctx.today).length) {
    toast(tr(ctx.settings, 'Δεν υπάρχει τώρα κάτι επείγον — όταν υπάρξει, θα σε πάρει.', 'Nothing is urgent right now — when something is, it will call you.'));
    return;
  }
  ring(ctx, { kind: 'urgent' });
}

// ---------- When to ring (browser: while the app is open) ----------
function loadRung(today) {
  try { const o = JSON.parse(localStorage.getItem(RUNG_KEY) || '{}'); return new Set(o.date === today ? o.keys : []); } catch { return new Set(); }
}
function saveRung(today, set) {
  try { localStorage.setItem(RUNG_KEY, JSON.stringify({ date: today, keys: [...set] })); } catch {}
}

async function tick(ctx) {
  if (document.hidden || overlay || document.querySelector('dialog[open]')) return;
  const s = ctx.settings, today = ctx.today, now = nowHM();
  if (dailyCallDue(s.callTime, s.lastCallDate, today, now)) {
    s.lastCallDate = today;
    await db.setSetting('lastCallDate', today);
    ring(ctx, { kind: 'daily' });
    return;
  }
  const rung = loadRung(today);
  const due = dueCalls(ctx.data.reminders, today, now, rung);
  if (due.length) {
    const r = due[0];
    rung.add(`${r.id}@${r.due}T${r.time}`);
    saveRung(today, rung);
    ring(ctx, { kind: 'reminder', id: r.id });
    return;
  }
  urgentTick(ctx);
}

// ---------- Phone app: notifications scheduled ahead ----------
function reminderNotifId(id) {
  let x = 0;
  for (const ch of String(id)) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return REM_BASE + (x % REM_RANGE);
}

async function syncNotifications(ctx) {
  const LN = plugin('LocalNotifications');
  if (!LN) return;
  const perm = await LN.checkPermissions();
  if (perm.display !== 'granted') return;
  const t = (el, en) => tr(ctx.settings, el, en);
  const want = [];
  if (ctx.settings.callTime) {
    const [hour, minute] = ctx.settings.callTime.split(':').map(Number);
    want.push({ id: DAILY_ID, title: t('Γραμματέας', 'Secretary'), body: t('Σε καλεί για την ενημέρωση της ημέρας — πάτα για να απαντήσεις.', 'Calling with your daily briefing — tap to answer.'),
      channelId: CHANNEL, schedule: { on: { hour, minute }, allowWhileIdle: true }, extra: { kind: 'daily' } });
  }
  const now = Date.now(), horizon = now + 30 * 86400000;
  for (const r of ctx.data.reminders) {
    if (r.done || !r.due || !r.time) continue;
    const at = new Date(`${r.due}T${r.time}:00`);
    if (Number.isNaN(at.getTime()) || at.getTime() <= now || at.getTime() > horizon) continue;
    want.push({ id: reminderNotifId(r.id), title: t('Γραμματέας — υπενθύμιση', 'Secretary — reminder'), body: r.title,
      channelId: CHANNEL, schedule: { at, allowWhileIdle: true }, extra: { kind: 'reminder', id: r.id } });
    if (want.length >= 60) break;
  }
  // Urgent items: the next time the call hours open, if anything will still be urgent then.
  if (ctx.settings.urgentCalls !== false) {
    const [fh, fm] = String(ctx.settings.urgentFrom || '09:00').split(':').map(Number);
    const at = new Date(); at.setHours(fh, fm || 0, 0, 0);
    if (at.getTime() <= now + 60000) at.setDate(at.getDate() + 1);
    const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
    const items = urgentItems(ctx.data, day, uiLang(ctx.settings));
    if (items.length) want.push({ id: URGENT_ID, title: t('Γραμματέας — επείγον', 'Secretary — urgent'),
      body: items.length === 1 ? `${items[0].title} — ${items[0].why}` : t(`${items.length} επείγουσες εκκρεμότητες — πάτα για να απαντήσεις.`, `${items.length} urgent items — tap to answer.`),
      channelId: CHANNEL, schedule: { at, allowWhileIdle: true }, extra: { kind: 'urgent' } });
  }
  const pend = await LN.getPending();
  const old = (pend.notifications || []).filter(n => n.id === DAILY_ID || n.id === URGENT_ID || (n.id >= REM_BASE && n.id < REM_BASE + REM_RANGE));
  if (old.length) await LN.cancel({ notifications: old.map(n => ({ id: n.id })) });
  if (want.length) await LN.schedule({ notifications: want });
}

let syncTimer = null;
export function rescheduleCalls(ctx) {
  if (!isNative()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNotifications(ctx).catch(e => console.warn('calls', e)), 1200);
}

// For Settings: may the phone show the calls? 'granted' | 'denied' | 'prompt' | 'web' | 'missing'
export async function callPermission() {
  if (!isNative()) return 'web';
  const LN = plugin('LocalNotifications');
  if (!LN) return 'missing';
  try { return (await LN.checkPermissions()).display; } catch { return 'missing'; }
}

export async function askCallPermission(ctx) {
  const LN = plugin('LocalNotifications');
  if (!LN) return 'missing';
  const p = await LN.requestPermissions();
  if (p.display === 'granted') {
    // Android 12+: exact alarms are a separate switch in the system settings.
    try {
      if (LN.checkExactNotificationSetting) {
        const ex = await LN.checkExactNotificationSetting();
        if (ex && ex.exact_alarm && ex.exact_alarm !== 'granted' && LN.changeExactNotificationSetting) await LN.changeExactNotificationSetting();
      }
    } catch {}
    rescheduleCalls(ctx);
  }
  return p.display;
}

async function setupNative(ctx) {
  const LN = plugin('LocalNotifications');
  if (!LN) return;
  try {
    if (LN.createChannel) await LN.createChannel({ id: CHANNEL, name: tr(ctx.settings, 'Κλήσεις Γραμματέα', 'Secretary calls'),
      description: tr(ctx.settings, 'Η καθημερινή ενημέρωση και οι υπενθυμίσεις με ώρα', 'The daily briefing and reminders with a time'), importance: 5, visibility: 1, vibration: true });
  } catch (e) { console.warn('channel', e); }
  const fromExtra = (ex) => (ex && ex.kind === 'reminder' ? { kind: 'reminder', id: ex.id } : ex && ex.kind === 'urgent' ? { kind: 'urgent' } : { kind: 'daily' });
  // Tapped: the call is answered.
  LN.addListener('localNotificationActionPerformed', async (a) => {
    const info = fromExtra(a && a.notification && a.notification.extra);
    if (info.kind === 'daily') { ctx.settings.lastCallDate = ctx.today; await db.setSetting('lastCallDate', ctx.today); }
    setTimeout(() => converse(info), 400);
  });
  // Arrived while the app is on screen: ring inside the app.
  LN.addListener('localNotificationReceived', (n) => { if (!document.hidden) ring(ctx, fromExtra(n && n.extra)); });
  // Whenever the data changes, the schedule follows.
  const refresh = ctx.refresh;
  ctx.refresh = async function () { await refresh.call(ctx); rescheduleCalls(ctx); };
  rescheduleCalls(ctx);
}

export function setupCalls(ctx) {
  const params = new URLSearchParams(location.search);
  if (params.has('call')) {
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => converse({ kind: 'daily' }), 700);
  }
  if (isNative()) {
    setupNative(ctx);
    // The phone app rings for urgent items while it is open.
    setInterval(() => urgentTick(ctx), 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => urgentTick(ctx), 2500); });
    setTimeout(() => urgentTick(ctx), 6000);
    return;
  }
  setInterval(() => tick(ctx), 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => tick(ctx), 1500); });
  setTimeout(() => tick(ctx), 4000);
}
