import * as L from '../logic.js';
import { h, icon, emptyState, statusBadge } from '../ui.js';
import { editInvoice, setInvoiceStatus, deleteInvoice, lockedInvoiceText } from '../forms.js';
import { invoiceRow } from './today.js';
import { issueCard } from './issue.js';
import { isIssueLocked, canDeleteInvoice } from '../invoicing.js';
import { tr, t as T } from '../i18n.js';

// Net / VAT / total rows, only when the invoice has VAT.
function vatRows(ctx, inv, cellsBefore, style = {}) {
  const tot = L.invoiceTotals(inv);
  if (!tot.rate) return [];
  const t = (el, en) => tr(ctx.settings, el, en);
  return [
    h('tr', null, h('td', { colspan: cellsBefore, class: 'r', style }, t('Καθαρή αξία', 'Net')), h('td', { class: 'r num', style }, ctx.fmt(tot.net))),
    h('tr', null, h('td', { colspan: cellsBefore, class: 'r', style }, `${t('ΦΠΑ', 'VAT')} ${tot.rate}%`), h('td', { class: 'r num', style }, ctx.fmt(tot.vat))),
  ];
}

const FILTERS = () => [['all', T('Όλα', 'All')], ['unpaid', T('Απλήρωτα', 'Unpaid')], ['overdue', T('Ληξιπρόθεσμα', 'Overdue')], ['paid', T('Πληρωμένα', 'Paid')], ['draft', T('Πρόχειρα', 'Drafts')]];

export async function render(el, ctx, route) {
  if (route.parts[0] && route.parts[1] === 'print') return renderPrint(el, ctx, route.parts[0]);
  if (route.parts[0]) return renderDetail(el, ctx, route.parts[0]);

  const filter = route.params.filter || 'all';
  const withStatus = ctx.data.invoices.map(i => ({ inv: i, status: L.invoiceStatus(i, ctx.today) }));
  const match = ({ status }) => filter === 'all' || status === filter || (filter === 'unpaid' && (status === 'sent' || status === 'overdue'));
  const list = withStatus.filter(match).sort((a, b) => b.inv.date.localeCompare(a.inv.date) || b.inv.number.localeCompare(a.inv.number));
  const unpaidTotal = withStatus.filter(x => x.status === 'sent' || x.status === 'overdue').reduce((s, x) => s + L.invoiceTotal(x.inv), 0);
  const overdueTotal = withStatus.filter(x => x.status === 'overdue').reduce((s, x) => s + L.invoiceTotal(x.inv), 0);
  const year = ctx.today.slice(0, 4);
  const paidYear = withStatus.filter(x => x.status === 'paid' && (x.inv.paidDate || x.inv.date).startsWith(year)).reduce((s, x) => s + L.invoiceTotal(x.inv), 0);

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, T('Τιμολόγια', 'Invoices')), h('p', null, T('Χρέωσε τους πελάτες σου και δες ποιος σου χρωστάει ακόμα', 'Bill your clients and see who still owes you'))),
    h('button', { class: 'btn primary', onclick: () => editInvoice(ctx) }, icon('plus'), T('Νέο τιμολόγιο', 'New invoice'))));

  el.append(h('div', { class: 'kpis three', style: { marginBottom: '20px' } },
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, T('Περιμένουν πληρωμή', 'Waiting to be paid')), h('div', { class: 'value' }, ctx.fmt(unpaidTotal))),
    h('div', { class: 'card kpi' + (overdueTotal ? ' alert' : '') }, h('div', { class: 'label' }, T('Ληξιπρόθεσμα', 'Overdue')), h('div', { class: 'value' + (overdueTotal ? ' out' : '') }, ctx.fmt(overdueTotal))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, T(`Πληρώθηκαν το ${year}`, `Paid in ${year}`)), h('div', { class: 'value in' }, ctx.fmt(paidYear)))));

  el.append(h('div', { class: 'chips', style: { marginBottom: '12px' } }, ...FILTERS().map(([v, label]) => {
    const n = withStatus.filter(x => v === 'all' || x.status === v || (v === 'unpaid' && (x.status === 'sent' || x.status === 'overdue'))).length;
    return h('a', { class: 'chip' + (filter === v ? ' on' : ''), 'data-counts': '', href: '#/invoices' + (v === 'all' ? '' : '?filter=' + v), style: { textDecoration: 'none' } }, `${label} (${n})`);
  })));

  const card = h('section', { class: 'card' });
  if (!ctx.data.invoices.length) {
    card.append(emptyState('🧾', T('Κανένα τιμολόγιο ακόμα', 'No invoices yet'), T('Φτιάξε ένα τιμολόγιο, τύπωσέ το ή αποθήκευσέ το ως PDF, και σημείωσέ το πληρωμένο όταν έρθουν τα χρήματα.', 'Create an invoice, print it or save it as a PDF, and mark it paid when the money arrives.'),
      h('button', { class: 'btn primary', onclick: () => editInvoice(ctx) }, icon('plus'), T('Το πρώτο σου τιμολόγιο', 'Create your first invoice'))));
  } else if (!list.length) {
    card.append(emptyState('✓', T('Τίποτα εδώ', 'Nothing here'), T('Κανένα τιμολόγιο σε αυτό το φίλτρο.', 'No invoices match this filter.')));
  } else {
    card.append(h('ul', { class: 'list' }, list.map(x => invoiceRow(ctx, x.inv))));
  }
  el.append(card);
}

function findInvoice(el, ctx, id) {
  const inv = ctx.data.invoices.find(i => i.id === id);
  if (!inv) el.append(emptyState('🤷', T('Το τιμολόγιο δεν βρέθηκε', 'Invoice not found'), T('Ίσως έχει διαγραφεί.', 'It may have been deleted.'), h('a', { class: 'btn', href: '#/invoices' }, T('Πίσω στα τιμολόγια', 'Back to invoices'))));
  return inv;
}

function renderDetail(el, ctx, id) {
  const inv = findInvoice(el, ctx, id);
  if (!inv) return;
  const status = L.invoiceStatus(inv, ctx.today);
  const contact = ctx.data.contacts.find(c => c.id === inv.contactId);
  const total = L.invoiceTotal(inv);

  const actions = [];
  if (status === 'draft') actions.push(h('button', { class: 'btn', onclick: () => setInvoiceStatus(ctx, inv, 'sent') }, icon('send'), T('Στάλθηκε', 'Mark as sent')));
  if (status !== 'paid') actions.push(h('button', { class: 'btn primary', onclick: () => setInvoiceStatus(ctx, inv, 'paid') }, icon('check'), T('Πληρώθηκε', 'Mark as paid')));
  else actions.push(h('button', { class: 'btn', onclick: () => setInvoiceStatus(ctx, inv, 'sent') }, T('Δεν πληρώθηκε', 'Mark as unpaid')));
  const locked = isIssueLocked(inv);
  actions.push(
    h('a', { class: 'btn', href: `#/invoices/${inv.id}/print` }, icon('print'), T('Εκτύπωση / PDF', 'Print / PDF')),
    locked ? null : h('button', { class: 'btn', onclick: () => editInvoice(ctx, inv) }, icon('edit'), T('Αλλαγή', 'Edit')),
    canDeleteInvoice(inv) ? h('button', { class: 'btn danger', onclick: async () => { if (await deleteInvoice(ctx, inv)) { await ctx.refresh(); ctx.go('#/invoices'); } } }, icon('trash'), T('Διαγραφή', 'Delete')) : null);

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('a', { href: '#/invoices', class: 'muted', style: { textDecoration: 'none', fontSize: '14px' } }, '← ' + T('Τιμολόγια', 'Invoices')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '8px', flexWrap: 'wrap' } }, h('h1', null, inv.number), statusBadge(status)),
      h('p', null, contact ? h('a', { href: '#/contacts/' + contact.id }, contact.name) : T('(διαγραμμένη επαφή)', '(deleted contact)'), ' · ', ctx.fmt(total))),
    h('div', { class: 'actions' }, actions)));

  const info = h('div', { class: 'card card-pad' }, h('dl', { class: 'info-list' },
    h('div', null, h('dt', null, T('Ημερομηνία', 'Invoice date')), h('dd', null, L.formatDate(inv.date))),
    h('div', null, h('dt', null, T('Λήξη πληρωμής', 'Payment due')), h('dd', { class: status === 'overdue' ? 'out' : '' }, inv.due ? L.formatDate(inv.due) : '—')),
    status === 'paid' ? h('div', null, h('dt', null, T('Πληρώθηκε στις', 'Paid on')), h('dd', { class: 'in' }, L.formatDate(inv.paidDate))) : null,
    h('div', null, h('dt', null, T('Σύνολο', 'Total')), h('dd', { class: 'num', style: { fontSize: '22px', fontWeight: 700 } }, ctx.fmt(total))),
    inv.vatRate ? h('div', null, h('dt', null, tr(ctx.settings, 'ΦΠΑ', 'VAT')), h('dd', null, `${inv.vatRate}% · ${inv.pricesIncludeVat ? tr(ctx.settings, 'οι τιμές το περιέχουν', 'included in prices') : tr(ctx.settings, 'πάνω στις τιμές', 'added to prices')}`)) : null,
    inv.notes ? h('div', null, h('dt', null, T('Σημειώσεις', 'Notes')), h('dd', null, inv.notes)) : null));

  const items = h('section', { class: 'card card-pad' }, h('table', { class: 'table' },
    h('thead', null, h('tr', null, h('th', null, T('Περιγραφή', 'Description')), h('th', { class: 'r' }, T('Ποσ.', 'Qty')), h('th', { class: 'r' }, T('Τιμή', 'Price')), h('th', { class: 'r' }, T('Ποσό', 'Amount')))),
    h('tbody', null, inv.items.map(it => h('tr', null, h('td', null, it.desc), h('td', { class: 'r num', 'data-counts': '' }, it.qty), h('td', { class: 'r num' }, ctx.fmt(it.priceCents)), h('td', { class: 'r num' }, ctx.fmt(Math.round(it.qty * it.priceCents)))))),
    h('tfoot', null, ...vatRows(ctx, inv, 3, { borderBottom: 0, color: 'var(--ink-2)' }),
      h('tr', null, h('td', { colspan: 3, class: 'r', style: { fontWeight: 700, borderBottom: 0 } }, T('Σύνολο', 'Total')), h('td', { class: 'r num', style: { fontWeight: 700, borderBottom: 0 } }, ctx.fmt(total))))));

  el.append(h('div', { class: 'detail-grid' }, h('div', null, info, issueCard(ctx, inv)), items));
  if (isIssueLocked(inv)) el.append(h('p', { class: 'muted', style: { fontSize: '13px', marginTop: '14px' } }, lockedInvoiceText(ctx)));
}

function renderPrint(el, ctx, id) {
  const inv = findInvoice(el, ctx, id);
  if (!inv) return;
  const s = ctx.settings;
  const c = ctx.data.contacts.find(x => x.id === inv.contactId);
  const status = L.invoiceStatus(inv, ctx.today);
  const total = L.invoiceTotal(inv);

  el.append(h('div', { class: 'print-bar' },
    h('a', { class: 'btn', href: '#/invoices/' + inv.id }, icon('back'), T('Πίσω', 'Back')),
    h('div', { class: 'actions' },
      !s.businessName ? h('a', { class: 'btn ghost', href: '#/settings' }, T('Συμπλήρωσε τα στοιχεία της επιχείρησης', 'Add your business details')) : null,
      h('button', { class: 'btn primary', onclick: () => window.print() }, icon('print'), T('Εκτύπωση ή αποθήκευση ως PDF', 'Print or save as PDF')))));

  const t = (el, en) => tr(s, el, en);
  const issued = inv.issue && inv.issue.status === 'done' ? (inv.issue.result || {}) : null;
  const fromLines = [s.address, s.phone, s.email, s.taxId ? t('ΑΦΜ: ', 'Tax ID: ') + s.taxId : ''].filter(Boolean).join('\n');
  const toLines = c ? [c.company, c.address, c.email, c.phone, c.taxId ? t('ΑΦΜ: ', 'Tax ID: ') + c.taxId : '', c.taxOffice ? t('ΔΟΥ: ', 'Tax office: ') + c.taxOffice : ''].filter(Boolean).join('\n') : '';

  el.append(h('article', { class: 'invoice-paper' },
    h('div', { class: 'inv-top' },
      h('div', null,
        L.safeImage(s.logo) ? h('img', { class: 'inv-logo', src: L.safeImage(s.logo), alt: '' }) : null,
        h('div', { style: { fontWeight: 700, fontSize: '18px' } }, s.businessName || t('Η επωνυμία σου', 'Your business name')),
        h('div', { class: 'from' }, fromLines)),
      h('div', { class: 'meta' },
        h('h1', null, t('Τιμολόγιο', 'Invoice')),
        h('div', null, t('Αριθμός: ', 'Number: '), h('strong', null, inv.number)),
        h('div', null, t('Ημερομηνία: ', 'Date: '), h('strong', null, L.formatDate(inv.date))),
        inv.due ? h('div', null, t('Λήξη: ', 'Due: '), h('strong', null, L.formatDate(inv.due))) : null,
        issued && issued.mark ? h('div', null, t('ΜΑΡΚ: ', 'myDATA mark: '), h('strong', null, issued.mark)) : null,
        status === 'paid' ? h('div', { class: 'paid-stamp' }, t('ΕΞΟΦΛΗΘΗΚΕ', 'PAID')) : null,
        issued && issued.test ? h('div', { class: 'paid-stamp test-stamp' }, t('ΔΟΚΙΜΗ', 'TEST')) : null)),
    h('div', { class: 'bill-to' }, h('div', { class: 'label' }, t('Προς', 'Bill to')), h('div', { style: { fontWeight: 700, fontSize: '16px', marginTop: '4px' } }, c ? c.name : ''), toLines),
    h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, t('Περιγραφή', 'Description')), h('th', { class: 'r' }, t('Ποσ.', 'Qty')), h('th', { class: 'r' }, t('Τιμή', 'Price')), h('th', { class: 'r' }, t('Ποσό', 'Amount')))),
      h('tbody', null, inv.items.map(it => h('tr', null, h('td', null, it.desc), h('td', { class: 'r num' }, it.qty), h('td', { class: 'r num' }, ctx.fmt(it.priceCents)), h('td', { class: 'r num' }, ctx.fmt(Math.round(it.qty * it.priceCents)))))),
      h('tfoot', null, ...vatRows(ctx, inv, 3, { borderBottom: 0, color: '#4a524e' }))),
    h('div', { class: 'grand' }, h('div', null, h('span', null, t('Σύνολο', 'Total')), h('span', { class: 'num' }, ctx.fmt(total)))),
    inv.notes ? h('div', { class: 'notes' }, inv.notes) : null));
}
