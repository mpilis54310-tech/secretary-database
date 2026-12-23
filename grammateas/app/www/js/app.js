import * as db from './db.js';
import * as L from './logic.js';
import { h, icon, toast } from './ui.js';
import { newMenuItems } from './forms.js';
import { backupNow } from './views/settings.js';
import { setupVoice } from './voice.js';
import { setupCalls } from './call.js';
import { setupLock, isLocked, hasPin, lockNow, rearm as rearmLock } from './lock.js';
import { loadNative } from './speech.js';
import { startBridgeSync } from './bridge.js';
import { applyDesign, animateView, countBadge, startClock } from './design.js';
import { t, uiLang, setI18nSettings, locale } from './i18n.js';

import * as today from './views/today.js';
import * as contacts from './views/contacts.js';
import * as money from './views/money.js';
import * as invoices from './views/invoices.js';
import * as reminders from './views/reminders.js';
import * as settings from './views/settings.js';
import * as search from './views/search.js';
import * as design from './views/design.js';

export const DEFAULT_SETTINGS = {
  businessName: '',
  ownerName: '',
  address: '',
  email: '',
  phone: '',
  taxId: '',
  logo: '',
  currency: 'EUR',
  dueDays: 14,
  vatRate: 24,
  pricesIncludeVat: false,
  invoiceNotes: 'Thank you for your business.',
  incomeCategories: ['Sales', 'Services', 'Consulting', 'Other income'],
  expenseCategories: ['Rent', 'Salaries', 'Supplies', 'Travel', 'Marketing', 'Utilities', 'Software', 'Taxes', 'Other'],
  lastBackup: '',
  theme: 'system',
  appLang: 'auto',       // 'el', 'en' or 'auto' (js/i18n.js)
  design: null,         // template + live options (js/design.js)
  voiceLang: 'auto',
  voiceSpeak: true,
  voiceConsent: false,
  wakeWord: false,       // listen for «Γραμματέα» while the app is open (js/speech.js)
  listenOnOpen: false,   // start listening as soon as the app opens ("Hey Google, open Secretary")
  voiceName: '',         // the voice that reads answers; '' = the clearest one found (js/speech.js)
  voiceRate: 0.95,       // speaking speed: a touch slower than normal is easier to follow
  voiceEngine: 'browser', // 'browser' or 'azure' (natural Azure Neural voices, js/speech.js)
  azureKey: '',          // Azure Speech key — kept on this device only, never in backups (db.js)
  azureRegion: 'westeurope',
  azureVoiceEl: 'el-GR-AthinaNeural',
  azureVoiceEn: 'en-US-AvaMultilingualNeural',
  callTime: '',          // daily call 'HH:MM' (js/call.js); '' = off
  lockPinHash: '',       // PIN lock (js/lock.js): only a salted hash, never the PIN
  lockSalt: '',
  lockAlgo: '',
  lockMinutes: 5,        // locks by itself after this many idle minutes
  lockFails: 0,
  lockUntil: 0,
  urgentCalls: true,     // ring by itself for urgent pending items (js/call.js)
  urgentFrom: '09:00',   // …only between these hours
  urgentTo: '21:00',
  lastCallDate: '',
  // Office computer (bridge) — see js/bridge.js
  bridgeUrl: '',
  bridgeToken: '',
  bridgeDeviceId: '',
  bridgeName: '',
  bridgeAutoBackup: true,
  bridgeLastBackup: '',
  invoiceSeries: '',
};

// `color` gives each menu item its own icon colour (see .nav-ico in styles.css).
const NAV = [
  { key: 'today', el: 'Σήμερα', en: 'Today', icon: 'today', color: '#f5a524' },
  { key: 'contacts', el: 'Επαφές', en: 'Contacts', icon: 'contacts', color: '#3b82f6' },
  { key: 'money', el: 'Χρήματα', en: 'Money', icon: 'money', color: '#10b981' },
  { key: 'invoices', el: 'Τιμολόγια', en: 'Invoices', icon: 'invoices', color: '#8b5cf6' },
  { key: 'reminders', el: 'Υπενθυμίσεις', en: 'Reminders', icon: 'reminders', color: '#f43f5e' },
  { key: 'design', el: 'Design', en: 'Design', icon: 'design', color: '#ec4899', desktopOnly: true },
  { key: 'settings', el: 'Ρυθμίσεις', en: 'Settings', icon: 'settings', color: '#64748b', desktopOnly: true },
];
const navLabel = (n) => t(n.el, n.en);

// ---------- Live menu: a highlight that slides to the open page, and a soft light that follows the mouse ----------
const navIndicator = h('span', { class: 'nav-indicator', 'aria-hidden': 'true' });
let navPlaced = false;

function placeNavIndicator() {
  const nav = document.getElementById('nav');
  const a = nav.querySelector('a.active');
  if (!a || !a.offsetParent) { navIndicator.style.opacity = '0'; return; }
  const first = !navPlaced;
  if (first) navIndicator.style.transition = 'none';
  navIndicator.style.setProperty('--active-c', a.style.getPropertyValue('--c'));
  Object.assign(navIndicator.style, {
    opacity: '1', width: a.offsetWidth + 'px', height: a.offsetHeight + 'px',
    transform: `translate(${a.offsetLeft}px, ${a.offsetTop}px)`,
  });
  if (first) { void navIndicator.offsetWidth; navIndicator.style.transition = ''; navPlaced = true; }
}

function setupLiveMenu() {
  const nav = document.getElementById('nav');
  const sidebar = document.querySelector('.sidebar');
  nav.classList.add('has-indicator', 'nav-intro');
  setTimeout(() => nav.classList.remove('nav-intro'), 1400);
  new ResizeObserver(() => placeNavIndicator()).observe(nav);
  new MutationObserver(() => requestAnimationFrame(placeNavIndicator))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-layout', 'data-density'] });
  sidebar.addEventListener('pointermove', (e) => {
    const r = sidebar.getBoundingClientRect();
    sidebar.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    sidebar.style.setProperty('--my', (e.clientY - r.top) + 'px');
  });
}

const VIEWS = { today, contacts, money, invoices, reminders, design, settings, search };

const ctx = {
  data: { contacts: [], money: [], invoices: [], reminders: [] },
  settings: { ...DEFAULT_SETTINGS },
  get today() { return L.todayStr(); },
  fmt(cents) { return L.formatMoney(cents, ctx.settings.currency); },
  go(hash) { if (location.hash === hash) render(); else location.hash = hash; },
  async refresh() { await load(); render(); },
};

async function load() {
  const all = await db.loadAll();
  ctx.data = { contacts: all.contacts, money: all.money, invoices: all.invoices, reminders: all.reminders };
  const s = { ...DEFAULT_SETTINGS };
  for (const row of all.settings) s[row.id] = row.value;
  ctx.settings = s;
  applyLanguage();
  ctx.data.contacts.sort((a, b) => a.name.localeCompare(b.name));
}

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const params = Object.fromEntries(new URLSearchParams(query));
  return { view: parts[0] || 'today', parts: parts.slice(1), params };
}

function badgeCounts() {
  const t = ctx.today;
  const overdueInv = ctx.data.invoices.filter(i => L.invoiceStatus(i, t) === 'overdue').length;
  const b = L.remindersBuckets(ctx.data.reminders, t);
  return { invoices: overdueInv, reminders: b.overdue.length + b.today.length };
}

function renderNav(active) {
  const counts = badgeCounts();
  const nav = document.getElementById('nav');
  const bottom = document.getElementById('bottomNav');
  const attention = t('Θέλει προσοχή', 'Needs attention');
  nav.replaceChildren(navIndicator, ...NAV.map((n, i) => h('a', { href: '#/' + n.key, class: n.key === active ? 'active' : '', 'aria-current': n.key === active ? 'page' : null, title: navLabel(n), style: `--c: ${n.color}; --i: ${i}` },
    h('span', { class: 'nav-ico' }, icon(n.icon)), h('span', { class: 'nav-label' }, navLabel(n)), counts[n.key] ? h('span', { class: 'count', title: attention }, counts[n.key]) : null)));
  requestAnimationFrame(placeNavIndicator);
  bottom.replaceChildren(...NAV.filter(n => !n.desktopOnly).map(n => h('a', { href: '#/' + n.key, class: n.key === active ? 'active' : '', 'aria-current': n.key === active ? 'page' : null },
    icon(n.icon), navLabel(n), counts[n.key] ? h('span', { class: 'count' }, counts[n.key]) : null)));
  for (const root of [nav, bottom]) {
    for (const n of NAV) {
      const badge = root.querySelector(`a[href="#/${n.key}"] .count`);
      if (badge) countBadge(badge, root.id + n.key, counts[n.key]);
    }
  }
  // On a phone Design and Settings are buttons in the top bar.
  for (const [id, key] of [['designLink', 'design'], ['settingsLink', 'settings']]) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.toggle('active', key === active);
    if (key === active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  }
  document.getElementById('brandName').textContent = ctx.settings.businessName || appName();
}

const appName = () => t('Γραμματέας', 'Secretary');

// ---------- Language ----------
// Point i18n and number/date formatting at the current settings, and translate the fixed parts of the page.
function applyLanguage() {
  setI18nSettings(ctx.settings);
  L.setLocale(locale());
  const set = (sel, fn) => { const el = document.querySelector(sel); if (el) fn(el); };
  set('.brand-sub', el => { el.textContent = t('Η επιχείρησή σου, οργανωμένη', 'Your business, organized'); });
  set('#searchInput', el => { el.placeholder = t('Αναζήτηση σε επαφές, τιμολόγια, χρήματα…', 'Search contacts, invoices, money…'); el.setAttribute('aria-label', t('Αναζήτηση', 'Search')); });
  set('.privacy-note', el => { el.textContent = t('🔒 Τα δεδομένα σου μένουν σε αυτόν τον υπολογιστή.', '🔒 Your data stays on this computer.'); });
  set('#newBtn span', el => { el.textContent = t('Νέο', 'New'); });
  set('#voiceBtn', el => { const l = t('Φωνητική εντολή (V)', 'Voice command (V)'); el.title = l; el.setAttribute('aria-label', l); });
  set('#settingsLink', el => { const l = t('Ρυθμίσεις', 'Settings'); el.title = l; el.setAttribute('aria-label', l); });
  set('.sidebar', el => el.setAttribute('aria-label', t('Κύριο μενού', 'Main navigation')));
  set('#langBtn', el => {
    const lang = uiLang(ctx.settings);
    el.querySelector('.lang-code').textContent = lang === 'el' ? 'ΕΛ' : 'EN';
    const l = lang === 'el' ? 'Αλλαγή γλώσσας σε English' : 'Switch language to Ελληνικά';
    el.title = l; el.setAttribute('aria-label', l);
  });
}

export async function setAppLanguage(lang) {
  await db.setSetting('appLang', lang);
  ctx.settings.appLang = lang;
  applyLanguage();
  render();
}

function renderBanner() {
  const el = document.getElementById('banner');
  const hasData = ctx.data.contacts.length + ctx.data.money.length + ctx.data.invoices.length + ctx.data.reminders.length > 0;
  const last = ctx.settings.lastBackup;
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  if (!hasData || (days !== null && days < 7)) { el.replaceChildren(); return; }
  const msg = days === null
    ? t('Δεν έχεις κρατήσει ακόμα αντίγραφο ασφαλείας. Τα δεδομένα σου υπάρχουν μόνο σε αυτόν τον browser — ένα αρχείο αντιγράφου τα προστατεύει.',
      'You haven’t made a backup yet. Your data lives only in this browser — a backup file keeps it safe.')
    : t(`Το τελευταίο αντίγραφο ασφαλείας έγινε πριν από ${days} μέρες.`, `Your last backup was ${days} days ago.`);
  el.replaceChildren(h('div', { class: 'banner', role: 'status' }, icon('alert'), msg,
    h('button', { class: 'btn small', onclick: () => backupNow(ctx) }, icon('download'), t('Αντίγραφο τώρα', 'Back up now'))));
}

let renderToken = 0;
let lastRouteKey = '';
async function render() {
  if (isLocked()) return; // nothing is drawn behind the lock screen
  const lockBtn = document.getElementById('lockBtn');
  if (lockBtn) { lockBtn.hidden = !hasPin(ctx.settings); lockBtn.setAttribute('aria-label', t('Κλείδωμα τώρα', 'Lock now')); lockBtn.title = t('Κλείδωμα τώρα', 'Lock now'); }
  rearmLock();
  const token = ++renderToken;
  const route = parseRoute();
  const mod = VIEWS[route.view] || today;
  const activeKey = VIEWS[route.view] ? route.view : 'today';
  renderNav(activeKey);
  renderBanner();
  const container = document.getElementById('view');
  const fresh = h('div');
  try {
    await mod.render(fresh, ctx, route);
  } catch (e) {
    console.error(e);
    fresh.replaceChildren(h('div', { class: 'card card-pad' }, h('h2', null, t('Κάτι πήγε στραβά', 'Something went wrong')), h('p', { class: 'muted' }, String(e.message || e))));
  }
  if (token !== renderToken) return;
  container.replaceChildren(fresh);
  const routeKey = route.view + '/' + route.parts.join('/');
  animateView(container, { entering: routeKey !== lastRouteKey, fmt: ctx.fmt });
  lastRouteKey = routeKey;
  const label = activeKey === 'today' ? '' : activeKey === 'search' ? t('Αναζήτηση', 'Search') : navLabel(NAV.find(n => n.key === activeKey));
  const title = (label ? label + ' · ' : '') + (ctx.settings.businessName || appName());
  document.title = title;
}

function setupTopbar() {
  const form = document.getElementById('searchForm');
  const input = document.getElementById('searchInput');
  let timer;
  form.addEventListener('submit', e => { e.preventDefault(); ctx.go('#/search?q=' + encodeURIComponent(input.value.trim())); });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const q = input.value.trim();
      if (q) ctx.go('#/search?q=' + encodeURIComponent(q));
    }, 250);
  });

  const btn = document.getElementById('newBtn');
  const menu = document.getElementById('newMenu');
  const closeMenu = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menu.hidden) return closeMenu();
    menu.replaceChildren(...newMenuItems(ctx).map(item => h('button', { type: 'button', onclick: () => { closeMenu(); item.run(); } }, icon(item.icon), item.label)));
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    menu.querySelector('button').focus();
  });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) closeMenu(); });

  // Language switch: one click flips Ελληνικά ↔ English.
  document.getElementById('langBtn').addEventListener('click', () => setAppLanguage(uiLang(ctx.settings) === 'el' ? 'en' : 'el'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) {
      e.preventDefault(); input.focus();
    }
  });
}

export function applyTheme(theme) {
  try { localStorage.setItem('secretary-theme', theme); } catch {}
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

async function start() {
  try {
    await db.openDB();
    await load();
  } catch (e) {
    document.getElementById('view').replaceChildren(h('div', { class: 'card card-pad' },
      h('h2', null, t('Ο Γραμματέας δεν μπορεί να αποθηκεύσει δεδομένα σε αυτόν τον browser', 'Secretary can’t store data in this browser')),
      h('p', { class: 'muted' }, t('Τα ιδιωτικά παράθυρα (incognito) μερικές φορές μπλοκάρουν την αποθήκευση. Άνοιξε την εφαρμογή σε κανονικό παράθυρο.', 'Private or incognito windows sometimes block storage. Please open Secretary in a normal browser window.'))));
    return;
  }
  applyTheme(ctx.settings.theme);
  applyDesign(ctx.settings.design);
  startClock(() => ctx.settings);
  setupTopbar();
  setupLiveMenu();
  setupLock(ctx, { render });
  document.getElementById('lockBtn')?.addEventListener('click', lockNow);
  await loadNative();
  setupVoice(ctx);
  setupCalls(ctx);
  startBridgeSync(ctx);
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#/search')) document.getElementById('searchInput').value = '';
    render();
    window.scrollTo(0, 0);
  });
  // Live: when the day (or, on Today, the hour) turns, redraw so dates, overdue items and the greeting stay current.
  let lastDay = ctx.today, lastHour = new Date().getHours();
  setInterval(() => {
    const day = ctx.today, hour = new Date().getHours();
    const onToday = parseRoute().view === 'today';
    if (day !== lastDay || (onToday && hour !== lastHour)) render();
    lastDay = day; lastHour = hour;
  }, 30000);
  render();
}

window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast(t('Κάτι πήγε στραβά: ', 'Something went wrong: ') +(e.reason?.message || e.reason)); });
start();
