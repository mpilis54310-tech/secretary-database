import * as L from '../logic.js';
import * as db from '../db.js';
import { h, icon, emptyState, toast } from '../ui.js';
import { editReminder } from '../forms.js';
import { reminderRow } from './today.js';
import { t, plural } from '../i18n.js';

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
    h('div', null, h('h1', null, t('Υπενθυμίσεις', 'Reminders')), h('p', { 'data-counts': '' }, open.length ? `${open.length} ${plural(open.length, 'εκκρεμότητα', 'εκκρεμότητες', 'thing to do', 'things to do')}` : t('Όλα εντάξει', 'All clear'))),
    h('button', { class: 'btn primary', onclick: () => editReminder(ctx) }, icon('plus'), t('Νέα υπενθύμιση', 'New reminder'))));

  // Quick add
  const title = h('input', { placeholder: t('Γράψε μια υπενθύμιση και πάτα Enter… π.χ. «Στείλε προσφορά στη Σάρα»', 'Add a reminder and press Enter… e.g. “Send quote to Sara”'), 'aria-label': 'quick-reminder', autocomplete: 'off' });
  const due = h('input', { type: 'date', value: ctx.today, style: { maxWidth: '170px' }, 'aria-label': t('Ημερομηνία', 'Due date') });
  const quick = h('form', { class: 'card card-pad', style: { display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' } },
    h('div', { style: { flex: '1 1 260px' } }, title), due, h('button', { class: 'btn primary', type: 'submit' }, t('Προσθήκη', 'Add')));
  quick.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!title.value.trim()) { title.focus(); return; }
    await db.put('reminders', { id: db.newId(), title: title.value.trim(), due: due.value, contactId: '', notes: '', done: false, created: ctx.today });
    toast(t('Η υπενθύμιση προστέθηκε', 'Reminder added'));
    await ctx.refresh();
    document.querySelector('input[aria-label="quick-reminder"]')?.focus();
  });
  el.append(quick);

  if (!all.length) {
    el.append(h('div', { class: 'card' }, emptyState('🔔', t('Καμία υπενθύμιση ακόμα', 'No reminders yet'), t('Μην ξεχάσεις ποτέ ξανά ένα τηλέφωνο, μια συνέχεια ή μια πληρωμή.', 'Never forget a call, a follow-up or a payment again.'))));
    return;
  }

  const OVERDUE = t('Έληξαν', 'Overdue');
  const groups = [[OVERDUE, b.overdue], [t('Σήμερα', 'Today'), b.today], [t('Επόμενες 7 μέρες', 'Next 7 days'), b.week], [t('Αργότερα', 'Later'), later], [t('Χωρίς ημερομηνία', 'No date'), noDate]];
  const card = h('section', { class: 'card' });
  let any = false;
  for (const [label, list] of groups) {
    if (!list.length) continue;
    any = true;
    card.append(h('div', { class: 'day-label', style: { paddingLeft: '20px', color: label === OVERDUE ? 'var(--out)' : null } }, `${label} · `, h('span', { 'data-counts': '' }, list.length)), h('ul', { class: 'list' }, list.map(r => reminderRow(ctx, r))));
  }
  if (!any) card.append(h('p', { class: 'muted', style: { padding: '18px 20px', margin: 0 } }, t('✓ Είσαι εντάξει με όλα.', '✓ You’re all caught up.')));
  el.append(card);

  if (done.length) {
    el.append(h('div', { style: { margin: '18px 0 10px' } },
      h('a', { class: 'btn ghost small', 'data-counts': '', href: showDone ? '#/reminders' : '#/reminders?done=1' }, showDone ? t('Απόκρυψη ολοκληρωμένων', 'Hide completed') : `${t('Ολοκληρωμένες', 'Show completed')} (${done.length})`)));
    if (showDone) el.append(h('section', { class: 'card' }, h('ul', { class: 'list' }, done.slice(0, 100).map(r => reminderRow(ctx, r)))));
  }
}
