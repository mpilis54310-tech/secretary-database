import * as L from '../logic.js';
import * as db from '../db.js';
import { h, icon, toast, field, selectEl, segmented, confirmDialog, download, showError } from '../ui.js';
import { applyTheme, setAppLanguage } from '../app.js';
import { loadSampleData } from '../sample.js';
import { voiceSupported, showVoiceHelp, setupWake, speakLang, noVoiceHelp, applyVoiceSettings } from '../voice.js';
import * as speech from '../speech.js';
import * as lock from '../lock.js';
import { ring, callPermission, askCallPermission, rescheduleCalls, testUrgentCall } from '../call.js';
import { urgentItems, speechText } from '../briefing.js';
import { tr, t as T, locale, uiLang } from '../i18n.js';
import { applyDesign } from '../design.js';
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
  const lastPc = s.bridgeLastBackup ? new Date(s.bridgeLastBackup).toLocaleString(locale()) : t('ποτέ', 'never');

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
  toast(T('Το αντίγραφο κατέβηκε — κράτα το αρχείο κάπου ασφαλές', 'Backup downloaded — keep the file somewhere safe'));
  await ctx.refresh();
}

function resizeImage(file, max = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(T('Αυτό το αρχείο δεν είναι εικόνα που διαβάζεται.', 'That file is not an image we can read.')));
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
  el.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, T('Ρυθμίσεις', 'Settings')), h('p', null, T('Στοιχεία επιχείρησης, προτιμήσεις και δεδομένα', 'Your business details, preferences and data')))));

  // ---- Language of the whole app
  const appLangSel = selectEl([
    { value: 'auto', label: T('Αυτόματη (από τη γλώσσα της φωνής ή του browser)', 'Automatic (from the voice or browser language)') },
    { value: 'el', label: 'Ελληνικά' },
    { value: 'en', label: 'English' },
  ], s.appLang || 'auto', { style: { maxWidth: '360px' } });
  appLangSel.addEventListener('change', () => setAppLanguage(appLangSel.value));
  const langCard = h('section', { class: 'card card-pad stack', id: 'language' },
    h('h2', null, T('Γλώσσα', 'Language')),
    field(T('Γλώσσα εφαρμογής', 'App language'), appLangSel, T('αλλάζει και από το κουμπί 🌐 επάνω', 'also from the 🌐 button at the top')));

  // ---- Security (anti-hack)
  const pinOn = lock.hasPin(s);
  const curPin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'off', style: { maxWidth: '160px' } });
  const newPin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'new-password', style: { maxWidth: '160px' } });
  const newPin2 = h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'new-password', style: { maxWidth: '160px' } });
  const pinMsg = h('div', { class: 'muted', style: { fontSize: '13px' } });
  const needCurrent = async () => {
    if (!pinOn) return true;
    if (await lock.checkPin(curPin.value)) return true;
    pinMsg.replaceChildren(h('span', { class: 'error-text' }, T('Το τωρινό PIN δεν είναι σωστό.', 'The current PIN is wrong.')));
    curPin.focus();
    return false;
  };
  const savePin = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    if (!lock.validPin(newPin.value)) { pinMsg.replaceChildren(h('span', { class: 'error-text' }, T('Το PIN θέλει 4 έως 8 ψηφία.', 'The PIN needs 4 to 8 digits.'))); newPin.focus(); return; }
    if (newPin.value !== newPin2.value) { pinMsg.replaceChildren(h('span', { class: 'error-text' }, T('Τα δύο PIN δεν είναι ίδια.', 'The two PINs don’t match.'))); newPin2.focus(); return; }
    if (/^(\d)\1+$/.test(newPin.value) || '0123456789'.includes(newPin.value) || '9876543210'.includes(newPin.value)) {
      pinMsg.replaceChildren(h('span', { class: 'error-text' }, T('Πολύ εύκολο PIN (π.χ. 1111 ή 1234). Διάλεξε κάτι λιγότερο προβλέψιμο.', 'Too easy a PIN (like 1111 or 1234). Pick something less predictable.'))); return;
    }
    if (!await needCurrent()) return;
    savePin.disabled = true;
    await lock.setPin(newPin.value);
    toast(pinOn ? T('Το PIN άλλαξε', 'PIN changed') : T('Το κλείδωμα με PIN ενεργοποιήθηκε', 'PIN lock is on'));
    await ctx.refresh();
  } }, pinOn ? T('Αλλαγή PIN', 'Change PIN') : T('Ενεργοποίηση PIN', 'Turn on PIN'));
  const removeBtn = pinOn ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
    if (!await needCurrent()) return;
    if (!await confirmDialog(T('Χωρίς PIN, όποιος ανοίξει αυτόν τον υπολογιστή βλέπει τα δεδομένα σου.', 'Without a PIN, anyone who opens this computer sees your data.'), { title: T('Αφαίρεση PIN;', 'Remove the PIN?'), okLabel: T('Αφαίρεση', 'Remove'), danger: true })) return;
    await lock.removePin();
    toast(T('Το PIN αφαιρέθηκε', 'PIN removed'));
    await ctx.refresh();
  } }, T('Αφαίρεση PIN', 'Remove PIN')) : null;
  const lockMins = selectEl([1, 2, 5, 10, 15, 30].map(n => ({ value: n, label: T(`${n} λεπτ${n === 1 ? 'ό' : 'ά'}`, `${n} minute${n === 1 ? '' : 's'}`) })), s.lockMinutes || 5, { style: { maxWidth: '160px' } });
  lockMins.addEventListener('change', async () => { await db.setSetting('lockMinutes', Number(lockMins.value)); ctx.settings.lockMinutes = Number(lockMins.value); lock.rearm(); toast(T('Αποθηκεύτηκε', 'Saved')); });
  const ok = (txt) => h('li', null, h('span', { class: 'sec-ok', 'aria-hidden': 'true' }, '✓'), txt);
  const securityCard = h('section', { class: 'card card-pad stack section-gap', id: 'security' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h('h2', { style: { margin: 0 } }, T('Ασφάλεια', 'Security')),
      h('span', { class: 'sec-badge ' + (pinOn ? 'on' : 'off') }, pinOn ? T('Κλείδωμα ενεργό', 'Lock on') : T('Χωρίς κλείδωμα', 'No lock'))),
    h('p', { class: 'muted', style: { margin: 0 } }, T('Το PIN κλειδώνει την εφαρμογή όταν δεν τη χρησιμοποιείς, ώστε κανείς άλλος στον υπολογιστή ή στο κινητό να μη δει ή να αλλάξει τα δεδομένα σου.',
      'The PIN locks the app when you are not using it, so nobody else at this computer or phone can see or change your data.')),
    h('div', { class: 'actions', style: { alignItems: 'flex-end' } },
      pinOn ? field(T('Τωρινό PIN', 'Current PIN'), curPin) : null,
      field(pinOn ? T('Νέο PIN', 'New PIN') : T('PIN (4–8 ψηφία)', 'PIN (4–8 digits)'), newPin),
      field(T('Ξανά το ίδιο', 'Same again'), newPin2),
      savePin, removeBtn),
    pinMsg,
    pinOn ? h('div', { class: 'actions', style: { alignItems: 'flex-end' } },
      field(T('Αυτόματο κλείδωμα μετά από', 'Lock by itself after'), lockMins),
      h('button', { class: 'btn', type: 'button', onclick: () => lock.lockNow() }, icon('lock'), T('Κλείδωμα τώρα', 'Lock now'))) : null,
    h('h3', { style: { margin: '6px 0 0' } }, T('Προστασίες που τρέχουν πάντα', 'Protections that always run')),
    h('ul', { class: 'sec-list' },
      ok(T('Τρέχει μόνο ο δικός της κώδικας — κανένα ξένο ή «φυτεμένο» script (Content-Security-Policy).', 'Only its own code runs — no outside or injected scripts (Content-Security-Policy).')),
      ok(T('Δεν ανοίγει μέσα σε ξένη σελίδα, για να μη σε ξεγελάσουν να πατήσεις κάτι (clickjacking).', 'It won’t open inside another site, so nobody can trick you into clicking (clickjacking).')),
      ok(T('Κάθε αρχείο αντιγράφου ελέγχεται και καθαρίζεται πριν την επαναφορά· εικόνες μόνο ενσωματωμένες.', 'Every backup file is checked and cleaned before restoring; images only embedded.')),
      ok(T('Κλειδιά (υπολογιστής γραφείου, Azure) και PIN δεν μπαίνουν ποτέ σε αντίγραφα.', 'Keys (office computer, Azure) and the PIN never go into backups.')),
      ok(T('Το PIN δεν αποθηκεύεται — μόνο αργό «αποτύπωμά» του· μετά από 5 λάθη, αναμονή που μεγαλώνει.', 'The PIN isn’t stored — only a slow fingerprint of it; after 5 wrong tries, a growing wait.')),
      ok(T('Τα αρχεία CSV για Excel δεν μπορούν να κρύβουν επικίνδυνους τύπους.', 'CSV files for Excel can’t hide dangerous formulas.'))),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, T('Καλό είναι να έχεις και κωδικό στον λογαριασμό των Windows / κλείδωμα οθόνης στο κινητό: το PIN προστατεύει την εφαρμογή, όχι τα αρχεία του υπολογιστή.',
      'Also keep a password on your Windows account / a screen lock on the phone: the PIN protects the app, not the computer’s files.')));

  // ---- Business details
  const inputs = {
    businessName: h('input', { value: s.businessName, placeholder: T('π.χ. Παπαδόπουλος Α.Ε.', 'e.g. Ali Trading LLC') }),
    ownerName: h('input', { value: s.ownerName, placeholder: T('Για τον χαιρετισμό σου', 'Used for your greeting') }),
    phone: h('input', { value: s.phone, type: 'tel' }),
    email: h('input', { value: s.email, type: 'email' }),
    address: h('textarea', { rows: 3, value: s.address }),
    taxId: h('input', { value: s.taxId }),
  };
  let logo = L.safeImage(s.logo);
  const logoPreview = h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } });
  const logoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const drawLogo = () => logoPreview.replaceChildren(...[
    logo ? h('img', { src: logo, alt: 'Logo', style: { maxHeight: '56px', maxWidth: '160px', borderRadius: '6px', background: '#fff', padding: '4px', border: '1px solid var(--line)' } }) : h('span', { class: 'muted' }, T('Χωρίς λογότυπο', 'No logo')),
    h('button', { type: 'button', class: 'btn small', onclick: () => logoInput.click() }, icon('upload'), logo ? T('Αλλαγή', 'Change') : T('Ανέβασε λογότυπο', 'Upload logo')),
    logo ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { logo = ''; drawLogo(); } }, T('Αφαίρεση', 'Remove')) : null,
    logoInput].filter(Boolean));
  logoInput.addEventListener('change', async () => {
    const f = logoInput.files[0];
    if (!f) return;
    try { logo = await resizeImage(f); drawLogo(); } catch (e) { toast(e.message); }
  });
  drawLogo();

  const details = h('form', { class: 'card card-pad stack' },
    h('h2', null, T('Η επιχείρησή σου', 'Your business')),
    h('p', { class: 'muted', style: { margin: '-6px 0 0' } }, T('Αυτά τα στοιχεία μπαίνουν στα τιμολόγιά σου.', 'These details appear on your invoices.')),
    h('div', { class: 'grid-2' }, field(T('Επωνυμία', 'Business name'), inputs.businessName), field(T('Το όνομά σου', 'Your name'), inputs.ownerName)),
    h('div', { class: 'grid-2' }, field(T('Τηλέφωνο', 'Phone'), inputs.phone), field('Email', inputs.email)),
    h('div', { class: 'grid-2' }, field(T('Διεύθυνση', 'Address'), inputs.address), h('div', { class: 'stack' }, field(T('ΑΦΜ / αριθμός μητρώου', 'Tax / registration number'), inputs.taxId, T('προαιρετικό', 'optional')), field(T('Λογότυπο', 'Logo'), logoPreview))),
    h('div', null, h('button', { class: 'btn primary', type: 'submit' }, T('Αποθήκευση στοιχείων', 'Save business details'))));
  details.addEventListener('submit', async (e) => {
    e.preventDefault();
    for (const [k, input] of Object.entries(inputs)) await db.setSetting(k, input.value.trim());
    await db.setSetting('logo', logo);
    toast(T('Τα στοιχεία αποθηκεύτηκαν', 'Business details saved'));
    await ctx.refresh();
  });

  // ---- Preferences
  const currency = selectEl(CURRENCIES.map(c => ({ value: c, label: `${c} — ${L.formatMoney(123456, c)}` })), s.currency);
  const dueDays = h('input', { type: 'number', min: 0, max: 365, value: s.dueDays });
  const vatRate = selectEl(VAT_RATES.map(r => ({ value: r, label: r ? r + '%' : tr(s, '0% — χωρίς ΦΠΑ', '0% — no VAT') })), Number(s.vatRate) || 0);
  const inclVat = h('input', { type: 'checkbox', checked: !!s.pricesIncludeVat, style: { width: 'auto' } });
  const invoiceNotes = h('textarea', { rows: 3, value: s.invoiceNotes, placeholder: T('π.χ. Πληρωμή με τραπεζική μεταφορά στο IBAN …', 'e.g. Please pay by bank transfer to IBAN …') });
  const incomeCats = h('textarea', { rows: 5, value: s.incomeCategories.join('\n') });
  const expenseCats = h('textarea', { rows: 5, value: s.expenseCategories.join('\n') });
  const themeSwitch = segmented([{ value: 'system', label: T('Αυτόματο', 'Automatic') }, { value: 'light', label: T('Φωτεινό', 'Light') }, { value: 'dark', label: T('Σκοτεινό', 'Dark') }], s.theme,
    async (v) => { applyTheme(v); await db.setSetting('theme', v); });

  const prefs = h('form', { class: 'card card-pad stack section-gap' },
    h('h2', null, T('Προτιμήσεις', 'Preferences')),
    h('div', { class: 'grid-2' }, field(T('Νόμισμα', 'Currency'), currency), field(T('Λήξη τιμολογίων μετά από (μέρες)', 'Invoices due after (days)'), dueDays)),
    h('div', { class: 'grid-2' }, field(tr(s, 'ΦΠΑ σε νέα τιμολόγια', 'VAT on new invoices'), vatRate),
      field(tr(s, 'Τιμές', 'Prices'), h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '8px' } }, inclVat,
        tr(s, 'Τα ποσά που λέω ή γράφω περιέχουν ΦΠΑ', 'Amounts I say or type include VAT')))),
    field(T('Σημείωση σε νέα τιμολόγια', 'Default note on new invoices'), invoiceNotes, T('στοιχεία πληρωμής, ένα ευχαριστώ', 'payment details, thank-you message')),
    h('div', { class: 'grid-2' }, field(T('Κατηγορίες εσόδων', 'Income categories'), incomeCats, T('μία ανά γραμμή', 'one per line')), field(T('Κατηγορίες εξόδων', 'Expense categories'), expenseCats, T('μία ανά γραμμή', 'one per line'))),
    field(T('Εμφάνιση', 'Appearance'), h('div', { class: 'actions' }, themeSwitch,
      h('a', { class: 'btn small ghost', href: '#/design' }, icon('design'), tr(s, 'Πρότυπα και ζωντάνια στο Design', 'Templates & live effects in Design')))),
    h('div', null, h('button', { class: 'btn primary', type: 'submit' }, T('Αποθήκευση προτιμήσεων', 'Save preferences'))));
  prefs.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lines = (t) => [...new Set(t.value.split('\n').map(x => x.trim()).filter(Boolean))];
    const inc = lines(incomeCats), exp = lines(expenseCats);
    if (!inc.length || !exp.length) { showError(prefs, T('Κράτα τουλάχιστον μία κατηγορία εσόδων και μία εξόδων.', 'Please keep at least one income and one expense category.')); return; }
    const days = Math.max(0, Math.min(365, parseInt(dueDays.value, 10) || 0));
    await db.setSetting('currency', currency.value);
    await db.setSetting('dueDays', days);
    await db.setSetting('vatRate', Number(vatRate.value) || 0);
    await db.setSetting('pricesIncludeVat', inclVat.checked);
    await db.setSetting('invoiceNotes', invoiceNotes.value.trim());
    await db.setSetting('incomeCategories', inc);
    await db.setSetting('expenseCategories', exp);
    toast(T('Οι προτιμήσεις αποθηκεύτηκαν', 'Preferences saved'));
    await ctx.refresh();
  });

  // ---- Voice commands
  const voiceLangSel = selectEl([
    { value: 'auto', label: T('Αυτόματη (όπως η εφαρμογή)', 'Automatic (same as the app)') },
    { value: 'el-GR', label: 'Ελληνικά' },
    { value: 'en-US', label: 'English (US)' },
    { value: 'en-GB', label: 'English (UK)' },
  ], s.voiceLang);
  voiceLangSel.addEventListener('change', async () => { await db.setSetting('voiceLang', voiceLangSel.value); ctx.settings.voiceLang = voiceLangSel.value; toast(T('Η γλώσσα φωνής αποθηκεύτηκε', 'Voice language saved')); setupWake(); });
  const speakBox = h('input', { type: 'checkbox', checked: s.voiceSpeak, style: { width: 'auto' } });
  speakBox.addEventListener('change', async () => { await db.setSetting('voiceSpeak', speakBox.checked); ctx.settings.voiceSpeak = speakBox.checked; });
  const t = (el, en) => tr(s, el, en);

  // ---- Which voice reads, and how fast
  const sLang = speakLang(s);
  const voiceSel = selectEl([{ value: '', label: t('Η πιο καθαρή που βρέθηκε', 'The clearest one found') }], '', { style: { maxWidth: '100%' } });
  const voiceWarn = h('div', { class: 'voice-warn', hidden: true });
  const rateSel = segmented([
    { value: '0.85', label: t('Αργά', 'Slow') },
    { value: '0.95', label: t('Κανονικά', 'Normal') },
    { value: '1.1', label: t('Γρήγορα', 'Fast') },
  ], String(s.voiceRate ?? 0.95), async (v) => { await db.setSetting('voiceRate', Number(v)); ctx.settings.voiceRate = Number(v); });
  voiceSel.addEventListener('change', async () => { await db.setSetting('voiceName', voiceSel.value); ctx.settings.voiceName = voiceSel.value; testVoice(); });
  const sample = () => sLang.startsWith('el')
    ? `Καλησπέρα${s.ownerName ? ', ' + s.ownerName.split(' ')[0] : ''}. Έχεις 2 υπενθυμίσεις για σήμερα, στις 10:30 και στις 15:00. Το τιμολόγιο INV-2026-0006 λήγει στις 3 Ιαν 2027, σύνολο 1.240,50 € με ΦΠΑ 24%.`
    : `Good afternoon${s.ownerName ? ', ' + s.ownerName.split(' ')[0] : ''}. You have 2 reminders today, at 10:30 and 15:00. Invoice INV-2026-0006 is due on 3 Jan 2027, €1,240.50 including VAT 24%.`;
  async function testVoice() {
    speech.stopSpeaking();
    applyVoiceSettings(ctx.settings);
    if (!speech.azureOn() && await speech.noVoiceFor(sLang)) { toast(noVoiceHelp(sLang), { duration: 12000 }); return; }
    await speech.speakText(speechText(sample(), s.currency || 'EUR', uiLang(s)), sLang);
    const err = speech.azureOn() && speech.azureProblem();
    if (err) toast(speech.azureErrorText(err, uiLang(s) === 'el') + t(' Μίλησε η φωνή του browser.', ' The browser voice spoke instead.'), { duration: 8000 });
  }

  // ---- Natural voice (Azure Neural)
  const setS = async (k, v) => { await db.setSetting(k, v); ctx.settings[k] = v; };
  const elOrEn = sLang.startsWith('el') ? 'el' : 'en';
  const azKey = h('input', { type: 'password', value: s.azureKey || '', autocomplete: 'off', spellcheck: false, placeholder: t('επικόλλησε εδώ το KEY 1', 'paste KEY 1 here') });
  const REGIONS = ['westeurope', 'northeurope', 'germanywestcentral', 'francecentral', 'swedencentral', 'italynorth', 'uksouth', 'eastus', 'westus2'];
  const azRegion = selectEl(REGIONS.includes(s.azureRegion) || !s.azureRegion ? REGIONS : [s.azureRegion, ...REGIONS], s.azureRegion || 'westeurope');
  const azVoice = selectEl(speech.AZURE_VOICES[elOrEn].map(v => ({ value: v.name, label: uiLang(s) === 'el' ? v.el : v.en })),
    elOrEn === 'el' ? (s.azureVoiceEl || 'el-GR-AthinaNeural') : (s.azureVoiceEn || 'en-US-AvaMultilingualNeural'));
  const azStatus = h('div', { class: 'muted', style: { fontSize: '13px' } });
  const showAzStatus = (err) => {
    if (!s.azureKey) azStatus.replaceChildren(t('Χωρίς key μιλάει η φωνή του υπολογιστή.', 'Without a key the computer’s voice speaks.'));
    else if (err) azStatus.replaceChildren(h('span', { class: 'error-text' }, '✗ ' + speech.azureErrorText(err, uiLang(s) === 'el')));
    else if (err === null) azStatus.replaceChildren(h('span', { style: { color: 'var(--in, #1f9d55)', fontWeight: 600 } }, t('✓ Το key δουλεύει.', '✓ The key works.')));
  };
  azKey.addEventListener('change', async () => { await setS('azureKey', azKey.value.trim()); showAzStatus(); });
  azRegion.addEventListener('change', () => setS('azureRegion', azRegion.value));
  azVoice.addEventListener('change', async () => { await setS(elOrEn === 'el' ? 'azureVoiceEl' : 'azureVoiceEn', azVoice.value); testVoice(); });
  const checkKey = h('button', { class: 'btn small', type: 'button', onclick: async () => {
    await setS('azureKey', azKey.value.trim());
    if (!ctx.settings.azureKey) { showAzStatus(); azKey.focus(); return; }
    checkKey.disabled = true;
    azStatus.replaceChildren(t('Έλεγχος…', 'Checking…'));
    const err = await speech.testAzure({ key: ctx.settings.azureKey, region: ctx.settings.azureRegion }, sLang);
    checkKey.disabled = false;
    showAzStatus(err);
  } }, t('Έλεγχος key', 'Check key'));
  const azureBox = h('div', { class: 'azure-box stack', style: { gap: '10px' } },
    h('div', { class: 'grid-2' },
      field(t('Azure Speech key', 'Azure Speech key'), azKey),
      field(t('Περιοχή (Location/Region)', 'Location / Region'), azRegion)),
    h('div', { class: 'grid-2' },
      field(t('Φωνή', 'Voice'), azVoice, elOrEn === 'el' ? 'Ελληνικά' : 'English'),
      h('div', { class: 'actions', style: { alignItems: 'flex-end' } }, checkKey)),
    azStatus,
    h('details', { class: 'azure-help' },
      h('summary', null, t('Πώς παίρνω key (δωρεάν);', 'How do I get a key (free)?')),
      h('ol', null,
        h('li', null, t('Μπες στο portal.azure.com και φτιάξε λογαριασμό (ζητά κάρτα για ταυτοποίηση, αλλά το Free F0 δεν χρεώνει).', 'Sign in at portal.azure.com (it asks for a card to verify you, but the Free F0 tier doesn’t charge).')),
        h('li', null, t('Create a resource → «Speech» → Pricing tier: Free F0, Region: West Europe.', 'Create a resource → “Speech” → Pricing tier: Free F0, Region: West Europe.')),
        h('li', null, t('Στο resource: Keys and Endpoint → αντέγραψε το KEY 1 εδώ και διάλεξε την ίδια περιοχή.', 'In the resource: Keys and Endpoint → copy KEY 1 here and pick the same region.')),
        h('li', null, t('Το δωρεάν πακέτο έχει περίπου 500.000 χαρακτήρες τον μήνα — άνετα για καθημερινή χρήση.', 'The free tier gives about 500,000 characters a month — plenty for daily use.')))),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } },
      t('🔒 Με τη φυσική φωνή, ό,τι διαβάζεται (π.χ. ονόματα και ποσά) στέλνεται στη Microsoft για να γίνει ήχος. Το key μένει μόνο σε αυτή τη συσκευή και δεν μπαίνει στα αντίγραφα ασφαλείας.',
        '🔒 With the natural voice, what is read aloud (e.g. names and amounts) is sent to Microsoft to be turned into sound. The key stays on this device only and never goes into backups.')));
  const systemBox = h('div', { class: 'stack', style: { gap: '10px' } });
  const drawEngine = (v) => {
    azureBox.hidden = v !== 'azure';
    systemBox.hidden = v === 'azure';
    if (v === 'azure') showAzStatus();
  };
  const engineSel = segmented([
    { value: 'azure', label: t('Φυσική (Azure)', 'Natural (Azure)') },
    { value: 'browser', label: t('Του υπολογιστή', 'This computer’s') },
  ], s.voiceEngine || 'browser', async (v) => { await setS('voiceEngine', v); drawEngine(v); });
  (async () => {
    await null; // the field around the list exists from here on
    if (speech.isNative()) { voiceSel.closest('.field')?.setAttribute('hidden', ''); return; }
    const list = await speech.listVoices(sLang);
    for (const v of list) voiceSel.append(h('option', { value: v.name }, `${v.name}${v.best ? ' ★' : ''}`));
    if (s.voiceName && list.some(v => v.name === s.voiceName)) voiceSel.value = s.voiceName;
    if (!list.length) {
      voiceWarn.hidden = false;
      voiceWarn.replaceChildren(h('strong', null, '⚠ '), noVoiceHelp(sLang));
    } else if (!list.some(v => /natural|neural|online|google|premium|enhanced/i.test(v.name))) {
      voiceWarn.hidden = false;
      voiceWarn.replaceChildren(t('Οι φωνές εδώ είναι οι απλές του συστήματος. Πιο φυσική ελληνική φωνή έχουν ο Edge (Athina, Nestoras) και το Chrome (Google Ελληνικά).',
        'Only the system’s basic voices are here. Edge (natural voices) and Chrome (Google voices) sound more natural.'));
    }
  })();
  systemBox.append(voiceWarn,
    field(t('Φωνή που διαβάζει', 'Voice that reads'), voiceSel, sLang.startsWith('el') ? 'Ελληνικά' : 'English'));
  drawEngine(s.voiceEngine || 'browser');
  const voicePick = h('div', { class: 'stack', style: { gap: '10px' } },
    h('div', { class: 'grid-2' },
      field(t('Μηχανή φωνής', 'Voice engine'), engineSel),
      field(t('Ταχύτητα', 'Speed'), rateSel)),
    azureBox,
    systemBox,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', type: 'button', onclick: testVoice }, icon('play'), t('Άκουσε τη φωνή', 'Hear the voice')),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => speech.stopSpeaking() }, t('Σταμάτα', 'Stop'))));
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
  // Urgent pending items: the secretary calls on its own.
  const urgentBox = h('input', { type: 'checkbox', checked: s.urgentCalls !== false, style: { width: 'auto' } });
  const urgentFrom = h('input', { type: 'time', value: s.urgentFrom || '09:00', style: { maxWidth: '130px' } });
  const urgentTo = h('input', { type: 'time', value: s.urgentTo || '21:00', style: { maxWidth: '130px' } });
  const saveUrgent = async (key, v, msg) => { await db.setSetting(key, v); ctx.settings[key] = v; rescheduleCalls(ctx); if (msg) toast(msg); };
  urgentBox.addEventListener('change', () => saveUrgent('urgentCalls', urgentBox.checked,
    urgentBox.checked ? t('Θα σε παίρνει για τα επείγοντα', 'It will call you about urgent items') : t('Χωρίς κλήσεις για επείγοντα', 'No calls for urgent items')));
  urgentFrom.addEventListener('change', () => urgentFrom.value && saveUrgent('urgentFrom', urgentFrom.value, t('Οι ώρες αποθηκεύτηκαν', 'Hours saved')));
  urgentTo.addEventListener('change', () => urgentTo.value && saveUrgent('urgentTo', urgentTo.value, t('Οι ώρες αποθηκεύτηκαν', 'Hours saved')));
  const urgentNow = urgentItems(ctx.data, ctx.today, uiLang(s));
  const urgentBlock = h('div', { class: 'urgent-settings stack', id: 'urgent' },
    h('label', { class: 'switch-line' }, urgentBox,
      h('span', null, h('strong', null, t('Κλήση για επείγουσες εκκρεμότητες', 'Call me about urgent pending items')),
        h('span', { class: 'muted', style: { display: 'block', fontSize: '13px' } },
          t('Σε παίρνει μόνος του όταν μια υπενθύμιση μείνει πίσω, ένα τιμολόγιο λήξει απλήρωτο, μια υπενθύμιση σημειωμένη «Επείγον» φτάσει, ή ένα τιμολόγιο θέλει έλεγχο. Μία φορά τη μέρα για το καθένα.',
            'It calls you by itself when a reminder is overdue, an invoice is past due and unpaid, a reminder marked “Urgent” comes due, or an invoice needs a check. Once a day for each.')))),
    h('div', { class: 'actions', style: { alignItems: 'flex-end' } },
      field(t('Από', 'From'), urgentFrom), field(t('Έως', 'Until'), urgentTo),
      h('button', { class: 'btn', type: 'button', onclick: () => testUrgentCall(ctx) }, icon('phone'), t('Δοκιμή επείγουσας κλήσης', 'Test urgent call'))),
    h('div', { class: 'muted', 'data-counts': '', style: { fontSize: '13px' } }, urgentNow.length
      ? t(`Τώρα επείγουν ${urgentNow.length}: `, `Urgent right now (${urgentNow.length}): `) + urgentNow.slice(0, 3).map(x => x.title).join(' · ') + (urgentNow.length > 3 ? ' …' : '')
      : t('Τώρα δεν επείγει τίποτα.', 'Nothing is urgent right now.')));

  const voiceCard = h('section', { class: 'card card-pad stack section-gap', id: 'voice' },
    h('h2', null, t('Φωνή και κλήσεις', 'Voice and calls')),
    voiceSupported()
      ? h('p', { class: 'muted', style: { margin: 0 } }, t('Πάτα το μικρόφωνο επάνω (ή το πλήκτρο V) και πες τι θέλεις — π.χ. «κόψε τιμολόγιο στον Γιάννη 500 συν ΦΠΑ», «άλλαξε το τηλέφωνο της Μαρίας σε …», «θύμισέ μου αύριο στις 10 να πάρω τον Γιάννη». Ό,τι γίνεται αναιρείται αμέσως μετά· η επίσημη έκδοση τιμολογίου ζητά πάντα επιβεβαίωση.',
        'Press the microphone at the top (or the V key) and say what you want — e.g. “issue an invoice to Ahmed for 500 plus VAT”, “change Maria’s phone to …”, “remind me tomorrow at 10 to call Ahmed”. Every action can be undone right after; issuing an official invoice always asks first.'))
      : h('p', { class: 'error-text', style: { margin: 0 } }, t('Εδώ δεν υπάρχει αναγνώριση φωνής: γράφεις τις εντολές στο παράθυρο του μικροφώνου. Για φωνή χρησιμοποίησε την εφαρμογή του κινητού, το Chrome, το Edge ή το Safari.',
        'Speech recognition isn’t available here: type commands in the microphone window. For voice use the phone app, Chrome, Edge or Safari.')),
    h('div', { class: 'grid-2' }, field(t('Γλώσσα που μιλάς', 'Language you speak'), voiceLangSel),
      field(t('Απαντήσεις', 'Answers'), h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '8px' } }, speakBox, t('Διάβαζε την απάντηση δυνατά', 'Read the answer out loud')))),
    voicePick,
    wakeRow, openRow,
    h('div', { class: 'grid-2' },
      field(t('Καθημερινή κλήση', 'Daily call'), callTime, t('σε παίρνει και σου λέει τι χρειάζεσαι· κενό = χωρίς κλήση', 'it calls and tells you what you need; empty = no call')),
      h('div', { class: 'actions', style: { alignItems: 'flex-end' } }, h('button', { class: 'btn', type: 'button', onclick: () => ring(ctx, { kind: 'daily' }) }, icon('phone'), t('Δοκιμαστική κλήση', 'Test call')))),
    urgentBlock,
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
    if (f.size > 60 * 1024 * 1024) { toast(T('Το αρχείο είναι υπερβολικά μεγάλο για αντίγραφο του Γραμματέα.', 'That file is far too big to be a Secretary backup.')); return; }
    let obj;
    try { obj = JSON.parse(await f.text()); } catch { toast(T('Το αρχείο δεν διαβάζεται. Είναι αντίγραφο του Γραμματέα;', 'That file could not be read. Is it a Secretary backup?')); return; }
    const check = L.validateBackup(obj);
    if (!check.ok) { toast(check.error); return; }
    obj = L.sanitizeBackup(obj, db.LOCAL_ONLY_SETTINGS); // anti-hack: only clean data comes in
    const d = obj.data;
    const n = (k) => (d[k] || []).length;
    const summary = T(`${n('contacts')} επαφές, ${n('invoices')} τιμολόγια, ${n('money')} κινήσεις χρημάτων και ${n('reminders')} υπενθυμίσεις`,
      `${n('contacts')} contacts, ${n('invoices')} invoices, ${n('money')} money entries and ${n('reminders')} reminders`);
    if (!await confirmDialog(T(`Το αντίγραφο έχει ${summary}. Η επαναφορά θα ΑΝΤΙΚΑΤΑΣΤΗΣΕΙ ό,τι υπάρχει τώρα σε αυτόν τον browser.`, `This backup has ${summary}. Restoring it will REPLACE everything currently in Secretary on this browser.`),
      { title: T('Επαναφορά αντιγράφου;', 'Restore backup?'), okLabel: T('Αντικατάσταση δεδομένων', 'Replace my data'), danger: true })) return;
    await db.importAll(obj);
    await db.setSetting('lastBackup', new Date().toISOString());
    const theme = (d.settings || []).find(r => r.id === 'theme');
    applyTheme(theme ? theme.value : 'system');
    const design = (d.settings || []).find(r => r.id === 'design');
    applyDesign(design ? design.value : null);
    toast(T('Το αντίγραφο επανήλθε', 'Backup restored'));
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

  const last = s.lastBackup ? new Date(s.lastBackup).toLocaleString(locale()) : T('ποτέ', 'never');
  const isEmpty = !ctx.data.contacts.length && !ctx.data.money.length && !ctx.data.invoices.length && !ctx.data.reminders.length;
  const dataCard = h('section', { class: 'card card-pad stack section-gap' },
    h('h2', null, T('Τα δεδομένα σου', 'Your data')),
    h('p', { style: { margin: 0 } }, isConnected(s)
      ? tr(s, '🔒 Ό,τι γράφεις μένει σε αυτή τη συσκευή. Αντίγραφα και τιμολόγια για έκδοση πηγαίνουν μόνο στον δικό σου υπολογιστή, ποτέ σε ξένο server. ',
        '🔒 What you enter stays on this device. Backups and invoices to issue go only to your own office computer, never to an outside server. ')
      : s.voiceEngine === 'azure' && s.azureKey
        ? T('🔒 Ό,τι γράφεις αποθηκεύεται μόνο σε αυτόν τον browser. Μόνο όσα διαβάζει η φυσική φωνή στέλνονται στη Microsoft για να γίνουν ήχος. ', '🔒 Everything you enter is stored only in this browser. Only what the natural voice reads aloud is sent to Microsoft to be turned into sound. ')
        : T('🔒 Ό,τι γράφεις αποθηκεύεται μόνο σε αυτόν τον browser, σε αυτόν τον υπολογιστή. Τίποτα δεν στέλνεται σε server. ', '🔒 Everything you enter is stored only in this browser on this computer. Nothing is sent to any server. '),
      h('strong', null, T('Αν καθαρίσεις τα δεδομένα του browser ή αλλάξεις υπολογιστή, θα χρειαστείς αρχείο αντιγράφου.', 'If you clear your browser data or change computers, you will need a backup file.'))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => backupNow(ctx) }, icon('download'), T('Αντίγραφο τώρα', 'Back up now')),
      h('button', { class: 'btn', onclick: () => restoreInput.click() }, icon('upload'), T('Επαναφορά από αντίγραφο', 'Restore from backup')), restoreInput),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '13px' } }, T(`Τελευταίο αντίγραφο: ${last}. Για άλλον υπολογιστή, κράτα αντίγραφο εδώ και κάνε επαναφορά εκεί.`, `Last backup: ${last}. To move to another computer, back up here and restore the file there.`)),
    h('h3', { style: { marginTop: '8px' } }, T('Άνοιγμα σε Excel ή Google Sheets', 'Open in Excel or Google Sheets')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: exportMoney }, icon('download'), T('Χρήματα (CSV)', 'Money (CSV)')),
      h('button', { class: 'btn', onclick: exportInvoices }, icon('download'), T('Τιμολόγια (CSV)', 'Invoices (CSV)')),
      h('button', { class: 'btn', onclick: exportContacts }, icon('download'), T('Επαφές (CSV)', 'Contacts (CSV)'))),
    h('h3', { style: { marginTop: '8px' } }, T('Από την αρχή', 'Start over')),
    h('div', { class: 'actions' },
      isEmpty ? h('button', { class: 'btn', onclick: () => loadSampleData(ctx) }, T('Δεδομένα παραδείγματος', 'Load sample data')) : null,
      h('button', { class: 'btn danger', onclick: async () => {
        if (!await confirmDialog(T('Σβήνει οριστικά ΟΛΕΣ τις επαφές, τα χρήματα, τα τιμολόγια, τις υπενθυμίσεις και τις ρυθμίσεις από αυτόν τον browser. Κράτα πρώτα αντίγραφο αν μπορεί να τα χρειαστείς. Δεν αναιρείται.', 'This permanently erases ALL contacts, money, invoices, reminders and settings from this browser. Make a backup first if you might need them. This cannot be undone.'),
          { title: T('Διαγραφή όλων;', 'Erase everything?'), okLabel: T('Διαγραφή όλων', 'Erase everything'), danger: true })) return;
        await db.clearAll();
        applyTheme('system');
        toast(T('Όλα τα δεδομένα σβήστηκαν', 'All data erased'));
        await ctx.refresh();
        ctx.go('#/today');
      } }, icon('trash'), T('Διαγραφή όλων', 'Erase all data'))));

  el.append(langCard, securityCard, h('div', { class: 'section-gap' }, details), pcCard(ctx), prefs, voiceCard, dataCard);
  if (route.params && route.params.section === 'pc') setTimeout(() => { const pc = document.getElementById('pc'); if (pc) pc.scrollIntoView({ block: 'start' }); }, 120);
}
