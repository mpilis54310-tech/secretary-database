import * as L from '../js/logic.js';

export const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const eq = (a, b, msg = '') => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
};

// parseAmount
test('parseAmount: plain numbers', () => {
  eq(L.parseAmount('12'), 1200);
  eq(L.parseAmount('12.5'), 1250);
  eq(L.parseAmount('0.07'), 7);
});
test('parseAmount: commas, spaces, currency signs', () => {
  eq(L.parseAmount('1,250.50'), 125050);
  eq(L.parseAmount(' $ 3 000 '), 300000);
  eq(L.parseAmount('€99.99'), 9999);
});
test('parseAmount: invalid -> null', () => {
  eq(L.parseAmount(''), null);
  eq(L.parseAmount('   '), null);
  eq(L.parseAmount('abc'), null);
  eq(L.parseAmount('1.2.3'), null);
  eq(L.parseAmount(null), null);
});
test('parseAmount: rounds to cents', () => {
  eq(L.parseAmount('1.005'), 101);
  eq(L.parseAmount('19.999'), 2000);
});

// formatMoney
test('formatMoney uses currency and two decimals', () => {
  const s = L.formatMoney(125050, 'USD');
  if (!s.includes('1,250.50')) throw new Error(s);
  if (!s.includes('$')) throw new Error(s);
});
test('formatMoney negative', () => {
  const s = L.formatMoney(-500, 'USD');
  if (!s.includes('5.00') || !s.includes('-')) throw new Error(s);
});

// invoices
const inv = (o) => ({ id: 'i1', number: 'INV-2026-0001', status: 'sent', date: '2026-12-01', due: '2026-12-15', items: [{ desc: 'A', qty: 2, priceCents: 1000 }, { desc: 'B', qty: 1, priceCents: 550 }], ...o });
test('invoiceTotal sums qty * price', () => {
  eq(L.invoiceTotal(inv()), 2550);
  eq(L.invoiceTotal(inv({ items: [] })), 0);
  eq(L.invoiceTotal(inv({ items: undefined })), 0);
});
test('invoiceStatus: overdue only when sent and past due', () => {
  eq(L.invoiceStatus(inv(), '2026-12-15'), 'sent');
  eq(L.invoiceStatus(inv(), '2026-12-16'), 'overdue');
  eq(L.invoiceStatus(inv({ status: 'paid' }), '2027-01-01'), 'paid');
  eq(L.invoiceStatus(inv({ status: 'draft' }), '2027-01-01'), 'draft');
});
test('nextInvoiceNumber per year', () => {
  eq(L.nextInvoiceNumber([], 2026), 'INV-2026-0001');
  eq(L.nextInvoiceNumber([{ number: 'INV-2026-0001' }, { number: 'INV-2026-0009' }, { number: 'INV-2025-0050' }], 2026), 'INV-2026-0010');
  eq(L.nextInvoiceNumber([{ number: 'custom' }], 2027), 'INV-2027-0001');
});
test('paymentEntryFor has stable id and invoice total', () => {
  const p = L.paymentEntryFor(inv({ paidDate: '2026-12-20', contactId: 'c1' }));
  eq(p.id, 'pay-i1');
  eq(p.type, 'in');
  eq(p.amountCents, 2550);
  eq(p.date, '2026-12-20');
  eq(p.contactId, 'c1');
  eq(p.invoiceId, 'i1');
  eq(L.paymentEntryFor(inv()).id, L.paymentEntryFor(inv()).id, 'stable');
});

// monthSummary
test('monthSummary sums only that month', () => {
  const entries = [
    { type: 'in', amountCents: 1000, date: '2026-12-01' },
    { type: 'in', amountCents: 500, date: '2026-12-31' },
    { type: 'out', amountCents: 300, date: '2026-12-15' },
    { type: 'in', amountCents: 9999, date: '2027-01-01' },
    { type: 'out', amountCents: 9999, date: '2026-11-30' },
  ];
  eq(L.monthSummary(entries, '2026-12'), { income: 1500, expense: 300, profit: 1200 });
  eq(L.monthSummary(entries, '2027-01'), { income: 9999, expense: 0, profit: 9999 });
  eq(L.monthSummary([], '2026-12'), { income: 0, expense: 0, profit: 0 });
});
test('prevMonth handles January', () => {
  eq(L.prevMonth('2027-01'), '2026-12');
  eq(L.prevMonth('2026-12'), '2026-11');
});

// contacts
test('contactName handles missing and deleted', () => {
  const cs = [{ id: 'c1', name: 'Ahmed Ali', company: 'Ali Trading' }];
  eq(L.contactName(cs, 'c1'), 'Ahmed Ali');
  eq(L.contactName(cs, 'gone'), '(deleted contact)');
  eq(L.contactName(cs, ''), '');
  eq(L.contactName(cs, undefined), '');
});

// reminders
test('remindersBuckets groups by due date, ignores done', () => {
  const r = [
    { id: 1, due: '2026-12-09', done: false },
    { id: 2, due: '2026-12-10', done: false },
    { id: 3, due: '2026-12-16', done: false },
    { id: 4, due: '2026-12-17', done: false },
    { id: 5, due: '2026-12-01', done: true },
    { id: 6, due: '', done: false },
  ];
  const b = L.remindersBuckets(r, '2026-12-10');
  eq(b.overdue.map(x => x.id), [1]);
  eq(b.today.map(x => x.id), [2]);
  eq(b.week.map(x => x.id), [3]);
});
test('addDays crosses month and year', () => {
  eq(L.addDays('2026-12-28', 7), '2027-01-04');
  eq(L.addDays('2026-01-31', 1), '2026-02-01');
});

// CSV
test('toCSV quotes special characters', () => {
  const csv = L.toCSV([{ a: 'x,y', b: 'say "hi"', c: 'line\nbreak', d: 5 }], ['a', 'b', 'c', 'd']);
  eq(csv, 'a,b,c,d\r\n"x,y","say ""hi""","line\nbreak",5');
});
test('toCSV neutralises spreadsheet formulas', () => {
  eq(L.toCSV([{ a: '=SUM(A1)' }], ['a']), "a\r\n'=SUM(A1)");
});

// backup
test('validateBackup accepts a real backup', () => {
  eq(L.validateBackup({ app: 'secretary', version: 1, data: { contacts: [], money: [], invoices: [], reminders: [], settings: [] } }).ok, true);
});
test('validateBackup rejects junk', () => {
  eq(L.validateBackup(null).ok, false);
  eq(L.validateBackup({}).ok, false);
  eq(L.validateBackup({ app: 'other', data: {} }).ok, false);
  eq(L.validateBackup({ app: 'secretary', version: 1, data: { contacts: 'x' } }).ok, false);
  if (!L.validateBackup({}).error) throw new Error('needs message');
});

// search
test('searchAll finds across kinds, case-insensitive', () => {
  const data = {
    contacts: [{ id: 'c1', name: 'Ahmed Ali', company: 'Ali Trading', email: 'a@x.com' }],
    invoices: [{ id: 'i1', number: 'INV-2026-0001', contactId: 'c1', items: [] }],
    money: [{ id: 'm1', note: 'Office rent', category: 'Rent', amountCents: 100, type: 'out', date: '2026-12-01' }],
    reminders: [{ id: 'r1', title: 'Call Ahmed', due: '2026-12-11' }],
  };
  const kinds = L.searchAll(data, 'ahmed').map(r => r.kind + ':' + r.id);
  eq(kinds, ['contact:c1', 'invoice:i1', 'reminder:r1']);
  eq(L.searchAll(data, 'RENT').map(r => r.id), ['m1']);
  eq(L.searchAll(data, '  ').length, 0);
});
