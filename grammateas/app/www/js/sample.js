// Example data so new users can look around. Dates are relative to today.
import * as db from './db.js';
import * as L from './logic.js';
import { toast } from './ui.js';

export function sampleData(today) {
  const d = (n) => L.addDays(today, n);
  const year = today.slice(0, 4);
  const contacts = [
    { id: 's-c1', name: 'Sara Haddad', company: 'Haddad Interiors', type: 'client', phone: '+1 555 0142', email: 'sara@haddad.example', address: '12 Cedar Street\nSpringfield', notes: 'Prefers WhatsApp. Pays on time.' },
    { id: 's-c2', name: 'James Okafor', company: 'Okafor Logistics', type: 'client', phone: '+1 555 0177', email: 'james@okafor.example', address: '', notes: 'Monthly retainer client.' },
    { id: 's-c3', name: 'Mei Lin', company: 'Lotus Café', type: 'client', phone: '+1 555 0109', email: 'mei@lotus.example', address: '', notes: '' },
    { id: 's-c4', name: 'Daniel Weber', company: 'Weber Office Supplies', type: 'supplier', phone: '+1 555 0190', email: 'orders@weber.example', address: '', notes: 'Account number 4471.' },
    { id: 's-c5', name: 'Priya Nair', company: '', type: 'other', phone: '+1 555 0123', email: 'priya@nair.example', address: '', notes: 'Accountant. Tax filing due in spring.' },
  ].map(c => ({ ...c, created: d(-60) }));

  const invoices = [
    { id: 's-i1', number: `INV-${year}-0001`, contactId: 's-c1', status: 'paid', date: d(-40), due: d(-26), paidDate: d(-30), items: [{ desc: 'Showroom design consultation', qty: 6, priceCents: 9500 }, { desc: 'Material samples', qty: 1, priceCents: 18000 }] },
    { id: 's-i2', number: `INV-${year}-0002`, contactId: 's-c2', status: 'sent', date: d(-25), due: d(-11), paidDate: '', items: [{ desc: 'Monthly retainer', qty: 1, priceCents: 250000 }] },
    { id: 's-i3', number: `INV-${year}-0003`, contactId: 's-c3', status: 'sent', date: d(-5), due: d(9), paidDate: '', items: [{ desc: 'Menu redesign', qty: 1, priceCents: 85000 }, { desc: 'Printing', qty: 200, priceCents: 150 }] },
    { id: 's-i4', number: `INV-${year}-0004`, contactId: 's-c2', status: 'paid', date: d(-8), due: d(6), paidDate: d(-2), items: [{ desc: 'Route planning workshop', qty: 1, priceCents: 120000 }] },
    { id: 's-i5', number: `INV-${year}-0005`, contactId: 's-c1', status: 'draft', date: today, due: d(14), paidDate: '', items: [{ desc: 'Second floor layout', qty: 1, priceCents: 140000 }] },
  ].map(i => ({ ...i, notes: 'Thank you for your business.' }));

  const money = [
    { id: 's-m1', type: 'out', amountCents: 180000, date: d(-27), category: 'Rent', contactId: '', note: 'Office rent' },
    { id: 's-m2', type: 'out', amountCents: 23450, date: d(-20), category: 'Supplies', contactId: 's-c4', note: 'Printer paper and ink' },
    { id: 's-m3', type: 'in', amountCents: 45000, date: d(-15), category: 'Services', contactId: 's-c3', note: 'Logo design deposit' },
    { id: 's-m4', type: 'out', amountCents: 4900, date: d(-12), category: 'Software', contactId: '', note: 'Accounting software subscription' },
    { id: 's-m5', type: 'out', amountCents: 31200, date: d(-6), category: 'Travel', contactId: '', note: 'Train tickets — client visit' },
    { id: 's-m6', type: 'out', amountCents: 12500, date: d(-3), category: 'Marketing', contactId: '', note: 'Social media ads' },
    { id: 's-m7', type: 'in', amountCents: 30000, date: d(-1), category: 'Consulting', contactId: 's-c5', note: 'Referral fee' },
    { id: 's-m8', type: 'out', amountCents: 8900, date: today, category: 'Utilities', contactId: '', note: 'Internet bill' },
  ];
  for (const inv of invoices) if (inv.status === 'paid') money.push(L.paymentEntryFor(inv));

  const reminders = [
    { id: 's-r1', title: 'Chase James about the overdue retainer invoice', due: d(-2), contactId: 's-c2', notes: '' },
    { id: 's-r2', title: 'Call Sara to confirm second floor plans', due: today, contactId: 's-c1', notes: 'Send the draft invoice after the call.' },
    { id: 's-r3', title: 'Order new business cards', due: d(3), contactId: 's-c4', notes: '' },
    { id: 's-r4', title: 'Send quarterly numbers to Priya', due: d(10), contactId: 's-c5', notes: 'Export Money CSV from Settings.' },
    { id: 's-r5', title: 'Think about hiring an assistant', due: '', contactId: '', notes: '' },
    { id: 's-r6', title: 'Renew domain name', due: d(-9), contactId: '', notes: '', done: true, doneDate: d(-9) },
  ].map(r => ({ done: false, created: d(-10), ...r }));

  return { contacts, invoices, money, reminders };
}

export async function loadSampleData(ctx) {
  const data = sampleData(ctx.today);
  for (const [store, rows] of Object.entries(data)) for (const row of rows) await db.put(store, row);
  toast('Sample data loaded — explore! You can erase it any time in Settings.');
  await ctx.refresh();
}
