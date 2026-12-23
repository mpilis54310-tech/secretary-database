import * as L from '../logic.js';
import { h, icon, emptyState, selectEl } from '../ui.js';
import { editMoney } from '../forms.js';
import { moneyRow } from './today.js';
import { t } from '../i18n.js';

function nextMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m += 1; if (m === 13) { m = 1; y += 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export async function render(el, ctx, route) {
  const month = /^\d{4}-\d{2}$/.test(route.params.month || '') ? route.params.month : ctx.today.slice(0, 7);
  const type = route.params.type || 'all';
  const category = route.params.category || '';
  const link = (p) => '#/money?' + new URLSearchParams({ month, type, ...(category ? { category } : {}), ...p }).toString();

  const monthEntries = ctx.data.money.filter(m => m.date && m.date.slice(0, 7) === month);
  const sum = L.monthSummary(monthEntries, month);

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, t('Χρήματα', 'Money')), h('p', null, t('Ό,τι μπήκε και ό,τι βγήκε', 'Everything that came in and went out'))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn in-btn', onclick: () => editMoney(ctx, null, { type: 'in' }) }, icon('arrowIn'), t('Έσοδο', 'Money in')),
      h('button', { class: 'btn out-btn', onclick: () => editMoney(ctx, null, { type: 'out' }) }, icon('arrowOut'), t('Έξοδο', 'Money out')))));

  el.append(h('div', { class: 'actions', style: { justifyContent: 'space-between', marginBottom: '14px' } },
    h('div', { class: 'month-nav' },
      h('a', { class: 'btn small', href: link({ month: L.prevMonth(month) }), 'aria-label': t('Προηγούμενος μήνας', 'Previous month') }, icon('left')),
      h('strong', null, L.monthLabel(month)),
      h('a', { class: 'btn small', href: link({ month: nextMonth(month) }), 'aria-label': t('Επόμενος μήνας', 'Next month') }, icon('right')),
      month !== ctx.today.slice(0, 7) ? h('a', { class: 'btn small ghost', href: link({ month: ctx.today.slice(0, 7) }) }, t('Αυτός ο μήνας', 'This month')) : null)));

  el.append(h('div', { class: 'kpis three' },
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Έσοδα', 'Money in')), h('div', { class: 'value in' }, ctx.fmt(sum.income))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Έξοδα', 'Money out')), h('div', { class: 'value out' }, ctx.fmt(sum.expense))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Κέρδος', 'Profit')), h('div', { class: 'value' + (sum.profit < 0 ? ' out' : '') }, ctx.fmt(sum.profit)))));

  // Category breakdown for the month
  const byCat = {};
  for (const m of monthEntries) {
    const k = m.type + '|' + (m.category || 'Uncategorised');
    byCat[k] = (byCat[k] || 0) + m.amountCents;
  }
  const outCats = Object.entries(byCat).filter(([k]) => k.startsWith('out|')).sort((a, b) => b[1] - a[1]);
  const maxOut = outCats.length ? outCats[0][1] : 0;

  const filters = h('div', { class: 'actions', style: { margin: '20px 0 12px', justifyContent: 'space-between' } },
    h('div', { class: 'chips' }, ...[['all', t('Όλα', 'All')], ['in', t('Έσοδα', 'Money in')], ['out', t('Έξοδα', 'Money out')]].map(([v, label]) =>
      h('a', { class: 'chip' + (type === v ? ' on' : ''), href: link({ type: v }), style: { textDecoration: 'none' } }, label))),
    (() => {
      const cats = [...new Set(monthEntries.map(m => m.category).filter(Boolean))].sort();
      if (category && !cats.includes(category)) cats.push(category);
      const sel = selectEl([{ value: '', label: t('Όλες οι κατηγορίες', 'All categories') }, ...cats], category, { style: { maxWidth: '220px' }, 'aria-label': t('Κατηγορία', 'Category') });
      sel.addEventListener('change', () => {
        const p = new URLSearchParams({ month, type });
        if (sel.value) p.set('category', sel.value);
        ctx.go('#/money?' + p.toString());
      });
      return sel;
    })());
  el.append(filters);

  const list = monthEntries
    .filter(m => type === 'all' || m.type === type)
    .filter(m => !category || m.category === category)
    .sort((a, b) => b.date.localeCompare(a.date));

  const listCard = h('section', { class: 'card' });
  if (!list.length) {
    listCard.append(emptyState('💸', monthEntries.length ? t('Δεν βρέθηκε τίποτα', 'Nothing matches') : t('Τίποτα αυτόν τον μήνα', 'Nothing recorded this month'),
      monthEntries.length ? t('Δοκίμασε άλλο φίλτρο.', 'Try another filter.') : t('Πέρασε έσοδα και έξοδα για να βλέπεις πού πάνε τα χρήματά σου.', 'Add your income and expenses to see where your money goes.'),
      monthEntries.length ? null : h('button', { class: 'btn primary', onclick: () => editMoney(ctx, null, { type: 'in' }) }, icon('plus'), t('Νέο έσοδο', 'Add money in'))));
  } else {
    let lastDate = '';
    const ul = h('ul', { class: 'list' });
    for (const m of list) {
      if (m.date !== lastDate) { lastDate = m.date; ul.append(h('li', { class: 'day-label' }, L.formatDate(m.date))); }
      ul.append(moneyRow(ctx, m));
    }
    listCard.append(ul);
  }

  const side = h('section', { class: 'card card-pad' }, h('h2', { style: { marginBottom: '12px' } }, t('Πού πήγαν τα χρήματα', 'Where the money went')));
  if (!outCats.length) side.append(h('p', { class: 'muted', style: { margin: 0 } }, t('Κανένα έξοδο αυτόν τον μήνα.', 'No expenses this month.')));
  for (const [k, v] of outCats) {
    const name = k.slice(4);
    side.append(h('a', { href: link({ type: 'out', category: name }), style: { display: 'block', marginBottom: '12px', color: 'inherit', textDecoration: 'none' } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '14px' } }, h('span', null, name), h('span', { class: 'num', style: { fontWeight: 600 } }, ctx.fmt(v))),
      h('div', { style: { height: '8px', background: 'var(--surface-2)', borderRadius: '4px', marginTop: '4px', overflow: 'hidden' } },
        h('div', { style: { height: '100%', width: (v / maxOut * 100) + '%', background: 'var(--out)', borderRadius: '4px', opacity: .75 } }))));
  }

  el.append(h('div', { class: 'two-col' }, listCard, side));
}
