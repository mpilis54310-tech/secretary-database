import * as L from '../logic.js';
import * as db from '../db.js';
import { h, icon, toast, field, selectEl, segmented, confirmDialog, download, showError } from '../ui.js';
import { applyTheme } from '../app.js';
import { loadSampleData } from '../sample.js';
import { voiceSupported, showVoiceHelp, setupWake } from '../voice.js';
import { ring, callPermission, askCallPermission, rescheduleCalls } from '../call.js';
import { tr } from '../i18n.js';
import { VAT_RATES } from '../forms.js';
import { isConnected, pair, unpair, status as bridgeStatus, backupToPC, importCustomers, probeSameOrigin, errorText } from '../bridge.js';

// ---- Office computer (the bridge)
function pcCard(ctx) {
  const s = ctx.settings;
  const t = (el, en) => tr(s, el, en);
  const card = h('section', { class: 'card card-pad stack section-gap', id: 'pc' },
    h('h2', null, t('Υπολογιστής & τιμολόγηση', 'Computer & invoicing')),
    h('p', { class: 'muted', style: { margin: '-6px 0 0' } }, t(
      'Η «γέφυρα» τρέχει στον υπολογιστή του γραφείου και περνά τα τιμολόγια στο πρόγραμμα τιμολόγησης που ήδη χρησιμοποιείς. Κρατά και αντίγραφα ασφαλείας.',
      'The “bridge” runs on the office computer and passes invoices to the invoicing program you already use. It also keeps backups.')));

  if (!isConnected(s)) {
    const url = h('input', { value: s.bridgeUrl || '', placeholder: 'http://192.168.1.20:8787', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const code = h('input', { placeholder: '123 456', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 9 });
    const go = h('button', { class: 'btn primary', type: 'submit' }, t('Σύνδεση', 'Connect'));
    const form = h('form', { class: 'stack' },
      h('div', { class: 'grid-2' },
        field(t('Διεύθυνση γέφυρας', 'Bridge address'), url, t('φαίνεται στον υπολογιστή', 'shown on the computer')),
        field(t('Κωδικός σύνδεσης', 'Pairing code'), code, t('6 ψηφία', '6 digits'))),
      h('div', null, go));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        const r = await pair(ctx, url.value, code.value);
        toast(t(`Συνδέθηκε: ${r.name || 'υπολογιστής'}`, `Connected: ${r.name || 'computer'}`));
        await ctx.refresh();
      } catch (err) {
        showError(form, errorText(s, err));
      } finally {
        go.disabled = false;
      }
    });
    probeSameOrigin().then(ok => { if (ok && !url.value) url.value = location.origin; });
    card.append(form, h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, t(
      'Στον υπολογιστή: διπλό κλικ στο start-bridge.cmd. Η διεύθυνση και ο κωδικός εμφανίζονται στη σελίδα της γέφυρας που ανοίγει.',
      'On the computer: double-click start-bridge.cmd. The address and the code appear on the bridge page that opens.')));
    return card;
  }

  const busy = (fn) => async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (err) { toast(errorText(s, err)); } finally { b.disabled = false; }
  };
  const statusEl = h('div', { class: 'bridge-status' });
  const customersBtn = h('button', { class: 'btn', hidden: true, onclick: busy(async () => {
    const r = await importCustomers(ctx);
    toast(t(`Πελάτες: ${r.added} νέοι, ${r.updated} ενημερώθηκαν`, `Customers: ${r.added} new, ${r.updated} updated`));
    await ctx.refresh();
  }) }, icon('contacts'), t('Πελάτες από το πρόγραμμα', 'Customers from the program'));
  const showStatus = async () => {
    statusEl.replaceChildren(h('span', { class: 'muted' }, t('Έλεγχος σύνδεσης…', 'Checking the connection…')));
    try {
      const st = await bridgeStatus(s);
      const a = st.adapter || {};
      statusEl.replaceChildren(...[
        h('span', { class: 'dot', style: { background: 'var(--in)' } }),
        h('span', null, t('Συνδεδεμένο με ', 'Connected to '), h('strong', null, st.name || s.bridgeName || s.bridgeUrl), h('span', { class: 'muted' }, ' · ' + (a.label || a.name || ''))),
        a.test ? h('span', { class: 'badge supplier' }, t('ΔΟΚΙΜΗ', 'TEST')) : null,
        a.ready === false ? h('span', { class: 'badge overdue' }, t('Δεν είναι έτοιμο', 'Not ready')) : null,
        a.message ? h('div', { class: 'muted', style: { flexBasis: '100%', fontSize: '13px' } }, a.message) : null,
      ].filter(Boolean));
      customersBtn.hidden = !(a.capabilities || []).includes('customers');
    } catch (err) {
      if (err && err.code === 'unauthorized') {
        // The computer no longer knows this phone (removed there, or its data was reset): offer a new pairing here.
        statusEl.replaceChildren(h('span', { class: 'dot', style: { background: 'var(--out)' } }),
          h('span', { class: 'error-text' }, t('Ο υπολογιστής δεν αναγνωρίζει πια αυτό το κινητό.', 'The computer no longer knows this phone.')),
          h('button', { class: 'btn primary', onclick: async () => { await unpair(ctx); await ctx.refresh(); } }, t('Σύνδεση ξανά', 'Connect again')));
        return;
      }
      statusEl.replaceChildren(h('span', { class: 'dot', style: { background: 'var(--out)' } }), h('span', { class: 'error-text' }, errorText(s, err)));
    }
  };
  const autoBox = h('input', { type: 'checkbox', checked: s.bridgeAutoBackup !== false, style: { width: 'auto' } });
  autoBox.addEventListener('change', async () => { await db.setSetting('bridgeAutoBackup', autoBox.checked); ctx.settings.bridgeAutoBackup = autoBox.checked; });
  const series = h('input', { value: s.invoiceSeries || '', placeholder: t('όπως ορίζει το πρόγραμμα', 'as the program decides'), style: { maxWidth: '220px' } });
  series.addEventListener('change', async () => { const v = series.value.trim(); await db.setSetting('invoiceSeries', v); ctx.settings.invoiceSeries = v; toast(t('Η σειρά αποθηκεύτηκε', 'Series saved')); });
  const lastPc = s.bridgeLastBackup ? new Date(s.bridgeLastBackup).toLocaleString() : t('ποτέ', 'never');

  card.append(statusEl,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: busy(showStatus) }, t('Έλεγχος σύνδεσης', 'Check connection')),
      h('button', { class: 'btn', onclick: busy(async () => { await backupToPC(ctx); toast(t('Το αντίγραφο αποθηκεύτηκε στον υπολογιστή', 'Backup saved on the computer')); await ctx.refresh(); }) },
        icon('upload'), t('Αντίγραφο στον υπολογιστή', 'Back up to the computer')),
      customersBtn),
    h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, autoBox, t('Αυτόματο αντίγραφο στον υπολογιστή, δύο φορές τη μέρα', 'Automatic backup to the computer, twice a day')),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, t(`Τελευταίο αντίγραφο στον υπολογιστή: ${lastPc}`, `Last backup on the computer: ${lastPc}`)),
    field(t('Σειρά παραστατικών', 'Invoice series'), series, t('προαιρετικό, π.χ. Α ή ΤΠΥ', 'optional, e.g. A')),
    h('div', { class: 'actions' }, h('button', { class: 'btn danger', onclick: async () => {
      if (!await confirmDialog(t(
        'Το κινητό θα ξεχάσει τον υπολογιστή και για να ξανασυνδεθεί θα χρειαστεί νέος κωδικός. Στον υπολογιστή, αφαίρεσέ το και από τα «Συνδεδεμένα κινητά».',
        'This phone will forget the computer; reconnecting needs a new code. On the computer, also remove it from “Connected phones”.'),
      { title: t('Αποσύνδεση υπολογιστή;', 'Disconnect the computer?'), okLabel: t('Αποσύνδεση', 'Disconnect'), cancelLabel: t('Άκυρο', 'Cancel'), danger: true })) return;
      await unpair(ctx);
      toast(t('Αποσυνδέθηκε', 'Disconnected'));
      await ctx.refresh();
    } }, t('Αποσύνδεση', 'Disconnect'))));
  showStatus();
  return card;
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'TRY', 'INR', 'PKR', 'CAD', 'AUD', 'NZD', 'CHF', 'JPY', 'CNY', 'SGD', 'HKD', 'ZAR', 'NGN', 'KES', 'BRL', 'MXN', 'SEK', 'NOK', 'DKK', 'PLN'];

export async function backupNow(ctx) {
  const data = await db.exportAll();
  download(`secretary-backup-${ctx.today}.json`, JSON.stringify(data, null, 2), 'application/json');
  await db.setSetting('lastBackup', new Date().toISOString());
  toast('Backup downloaded — keep the file somewhere safe');
  await ctx.refresh();
}

function resizeImage(file, max = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not an image we can read.'));
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function render(el, ctx, route = { params: {} }) {
  const s = ctx.settings;
  el.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Settings'), h('p', null, 'Your business details, preferences and data'))));

  // ---- Business details
  const inputs = {
    businessName: h('input', { value: s.businessName, placeholder: 'e.g. Ali Trading LLC' }),
    ownerName: h('input', { value: s.ownerName, placeholder: 'Used for your greeting' }),
    phone: h('input', { value: s.phone, type: 'tel' }),
    email: h('input', { value: s.email, type: 'email' }),
    address: h('textarea', { rows: 3, value: s.address }),
    taxId: h('input', { value: s.taxId }),
  };
  let logo = s.logo;
  const logoPreview = h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } });
  const logoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const drawLogo = () => logoPreview.replaceChildren(...[
    logo ? h('img', { src: logo, alt: 'Logo', style: { maxHeight: '56px', maxWidth: '160px', borderRadius: '6px', background: '#fff', padding: '4px', border: '1px solid var(--line)' } }) : h('span', { class: 'muted' }, 'No logo'),
    h('button', { type: 'button', class: 'btn small', onclick: () => logoInput.click() }, icon('upload'), logo ? 'Change' : 'Upload logo'),
    logo ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { logo = ''; drawLogo(); } }, 'Remove') : null,
    logoInput].filter(Boolean));
  logoInput.addEventListener('change', async () => {
    const f = logoInput.files[0];
    if (!f) return;
    try { logo = await resizeImage(f); drawLogo(); } catch (e) { toast(e.message); }
  });
  drawLogo();

  const details = h('form', { class: 'card card-pad stack' },
    h('h2', null, 'Your business'),
    h('p', { class: 'muted', style: { margin: '-6px 0 0' } }, 'These details appear on your invoices.'),
    h('div', { class: 'grid-2' }, field('Business name', inputs.businessName), field('Your name', inputs.ownerName)),
    h('div', { class: 'grid-2' }, field('Phone', inputs.phone), field('Email', inputs.email)),
    h('div', { class: 'grid-2' }, field('Address', inputs.address), h('div', { class: 'stack' }, field('Tax / registration number', inputs.taxId, 'optional'), field('Logo', logoPreview))),
    h('div', null, h('button', { class: 'btn primary', type: 'submit' }, 'Save business details')));
  details.addEventListener('submit', async (e) => {
    e.preventDefault();
    for (const [k, input] of Object.entries(inputs)) await db.setSetting(k, input.value.trim());
    await db.setSetting('logo', logo);
    toast('Business details saved');
    await ctx.refresh();
  });

  // ---- Preferences
  const currency = selectEl(CURRENCIES.map(c => ({ value: c, label: `${c} — ${L.formatMoney(123456, c)}` })), s.currency);
  const dueDays = h('input', { type: 'number', min: 0, max: 365, value: s.dueDays });
  const vatRate = selectEl(VAT_RATES.map(r => ({ value: r, label: r ? r + '%' : tr(s, '0% — χωρίς ΦΠΑ', '0% — no VAT') })), Number(s.vatRate) || 0);
  const inclVat = h('input', { type: 'checkbox', checked: !!s.pricesIncludeVat, style: { width: 'auto' } });
  const invoiceNotes = h('textarea', { rows: 3, value: s.invoiceNotes, placeholder: 'e.g. Please pay by bank transfer to IBAN …' });
  const incomeCats = h('textarea', { rows: 5, value: s.incomeCategories.join('\n') });
  const expenseCats = h('textarea', { rows: 5, value: s.expenseCategories.join('\n') });
  const themeSwitch = segmented([{ value: 'system', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], s.theme,
    async (v) => { applyTheme(v); await db.setSetting('theme', v); });

  const prefs = h('form', { class: 'card card-pad stack section-gap' },
    h('h2', null, 'Preferences'),
    h('div', { class: 'grid-2' }, field('Currency', currency), field('Invoices due after (days)', dueDays)),
    h('div', { class: 'grid-2' }, field(tr(s, 'ΦΠΑ σε νέα τιμολόγια', 'VAT on new invoices'), vatRate),
      field(tr(s, 'Τιμές', 'Prices'), h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '8px' } }, inclVat,
        tr(s, 'Τα ποσά που λέω ή γράφω περιέχουν ΦΠΑ', 'Amounts I say or type include VAT')))),
    field('Default note on new invoices', invoiceNotes, 'payment details, thank-you message'),
    h('div', { class: 'grid-2' }, field('Income categories', incomeCats, 'one per line'), field('Expense categories', expenseCats, 'one per line')),
    field('Appearance', h('div', null, themeSwitch)),
    h('div', null, h('button', { class: 'btn primary', type: 'submit' }, 'Save preferences')));
  prefs.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lines = (t) => [...new Set(t.value.split('\n').map(x => x.trim()).filter(Boolean))];
    const inc = lines(incomeCats), exp = lines(expenseCats);
    if (!inc.length || !exp.length) { showError(prefs, 'Please keep at least one income and one expense category.'); return; }
    const days = Math.max(0, Math.min(365, parseInt(dueDays.value, 10) || 0));
    await db.setSetting('currency', currency.value);
    await db.setSetting('dueDays', days);
    await db.setSetting('vatRate', Number(vatRate.value) || 0);
    await db.setSetting('pricesIncludeVat', inclVat.checked);
    await db.setSetting('invoiceNotes', invoiceNotes.value.trim());
    await db.setSetting('incomeCategories', inc);
    await db.setSetting('expenseCategories', exp);
    toast('Preferences saved');
    await ctx.refresh();
  });

  // ---- Voice commands
  const voiceLangSel = selectEl([
    { value: 'auto', label: 'Automatic (from your browser)' },
    { value: 'el-GR', label: 'Ελληνικά' },
    { value: 'en-US', label: 'English (US)' },
    { value: 'en-GB', label: 'English (UK)' },
  ], s.voiceLang);
  voiceLangSel.addEventListener('change', async () => { await db.setSetting('voiceLang', voiceLangSel.value); ctx.settings.voiceLang = voiceLangSel.value; toast('Voice language saved'); setupWake(); });
  const speakBox = h('input', { type: 'checkbox', checked: s.voiceSpeak, style: { width: 'auto' } });
  speakBox.addEventListener('change', async () => { await db.setSetting('voiceSpeak', speakBox.checked); ctx.settings.voiceSpeak = speakBox.checked; });
  const t = (el, en) => tr(s, el, en);
  const checkRow = (key, label, hint, after) => {
    const box = h('input', { type: 'checkbox', checked: !!s[key], style: { width: 'auto' } });
    box.addEventListener('change', async () => { await db.setSetting(key, box.checked); ctx.settings[key] = box.checked; if (after) after(box.checked); });
    return h('label', { class: 'check-row' }, box, h('span', null, h('strong', null, label), h('span', { class: 'muted' }, hint)));
  };
  const wakeRow = checkRow('wakeWord', t('Λέξη κλήσης «Γραμματέα»', 'Wake word “Secretary”'),
    t('Όσο η εφαρμογή είναι ανοιχτή στην οθόνη, ακούει συνεχώς για τη λέξη «Γραμματέα» — π.χ. «Γραμματέα, τι έχω σήμερα;». Καταναλώνει μπαταρία και ο ήχος περνά συνεχώς από την υπηρεσία φωνής. Με σβηστή οθόνη δεν ακούει.',
      'While the app is open on screen it keeps listening for the word “Secretary” — e.g. “Secretary, what do I have today?”. It uses battery and the sound keeps going to the speech service. It doesn’t listen with the screen off.'),
    () => setupWake());
  const openRow = checkRow('listenOnOpen', t('Άκου μόλις ανοίγει η εφαρμογή', 'Listen as soon as the app opens'),
    t('Για να τον καλείς σαν τη Siri: πες «Hey Google, άνοιξε Γραμματέας» και σε ακούει αμέσως.',
      'To call it up like Siri: say “Hey Google, open Γραμματέας” (the app’s name on the phone) and it listens right away.'));
  const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const callTime = h('input', { type: 'time', value: s.callTime || '', style: { maxWidth: '170px' } });
  const callNote = h('div', { class: 'muted', style: { fontSize: '13px' } });
  const drawCallNote = async () => {
    const p = await callPermission();
    if (p === 'web') callNote.replaceChildren(t('Στον browser καλεί μόνο όσο η εφαρμογή είναι ανοιχτή. Η εφαρμογή του κινητού καλεί με ειδοποίηση ακόμα κι όταν είναι κλειστή.', 'In a browser it calls only while the app is open. The phone app calls with a notification even when it is closed.'));
    else if (p === 'granted') callNote.replaceChildren(t('Οι κλήσεις έρχονται ως ειδοποίηση την ώρα τους, ακόμα κι αν η εφαρμογή είναι κλειστή.', 'Calls arrive as a notification on time, even when the app is closed.'));
    else callNote.replaceChildren(t('Για να σε καλεί με κλειστή εφαρμογή, επίτρεψε τις ειδοποιήσεις. ', 'To call you while the app is closed, allow notifications. '),
      h('button', { class: 'btn small', type: 'button', onclick: async () => { await askCallPermission(ctx); drawCallNote(); } }, t('Επίτρεψε', 'Allow')));
  };
  drawCallNote();
  callTime.addEventListener('change', async () => {
    const v = callTime.value;
    await db.setSetting('callTime', v);
    ctx.settings.callTime = v;
    const last = v && v <= nowHM() ? ctx.today : '';
    await db.setSetting('lastCallDate', last);
    ctx.settings.lastCallDate = last;
    if (v && (await callPermission()) === 'prompt') await askCallPermission(ctx);
    rescheduleCalls(ctx);
    drawCallNote();
    toast(v ? t(`Κλήση κάθε μέρα στις ${v}`, `Daily call at ${v}`) : t('Χωρίς καθημερινή κλήση', 'No daily call'));
  });
  const voiceCard = h('section', { class: 'card card-pad stack section-gap', id: 'voice' },
    h('h2', null, t('Φωνή και κλήσεις', 'Voice and calls')),
    voiceSupported()
      ? h('p', { class: 'muted', style: { margin: 0 } }, t('Πάτα το μικρόφωνο επάνω (ή το πλήκτρο V) και πες τι θέλεις — π.χ. «κόψε τιμολόγιο στον Γιάννη 500 συν ΦΠΑ», «άλλαξε το τηλέφωνο της Μαρίας σε …», «θύμισέ μου αύριο στις 10 να πάρω τον Γιάννη». Ό,τι γίνεται αναιρείται αμέσως μετά· η επίσημη έκδοση τιμολογίου ζητά πάντα επιβεβαίωση.',
        'Press the microphone at the top (or the V key) and say what you want — e.g. “issue an invoice to Ahmed for 500 plus VAT”, “change Maria’s phone to …”, “remind me tomorrow at 10 to call Ahmed”. Every action can be undone right after; issuing an official invoice always asks first.'))
      : h('p', { class: 'error-text', style: { margin: 0 } }, t('Εδώ δεν υπάρχει αναγνώριση φωνής: γράφεις τις εντολές στο παράθυρο του μικροφώνου. Για φωνή χρησιμοποίησε την εφαρμογή του κινητού, το Chrome, το Edge ή το Safari.',
        'Speech recognition isn’t available here: type commands in the microphone window. For voice use the phone app, Chrome, Edge or Safari.')),
    h('div', { class: 'grid-2' }, field(t('Γλώσσα που μιλάς', 'Language you speak'), voiceLangSel),
      field(t('Απαντήσεις', 'Answers'), h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '8px' } }, speakBox, t('Διάβαζε την απάντηση δυνατά', 'Read the answer out loud')))),
    wakeRow, openRow,
    h('div', { class: 'grid-2' },
      field(t('Καθημερινή κλήση', 'Daily call'), callTime, t('σε παίρνει και σου λέει τι χρειάζεσαι· κενό = χωρίς κλήση', 'it calls and tells you what you need; empty = no call')),
      h('div', { class: 'actions', style: { alignItems: 'flex-end' } }, h('button', { class: 'btn', type: 'button', onclick: () => ring(ctx, { kind: 'daily' }) }, icon('phone'), t('Δοκιμαστική κλήση', 'Test call')))),
    callNote,
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, t('Το μικρόφωνο χρησιμοποιείται μόνο όσο ακούει. Τη φωνή τη μετατρέπει σε κείμενο η υπηρεσία φωνής του κινητού ή του browser (Google, Apple ή Microsoft). Τα δεδομένα σου μένουν σε αυτή τη συσκευή και στον δικό σου υπολογιστή.',
      'The microphone is used only while it listens. The phone’s or browser’s speech service (Google, Apple or Microsoft) turns speech into text. Your data stays on this device and your own computer.')),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => showVoiceHelp(ctx) }, t('Όλες οι φωνητικές εντολές', 'Show all voice commands'))));

  // ---- Data
  const restoreInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  restoreInput.addEventListener('change', async () => {
    const f = restoreInput.files[0];
    restoreInput.value = '';
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch { toast('That file could not be read. Is it a Secretary backup?'); return; }
    const check = L.validateBackup(obj);
    if (!check.ok) { toast(check.error); return; }
    const d = obj.data;
    const summary = `${(d.contacts || []).length} contacts, ${(d.invoices || []).length} invoices, ${(d.money || []).length} money entries and ${(d.reminders || []).length} reminders`;
    if (!await confirmDialog(`This backup has ${summary}. Restoring it will REPLACE everything currently in Secretary on this browser.`, { title: 'Restore backup?', okLabel: 'Replace my data', danger: true })) return;
    await db.importAll(obj);
    await db.setSetting('lastBackup', new Date().toISOString());
    const theme = (d.settings || []).find(r => r.id === 'theme');
    applyTheme(theme ? theme.value : 'system');
    toast('Backup restored');
    await ctx.refresh();
  });

  const csv = (name, rows, cols) => download(`secretary-${name}-${ctx.today}.csv`, '﻿' + L.toCSV(rows, cols), 'text/csv;charset=utf-8');
  const cn = (id) => L.contactName(ctx.data.contacts, id);
  const exportMoney = () => csv('money', [...ctx.data.money].sort((a, b) => a.date.localeCompare(b.date)).map(m => ({
    Date: m.date, Type: m.type === 'in' ? 'Money in' : 'Money out', Amount: (m.amountCents / 100).toFixed(2), Currency: ctx.settings.currency, Category: m.category, Contact: cn(m.contactId), Description: m.note,
  })), ['Date', 'Type', 'Amount', 'Currency', 'Category', 'Contact', 'Description']);
  const exportContacts = () => csv('contacts', ctx.data.contacts.map(c => ({ Name: c.name, Company: c.company, Type: c.type, Phone: c.phone, Email: c.email, Address: c.address, 'Tax ID': c.taxId || '', 'Tax office': c.taxOffice || '', Notes: c.notes })),
    ['Name', 'Company', 'Type', 'Phone', 'Email', 'Address', 'Tax ID', 'Tax office', 'Notes']);
  const exportInvoices = () => csv('invoices', [...ctx.data.invoices].sort((a, b) => a.date.localeCompare(b.date)).map(i => {
    const tot = L.invoiceTotals(i);
    const r = i.issue && i.issue.status === 'done' ? (i.issue.result || {}) : {};
    return {
      Number: i.number, 'Phone number': i.localNumber || '', Client: cn(i.contactId), Date: i.date, Due: i.due, Status: L.invoiceStatus(i, ctx.today),
      Net: (tot.net / 100).toFixed(2), 'VAT %': tot.rate, VAT: (tot.vat / 100).toFixed(2), Total: (tot.gross / 100).toFixed(2), Currency: ctx.settings.currency,
      'Paid on': i.paidDate || '', 'myDATA mark': r.mark || '',
    };
  }), ['Number', 'Phone number', 'Client', 'Date', 'Due', 'Status', 'Net', 'VAT %', 'VAT', 'Total', 'Currency', 'Paid on', 'myDATA mark']);

  const last = s.lastBackup ? new Date(s.lastBackup).toLocaleString() : 'never';
  const isEmpty = !ctx.data.contacts.length && !ctx.data.money.length && !ctx.data.invoices.length && !ctx.data.reminders.length;
  const dataCard = h('section', { class: 'card card-pad stack section-gap' },
    h('h2', null, 'Your data'),
    h('p', { style: { margin: 0 } }, isConnected(s)
      ? tr(s, '🔒 Ό,τι γράφεις μένει σε αυτή τη συσκευή. Αντίγραφα και τιμολόγια για έκδοση πηγαίνουν μόνο στον δικό σου υπολογιστή, ποτέ σε ξένο server. ',
        '🔒 What you enter stays on this device. Backups and invoices to issue go only to your own office computer, never to an outside server. ')
      : '🔒 Everything you enter is stored only in this browser on this computer. Nothing is sent to any server. ',
      h('strong', null, 'If you clear your browser data or change computers, you will need a backup file.')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => backupNow(ctx) }, icon('download'), 'Back up now'),
      h('button', { class: 'btn', onclick: () => restoreInput.click() }, icon('upload'), 'Restore from backup'), restoreInput),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, `Last backup: ${last}. To move to another computer, back up here and restore the file there.`),
    h('h3', { style: { marginTop: '8px' } }, 'Open in Excel or Google Sheets'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: exportMoney }, icon('download'), 'Money (CSV)'),
      h('button', { class: 'btn', onclick: exportInvoices }, icon('download'), 'Invoices (CSV)'),
      h('button', { class: 'btn', onclick: exportContacts }, icon('download'), 'Contacts (CSV)')),
    h('h3', { style: { marginTop: '8px' } }, 'Start over'),
    h('div', { class: 'actions' },
      isEmpty ? h('button', { class: 'btn', onclick: () => loadSampleData(ctx) }, 'Load sample data') : null,
      h('button', { class: 'btn danger', onclick: async () => {
        if (!await confirmDialog('This permanently erases ALL contacts, money, invoices, reminders and settings from this browser. Make a backup first if you might need them. This cannot be undone.', { title: 'Erase everything?', okLabel: 'Erase everything', danger: true })) return;
        await db.clearAll();
        applyTheme('system');
        toast('All data erased');
        await ctx.refresh();
        ctx.go('#/today');
      } }, icon('trash'), 'Erase all data')));

  el.append(details, pcCard(ctx), prefs, voiceCard, dataCard);
  if (route.params && route.params.section === 'pc') setTimeout(() => { const pc = document.getElementById('pc'); if (pc) pc.scrollIntoView({ block: 'start' }); }, 120);
}
