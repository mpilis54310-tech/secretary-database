import * as L from '../logic.js';
import { h, icon, emptyState, statusBadge } from '../ui.js';
import { editInvoice, setInvoiceStatus, deleteInvoice, lockedInvoiceText } from '../forms.js';
import { invoiceRow } from './today.js';
import { issueCard } from './issue.js';
import { isIssueLocked } from '../invoicing.js';
import { tr } from '../i18n.js';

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

const FILTERS = [['all', 'All'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['draft', 'Drafts']];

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
    h('div', null, h('h1', null, 'Invoices'), h('p', null, 'Bill your clients and see who still owes you')),
    h('button', { class: 'btn primary', onclick: () => editInvoice(ctx) }, icon('plus'), 'New invoice')));

  el.append(h('div', { class: 'kpis three', style: { marginBottom: '20px' } },
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, 'Waiting to be paid'), h('div', { class: 'value' }, ctx.fmt(unpaidTotal))),
    h('div', { class: 'card kpi' + (overdueTotal ? ' alert' : '') }, h('div', { class: 'label' }, 'Overdue'), h('div', { class: 'value' + (overdueTotal ? ' out' : '') }, ctx.fmt(overdueTotal))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, `Paid in ${year}`), h('div', { class: 'value in' }, ctx.fmt(paidYear)))));

  el.append(h('div', { class: 'chips', style: { marginBottom: '12px' } }, ...FILTERS.map(([v, label]) => {
    const n = withStatus.filter(x => v === 'all' || x.status === v || (v === 'unpaid' && (x.status === 'sent' || x.status === 'overdue'))).length;
    return h('a', { class: 'chip' + (filter === v ? ' on' : ''), href: '#/invoices' + (v === 'all' ? '' : '?filter=' + v), style: { textDecoration: 'none' } }, `${label} (${n})`);
  })));

  const card = h('section', { class: 'card' });
  if (!ctx.data.invoices.length) {
    card.append(emptyState('🧾', 'No invoices yet', 'Create an invoice, print it or save it as a PDF, and mark it paid when the money arrives.',
      h('button', { class: 'btn primary', onclick: () => editInvoice(ctx) }, icon('plus'), 'Create your first invoice')));
  } else if (!list.length) {
    card.append(emptyState('✓', 'Nothing here', 'No invoices match this filter.'));
  } else {
    card.append(h('ul', { class: 'list' }, list.map(x => invoiceRow(ctx, x.inv))));
  }
  el.append(card);
}

function findInvoice(el, ctx, id) {
  const inv = ctx.data.invoices.find(i => i.id === id);
  if (!inv) el.append(emptyState('🤷', 'Invoice not found', 'It may have been deleted.', h('a', { class: 'btn', href: '#/invoices' }, 'Back to invoices')));
  return inv;
}

function renderDetail(el, ctx, id) {
  const inv = findInvoice(el, ctx, id);
  if (!inv) return;
  const status = L.invoiceStatus(inv, ctx.today);
  const contact = ctx.data.contacts.find(c => c.id === inv.contactId);
  const total = L.invoiceTotal(inv);

  const actions = [];
  if (status === 'draft') actions.push(h('button', { class: 'btn', onclick: () => setInvoiceStatus(ctx, inv, 'sent') }, icon('send'), 'Mark as sent'));
  if (status !== 'paid') actions.push(h('button', { class: 'btn primary', onclick: () => setInvoiceStatus(ctx, inv, 'paid') }, icon('check'), 'Mark as paid'));
  else actions.push(h('button', { class: 'btn', onclick: () => setInvoiceStatus(ctx, inv, 'sent') }, 'Mark as unpaid'));
  const locked = isIssueLocked(inv);
  actions.push(
    h('a', { class: 'btn', href: `#/invoices/${inv.id}/print` }, icon('print'), 'Print / PDF'),
    locked ? null : h('button', { class: 'btn', onclick: () => editInvoice(ctx, inv) }, icon('edit'), 'Edit'),
    h('button', { class: 'btn danger', onclick: async () => { if (await deleteInvoice(ctx, inv)) { await ctx.refresh(); ctx.go('#/invoices'); } } }, icon('trash'), 'Delete'));

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('a', { href: '#/invoices', class: 'muted', style: { textDecoration: 'none', fontSize: '14px' } }, '← Invoices'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '8px', flexWrap: 'wrap' } }, h('h1', null, inv.number), statusBadge(status)),
      h('p', null, contact ? h('a', { href: '#/contacts/' + contact.id }, contact.name) : '(deleted contact)', ' · ', ctx.fmt(total))),
    h('div', { class: 'actions' }, actions)));

  const info = h('div', { class: 'card card-pad' }, h('dl', { class: 'info-list' },
    h('div', null, h('dt', null, 'Invoice date'), h('dd', null, L.formatDate(inv.date))),
    h('div', null, h('dt', null, 'Payment due'), h('dd', { class: status === 'overdue' ? 'out' : '' }, inv.due ? L.formatDate(inv.due) : '—')),
    status === 'paid' ? h('div', null, h('dt', null, 'Paid on'), h('dd', { class: 'in' }, L.formatDate(inv.paidDate))) : null,
    h('div', null, h('dt', null, 'Total'), h('dd', { class: 'num', style: { fontSize: '22px', fontWeight: 700 } }, ctx.fmt(total))),
    inv.vatRate ? h('div', null, h('dt', null, tr(ctx.settings, 'ΦΠΑ', 'VAT')), h('dd', null, `${inv.vatRate}% · ${inv.pricesIncludeVat ? tr(ctx.settings, 'οι τιμές το περιέχουν', 'included in prices') : tr(ctx.settings, 'πάνω στις τιμές', 'added to prices')}`)) : null,
    inv.notes ? h('div', null, h('dt', null, 'Notes'), h('dd', null, inv.notes)) : null));

  const items = h('section', { class: 'card card-pad' }, h('table', { class: 'table' },
    h('thead', null, h('tr', null, h('th', null, 'Description'), h('th', { class: 'r' }, 'Qty'), h('th', { class: 'r' }, 'Price'), h('th', { class: 'r' }, 'Amount'))),
    h('tbody', null, inv.items.map(it => h('tr', null, h('td', null, it.desc), h('td', { class: 'r num' }, it.qty), h('td', { class: 'r num' }, ctx.fmt(it.priceCents)), h('td', { class: 'r num' }, ctx.fmt(Math.round(it.qty * it.priceCents)))))),
    h('tfoot', null, ...vatRows(ctx, inv, 3, { borderBottom: 0, color: 'var(--ink-2)' }),
      h('tr', null, h('td', { colspan: 3, class: 'r', style: { fontWeight: 700, borderBottom: 0 } }, 'Total'), h('td', { class: 'r num', style: { fontWeight: 700, borderBottom: 0 } }, ctx.fmt(total))))));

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
    h('a', { class: 'btn', href: '#/invoices/' + inv.id }, icon('back'), 'Back'),
    h('div', { class: 'actions' },
      !s.businessName ? h('a', { class: 'btn ghost', href: '#/settings' }, 'Add your business details') : null,
      h('button', { class: 'btn primary', onclick: () => window.print() }, icon('print'), 'Print or save as PDF'))));

  const t = (el, en) => tr(s, el, en);
  const issued = inv.issue && inv.issue.status === 'done' ? (inv.issue.result || {}) : null;
  const fromLines = [s.address, s.phone, s.email, s.taxId ? t('ΑΦΜ: ', 'Tax ID: ') + s.taxId : ''].filter(Boolean).join('\n');
  const toLines = c ? [c.company, c.address, c.email, c.phone, c.taxId ? t('ΑΦΜ: ', 'Tax ID: ') + c.taxId : '', c.taxOffice ? t('ΔΟΥ: ', 'Tax office: ') + c.taxOffice : ''].filter(Boolean).join('\n') : '';

  el.append(h('article', { class: 'invoice-paper' },
    h('div', { class: 'inv-top' },
      h('div', null,
        s.logo ? h('img', { class: 'inv-logo', src: s.logo, alt: '' }) : null,
        h('div', { style: { fontWeight: 700, fontSize: '18px' } }, s.businessName || 'Your business name'),
        h('div', { class: 'from' }, fromLines)),
      h('div', { class: 'meta' },
        h('h1', null, 'Invoice'),
        h('div', null, 'Number: ', h('strong', null, inv.number)),
        h('div', null, 'Date: ', h('strong', null, L.formatDate(inv.date))),
        inv.due ? h('div', null, 'Due: ', h('strong', null, L.formatDate(inv.due))) : null,
        issued && issued.mark ? h('div', null, t('ΜΑΡΚ: ', 'myDATA mark: '), h('strong', null, issued.mark)) : null,
        status === 'paid' ? h('div', { class: 'paid-stamp' }, 'PAID') : null,
        issued && issued.test ? h('div', { class: 'paid-stamp test-stamp' }, t('ΔΟΚΙΜΗ', 'TEST')) : null)),
    h('div', { class: 'bill-to' }, h('div', { class: 'label' }, 'Bill to'), h('div', { style: { fontWeight: 700, fontSize: '16px', marginTop: '4px' } }, c ? c.name : ''), toLines),
    h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Description'), h('th', { class: 'r' }, 'Qty'), h('th', { class: 'r' }, 'Price'), h('th', { class: 'r' }, 'Amount'))),
      h('tbody', null, inv.items.map(it => h('tr', null, h('td', null, it.desc), h('td', { class: 'r num' }, it.qty), h('td', { class: 'r num' }, ctx.fmt(it.priceCents)), h('td', { class: 'r num' }, ctx.fmt(Math.round(it.qty * it.priceCents)))))),
      h('tfoot', null, ...vatRows(ctx, inv, 3, { borderBottom: 0, color: '#4a524e' }))),
    h('div', { class: 'grand' }, h('div', null, h('span', null, 'Total'), h('span', { class: 'num' }, ctx.fmt(total)))),
    inv.notes ? h('div', { class: 'notes' }, inv.notes) : null));
}
