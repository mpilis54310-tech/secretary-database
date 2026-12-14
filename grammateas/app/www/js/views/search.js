import * as L from '../logic.js';
import { h, icon, emptyState } from '../ui.js';
import { editMoney, editReminder } from '../forms.js';

const KINDS = { contact: ['Contacts', 'contacts'], invoice: ['Invoices', 'invoices'], money: ['Money', 'money'], reminder: ['Reminders', 'reminders'] };

export async function render(el, ctx, route) {
  const q = route.params.q || '';
  const input = document.getElementById('searchInput');
  if (input && input.value !== q && document.activeElement !== input) input.value = q;
  const results = L.searchAll(ctx.data, q);

  el.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Search'), h('p', null, q ? `${results.length} result${results.length === 1 ? '' : 's'} for “${q}”` : 'Type in the search box above'))));
  if (!q) return;
  if (!results.length) { el.append(h('div', { class: 'card' }, emptyState('🔍', 'Nothing found', 'Try a name, company, invoice number or description.'))); return; }

  for (const kind of Object.keys(KINDS)) {
    const list = results.filter(r => r.kind === kind);
    if (!list.length) continue;
    const [label, ic] = KINDS[kind];
    el.append(h('section', { class: 'card', style: { marginBottom: '16px' } },
      h('div', { class: 'card-head' }, h('h2', null, `${label} (${list.length})`)),
      h('ul', { class: 'list' }, list.map(r => {
        const open = () => {
          if (kind === 'contact') ctx.go('#/contacts/' + r.id);
          else if (kind === 'invoice') ctx.go('#/invoices/' + r.id);
          else if (kind === 'money') editMoney(ctx, ctx.data.money.find(m => m.id === r.id));
          else editReminder(ctx, ctx.data.reminders.find(x => x.id === r.id));
        };
        return h('li', { class: 'row', tabindex: 0, onclick: open, onkeydown: e => { if (e.key === 'Enter') open(); } },
          h('span', { class: 'icon-circle', style: { background: 'var(--surface-2)' } }, icon(ic)),
          h('div', { class: 'main' }, h('div', { class: 'title' }, r.title), h('div', { class: 'sub' }, kind === 'money' || kind === 'reminder' ? L.formatDate(r.subtitle) : r.subtitle)));
      }))));
  }
}
