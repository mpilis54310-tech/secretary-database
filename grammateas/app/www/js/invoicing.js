// Official invoices through the computer's invoicing program. Pure: no DOM, no storage, no network.
// Tested in tests/bridge.test.js.
//
// An invoice that was sent for issuing carries inv.issue:
//   { jobId, status, requestedAt, updatedAt, payload, supersedes, needsCheck, error, lastError, result }
//   status: pending  - saved on the phone, not yet received by the computer (sent again automatically)
//           waiting  - the computer has it; the invoicing program has not answered yet
//           done     - issued; result = { number, mark, series, issuedAt, test, delivered, manual }
//           failed   - not issued. needsCheck = nobody knows if the program issued it: check there first.
import { invoiceLines, invoiceTotals } from './logic.js';
import { fold } from './voice-parse.js';

// Once sent to the computer, the phone must not change the invoice: what was confirmed is what gets issued.
export const isIssueLocked = (inv) => !!(inv && inv.issue && ['pending', 'waiting', 'done'].includes(inv.issue.status));
// An invoice that is (or may be) official stays on the phone, with its number and ΜΑΡΚ. Only drafts,
// refused invoices and ones issued in test mode can be deleted.
export const canDeleteInvoice = (inv) => {
  const is = inv && inv.issue;
  if (!is) return true;
  if (is.status === 'done') return !!(is.result && is.result.test);
  return is.status === 'failed' && !is.needsCheck;
};
export const isIssued =(inv) => !!(inv && inv.issue && inv.issue.status === 'done');
export const canRequestIssue = (inv) => !!inv && (!inv.issue || (inv.issue.status === 'failed' && !inv.issue.needsCheck));

export function buildInvoicePayload(inv, contact, settings = {}) {
  const c = contact || {};
  const t = invoiceTotals(inv);
  const str = (v) => String(v ?? '').trim();
  return {
    reference: inv.localNumber || inv.number,
    localId: inv.id,
    series: str(settings.invoiceSeries),
    date: inv.date,
    dueDate: inv.due || '',
    currency: settings.currency || 'EUR',
    pricesIncludeVat: !!inv.pricesIncludeVat,
    customer: {
      name: str(c.name), company: str(c.company), taxId: str(c.taxId).replace(/\s/g, ''), taxOffice: str(c.taxOffice),
      address: str(c.address), email: str(c.email), phone: str(c.phone),
    },
    lines: invoiceLines(inv).map(l => ({
      description: str(l.desc) || 'Item', quantity: l.qty, unitPriceCents: l.priceCents, vatRate: l.vatRate,
      netCents: l.netCents, vatCents: l.vatCents, grossCents: l.grossCents,
    })),
    totals: { netCents: t.net, vatCents: t.vat, grossCents: t.gross },
    notes: str(inv.notes),
    issuer: { name: str(settings.businessName), taxId: str(settings.taxId) },
  };
}

// Problems worth saying before sending (the computer checks again).
export function issueProblems(inv, contact) {
  const out = [];
  if (!contact || !String(contact.name || '').trim()) out.push('customer');
  if (!(inv.items || []).length || invoiceTotals(inv).gross <= 0) out.push('amount');
  return out;
}

// The invoice after the computer answered about job.
export function applyJob(inv, job, now = new Date().toISOString()) {
  const out = { ...inv, issue: { ...(inv.issue || {}), updatedAt: now, lastError: '' } };
  const is = out.issue;
  if (job && job.id) is.jobId = job.id;
  switch (job && job.status) {
    case 'done': {
      is.status = 'done';
      is.result = job.result || {};
      is.error = '';
      is.needsCheck = false;
      is.supersedes = '';
      const num = String(is.result.number || '').trim();
      if (num && out.number !== num) {
        if (!out.localNumber) out.localNumber = out.number;
        out.number = num;
      }
      if (out.status === 'draft') out.status = 'sent';
      break;
    }
    case 'failed':
    case 'cancelled':
      is.status = 'failed';
      is.error = String(job.error || '');
      is.needsCheck = job.status === 'failed' && !!job.needsCheck;
      break;
    default: // received, working, waiting
      is.status = 'waiting';
  }
  return out;
}

// The bridge address as typed by a person: "192.168.1.20" → "http://192.168.1.20:8787".
export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  const u = new URL(s);
  if (!/^https?:$/.test(u.protocol)) throw new Error('bad-url');
  const hasPort = /^[a-z]+:\/\/(?:\[[^\]]+\]|[^/:?#]+):\d+/i.test(s);
  if (u.protocol === 'http:' && !hasPort) u.port = '8787';
  return u.origin + u.pathname.replace(/\/+$/, '');
}

// Customers from the invoicing program → contacts. Existing contacts (same ΑΦΜ, or same name)
// only get their empty fields filled; nothing the person typed is overwritten.
export function mergeCustomers(contacts, customers, today, newId) {
  const key = (s) => fold(String(s || '')).replace(/\s+/g, ' ').trim();
  const byTax = new Map(), byName = new Map();
  for (const c of contacts) {
    if (c.taxId) byTax.set(String(c.taxId).replace(/\s/g, ''), c);
    byName.set(key(c.name), c);
  }
  const add = [], update = new Map();
  for (const x of customers || []) {
    if (!x || typeof x !== 'object') continue;
    const name = String(x.name || x.company || '').trim();
    if (!name) continue;
    const taxId = String(x.taxId || '').replace(/\s/g, '');
    const fields = { company: x.company, taxId, taxOffice: x.taxOffice, address: x.address, email: x.email, phone: x.phone };
    const found = (taxId && byTax.get(taxId)) || byName.get(key(name));
    if (found) {
      const base = update.get(found.id) || found;
      const u = { ...base };
      let changed = false;
      for (const [k, v] of Object.entries(fields)) {
        const val = String(v ?? '').trim();
        if (val && !String(u[k] ?? '').trim()) { u[k] = val; changed = true; }
      }
      if (changed) update.set(found.id, u);
      continue;
    }
    const c = {
      id: newId(), name, company: String(x.company || '').trim(), type: 'client',
      phone: String(x.phone || '').trim(), email: String(x.email || '').trim(), address: String(x.address || '').trim(),
      notes: '', taxId, taxOffice: String(x.taxOffice || '').trim(), created: today,
    };
    add.push(c);
    if (taxId) byTax.set(taxId, c);
    byName.set(key(name), c);
  }
  return { add, update: [...update.values()] };
}
