import * as L from '../logic.js';
import * as db from '../db.js';
import { h, icon, emptyState, toast } from '../ui.js';
import { editReminder } from '../forms.js';
import { reminderRow } from './today.js';

export async function render(el, ctx, route) {
  const showDone = route.params.done === '1';
  const all = ctx.data.reminders;
  const open = all.filter(r => !r.done);
  const b = L.remindersBuckets(all, ctx.today);
  const weekEnd = L.addDays(ctx.today, 7);
  const later = open.filter(r => r.due && r.due >= weekEnd).sort((a, b2) => a.due.localeCompare(b2.due));
  const noDate = open.filter(r => !r.due);
  const done = all.filter(r => r.done).sort((a, b2) => (b2.doneDate || '').localeCompare(a.doneDate || ''));

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, 'Reminders'), h('p', null, open.length ? `${open.length} thing${open.length === 1 ? '' : 's'} to do` : 'All clear')),
    h('button', { class: 'btn primary', onclick: () => editReminder(ctx) }, icon('plus'), 'New reminder')));

  // Quick add
  const title = h('input', { placeholder: 'Add a reminder and press Enter… e.g. “Send quote to Sara”', 'aria-label': 'New reminder', autocomplete: 'off' });
  const due = h('input', { type: 'date', value: ctx.today, style: { maxWidth: '170px' }, 'aria-label': 'Due date' });
  const quick = h('form', { class: 'card card-pad', style: { display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' } },
    h('div', { style: { flex: '1 1 260px' } }, title), due, h('button', { class: 'btn primary', type: 'submit' }, 'Add'));
  quick.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!title.value.trim()) { title.focus(); return; }
    await db.put('reminders', { id: db.newId(), title: title.value.trim(), due: due.value, contactId: '', notes: '', done: false, created: ctx.today });
    toast('Reminder added');
    await ctx.refresh();
    document.querySelector('input[aria-label="New reminder"]')?.focus();
  });
  el.append(quick);

  if (!all.length) {
    el.append(h('div', { class: 'card' }, emptyState('🔔', 'No reminders yet', 'Never forget a call, a follow-up or a payment again.')));
    return;
  }

  const groups = [['Overdue', b.overdue], ['Today', b.today], ['Next 7 days', b.week], ['Later', later], ['No date', noDate]];
  const card = h('section', { class: 'card' });
  let any = false;
  for (const [label, list] of groups) {
    if (!list.length) continue;
    any = true;
    card.append(h('div', { class: 'day-label', style: { paddingLeft: '20px', color: label === 'Overdue' ? 'var(--out)' : null } }, `${label} · ${list.length}`), h('ul', { class: 'list' }, list.map(r => reminderRow(ctx, r))));
  }
  if (!any) card.append(h('p', { class: 'muted', style: { padding: '18px 20px', margin: 0 } }, '✓ You’re all caught up.'));
  el.append(card);

  if (done.length) {
    el.append(h('div', { style: { margin: '18px 0 10px' } },
      h('a', { class: 'btn ghost small', href: showDone ? '#/reminders' : '#/reminders?done=1' }, showDone ? 'Hide completed' : `Show completed (${done.length})`)));
    if (showDone) el.append(h('section', { class: 'card' }, h('ul', { class: 'list' }, done.slice(0, 100).map(r => reminderRow(ctx, r)))));
  }
}
