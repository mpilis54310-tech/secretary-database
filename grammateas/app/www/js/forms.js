// Add/edit forms shared by every screen.
import * as db from './db.js';
import * as L from './logic.js';
import { h, icon, openModal, confirmDialog, toast, field, selectEl, segmented, showError } from './ui.js';
import { tr } from './i18n.js';
import { isIssueLocked } from './invoicing.js';

export const VAT_RATES = [24, 13, 6, 17, 9, 4, 0];

export function newMenuItems(ctx) {
  return [
    { label: 'Contact', icon: 'contacts', run: () => editContact(ctx) },
    { label: 'Money in (income)', icon: 'arrowIn', run: () => editMoney(ctx, null, { type: 'in' }) },
    { label: 'Money out (expense)', icon: 'arrowOut', run: () => editMoney(ctx, null, { type: 'out' }) },
    { label: 'Invoice', icon: 'invoices', run: () => editInvoice(ctx) },
    { label: 'Reminder', icon: 'reminders', run: () => editReminder(ctx) },
  ];
}

function contactSelect(ctx, value, { allowNone = true, noneLabel = '— None —' } = {}) {
  const opts = [];
  if (allowNone) opts.push({ value: '', label: noneLabel });
  for (const c of ctx.data.contacts) opts.push({ value: c.id, label: c.company ? `${c.name} (${c.company})` : c.name });
  if (value && !ctx.data.contacts.some(c => c.id === value)) opts.push({ value, label: '(deleted contact)' });
  opts.push({ value: '__new', label: '+ Add a new contact…' });
  const sel = selectEl(opts, value);
  let prev = sel.value;
  sel.addEventListener('change', () => {
    if (sel.value !== '__new') { prev = sel.value; return; }
    sel.value = prev;
    editContact(ctx, null, {
      stay: true,
      onSaved: (c) => {
        const opt = h('option', { value: c.id }, c.company ? `${c.name} (${c.company})` : c.name);
        sel.insertBefore(opt, sel.lastChild);
        sel.value = c.id; prev = c.id;
        sel.dispatchEvent(new Event('change'));
      },
    });
  });
  return sel;
}

// ---------- Contacts ----------
export function editContact(ctx, contact, { onSaved, stay = false, type } = {}) {
  const c = contact ? { ...contact } : { id: db.newId(), name: '', company: '', type: type || 'client', phone: '', email: '', address: '', notes: '', taxId: '', taxOffice: '', created: ctx.today };
  const name = h('input', { value: c.name, autocomplete: 'off', placeholder: 'e.g. Ahmed Ali' });
  const company = h('input', { value: c.company, autocomplete: 'off', placeholder: 'Company (optional)' });
  const kind = selectEl([{ value: 'client', label: 'Client' }, { value: 'supplier', label: 'Supplier' }, { value: 'other', label: 'Other' }], c.type);
  const phone = h('input', { value: c.phone, type: 'tel', autocomplete: 'off' });
  const email = h('input', { value: c.email, type: 'email', autocomplete: 'off' });
  const address = h('textarea', { rows: 2, value: c.address });
  const taxId = h('input', { value: c.taxId || '', autocomplete: 'off', inputmode: 'numeric', placeholder: tr(ctx.settings, '9 ψηφία', '9 digits for Greece') });
  const taxOffice = h('input', { value: c.taxOffice || '', autocomplete: 'off', placeholder: tr(ctx.settings, 'π.χ. Α΄ Αθηνών', 'e.g. Α΄ Αθηνών') });
  const notes = h('textarea', { rows: 3, value: c.notes, placeholder: 'Anything worth remembering — preferences, birthdays, how you met…' });
  const body = h('div', { class: 'stack' },
    h('div', { class: 'grid-2' }, field('Name', name), field('Company', company)),
    h('div', { class: 'grid-3' }, field('Type', kind), field('Phone', phone), field('Email', email)),
    h('div', { class: 'grid-2' }, field(tr(ctx.settings, 'ΑΦΜ', 'Tax ID (ΑΦΜ)'), taxId, tr(ctx.settings, 'για τιμολόγια', 'for invoices')), field(tr(ctx.settings, 'ΔΟΥ', 'Tax office (ΔΟΥ)'), taxOffice)),
    field('Address', address), field('Notes', notes));
  let taxWarned = false;

  openModal({
    title: contact ? 'Edit contact' : 'New contact',
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: contact ? 'Save' : 'Add contact', kind: 'primary', submit: true, onClick: async () => {
          if (!name.value.trim()) { name.setAttribute('aria-invalid', 'true'); showError(body, 'Please enter a name.'); name.focus(); return false; }
          const tax = taxId.value.replace(/\s/g, '');
          if (tax && /^\d+$/.test(tax) && !L.validGreekTaxId(tax) && !taxWarned) {
            taxWarned = true;
            taxId.setAttribute('aria-invalid', 'true');
            showError(body, tr(ctx.settings, 'Ο ΑΦΜ δεν φαίνεται σωστός (9 ψηφία, το τελευταίο είναι ψηφίο ελέγχου). Πάτα ξανά αποθήκευση για να κρατηθεί όπως είναι.', 'That Greek tax ID (ΑΦΜ) doesn’t look right (9 digits, the last is a check digit). Press Save again to keep it anyway.'));
            taxId.focus();
            return false;
          }
          Object.assign(c, { name: name.value.trim(), company: company.value.trim(), type: kind.value, phone: phone.value.trim(), email: email.value.trim(), address: address.value.trim(), notes: notes.value.trim(), taxId: tax, taxOffice: taxOffice.value.trim() });
          await db.put('contacts', c);
          toast(contact ? 'Contact saved' : 'Contact added');
          if (stay) { ctx.data.contacts.push(c); onSaved && onSaved(c); return; }
          await ctx.refresh();
          onSaved && onSaved(c);
        },
      },
    ],
  });
}

export async function deleteContact(ctx, c) {
  const linked = ctx.data.invoices.filter(i => i.contactId === c.id).length + ctx.data.money.filter(m => m.contactId === c.id).length;
  const msg = linked
    ? `Delete ${c.name}? Their ${linked} invoice(s) and money entries will be kept, but will no longer show a contact.`
    : `Delete ${c.name}? This can’t be undone.`;
  if (!await confirmDialog(msg, { title: 'Delete contact', okLabel: 'Delete', danger: true })) return false;
  await db.remove('contacts', c.id);
  toast('Contact deleted');
  return true;
}

// ---------- Money ----------
export function editMoney(ctx, entry, { type = 'in', contactId = '' } = {}) {
  if (entry && entry.invoiceId) { ctx.go('#/invoices/' + entry.invoiceId); return; }
  const m = entry ? { ...entry } : { id: db.newId(), type, amountCents: null, date: ctx.today, category: '', contactId, note: '', createdAt: new Date().toISOString() };
  let currentType = m.type;
  const amount = h('input', { value: L.centsToInput(m.amountCents), inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off' });
  const date = h('input', { type: 'date', value: m.date });
  const catWrap = h('div');
  const note = h('input', { value: m.note, placeholder: 'What was it for?', autocomplete: 'off' });
  const contact = contactSelect(ctx, m.contactId);
  const cats = () => currentType === 'in' ? ctx.settings.incomeCategories : ctx.settings.expenseCategories;
  let catSel;
  const drawCats = () => {
    const list = [...cats()];
    if (m.category && !list.includes(m.category)) list.push(m.category);
    catSel = selectEl(list, m.category || list[0]);
    catWrap.replaceChildren(field('Category', catSel));
  };
  drawCats();
  const typeSwitch = segmented([{ value: 'in', label: 'Money in', cls: 'in' }, { value: 'out', label: 'Money out', cls: 'out' }], currentType, (v) => { currentType = v; m.category = ''; drawCats(); });
  const body = h('div', { class: 'stack' },
    typeSwitch,
    h('div', { class: 'grid-2' }, field(`Amount (${ctx.settings.currency})`, amount), field('Date', date)),
    field('Description', note),
    h('div', { class: 'grid-2' }, catWrap, field('Contact', contact)));

  const actions = [];
  if (entry) actions.push({ label: 'Delete', kind: 'danger', left: true, closes: false, onClick: async (close) => {
    if (await confirmDialog('Delete this entry? This can’t be undone.', { title: 'Delete entry', okLabel: 'Delete', danger: true })) {
      await db.remove('money', m.id); close(); toast('Entry deleted'); await ctx.refresh();
    }
  } });
  actions.push({ label: 'Cancel' }, {
    label: entry ? 'Save' : 'Add', kind: 'primary', submit: true, onClick: async () => {
      const cents = L.parseAmount(amount.value);
      if (cents === null || cents <= 0) { amount.setAttribute('aria-invalid', 'true'); showError(body, 'Please enter an amount greater than zero, like 250 or 1,250.50.'); amount.focus(); return false; }
      if (!date.value) { showError(body, 'Please pick a date.'); return false; }
      Object.assign(m, { type: currentType, amountCents: cents, date: date.value, category: catSel.value, contactId: contact.value === '__new' ? '' : contact.value, note: note.value.trim() });
      await db.put('money', m);
      toast(entry ? 'Saved' : (m.type === 'in' ? 'Income added' : 'Expense added'));
      await ctx.refresh();
    },
  });
  openModal({ title: entry ? 'Edit entry' : (type === 'in' ? 'Money in' : 'Money out'), body, actions });
}

// ---------- Reminders ----------
export function editReminder(ctx, reminder, { contactId = '' } = {}) {
  const r = reminder ? { ...reminder } : { id: db.newId(), title: '', due: ctx.today, time: '', contactId, notes: '', done: false, created: ctx.today };
  const t = (el, en) => tr(ctx.settings, el, en);
  const title = h('input', { value: r.title, placeholder: 'e.g. Call Ahmed about the contract', autocomplete: 'off' });
  const due = h('input', { type: 'date', value: r.due });
  const time = h('input', { type: 'time', value: r.time || '' });
  const contact = contactSelect(ctx, r.contactId);
  const notes = h('textarea', { rows: 3, value: r.notes });
  const quick = h('div', { class: 'chips' },
    ...[['Today', 0], ['Tomorrow', 1], ['In a week', 7], ['No date', null]].map(([label, d]) =>
      h('button', { type: 'button', class: 'chip', onclick: () => { due.value = d === null ? '' : L.addDays(ctx.today, d); } }, label)));
  const body = h('div', { class: 'stack' }, field('What needs doing?', title),
    h('div', { class: 'grid-2' }, h('div', { class: 'stack', style: { gap: '8px' } }, field('Due date', due), quick),
      field(t('Ώρα (σε παίρνει τηλέφωνο)', 'Time (it calls you)'), time, t('προαιρετικό', 'optional'))),
    field('Contact', contact),
    field('Notes', notes));
  const actions = [];
  if (reminder) actions.push({ label: 'Delete', kind: 'danger', left: true, closes: false, onClick: async (close) => {
    await db.remove('reminders', r.id); close(); toast('Reminder deleted'); await ctx.refresh();
  } });
  actions.push({ label: 'Cancel' }, {
    label: reminder ? 'Save' : 'Add reminder', kind: 'primary', submit: true, onClick: async () => {
      if (!title.value.trim()) { title.setAttribute('aria-invalid', 'true'); showError(body, 'Please describe the reminder.'); title.focus(); return false; }
      Object.assign(r, { title: title.value.trim(), due: due.value, time: due.value ? time.value : '', contactId: contact.value === '__new' ? '' : contact.value, notes: notes.value.trim() });
      await db.put('reminders', r);
      toast(reminder ? 'Saved' : 'Reminder added');
      await ctx.refresh();
    },
  });
  openModal({ title: reminder ? 'Edit reminder' : 'New reminder', body, actions });
}

export async function toggleReminder(ctx, r) {
  await db.put('reminders', { ...r, done: !r.done, doneDate: r.done ? '' : ctx.today });
  if (!r.done) toast('Done ✓');
  await ctx.refresh();
}

// ---------- Invoices ----------
// A new draft invoice with this business's defaults (due days, note, VAT).
export function blankInvoice(ctx, { contactId = '', items } = {}) {
  return {
    id: db.newId(), number: L.nextInvoiceNumber(ctx.data.invoices, Number(ctx.today.slice(0, 4))), contactId, status: 'draft',
    date: ctx.today, due: L.addDays(ctx.today, Number(ctx.settings.dueDays) || 14),
    items: items || [{ desc: '', qty: 1, priceCents: null }], notes: ctx.settings.invoiceNotes || '', paidDate: '',
    vatRate: Number(ctx.settings.vatRate) || 0, pricesIncludeVat: !!ctx.settings.pricesIncludeVat,
  };
}

export const lockedInvoiceText = (ctx) => tr(ctx.settings,
  'Το τιμολόγιο στάλθηκε για επίσημη έκδοση και δεν αλλάζει πια. Για διόρθωση χρειάζεται πιστωτικό στο πρόγραμμα τιμολόγησης.',
  'This invoice was sent for official issuing and can no longer change. To correct it, issue a credit note in the invoicing program.');

export function editInvoice(ctx, invoice, { contactId = '' } = {}) {
  if (invoice && isIssueLocked(invoice)) { toast(lockedInvoiceText(ctx)); return; }
  const t = (el, en) => tr(ctx.settings, el, en);
  const inv = invoice ? structuredClone(invoice) : blankInvoice(ctx, { contactId });
  const contact = contactSelect(ctx, inv.contactId, { allowNone: true, noneLabel: '— Choose a client —' });
  const number = h('input', { value: inv.number });
  const date = h('input', { type: 'date', value: inv.date });
  const due = h('input', { type: 'date', value: inv.due });
  const notes = h('textarea', { rows: 2, value: inv.notes, placeholder: 'Payment instructions, bank details, thank-you note…' });
  const rate0 = Number(inv.vatRate) || 0;
  const rates = VAT_RATES.includes(rate0) ? VAT_RATES : [...VAT_RATES, rate0];
  const vatSel = selectEl(rates.map(r => ({ value: r, label: r ? r + '%' : t('0% — χωρίς ΦΠΑ', '0% — no VAT') })), rate0);
  const inclBox = h('input', { type: 'checkbox', checked: !!inv.pricesIncludeVat, style: { width: 'auto' } });
  const totalEl = h('div', { class: 'items-total num' });
  const rowsEl = h('div');
  const rows = [];

  const recalc = () => {
    const items = [];
    for (const r of rows) {
      const qty = Number(String(r.qty.value).replace(',', '.')) || 0;
      const price = L.parseAmount(r.price.value) || 0;
      r.line.textContent = ctx.fmt(Math.round(qty * price));
      items.push({ qty, priceCents: price });
    }
    const tot = L.invoiceTotals({ items, vatRate: Number(vatSel.value), pricesIncludeVat: inclBox.checked });
    totalEl.replaceChildren(...[
      tot.rate ? h('div', { class: 'items-vat' }, `${t('Καθαρό', 'Net')} ${ctx.fmt(tot.net)} · ${t('ΦΠΑ', 'VAT')} ${tot.rate}% ${ctx.fmt(tot.vat)}`) : null,
      h('div', null, 'Total ' + ctx.fmt(tot.gross)),
    ].filter(Boolean));
  };
  vatSel.addEventListener('change', recalc);
  inclBox.addEventListener('change', recalc);
  const addRow = (it = { desc: '', qty: 1, priceCents: null }) => {
    const r = {
      desc: h('input', { value: it.desc, placeholder: 'Service or product', 'aria-label': 'Description' }),
      qty: h('input', { value: it.qty, inputmode: 'decimal', 'aria-label': 'Quantity' }),
      price: h('input', { value: L.centsToInput(it.priceCents), inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Price' }),
      line: h('div', { class: 'num', style: { textAlign: 'right', fontWeight: 600 } }),
    };
    const del = h('button', { type: 'button', class: 'btn ghost small', 'aria-label': 'Remove line' }, icon('x'));
    r.el = h('div', { class: 'item-row' }, h('div', { class: 'desc' }, r.desc), r.qty, r.price, r.line, del);
    del.addEventListener('click', () => { if (rows.length === 1) { r.desc.value = ''; r.price.value = ''; r.qty.value = 1; } else { rows.splice(rows.indexOf(r), 1); r.el.remove(); } recalc(); });
    [r.qty, r.price].forEach(i => i.addEventListener('input', recalc));
    rows.push(r);
    rowsEl.appendChild(r.el);
    recalc();
    return r;
  };
  inv.items.forEach(addRow);

  const body = h('div', { class: 'stack' },
    h('div', { class: 'grid-2' }, field('Client', contact), field('Invoice number', number)),
    h('div', { class: 'grid-2' }, field('Invoice date', date), field('Payment due', due)),
    h('div', { class: 'grid-2' }, field(t('ΦΠΑ', 'VAT'), vatSel),
      field(t('Τιμές', 'Prices'), h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '8px' } }, inclBox, t('Οι τιμές περιέχουν ήδη ΦΠΑ', 'Prices already include VAT')))),
    h('div', { class: 'items-editor' },
      h('div', { class: 'item-row item-head' }, h('div', null, 'Description'), h('div', null, 'Qty'), h('div', null, 'Price'), h('div', { style: { textAlign: 'right' } }, 'Amount'), h('div')),
      rowsEl,
      h('button', { type: 'button', class: 'btn small', onclick: () => addRow().desc.focus() }, icon('plus'), 'Add line'),
      totalEl),
    field('Notes on the invoice', notes));

  openModal({
    title: invoice ? `Edit ${inv.number}` : 'New invoice', wide: true, body,
    actions: [
      { label: 'Cancel' },
      {
        label: invoice ? 'Save' : 'Create invoice', kind: 'primary', submit: true, onClick: async () => {
          const items = [];
          for (const r of rows) {
            const desc = r.desc.value.trim();
            const priceRaw = r.price.value.trim();
            if (!desc && !priceRaw) continue;
            const price = L.parseAmount(priceRaw);
            const qty = Number(String(r.qty.value).replace(',', '.'));
            if (price === null || price < 0) { showError(body, `Please enter a valid price for “${desc || 'line'}”.`); r.price.focus(); return false; }
            if (!Number.isFinite(qty) || qty <= 0) { showError(body, `Please enter a quantity above zero for “${desc || 'line'}”.`); r.qty.focus(); return false; }
            items.push({ desc: desc || 'Item', qty, priceCents: price });
          }
          if (!contact.value || contact.value === '__new') { showError(body, 'Please choose who this invoice is for.'); contact.focus(); return false; }
          if (!items.length) { showError(body, 'Please add at least one line with a price.'); rows[0].desc.focus(); return false; }
          if (!number.value.trim()) { showError(body, 'Please enter an invoice number.'); return false; }
          if (ctx.data.invoices.some(i => i.id !== inv.id && i.number === number.value.trim())) { showError(body, 'Another invoice already uses that number.'); number.focus(); return false; }
          Object.assign(inv, { contactId: contact.value, number: number.value.trim(), date: date.value || ctx.today, due: due.value, items, notes: notes.value.trim(), vatRate: Number(vatSel.value) || 0, pricesIncludeVat: inclBox.checked });
          await db.put('invoices', inv);
          if (inv.status === 'paid') await db.put('money', L.paymentEntryFor(inv));
          toast(invoice ? 'Invoice saved' : 'Invoice created');
          await ctx.refresh();
          if (!invoice) ctx.go('#/invoices/' + inv.id);
        },
      },
    ],
  });
}

export async function setInvoiceStatus(ctx, inv, status) {
  const updated = { ...inv, status };
  if (status === 'paid') {
    updated.paidDate = ctx.today;
    await db.put('invoices', updated);
    await db.put('money', L.paymentEntryFor(updated));
    toast(`Marked paid — ${ctx.fmt(L.invoiceTotal(updated))} added to money in`);
  } else {
    updated.paidDate = '';
    await db.put('invoices', updated);
    await db.remove('money', 'pay-' + inv.id);
    toast(status === 'sent' ? 'Marked as sent' : 'Marked as draft');
  }
  await ctx.refresh();
}

export async function deleteInvoice(ctx, inv) {
  const extra = inv.status === 'paid' ? ' Its payment will also be removed from your money records.' : '';
  const official = inv.issue && ['pending', 'waiting', 'done'].includes(inv.issue.status)
    ? ' ' + tr(ctx.settings, 'Σβήνεται μόνο από το κινητό· το επίσημο παραστατικό μένει στο πρόγραμμα τιμολόγησης.', 'This only removes it from the phone; the official invoice stays in the invoicing program.')
    : '';
  if (!await confirmDialog(`Delete invoice ${inv.number}?${extra}${official} This can’t be undone.`, { title: 'Delete invoice', okLabel: 'Delete', danger: true })) return false;
  await db.remove('invoices', inv.id);
  await db.remove('money', 'pay-' + inv.id);
  toast('Invoice deleted');
  return true;
}
