import * as db from './db.js';
import * as L from './logic.js';
import { h, icon, toast } from './ui.js';
import { newMenuItems } from './forms.js';
import { backupNow } from './views/settings.js';
import { setupVoice } from './voice.js';
import { setupCalls } from './call.js';
import { loadNative } from './speech.js';
import { startBridgeSync } from './bridge.js';

import * as today from './views/today.js';
import * as contacts from './views/contacts.js';
import * as money from './views/money.js';
import * as invoices from './views/invoices.js';
import * as reminders from './views/reminders.js';
import * as settings from './views/settings.js';
import * as search from './views/search.js';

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
  voiceLang: 'auto',
  voiceSpeak: true,
  voiceConsent: false,
  wakeWord: false,       // listen for «Γραμματέα» while the app is open (js/speech.js)
  listenOnOpen: false,   // start listening as soon as the app opens ("Hey Google, open Secretary")
  callTime: '',          // daily call 'HH:MM' (js/call.js); '' = off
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

const NAV = [
  { key: 'today', label: 'Today', icon: 'today' },
  { key: 'contacts', label: 'Contacts', icon: 'contacts' },
  { key: 'money', label: 'Money', icon: 'money' },
  { key: 'invoices', label: 'Invoices', icon: 'invoices' },
  { key: 'reminders', label: 'Reminders', icon: 'reminders' },
  { key: 'settings', label: 'Settings', icon: 'settings', desktopOnly: true },
];

const VIEWS = { today, contacts, money, invoices, reminders, settings, search };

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
  nav.replaceChildren(...NAV.map(n => h('a', { href: '#/' + n.key, class: n.key === active ? 'active' : '', 'aria-current': n.key === active ? 'page' : null },
    icon(n.icon), n.label, counts[n.key] ? h('span', { class: 'count', title: 'Needs attention' }, counts[n.key]) : null)));
  bottom.replaceChildren(...NAV.filter(n => !n.desktopOnly).map(n => h('a', { href: '#/' + n.key, class: n.key === active ? 'active' : '', 'aria-current': n.key === active ? 'page' : null },
    icon(n.icon), n.label, counts[n.key] ? h('span', { class: 'count' }, counts[n.key]) : null)));
  document.getElementById('brandName').textContent = ctx.settings.businessName || 'Secretary';
}

function renderBanner() {
  const el = document.getElementById('banner');
  const hasData = ctx.data.contacts.length + ctx.data.money.length + ctx.data.invoices.length + ctx.data.reminders.length > 0;
  const last = ctx.settings.lastBackup;
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  if (!hasData || (days !== null && days < 7)) { el.replaceChildren(); return; }
  const msg = days === null
    ? 'You haven’t made a backup yet. Your data lives only in this browser — a backup file keeps it safe.'
    : `Your last backup was ${days} days ago.`;
  el.replaceChildren(h('div', { class: 'banner', role: 'status' }, icon('alert'), msg,
    h('button', { class: 'btn small', onclick: () => backupNow(ctx) }, icon('download'), 'Back up now')));
}

let renderToken = 0;
async function render() {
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
    fresh.replaceChildren(h('div', { class: 'card card-pad' }, h('h2', null, 'Something went wrong'), h('p', { class: 'muted' }, String(e.message || e))));
  }
  if (token !== renderToken) return;
  container.replaceChildren(fresh);
  const label = activeKey === 'today' ? '' : activeKey === 'search' ? 'Search' : NAV.find(n => n.key === activeKey).label;
  const title = (label ? label + ' · ' : '') + (ctx.settings.businessName || 'Secretary');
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
      h('h2', null, 'Secretary can’t store data in this browser'),
      h('p', { class: 'muted' }, 'Private or incognito windows sometimes block storage. Please open Secretary in a normal browser window.')));
    return;
  }
  applyTheme(ctx.settings.theme);
  setupTopbar();
  await loadNative();
  setupVoice(ctx);
  setupCalls(ctx);
  startBridgeSync(ctx);
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#/search')) document.getElementById('searchInput').value = '';
    render();
    window.scrollTo(0, 0);
  });
  render();
}

window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('Something went wrong: ' + (e.reason?.message || e.reason)); });
start();
