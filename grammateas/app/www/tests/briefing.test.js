import { buildBriefing, spokenMoney, speakable, dueCalls, dailyCallDue } from '../js/briefing.js';

export const tests = [];
const test = (name, fn) => tests.push({ name: 'briefing: ' + name, fn });
const eq = (a, b, msg = '') => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
};
const has = (text, part) => { if (!text.includes(part)) throw new Error(`missing «${part}» in «${text}»`); };

const item = (euros) => [{ desc: 'x', qty: 1, priceCents: euros * 100 }];
const DATA = {
  contacts: [{ id: 'c1', name: 'James' }, { id: 'c2', name: 'Sara' }],
  reminders: [
    { id: 'r1', title: 'Κλήση στον Γιάννη', due: '2026-12-14', time: '10:00', done: false },
    { id: 'r2', title: 'Προσφορά για Sara', due: '2026-12-14', done: false },
    { id: 'r3', title: 'ΔΕΗ', due: '2026-12-10', done: false },
    { id: 'r4', title: 'Παλιό', due: '2026-12-14', done: true },
  ],
  invoices: [
    { id: 'a', contactId: 'c1', status: 'sent', date: '2026-11-01', due: '2026-12-01', items: item(2500) },
    { id: 'b', contactId: 'c2', status: 'sent', date: '2026-12-02', due: '2026-12-16', items: item(1400) },
    { id: 'c', contactId: 'c2', status: 'draft', date: '2026-12-13', due: '2026-12-27', items: item(300) },
    { id: 'd', contactId: 'c2', status: 'draft', date: '2026-12-13', due: '2026-12-27', items: item(100), issue: { status: 'pending' } },
    { id: 'e', contactId: 'c1', status: 'draft', date: '2026-12-12', due: '2026-12-26', items: item(100), issue: { status: 'failed', needsCheck: true } },
  ],
  money: [
    { id: 'm1', type: 'in', amountCents: 350000, date: '2026-12-03' },
    { id: 'm2', type: 'out', amountCents: 120000, date: '2026-12-05' },
    { id: 'm3', type: 'out', amountCents: 99900, date: '2026-11-05' },
  ],
};
const money = (c) => (c / 100) + '€';

test('Greek daily call says what matters', () => {
  const b = buildBriefing({ data: DATA, today: '2026-12-14', nowTime: '08:30', lang: 'el', money });
  eq(b.parts[0], 'Καλημέρα.');
  has(b.text, 'Σήμερα έχεις 2 πράγματα: Κλήση στον Γιάννη στις 10:00 και Προσφορά για Sara.');
  has(b.text, 'Μία υπενθύμιση έχει μείνει πίσω: ΔΕΗ.');
  has(b.text, 'Ένα τιμολόγιο έληξε χωρίς να πληρωθεί, σύνολο 2500€: James 2500€.');
  has(b.text, 'Λήγει τις επόμενες μέρες: Sara 1400€.');
  has(b.text, 'Θέλει έλεγχο στον υπολογιστή: ένα τιμολόγιο');
  has(b.text, 'Ένα τιμολόγιο περιμένει τον υπολογιστή για έκδοση.');
  has(b.text, 'Ένα πρόχειρο τιμολόγιο περιμένει να εκδοθεί.');
  has(b.text, 'Αυτόν τον μήνα: έσοδα 3500€, έξοδα 1200€.');
  eq(b.empty, false);
});
test('English, afternoon, with the owner’s name', () => {
  const b = buildBriefing({ data: DATA, settings: { ownerName: 'Maria Papa' }, today: '2026-12-14', nowTime: '15:10', lang: 'en', money });
  eq(b.parts[0], 'Good afternoon, Maria.');
  has(b.text, 'Today you have 2 things: Κλήση στον Γιάννη at 10:00 and Προσφορά για Sara.');
  has(b.text, '1 invoice is past due, 2500€ in total: James 2500€.');
});
test('"what do I have today" leaves out money and drafts', () => {
  const b = buildBriefing({ data: DATA, today: '2026-12-14', lang: 'el', scope: 'today', money });
  if (b.text.includes('Αυτόν τον μήνα') || b.text.includes('πρόχειρο')) throw new Error(b.text);
});
test('nothing to say', () => {
  const b = buildBriefing({ data: { contacts: [], reminders: [], invoices: [], money: [] }, today: '2026-12-14', nowTime: '20:00', lang: 'el', money });
  eq(b.parts, ['Καλησπέρα.', 'Δεν υπάρχει κάτι επείγον.']);
  eq(b.empty, true);
});
test('long lists are shortened', () => {
  const reminders = ['α', 'β', 'γ', 'δ', 'ε'].map((x, i) => ({ id: 'x' + i, title: x, due: '2026-12-14', done: false }));
  const b = buildBriefing({ data: { reminders }, today: '2026-12-14', lang: 'el', scope: 'today', money });
  has(b.text, 'Σήμερα έχεις 5 πράγματα: α, β, γ και άλλα 2.');
});
test('spoken money', () => {
  if (!/^1\.?400 ευρώ$/.test(spokenMoney(140000, 'EUR', 'el'))) throw new Error(spokenMoney(140000, 'EUR', 'el'));
  if (!/^12,50 ευρώ$/.test(spokenMoney(1250, 'EUR', 'el'))) throw new Error(spokenMoney(1250, 'EUR', 'el'));
  eq(spokenMoney(150000, 'USD', 'en'), '1,500 dollars');
});
test('amounts on screen are read aloud as words', () => {
  eq(speakable('Σύνολο €12,500.00, ΦΠΑ 24% €120.00.', 'EUR', 'el'), 'Σύνολο 12.500 ευρώ, ΦΠΑ 24% 120 ευρώ.');
  eq(speakable('Πήρες 12.345,50 € και έδωσες -45,00 €', 'EUR', 'el'), 'Πήρες 12.345,50 ευρώ και έδωσες μείον 45 ευρώ');
  eq(speakable('Άλλαξε σε -€45.00 και €12.50', 'EUR', 'el'), 'Άλλαξε σε μείον 45 ευρώ και 12,50 ευρώ');
  eq(speakable('Invoice 7: $350.00 before VAT, $434.00 with VAT. VAT 24%', 'USD', 'en'), 'Invoice 7: 350 dollars before VAT, 434 dollars with VAT. VAT 24%');
  eq(speakable('Total AED 12,345.60', 'AED', 'en'), 'Total 12,345.60 AED');
  const plain = 'Τιμολόγιο INV-2026-0006, ΤΠΥ 2, ΦΠΑ 24%, σε 3 μέρες, 1.400 ευρώ';
  eq(speakable(plain, 'EUR', 'el'), plain);
  eq(speakable('', 'EUR', 'el'), '');
});
test('which reminders call now', () => {
  const r = DATA.reminders;
  eq(dueCalls(r, '2026-12-14', '09:59').map(x => x.id), []);
  eq(dueCalls(r, '2026-12-14', '10:00').map(x => x.id), ['r1']);
  eq(dueCalls(r, '2026-12-14', '11:01').map(x => x.id), []);
  eq(dueCalls(r, '2026-12-14', '10:30', new Set(['r1@2026-12-14T10:00'])).map(x => x.id), []);
});
test('daily call window', () => {
  eq(dailyCallDue('09:00', '', '2026-12-14', '08:59'), false);
  eq(dailyCallDue('09:00', '', '2026-12-14', '09:00'), true);
  eq(dailyCallDue('09:00', '2026-12-14', '2026-12-14', '09:30'), false);
  eq(dailyCallDue('09:00', '2026-12-13', '2026-12-14', '12:00'), true);
  eq(dailyCallDue('09:00', '', '2026-12-14', '12:01'), false);
  eq(dailyCallDue('', '', '2026-12-14', '09:00'), false);
});
