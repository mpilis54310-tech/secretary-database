import * as L from '../logic.js';
import { h, icon, statusBadge } from '../ui.js';
import { editContact, editMoney, editInvoice, editReminder, toggleReminder } from '../forms.js';
import { loadSampleData } from '../sample.js';
import { issueTag } from './issue.js';

function greeting(name) {
  const hr = new Date().getHours();
  const part = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name.split(' ')[0]}` : part;
}

function delta(now, before, fmt, goodWhenUp = true) {
  if (!before && !now) return 'Nothing recorded last month either';
  const diff = now - before;
  if (diff === 0) return 'Same as last month';
  const up = diff > 0;
  const good = up === goodWhenUp;
  return h('span', null, h('span', { class: good ? 'in' : 'out' }, (up ? '▲ ' : '▼ ') + fmt(Math.abs(diff))), ' vs last month');
}

export function reminderRow(ctx, r) {
  const late = r.due && r.due < ctx.today;
  const who = L.contactName(ctx.data.contacts, r.contactId);
  return h('li', { class: 'row' + (r.done ? ' is-done' : ''), tabindex: 0, onclick: () => editReminder(ctx, r), onkeydown: e => { if (e.key === 'Enter') editReminder(ctx, r); } },
    h('button', { class: 'check' + (r.done ? ' done' : ''), 'aria-label': r.done ? 'Mark not done' : 'Mark done', onclick: e => { e.stopPropagation(); toggleReminder(ctx, r); } }, icon('check')),
    h('div', { class: 'main' }, h('div', { class: 'title' }, r.title), who || r.notes ? h('div', { class: 'sub' }, [who, r.notes].filter(Boolean).join(' · ')) : null),
    r.due ? h('div', { class: 'end due' + (late && !r.done ? ' late' : '') }, r.due === ctx.today ? 'Today' : L.formatDate(r.due), r.time ? h('span', { class: 'due-time', title: 'It calls you at this time' }, ' · ' + r.time) : null) : null);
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
  const dueText = status === 'paid' ? `Paid ${L.formatDate(inv.paidDate)}` : status === 'draft' ? 'Not sent yet' : (status === 'overdue' ? 'Was due ' : 'Due ') + L.formatDate(inv.due);
  return h('a', { class: 'row', href: '#/invoices/' + inv.id },
    h('div', { class: 'main' }, h('div', { class: 'title' }, who || 'No client', h('span', { class: 'muted', style: { fontWeight: 400 } }, '  ' + inv.number)), h('div', { class: 'sub' }, dueText)),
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

  const dateLine = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, greeting(settings.ownerName)), h('p', null, dateLine)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn in-btn', onclick: () => editMoney(ctx, null, { type: 'in' }) }, icon('arrowIn'), 'Money in'),
      h('button', { class: 'btn out-btn', onclick: () => editMoney(ctx, null, { type: 'out' }) }, icon('arrowOut'), 'Money out'),
      h('button', { class: 'btn', onclick: () => editInvoice(ctx) }, icon('invoices'), 'Invoice'),
      h('button', { class: 'btn', onclick: () => editReminder(ctx) }, icon('reminders'), 'Reminder'))));

  if (isEmpty) {
    el.append(h('div', { class: 'card welcome' },
      h('div', null, h('h2', null, 'Welcome to your new secretary'),
        h('p', null, 'Keep your clients, money, invoices and reminders in one calm place. Everything is stored privately in this browser — nothing is sent anywhere.'),
        h('p', null, 'Start by adding your first contact, or load some example data to look around.')),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => editContact(ctx) }, icon('plus'), 'Add first contact'),
        h('button', { class: 'btn', onclick: async () => { await loadSampleData(ctx); } }, 'Try with sample data'),
        h('a', { class: 'btn ghost', href: '#/settings' }, 'Set up my business'))));
  }

  el.append(h('div', { class: 'kpis section-gap' },
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, h('span', { class: 'dot', style: { background: 'var(--in)' } }), 'Money in · ' + L.monthLabel(month)),
      h('div', { class: 'value in' }, ctx.fmt(sum.income)), h('div', { class: 'sub' }, delta(sum.income, prev.income, ctx.fmt, true))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, h('span', { class: 'dot', style: { background: 'var(--out)' } }), 'Money out'),
      h('div', { class: 'value out' }, ctx.fmt(sum.expense)), h('div', { class: 'sub' }, delta(sum.expense, prev.expense, ctx.fmt, false))),
    h('div', { class: 'card kpi' }, h('div', { class: 'label' }, 'Profit this month'),
      h('div', { class: 'value' + (sum.profit < 0 ? ' out' : '') }, ctx.fmt(sum.profit)), h('div', { class: 'sub' }, delta(sum.profit, prev.profit, ctx.fmt, true))),
    h('a', { class: 'card kpi' + (overdue.length ? ' alert' : ''), href: '#/invoices?filter=unpaid', style: { textDecoration: 'none', color: 'inherit' } },
      h('div', { class: 'label' }, 'Clients owe you'),
      h('div', { class: 'value' }, ctx.fmt(owed)),
      h('div', { class: 'sub' }, overdue.length ? h('span', { class: 'out' }, `${overdue.length} overdue · ${ctx.fmt(overdueAmt)}`) : `${unpaid.length} unpaid invoice${unpaid.length === 1 ? '' : 's'}`))));

  // Left: attention + money. Right: reminders.
  const attention = [];
  for (const inv of overdue.sort((a, b) => a.due.localeCompare(b.due))) attention.push(invoiceRow(ctx, inv));
  for (const r of buckets.overdue) attention.push(reminderRow(ctx, r));

  const left = h('div', { class: 'stack', style: { gap: '20px' } });
  left.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Needs your attention')),
    attention.length ? h('ul', { class: 'list' }, attention) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, '✓ Nothing overdue. Nice work.')));

  const recent = [...data.money].sort((a, b) => b.date.localeCompare(a.date) || 0).slice(0, 6);
  left.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Recent money'), h('a', { href: '#/money' }, 'See all')),
    recent.length ? h('ul', { class: 'list' }, recent.map(m => moneyRow(ctx, m))) : h('p', { class: 'muted', style: { padding: '4px 20px 18px', margin: 0 } }, 'No income or expenses yet.')));

  const right = h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Reminders'), h('a', { href: '#/reminders' }, 'See all')));
  const groups = [['Today', buckets.today], ['This week', buckets.week]];
  let any = false;
  for (const [label, list] of groups) {
    if (!list.length) continue;
    any = true;
    right.append(h('div', { class: 'day-label' , style: { paddingLeft: '20px' } }, label), h('ul', { class: 'list' }, list.map(r => reminderRow(ctx, r))));
  }
  if (!any) right.append(h('p', { class: 'muted', style: { padding: '4px 20px 0', margin: 0 } }, 'Nothing due today or this week.'));
  right.append(h('div', { style: { padding: '10px 20px 18px' } }, h('button', { class: 'btn small', onclick: () => editReminder(ctx) }, icon('plus'), 'Add reminder')));

  el.append(h('div', { class: 'two-col section-gap' }, left, right));
}
