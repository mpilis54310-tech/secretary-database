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

// Everything the voice reads goes through here: amounts (speakable), then the things that a
// text-to-speech voice says badly or not at all — symbols, invoice numbers, short month names,
// phone numbers read as one huge number, e-mail addresses, «π.χ.», ΦΠΑ, emoji.
const MONTHS = {
  el: ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
const SHORT_EL = ['ιαν', 'φεβ', 'μαρ', 'απρ', 'μαι', 'ιουν', 'ιουλ', 'αυγ', 'σεπ', 'οκτ', 'νοε', 'δεκ'];
const SHORT_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const plainGreek = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function speechText(text, currency = 'EUR', lang = 'el') {
  if (!text) return '';
  const el = lang === 'el';
  let s = speakable(String(text), currency, lang);

  // Cents said as cents: "12,50 ευρώ" → "12 ευρώ και 50 λεπτά", "12.50 dollars" → "12 dollars and 50 cents".
  if (el) s = s.replace(/(\d[\d.]*),(\d{2}) (ευρώ|δολάρια|λίρες)/g, (a, w, c, cur) => `${w} ${cur} και ${Number(c)} ${cur === 'λίρες' ? 'πένες' : 'λεπτά'}`);
  else s = s.replace(/(\d[\d,]*)\.(\d{2}) (euros|dollars|pounds)/g, (a, w, c, cur) => `${w} ${cur} and ${Number(c)} ${cur === 'pounds' ? 'pence' : 'cents'}`);

  // ISO dates and short month names → "20 Δεκεμβρίου 2026" / "20 December 2026".
  s = s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (a, y, m, d) => (MONTHS[lang] || MONTHS.en)[Number(m) - 1] ? `${Number(d)} ${(MONTHS[lang] || MONTHS.en)[Number(m) - 1]} ${y}` : a);
  s = s.replace(/(\d{1,2})\s([A-Za-zΑ-Ωα-ωάέήίόύώϊΐ]{3,4})\.?(?=[\s,.;:!?)]|$)/g, (a, d, w) => {
    const k = plainGreek(w);
    let i = SHORT_EL.indexOf(k.slice(0, k.startsWith('ιου') ? 4 : 3));
    if (i >= 0 && k.length <= 4) return `${d} ${MONTHS.el[i]}`;
    i = SHORT_EN.indexOf(k.slice(0, 3));
    if (i >= 0 && k.length <= 4 && /^[a-z]+$/.test(k) && (k.length === 3 || k === 'sept')) return `${d} ${MONTHS.en[i]}`;
    return a;
  });

  // Invoice numbers: "INV-2026-0006" → "τιμολόγιο 6" (not "I N V μείον δύο χιλιάδες…").
  s = s.replace(/(?:(?<!\p{L})(τιμολόγιο|τιμολογίου|invoice)\s+)?(?<![\p{L}\d-])\p{L}{1,6}-\d{4}-(\d+)(?!\d)/giu,
    (a, word, n) => `${word || (el ? 'τιμολόγιο' : 'invoice')} ${Number(n)}`);

  // E-mail addresses.
  s = s.replace(/([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)/g, (a, user, dom) =>
    `${user.replace(/\./g, el ? ' τελεία ' : ' dot ')} ${el ? 'παπάκι' : 'at'} ${dom.replace(/\./g, el ? ' τελεία ' : ' dot ')}`);

  // Phone numbers: digit by digit, in small groups with a pause between them.
  s = s.replace(/(\+?\d[\d\s-]{7,}\d)/g, (a) => {
    const digits = a.replace(/\D/g, '');
    if (digits.length < 10) return a;
    // Spaced-out numbers are a phone only if they start like one (+30…, 69…, 210…, 0…).
    if (/[\s-]/.test(a.trim()) && !/^\s*(\+|0|2|6|7)/.test(a)) return a;
    const groups = [];
    let rest = digits;
    while (rest.length > 4) { groups.push(rest.slice(0, 3)); rest = rest.slice(3); }
    groups.push(rest);
    return (a.trim().startsWith('+') ? (el ? 'συν ' : 'plus ') : '') + groups.map(g => g.split('').join(' ')).join(', ');
  });

  // Clock times in Greek: "στις 10:00" → "στις 10", "10:30" → "10 και 30".
  if (el) s = s.replace(/\b(\d{1,2}):(\d{2})\b/g, (a, h, m) => (Number(m) ? `${Number(h)} και ${Number(m)}` : `${Number(h)}`));

  // Abbreviations a voice stumbles on.
  const abbr = el
    ? [[/π\.χ\./gi, 'για παράδειγμα'], [/κ\.λπ\.?|(?<!\p{L})κλπ\.?/giu, 'και λοιπά'], [/(?<!\p{L})ΦΠΑ(?!\p{L})/gu, 'φι πι α'], [/(?<!\p{L})ΑΦΜ(?!\p{L})/gu, 'α φι μι'], [/\bmyDATA\b/gi, 'μάι ντάτα'], [/(\d)\s?%/g, '$1 τοις εκατό']]
    : [[/\be\.g\./gi, 'for example'], [/\bi\.e\./gi, 'that is'], [/\betc\./gi, 'and so on'], [/\bVAT\b/g, 'V A T'], [/(\d)\s?%/g, '$1 percent']];
  for (const [re, to] of abbr) s = s.replace(re, to);

  // Symbols and decorations: pauses instead of noise.
  s = s
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/[✓✔✗✕☐☑]/g, '')
    .replace(/\s*[·•|→←⇒]\s*/g, ', ')
    .replace(/\s+[—–-]\s+|\s*[—–]\s*/g, ', ')
    .replace(/[«»“”„"]/g, '')
    .replace(/…|\.{3}/g, '.')
    .replace(/\s&\s/g, el ? ' και ' : ' and ')
    .replace(/(^|\s)\+(?=\s)/g, '$1')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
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

// What is urgent enough to call about, most pressing first:
// reminders marked urgent (due today or earlier), overdue reminders, overdue invoices,
// and invoices the office computer may have issued without us knowing for sure.
export function urgentItems(data, today, lang = 'el') {
  const el = lang === 'el';
  const contacts = data.contacts || [];
  const who = (id) => (id && contacts.find(c => c.id === id) || {}).name || '';
  const out = [];
  for (const r of data.reminders || []) {
    if (r.done || !r.due || r.due > today) continue;
    if (!r.urgent && r.due === today) continue;
    out.push({ key: 'r:' + r.id, kind: 'reminder', id: r.id, rank: r.urgent ? 0 : 1, sort: r.due,
      title: r.title, why: r.due < today ? (el ? 'έχει μείνει πίσω' : 'overdue') : (el ? 'επείγον για σήμερα' : 'urgent today') });
  }
  for (const i of data.invoices || []) {
    const st = L.invoiceStatus(i, today);
    if (st === 'overdue') {
      const name = who(i.contactId);
      out.push({ key: 'i:' + i.id + '@' + i.due, kind: 'invoice', id: i.id, rank: 2, sort: i.due || '',
        title: `${i.number}${name ? ' · ' + name : ''}`, why: el ? 'έληξε απλήρωτο' : 'past due, unpaid' });
    }
    if (i.issue && i.issue.status === 'failed' && i.issue.needsCheck) {
      out.push({ key: 'x:' + i.id, kind: 'invoice', id: i.id, rank: 0, sort: '',
        title: i.number, why: el ? 'θέλει έλεγχο στον υπολογιστή' : 'needs a check on the computer' });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || String(a.sort).localeCompare(String(b.sort)));
}

// The words of an urgent call.
export function urgentText(items, lang = 'el') {
  const el = lang === 'el';
  if (!items.length) return el ? 'Δεν υπάρχει κάτι επείγον.' : 'Nothing urgent.';
  const lines = items.map(x => `${x.title} — ${x.why}`);
  return el
    ? `Σε παίρνω για ${items.length === 1 ? 'κάτι επείγον' : items.length + ' επείγοντα'}: ${listSome(lines, 'el')}.`
    : `I’m calling about ${items.length === 1 ? 'something urgent' : items.length + ' urgent things'}: ${listSome(lines, 'en')}.`;
}

// May an urgent call ring now? Only inside the hours the person chose (default 09:00–21:00).
export function inCallHours(nowTime, from = '09:00', to = '21:00') {
  const toMin = (s) => { const [h, m] = String(s || '').split(':').map(Number); return h * 60 + (m || 0); };
  const n = toMin(nowTime), a = toMin(from), b = toMin(to);
  return a <= b ? n >= a && n <= b : n >= a || n <= b;
}

// Should the daily call ring now? Within three hours after its time, once a day.
export function dailyCallDue(callTime, lastCallDate, today, nowTime) {
  if (!callTime || lastCallDate === today) return false;
  const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const d = toMin(nowTime) - toMin(callTime);
  return d >= 0 && d <= 180;
}
