// Voice: listen (browser or phone), understand (voice-parse.js), do the job, answer out loud.
// It can ask back — "Για ποιον πελάτη;", "Να το εκδώσω;" — and listen for the answer.
import * as db from './db.js';
import * as L from './logic.js';
import { parseCommand, detectWake, parseYesNo, amountIn, matchContact, fold } from './voice-parse.js';
import { h, icon, confirmDialog, openModal, toast } from './ui.js';
import { editContact, editMoney, editReminder, editInvoice, setInvoiceStatus, toggleReminder, blankInvoice, lockedInvoiceText, mayDeleteInvoice } from './forms.js';
import { backupNow } from './views/settings.js';
import { applyTheme } from './app.js';
import { voiceLang, uiLang } from './i18n.js';
import { isIssueLocked, canRequestIssue, issueProblems } from './invoicing.js';
import { isConnected, onAnnounce } from './bridge.js';
import { confirmIssueText, issueNow } from './views/issue.js';
import { buildBriefing, spokenMoney, speakable, speechText, urgentItems, urgentText } from './briefing.js';
import { ring, rescheduleCalls } from './call.js';
import * as speech from './speech.js';
import { isLocked } from './lock.js';

export { voiceLang };
export const voiceSupported = () => speech.canListen();

// ---------- Words shown and spoken ----------
const MSG = {
  en: {
    secretary: 'Secretary', listening: 'Listening…', heard: 'You said', typeTitle: 'Type a command',
    notHeard: 'I didn’t hear anything. Try again.', typeHere: 'Type a command…', send: 'Send', speak: 'Speak',
    noVoice: 'Speech recognition isn’t available here — type the command instead.',
    undo: 'Undo', edit: 'Edit', undone: 'Undone.', close: 'Close', help: 'Help', cancel: 'Cancel', openForm: 'Open the form',
    yes: 'Yes', no: 'No', sayYesNo: 'Please say “yes” or “no”.', cancelled: 'OK, cancelled.',
    consentTitle: 'Turn on voice commands?',
    consent: 'Secretary uses the microphone only while it is listening (the button is lit, or — if you turn it on — while it waits for the word “Secretary”). Your phone or browser turns your speech into text; the speech service (Google, Apple or Microsoft) may receive the recording for that. Your business data itself stays on this device and your own office computer.',
    consentOk: 'Turn on',
    errBlocked: 'The microphone is blocked. Allow it for this app, then try again.',
    errNoMic: 'No microphone was found.',
    errNetwork: 'Speech recognition needs an internet connection here.',
    errLang: 'Speech recognition doesn’t know the chosen language. Change it in Settings → Voice.',
    errBusy: 'The microphone is busy. Try again in a moment.',
    errOther: (e) => `Voice didn’t work (${e}). Try again.`,
    money: (type, amt, cat, who) => `${type === 'in' ? 'Income' : 'Expense'} added: ${amt}, ${cat}${who ? ', ' + who : ''}.`,
    contact: (name) => `Contact added: ${name}.`,
    reminder: (title, when) => `Reminder added: ${title}${when ? ', ' + when : ''}.`,
    callReminder: (when, time, title) => `I’ll call you ${when} at ${time}: ${title}.`,
    at: 'at',
    invoiceCreated: (num, who, amt) => `Draft invoice ${num} for ${who}, ${amt}.`,
    invoiceForm: 'Here is a new invoice. Fill in the rest and press Create.',
    defaultDesc: 'Services',
    askClient: 'Which client is it for?', askAmount: 'What’s the amount?',
    noSuchClient: (s) => `I couldn’t find a client called “${s}”.`, noAmountHeard: 'I didn’t catch an amount — say a number, like “500”.',
    paid: (num, amt) => `Invoice ${num} marked paid. ${amt} added to money in.`,
    alreadyPaid: (num) => `Invoice ${num} is already paid.`,
    done: (title) => `Done: ${title}.`,
    notFound: { invoice: 'I couldn’t find that invoice. Say its number, like “invoice 12”.', reminder: 'I couldn’t find that reminder.', contact: 'I couldn’t find that contact.', money: 'There is no entry like that to change.' },
    need: {
      amount: 'How much? Say it with the amount, like “expense 40 for fuel”.', reminder: 'What should I remind you about?', contact: 'What’s the contact’s name?',
      invoice: 'Which invoice? Say its number, like “issue invoice 12”, or open it and say “issue it”.', time: 'At what time? For example “every day at 9”.',
      date: 'For which day? For example “on Friday”.', phone: 'What’s the phone number?', email: 'I didn’t get the e-mail address. Say it like “maria at gmail dot com”.',
      taxId: 'A Greek tax number (ΑΦΜ) has 9 digits.', other: 'What should I write?',
    },
    backup: 'Backup downloaded.',
    go: (where) => `Opening ${where}.`,
    search: (q) => `Searching for “${q}”.`,
    summary: (inc, exp, prof) => `This month: ${inc} in, ${exp} out, profit ${prof}.`,
    owed: (n, amt, od) => n ? `${n} unpaid invoice${n === 1 ? '' : 's'}, ${amt} in total${od ? `, ${od} overdue` : ''}.` : 'Nobody owes you anything right now.',
    theme: (t) => t === 'dark' ? 'Dark mode on.' : 'Light mode on.',
    today: 'today', tomorrow: 'tomorrow',
    views: { today: 'Today', contacts: 'contacts', money: 'money', invoices: 'invoices', reminders: 'reminders', settings: 'settings' },
    // Issuing on the office computer
    notConnected: 'No office computer is connected for issuing. Connect it in Settings → Office computer.', connect: 'Connect a computer',
    issueQ: (who, total) => `Invoice for ${who}, ${total} in total. Shall I issue it?`,
    issueYes: 'Yes, issue it', issueNo: 'Not now',
    issued: (num) => `Issued: ${num}.`, testMode: 'Test mode — no real invoice was issued.', delivered: 'Delivered to the invoicing program.',
    notIssued: (err) => `It wasn’t issued: ${err}`, issueFailed: 'It wasn’t sent. Check the connection to the computer.',
    queued: 'The computer isn’t answering now. I’ll send it as soon as it connects.', waitingPc: 'The computer has it — waiting for the invoicing program. I’ll tell you when it’s done.',
    keptDraft: (num) => `OK, ${num} stays a draft.`, notNow: 'OK, I won’t issue it.',
    alreadyIssued: (num) => `Invoice ${num} is already issued.`, alreadySent: (num) => `Invoice ${num} is already on its way to the computer.`,
    needsCheck: 'That invoice needs a check on the computer first — it may already be issued.',
    noClient: 'That invoice has no client yet.', noAmount: 'That invoice has no amount yet.',
    laterIssued: (num, who) => `The computer issued ${num} for ${who}.`, laterDelivered: (who) => `The invoice for ${who} was delivered to the invoicing program.`,
    laterFailed: (who, err) => `The invoice for ${who} wasn’t issued: ${err}`,
    // Changing data
    fields: { phone: 'phone', email: 'e-mail', address: 'address', taxId: 'tax number (ΑΦΜ)', taxOffice: 'tax office (ΔΟΥ)', company: 'company', name: 'name' },
    updatedContact: (who, field, value) => `${who} — ${field}: ${value}.`,
    taxIdWarn: 'That tax number doesn’t look right — please check it.',
    updatedDue: (num, date) => `Invoice ${num} is now due ${date}.`, updatedAmount: (num, total, net) => net ? `Invoice ${num}: ${net} before VAT, ${total} with VAT.` : `Invoice ${num} now comes to ${total}.`,
    manyLines: 'That invoice has several lines — change it in the form.', paidLocked: 'That invoice is already paid — change it in the form if you must.',
    movedReminder: (title, when) => `Moved to ${when}: ${title}.`, updatedMoney: (amt) => `Changed to ${amt}.`,
    // Calls
    callSet: (time) => `I’ll call you every day at ${time} with what you need to know.`, callOff: 'OK, no more daily calls.',
    callingYou: 'Calling you now.', anythingElse: 'Anything I can do?', bye: 'OK. Have a good day!', tellMe: 'Tell me.',
    reminderCall: (title) => `Reminder: ${title}.`, callWho: (name) => `Call ${name}`, doneBtn: 'Done', snoozeBtn: 'In an hour',
    snoozed: (time) => `I’ll remind you again at ${time}.`, wakeYes: 'Yes?',
    helpTitle: 'Voice commands',
    helpIntro: 'Press the microphone (or the V key) — or say “Secretary” first if you turned that on — and say one of these. You can also type them. Anything else is searched.',
    examples: [
      ['Money', ['Expense 45 for fuel', 'Spent 120 on rent yesterday', 'Received 300 from Ahmed for consulting']],
      ['Reminders', ['Remind me to call Ahmed tomorrow at 10', 'Reminder send the offer on Friday', 'Done call Ahmed']],
      ['Contacts', ['New contact John Smith 6971234567', 'Add supplier Office World']],
      ['Invoices', ['Issue an invoice to Ahmed for 500 plus VAT for website design', 'Issue invoice 12', 'Issue the last invoice', 'Invoice 12 is paid']],
      ['Changes', ['Change Ahmed’s phone to 6971234567', 'Change Ahmed’s email to ahmed at example dot com', 'Change the due date of invoice 12 to Friday', 'Fix the last expense to 50']],
      ['Calls', ['Call me every day at 8', 'Call me tomorrow at 11 about the offer', 'Stop the daily calls', 'Good morning / Brief me']],
      ['Questions', ['How much profit this month?', 'Who owes me?', 'What do I have today?']],
      ['Other', ['Go to invoices', 'Search Ahmed', 'Back up now', 'Dark mode']],
    ],
  },
  el: {
    secretary: 'Γραμματέας', listening: 'Σε ακούω…', heard: 'Είπες', typeTitle: 'Γράψε εντολή',
    notHeard: 'Δεν άκουσα τίποτα. Δοκίμασε ξανά.', typeHere: 'Γράψε εντολή…', send: 'Αποστολή', speak: 'Μίλα',
    noVoice: 'Εδώ δεν υπάρχει αναγνώριση φωνής — γράψε την εντολή.',
    undo: 'Αναίρεση', edit: 'Επεξεργασία', undone: 'Αναιρέθηκε.', close: 'Κλείσιμο', help: 'Βοήθεια', cancel: 'Άκυρο', openForm: 'Άνοιγμα φόρμας',
    yes: 'Ναι', no: 'Όχι', sayYesNo: 'Πες «ναι» ή «όχι».', cancelled: 'Εντάξει, ακυρώθηκε.',
    consentTitle: 'Ενεργοποίηση φωνητικών εντολών;',
    consent: 'Ο Γραμματέας χρησιμοποιεί το μικρόφωνο μόνο όσο ακούει (όταν είναι αναμμένο το κουμπί ή — αν το ενεργοποιήσεις — όσο περιμένει τη λέξη «Γραμματέα»). Το κινητό ή ο browser μετατρέπει τη φωνή σε κείμενο· η υπηρεσία φωνής (Google, Apple ή Microsoft) μπορεί να λάβει την ηχογράφηση γι’ αυτό. Τα δεδομένα της επιχείρησής σου μένουν σε αυτή τη συσκευή και στον δικό σου υπολογιστή.',
    consentOk: 'Ενεργοποίηση',
    errBlocked: 'Το μικρόφωνο είναι μπλοκαρισμένο. Επίτρεψέ το για την εφαρμογή και δοκίμασε ξανά.',
    errNoMic: 'Δεν βρέθηκε μικρόφωνο.',
    errNetwork: 'Η αναγνώριση φωνής χρειάζεται σύνδεση στο internet εδώ.',
    errLang: 'Η αναγνώριση φωνής δεν ξέρει αυτή τη γλώσσα. Άλλαξέ τη στις Ρυθμίσεις → Φωνή.',
    errBusy: 'Το μικρόφωνο είναι απασχολημένο. Δοκίμασε σε λίγο.',
    errOther: (e) => `Η φωνή δεν λειτούργησε (${e}). Δοκίμασε ξανά.`,
    money: (type, amt, cat, who) => `${type === 'in' ? 'Έσοδο' : 'Έξοδο'} καταχωρήθηκε: ${amt}, ${cat}${who ? ', ' + who : ''}.`,
    contact: (name) => `Νέα επαφή: ${name}.`,
    reminder: (title, when) => `Υπενθύμιση: ${title}${when ? ', ' + when : ''}.`,
    callReminder: (when, time, title) => `Θα σε πάρω τηλέφωνο ${when} στις ${time}: ${title}.`,
    at: 'στις',
    invoiceCreated: (num, who, amt) => `Πρόχειρο τιμολόγιο ${num} για ${who}, ${amt}.`,
    invoiceForm: 'Άνοιξα νέο τιμολόγιο. Συμπλήρωσε τα υπόλοιπα και πάτα Create.',
    defaultDesc: 'Υπηρεσίες',
    askClient: 'Για ποιον πελάτη;', askAmount: 'Τι ποσό;',
    noSuchClient: (s) => `Δεν βρήκα πελάτη «${s}».`, noAmountHeard: 'Δεν κατάλαβα ποσό — πες έναν αριθμό, π.χ. «500».',
    paid: (num, amt) => `Το τιμολόγιο ${num} εξοφλήθηκε. Μπήκαν ${amt} στα έσοδα.`,
    alreadyPaid: (num) => `Το τιμολόγιο ${num} είναι ήδη εξοφλημένο.`,
    done: (title) => `Ολοκληρώθηκε: ${title}.`,
    notFound: { invoice: 'Δεν βρήκα αυτό το τιμολόγιο. Πες τον αριθμό του, π.χ. «τιμολόγιο 12».', reminder: 'Δεν βρήκα αυτή την υπενθύμιση.', contact: 'Δεν βρήκα αυτή την επαφή.', money: 'Δεν υπάρχει τέτοια κίνηση για αλλαγή.' },
    need: {
      amount: 'Πόσα; Πες και το ποσό, π.χ. «έξοδο 40 για βενζίνη».', reminder: 'Τι να σου θυμίσω;', contact: 'Πώς λέγεται η επαφή;',
      invoice: 'Ποιο τιμολόγιο; Πες τον αριθμό του, π.χ. «έκδωσε το τιμολόγιο 12», ή άνοιξέ το και πες «έκδωσέ το».', time: 'Τι ώρα; Π.χ. «κάθε μέρα στις 9».',
      date: 'Για ποια μέρα; Π.χ. «την Παρασκευή».', phone: 'Ποιο είναι το τηλέφωνο;', email: 'Δεν κατάλαβα το email. Πες το π.χ. «maria παπάκι gmail τελεία com».',
      taxId: 'Ο ΑΦΜ έχει 9 ψηφία.', other: 'Τι να γράψω;',
    },
    backup: 'Το αντίγραφο ασφαλείας κατέβηκε.',
    go: (where) => `Ανοίγω ${where}.`,
    search: (q) => `Ψάχνω «${q}».`,
    summary: (inc, exp, prof) => `Αυτόν τον μήνα: έσοδα ${inc}, έξοδα ${exp}, κέρδος ${prof}.`,
    owed: (n, amt, od) => n ? `${n} ανεξόφλητ${n === 1 ? 'ο τιμολόγιο' : 'α τιμολόγια'}, σύνολο ${amt}${od ? `, ${od} ληξιπρόθεσμ${od === 1 ? 'ο' : 'α'}` : ''}.` : 'Κανείς δεν σου χρωστάει αυτή τη στιγμή.',
    theme: (t) => t === 'dark' ? 'Σκοτεινή εμφάνιση.' : 'Φωτεινή εμφάνιση.',
    today: 'σήμερα', tomorrow: 'αύριο',
    views: { today: 'την αρχική', contacts: 'τις επαφές', money: 'τα οικονομικά', invoices: 'τα τιμολόγια', reminders: 'τις υπενθυμίσεις', settings: 'τις ρυθμίσεις' },
    notConnected: 'Δεν έχεις συνδέσει υπολογιστή για την έκδοση. Σύνδεσέ τον στις Ρυθμίσεις → Υπολογιστής γραφείου.', connect: 'Σύνδεση υπολογιστή',
    issueQ: (who, total) => `Τιμολόγιο για ${who}, σύνολο ${total}. Να το εκδώσω;`,
    issueYes: 'Ναι, έκδοση', issueNo: 'Όχι τώρα',
    issued: (num) => `Εκδόθηκε: ${num}.`, testMode: 'Δοκιμαστική λειτουργία — δεν εκδόθηκε πραγματικό παραστατικό.', delivered: 'Παραδόθηκε στο πρόγραμμα τιμολόγησης.',
    notIssued: (err) => `Δεν εκδόθηκε: ${err}`, issueFailed: 'Δεν στάλθηκε. Έλεγξε τη σύνδεση με τον υπολογιστή.',
    queued: 'Ο υπολογιστής δεν απαντά τώρα. Θα το στείλω μόλις συνδεθεί.', waitingPc: 'Το πήρε ο υπολογιστής — περιμένω το πρόγραμμα τιμολόγησης. Θα σου πω μόλις εκδοθεί.',
    keptDraft: (num) => `Εντάξει, το ${num} μένει πρόχειρο.`, notNow: 'Εντάξει, δεν το εκδίδω.',
    alreadyIssued: (num) => `Το τιμολόγιο ${num} έχει ήδη εκδοθεί.`, alreadySent: (num) => `Το τιμολόγιο ${num} έχει ήδη σταλεί στον υπολογιστή.`,
    needsCheck: 'Αυτό το τιμολόγιο θέλει πρώτα έλεγχο στον υπολογιστή — ίσως έχει ήδη εκδοθεί.',
    noClient: 'Το τιμολόγιο δεν έχει ακόμα πελάτη.', noAmount: 'Το τιμολόγιο δεν έχει ακόμα ποσό.',
    laterIssued: (num, who) => `Ο υπολογιστής εξέδωσε το ${num} για ${who}.`, laterDelivered: (who) => `Το τιμολόγιο για ${who} παραδόθηκε στο πρόγραμμα τιμολόγησης.`,
    laterFailed: (who, err) => `Το τιμολόγιο για ${who} δεν εκδόθηκε: ${err}`,
    fields: { phone: 'τηλέφωνο', email: 'email', address: 'διεύθυνση', taxId: 'ΑΦΜ', taxOffice: 'ΔΟΥ', company: 'επωνυμία', name: 'όνομα' },
    updatedContact: (who, field, value) => `${who} — ${field}: ${value}.`,
    taxIdWarn: 'Ο ΑΦΜ δεν μοιάζει σωστός — έλεγξέ τον.',
    updatedDue: (num, date) => `Το τιμολόγιο ${num} λήγει πλέον ${date}.`, updatedAmount: (num, total, net) => net ? `Το τιμολόγιο ${num}: καθαρό ${net}, σύνολο ${total} μαζί με ΦΠΑ.` : `Το τιμολόγιο ${num} έχει πλέον σύνολο ${total}.`,
    manyLines: 'Το τιμολόγιο έχει πολλές γραμμές — άλλαξέ το από τη φόρμα.', paidLocked: 'Το τιμολόγιο είναι εξοφλημένο — αν χρειάζεται, άλλαξέ το από τη φόρμα.',
    movedReminder: (title, when) => `Μεταφέρθηκε ${when}: ${title}.`, updatedMoney: (amt) => `Άλλαξε σε ${amt}.`,
    callSet: (time) => `Θα σε παίρνω κάθε μέρα στις ${time} να σου λέω τι χρειάζεσαι.`, callOff: 'Εντάξει, σταματάω τις καθημερινές κλήσεις.',
    callingYou: 'Σε παίρνω τώρα.', anythingElse: 'Θέλεις να κάνω κάτι;', bye: 'Εντάξει. Καλή συνέχεια!', tellMe: 'Πες μου.',
    reminderCall: (title) => `Υπενθύμιση: ${title}.`, callWho: (name) => `Κλήση: ${name}`, doneBtn: 'Έγινε', snoozeBtn: 'Σε μία ώρα',
    snoozed: (time) => `Θα σου το ξαναθυμίσω στις ${time}.`, wakeYes: 'Ναι;',
    helpTitle: 'Φωνητικές εντολές',
    helpIntro: 'Πάτα το μικρόφωνο (ή το πλήκτρο V) — ή πες πρώτα «Γραμματέα», αν το έχεις ενεργοποιήσει — και πες κάτι από αυτά. Μπορείς και να τα γράψεις. Ό,τι άλλο πεις, το ψάχνω.',
    examples: [
      ['Χρήματα', ['Έξοδο 45 ευρώ για βενζίνη', 'Πλήρωσα 500 ενοίκιο χθες', 'Είσπραξα 300 από τον Γιάννη για συμβουλευτική']],
      ['Υπενθυμίσεις', ['Θύμισέ μου αύριο στις 10 να πάρω τον Γιάννη', 'Υπενθύμιση να στείλω την προσφορά την Παρασκευή', 'Έγινε το τηλέφωνο στον Γιάννη']],
      ['Επαφές', ['Νέα επαφή Γιάννης Παπαδόπουλος 6971234567', 'Νέος προμηθευτής Χαρτικά Αθηνών']],
      ['Τιμολόγια', ['Κόψε τιμολόγιο στον Γιάννη 500 συν ΦΠΑ για σχεδιασμό', 'Έκδωσε το τιμολόγιο 12', 'Έκδωσε το τελευταίο τιμολόγιο', 'Πληρώθηκε το τιμολόγιο 12']],
      ['Αλλαγές', ['Άλλαξε το τηλέφωνο του Γιάννη σε 6971234567', 'Βάλε ΑΦΜ στον Γιάννη 090000045', 'Διόρθωσε το ποσό στο τιμολόγιο 13 σε 600', 'Μετέφερε την υπενθύμιση για τον Γιάννη την Παρασκευή', 'Διόρθωσε το τελευταίο έξοδο σε 50']],
      ['Κλήσεις', ['Πάρε με τηλέφωνο κάθε πρωί στις 8', 'Πάρε με τηλέφωνο αύριο στις 11 για την προσφορά', 'Μη με παίρνεις τηλέφωνο', 'Καλημέρα / Ενημέρωσέ με']],
      ['Ερωτήσεις', ['Πόσα κέρδη έχω αυτόν τον μήνα;', 'Ποιος μου χρωστάει;', 'Τι έχω σήμερα;']],
      ['Άλλα', ['Άνοιξε τα τιμολόγια', 'Ψάξε Γιάννης', 'Αντίγραφο ασφαλείας', 'Σκοτεινή εμφάνιση']],
    ],
  },
};

let ctxRef = null;
const M = () => MSG[uiLang(ctxRef.settings)];
const pad = (n) => String(n).padStart(2, '0');
const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function errText(m, code) {
  return code === 'not-allowed' || code === 'service-not-allowed' ? m.errBlocked
    : code === 'audio-capture' ? m.errNoMic
    : code === 'network' ? m.errNetwork
    : code === 'language-not-supported' ? m.errLang
    : code === 'busy' ? m.errBusy
    : code === 'no-speech' ? m.notHeard
    : code === 'unsupported' ? m.noVoice
    : m.errOther(code);
}

// ---------- The panel ----------
let panel = null, btn = null, input = null, hideTimer = null, lastShown = null;
let pending = null;          // a question waiting for its answer: { kind: 'yesno' | 'text', … }
let conversation = false;    // started by voice: after asking something, listen for the answer
let listeningNow = false, listenSeq = 0;
const watched = new Set();   // invoices sent by voice that the computer hasn't finished yet

function micIcon() {
  const s = document.createElement('span');
  s.style.display = 'contents';
  s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  return s.firstChild;
}

function setBtn() {
  if (!btn) return;
  btn.classList.toggle('listening', listeningNow);
  btn.classList.toggle('wake', speech.wakeRunning() && !listeningNow);
  btn.setAttribute('aria-pressed', String(listeningNow));
}

function showPanel(opts) {
  const { state = 'done', heard, text, detail, actions = [], autoHide = 0 } = opts;
  if (state !== 'listening') lastShown = opts;
  clearTimeout(hideTimer);
  const m = M();
  const typing = !!input && document.activeElement === input; // someone typing keeps the cursor in the box
  input = h('input', { type: 'text', class: 'voice-input', placeholder: m.typeHere, 'aria-label': m.typeHere, autocomplete: 'off', enterkeyhint: 'send' });
  input.addEventListener('focus', () => clearTimeout(hideTimer));
  const form = h('form', { class: 'voice-form', onsubmit: (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (v) { input.value = ''; submitText(v); }
  } },
  input,
  h('button', { class: 'btn small', type: 'submit', 'aria-label': m.send, title: m.send }, icon('send')),
  speech.canListen() ? h('button', { class: 'icon-btn voice-mini' + (state === 'listening' ? ' listening' : ''), type: 'button', 'aria-label': m.speak, title: m.speak, onclick: () => toggleListen() }, micIcon()) : null);
  panel.replaceChildren(...[
    h('div', { class: 'voice-head' },
      h('span', { class: 'voice-dot' + (state === 'listening' ? ' live' : state === 'error' ? ' err' : '') }, micIcon()),
      h('strong', null, state === 'listening' ? m.listening : state === 'typing' ? m.typeTitle : (heard ? m.heard : m.secretary)),
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': m.close, onclick: closePanel }, icon('x'))),
    heard ? h('p', { class: 'voice-heard' }, '“' + heard + '”') : null,
    text ? h('p', { class: 'voice-text' + (state === 'error' ? ' error-text' : '') }, text) : null,
    detail ? h('p', { class: 'voice-detail' }, detail) : null,
    actions.length ? h('div', { class: 'voice-actions' }, ...actions.map(a => h('button', { class: 'btn small ' + (a.kind || ''), type: 'button', onclick: a.run }, a.label))) : null,
    form,
  ].filter(Boolean));
  panel.hidden = false;
  if (typing) input.focus();
  else if (autoHide && !pending) hideTimer = setTimeout(hidePanel, autoHide);
}

function hidePanel() { clearTimeout(hideTimer); if (panel) panel.hidden = true; }

function closePanel() {
  pending = null;
  conversation = false;
  listenSeq++;
  speech.stopListening();
  speech.stopSpeaking();
  listeningNow = false;
  setBtn();
  hidePanel();
}

// The voice reads in the language the words are written in (the app's language), not the one you
// speak to it in — an English text read by a Greek voice is as hard to follow as the other way round.
export function speakLang(s) {
  const lang = uiLang(s), v = voiceLang(s);
  return v.slice(0, 2).toLowerCase() === lang ? v : (lang === 'el' ? 'el-GR' : 'en-US');
}

// Settings → the speaking engine: Azure Neural when chosen and a key is set, else the device's voice.
export function applyVoiceSettings(s) {
  speech.setVoiceOptions({ voiceName: s.voiceName, rate: s.voiceRate });
  speech.setAzure(s.voiceEngine === 'azure' && s.azureKey && s.azureRegion
    ? { key: s.azureKey, region: s.azureRegion, voices: { el: s.azureVoiceEl, en: s.azureVoiceEn } } : null);
}

let warnedNoVoice = false, warnedAzure = false;
async function say(text) {
  if (!text || !ctxRef.settings.voiceSpeak) return;
  const s = ctxRef.settings;
  const lang = speakLang(s);
  applyVoiceSettings(s);
  if (speech.azureOn()) {
    await speech.speakText(speechText(text, s.currency || 'EUR', uiLang(s)), lang);
    const err = speech.azureProblem();
    if (err && !warnedAzure) { warnedAzure = true; toast(speech.azureErrorText(err, uiLang(s) === 'el') + (uiLang(s) === 'el' ? ' Μίλησε η φωνή του browser.' : ' The browser voice spoke instead.'), { duration: 8000 }); }
    if (!err) warnedAzure = false;
    return;
  }
  if (await speech.noVoiceFor(lang)) {
    if (!warnedNoVoice) { warnedNoVoice = true; toast(noVoiceHelp(lang), { duration: 12000 }); }
    return;
  }
  await speech.speakText(speechText(text, s.currency || 'EUR', uiLang(s)), lang);
}

export function noVoiceHelp(lang) {
  return lang.startsWith('el')
    ? 'Αυτός ο υπολογιστής δεν έχει ελληνική φωνή, γι’ αυτό ο Γραμματέας δεν μιλάει. Στα Windows: Ρυθμίσεις → Ώρα και γλώσσα → Ομιλία → Προσθήκη φωνών → Ελληνικά. Ή άνοιξε την εφαρμογή στον Edge, που έχει έτοιμες ελληνικές φωνές.'
    : 'This computer has no English voice, so Secretary can’t speak. On Windows: Settings → Time & language → Speech → Add voices.';
}

// ---------- Listening ----------
async function ensureConsent() {
  const ctx = ctxRef, m = M();
  if (ctx.settings.voiceConsent) return true;
  if (!await confirmDialog(m.consent, { title: m.consentTitle, okLabel: m.consentOk, cancelLabel: m.cancel })) return false;
  await db.setSetting('voiceConsent', true);
  ctx.settings.voiceConsent = true;
  setupWake();
  return true;
}

function openTyping(note) {
  showPanel({ state: 'typing', text: note || '' });
  if (input) input.focus();
}

// keep: leave the question on the screen while listening for its answer
export async function listen({ keep = false } = {}) {
  if (isLocked()) return; // anti-hack: no voice commands behind the lock screen
  const ctx = ctxRef, m = M();
  if (!speech.canListen()) { openTyping(m.noVoice); return; }
  if (!await ensureConsent()) return;
  speech.stopSpeaking();
  conversation = true;
  const my = ++listenSeq;
  const base = keep && lastShown ? { ...lastShown, autoHide: 0 } : {};
  listeningNow = true;
  setBtn();
  showPanel({ ...base, state: 'listening', heard: null });
  try {
    const alts = await speech.listenOnce({ lang: voiceLang(ctx.settings), onPartial: (p) => { if (my === listenSeq) showPanel({ ...base, state: 'listening', heard: p }); } });
    if (my !== listenSeq) return;
    listeningNow = false;
    setBtn();
    await handle(alts);
  } catch (e) {
    if (my !== listenSeq) return;
    listeningNow = false;
    setBtn();
    conversation = false;
    if (e.code === 'aborted') { if (pending && lastShown) showPanel(lastShown); else hidePanel(); return; }
    if (e.code === 'no-speech' && pending && lastShown) { showPanel(lastShown); return; } // the question stays, with its buttons
    // No microphone to use: typing is the only way left, so the panel stays open, ready for it.
    const noMic = ['not-allowed', 'service-not-allowed', 'audio-capture', 'unsupported'].includes(e.code);
    showPanel({ state: 'error', text: errText(m, e.code), autoHide: noMic ? 0 : e.code === 'no-speech' ? 5000 : 9000 });
    if (noMic && input) input.focus();
  }
}

export function toggleListen() {
  if (listeningNow) { speech.stopListening(); return; }
  if (!speech.canListen()) { openTyping(M().noVoice); return; }
  listen({ keep: !!pending });
}
export const startListening = toggleListen;

function submitText(text) {
  conversation = false;
  listenSeq++;
  speech.stopListening();
  listeningNow = false;
  setBtn();
  handle([text]);
}

// ---------- Understanding ----------
function parseData(ctx) {
  const route = location.hash.match(/^#\/invoices\/([^/?]+)/);
  return {
    contacts: ctx.data.contacts, invoices: ctx.data.invoices, reminders: ctx.data.reminders, money: ctx.data.money,
    incomeCategories: ctx.settings.incomeCategories, expenseCategories: ctx.settings.expenseCategories,
    today: ctx.today, nowTime: nowHM(), currentInvoiceId: route ? decodeURIComponent(route[1]) : '',
  };
}

// Several guesses may come back; take the first one that is a real command.
async function understand(alternatives) {
  const ctx = ctxRef;
  const data = parseData(ctx);
  let heard = alternatives[0], cmd = parseCommand(heard, data);
  for (const alt of alternatives) {
    const c = parseCommand(alt, data);
    if (!c.fallback && c.action !== 'needMore' && c.action !== 'notFound') { heard = alt; cmd = c; break; }
  }
  let out;
  try { out = await run(cmd, ctx); } catch (e) { console.error(e); out = { text: M().errOther(e.message || e), error: true }; }
  return { heard, cmd, out };
}

export async function handle(alternatives) {
  if (isLocked()) return null;
  if (pending) return answer(alternatives);
  const { heard, cmd, out } = await understand(alternatives);
  await present(heard, out);
  return cmd;
}

async function answer(alternatives, forced = null) {
  const p = pending;
  if (!p) return handle(alternatives);
  const m = M();
  speech.stopSpeaking();
  const heard = forced ? null : alternatives[0];
  let out;
  try {
    if (p.kind === 'yesno') {
      const yn = forced || alternatives.map(parseYesNo).find(Boolean);
      if (!yn) out = { text: m.sayYesNo, ask: p };
      else { pending = null; out = yn === 'yes' ? await p.onYes() : (p.onNo ? await p.onNo() : { text: m.cancelled }); }
    } else if (forced === 'no' || (!p.noIsAnswer && parseYesNo(alternatives[0]) === 'no' && alternatives[0].split(/\s+/).length <= 3)) {
      pending = null;
      out = p.onCancel ? await p.onCancel() : { text: m.cancelled };
    } else {
      pending = null;
      out = await p.onAnswer(alternatives);
      if (out && out.retry) out = { ...out, ask: p };
    }
  } catch (e) {
    console.error(e);
    pending = null;
    out = { text: m.errOther(e.message || e), error: true };
  }
  return present(heard, out || { text: '' });
}

// Shows the answer, says it, and — for a question asked by voice — listens for the reply.
// out: { text, say, detail, error, undo, edit, help, actions, ask, listenAfter }
async function present(heard, out) {
  const ctx = ctxRef, m = M();
  const actions = [...(out.actions || [])];
  pending = out.ask || null;
  if (out.ask) {
    if (out.ask.kind === 'yesno') actions.unshift(
      { label: out.ask.yesLabel || m.yes, kind: 'primary', run: () => answer([], 'yes') },
      { label: out.ask.noLabel || m.no, run: () => answer([], 'no') });
    else actions.push({ label: m.cancel, run: () => answer([], 'no') });
  } else {
    if (out.undo) actions.push({ label: m.undo, run: async () => { if (await out.undo() === false) { hidePanel(); return; } showPanel({ heard, text: m.undone, autoHide: 3000 }); say(m.undone); } });
    if (out.edit) actions.push({ label: m.edit, run: () => { hidePanel(); out.edit(); } });
    if (out.help) actions.push({ label: m.help, run: () => { hidePanel(); showVoiceHelp(ctx); } });
  }
  const text = [out.text, out.ask && out.ask.question].filter(Boolean).join(' ');
  const waits = !!(out.ask || out.listenAfter);
  showPanel({ heard, text, detail: out.ask ? out.ask.detail : out.detail, state: out.error ? 'error' : 'done', actions,
    autoHide: waits || out.stay ? 0 : actions.length ? 12000 : 7000 });
  await say([out.say ?? out.text, out.ask && (out.ask.say ?? out.ask.question)].filter(Boolean).join(' '));
  if (waits && conversation && speech.canListen() && !panel.hidden && (pending || out.listenAfter)) listen({ keep: true });
  else if (!waits) conversation = false;
}

const dueWords = (m, due, today) => !due ? '' : due === today ? m.today : due === L.addDays(today, 1) ? m.tomorrow : L.formatDate(due);

function inMinutes(mins) {
  const d = new Date(Date.now() + mins * 60000);
  return { date: L.todayStr(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

// ---------- Official issuing, asked for by voice ----------
function issueAsk(ctx, invoiceId) {
  const m = M();
  const lang = uiLang(ctx.settings);
  const inv = ctx.data.invoices.find(i => i.id === invoiceId);
  const who = L.contactName(ctx.data.contacts, inv.contactId);
  const tot = L.invoiceTotals(inv);
  const money = spokenMoney(tot.gross, ctx.settings.currency || 'EUR', lang) + (tot.rate ? (lang === 'el' ? ' μαζί με ΦΠΑ' : ' with VAT') : '');
  return {
    kind: 'yesno',
    question: m.issueQ(who, money),
    detail: confirmIssueText(ctx, inv),
    yesLabel: m.issueYes, noLabel: m.issueNo,
    onYes: async () => {
      const out = await issueNow(ctx, invoiceId);
      if (!out) return { text: m.issueFailed, error: true };
      const is = out.issue;
      if (is.status === 'done') {
        const r = is.result || {};
        return { text: r.number ? m.issued(r.number) + (r.test ? ' ' + m.testMode : '') : m.delivered };
      }
      if (is.status === 'failed') return { text: m.notIssued(is.error || ''), error: true };
      watched.add(invoiceId);
      return { text: is.status === 'waiting' ? m.waitingPc : m.queued };
    },
    onNo: async () => ({ text: m.notNow }),
  };
}

// ---------- Doing the job ----------
async function run(cmd, ctx) {
  const m = M();
  const lang = uiLang(ctx.settings);
  const name = (id) => id ? L.contactName(ctx.data.contacts, id) : '';
  switch (cmd.action) {
    case 'addMoney': {
      const entry = { id: db.newId(), ...cmd.entry, createdAt: new Date().toISOString() };
      await db.put('money', entry);
      await ctx.refresh();
      return {
        text: m.money(entry.type, ctx.fmt(entry.amountCents), entry.category, name(entry.contactId)),
        undo: async () => { await db.remove('money', entry.id); await ctx.refresh(); },
        edit: () => editMoney(ctx, ctx.data.money.find(x => x.id === entry.id) || entry),
      };
    }
    case 'addContact': {
      const c = { id: db.newId(), name: cmd.contact.name, company: '', type: cmd.contact.type, phone: cmd.contact.phone, email: '', address: '', notes: '', created: ctx.today };
      await db.put('contacts', c);
      await ctx.refresh();
      return {
        text: m.contact(c.name),
        undo: async () => { await db.remove('contacts', c.id); await ctx.refresh(); },
        edit: () => editContact(ctx, ctx.data.contacts.find(x => x.id === c.id) || c),
      };
    }
    case 'addReminder': {
      const r = { id: db.newId(), title: cmd.reminder.title, due: cmd.reminder.due || '', time: cmd.reminder.time || '', contactId: cmd.reminder.contactId || '', notes: '', done: false, created: ctx.today };
      await db.put('reminders', r);
      await ctx.refresh();
      const when = dueWords(m, r.due, ctx.today);
      return {
        text: cmd.call ? m.callReminder(when, r.time, r.title) : m.reminder(r.title, [when, r.time ? `${m.at} ${r.time}` : ''].filter(Boolean).join(' ')),
        undo: async () => { await db.remove('reminders', r.id); await ctx.refresh(); },
        edit: () => editReminder(ctx, ctx.data.reminders.find(x => x.id === r.id) || r),
      };
    }
    case 'newInvoice': {
      // Ask for what is missing, one thing at a time.
      const form = { label: m.openForm, run: () => { pending = null; hidePanel(); editInvoice(ctx, null, { contactId: cmd.contactId }); } };
      if (!cmd.contactId) {
        return { text: '', actions: [form], ask: { kind: 'text', question: m.askClient, onAnswer: async (alts) => {
          for (const a of alts) {
            const c = matchContact(fold(a), ctx.data.contacts);
            if (c) return run({ ...cmd, contactId: c.id }, ctx);
          }
          return { text: m.noSuchClient(alts[0]), retry: true, error: true };
        } } };
      }
      if (!cmd.amountCents) {
        return { text: '', actions: [form], ask: { kind: 'text', question: m.askAmount, onAnswer: async (alts) => {
          const a = alts.map(amountIn).find(Boolean);
          return a ? run({ ...cmd, amountCents: a }, ctx) : { text: m.noAmountHeard, retry: true, error: true };
        } } };
      }
      const inv = blankInvoice(ctx, { contactId: cmd.contactId, items: [{ desc: cmd.desc || m.defaultDesc, qty: 1, priceCents: cmd.amountCents }] });
      if (cmd.vatRate !== undefined) inv.vatRate = cmd.vatRate;
      if (cmd.pricesIncludeVat !== undefined) inv.pricesIncludeVat = cmd.pricesIncludeVat;
      await db.put('invoices', inv);
      await ctx.refresh();
      ctx.go('#/invoices/' + inv.id);
      const undo = async () => { if (!await mayDeleteInvoice(ctx, inv.id)) return false; await db.remove('invoices', inv.id); await ctx.refresh(); ctx.go('#/invoices'); };
      const edit = () => editInvoice(ctx, ctx.data.invoices.find(x => x.id === inv.id) || inv);
      const text = m.invoiceCreated(inv.number, name(inv.contactId), ctx.fmt(L.invoiceTotal(inv)));
      if (!cmd.issue) return { text, undo, edit };
      if (!isConnected(ctx.settings)) return { text: text + ' ' + m.notConnected, undo, edit, actions: [{ label: m.connect, run: () => { hidePanel(); ctx.go('#/settings?section=pc'); } }] };
      // The draft is on the screen; the question says who and how much.
      const ask = issueAsk(ctx, inv.id);
      return { text: '', ask: { ...ask, onNo: async () => ({ text: m.keptDraft(inv.number), undo, edit }) } };
    }
    case 'issueInvoice': {
      const inv = ctx.data.invoices.find(i => i.id === cmd.invoiceId);
      if (!inv) return { text: m.notFound.invoice, error: true };
      if (!isConnected(ctx.settings)) return { text: m.notConnected, error: true, actions: [{ label: m.connect, run: () => { hidePanel(); ctx.go('#/settings?section=pc'); } }] };
      if (inv.issue && inv.issue.status === 'done') return { text: m.alreadyIssued(inv.number) };
      if (isIssueLocked(inv)) return { text: m.alreadySent(inv.number) };
      if (!canRequestIssue(inv)) return { text: m.needsCheck, error: true };
      const problems = issueProblems(inv, ctx.data.contacts.find(c => c.id === inv.contactId));
      if (problems.length) return { text: problems.includes('customer') ? m.noClient : m.noAmount, error: true, edit: () => editInvoice(ctx, inv) };
      ctx.go('#/invoices/' + inv.id);
      return { text: '', ask: issueAsk(ctx, inv.id) };
    }
    case 'update':
      return runUpdate(cmd, ctx, m);
    case 'markPaid': {
      const inv = ctx.data.invoices.find(i => i.id === cmd.invoiceId);
      if (!inv) return { text: m.notFound.invoice, error: true };
      if (inv.status === 'paid') return { text: m.alreadyPaid(inv.number) };
      const prev = inv.status;
      await setInvoiceStatus(ctx, inv, 'paid');
      return {
        text: m.paid(inv.number, ctx.fmt(L.invoiceTotal(inv))),
        undo: async () => { await setInvoiceStatus(ctx, ctx.data.invoices.find(i => i.id === inv.id), prev); },
      };
    }
    case 'completeReminder': {
      const r = ctx.data.reminders.find(x => x.id === cmd.reminderId);
      await toggleReminder(ctx, r);
      return {
        text: m.done(r.title),
        undo: async () => { await toggleReminder(ctx, ctx.data.reminders.find(x => x.id === r.id)); },
      };
    }
    case 'briefing':
    case 'agenda': {
      const b = buildBriefing({ data: ctx.data, settings: ctx.settings, today: ctx.today, nowTime: nowHM(), lang, scope: cmd.action === 'agenda' ? 'today' : 'full',
        money: (c) => spokenMoney(c, ctx.settings.currency || 'EUR', lang) });
      if (cmd.action === 'agenda') ctx.go('#/today');
      return { text: cmd.action === 'agenda' ? b.parts.slice(1).join(' ') : b.text };
    }
    case 'setCallTime': {
      await db.setSetting('callTime', cmd.time);
      ctx.settings.callTime = cmd.time;
      // Set for a time already past today: the first call is tomorrow.
      const last = cmd.time && cmd.time <= nowHM() ? ctx.today : '';
      await db.setSetting('lastCallDate', last);
      ctx.settings.lastCallDate = last;
      rescheduleCalls(ctx);
      return { text: cmd.time ? m.callSet(cmd.time) : m.callOff };
    }
    case 'callNow':
      setTimeout(() => { closePanel(); ring(ctx, { kind: 'daily' }); }, 1500);
      return { text: m.callingYou };
    case 'wake':
      return { text: m.wakeYes, say: m.wakeYes, listenAfter: true };
    case 'backup':
      await backupNow(ctx);
      return { text: m.backup };
    case 'theme':
      applyTheme(cmd.theme);
      await db.setSetting('theme', cmd.theme);
      ctx.settings.theme = cmd.theme;
      return { text: m.theme(cmd.theme) };
    case 'go': {
      ctx.go(cmd.hash);
      const key = cmd.hash.split('/')[1];
      const where = cmd.hash.split('/')[2] ? name(cmd.hash.split('/')[2]) : (m.views[key] || key);
      return { text: m.go(where) };
    }
    case 'search':
      document.getElementById('searchInput').value = cmd.query;
      ctx.go('#/search?q=' + encodeURIComponent(cmd.query));
      return { text: m.search(cmd.query), help: cmd.fallback };
    case 'summary': {
      const s = L.monthSummary(ctx.data.money, ctx.today.slice(0, 7));
      return { text: m.summary(ctx.fmt(s.income), ctx.fmt(s.expense), ctx.fmt(s.profit)) };
    }
    case 'owed': {
      const open = ctx.data.invoices.filter(i => ['sent', 'overdue'].includes(L.invoiceStatus(i, ctx.today)));
      const od = open.filter(i => L.invoiceStatus(i, ctx.today) === 'overdue').length;
      const total = open.reduce((s, i) => s + L.invoiceTotal(i), 0);
      ctx.go('#/invoices');
      return { text: m.owed(open.length, ctx.fmt(total), od) };
    }
    case 'help':
      showVoiceHelp(ctx);
      return { text: '' };
    case 'notFound':
      return { text: m.notFound[cmd.kind] || m.notFound.invoice, error: true, help: true };
    case 'needMore':
      return { text: m.need[cmd.kind] || m.need.other, error: true, help: true };
    default:
      return { text: '', help: true };
  }
}

async function runUpdate(cmd, ctx, m) {
  const refresh = () => ctx.refresh();
  if (cmd.target === 'contact') {
    const c = ctx.data.contacts.find(x => x.id === cmd.id);
    if (!c) return { text: m.notFound.contact, error: true };
    const before = { ...c };
    await db.put('contacts', { ...c, [cmd.field]: cmd.value });
    await refresh();
    let text = m.updatedContact(c.name, m.fields[cmd.field] || cmd.field, cmd.value);
    if (cmd.field === 'taxId' && !L.validGreekTaxId(cmd.value)) text += ' ' + m.taxIdWarn;
    return { text, undo: async () => { await db.put('contacts', before); await refresh(); }, edit: () => editContact(ctx, ctx.data.contacts.find(x => x.id === c.id)) };
  }
  if (cmd.target === 'invoice') {
    const inv = ctx.data.invoices.find(x => x.id === cmd.id);
    if (!inv) return { text: m.notFound.invoice, error: true };
    if (isIssueLocked(inv)) return { text: lockedInvoiceText(ctx), error: true };
    const edit = () => editInvoice(ctx, ctx.data.invoices.find(x => x.id === inv.id));
    if (inv.status === 'paid' && cmd.field === 'amount') return { text: m.paidLocked, error: true, edit };
    const before = structuredClone(inv);
    let after, text, say;
    if (cmd.field === 'due') {
      after = { ...inv, due: cmd.value };
      text = m.updatedDue(inv.number, L.formatDate(cmd.value));
    } else {
      const items = inv.items || [];
      if (items.length > 1) return { text: m.manyLines, error: true, edit };
      after = { ...inv, items: [{ ...(items[0] || { desc: m.defaultDesc }), qty: 1, priceCents: cmd.value }] };
      const tot = L.invoiceTotals(after);
      const cur = ctx.settings.currency || 'EUR', lang = uiLang(ctx.settings);
      text = m.updatedAmount(inv.number, ctx.fmt(tot.gross), tot.rate ? ctx.fmt(tot.net) : '');
      say = m.updatedAmount(inv.number, spokenMoney(tot.gross, cur, lang), tot.rate ? spokenMoney(tot.net, cur, lang) : '');
    }
    await db.put('invoices', after);
    await refresh();
    ctx.go('#/invoices/' + inv.id);
    return { text, say, undo: async () => { await db.put('invoices', before); await refresh(); }, edit };
  }
  if (cmd.target === 'reminder') {
    const r = ctx.data.reminders.find(x => x.id === cmd.id);
    if (!r) return { text: m.notFound.reminder, error: true };
    const before = { ...r };
    await db.put('reminders', { ...r, due: cmd.value, done: false });
    await refresh();
    return { text: m.movedReminder(r.title, dueWords(m, cmd.value, ctx.today)), undo: async () => { await db.put('reminders', before); await refresh(); },
      edit: () => editReminder(ctx, ctx.data.reminders.find(x => x.id === r.id)) };
  }
  if (cmd.target === 'money') {
    const e = ctx.data.money.find(x => x.id === cmd.id);
    if (!e) return { text: m.notFound.money, error: true };
    const before = { ...e };
    await db.put('money', { ...e, amountCents: cmd.value });
    await refresh();
    return { text: m.updatedMoney(ctx.fmt(cmd.value)), undo: async () => { await db.put('money', before); await refresh(); },
      edit: () => editMoney(ctx, ctx.data.money.find(x => x.id === e.id)) };
  }
  return { text: '', help: true };
}

// ---------- A call: the day's briefing, or one reminder ----------
export async function converse(info = {}) {
  const ctx = ctxRef;
  if (!ctx || isLocked()) return;
  const m = M();
  const lang = uiLang(ctx.settings);
  conversation = true;
  if (info.kind === 'reminder') {
    const r = ctx.data.reminders.find(x => x.id === info.id);
    if (!r) return;
    const c = r.contactId ? ctx.data.contacts.find(x => x.id === r.contactId) : null;
    const actions = [];
    if (c && c.phone) actions.push({ label: m.callWho(c.name), kind: 'primary', run: () => { closePanel(); location.href = 'tel:' + c.phone.replace(/[^\d+]/g, ''); } });
    actions.push({ label: m.doneBtn, run: async () => { closePanel(); const cur = ctx.data.reminders.find(x => x.id === r.id); if (cur && !cur.done) await toggleReminder(ctx, cur); } });
    actions.push({ label: m.snoozeBtn, run: async () => {
      const t = inMinutes(60);
      await db.put('reminders', { ...r, due: t.date, time: t.time, done: false });
      await ctx.refresh();
      showPanel({ text: m.snoozed(t.time), autoHide: 5000 });
      say(m.snoozed(t.time));
    } });
    await present(null, { text: m.reminderCall(r.title), actions, stay: true });
    return;
  }
  if (info.kind === 'urgent') {
    const items = urgentItems(ctx.data, ctx.today, lang);
    const el = lang === 'el';
    const actions = [];
    const first = items[0];
    if (first && first.kind === 'invoice') {
      actions.push({ label: el ? `Άνοιγμα ${first.title.split(' · ')[0]}` : `Open ${first.title.split(' · ')[0]}`, kind: 'primary', run: () => { closePanel(); ctx.go('#/invoices/' + first.id); } });
    } else if (first) {
      const r = ctx.data.reminders.find(x => x.id === first.id);
      const c = r && r.contactId ? ctx.data.contacts.find(x => x.id === r.contactId) : null;
      if (c && c.phone) actions.push({ label: m.callWho(c.name), kind: 'primary', run: () => { closePanel(); location.href = 'tel:' + c.phone.replace(/[^\d+]/g, ''); } });
      actions.push({ label: m.doneBtn, run: async () => { closePanel(); const cur = ctx.data.reminders.find(x => x.id === first.id); if (cur && !cur.done) await toggleReminder(ctx, cur); } });
    }
    if (items.length > 1) actions.push({ label: el ? 'Δες τα όλα' : 'See them all', run: () => { closePanel(); ctx.go('#/today'); } });
    await present(null, { text: urgentText(items, lang), actions, stay: true });
    return;
  }
  const b = buildBriefing({ data: ctx.data, settings: ctx.settings, today: ctx.today, nowTime: nowHM(), lang,
    money: (c) => spokenMoney(c, ctx.settings.currency || 'EUR', lang) });
  const after = {
    kind: 'text', question: m.anythingElse,
    onCancel: async () => ({ text: m.bye }),
    onAnswer: async (alts) => {
      const n = fold(alts[0]).trim();
      if (/^(?:τιποτα|τιποτε|ευχαριστω|οχι ευχαριστω|nothing|no thanks|thanks|thank you|that'?s all|bye|αντιο|γεια)/.test(n)) return { text: m.bye };
      if (parseYesNo(alts[0]) === 'yes' && alts[0].trim().split(/\s+/).length <= 2) return { text: '', ask: { kind: 'text', question: m.tellMe, onAnswer: async (a) => (await understand(a)).out } };
      return (await understand(alts)).out;
    },
  };
  await present(null, { text: b.text, ask: after });
}

export function showVoiceHelp(ctx) {
  const m = MSG[uiLang(ctx.settings)];
  openModal({
    title: m.helpTitle, wide: true,
    body: h('div', { class: 'stack' }, h('p', { class: 'muted', style: { margin: 0 } }, m.helpIntro),
      h('div', { class: 'voice-help' }, ...m.examples.map(([group, list]) =>
        h('div', null, h('h3', null, group), h('ul', null, ...list.map(x => h('li', null, '“' + x + '”'))))))),
    actions: [{ label: 'OK', kind: 'primary', submit: true }],
  });
}

// ---------- Wake word ("Γραμματέα, …") ----------
export function setupWake() {
  const ctx = ctxRef;
  if (!ctx) return;
  speech.stopWakeLoop();
  if (ctx.settings.wakeWord && ctx.settings.voiceConsent && speech.canListen()) {
    speech.startWakeLoop({
      lang: () => voiceLang(ctx.settings),
      detect: detectWake,
      isBusy: () => listeningNow || !panel.hidden || !!document.querySelector('dialog[open], .call-overlay'),
      onWake: async (rest) => {
        conversation = true;
        if (rest) await handle([rest]);
        else await present(null, { text: M().wakeYes, listenAfter: true });
      },
      onState: (st, code) => { setBtn(); if (st === 'off' && code) toast(errText(M(), code)); },
    });
  }
  setBtn();
}

export function setupVoice(ctx) {
  ctxRef = ctx;
  btn = document.getElementById('voiceBtn');
  panel = h('div', { class: 'voice-panel', hidden: true, role: 'dialog', 'aria-live': 'polite' });
  document.body.appendChild(panel);
  if (btn) {
    btn.hidden = false;
    btn.addEventListener('click', () => toggleListen());
  }
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey && !e.altKey
      && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable
      && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      toggleListen();
    }
    if (e.key === 'Escape' && panel && !panel.hidden && !document.querySelector('dialog[open]')) closePanel();
  });

  // The computer finished an invoice that was sent by voice: say so.
  onAnnounce((changes) => {
    for (const { after } of changes) {
      if (!watched.has(after.id) || !after.issue || !['done', 'failed'].includes(after.issue.status)) continue;
      watched.delete(after.id);
      const m = M();
      const who = L.contactName(ctx.data.contacts, after.contactId);
      const is = after.issue;
      const text = is.status === 'failed' ? m.laterFailed(who, is.error || '') : is.result && is.result.number ? m.laterIssued(is.result.number, who) : m.laterDelivered(who);
      showPanel({ text, state: is.status === 'failed' ? 'error' : 'done', autoHide: 9000 });
      say(text);
    }
  });

  // Opened by "Hey Google, open Secretary", a home-screen shortcut (…?listen=1) or with "listen on open".
  const params = new URLSearchParams(location.search);
  if (params.has('listen')) {
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => listen(), 600);
  } else if (ctx.settings.listenOnOpen && ctx.settings.voiceConsent && speech.canListen()) {
    setTimeout(() => listen(), 900);
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); if (listeningNow) speech.stopListening(); return; }
    if (ctx.settings.listenOnOpen && ctx.settings.voiceConsent && speech.canListen() && hiddenAt && Date.now() - hiddenAt > 15000
      && !document.querySelector('dialog[open], .call-overlay')) listen();
  });
  setupWake();
}
