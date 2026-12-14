import * as L from '../logic.js';
import { h, icon, emptyState } from '../ui.js';
import { editContact, deleteContact, editMoney, editInvoice, editReminder } from '../forms.js';
import { invoiceRow, moneyRow, reminderRow } from './today.js';
import { tr } from '../i18n.js';

const TYPE_LABEL = { client: 'Client', supplier: 'Supplier', other: 'Other' };

export async function render(el, ctx, route) {
  if (route.parts[0]) return renderDetail(el, ctx, route.parts[0]);
  const filter = route.params.type || 'all';
  const { contacts, invoices } = ctx.data;

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, 'Contacts'), h('p', null, `${contacts.length} ${contacts.length === 1 ? 'person' : 'people'} in your address book`)),
    h('button', { class: 'btn primary', onclick: () => editContact(ctx, null, { type: filter === 'all' ? 'client' : filter }) }, icon('plus'), 'New contact')));

  const filterInput = h('input', { type: 'search', placeholder: 'Filter by name, company, phone…', value: route.params.q || '', style: { maxWidth: '320px' } });
  const chips = h('div', { class: 'chips' }, ...['all', 'client', 'supplier', 'other'].map(t =>
    h('a', { class: 'chip' + (filter === t ? ' on' : ''), href: '#/contacts' + (t === 'all' ? '' : '?type=' + t), style: { textDecoration: 'none' } }, t === 'all' ? 'Everyone' : TYPE_LABEL[t] + 's')));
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
      card.replaceChildren(emptyState('👋', 'No contacts yet', 'Add the people you work with — clients, suppliers, partners.',
        h('button', { class: 'btn primary', onclick: () => editContact(ctx) }, icon('plus'), 'Add a contact')));
      return;
    }
    if (!list.length) { card.replaceChildren(emptyState('🔍', 'No matches', 'Try a different filter.')); return; }
    card.replaceChildren(h('ul', { class: 'list' }, list.map(c => h('a', { class: 'row', href: '#/contacts/' + c.id },
      h('span', { class: 'avatar' }, L.initials(c.name)),
      h('div', { class: 'main' }, h('div', { class: 'title' }, c.name), h('div', { class: 'sub' }, [c.company, c.phone || c.email].filter(Boolean).join(' · ') || '—')),
      h('div', { class: 'end' }, owedBy[c.id] ? h('div', { class: 'amount', title: 'Owes you' }, ctx.fmt(owedBy[c.id])) : null, h('span', { class: 'badge ' + c.type }, TYPE_LABEL[c.type] || c.type))))));
  };
  filterInput.addEventListener('input', draw);
  draw();
  el.append(card);
}

function renderDetail(el, ctx, id) {
  const c = ctx.data.contacts.find(x => x.id === id);
  if (!c) {
    el.append(emptyState('🤷', 'Contact not found', 'It may have been deleted.', h('a', { class: 'btn', href: '#/contacts' }, 'Back to contacts')));
    return;
  }
  const invs = ctx.data.invoices.filter(i => i.contactId === id).sort((a, b) => b.date.localeCompare(a.date));
  const money = ctx.data.money.filter(m => m.contactId === id).sort((a, b) => b.date.localeCompare(a.date));
  const rems = ctx.data.reminders.filter(r => r.contactId === id && !r.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const totalIn = money.filter(m => m.type === 'in').reduce((s, m) => s + m.amountCents, 0);
  const totalOut = money.filter(m => m.type === 'out').reduce((s, m) => s + m.amountCents, 0);
  const owed = invs.filter(i => ['sent', 'overdue'].includes(L.invoiceStatus(i, ctx.today))).reduce((s, i) => s + L.invoiceTotal(i), 0);

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('a', { href: '#/contacts', class: 'muted', style: { textDecoration: 'none', fontSize: '14px' } }, '← Contacts'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', marginTop: '8px' } },
        h('span', { class: 'avatar lg' }, L.initials(c.name)),
        h('div', null, h('h1', null, c.name), h('p', { style: { margin: 0 } }, [c.company, TYPE_LABEL[c.type]].filter(Boolean).join(' · '))))),
    h('div', { class: 'actions' },
      c.phone ? h('a', { class: 'btn', href: 'tel:' + c.phone }, icon('phone'), 'Call') : null,
      c.email ? h('a', { class: 'btn', href: 'mailto:' + c.email }, icon('mail'), 'Email') : null,
      h('button', { class: 'btn', onclick: () => editContact(ctx, c) }, icon('edit'), 'Edit'),
      h('button', { class: 'btn danger', onclick: async () => { if (await deleteContact(ctx, c)) { await ctx.refresh(); ctx.go('#/contacts'); } } }, icon('trash'), 'Delete'))));

  const info = h('div', { class: 'card card-pad' }, h('dl', { class: 'info-list' },
    ...[['Phone', c.phone], ['Email', c.email], ['Address', c.address], [tr(ctx.settings, 'ΑΦΜ', 'Tax ID (ΑΦΜ)'), c.taxId], [tr(ctx.settings, 'ΔΟΥ', 'Tax office (ΔΟΥ)'), c.taxOffice], ['Notes', c.notes]].filter(([, v]) => v).flatMap(([k, v]) => [h('div', null, h('dt', null, k), h('dd', null, v))]),
    h('div', null, h('dt', null, 'Money in from them'), h('dd', { class: 'in num' }, ctx.fmt(totalIn))),
    totalOut ? h('div', null, h('dt', null, 'Money out to them'), h('dd', { class: 'out num' }, ctx.fmt(totalOut))) : null,
    h('div', null, h('dt', null, 'They owe you'), h('dd', { class: 'num' }, ctx.fmt(owed)))));

  const section = (title, items, addLabel, onAdd, empty) => h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, title), h('button', { class: 'btn small', onclick: onAdd }, icon('plus'), addLabel)),
    items.length ? h('ul', { class: 'list' }, items) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, empty));

  el.append(h('div', { class: 'detail-grid' }, info, h('div', { class: 'stack', style: { gap: '20px' } },
    section('Reminders', rems.map(r => reminderRow(ctx, r)), 'Reminder', () => editReminder(ctx, null, { contactId: id }), 'No open reminders.'),
    section('Invoices', invs.map(i => invoiceRow(ctx, i)), 'Invoice', () => editInvoice(ctx, null, { contactId: id }), 'No invoices yet.'),
    section('Money', money.slice(0, 20).map(m => moneyRow(ctx, m)), 'Entry', () => editMoney(ctx, null, { type: c.type === 'supplier' ? 'out' : 'in', contactId: id }), 'No payments recorded.'))));
}
