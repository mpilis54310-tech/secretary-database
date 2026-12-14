// Pure business logic. No DOM, no storage — easy to test.
// Money is always integer cents. Dates are 'YYYY-MM-DD' strings.

export const STORES = ['contacts', 'money', 'invoices', 'reminders', 'settings'];

export function parseAmount(str) {
  if (str === null || str === undefined) return null;
  const cleaned = String(str).replace(/[\s,]/g, '').replace(/^[^\d.\-]+/, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7));
}

export function formatMoney(cents, currency = 'USD') {
  const value = (cents || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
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
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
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
