// "Official invoice" card on the invoice page, and the small tag shown in invoice lists.
import * as L from '../logic.js';
import { h, icon, confirmDialog, toast } from '../ui.js';
import { tr, locale } from '../i18n.js';
import { canRequestIssue, issueProblems } from '../invoicing.js';
import { isConnected, requestIssue, syncIssues, announce, errorText } from '../bridge.js';

export function issueTag(ctx, inv) {
  const is = inv.issue;
  if (!is) return null;
  const t = (el, en) => tr(ctx.settings, el, en);
  if (is.status === 'done') return h('span', { class: 'badge issued', title: t('Επίσημο παραστατικό', 'Official invoice') }, is.result && is.result.test ? t('Δοκιμή', 'Test') : t('Εκδόθηκε', 'Issued'));
  if (is.status === 'failed') return h('span', { class: 'badge overdue' }, is.needsCheck ? t('Έλεγχος!', 'Check!') : t('Δεν εκδόθηκε', 'Not issued'));
  return h('span', { class: 'badge sent' }, t('Σε έκδοση', 'Issuing'));
}

// Confirm, then send. Used by the button and by voice.
export function confirmIssueText(ctx, inv) {
  const t = (el, en) => tr(ctx.settings, el, en);
  const c = ctx.data.contacts.find(x => x.id === inv.contactId);
  const tot = L.invoiceTotals(inv);
  const money = tot.rate
    ? t(`καθαρό ${ctx.fmt(tot.net)}, ΦΠΑ ${tot.rate}% ${ctx.fmt(tot.vat)}, σύνολο ${ctx.fmt(tot.gross)}`, `net ${ctx.fmt(tot.net)}, VAT ${tot.rate}% ${ctx.fmt(tot.vat)}, total ${ctx.fmt(tot.gross)}`)
    : t(`σύνολο ${ctx.fmt(tot.gross)} χωρίς ΦΠΑ`, `total ${ctx.fmt(tot.gross)} without VAT`);
  const who = c ? c.name : '?';
  const noTax = c && !c.taxId ? ' ' + t('Ο πελάτης δεν έχει ΑΦΜ: αν είναι επιχείρηση, το πρόγραμμα μπορεί να το απορρίψει.', 'The client has no tax ID (ΑΦΜ): if it is a business, the program may refuse it.') : '';
  return t(`Θα εκδοθεί επίσημο παραστατικό στο πρόγραμμα τιμολόγησης για ${who}: ${money}. Δεν αναιρείται — για διόρθωση χρειάζεται πιστωτικό.`,
    `An official invoice will be issued in the invoicing program for ${who}: ${money}. It can’t be undone — corrections need a credit note.`) + noTax;
}

export async function issueWithConfirm(ctx, inv) {
  const t = (el, en) => tr(ctx.settings, el, en);
  const c = ctx.data.contacts.find(x => x.id === inv.contactId);
  const problems = issueProblems(inv, c);
  if (problems.length) { toast(problems.includes('customer') ? t('Διάλεξε πελάτη πρώτα.', 'Choose a client first.') : t('Το τιμολόγιο δεν έχει ποσό.', 'The invoice has no amount.')); return null; }
  if (!await confirmDialog(confirmIssueText(ctx, inv), { title: t('Έκδοση τιμολογίου;', 'Issue this invoice?'), okLabel: t('Έκδοση', 'Issue'), cancelLabel: t('Άκυρο', 'Cancel') })) return null;
  return issueNow(ctx, inv.id);
}

export async function issueNow(ctx, invoiceId) {
  try {
    const out = await requestIssue(ctx, invoiceId);
    await ctx.refresh();
    announce(ctx, [{ after: out }]);
    if (out.issue.status === 'pending') toast(tr(ctx.settings, 'Ο υπολογιστής δεν απαντά τώρα. Θα σταλεί μόλις συνδεθεί.', 'The computer isn’t answering now. It will be sent as soon as it connects.'));
    return out;
  } catch (e) {
    toast(errorText(ctx.settings, e));
    return null;
  }
}

export function issueCard(ctx, inv) {
  const s = ctx.settings;
  const t = (el, en) => tr(s, el, en);
  const is = inv.issue;
  const card = h('section', { class: 'card card-pad issue-card section-gap' });
  const title = h('h2', null, t('Επίσημη έκδοση', 'Official invoice'));
  const checkBtn = (label) => h('button', { class: 'btn small', onclick: async (e) => {
    e.currentTarget.disabled = true;
    const r = await syncIssues(ctx, { includeFailed: true, only: inv.id }).catch(err => { toast(errorText(s, err)); return null; });
    await ctx.refresh();
    if (r && r.changed.length) announce(ctx, r.changed);
    else if (r && r.offline) toast(errorText(s, { code: 'offline' }));
  } }, label || t('Έλεγχος τώρα', 'Check now'));

  if (!is || (is.status === 'failed' && !is.needsCheck)) {
    if (!isConnected(s)) {
      card.append(title, h('p', { class: 'muted', style: { margin: 0 } },
        t('Σύνδεσε τον υπολογιστή του γραφείου για να εκδίδεις τα τιμολόγια από το πρόγραμμα τιμολόγησης που ήδη έχεις. ', 'Connect your office computer to issue invoices through the invoicing program you already use. '),
        h('a', { href: '#/settings?section=pc' }, t('Σύνδεση υπολογιστή', 'Connect a computer'))));
      return card;
    }
    card.append(title);
    if (is) card.append(h('p', { class: 'error-text', style: { margin: '0 0 10px' } }, t('Η προηγούμενη προσπάθεια δεν εκδόθηκε: ', 'The last attempt was not issued: ') + (is.error || '')));
    card.append(h('p', { class: 'muted', style: { margin: '0 0 12px' } }, t('Το τιμολόγιο θα περάσει στο πρόγραμμα τιμολόγησης του υπολογιστή, που θα του δώσει επίσημο αριθμό (και ΜΑΡΚ από το myDATA).', 'The invoice goes to the computer’s invoicing program, which gives it an official number (and a myDATA mark).')),
      h('button', { class: 'btn primary', disabled: !canRequestIssue(inv), onclick: () => issueWithConfirm(ctx, inv) }, icon('send'), t('Έκδοση από τον υπολογιστή', 'Issue on the computer')));
    return card;
  }

  const when = (iso) => iso ? new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
  if (is.status === 'done') {
    const r = is.result || {};
    card.append(title, h('dl', { class: 'info-list' },
      r.number ? h('div', null, h('dt', null, t('Αριθμός παραστατικού', 'Official number')), h('dd', { style: { fontSize: '20px', fontWeight: 700 } }, r.number, r.test ? h('span', { class: 'badge supplier', style: { marginLeft: '10px' } }, t('ΔΟΚΙΜΗ', 'TEST')) : null))
        : h('div', null, h('dt', null, t('Κατάσταση', 'Status')), h('dd', null, t('Παραδόθηκε στο πρόγραμμα τιμολόγησης', 'Delivered to the invoicing program'), r.file ? h('div', { class: 'muted' }, r.file) : null)),
      r.mark ? h('div', null, h('dt', null, t('ΜΑΡΚ (myDATA)', 'myDATA mark (ΜΑΡΚ)')), h('dd', { class: 'num' }, r.mark)) : null,
      inv.localNumber ? h('div', null, h('dt', null, t('Αριθμός στο κινητό', 'Number on the phone')), h('dd', null, inv.localNumber)) : null,
      h('div', null, h('dt', null, t('Εκδόθηκε', 'Issued')), h('dd', null, when(r.issuedAt || is.updatedAt), r.manual ? t(' (σημειώθηκε στον υπολογιστή)', ' (marked on the computer)') : ''))));
    if (r.test) card.append(h('p', { class: 'muted', style: { margin: '10px 0 0', fontSize: '13px' } }, t('Η γέφυρα είναι σε δοκιμαστική λειτουργία: δεν εκδόθηκε πραγματικό παραστατικό.', 'The bridge is in test mode: no real invoice was issued.')));
    return card;
  }
  if (is.status === 'pending') {
    card.append(title, h('p', { style: { margin: '0 0 10px' } }, h('span', { class: 'badge sent' }, t('Αναμονή', 'Waiting')), ' ',
      is.lastError === 'unauthorized' ? errorText(s, { code: 'unauthorized' }) : t('Δεν έχει φτάσει ακόμα στον υπολογιστή. Θα σταλεί μόνο του μόλις υπάρξει σύνδεση.', 'It hasn’t reached the computer yet. It will be sent automatically when there is a connection.')),
      h('div', { class: 'actions' }, checkBtn(t('Αποστολή τώρα', 'Send now'))));
    return card;
  }
  if (is.status === 'waiting') {
    card.append(title, h('p', { style: { margin: '0 0 10px' } }, h('span', { class: 'badge sent' }, t('Στάλθηκε', 'Sent')), ' ',
      t('Ο υπολογιστής το έλαβε και περιμένει το πρόγραμμα τιμολόγησης.', 'The computer has it and is waiting for the invoicing program.')),
      h('div', { class: 'actions' }, checkBtn()));
    return card;
  }
  // failed and nobody knows whether the program issued it
  card.append(title,
    h('p', { class: 'error-text', style: { margin: '0 0 8px' } }, is.error || ''),
    h('p', { style: { margin: '0 0 12px' } }, t('Μην το ξαναστείλεις από το κινητό: ίσως εκδόθηκε ήδη. Έλεγξε στο πρόγραμμα τιμολόγησης και μετά, στον πίνακα της γέφυρας στον υπολογιστή, πάτα «Εκδόθηκε» (με τον αριθμό) ή «Νέα προσπάθεια».',
      'Don’t send it again from the phone: it may already be issued. Check in the invoicing program, then on the bridge page on the computer press “Issued” (with the number) or “Try again”.')),
    h('div', { class: 'actions' }, checkBtn()));
  return card;
}
