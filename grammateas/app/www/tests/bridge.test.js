// VAT, the invoice sent to the computer, and what the phone does with the computer's answers.
import * as L from '../js/logic.js';
import { buildInvoicePayload, applyJob, normalizeUrl, mergeCustomers, isIssueLocked, canDeleteInvoice, canRequestIssue, issueProblems } from '../js/invoicing.js';

export const tests = [];
const test = (name, fn) => tests.push({ name: 'invoicing: ' + name, fn });
const eq = (a, b, msg = '') => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
};

const INV = {
  id: 'i1', number: 'INV-2026-0005', contactId: 'c1', status: 'draft', date: '2026-12-14', due: '2026-12-28',
  items: [{ desc: 'Σχεδιασμός', qty: 1, priceCents: 50000 }, { desc: 'Φιλοξενία', qty: 3, priceCents: 333 }],
  notes: 'Ευχαριστούμε', paidDate: '', vatRate: 24, pricesIncludeVat: false,
};
const CONTACT = { id: 'c1', name: 'Γιάννης Παπαδόπουλος', company: 'Παπαδόπουλος ΑΕ', taxId: '090000045 ', taxOffice: 'Α΄ Αθηνών', address: 'Ερμού 10', email: '', phone: '69' };

test('splitVat on top of the price', () => {
  eq(L.splitVat(50000, 24, false), { net: 50000, vat: 12000, gross: 62000 });
  eq(L.splitVat(999, 24, false), { net: 999, vat: 240, gross: 1239 });
  eq(L.splitVat(1000, 0, false), { net: 1000, vat: 0, gross: 1000 });
});
test('splitVat when the price already includes VAT', () => {
  eq(L.splitVat(62000, 24, true), { net: 50000, vat: 12000, gross: 62000 });
  const v = L.splitVat(1000, 13, true);
  eq(v.net + v.vat, 1000);
  eq(v.net, 885);
});
test('totals: VAT line by line, old invoices unchanged', () => {
  eq(L.invoiceTotals(INV), { net: 50999, vat: 12240, gross: 63239, rate: 24 });
  eq(L.invoiceTotal(INV), 63239);
  eq(L.invoiceTotal({ items: [{ qty: 2, priceCents: 1050 }] }), 2100, 'no vatRate = no VAT');
});
test('greek tax id check digit', () => {
  eq(L.validGreekTaxId('090000045'), true);
  eq(L.validGreekTaxId('123456789'), false);
  eq(L.validGreekTaxId('12345678'), false);
  eq(L.validGreekTaxId('000000000'), false);
});
test('next number also counts numbers replaced by official ones', () => {
  const list = [{ number: 'ΤΠΥ 7', localNumber: 'INV-2026-0009' }, { number: 'INV-2026-0003' }];
  eq(L.nextInvoiceNumber(list, 2026), 'INV-2026-0010');
});

test('payload: customer, lines and totals add up', () => {
  const p = buildInvoicePayload(INV, CONTACT, { currency: 'EUR', invoiceSeries: ' Α ', businessName: 'Δοκιμή', taxId: '1' });
  eq(p.reference, 'INV-2026-0005');
  eq(p.series, 'Α');
  eq(p.customer.taxId, '090000045');
  eq(p.lines.length, 2);
  eq(p.lines[1], { description: 'Φιλοξενία', quantity: 3, unitPriceCents: 333, vatRate: 24, netCents: 999, vatCents: 240, grossCents: 1239 });
  for (const l of p.lines) eq(l.netCents + l.vatCents, l.grossCents);
  eq(p.totals, { netCents: 50999, vatCents: 12240, grossCents: 63239 });
  eq(p.totals.grossCents, p.lines.reduce((s, l) => s + l.grossCents, 0));
});
test('payload: keeps the phone number after an official number arrived', () => {
  eq(buildInvoicePayload({ ...INV, number: 'ΤΠΥ 1', localNumber: 'INV-2026-0005' }, CONTACT, {}).reference, 'INV-2026-0005');
});
test('problems before sending', () => {
  eq(issueProblems(INV, CONTACT), []);
  eq(issueProblems(INV, null), ['customer']);
  eq(issueProblems({ ...INV, items: [] }, CONTACT), ['amount']);
});

test('answer done: official number replaces the phone number, draft becomes unpaid', () => {
  const inv = { ...INV, issue: { jobId: 'j1', status: 'pending' } };
  const out = applyJob(inv, { id: 'j1', status: 'done', result: { number: 'ΤΠΥ 15', mark: '4000' } }, 'T');
  eq(out.number, 'ΤΠΥ 15');
  eq(out.localNumber, 'INV-2026-0005');
  eq(out.status, 'sent');
  eq(out.issue.status, 'done');
  eq(out.issue.result.mark, '4000');
  eq(isIssueLocked(out), true);
  eq(inv.number, 'INV-2026-0005', 'input not changed');
});
test('answer done without a number (file handed over): number stays', () => {
  const out = applyJob({ ...INV, issue: { jobId: 'j1', status: 'pending' } }, { id: 'j1', status: 'done', result: { delivered: true, number: '' } });
  eq(out.number, 'INV-2026-0005');
  eq(out.localNumber, undefined);
});
test('answer waiting / failed / unknown', () => {
  eq(applyJob({ ...INV, issue: { status: 'pending' } }, { status: 'received' }).issue.status, 'waiting');
  const f = applyJob({ ...INV, issue: { status: 'waiting' } }, { status: 'failed', error: 'Λάθος ΑΦΜ', needsCheck: false });
  eq([f.issue.status, f.issue.error, f.issue.needsCheck, canRequestIssue(f), isIssueLocked(f)], ['failed', 'Λάθος ΑΦΜ', false, true, false]);
  const u = applyJob({ ...INV, issue: { status: 'waiting' } }, { status: 'failed', error: '?', needsCheck: true });
  eq([u.issue.needsCheck, canRequestIssue(u)], [true, false], 'unknown state: never send again from the phone');
  eq(applyJob({ ...INV, issue: { status: 'pending' } }, { status: 'cancelled', needsCheck: true }).issue.needsCheck, false);
});

test('an invoice that is or may be official cannot be deleted', () => {
  const withIssue = (issue) => canDeleteInvoice({ ...INV, issue });
  eq(canDeleteInvoice(INV), true, 'draft');
  eq(withIssue({ status: 'pending' }), false, 'pending');
  eq(withIssue({ status: 'waiting' }), false, 'waiting');
  eq(withIssue({ status: 'done', result: { number: 'ΤΠΥ 15', mark: '4000' } }), false, 'issued');
  eq(withIssue({ status: 'done' }), false, 'issued, no details');
  eq(withIssue({ status: 'done', result: { number: 'ΤΠΥ 1', test: true } }), true, 'test mode');
  eq(withIssue({ status: 'failed', needsCheck: true }), false, 'may have been issued');
  eq(withIssue({ status: 'failed', needsCheck: false }), true, 'refused');
});

test('bridge address as people type it', () => {
  eq(normalizeUrl('192.168.1.20'), 'http://192.168.1.20:8787');
  eq(normalizeUrl(' http://192.168.1.20:8787/ '), 'http://192.168.1.20:8787');
  eq(normalizeUrl('192.168.1.20:9000'), 'http://192.168.1.20:9000');
  eq(normalizeUrl('https://office.tail1234.ts.net'), 'https://office.tail1234.ts.net');
  eq(normalizeUrl('http://pc:80'), 'http://pc');
  eq(normalizeUrl(''), '');
});

test('customers from the program fill blanks, never overwrite', () => {
  let n = 0;
  const contacts = [{ id: 'a', name: 'Γιάννης Παπαδόπουλος', phone: '6999', taxId: '' }, { id: 'b', name: 'Other', taxId: '987' }];
  const { add, update } = mergeCustomers(contacts, [
    { name: 'ΓΙΑΝΝΗΣ ΠΑΠΑΔΟΠΟΥΛΟΣ', taxId: '090000045', phone: '6900', taxOffice: 'Α΄ Αθηνών' },
    { name: 'Άλλο όνομα', taxId: '987', email: 'x@y.gr' },
    { name: 'Νέος Πελάτης', taxId: '111' },
    { name: '' },
  ], '2026-12-14', () => 'new' + (++n));
  eq(update.map(c => [c.id, c.taxId, c.phone || '', c.taxOffice || '', c.email || '']), [['a', '090000045', '6999', 'Α΄ Αθηνών', ''], ['b', '987', '', '', 'x@y.gr']]);
  eq(add.map(c => [c.id, c.name, c.taxId, c.type]), [['new1', 'Νέος Πελάτης', '111', 'client']]);
});
