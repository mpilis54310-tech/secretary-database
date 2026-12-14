// What the secretary says when it calls you (or when you say «καλημέρα» / "brief me").
// Pure: data in, sentences out — tested in tests/briefing.test.js.
import * as L from './logic.js';

const MAX_LISTED = 3;

// Amounts the way people say them: "1.400 ευρώ", "1,400.50 euros".
export function spokenMoney(cents, currency = 'EUR', lang = 'el') {
  const v = (cents || 0) / 100;
  const whole = Number.isInteger(v);
  const num = new Intl.NumberFormat(lang === 'el' ? 'el-GR' : 'en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(v);
  const names = { EUR: ['ευρώ', 'euros'], USD: ['δολάρια', 'dollars'], GBP: ['λίρες', 'pounds'] };
  const n = names[currency];
  return n ? `${num} ${lang === 'el' ? n[0] : n[1]}` : `${num} ${currency}`;
}

// Text written for the screen, made ready to be read aloud: "€2,500.00" or "2.500,00 €" becomes
// "2.500 ευρώ". A Greek voice would otherwise read "2,500" as two and a half.
export function speakable(text, currency = 'EUR', lang = 'el') {
  if (!text) return '';
  const code = String(currency || '').replace(/[^A-Z]/g, '');
  const sym = `[€$£¥₹]|[A-Z]{1,3}\\$${code ? '|' + code : ''}`;
  const words = (neg, int, dec) => {
    const cents = Number(int) * 100 + (dec ? Number(dec.padEnd(2, '0')) : 0);
    return (neg ? (lang === 'el' ? 'μείον ' : 'minus ') : '') + spokenMoney(cents, currency, lang);
  };
  return String(text)
    // 1,234.56 style, symbol first: €2,500.00 · -$45.00 · AED 1,234.56
    .replace(new RegExp(`([-−])?(?:${sym})\\s?([-−])?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?(?![\\d.,]\\d)`, 'g'),
      (all, n1, n2, int, dec) => words(n1 || n2, int.replace(/,/g, ''), dec))
    // 1.234,56 style, symbol last: 2.500,00 € · -45,00 €
    .replace(/([-−])?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s?€/g,
      (all, neg, int, dec) => words(neg, int.replace(/\./g, ''), dec));
}

function joinList(items, lang) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + (lang === 'el' ? ' και ' : ' and ') + items[items.length - 1];
}

// A few items read out, then "and 2 more".
function listSome(items, lang) {
  const shown = items.slice(0, MAX_LISTED);
  const more = items.length - shown.length;
  if (more > 0) shown.push(lang === 'el' ? `άλλ${more === 1 ? 'ο ένα' : 'α ' + more}` : `${more} more`);
  return joinList(shown, lang);
}

const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99');

// scope 'full': the daily call. scope 'today': only what is due today ("τι έχω σήμερα;").
export function buildBriefing({ data, settings = {}, today, nowTime = '09:00', lang = 'el', scope = 'full', money }) {
  const el = lang === 'el';
  const t = (a, b) => (el ? a : b);
  const say = money || ((c) => spokenMoney(c, settings.currency || 'EUR', lang));
  const contacts = data.contacts || [];
  const who = (id) => (id && contacts.find(c => c.id === id) || {}).name || t('χωρίς πελάτη', 'no client');
  const parts = [];

  const hour = Number(String(nowTime).slice(0, 2));
  const first = String(settings.ownerName || '').trim().split(/\s+/)[0];
  parts.push(el ? (hour < 13 ? 'Καλημέρα.' : 'Καλησπέρα.')
    : `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${first ? ', ' + first : ''}.`);

  // Reminders
  const b = L.remindersBuckets(data.reminders || [], today);
  const todays = [...b.today].sort(byTime).map(r => r.time ? `${r.title} ${t('στις', 'at')} ${r.time}` : r.title);
  if (todays.length) parts.push(t(`Σήμερα έχεις ${todays.length === 1 ? 'ένα πράγμα' : todays.length + ' πράγματα'}: ${listSome(todays, 'el')}.`,
    `Today you have ${todays.length} thing${todays.length === 1 ? '' : 's'}: ${listSome(todays, 'en')}.`));
  if (b.overdue.length) parts.push(t(`${b.overdue.length === 1 ? 'Μία υπενθύμιση έχει μείνει πίσω' : b.overdue.length + ' υπενθυμίσεις έχουν μείνει πίσω'}: ${listSome(b.overdue.map(r => r.title), 'el')}.`,
    `${b.overdue.length} reminder${b.overdue.length === 1 ? ' is' : 's are'} overdue: ${listSome(b.overdue.map(r => r.title), 'en')}.`));

  // Money owed
  const invoices = data.invoices || [];
  const overdue = invoices.filter(i => L.invoiceStatus(i, today) === 'overdue').sort((a, c) => L.invoiceTotal(c) - L.invoiceTotal(a));
  if (overdue.length) {
    const sum = overdue.reduce((s, i) => s + L.invoiceTotal(i), 0);
    const names = overdue.map(i => `${who(i.contactId)} ${say(L.invoiceTotal(i))}`);
    parts.push(t(`${overdue.length === 1 ? 'Ένα τιμολόγιο έληξε' : overdue.length + ' τιμολόγια έληξαν'} χωρίς να πληρωθ${overdue.length === 1 ? 'εί' : 'ούν'}, σύνολο ${say(sum)}: ${listSome(names, 'el')}.`,
      `${overdue.length} invoice${overdue.length === 1 ? ' is' : 's are'} past due, ${say(sum)} in total: ${listSome(names, 'en')}.`));
  }
  const soonEnd = L.addDays(today, 3);
  const dueSoon = invoices.filter(i => L.invoiceStatus(i, today) === 'sent' && i.due && i.due <= soonEnd).sort((a, c) => a.due.localeCompare(c.due));
  if (dueSoon.length) {
    const names = dueSoon.map(i => `${who(i.contactId)} ${say(L.invoiceTotal(i))}${i.due === today ? t(' σήμερα', ' today') : ''}`);
    parts.push(t(`Λήγ${dueSoon.length === 1 ? 'ει' : 'ουν'} τις επόμενες μέρες: ${listSome(names, 'el')}.`, `Due in the next few days: ${listSome(names, 'en')}.`));
  }

  if (scope === 'full') {
    // Official issuing on the office computer
    const issue = (fn) => invoices.filter(i => i.issue && fn(i.issue)).length;
    const check = issue(s => s.status === 'failed' && s.needsCheck);
    const waiting = issue(s => s.status === 'pending' || s.status === 'waiting');
    const failed = issue(s => s.status === 'failed' && !s.needsCheck);
    const drafts = invoices.filter(i => i.status === 'draft' && !i.issue).length;
    if (check) parts.push(t(`Θέλει έλεγχο στον υπολογιστή: ${check === 1 ? 'ένα τιμολόγιο' : check + ' τιμολόγια'} ίσως εκδόθηκ${check === 1 ? 'ε' : 'αν'} χωρίς να το ξέρουμε σίγουρα.`,
      `Needs a check on the computer: ${check} invoice${check === 1 ? '' : 's'} may have been issued — we don’t know for sure.`));
    if (waiting) parts.push(t(`${waiting === 1 ? 'Ένα τιμολόγιο περιμένει' : waiting + ' τιμολόγια περιμένουν'} τον υπολογιστή για έκδοση.`,
      `${waiting} invoice${waiting === 1 ? ' is' : 's are'} waiting for the computer to issue ${waiting === 1 ? 'it' : 'them'}.`));
    if (failed) parts.push(t(`${failed === 1 ? 'Ένα τιμολόγιο δεν εκδόθηκε' : failed + ' τιμολόγια δεν εκδόθηκαν'} — δες το λάθος στο τιμολόγιο.`,
      `${failed} invoice${failed === 1 ? ' was' : 's were'} not issued — see the error on the invoice.`));
    if (drafts) parts.push(t(`${drafts === 1 ? 'Ένα πρόχειρο τιμολόγιο περιμένει' : drafts + ' πρόχειρα τιμολόγια περιμένουν'} να εκδοθ${drafts === 1 ? 'εί' : 'ούν'}.`,
      `${drafts} draft invoice${drafts === 1 ? ' is' : 's are'} waiting to be issued.`));

    // This month so far
    const m = L.monthSummary(data.money || [], today.slice(0, 7));
    if (m.income || m.expense) parts.push(t(`Αυτόν τον μήνα: έσοδα ${say(m.income)}, έξοδα ${say(m.expense)}.`, `This month: ${say(m.income)} in, ${say(m.expense)} out.`));
  }

  const empty = parts.length === 1;
  if (empty) parts.push(scope === 'today' ? t('Δεν έχεις τίποτα για σήμερα.', 'Nothing due today.') : t('Δεν υπάρχει κάτι επείγον.', 'Nothing urgent.'));
  return { parts, text: parts.join(' '), empty };
}

// Which reminders should "call" now: due today at a time that has come, not more than an hour ago.
export function dueCalls(reminders, today, nowTime, already = new Set()) {
  const [h, m] = String(nowTime).split(':').map(Number);
  const now = h * 60 + m;
  return (reminders || []).filter(r => {
    if (r.done || r.due !== today || !r.time) return false;
    const [rh, rm] = r.time.split(':').map(Number);
    const at = rh * 60 + rm;
    return at <= now && now - at <= 60 && !already.has(`${r.id}@${r.due}T${r.time}`);
  });
}

// Should the daily call ring now? Within three hours after its time, once a day.
export function dailyCallDue(callTime, lastCallDate, today, nowTime) {
  if (!callTime || lastCallDate === today) return false;
  const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const d = toMin(nowTime) - toMin(callTime);
  return d >= 0 && d <= 180;
}
