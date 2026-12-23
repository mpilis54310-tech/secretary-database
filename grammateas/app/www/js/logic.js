// Pure business logic. No DOM, no storage — easy to test.
// Money is always integer cents. Dates are 'YYYY-MM-DD' strings.

export const STORES = ['contacts', 'money', 'invoices', 'reminders', 'settings'];

// Greek and English ways of writing money both work: "12,50" = "12.50", "1.250,50" = "1,250.50",
// "1,250" and "1.250.000" are thousands. (Before, every comma was dropped, so "12,50" became 1250.)
export function parseAmount(str) {
  if (str === null || str === undefined) return null;
  let s = String(str).replace(/\s/g, '').replace(/^[^\d.,\-]+/, '').replace(/[^\d.,]+$/, '');
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Both: the last one is the decimal point.
    const dec = lastDot > lastComma ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    if (parts.length === 2 && /^\d{1,2}$/.test(parts[1])) s = parts.join('.');
    else if (parts.slice(1).every(p => /^\d{3}$/.test(p))) s = parts.join('');
    else return null;
  } else if (s.split('.').length > 2) {
    const parts = s.split('.');
    if (parts.slice(1).every(p => /^\d{3}$/.test(p))) s = parts.join(''); else return null;
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s) * (neg ? -1 : 1);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7));
}

// Locale for dates and money; set from the app language (js/i18n.js). undefined = the browser's.
let LOCALE;
export function setLocale(l) { LOCALE = l || undefined; }

export function formatMoney(cents, currency = 'USD') {
  const value = (cents || 0) / 100;
  try {
    return new Intl.NumberFormat(LOCALE, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function centsToInput(cents) {
  return cents === null || cents === undefined ? '' : (cents / 100).toFixed(2);
}

// VAT for one amount. Integer cents in, integer cents out; net + vat === gross always.
export function splitVat(amountCents, rate = 0, includesVat = false) {
  const a = Math.round(Number(amountCents) || 0);
  const r = Number(rate) || 0;
  if (includesVat) {
    const net = Math.round(a * 100 / (100 + r));
    return { net, vat: a - net, gross: a };
  }
  const vat = Math.round(a * r / 100);
  return { net: a, vat, gross: a + vat };
}

// Lines with VAT worked out line by line (the way myDATA sums an invoice).
// Invoices made before VAT existed in the app have no vatRate, so they keep their old totals.
export function invoiceLines(inv) {
  const rate = Number(inv.vatRate) || 0;
  const incl = !!inv.pricesIncludeVat;
  return (inv.items || []).map(it => {
    const qty = Number(it.qty) || 0;
    const priceCents = it.priceCents || 0;
    const amountCents = Math.round(qty * priceCents);
    const v = splitVat(amountCents, rate, incl);
    return { desc: it.desc, qty, priceCents, amountCents, vatRate: rate, netCents: v.net, vatCents: v.vat, grossCents: v.gross };
  });
}

export function invoiceTotals(inv) {
  let net = 0, vat = 0, gross = 0;
  for (const l of invoiceLines(inv)) { net += l.netCents; vat += l.vatCents; gross += l.grossCents; }
  return { net, vat, gross, rate: Number(inv.vatRate) || 0 };
}

// What the client pays (VAT included).
export function invoiceTotal(inv) {
  return invoiceTotals(inv).gross;
}

// Greek tax number (ΑΦΜ): 9 digits, the last one is a check digit.
export function validGreekTaxId(s) {
  const d = String(s || '').replace(/\s/g, '');
  if (!/^\d{9}$/.test(d) || d === '000000000') return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(d[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(d[8]);
}

export function invoiceStatus(inv, todayStr) {
  if (inv.status === 'paid' || inv.status === 'draft') return inv.status;
  if (inv.due && todayStr > inv.due) return 'overdue';
  return 'sent';
}

export function nextInvoiceNumber(invoices, year) {
  const prefix = `INV-${year}-`;
  let max = 0;
  for (const inv of invoices) {
    // Issued invoices carry the program's official number; their own number is kept in localNumber.
    for (const num of [inv.number, inv.localNumber]) {
      if (typeof num === 'string' && num.startsWith(prefix)) {
        const n = parseInt(num.slice(prefix.length), 10);
        if (n > max) max = n;
      }
    }
  }
  return prefix + String(max + 1).padStart(4, '0');
}

export function paymentEntryFor(inv) {
  return {
    id: 'pay-' + inv.id,
    type: 'in',
    amountCents: invoiceTotal(inv),
    date: inv.paidDate || inv.date,
    category: 'Sales',
    contactId: inv.contactId || '',
    note: `Payment for invoice ${inv.number}`,
    invoiceId: inv.id,
  };
}

export function monthSummary(entries, month) {
  let income = 0, expense = 0;
  for (const e of entries) {
    if (!e.date || e.date.slice(0, 7) !== month) continue;
    if (e.type === 'in') income += e.amountCents; else expense += e.amountCents;
  }
  return { income, expense, profit: income - expense };
}

export function prevMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m -= 1;
  if (m === 0) { m = 12; y -= 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + days));
}

export function formatDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
}

export function contactName(contacts, id) {
  if (!id) return '';
  const c = contacts.find(x => x.id === id);
  return c ? c.name : '(deleted contact)';
}

export function remindersBuckets(reminders, today) {
  const weekEnd = addDays(today, 7);
  const out = { overdue: [], today: [], week: [] };
  for (const r of reminders) {
    if (r.done || !r.due) continue;
    if (r.due < today) out.overdue.push(r);
    else if (r.due === today) out.today.push(r);
    else if (r.due < weekEnd) out.week.push(r);
  }
  const byDue = (a, b) => a.due.localeCompare(b.due);
  out.overdue.sort(byDue); out.week.sort(byDue);
  return out;
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCSV(rows, columns) {
  const lines = [columns.map(csvCell).join(',')];
  for (const r of rows) lines.push(columns.map(c => csvCell(r[c])).join(','));
  return lines.join('\r\n');
}

export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'This file is not a Secretary backup.' };
  if (obj.app !== 'secretary') return { ok: false, error: 'This file is not a Secretary backup.' };
  if (!obj.data || typeof obj.data !== 'object') return { ok: false, error: 'The backup file has no data in it.' };
  for (const s of STORES) {
    if (obj.data[s] !== undefined && !Array.isArray(obj.data[s])) {
      return { ok: false, error: `The backup file is damaged (${s}).` };
    }
  }
  return { ok: true };
}

// ---------- Anti-hack: what a backup file is allowed to bring in ----------
// A backup is a file from outside; someone could hand you a doctored one. Before it touches your
// data: only plain values, no "__proto__"-style keys, sane sizes and types, only embedded images
// (no links to outside servers), and none of this device's private settings.
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ROWS = 100000, MAX_STRING = 20000, MAX_IMAGE = 2 * 1024 * 1024;

// Only an image embedded in the app itself; never a link that would tell another server when you look.
export function safeImage(url) {
  return typeof url === 'string' && url.length <= MAX_IMAGE && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(url) ? url : '';
}

function cleanValue(v, depth = 0) {
  if (depth > 6) return undefined;
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.length > MAX_STRING ? v.slice(0, MAX_STRING) : v;
  if (Array.isArray(v)) return v.slice(0, 1000).map(x => cleanValue(x, depth + 1)).filter(x => x !== undefined);
  if (typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) {
      if (BAD_KEYS.has(k) || k.length > 100) continue;
      const c = cleanValue(v[k], depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  return undefined;
}

const intOr0 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : 0);
const str = (s) => (typeof s === 'string' ? s : s === null || s === undefined ? '' : String(s));

export function sanitizeBackup(obj, localOnly = []) {
  const data = {};
  for (const s of STORES) {
    const rows = Array.isArray(obj.data[s]) ? obj.data[s].slice(0, MAX_ROWS) : [];
    data[s] = [];
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      if (s === 'settings' && raw.id === 'logo') { data[s].push({ id: 'logo', value: safeImage(raw.value) }); continue; }
      const r = cleanValue(raw);
      if (typeof r.id !== 'string' && typeof r.id !== 'number') continue;
      if (String(r.id).length > 200) continue;
      if (s === 'settings') {
        if (localOnly.includes(r.id)) continue;
        if (r.id === 'azureRegion' && !/^[a-z0-9]{3,30}$/.test(str(r.value))) continue;
      }
      if (s === 'money') { r.amountCents = intOr0(r.amountCents); r.type = r.type === 'in' ? 'in' : 'out'; r.date = str(r.date); }
      if (s === 'invoices') {
        r.items = (Array.isArray(r.items) ? r.items : []).filter(it => it && typeof it === 'object')
          .map(it => ({ ...it, desc: str(it.desc), qty: Number.isFinite(Number(it.qty)) ? Number(it.qty) : 1, priceCents: intOr0(it.priceCents) }));
        r.number = str(r.number); r.date = str(r.date); r.due = str(r.due); r.status = str(r.status) || 'draft';
      }
      if (s === 'reminders') { r.title = str(r.title); r.due = str(r.due); r.done = !!r.done; }
      if (s === 'contacts') { r.name = str(r.name); }
      data[s].push(r);
    }
  }
  return { app: 'secretary', version: obj.version, data };
}

export function searchAll(data, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const has = (...fields) => fields.some(f => f && String(f).toLowerCase().includes(q));
  const contacts = data.contacts || [];
  const results = [];
  for (const c of contacts) {
    if (has(c.name, c.company, c.email, c.phone, c.notes, c.taxId)) results.push({ kind: 'contact', id: c.id, title: c.name, subtitle: c.company || c.email || '' });
  }
  for (const i of data.invoices || []) {
    const who = contactName(contacts, i.contactId);
    if (has(i.number, i.localNumber, who, ...(i.items || []).map(it => it.desc))) results.push({ kind: 'invoice', id: i.id, title: i.number, subtitle: who });
  }
  for (const m of data.money || []) {
    if (m.invoiceId) continue;
    if (has(m.note, m.category, contactName(contacts, m.contactId))) results.push({ kind: 'money', id: m.id, title: m.note || m.category, subtitle: m.date });
  }
  for (const r of data.reminders || []) {
    if (has(r.title, r.notes)) results.push({ kind: 'reminder', id: r.id, title: r.title, subtitle: r.due || '' });
  }
  return results;
}

export function initials(name) {
  return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
}
