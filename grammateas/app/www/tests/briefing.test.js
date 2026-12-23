import { buildBriefing, spokenMoney, speakable, speechText, dueCalls, dailyCallDue, urgentItems, urgentText, inCallHours } from '../js/briefing.js';
import { splitForSpeech, voiceScore } from '../js/speech.js';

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

// ---------- Urgent calls ----------
test('urgent: overdue reminders, overdue invoices and needs-check, most pressing first', () => {
  const data = { ...DATA, reminders: [...DATA.reminders, { id: 'r5', title: 'Επείγον σήμερα', due: '2026-12-14', urgent: true, done: false },
    { id: 'r6', title: 'Επείγον αύριο', due: '2026-12-15', urgent: true, done: false }] };
  const u = urgentItems(data, '2026-12-14', 'el');
  const keys = u.map(x => x.key);
  // r5 (urgent today) and e (needs check) come first, then overdue reminder r3, then overdue invoice a
  eq(keys.slice(0, 2).sort(), ['r:r5', 'x:e'].sort());
  eq(keys.includes('r:r3'), true, 'overdue reminder');
  eq(keys.includes('i:a@2026-12-01'), true, 'overdue invoice');
  eq(keys.includes('r:r1') || keys.includes('r:r2'), false, 'ordinary reminders due today are not urgent');
  eq(keys.includes('r:r6'), false, 'urgent tomorrow is not yet');
  eq(keys.includes('r:r4'), false, 'done is never urgent');
});
test('urgent: text in both languages', () => {
  const u = urgentItems(DATA, '2026-12-14', 'el');
  has(urgentText(u, 'el'), 'επείγοντα');
  has(urgentText(urgentItems(DATA, '2026-12-14', 'en'), 'en'), 'urgent things');
  eq(urgentText([], 'el'), 'Δεν υπάρχει κάτι επείγον.');
});
test('urgent: only inside the call hours', () => {
  eq(inCallHours('08:59', '09:00', '21:00'), false);
  eq(inCallHours('09:00', '09:00', '21:00'), true);
  eq(inCallHours('21:30', '09:00', '21:00'), false);
  eq(inCallHours('23:00', '22:00', '06:00'), true, 'overnight window');
});

// ---------- What the voice actually reads ----------
test('speech: invoice numbers, dates, cents and VAT read naturally (el)', () => {
  eq(speechText('Το τιμολόγιο INV-2026-0006 λήγει στις 3 Ιαν 2027, σύνολο 1.240,50 € με ΦΠΑ 24%.', 'EUR', 'el'),
    'Το τιμολόγιο 6 λήγει στις 3 Ιανουαρίου 2027, σύνολο 1.240 ευρώ και 50 λεπτά με φι πι α 24 τοις εκατό.');
  eq(speechText('Άνοιγμα INV-2026-0012', 'EUR', 'el'), 'Άνοιγμα τιμολόγιο 12');
  eq(speechText('Ραντεβού 2026-12-20 στις 10:30 και στις 15:00', 'EUR', 'el'), 'Ραντεβού 20 Δεκεμβρίου 2026 στις 10 και 30 και στις 15');
  eq(speechText('18 Μαΐ και 2 Ιουν', 'EUR', 'el'), '18 Μαΐου και 2 Ιουνίου');
});
test('speech: symbols become pauses, not noise', () => {
  eq(speechText('Chase James — overdue · James Okafor ✓ «σήμερα»…', 'EUR', 'el'), 'Chase James, overdue, James Okafor σήμερα.');
  eq(speechText('🔒 Έτοιμο, π.χ. αύριο', 'EUR', 'el'), 'Έτοιμο, για παράδειγμα αύριο');
});
test('speech: phone numbers digit by digit, e-mail spelled out', () => {
  eq(speechText('Τηλέφωνο 6912345678', 'EUR', 'el'), 'Τηλέφωνο 6 9 1, 2 3 4, 5 6 7 8');
  eq(speechText('Call +30 210 1234567', 'EUR', 'en'), 'Call plus 3 0 2, 1 0 1, 2 3 4, 5 6 7');
  eq(speechText('Γράψε στο info@lotus.gr', 'EUR', 'el'), 'Γράψε στο info παπάκι lotus τελεία gr');
  const amounts = 'Ποσά 1400 300 200 και 2026';
  eq(speechText(amounts, 'EUR', 'el'), amounts, 'numbers that are not a phone stay');
});
test('speech: English cents, months and invoice', () => {
  eq(speechText('Invoice INV-2026-0006 is due on 3 Jan 2027, €1,240.50 total.', 'EUR', 'en'),
    'Invoice 6 is due on 3 January 2027, 1,240 euros and 50 cents total.');
});
test('speech: long text is cut into sentences no browser drops', () => {
  const parts = splitForSpeech('Καλησπέρα. Σήμερα έχεις 3 πράγματα; Ναι! ' + 'α, '.repeat(120) + 'τέλος.', 200);
  eq(parts.slice(0, 3), ['Καλησπέρα.', 'Σήμερα έχεις 3 πράγματα;', 'Ναι!']);
  if (parts.some(p => p.length > 200)) throw new Error('a part is too long');
  eq(parts.join(' ').replace(/\s+/g, ' '), ('Καλησπέρα. Σήμερα έχεις 3 πράγματα; Ναι! ' + 'α, '.repeat(120) + 'τέλος.').replace(/\s+/g, ' '));
});
test('speech: the clearest voice wins, other languages never', () => {
  const vs = [{ name: 'Microsoft Stefanos - Greek (Greece)', lang: 'el-GR' }, { name: 'Google Ελληνικά', lang: 'el-GR' },
    { name: 'Microsoft Athina Online (Natural) - Greek (Greece)', lang: 'el-GR' }, { name: 'Microsoft David', lang: 'en-US' }];
  const best = vs.slice().sort((a, b) => voiceScore(b, 'el-GR') - voiceScore(a, 'el-GR'))[0];
  eq(best.name, 'Microsoft Athina Online (Natural) - Greek (Greece)');
  eq(voiceScore(vs[3], 'el-GR'), -1);
  if (!(voiceScore(vs[1], 'el-GR') > voiceScore(vs[0], 'el-GR'))) throw new Error('Google should beat the basic voice');
});
