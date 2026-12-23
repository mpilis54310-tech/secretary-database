// Design: templates (colour themes) and the "live" layer of the desktop app —
// moving background, entrance animations, counting numbers and a live clock.
// The choice is saved in settings ('design') and mirrored to localStorage so
// index.html can apply it before the first paint.
import { uiLang } from './i18n.js';

export const TEMPLATES = [
  { id: 'pearl', el: 'Πέρλα', en: 'Pearl', dEl: 'Απαλό ιριδίζον λευκό, ίδιος τόνος παντού.', dEn: 'Soft iridescent white, one tone everywhere.' },
  { id: 'classic', el: 'Κλασικό', en: 'Classic', dEl: 'Ήρεμο πράσινο, το αρχικό. Ακολουθεί φωτεινό / σκοτεινό.', dEn: 'Calm green, the original. Follows light / dark.' },
  { id: 'ocean', el: 'Ωκεανός', en: 'Ocean', dEl: 'Καθαρό μπλε, επαγγελματικό και φρέσκο.', dEn: 'Clean blue, crisp and professional.' },
  { id: 'sunset', el: 'Ηλιοβασίλεμα', en: 'Sunset', dEl: 'Ζεστά πορτοκαλί με βαθύ μωβ.', dEn: 'Warm coral with deep plum.' },
  { id: 'rose', el: 'Τριαντάφυλλο', en: 'Rose', dEl: 'Απαλό ροζ με μπορντό.', dEn: 'Soft blush with burgundy.' },
  { id: 'minimal', el: 'Μινιμάλ', en: 'Minimal', dEl: 'Ασπρόμαυρο, λιτό, χωρίς περιττά.', dEn: 'Black and white, nothing extra.' },
  { id: 'midnight', el: 'Μεσάνυχτα', en: 'Midnight', dEl: 'Σκοτεινό μπλε με βιολετί.', dEn: 'Deep navy with violet.' },
  { id: 'neon', el: 'Neon', en: 'Neon', dEl: 'Μαύρο με κυανό που λάμπει.', dEn: 'Black with glowing cyan.' },
  { id: 'glass', el: 'Γυαλί', en: 'Glass', dEl: 'Διάφανες κάρτες πάνω σε χρώμα που κινείται.', dEn: 'Frosted cards over moving colour.' },
];

// Desktop arrangements: where the menu sits. On phones the app always uses the bottom bar.
export const LAYOUTS = [
  { id: 'left', el: 'Μενού αριστερά', en: 'Menu on the left', dEl: 'Η κλασική διάταξη.', dEn: 'The classic arrangement.' },
  { id: 'right', el: 'Μενού δεξιά', en: 'Menu on the right', dEl: 'Το μενού περνά στην άλλη πλευρά.', dEn: 'The menu moves to the other side.' },
  { id: 'rail', el: 'Στενό μενού', en: 'Slim menu', dEl: 'Μόνο εικονίδια, περισσότερος χώρος.', dEn: 'Icons only, more room.' },
  { id: 'top', el: 'Μενού επάνω', en: 'Menu on top', dEl: 'Οριζόντια μπάρα, σαν ιστοσελίδα.', dEn: 'A horizontal bar, like a website.' },
];

export const DEFAULT_DESIGN = { template: 'pearl', motion: true, numbers: true, ambient: true, clock: true, density: 'comfortable', radius: 'soft', layout: 'left', width: 'normal', dash: 'right', menu: 'color' };

export function normalizeDesign(d) {
  const out = { ...DEFAULT_DESIGN, ...(d && typeof d === 'object' ? d : {}) };
  if (!TEMPLATES.some(t => t.id === out.template)) out.template = DEFAULT_DESIGN.template;
  if (!LAYOUTS.some(l => l.id === out.layout)) out.layout = 'left';
  if (!['normal', 'center', 'wide'].includes(out.width)) out.width = 'normal';
  if (!['right', 'left', 'stack'].includes(out.dash)) out.dash = 'right';
  if (!['color', 'plain'].includes(out.menu)) out.menu = 'color';
  if (!['comfortable', 'compact'].includes(out.density)) out.density = 'comfortable';
  if (!['soft', 'round', 'sharp'].includes(out.radius)) out.radius = 'soft';
  // Saved before the numbers had their own switch: they followed Motion.
  if (d && typeof d === 'object' && d.numbers === undefined && d.motion !== undefined) out.numbers = d.motion;
  for (const k of ['motion', 'numbers', 'ambient', 'clock']) out[k] = !!out[k];
  return out;
}

export function applyDesign(design) {
  const d = normalizeDesign(design);
  const r = document.documentElement;
  r.dataset.template = d.template;
  r.dataset.motion = d.motion ? 'on' : 'off';
  r.dataset.numbers = d.numbers ? 'on' : 'off';
  r.dataset.ambient = d.ambient ? 'on' : 'off';
  r.dataset.clock = d.clock ? 'on' : 'off';
  r.dataset.density = d.density;
  r.dataset.radius = d.radius;
  r.dataset.layout = d.layout;
  r.dataset.width = d.width;
  r.dataset.dash = d.dash;
  r.dataset.menu = d.menu;
  try { localStorage.setItem('secretary-design', JSON.stringify(d)); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const c = getComputedStyle(r).getPropertyValue('--sidebar').trim();
    if (c) meta.setAttribute('content', c);
  }
  return d;
}

export const motionOn = () =>
  document.documentElement.dataset.motion !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Live clock in the top bar ----------
let clockTimer;
export function startClock(getSettings) {
  const el = document.getElementById('liveClock');
  if (!el) return;
  const time = el.querySelector('.clock-time');
  const date = el.querySelector('.clock-date');
  const tick = () => {
    const lang = uiLang(getSettings()) === 'el' ? 'el-GR' : undefined;
    const now = new Date();
    time.textContent = now.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    date.textContent = now.toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' });
  };
  tick();
  clearInterval(clockTimer);
  clockTimer = setInterval(tick, 1000);
}

// ---------- Entrance animation and counting numbers ----------
const lastCounts = new Map();
let enterTimer;

export function animateView(container, { entering, fmt, cards = true }) {
  finishNumbers(container);
  const motion = motionOn();
  if (entering && motion && cards) {
    container.classList.remove('entering');
    void container.offsetWidth; // restart the animation
    container.querySelectorAll('.page-head, .card').forEach((c, i) => c.style.setProperty('--i', Math.min(i, 12)));
    container.classList.add('entering');
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => container.classList.remove('entering'), 1500);
  }
  container.querySelectorAll('[data-count]').forEach(el => {
    const key = el.dataset.countKey || '';
    const to = Number(el.dataset.count) || 0;
    const known = lastCounts.has(key);
    const from = entering ? 0 : (known ? lastCounts.get(key) : to);
    lastCounts.set(key, to);
    if (!numbersOn() || from === to) return;
    if (!entering && motion) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    countUp((e) => { el.textContent = fmt(Math.round(from + (to - from) * e)); }, el, el.textContent);
  });
  if (entering) countNumbers(container, fmt);
}

export const numbersOn = () =>
  document.documentElement.dataset.numbers !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

// The numbers of a text that may count up: money, percentages and, with counts = true, the first
// whole number ("5 contacts", "Unpaid (2)"). Never dates, phones, ΑΦΜ, ΜΑΡΚ or invoice numbers.
// Pure; tested in tests/logic.test.js.
export function findNumbers(text, fmt, { counts = false } = {}) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out = [];
  const [, before, after] = fmt(123456).match(/^(\D*)[\d.,\s]*\d(\D*)$/) || [];
  if (before || after) {
    for (const m of text.matchAll(new RegExp(esc(before) + '\\d(?:[\\d.,\\s]*\\d)?' + esc(after), 'g'))) {
      const value = Number(m[0].replace(/\D/g, ''));
      if (value && fmt(value) === m[0]) out.push({ at: m.index, text: m[0], value, show: fmt });
    }
  }
  const free = (m) => !out.some(x => m.index < x.at + x.text.length && x.at < m.index + m[0].length);
  const whole = (re) => [...text.matchAll(re)].filter(free).map(m => ({ at: m.index, text: m[0], value: Number(m[0]), show: String }))
    .filter(x => x.value && String(x.value) === x.text);
  out.push(...whole(/(?<![\d.,])\d{1,3}(?=\s?%)/g));
  if (counts) out.push(...whole(/(?<![\p{L}\d.,-])\d{1,6}(?![\p{L}\d-]|[.,]\d)/gu).slice(0, 1));
  return out.sort((a, b) => a.at - b.at);
}

// Counts up every number under root. Elements marked data-counts also count their whole numbers.
export function countNumbers(root, fmt) {
  if (!numbersOn()) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found = [];
  while (walker.nextNode() && found.length < 500) {
    const node = walker.currentNode, el = node.parentElement;
    if (!/\d/.test(node.nodeValue) || el.closest('[data-count], .invoice-paper, select, textarea')) continue;
    const list = findNumbers(node.nodeValue, fmt, { counts: !!el.closest('[data-counts]') });
    if (list.length) found.push({ node, list });
  }
  for (const { node, list } of found) {
    const final = node.nodeValue;
    countUp((e) => {
      let s = '', at = 0;
      for (const n of list) { s += final.slice(at, n.at) + n.show(Math.round(n.value * e)); at = n.at + n.text.length; }
      node.nodeValue = s + final.slice(at);
    }, node, final);
  }
}

// Menu badges: count only when their number changes, not on every page.
const lastBadges = new Map();
export function countBadge(el, key, value) {
  const from = lastBadges.get(key) || 0;
  if (numbersOn() && from !== value) countUp((e) => { el.textContent = String(Math.round(from + (value - from) * e)); }, el, String(value));
  lastBadges.set(key, value);
}

// Ends what is still counting under root, so a new count never starts from a half-way number.
const running = new Map(); // node → end()
function finishNumbers(root) {
  for (const [node, end] of [...running]) if (root.contains(node)) end();
}

// Runs draw(0…1), then puts the exact final text back — also when the page is hidden and frames stop.
function countUp(draw, node, final) {
  const start = performance.now();
  const dur = 950;
  let ended = false;
  const end = () => { if (!ended) { ended = true; running.delete(node); node.textContent = final; } };
  running.set(node, end);
  const step = (now) => {
    if (ended || !node.isConnected) return end();
    const p = Math.min(1, Math.max(0, (now - start) / dur));
    if (p === 1) return end();
    draw(1 - Math.pow(1 - p, 3));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  setTimeout(end, dur + 150);
}
