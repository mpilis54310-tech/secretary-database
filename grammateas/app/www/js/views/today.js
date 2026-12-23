import * as L from '../logic.js';
import { h, icon, statusBadge } from '../ui.js';
import { editContact, editMoney, editInvoice, editReminder, toggleReminder } from '../forms.js';
import { loadSampleData } from '../sample.js';
import { issueTag } from './issue.js';
import { t, locale, plural } from '../i18n.js';

function greeting(name) {
  const hr = new Date().getHours();
  const part = hr < 12 ? t('Καλημέρα', 'Good morning') : hr < 18 ? t('Καλό απόγευμα', 'Good afternoon') : t('Καλησπέρα', 'Good evening');
  return name ? `${part}, ${name.split(' ')[0]}` : part;
}

function delta(now, before, fmt, goodWhenUp = true) {
  if (!before && !now) return t('Τίποτα και τον προηγούμενο μήνα', 'Nothing recorded last month either');
  const diff = now - before;
  if (diff === 0) return t('Ίδιο με τον προηγούμενο μήνα', 'Same as last month');
  const up = diff > 0;
  const good = up === goodWhenUp;
  return h('span', null, h('span', { class: good ? 'in' : 'out' }, (up ? '▲ ' : '▼ ') + fmt(Math.abs(diff))), t(' από τον προηγούμενο μήνα', ' vs last month'));
}

export function reminderRow(ctx, r) {
  const late = r.due && r.due < ctx.today;
  const who = L.contactName(ctx.data.contacts, r.contactId);
  return h('li', { class: 'row' + (r.done ? ' is-done' : ''), tabindex: 0, onclick: () => editReminder(ctx, r), onkeydown: e => { if (e.key === 'Enter') editReminder(ctx, r); } },
    h('button', { class: 'check' + (r.done ? ' done' : ''), 'aria-label': r.done ? t('Δεν έγινε', 'Mark not done') : t('Έγινε', 'Mark done'), onclick: e => { e.stopPropagation(); toggleReminder(ctx, r); } }, icon('check')),
    h('div', { class: 'main' }, h('div', { class: 'title' }, r.title, r.urgent && !r.done ? h('span', { class: 'urgent-tag' }, t('Επείγον', 'Urgent')) : null), who || r.notes ? h('div', { class: 'sub' }, [who, r.notes].filter(Boolean).join(' · ')) : null),
    r.due ? h('div', { class: 'end due' + (late && !r.done ? ' late' : '') }, r.due === ctx.today ? t('Σήμερα', 'Today') : L.formatDate(r.due), r.time ? h('span', { class: 'due-time', title: t('Σε παίρνει τηλέφωνο αυτή την ώρα', 'It calls you at this time') }, ' · ' + r.time) : null) : null);
}

export function moneyRow(ctx, m) {
  const who = L.contactName(ctx.data.contacts, m.contactId);
  return h('li', { class: 'row', tabindex: 0, onclick: () => editMoney(ctx, m), onkeydown: e => { if (e.key === 'Enter') editMoney(ctx, m); } },
    h('span', { class: 'icon-circle ' + m.type }, icon(m.type === 'in' ? 'arrowIn' : 'arrowOut')),
    h('div', { class: 'main' }, h('div', { class: 'title' }, m.note || m.category), h('div', { class: 'sub' }, [m.category, who, L.formatDate(m.date)].filter(Boolean).join(' · '))),
    h('div', { class: 'end amount ' + m.type }, (m.type === 'in' ? '+' : '−') + ctx.fmt(m.amountCents)));
}

export function invoiceRow(ctx, inv) {
  const status = L.invoiceStatus(inv, ctx.today);
  const who = L.contactName(ctx.data.contacts, inv.contactId);
  const dueText = status === 'paid' ? t('Πληρώθηκε ', 'Paid ') + L.formatDate(inv.paidDate) : status === 'draft' ? t('Δεν στάλθηκε ακόμα', 'Not sent yet') : (status === 'overdue' ? t('Έληγε ', 'Was due ') : t('Λήγει ', 'Due ')) + L.formatDate(inv.due);
  return h('a', { class: 'row', href: '#/invoices/' + inv.id },
    h('div', { class: 'main' }, h('div', { class: 'title' }, who || t('Χωρίς πελάτη', 'No client'), h('span', { class: 'muted', style: { fontWeight: 400 } }, '  ' + inv.number)), h('div', { class: 'sub' }, dueText)),
    h('div', { class: 'end' }, h('div', { class: 'amount' }, ctx.fmt(L.invoiceTotal(inv))), h('div', { class: 'badges' }, issueTag(ctx, inv), statusBadge(status))));
}

export async function render(el, ctx) {
  const { data, settings, today } = ctx;
  const month = today.slice(0, 7);
  const sum = L.monthSummary(data.money, month);
  const prev = L.monthSummary(data.money, L.prevMonth(month));
  const unpaid = data.invoices.filter(i => ['sent', 'overdue'].includes(L.invoiceStatus(i, today)));
  const overdue = unpaid.filter(i => L.invoiceStatus(i, today) === 'overdue');
  const owed = unpaid.reduce((s, i) => s + L.invoiceTotal(i), 0);
  const overdueAmt = overdue.reduce((s, i) => s + L.invoiceTotal(i), 0);
  const buckets = L.remindersBuckets(data.reminders, today);
  const isEmpty = !data.contacts.length && !data.money.length && !data.invoices.length && !data.reminders.length;

  const dateLine = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, greeting(settings.ownerName)), h('p', null, dateLine)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn in-btn', onclick: () => editMoney(ctx, null, { type: 'in' }) }, icon('arrowIn'), t('Έσοδο', 'Money in')),
      h('button', { class: 'btn out-btn', onclick: () => editMoney(ctx, null, { type: 'out' }) }, icon('arrowOut'), t('Έξοδο', 'Money out')),
      h('button', { class: 'btn', onclick: () => editInvoice(ctx) }, icon('invoices'), t('Τιμολόγιο', 'Invoice')),
      h('button', { class: 'btn', onclick: () => editReminder(ctx) }, icon('reminders'), t('Υπενθύμιση', 'Reminder')))));

  if (isEmpty) {
    el.append(h('div', { class: 'card welcome' },
      h('div', null, h('h2', null, t('Καλώς ήρθες στον νέο σου γραμματέα', 'Welcome to your new secretary')),
        h('p', null, t('Πελάτες, χρήματα, τιμολόγια και υπενθυμίσεις σε ένα ήρεμο μέρος. Όλα μένουν ιδιωτικά σε αυτόν τον browser — τίποτα δεν στέλνεται πουθενά.', 'Keep your clients, money, invoices and reminders in one calm place. Everything is stored privately in this browser — nothing is sent anywhere.')),
        h('p', null, t('Ξεκίνα προσθέτοντας την πρώτη σου επαφή ή φόρτωσε δεδομένα παραδείγματος για να ρίξεις μια ματιά.', 'Start by adding your first contact, or load some example data to look around.'))),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => editContact(ctx) }, icon('plus'), t('Πρώτη επαφή', 'Add first contact')),
        h('button', { class: 'btn', onclick: async () => { await loadSampleData(ctx); } }, t('Δοκίμασε με παραδείγματα', 'Try with sample data')),
        h('a', { class: 'btn ghost', href: '#/settings' }, t('Στοιχεία επιχείρησης', 'Set up my business')))));
  }

  el.append(h('div', { class: 'kpis section-gap' },
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, h('span', { class: 'dot', style: { background: 'var(--in)' } }), t('Έσοδα · ', 'Money in · ') + L.monthLabel(month)),
      h('div', { class: 'value in', 'data-count': sum.income, 'data-count-key': 'today-in' }, ctx.fmt(sum.income)), h('div', { class: 'sub' }, delta(sum.income, prev.income, ctx.fmt, true))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, h('span', { class: 'dot', style: { background: 'var(--out)' } }), t('Έξοδα', 'Money out')),
      h('div', { class: 'value out', 'data-count': sum.expense, 'data-count-key': 'today-out' }, ctx.fmt(sum.expense)), h('div', { class: 'sub' }, delta(sum.expense, prev.expense, ctx.fmt, false))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Κέρδος του μήνα', 'Profit this month')),
      h('div', { class: 'value' + (sum.profit < 0 ? ' out' : ''), 'data-count': sum.profit, 'data-count-key': 'today-profit' }, ctx.fmt(sum.profit)), h('div', { class: 'sub' }, delta(sum.profit, prev.profit, ctx.fmt, true))),
    h('a', { class: 'card kpi' + (overdue.length ? ' alert' : ''), href: '#/invoices?filter=unpaid', style: { textDecoration: 'none', color: 'inherit' } },
      h('div', { class: 'label' }, t('Σου χρωστάνε', 'Clients owe you')),
      h('div', { class: 'value', 'data-count': owed, 'data-count-key': 'today-owed' }, ctx.fmt(owed)),
      h('div', { class: 'sub', 'data-counts': '' }, overdue.length ? h('span', { class: 'out' }, `${overdue.length} ${t('ληξιπρόθεσμα', 'overdue')} · ${ctx.fmt(overdueAmt)}`) : `${unpaid.length} ${plural(unpaid.length, 'απλήρωτο τιμολόγιο', 'απλήρωτα τιμολόγια', 'unpaid invoice', 'unpaid invoices')}`))));

  // Left: attention + money. Right: reminders.
  const attention = [];
  for (const inv of overdue.sort((a, b) => a.due.localeCompare(b.due))) attention.push(invoiceRow(ctx, inv));
  for (const r of buckets.overdue) attention.push(reminderRow(ctx, r));

  const left = h('div', { class: 'stack', style: { gap: '20px' } });
  left.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, t('Θέλουν την προσοχή σου', 'Needs your attention'))),
    attention.length ? h('ul', { class: 'list' }, attention) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, t('✓ Τίποτα ληξιπρόθεσμο. Μπράβο.', '✓ Nothing overdue. Nice work.'))));

  const recent = [...data.money].sort((a, b) => b.date.localeCompare(a.date) || 0).slice(0, 6);
  left.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, t('Πρόσφατα χρήματα', 'Recent money')), h('a', { href: '#/money' }, t('Όλα', 'See all'))),
    recent.length ? h('ul', { class: 'list' }, recent.map(m => moneyRow(ctx, m))) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, t('Δεν υπάρχουν ακόμα έσοδα ή έξοδα.', 'No income or expenses yet.'))));

  const right = h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, t('Υπενθυμίσεις', 'Reminders')), h('a', { href: '#/reminders' }, t('Όλες', 'See all'))));
  const groups = [[t('Σήμερα', 'Today'), buckets.today], [t('Αυτή την εβδομάδα', 'This week'), buckets.week]];
  let any = false;
  for (const [label, list] of groups) {
    if (!list.length) continue;
    any = true;
    right.append(h('div', { class: 'day-label' , style: { paddingLeft: '20px' } }, label), h('ul', { class: 'list' }, list.map(r => reminderRow(ctx, r))));
  }
  if (!any) right.append(h('p', { class: 'muted', style: { padding: '4px 20px 0', margin: 0 } }, t('Τίποτα για σήμερα ή αυτή την εβδομάδα.', 'Nothing due today or this week.')));
  right.append(h('div', { style: { padding: '10px 20px 18px' } }, h('button', { class: 'btn small', onclick: () => editReminder(ctx) }, icon('plus'), t('Νέα υπενθύμιση', 'Add reminder'))));

  el.append(h('div', { class: 'two-col today-grid section-gap' }, left, right));
}
