import { parseCommand, fold, numberToCents, detectWake, parseYesNo, spokenEmail, timeIn, amountIn } from '../js/voice-parse.js';

export const tests = [];
const test = (name, fn) => tests.push({ name: 'voice: ' + name, fn });
const eq = (a, b, msg = '') => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
};

// 2026-12-14 is a Monday.
const DATA = {
  today: '2026-12-14',
  contacts: [
    { id: 'c1', name: 'Ahmed Ali', company: 'Ali Trading' },
    { id: 'c2', name: 'Γιάννης Παπαδόπουλος', company: '' },
  ],
  invoices: [
    { id: 'i1', number: 'INV-2026-0012', contactId: 'c1', status: 'sent', date: '2026-12-01', items: [] },
    { id: 'i2', number: 'INV-2026-0013', contactId: 'c2', status: 'sent', date: '2026-12-05', items: [] },
  ],
  reminders: [
    { id: 'r1', title: 'Call Ahmed about the contract', due: '2026-12-14', done: false },
    { id: 'r2', title: 'Τηλέφωνο στον Γιάννη για την προσφορά', due: '2026-12-15', done: false },
  ],
  incomeCategories: ['Sales', 'Services', 'Consulting', 'Other income'],
  expenseCategories: ['Rent', 'Salaries', 'Supplies', 'Travel', 'Marketing', 'Utilities', 'Software', 'Taxes', 'Other'],
};
const P = (s) => parseCommand(s, DATA);

test('fold removes accents and final sigma', () => {
  eq(fold('Θύμισέ Μου ΑΎΡΙΟ Γιάννης'), 'θυμισε μου αυριο γιαννησ');
  eq(fold('Θύμισέ').length, 'Θύμισέ'.length);
});
test('numberToCents handles Greek and English decimals', () => {
  eq(numberToCents('45'), 4500);
  eq(numberToCents('12,50'), 1250);
  eq(numberToCents('12.5'), 1250);
  eq(numberToCents('1.250'), 125000);
  eq(numberToCents('1,250.75'), 125075);
});

test('English expense with category and date', () => {
  const c = P('Spent 120 on rent yesterday');
  eq(c.action, 'addMoney');
  eq(c.entry.type, 'out'); eq(c.entry.amountCents, 12000); eq(c.entry.category, 'Rent'); eq(c.entry.date, '2026-12-13');
});
test('Greek expense with euro and synonym category', () => {
  const c = P('Έξοδο 45 ευρώ για βενζίνη');
  eq(c.action, 'addMoney');
  eq(c.entry.type, 'out'); eq(c.entry.amountCents, 4500); eq(c.entry.category, 'Travel'); eq(c.entry.date, '2026-12-14');
  eq(c.entry.note, 'Βενζίνη');
});
test('Greek income from a contact (accusative name)', () => {
  const c = P('Είσπραξα 300 από τον Γιάννη για συμβουλευτική');
  eq(c.action, 'addMoney');
  eq(c.entry.type, 'in'); eq(c.entry.amountCents, 30000); eq(c.entry.category, 'Consulting'); eq(c.entry.contactId, 'c2');
});
test('"paid me" is income', () => {
  const c = P('Ahmed paid me 250');
  eq(c.entry.type, 'in'); eq(c.entry.contactId, 'c1');
});
test('Unknown expense category falls back to Other', () => {
  eq(P('expense 10 for coffee').entry.category, 'Other');
});

test('English reminder with weekday', () => {
  const c = P('Remind me to send the offer to Ahmed on Friday');
  eq(c.action, 'addReminder');
  eq(c.reminder.title, 'Send the offer to Ahmed');
  eq(c.reminder.due, '2026-12-18');
  eq(c.reminder.contactId, 'c1');
});
test('Greek reminder tomorrow', () => {
  const c = P('Θύμισέ μου να πάρω τηλέφωνο τον Γιάννη αύριο');
  eq(c.action, 'addReminder');
  eq(c.reminder.title, 'Να πάρω τηλέφωνο τον Γιάννη');
  eq(c.reminder.due, '2026-12-15');
  eq(c.reminder.contactId, 'c2');
});
test('Greek reminder in N days (number word)', () => {
  eq(P('υπενθύμιση να πληρώσω τη ΔΕΗ σε τρεις μέρες').reminder.due, '2026-12-17');
});

test('New contact with phone (English)', () => {
  const c = P('New contact John Smith 697 123 4567');
  eq(c.action, 'addContact');
  eq(c.contact, { name: 'John Smith', phone: '6971234567', type: 'client' });
});
test('New supplier (Greek)', () => {
  const c = P('Νέος προμηθευτής Χαρτικά Αθηνών');
  eq(c.action, 'addContact'); eq(c.contact.type, 'supplier'); eq(c.contact.name, 'Χαρτικά Αθηνών');
});

test('Mark invoice paid by number', () => {
  eq(P('Invoice 12 is paid'), { action: 'markPaid', invoiceId: 'i1' });
  eq(P('Πληρώθηκε το τιμολόγιο 13'), { action: 'markPaid', invoiceId: 'i2' });
});
test('Mark invoice paid by contact', () => {
  eq(P('Εξοφλήθηκε το τιμολόγιο του Γιάννη'), { action: 'markPaid', invoiceId: 'i2' });
});
test('New invoice with contact and amount', () => {
  const c = P('New invoice for Ahmed 500 for website design');
  eq(c.action, 'newInvoice'); eq(c.contactId, 'c1'); eq(c.amountCents, 50000); eq(c.desc, 'Website design');
});

test('Complete a reminder', () => {
  eq(P('Done call Ahmed'), { action: 'completeReminder', reminderId: 'r1' });
  eq(P('Έγινε το τηλέφωνο στον Γιάννη'), { action: 'completeReminder', reminderId: 'r2' });
});

test('Questions', () => {
  eq(P('How much profit this month?').action, 'summary');
  eq(P('Πόσα κέρδη έχω αυτόν τον μήνα;').action, 'summary');
  eq(P('Ποιος μου χρωστάει;').action, 'owed');
  eq(P('Who owes me?').action, 'owed');
  eq(P('Τι έχω σήμερα;').action, 'agenda');
});
test('Navigation, search, backup, help, theme', () => {
  eq(P('Άνοιξε τα τιμολόγια'), { action: 'go', hash: '#/invoices' });
  eq(P('go to contacts'), { action: 'go', hash: '#/contacts' });
  eq(P('Υπενθυμίσεις'), { action: 'go', hash: '#/reminders' });
  eq(P('Ψάξε Παπαδόπουλος'), { action: 'search', query: 'Παπαδόπουλος' });
  eq(P('Back up now').action, 'backup');
  eq(P('Βοήθεια').action, 'help');
  eq(P('Dark mode'), { action: 'theme', theme: 'dark' });
});
test('Money word without amount asks for it', () => {
  eq(P('Add expense'), { action: 'needMore', kind: 'amount' });
});
test('Anything else is searched', () => {
  eq(P('Ali Trading'), { action: 'search', query: 'Ali Trading', fallback: true });
});

// ---------- Wake word, answers, times ----------
test('wake word is found and cut off', () => {
  eq(detectWake('Γραμματέα, κόψε τιμολόγιο στη Sara'), { rest: 'κόψε τιμολόγιο στη Sara' });
  eq(detectWake('Hey secretary what do I have today'), { rest: 'what do I have today' });
  eq(detectWake('γραμματέα'), { rest: '' });
  eq(detectWake('καλημέρα σε όλους'), null);
  eq(P('Γραμματέα, ποιος μου χρωστάει;').action, 'owed');
  eq(P('Γραμματέα').action, 'wake');
});
test('yes and no answers', () => {
  eq(parseYesNo('Ναι, έκδωσέ το'), 'yes');
  eq(parseYesNo('εντάξει'), 'yes');
  eq(parseYesNo('yes please'), 'yes');
  eq(parseYesNo('Όχι ακόμα'), 'no');
  eq(parseYesNo('μην το εκδώσεις'), 'no');
  eq(parseYesNo('no wait'), 'no');
  eq(parseYesNo('πεντακόσια'), null);
});
test('e-mail addresses said out loud', () => {
  eq(spokenEmail('maria παπάκι gmail τελεία com'), 'maria@gmail.com');
  eq(spokenEmail('john dot smith at example dot com'), 'john.smith@example.com');
  eq(spokenEmail('Info@ABC.gr'), 'info@abc.gr');
});
test('clock times', () => {
  eq(timeIn('στις 8 και μισή'), '08:30');
  eq(timeIn('9:15'), '09:15');
  eq(timeIn('στις 5 το απόγευμα'), '17:00');
  eq(timeIn('στις 3'), '15:00');
  eq(timeIn('at 7 am'), '07:00');
  eq(timeIn('στις 10 παρά τέταρτο'), '09:45');
  eq(timeIn('κάποια στιγμή'), null);
  eq(amountIn('500 ευρώ'), 50000);
});

// ---------- Issuing, changing data, calls ----------
const DATA2 = {
  ...DATA,
  nowTime: '16:00',
  contacts: [...DATA.contacts, { id: 'c3', name: 'Sara Haddad', company: '' }],
  invoices: [
    { id: 'i1', number: 'INV-2026-0012', contactId: 'c1', status: 'sent', date: '2026-12-01', items: [] },
    { id: 'i2', number: 'INV-2026-0013', contactId: 'c2', status: 'draft', date: '2026-12-05', items: [] },
    { id: 'i3', number: 'ΤΠΥ 1', localNumber: 'INV-2026-0005', contactId: 'c3', status: 'sent', date: '2026-12-14', items: [], issue: { status: 'done' } },
    { id: 'i4', number: 'INV-2026-0014', contactId: 'c3', status: 'draft', date: '2026-12-10', items: [] },
  ],
  money: [
    { id: 'm1', type: 'out', amountCents: 4000, date: '2026-12-14', createdAt: '2026-12-14T08:00:00Z' },
    { id: 'm2', type: 'out', amountCents: 9000, date: '2026-12-13', createdAt: '2026-12-14T09:00:00Z' },
    { id: 'm3', type: 'in', amountCents: 20000, date: '2026-12-14', createdAt: '2026-12-14T10:00:00Z' },
  ],
};
const P2 = (s, extra = {}) => parseCommand(s, { ...DATA2, ...extra });

test('issue an existing invoice by number, client or "last"', () => {
  eq(P2('Έκδωσε το τιμολόγιο 13'), { action: 'issueInvoice', invoiceId: 'i2' });
  eq(P2('issue invoice 12'), { action: 'issueInvoice', invoiceId: 'i1' });
  eq(P2('Έκδωσε το τιμολόγιο της Sara'), { action: 'issueInvoice', invoiceId: 'i4' });
  eq(P2('issue the last invoice'), { action: 'issueInvoice', invoiceId: 'i4' });
  eq(P2('Πέρασε το τιμολόγιο 13 στον υπολογιστή'), { action: 'issueInvoice', invoiceId: 'i2' });
  eq(P2('Κόψε τιμολόγιο 13'), { action: 'issueInvoice', invoiceId: 'i2' });
});
test('"issue it" means the invoice on the screen', () => {
  eq(P2('Έκδωσέ το', { currentInvoiceId: 'i2' }), { action: 'issueInvoice', invoiceId: 'i2' });
  eq(P2('Έκδωσέ το'), { action: 'needMore', kind: 'invoice' });
});
test('"send the invoice to Sara" is not issuing', () => {
  const c = P2('Στείλε το τιμολόγιο στη Sara');
  if (c.action === 'issueInvoice') throw new Error('should not issue');
});
test('"κόψε τιμολόγιο" with client and amount is a new invoice to issue', () => {
  const c = P2('Κόψε τιμολόγιο στη Sara 500 για σχεδιασμό');
  eq(c, { action: 'newInvoice', contactId: 'c3', amountCents: 50000, desc: 'Σχεδιασμό', issue: true });
  const d = P2('κόψε τιμολόγιο 500 στη Sara');
  eq([d.action, d.contactId, d.amountCents, d.issue], ['newInvoice', 'c3', 50000, true]);
});
test('VAT words on a new invoice', () => {
  const a = P2('Νέο τιμολόγιο για τον Γιάννη 300 με ΦΠΑ');
  eq([a.contactId, a.amountCents, a.pricesIncludeVat, a.issue], ['c2', 30000, true, undefined]);
  const b = P2('Κόψε τιμολόγιο στον Ahmed 1000 συν ΦΠΑ 13% για συμβουλευτική');
  eq([b.contactId, b.amountCents, b.vatRate, b.pricesIncludeVat, b.desc, b.issue], ['c1', 100000, 13, false, 'Συμβουλευτική', true]);
  const c = P2('Issue an invoice to Ahmed for 250 including VAT');
  eq([c.action, c.contactId, c.amountCents, c.pricesIncludeVat, c.issue], ['newInvoice', 'c1', 25000, true, true]);
});
test('change a contact’s details', () => {
  eq(P2('Άλλαξε το τηλέφωνο του Γιάννη σε 697 123 4567'), { action: 'update', target: 'contact', id: 'c2', field: 'phone', value: '6971234567' });
  eq(P2("Change Ahmed's email to ahmed at example dot com"), { action: 'update', target: 'contact', id: 'c1', field: 'email', value: 'ahmed@example.com' });
  eq(P2('Βάλε ΑΦΜ στον Γιάννη 090000045'), { action: 'update', target: 'contact', id: 'c2', field: 'taxId', value: '090000045' });
  eq(P2('Άλλαξε τη διεύθυνση της Sara σε Ερμού 10, Αθήνα'), { action: 'update', target: 'contact', id: 'c3', field: 'address', value: 'Ερμού 10, Αθήνα' });
  eq(P2('Change the phone of Nobody to 2101234567'), { action: 'notFound', kind: 'contact' });
  eq(P2('Άλλαξε το τηλέφωνο του Γιάννη'), { action: 'needMore', kind: 'phone' });
});
test('change an invoice, a reminder, the last expense', () => {
  eq(P2('Διόρθωσε το ποσό στο τιμολόγιο 13 σε 600'), { action: 'update', target: 'invoice', id: 'i2', field: 'amount', value: 60000 });
  eq(P2('Άλλαξε τη λήξη του τιμολογίου 12 σε Παρασκευή'), { action: 'update', target: 'invoice', id: 'i1', field: 'due', value: '2026-12-18' });
  eq(P2('Μετέφερε την υπενθύμιση για τον Γιάννη την Παρασκευή'), { action: 'update', target: 'reminder', id: 'r2', field: 'due', value: '2026-12-18' });
  eq(P2('Διόρθωσε το τελευταίο έξοδο σε 50'), { action: 'update', target: 'money', id: 'm2', field: 'amountCents', value: 5000 });
});
test('reminders with a time', () => {
  const a = P2('Θύμισέ μου αύριο στις 10 να πάρω τον Γιάννη');
  eq(a.reminder, { title: 'Να πάρω τον Γιάννη', due: '2026-12-15', contactId: 'c2', time: '10:00' });
  eq(P2('υπενθύμιση να πληρώσω τη ΔΕΗ σε τρεις μέρες').reminder.title, 'Να πληρώσω τη ΔΕΗ');
  const b = P2('Remind me at 3 pm to call Ahmed'); // 15:00 has passed at 16:00 → tomorrow
  eq([b.reminder.title, b.reminder.due, b.reminder.time], ['Call Ahmed', '2026-12-15', '15:00']);
  eq(P2('Remind me at 6 pm to call Ahmed').reminder.due, '2026-12-14');
});
test('the daily call and one-off calls', () => {
  eq(P2('Πάρε με τηλέφωνο κάθε πρωί στις 8'), { action: 'setCallTime', time: '08:00' });
  eq(P2('call me every day at 9:30'), { action: 'setCallTime', time: '09:30' });
  eq(P2('Μη με παίρνεις τηλέφωνο'), { action: 'setCallTime', time: '' });
  eq(P2('Stop the daily calls'), { action: 'setCallTime', time: '' });
  eq(P2('Πάρε με τηλέφωνο'), { action: 'callNow' });
  const c = P2('Πάρε με τηλέφωνο αύριο στις 11 για την προσφορά');
  eq(c, { action: 'addReminder', reminder: { title: 'Προσφορά', due: '2026-12-15', time: '11:00', contactId: '' }, call: true });
});
test('briefing words', () => {
  eq(P2('Καλημέρα').action, 'briefing');
  eq(P2('Ενημέρωσέ με').action, 'briefing');
  eq(P2('brief me').action, 'briefing');
  eq(P2('Γραμματέα, καλημέρα').action, 'briefing');
  eq(P2('Τι έχω σήμερα;').action, 'agenda');
});
