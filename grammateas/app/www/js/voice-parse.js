// Turns one spoken sentence (Greek or English) into a command object.
// Pure: no DOM, no storage — tested in tests/voice.test.js.
import { addDays } from './logic.js';

// ---------- Text helpers ----------
const MARKS = /[̀-ͯ]/g;

// Lowercase, no accents, final sigma -> sigma. Keeps the same length as the input,
// so positions found in the folded text can be cut from the original text.
export function fold(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    let f = ch.normalize('NFD').replace(MARKS, '').toLowerCase();
    if (f === 'ς') f = 'σ';
    out += f.length === ch.length ? f : (f + '  ').slice(0, ch.length);
  }
  return out;
}

const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const rx = (src, flags = '') => new RegExp(src, 'u' + flags);
const alt = (list) => [...list].sort((a, b) => b.length - a.length).map(w => w.replace(/ /g, '\\s+')).join('|');
const wordRe = (list, flags = '') => rx(`${B}(?:${alt(list)})${E}`, flags);
const stemRe = (list, flags = '') => rx(`${B}(?:${alt(list)})`, flags);

// Original text plus its folded twin; cutting removes the same span from both.
class Text {
  constructor(s) { this.o = String(s).replace(/\s+/g, ' ').trim(); this.n = fold(this.o); }
  cut(start, end) {
    const pad = ' '.repeat(end - start);
    this.o = this.o.slice(0, start) + pad + this.o.slice(end);
    this.n = this.n.slice(0, start) + pad + this.n.slice(end);
  }
  cutAll(re) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of [...this.n.matchAll(g)]) this.cut(m.index, m.index + m[0].length);
  }
  rest() { return this.o.replace(/\s+/g, ' ').trim(); }
}

const FILLER = ['for', 'on', 'to', 'from', 'of', 'about', 'at', 'the', 'a', 'an', 'and', 'with', 'that', 'please', 'my', 'me',
  'για', 'σε', 'στο', 'στη', 'στην', 'στον', 'στα', 'στουσ', 'στισ', 'απο', 'τον', 'την', 'τη', 'το', 'του', 'τησ', 'τα', 'τουσ', 'τισ',
  'οτι', 'να', 'με', 'και', 'μου', 'σου', 'ενα', 'μια', 'εναν', 'παρακαλω'];
const FILLER_SET = new Set(FILLER);

function trimFiller(s) {
  const words = s.split(' ').filter(Boolean);
  while (words.length && FILLER_SET.has(fold(words[0]).replace(/[.,!?]/g, ''))) words.shift();
  while (words.length && FILLER_SET.has(fold(words[words.length - 1]).replace(/[.,!?]/g, ''))) words.pop();
  return words.join(' ').replace(/^[\s.,!?:;-]+|[\s.,!?:;-]+$/g, '');
}

const cap = (s) => s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s;
const capWords = (s) => s.split(' ').map(cap).join(' ');

// ---------- Numbers and money ----------
const NUM_RE = /\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)/u;

export function numberToCents(s) {
  const t = String(s).trim();
  const dec = t.match(/[.,](\d{1,2})$/);
  const whole = (dec ? t.slice(0, dec.index) : t).replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(whole)) return null;
  return Number(whole) * 100 + (dec ? Number(dec[1].padEnd(2, '0')) : 0);
}

const CURRENCY = wordRe(['euro', 'euros', 'eur', 'ευρω', 'ευρο', 'dollar', 'dollars', 'bucks', 'usd', 'δολαρια', 'δολαριο', 'λιρεσ', 'pounds', 'cents', 'λεπτα']);
const CURRENCY_SIGN = /[€$£]/gu;

function takeAmount(t) {
  const m = t.n.match(NUM_RE);
  if (!m) return null;
  const cents = numberToCents(m[0]);
  if (cents === null || cents <= 0) return null;
  t.cut(m.index, m.index + m[0].length);
  t.cutAll(CURRENCY);
  t.cutAll(CURRENCY_SIGN);
  return cents;
}

const SMALL = {
  one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ενα: 1, μια: 1, δυο: 2, τρεισ: 3, τρια: 3, τεσσερισ: 4, τεσσερα: 4, πεντε: 5, εξι: 6, εφτα: 7, επτα: 7,
  οχτω: 8, οκτω: 8, εννια: 9, εννεα: 9, δεκα: 10,
};
const smallNum = (w) => /^\d+$/.test(w) ? Number(w) : SMALL[w];

// ---------- Dates ----------
const WEEKDAYS = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  κυριακη: 0, δευτερα: 1, τριτη: 2, τεταρτη: 3, πεμπτη: 4, παρασκευη: 5, σαββατο: 6,
};
const PRE = '(?:(?:on|for|by|until|due|this|next|για|μεχρι|ωσ|αυτη|αυτο|αλλη|αλλο|επομενη|επομενο)\\s+)*(?:(?:the|την|το|τη)\\s+)?';
const SMALL_WORDS = Object.keys(SMALL).join('|');

const DATE_PATTERNS = [
  [rx(`${B}${PRE}(?:day after tomorrow|μεθαυριο)${E}`), () => 2],
  [rx(`${B}${PRE}(?:tomorrow|αυριο)${E}`), () => 1],
  [rx(`${B}${PRE}(?:yesterday|χθεσ|χτεσ)${E}`), () => -1],
  [rx(`${B}${PRE}(?:today|tonight|this evening|σημερα|αποψε)${E}`), () => 0],
  [rx(`${B}(?:in|σε)\\s+(\\d+|${SMALL_WORDS})\\s+(days?|weeks?|μερεσ|μερα|ημερεσ|ημερα|εβδομαδεσ|εβδομαδα|βδομαδεσ|βδομαδα)${E}`),
    (m) => { const n = smallNum(m[1]); return n === undefined ? null : n * (/^(w|ε|β)/.test(m[2]) ? 7 : 1); }],
  [rx(`${B}(?:next week|in a week|${PRE}(?:αλλη|επομενη)\\s+(?:ε)?βδομαδα|σε μια (?:ε)?βδομαδα)${E}`), () => 7],
  [rx(`${B}${PRE}(${Object.keys(WEEKDAYS).join('|')})${E}`), (m, today) => {
    const [y, mo, d] = today.split('-').map(Number);
    const now = new Date(y, mo - 1, d).getDay();
    let diff = (WEEKDAYS[m[1]] - now + 7) % 7;
    if (diff === 0) diff = 7;
    return diff;
  }],
];

export function takeDate(t, today) {
  for (const [re, fn] of DATE_PATTERNS) {
    const m = t.n.match(re);
    if (!m) continue;
    const days = fn(m, today);
    if (days === null || days === undefined) continue;
    t.cut(m.index, m.index + m[0].length);
    return addDays(today, days);
  }
  return null;
}

// ---------- Matching contacts, categories, records ----------
const stem = (w) => w.length > 4 ? w.replace(/(οσ|ησ|ασ|ου|α|η|ο|σ|s)$/u, '') : w;

export function matchContact(norm, contacts = []) {
  const words = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let best = null, bestScore = 0, tie = false;
  for (const c of contacts) {
    const full = fold(c.name).trim();
    if (!full) continue;
    let score = 0;
    if (rx(`${B}${full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}${E}`).test(norm)) score = 10;
    else {
      for (const tok of full.split(/\s+/).filter(x => x.length >= 3)) {
        const st = stem(tok);
        if (words.some(w => w === tok || (st.length >= 3 && w.startsWith(st) && w.length <= tok.length + 1))) score += 2;
      }
      if (c.company && fold(c.company).length >= 3 && norm.includes(fold(c.company))) score += 3;
    }
    if (score > bestScore) { best = c; bestScore = score; tie = false; }
    else if (score && score === bestScore) tie = true;
  }
  return bestScore && !tie ? best : null;
}

// Greek (and a few English) words for the default categories.
const CATEGORY_WORDS = {
  'Rent': ['rent', 'ενοικ', 'νοικ'],
  'Salaries': ['salar', 'wage', 'payroll', 'μισθ', 'μεροκαματ'],
  'Supplies': ['suppl', 'material', 'αναλωσιμ', 'υλικ', 'προμηθει'],
  'Travel': ['travel', 'fuel', 'gas', 'petrol', 'taxi', 'ταξιδ', 'βενζιν', 'καυσιμ', 'ταξι', 'διοδι', 'εισιτηρ'],
  'Marketing': ['marketing', 'advert', 'ads', 'διαφημ', 'μαρκετινγκ', 'προωθησ'],
  'Utilities': ['utilit', 'electric', 'water', 'internet', 'phone bill', 'ρευμα', 'νερο', 'νερου', 'δεη', 'ιντερνετ', 'τηλεφων', 'λογαριασμ'],
  'Software': ['software', 'subscription', 'λογισμικ', 'συνδρομ', 'προγραμμα'],
  'Taxes': ['tax', 'vat', 'φορ', 'εφορια', 'φπα', 'εφκα', 'ενφια'],
  'Sales': ['sale', 'sold', 'πωλησ', 'πουλησ'],
  'Services': ['service', 'υπηρεσι'],
  'Consulting': ['consult', 'συμβουλ'],
};

export function matchCategory(norm, categories = []) {
  for (const cat of categories) {
    const f = fold(cat).trim();
    if (f && rx(`${B}${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(norm)) return cat;
  }
  for (const cat of categories) {
    const words = CATEGORY_WORDS[cat];
    if (words && stemRe(words).test(norm)) return cat;
  }
  return null;
}

function fallbackCategory(list, type) {
  const other = list.find(c => /^other/i.test(c));
  return other || list[list.length - 1] || (type === 'in' ? 'Other income' : 'Other');
}

function tokens(norm) {
  return norm.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !FILLER_SET.has(w));
}

function bestReminder(norm, reminders) {
  const want = tokens(norm).map(stem);
  let best = null, bestScore = 0;
  for (const r of reminders) {
    if (r.done) continue;
    const have = tokens(fold(r.title)).map(stem);
    const score = want.filter(w => have.some(x => x.startsWith(w) || w.startsWith(x))).length;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  return best;
}

function invoiceDigits(number) {
  if (number === undefined || number === null) return null;
  const m = String(number).match(/(\d+)\D*$/);
  return m ? Number(m[1]) : null;
}

// Invoices still open to change (not sent to the computer for issuing).
const unlockedInvoice = (i) => !i.issue || (i.issue.status === 'failed' && !i.issue.needsCheck);
const byNewest = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.number).localeCompare(String(a.number));
const LAST_RE = rx(`${B}(?:last|latest|newest|τελευταιο|τελευταιου|τελευταια|πιο προσφατο)${E}`);

const pickInvoice = (list) => { const s = [...list].sort(byNewest); return s.find(unlockedInvoice) || s[0] || null; };
const numberIs = (i, want) => invoiceDigits(i.number) === want || invoiceDigits(i.localNumber) === want;

// An invoice named by its number, its client, or "the last one". Prefers ones not issued yet.
function findInvoice(norm, data, contact) {
  const invoices = data.invoices || [];
  const num = norm.match(/\d+/);
  if (num) {
    const hits = invoices.filter(i => (!contact || i.contactId === contact.id) && numberIs(i, Number(num[0])));
    if (hits.length) return pickInvoice(hits);
  }
  if (contact) {
    const mine = invoices.filter(i => i.contactId === contact.id);
    if (mine.length) return pickInvoice(mine);
  }
  if (LAST_RE.test(norm)) return pickInvoice(invoices);
  return null;
}

// Amount said in a short answer ("πεντακόσια" is not understood, "500" is).
export function amountIn(text) {
  return takeAmount(new Text(text || ''));
}

// "maria παπάκι gmail τελεία com" → "maria@gmail.com"
export function spokenEmail(s) {
  const words = String(s || '').trim().split(/\s+/).filter(Boolean);
  let out = '';
  for (let i = 0; i < words.length; i++) {
    const w = fold(words[i]).replace(/[.,;!?]+$/, '');
    const next = words[i + 1] ? fold(words[i + 1]) : '';
    if (['παπακι', 'at', 'ατ', 'ετ'].includes(w)) out += '@';
    else if (['τελεια', 'dot', 'ντοτ', 'τελιτσα'].includes(w)) out += '.';
    else if (w === 'κατω' && next.startsWith('παυλα')) { out += '_'; i++; }
    else if (w === 'underscore') out += '_';
    else if (['παυλα', 'dash', 'hyphen'].includes(w)) out += '-';
    else out += words[i].replace(/[,;!?]+$/, '');
  }
  return out.toLowerCase().replace(/\.+$/, '');
}

// ---------- Wake word, yes / no ----------
const WAKE_WORDS = ['γραμματεα', 'γραμματεασ', 'γραμματεια', 'γραμματευ', 'secretary'];
const WAKE_RE = rx(`${B}(?:(?:hey|hi|ok|okay|ε|ρε|γεια σου|ελα)\\s+)?(?:${alt(WAKE_WORDS)})${E}[\\s,.!?:;-]*`);

// "Γραμματέα, κόψε τιμολόγιο…" → { rest: 'κόψε τιμολόγιο…' }; null when the wake word isn't there.
export function detectWake(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  const m = fold(raw).match(WAKE_RE);
  return m ? { rest: raw.slice(m.index + m[0].length).trim() } : null;
}

const YES_RE = wordRe(['ναι', 'ενταξει', 'οκ', 'οκει', 'ok', 'okay', 'σωστα', 'σωστο', 'ακριβωσ', 'προχωρα', 'προχωρησε', 'μαλιστα', 'βεβαια', 'βεβαιωσ',
  'φυσικα', 'εκδωσε', 'εκδωσε το', 'κοψε το', 'βγαλε το', 'στειλε το', 'κανε το', 'yes', 'yeah', 'yep', 'yup', 'sure', 'go ahead', 'do it', 'confirm',
  'correct', 'right', 'issue it', 'send it']);
const NO_RE = wordRe(['οχι', 'ακυρο', 'ακυρωσε', 'ακυρωση', 'σταματα', 'σταματησε', 'μην', 'μη', 'αστο', 'αφησε το', 'περιμενε', 'no', 'nope', 'nah',
  'cancel', 'stop', 'dont', "don't", 'wait', 'not now']);

export function parseYesNo(text) {
  const n = fold(text).replace(/[.!?,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return null;
  const y = n.match(YES_RE), no = n.match(NO_RE);
  if (y && no) return no.index <= y.index ? 'no' : 'yes';
  return no ? 'no' : y ? 'yes' : null;
}

// ---------- Times: "στις 9 και μισή", "at 8 pm" ----------
const TIME_RE = rx(`${B}(?:στισ|at|για τισ)\\s+(\\d{1,2})(?:[:.](\\d{2})|\\s+(και|παρα)\\s+(μιση|τεταρτο))?(?:\\s*(am|pm|a\\.m\\.|p\\.m\\.|π\\.?\\s?μ\\.?|μ\\.?\\s?μ\\.?|o'?clock|η ωρα|το πρωι|το μεσημερι|το απογευμα|το βραδυ|in the morning|in the afternoon|in the evening|at night))?(?![\\p{L}\\p{N}])`);

// Cuts a clock time out of the text. With no "am/pm", 1–7 means the afternoon (nobody books 5 in the morning).
function takeTime(t) {
  const m = t.n.match(TIME_RE);
  if (!m) return null;
  let h = Number(m[1]);
  let min = m[2] ? Number(m[2]) : m[4] === 'μιση' ? 30 : m[4] ? 15 : 0;
  if (m[3] === 'παρα') { if (m[4] !== 'τεταρτο') return null; h -= 1; min = 45; }
  const ap = (m[5] || '').replace(/[.\s]/g, '');
  if (/^(pm|μμ|τομεσημερι|τοαπογευμα|τοβραδυ|intheafternoon|intheevening|atnight)$/.test(ap)) { if (h < 12) h += 12; }
  else if (/^(am|πμ|τοπρωι|inthemorning)$/.test(ap)) { if (h === 12) h = 0; }
  else if (h >= 1 && h <= 7) h += 12;
  if (h < 0 || h > 23 || min > 59) return null;
  t.cut(m.index, m.index + m[0].length);
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// "στις 8 και μισή" → "08:30" (for answers to "what time?")
export function timeIn(text) {
  const s = String(text || '').trim();
  return takeTime(new Text(/^\d/.test(s) ? 'στις ' + s : s));
}

// ---------- VAT words: "με ΦΠΑ", "συν ΦΠΑ", "ΦΠΑ 13%" ----------
const VAT_WORD = '(?:φπα|φ\\.\\s?π\\.\\s?α\\.?|φ\\s+π\\s+α|vat)';
const VAT_PCT = '(?:\\s+(\\d{1,2})\\s*(?:%|τοισ εκατο|percent|per cent)?)?(?![\\p{L}\\p{N}])';
const VAT_ZERO = rx(`${B}(?:(?:μηδενικο|μηδενικοσ|zero)\\s+${VAT_WORD}|απαλλαγη\\s+(?:απο\\s+)?(?:το\\s+)?${VAT_WORD}|${VAT_WORD}\\s+(?:exempt|free)|no\\s+${VAT_WORD})(?![\\p{L}\\p{N}])`);
const VAT_INCL = rx(`${B}(?:μαζι\\s+με|με|including|incl\\.?|inclusive\\s+of|with)\\s+(?:το\\s+|the\\s+)?${VAT_WORD}${VAT_PCT}`);
const VAT_EXCL = rx(`(?:${B}(?:συν|πλεον|plus|χωρισ|excluding|excl\\.?|before|without)\\s+|\\+\\s*)(?:το\\s+|the\\s+)?${VAT_WORD}${VAT_PCT}`);
const VAT_RATE = rx(`${B}${VAT_WORD}\\s+(\\d{1,2})\\s*(?:%|τοισ εκατο|percent|per cent)?(?![\\p{L}\\p{N}])`);
const VAT_RATES = [24, 13, 6, 17, 9, 4, 0];

function takeVat(t) {
  const out = {};
  const zm = t.n.match(VAT_ZERO);
  if (zm) { out.vatRate = 0; t.cut(zm.index, zm.index + zm[0].length); }
  for (const [re, incl] of [[VAT_INCL, true], [VAT_EXCL, false], [VAT_RATE, null]]) {
    const m = t.n.match(re);
    if (!m) continue;
    if (incl !== null && out.pricesIncludeVat === undefined) out.pricesIncludeVat = incl;
    if (m[1] !== undefined && VAT_RATES.includes(Number(m[1]))) out.vatRate = Number(m[1]);
    t.cut(m.index, m.index + m[0].length);
  }
  return out;
}

// ---------- Changing data: "άλλαξε το τηλέφωνο του Γιάννη σε …" ----------
const UPDATE_VERB = rx(`^(?:please\\s+)?(?:αλλαξε|αλλαξτε|διορθωσε|ενημερωσε|change|update|correct|fix|edit)${E}`);
const PUT_VERB = rx(`^(?:please\\s+)?(?:βαλε|προσθεσε|γραψε|add|put)${E}`);
const MOVE_VERB = rx(`^(?:please\\s+)?(?:μετεφερε|μεταφερε|μεταθεσε|αναβαλε|μετακινησε|move|reschedule|postpone)${E}`);
const REMINDER_WORD = rx(`${B}(?:reminder|υπενθυμιση|υπενθυμισησ)${E}`);
const MONEY_WORD = rx(`${B}(?:εξοδο|εξοδου|expense|πληρωμη|εσοδο|εσοδου|income|εισπραξη|ποσο|κινηση|entry|transaction)${E}`);
const DUE_WORD = rx(`${B}(?:ληξη|ληξησ|προθεσμια|due date|due|πληρωτεο)${E}`);
const SEP = rx(`${B}(?:σε|να\\s+γινει|να\\s+ειναι|ειναι|γινεται|to|is|into)${E}|[:=]`, 'g');
const FIELDS = [
  ['phone', ['τηλεφωνο', 'τηλεφωνου', 'κινητο', 'κινητου', 'τηλ', 'phone', 'phone number', 'mobile', 'cell']],
  ['email', ['email', 'e-mail', 'e mail', 'ημειλ', 'ιμειλ', 'μειλ', 'mail']],
  ['address', ['διευθυνση', 'διευθυνσησ', 'address']],
  ['taxId', ['αφμ', 'α φ μ', 'vat number', 'tax id', 'tax number', 'afm']],
  ['taxOffice', ['δου', 'δ ο υ', 'tax office']],
  ['company', ['εταιρεια', 'εταιρειασ', 'επωνυμια', 'επωνυμιασ', 'company']],
  ['name', ['ονομα', 'name']],
].map(([field, words]) => [field, wordRe(words)]);

function findField(norm) {
  let best = null;
  for (const [field, re] of FIELDS) {
    const m = norm.match(re);
    if (m && (!best || m.index < best.m.index)) best = { field, m };
  }
  // "διεύθυνση email" is the email address
  if (best && best.field === 'address') {
    const em = norm.match(FIELDS.find(f => f[0] === 'email')[1]);
    if (em && em.index > best.m.index && em.index - (best.m.index + best.m[0].length) <= 2) best = { field: 'email', m: { index: best.m.index, 0: norm.slice(best.m.index, em.index + em[0].length) } };
  }
  return best;
}

function parseUpdate(raw, n, data) {
  if (W.reminder.test(n) || W.contact.test(n) || W.newInvoice.test(n)) return null;
  const upd = n.match(UPDATE_VERB), put = n.match(PUT_VERB), mv = n.match(MOVE_VERB);
  const verb = upd || mv || put;
  if (!verb) return null;

  // A reminder to another day: "μετέφερε την υπενθύμιση για τον Γιάννη την Παρασκευή"
  if (mv || (upd && REMINDER_WORD.test(n))) {
    const t = new Text(raw);
    t.cut(0, verb[0].length);
    t.cutAll(REMINDER_WORD);
    const due = takeDate(t, data.today);
    const r = bestReminder(t.n, data.reminders || []);
    if (!due) return { action: 'needMore', kind: 'date' };
    return r ? { action: 'update', target: 'reminder', id: r.id, field: 'due', value: due } : { action: 'notFound', kind: 'reminder' };
  }

  // The last money entry: "διόρθωσε το τελευταίο έξοδο σε 50"
  if (upd && MONEY_WORD.test(n) && LAST_RE.test(n) && !W.invoice.test(n)) {
    const type = /εξοδ|expense|πληρωμ/.test(n) ? 'out' : /εσοδ|income|εισπραξ/.test(n) ? 'in' : null;
    const t = new Text(raw);
    t.cut(0, upd[0].length);
    const amount = takeAmount(t);
    if (!amount) return { action: 'needMore', kind: 'amount' };
    const list = (data.money || []).filter(e => !e.invoiceId && (!type || e.type === type));
    const last = [...list].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.date || '').localeCompare(String(a.date || '')))[0];
    return last ? { action: 'update', target: 'money', id: last.id, field: 'amountCents', value: amount } : { action: 'notFound', kind: 'money' };
  }

  // An invoice: "άλλαξε το ποσό στο τιμολόγιο 13 σε 600", "change the due date of invoice 12 to Friday"
  if (upd && W.invoice.test(n)) {
    const t = new Text(raw);
    t.cut(0, upd[0].length);
    const seps = [...t.n.matchAll(SEP)];
    const sep = seps[seps.length - 1];
    const before = sep ? t.n.slice(0, sep.index) : t.n;
    const contact = matchContact(before, data.contacts);
    const inv = findInvoice(before, data, contact);
    if (!inv) return { action: 'notFound', kind: 'invoice' };
    if (DUE_WORD.test(n)) {
      const due = takeDate(new Text(t.o), data.today);
      return due ? { action: 'update', target: 'invoice', id: inv.id, field: 'due', value: due } : { action: 'needMore', kind: 'date' };
    }
    const amount = sep ? takeAmount(new Text(t.o.slice(sep.index + sep[0].length))) : null;
    if (amount) return { action: 'update', target: 'invoice', id: inv.id, field: 'amount', value: amount };
    return { action: 'go', hash: '#/invoices/' + inv.id };
  }

  // A contact's details: phone, email, address, ΑΦΜ, ΔΟΥ, company, name
  const fm = findField(n);
  if (!fm || (put && !upd && fm.m.index > put[0].length + 8)) return null;
  const field = fm.field;
  const t = new Text(raw);
  t.cut(0, verb[0].length);
  t.cut(fm.m.index, fm.m.index + fm.m[0].length);
  let value = '', contact = null;
  if (field === 'phone' || field === 'taxId') {
    const pm = t.n.match(field === 'phone' ? /\+?\d[\d\s-]{5,}\d/u : /\d[\d\s]{7,}\d/u);
    if (!pm) return { action: 'needMore', kind: field };
    value = pm[0].replace(/[\s-]/g, '');
    t.cut(pm.index, pm.index + pm[0].length);
    if (field === 'taxId' && !/^\d{9}$/.test(value)) return { action: 'needMore', kind: 'taxId' };
    contact = matchContact(t.n, data.contacts);
  } else {
    const sep = [...t.n.matchAll(SEP)].find(s => s.index > fm.m.index);
    if (sep) {
      value = trimFiller(t.o.slice(sep.index + sep[0].length).trim());
      contact = matchContact(t.n.slice(0, sep.index), data.contacts);
    } else {
      // "βάλε ΔΟΥ στον Γιάννη Α΄ Αθηνών": what is left after the client's name
      contact = matchContact(t.n, data.contacts);
      if (contact) for (const tok of fold(contact.name).split(/\s+/).filter(x => x.length >= 3)) t.cutAll(rx(`${B}${stem(tok)}\\p{L}{0,3}${E}`));
      value = trimFiller(t.rest());
    }
    if (field === 'email') {
      value = spokenEmail(value);
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(value)) return { action: 'needMore', kind: 'email' };
    } else if (field === 'name') value = capWords(value);
    else value = cap(value);
  }
  if (!contact) return { action: 'notFound', kind: 'contact' };
  if (!value) return { action: 'needMore', kind: field };
  return { action: 'update', target: 'contact', id: contact.id, field, value };
}

// ---------- Issuing on the computer: "έκδωσε το τιμολόγιο 13", "issue the last invoice" ----------
// Group 2 verbs ("στείλε", "send") only count with "στον υπολογιστή": "στείλε το τιμολόγιο στη Sara" means e-mail it.
const ISSUE_VERB = rx(`^(?:please\\s+)?(?:(εκδωσε|εκδωστε|εξεδωσε|εκδοση|κοψε|κοψτε|βγαλε|issue)|(περασε|στειλε|post|send|push))${E}`);
const ISSUE_ANYWHERE = rx(`${B}(?:και\\s+|and\\s+)?(?:εκδωσε|εκδωστε|issue)(?:\\s+(?:το|it|αμεσωσ|τωρα|now|right away))*${E}`);
const ISSUE_FIRST = rx(`^(?:please\\s+)?(?:κοψε|κοψτε|βγαλε|εκδωσε|εκδωστε|εξεδωσε|εκδοση|issue|raise)${E}`);
const TO_PC = rx(`${B}(?:στον\\s+υπολογιστη|στο\\s+pc|στο\\s+προγραμμα(?:\\s+τιμολογησησ)?|to\\s+the\\s+(?:computer|pc|program|office)|on\\s+the\\s+(?:computer|pc))${E}`);
const INVOICE_NUM = rx(`${B}(?:invoice|τιμολογιο|τιμολογιου)\\s+(?:(?:number|no\\.?|#|νουμερο|αριθμοσ|αριθμο|με\\s+αριθμο|νο)\\s*)?(\\d+)(?![\\p{L}\\p{N}]|[.,]\\d)`);
const JUST_IT = rx(`^(?:(?:το|it|this|one|αυτο|τωρα|now|please|παρακαλω|αμεσωσ|right|away)\\s*)*$`);

function parseIssue(raw, n, data) {
  const vm = n.match(ISSUE_VERB);
  if (!vm) return null;
  let rest = n.slice(vm[0].length);
  const toPc = TO_PC.test(rest);
  if (vm[2] && !toPc) return null;
  rest = rest.replace(TO_PC, ' ').replace(/\s+/g, ' ').trim();
  // "έκδωσέ το": the invoice on the screen
  if (JUST_IT.test(rest)) return data.currentInvoiceId ? { action: 'issueInvoice', invoiceId: data.currentInvoiceId } : { action: 'needMore', kind: 'invoice' };
  if (!W.invoice.test(rest)) return null;
  const num = rest.match(INVOICE_NUM);
  if (num) {
    const hits = (data.invoices || []).filter(i => numberIs(i, Number(num[1])));
    if (hits.length) return { action: 'issueInvoice', invoiceId: pickInvoice(hits).id };
  }
  if (W.newInvoice.test(n)) return null; // "κόψε τιμολόγιο στη Sara 500": a new invoice
  const inv = findInvoice(rest, data, matchContact(rest, data.contacts));
  return inv ? { action: 'issueInvoice', invoiceId: inv.id } : { action: 'notFound', kind: 'invoice' };
}

// ---------- "Πάρε με τηλέφωνο κάθε πρωί στις 8", "call me tomorrow at 10 about the offer" ----------
const CALL_ME = rx(`^(?:please\\s+)?(?:παρε\\s+με|παιρνε\\s+με|καλεσε\\s+με|καλε\\s+με|τηλεφωνησε\\s+μου|τηλεφωνα\\s+μου|ξυπνα\\s+με|call\\s+me|ring\\s+me|phone\\s+me|wake\\s+me(?:\\s+up)?)${E}`);
const EVERY = rx(`${B}(?:καθε|every|daily|καθημερινα|each)${E}`);
const STOP_CALLS = rx(`^(?:please\\s+)?(?:μη[ν]?\\s+με\\s+(?:παιρνεισ|καλεισ|ξαναπαρεισ)|(?:σταματα|σταματησε|κλεισε|ακυρωσε)\\s+(?:τισ\\s+|την\\s+)?(?:καθημερινεσ\\s+|καθημερινη\\s+|πρωινεσ\\s+|πρωινη\\s+)?(?:κλησεισ|κληση)|stop\\s+(?:the\\s+)?(?:daily\\s+)?call(?:s|ing\\s+me)?|(?:don'?t|do\\s+not)\\s+call\\s+me)`);
const CALL_FILLER = wordRe(['τηλεφωνο', 'στο τηλεφωνο', 'on the phone', 'να μου θυμισεισ', 'για να μου θυμισεισ', 'και θυμισε μου', 'να μου πεισ', 'to remind me', 'and remind me', 'remind me']);

function parseCall(raw, n, data) {
  if (STOP_CALLS.test(n)) return { action: 'setCallTime', time: '' };
  const cm = n.match(CALL_ME);
  if (!cm) return null;
  const greek = /[Ͱ-Ͽ]/u.test(cm[0]);
  const t = new Text(raw);
  t.cut(0, cm[0].length);
  let time = takeTime(t);
  if (EVERY.test(t.n)) return time ? { action: 'setCallTime', time } : { action: 'needMore', kind: 'time' };
  let due = takeDate(t, data.today);
  if (!time && !due) return { action: 'callNow' };
  if (!time) time = '09:00';
  if (!due) due = data.nowTime && time <= data.nowTime ? addDays(data.today, 1) : data.today;
  t.cutAll(CALL_FILLER);
  const contact = matchContact(t.n, data.contacts);
  const title = cap(trimFiller(t.rest())) || (greek ? 'Κλήση από τον Γραμματέα' : 'Call from your secretary');
  return { action: 'addReminder', reminder: { title, due, time, contactId: contact ? contact.id : '' }, call: true };
}

// ---------- Command words ----------
const W = {
  help: wordRe(['help', 'what can i say', 'commands', 'voice commands', 'βοηθεια', 'τι μπορω να πω', 'εντολεσ', 'φωνητικεσ εντολεσ']),
  backup: wordRe(['back up', 'backup', 'make a backup', 'αντιγραφο ασφαλειασ', 'αντιγραφα ασφαλειασ', 'μπακαπ', 'backup now']),
  invoice: stemRe(['invoice', 'τιμολογ', 'αποδειξ']),
  paidInvoice: wordRe(['paid', 'settled', 'is paid', 'got paid', 'πληρωθηκε', 'εξοφληθηκε', 'εξοφλησε', 'εξοφλησαν', 'πληρωσε', 'πληρωσαν', 'εξοφλημενο', 'πληρωμενο', 'εξοφληση']),
  newInvoice: rx(`^(?:please\\s+)?(?:new|create|make|add|issue|send|raise|νεο|φτιαξε|κοψε|κοψτε|δημιουργησε|βγαλε|εκδωσε|εκδωστε|εξεδωσε|εκδοση|καινουριο|καινουργιο)\\s+(?:an?\\s+|ενα\\s+|νεο\\s+|new\\s+)?(?:invoice|τιμολογιο|τιμολογιου)${E}|^(?:invoice|τιμολογιο)\\s+(?:for|to|για|στον|στην|στο|σε)${E}`),
  briefing: rx(`^(?:please\\s+)?(?:(?:γεια\\s+σου|καλημερα|καλησπερα|good\\s+morning|good\\s+afternoon|good\\s+evening|hello|hi)(?:\\s+(?:γραμματεα|secretary))?$|ενημερωσε\\s+με|ενημερωση(?:\\s+(?:τησ\\s+)?(?:ημερασ|μερασ))?$|τι\\s+νεα|τι\\s+τρεχει|τι\\s+εχουμε(?:\\s+σημερα)?$|brief\\s+me|(?:daily\\s+)?briefing$|what'?s\\s+new|catch\\s+me\\s+up|morning\\s+report)`),
  done: rx(`^(?:mark\\s+)?(?:done|complete|completed|finished|finish|i did|tick off|check off|εγινε|ολοκληρωσα|ολοκληρωθηκε|ολοκληρωσε|τελειωσα|τελειωσε|εκανα|τσεκαρε|σημειωσε ωσ εγινε)${E}`),
  reminder: rx(`^(?:(?:please\\s+)?remind me(?:\\s+to)?|(?:add|set|new|create)\\s+(?:a\\s+)?reminder(?:\\s+(?:to|for))?|reminder(?:\\s+(?:to|for))?|θυμ[ιη]σε\\s+μου(?:\\s+να)?|(?:βαλε|προσθεσε|νεα|φτιαξε)\\s+(?:μια\\s+)?υπενθυμιση(?:\\s+(?:να|για))?|υπενθυμιση(?:\\s+(?:να|για))?|να\\s+μη[ν]?\\s+ξεχασω(?:\\s+να)?)${E}`),
  contact: rx(`^(?:(?:add|new|create|save)\\s+(?:a\\s+)?(?:new\\s+)?(?:contact|client|customer|supplier)|(?:νεα|καινουρια|καινουργια)\\s+επαφη|(?:νεοσ|καινουριοσ)\\s+(?:πελατησ|προμηθευτησ)|(?:προσθεσε|αποθηκευσε|καταχωρησε|βαλε|φτιαξε)\\s+(?:μια\\s+|νεα\\s+|την\\s+|τον\\s+|τη\\s+)*(?:επαφη|πελατη|προμηθευτη|πελατισσα))${E}`),
  supplier: stemRe(['supplier', 'vendor', 'προμηθευτ']),
  income: wordRe(['income', 'received', 'receive', 'got paid', 'paid me', 'earned', 'sold', 'money in', 'deposit', 'revenue',
    'εσοδο', 'εσοδα', 'εισπραξα', 'εισπραξαμε', 'εισπραξη', 'πηρα', 'πηραμε', 'μπηκαν', 'μπηκε', 'πουλησα', 'πουλησαμε', 'πληρωθηκα', 'με πληρωσε', 'μασ πληρωσε', 'κερδισα', 'καταθεση', 'εισροη']),
  expense: wordRe(['expense', 'expenses', 'spent', 'spend', 'paid', 'pay', 'bought', 'money out', 'cost', 'purchase',
    'εξοδο', 'εξοδα', 'πληρωσα', 'πληρωσαμε', 'ξοδεψα', 'ξοδεψαμε', 'αγορασα', 'αγορασαμε', 'εδωσα', 'δωσαμε', 'πληρωμη', 'χρεωση', 'εκροη']),
  owed: stemRe(['owe', 'unpaid', 'outstanding', 'χρωστ', 'απληρωτ', 'ανεξοφλ', 'οφειλ']),
  agenda: rx(`${B}(?:what do i have|what'?s on|agenda|my day|what'?s (?:due|next)|τι εχω|προγραμμα|ατζεντα|τι πρεπει να κανω|τι εχω να κανω)`),
  summary: stemRe(['profit', 'how much', 'how am i doing', 'how are we doing', 'summary', 'this month', 'κερδ', 'ποσα', 'ποσο', 'πωσ παω', 'πωσ παμε', 'συνοψη', 'αυτο το μηνα', 'αυτον τον μηνα', 'τζιρο', 'turnover']),
  search: rx(`^(?:search(?:\\s+for)?|find|look\\s+(?:up|for)|where is|ψαξε(?:\\s+(?:για|τον|την|το))?|βρεσ(?:\\s+(?:μου|τον|την|το))*|αναζητηση|αναζητησε|που ειναι)${E}`),
  navPrefix: rx(`^(?:go\\s+to|open|show(?:\\s+me)?|take me to|switch to|πηγαινε|παμε|ανοιξε|δειξε(?:\\s+μου)?|εμφανισε)(?:\\s+(?:the|my|στισ|στα|στο|στην|στη|στον|τισ|τα|το|την|τη|τον|τουσ|μου))*${E}`),
  theme: rx(`${B}(dark|light|σκοτειν|φωτειν|ανοιχτ)`),
};

const NAV = [
  ['today', ['today', 'home', 'dashboard', 'σημερα', 'αρχικη', 'σημερινα']],
  ['contacts', ['contacts', 'contact', 'clients', 'customers', 'people', 'επαφεσ', 'επαφη', 'πελατεσ', 'πελατολογιο']],
  ['money', ['money', 'finances', 'income and expenses', 'expenses', 'income', 'χρηματα', 'λεφτα', 'οικονομικα', 'εσοδα εξοδα', 'εσοδα και εξοδα', 'εξοδα', 'εσοδα', 'ταμειο']],
  ['invoices', ['invoices', 'invoice', 'τιμολογια', 'τιμολογιο']],
  ['reminders', ['reminders', 'reminder', 'tasks', 'to do', 'todo', 'υπενθυμισεισ', 'υπενθυμιση', 'εκκρεμοτητεσ', 'δουλειεσ']],
  ['settings', ['settings', 'preferences', 'options', 'ρυθμισεισ', 'επιλογεσ']],
];

function navTarget(s) {
  const t = s.replace(/[.!?]/g, '').trim();
  for (const [key, words] of NAV) if (words.includes(t)) return key;
  return null;
}

// ---------- The parser ----------
// data: { contacts, invoices, reminders, money, incomeCategories, expenseCategories, today,
//         nowTime ('HH:MM', optional), currentInvoiceId (the invoice on screen, optional) }
export function parseCommand(text, data = {}) {
  const today = data.today;
  let raw = String(text || '').replace(/\s+/g, ' ').trim();
  const wake = fold(raw).match(WAKE_RE);
  if (wake && wake.index === 0) {
    raw = raw.slice(wake[0].length).trim();
    if (!raw) return { action: 'wake' };
  }
  const n = fold(raw).replace(/[.!?]+$/, '');
  if (!raw) return { action: 'empty' };

  if (W.help.test(n) && n.split(' ').length <= 5) return { action: 'help' };
  if (W.backup.test(n)) return { action: 'backup' };

  // Mark an invoice paid: "invoice 12 is paid", "πληρώθηκε το τιμολόγιο του Γιάννη"
  if (W.invoice.test(n) && W.paidInvoice.test(n) && !W.newInvoice.test(n)) {
    const invoices = data.invoices || [];
    const num = n.match(/\d+/);
    let inv = null;
    if (num) {
      const hits = invoices.filter(i => numberIs(i, Number(num[0])));
      inv = hits.find(i => i.status !== 'paid') || hits[0] || null;
    }
    if (!inv) {
      const c = matchContact(n, data.contacts);
      if (c) {
        const open = invoices.filter(i => i.contactId === c.id && i.status !== 'paid').sort((a, b) => b.date.localeCompare(a.date));
        inv = open[0] || null;
      }
    }
    return inv ? { action: 'markPaid', invoiceId: inv.id } : { action: 'notFound', kind: 'invoice' };
  }

  // Tick a reminder off: "done call Ahmed", "έγινε το τηλέφωνο στον Γιάννη"
  const dm = n.match(W.done);
  if (dm) {
    const rest = n.slice(dm[0].length);
    const r = bestReminder(rest, data.reminders || []);
    return r ? { action: 'completeReminder', reminderId: r.id } : { action: 'notFound', kind: 'reminder' };
  }

  // The day's briefing: "καλημέρα", "ενημέρωσέ με", "brief me"
  if (W.briefing.test(n)) return { action: 'briefing' };

  // Official issuing, changes to saved data, calls
  const issue = parseIssue(raw, n, data);
  if (issue) return issue;
  const update = parseUpdate(raw, n, data);
  if (update) return update;
  const call = parseCall(raw, n, data);
  if (call) return call;

  // Reminder: "remind me to call Ahmed tomorrow", "θύμισέ μου να πάρω τον Γιάννη την Παρασκευή στις 10"
  const rm = n.match(W.reminder);
  if (rm) {
    const t = new Text(raw);
    t.cut(0, rm[0].length);
    const time = takeTime(t);
    let due = takeDate(t, today);
    if (!due && time && data.nowTime && time <= data.nowTime) due = addDays(today, 1);
    const contact = matchContact(t.n, data.contacts);
    let title = cap(trimFiller(t.rest()));
    if (!title) return { action: 'needMore', kind: 'reminder' };
    // «θύμισέ μου να πάρω τον Γιάννη» → «Να πάρω τον Γιάννη» (reads right when it is said back)
    if (/(?:^|\s)να$/u.test(rm[0]) || /^να(?=\s)/u.test(fold(t.rest()))) title = 'Να ' + title.charAt(0).toLocaleLowerCase() + title.slice(1);
    const reminder = { title, due: due ?? today, contactId: contact ? contact.id : '' };
    if (time) reminder.time = time;
    return { action: 'addReminder', reminder };
  }

  // Contact: "new contact Ahmed Ali 6971234567", "νέα επαφή Γιάννης Παπαδόπουλος"
  const cm = n.match(W.contact);
  if (cm) {
    const type = W.supplier.test(cm[0]) ? 'supplier' : 'client';
    const t = new Text(raw);
    t.cut(0, cm[0].length);
    let phone = '';
    const pm = t.n.match(/\+?\d[\d\s-]{5,}\d/u);
    if (pm) { phone = pm[0].replace(/[\s-]/g, ''); t.cut(pm.index, pm.index + pm[0].length); }
    t.cutAll(wordRe(['phone', 'phone number', 'number', 'mobile', 'with phone', 'τηλεφωνο', 'κινητο', 'με τηλεφωνο', 'με κινητο', 'αριθμο', 'νουμερο', 'τηλ']));
    t.cutAll(wordRe(['client', 'customer', 'supplier', 'named', 'called', 'πελατη', 'πελατησ', 'προμηθευτη', 'προμηθευτησ', 'ονομα', 'με ονομα', 'λεγεται', 'που λεγεται']));
    const name = capWords(trimFiller(t.rest()));
    if (!name) return { action: 'needMore', kind: 'contact' };
    return { action: 'addContact', contact: { name, phone, type } };
  }

  // New invoice: "new invoice for Ahmed 500 for website design",
  // "κόψε τιμολόγιο στη Sara 500 συν ΦΠΑ για σχεδιασμό" (κόψε / έκδωσε / issue: and send it to the computer)
  const im = n.match(W.newInvoice);
  if (im) {
    const t = new Text(raw);
    t.cut(0, im[0].length);
    const issueAlso = ISSUE_FIRST.test(n) || ISSUE_ANYWHERE.test(t.n);
    t.cutAll(ISSUE_ANYWHERE);
    t.cutAll(TO_PC);
    const vat = takeVat(t);
    const contact = matchContact(t.n, data.contacts);
    const amountCents = takeAmount(t);
    if (contact) {
      // Remove the contact's words so the rest can be the line description.
      for (const tok of fold(contact.name).split(/\s+/).filter(x => x.length >= 3)) {
        const st = stem(tok);
        t.cutAll(rx(`${B}${st}\\p{L}{0,3}${E}`));
      }
      if (contact.company && fold(contact.company).trim().length >= 3) t.cutAll(rx(`${B}${fold(contact.company).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}${E}`));
    }
    const desc = cap(trimFiller(t.rest()));
    const out = { action: 'newInvoice', contactId: contact ? contact.id : '', amountCents, desc };
    if (issueAlso) out.issue = true;
    if (vat.vatRate !== undefined) out.vatRate = vat.vatRate;
    if (vat.pricesIncludeVat !== undefined) out.pricesIncludeVat = vat.pricesIncludeVat;
    return out;
  }

  // Money in / out with an amount: "spent 45 euros on fuel", "έσοδο 200 από τον Γιάννη για συμβουλευτική"
  const inM = n.match(W.income), outM = n.match(W.expense);
  let type = null, kw = null;
  if (inM && outM) {
    if (inM.index < outM.index || (inM.index === outM.index && inM[0].length >= outM[0].length)) { type = 'in'; kw = inM; } else { type = 'out'; kw = outM; }
  } else if (inM) { type = 'in'; kw = inM; } else if (outM) { type = 'out'; kw = outM; }
  if (type && NUM_RE.test(n)) {
    const t = new Text(raw);
    t.cut(kw.index, kw.index + kw[0].length);
    t.cutAll(wordRe(['add', 'new', 'i', 'we', 'record', 'προσθεσε', 'βαλε', 'καταχωρησε', 'νεο', 'ενα']));
    const amountCents = takeAmount(t);
    if (amountCents) {
      const date = takeDate(t, today) ?? today;
      const list = type === 'in' ? (data.incomeCategories || []) : (data.expenseCategories || []);
      const category = matchCategory(t.n, list) || fallbackCategory(list, type);
      const contact = matchContact(t.n, data.contacts);
      const note = cap(trimFiller(t.rest()));
      return { action: 'addMoney', entry: { type, amountCents, date, category, contactId: contact ? contact.id : '', note } };
    }
  }

  // Questions
  if (W.owed.test(n)) return { action: 'owed' };
  if (W.agenda.test(n)) return { action: 'agenda' };
  if (W.summary.test(n)) return { action: 'summary' };
  if (type) return { action: 'needMore', kind: 'amount' };

  // Theme
  const th = n.match(W.theme);
  if (th && /mode|theme|θεμα|λειτουργια|εμφανιση|χρωμα/.test(n)) return { action: 'theme', theme: /^(dark|σκοτειν)/.test(th[1]) ? 'dark' : 'light' };

  // Search
  const sm = n.match(W.search);
  if (sm) {
    const q = trimFiller(raw.slice(sm[0].length).trim());
    if (q) return { action: 'search', query: q };
  }

  // Navigation: "go to invoices", "άνοιξε τις επαφές", or just "τιμολόγια"
  const nm = n.match(W.navPrefix);
  const target = navTarget(nm ? n.slice(nm[0].length).trim() : n);
  if (target) return { action: 'go', hash: '#/' + target };
  if (nm) {
    const c = matchContact(n, data.contacts);
    if (c) return { action: 'go', hash: '#/contacts/' + c.id };
  }

  // Anything else: search for it.
  return { action: 'search', query: raw.replace(/[.!?]+$/, ''), fallback: true };
}
