import * as L from '../logic.js';
import { h, icon, emptyState } from '../ui.js';
import { editContact, deleteContact, editMoney, editInvoice, editReminder } from '../forms.js';
import { invoiceRow, moneyRow, reminderRow } from './today.js';
import { tr, t, plural } from '../i18n.js';

export const typeLabel = (type) => ({ client: t('Πελάτης', 'Client'), supplier: t('Προμηθευτής', 'Supplier'), other: t('Άλλο', 'Other') })[type] || type;
const typePlural = (type) => ({ client: t('Πελάτες', 'Clients'), supplier: t('Προμηθευτές', 'Suppliers'), other: t('Άλλοι', 'Others') })[type];

export async function render(el, ctx, route) {
  if (route.parts[0]) return renderDetail(el, ctx, route.parts[0]);
  const filter = route.params.type || 'all';
  const { contacts, invoices } = ctx.data;

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, t('Επαφές', 'Contacts')), h('p', { 'data-counts': '' }, `${contacts.length} ${plural(contacts.length, 'επαφή', 'επαφές', 'person', 'people')} ${t('στο βιβλίο σου', 'in your address book')}`)),
    h('button', { class: 'btn primary', onclick: () => editContact(ctx, null, { type: filter === 'all' ? 'client' : filter }) }, icon('plus'), t('Νέα επαφή', 'New contact'))));

  const filterInput = h('input', { type: 'search', placeholder: t('Φίλτρο με όνομα, εταιρεία, τηλέφωνο…', 'Filter by name, company, phone…'), value: route.params.q || '', style: { maxWidth: '320px' } });
  const chips = h('div', { class: 'chips' }, ...['all', 'client', 'supplier', 'other'].map(k =>
    h('a', { class: 'chip' + (filter === k ? ' on' : ''), href: '#/contacts' + (k === 'all' ? '' : '?type=' + k), style: { textDecoration: 'none' } }, k === 'all' ? t('Όλοι', 'Everyone') : typePlural(k))));
  el.append(h('div', { class: 'actions', style: { marginBottom: '14px', justifyContent: 'space-between' } }, chips, filterInput));

  const owedBy = {};
  for (const i of invoices) {
    const s = L.invoiceStatus(i, ctx.today);
    if (s === 'sent' || s === 'overdue') owedBy[i.contactId] = (owedBy[i.contactId] || 0) + L.invoiceTotal(i);
  }

  const card = h('div', { class: 'card' });
  const draw = () => {
    const text = filterInput.value.trim().toLowerCase();
    const list = contacts.filter(c => (filter === 'all' || c.type === filter) &&
      (!text || [c.name, c.company, c.phone, c.email].some(f => f && f.toLowerCase().includes(text))));
    if (!contacts.length) {
      card.replaceChildren(emptyState('👋', t('Καμία επαφή ακόμα', 'No contacts yet'), t('Πρόσθεσε τους ανθρώπους με τους οποίους δουλεύεις — πελάτες, προμηθευτές, συνεργάτες.', 'Add the people you work with — clients, suppliers, partners.'),
        h('button', { class: 'btn primary', onclick: () => editContact(ctx) }, icon('plus'), t('Νέα επαφή', 'Add a contact'))));
      return;
    }
    if (!list.length) { card.replaceChildren(emptyState('🔍', t('Δεν βρέθηκε τίποτα', 'No matches'), t('Δοκίμασε άλλο φίλτρο.', 'Try a different filter.'))); return; }
    card.replaceChildren(h('ul', { class: 'list' }, list.map(c => h('a', { class: 'row', href: '#/contacts/' + c.id },
      h('span', { class: 'avatar' }, L.initials(c.name)),
      h('div', { class: 'main' }, h('div', { class: 'title' }, c.name), h('div', { class: 'sub' }, [c.company, c.phone || c.email].filter(Boolean).join(' · ') || '—')),
      h('div', { class: 'end' }, owedBy[c.id] ? h('div', { class: 'amount', title: t('Σου χρωστάει', 'Owes you') }, ctx.fmt(owedBy[c.id])) : null, h('span', { class: 'badge ' + c.type }, typeLabel(c.type)))))));
  };
  filterInput.addEventListener('input', draw);
  draw();
  el.append(card);
}

function renderDetail(el, ctx, id) {
  const c = ctx.data.contacts.find(x => x.id === id);
  if (!c) {
    el.append(emptyState('🤷', t('Η επαφή δεν βρέθηκε', 'Contact not found'), t('Ίσως έχει διαγραφεί.', 'It may have been deleted.'), h('a', { class: 'btn', href: '#/contacts' }, t('Πίσω στις επαφές', 'Back to contacts'))));
    return;
  }
  const invs = ctx.data.invoices.filter(i => i.contactId === id).sort((a, b) => b.date.localeCompare(a.date));
  const money = ctx.data.money.filter(m => m.contactId === id).sort((a, b) => b.date.localeCompare(a.date));
  const rems = ctx.data.reminders.filter(r => r.contactId === id && !r.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const totalIn = money.filter(m => m.type === 'in').reduce((s, m) => s + m.amountCents, 0);
  const totalOut = money.filter(m => m.type === 'out').reduce((s, m) => s + m.amountCents, 0);
  const owed = invs.filter(i => ['sent', 'overdue'].includes(L.invoiceStatus(i, ctx.today))).reduce((s, i) => s + L.invoiceTotal(i), 0);

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('a', { href: '#/contacts', class: 'muted', style: { textDecoration: 'none', fontSize: '14px' } }, '← ' + t('Επαφές', 'Contacts')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', marginTop: '8px' } },
        h('span', { class: 'avatar lg' }, L.initials(c.name)),
        h('div', null, h('h1', null, c.name), h('p', { style: { margin: 0 } }, [c.company, typeLabel(c.type)].filter(Boolean).join(' · '))))),
    h('div', { class: 'actions' },
      c.phone ? h('a', { class: 'btn', href: 'tel:' + c.phone }, icon('phone'), t('Κλήση', 'Call')) : null,
      c.email ? h('a', { class: 'btn', href: 'mailto:' + c.email }, icon('mail'), 'Email') : null,
      h('button', { class: 'btn', onclick: () => editContact(ctx, c) }, icon('edit'), t('Αλλαγή', 'Edit')),
      h('button', { class: 'btn danger', onclick: async () => { if (await deleteContact(ctx, c)) { await ctx.refresh(); ctx.go('#/contacts'); } } }, icon('trash'), t('Διαγραφή', 'Delete')))));

  const info = h('div', { class: 'card card-pad' }, h('dl', { class: 'info-list' },
    ...[[t('Τηλέφωνο', 'Phone'), c.phone], ['Email', c.email], [t('Διεύθυνση', 'Address'), c.address], [tr(ctx.settings, 'ΑΦΜ', 'Tax ID (ΑΦΜ)'), c.taxId], [tr(ctx.settings, 'ΔΟΥ', 'Tax office (ΔΟΥ)'), c.taxOffice], [t('Σημειώσεις', 'Notes'), c.notes]].filter(([, v]) => v).flatMap(([k, v]) => [h('div', null, h('dt', null, k), h('dd', null, v))]),
    h('div', null, h('dt', null, t('Έσοδα από αυτόν', 'Money in from them')), h('dd', { class: 'in num' }, ctx.fmt(totalIn))),
    totalOut ? h('div', null, h('dt', null, t('Έξοδα προς αυτόν', 'Money out to them')), h('dd', { class: 'out num' }, ctx.fmt(totalOut))) : null,
    h('div', null, h('dt', null, t('Σου χρωστάει', 'They owe you')), h('dd', { class: 'num' }, ctx.fmt(owed)))));

  const section = (title, items, addLabel, onAdd, empty) => h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, title), h('button', { class: 'btn small', onclick: onAdd }, icon('plus'), addLabel)),
    items.length ? h('ul', { class: 'list' }, items) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, empty));

  el.append(h('div', { class: 'detail-grid' }, info, h('div', { class: 'stack', style: { gap: '20px' } },
    section(t('Υπενθυμίσεις', 'Reminders'), rems.map(r => reminderRow(ctx, r)), t('Υπενθύμιση', 'Reminder'), () => editReminder(ctx, null, { contactId: id }), t('Καμία ανοιχτή υπενθύμιση.', 'No open reminders.')),
    section(t('Τιμολόγια', 'Invoices'), invs.map(i => invoiceRow(ctx, i)), t('Τιμολόγιο', 'Invoice'), () => editInvoice(ctx, null, { contactId: id }), t('Κανένα τιμολόγιο ακόμα.', 'No invoices yet.')),
    section(t('Χρήματα', 'Money'), money.slice(0, 20).map(m => moneyRow(ctx, m)), t('Κίνηση', 'Entry'), () => editMoney(ctx, null, { type: c.type === 'supplier' ? 'out' : 'in', contactId: id }), t('Καμία πληρωμή ακόμα.', 'No payments recorded.')))));
}
