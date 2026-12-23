// Design: pick a template and how "live" the desktop feels. Every change applies at once.
import * as db from '../db.js';
import { h, icon, toast, segmented } from '../ui.js';
import { tr } from '../i18n.js';
import { applyTheme } from '../app.js';
import { TEMPLATES, LAYOUTS, DEFAULT_DESIGN, normalizeDesign, applyDesign, motionOn, animateView } from '../design.js';

function layoutPreview(id) {
  return h('div', { class: 'lay-preview', 'data-lay': id, 'aria-hidden': 'true' },
    h('i', { class: 'lp-side' }), h('span', { class: 'lp-main' }, h('i'), h('i'), h('i')));
}

function preview(id) {
  return h('div', { class: 'tpl-preview', 'data-template': id, 'aria-hidden': 'true' },
    h('div', { class: 'tp-side' }, h('i', { class: 'tp-logo' }), h('i', { class: 'on' }), h('i'), h('i'), h('i')),
    h('div', { class: 'tp-main' },
      h('div', { class: 'tp-top' }, h('i', { class: 'tp-search' }), h('i', { class: 'tp-btn' })),
      h('div', { class: 'tp-kpis' }, h('div', { class: 'tp-card' }, h('b', { class: 'in' })), h('div', { class: 'tp-card' }, h('b', { class: 'out' })), h('div', { class: 'tp-card' }, h('b'))),
      h('div', { class: 'tp-card tp-wide' }, h('i'), h('i'), h('i'))));
}

function switchRow(label, sub, checked, onChange) {
  const box = h('input', { type: 'checkbox', role: 'switch', checked, class: 'switch-input' });
  box.addEventListener('change', () => onChange(box.checked));
  return h('label', { class: 'switch-row' },
    h('span', { class: 'switch-text' }, h('strong', null, label), h('span', { class: 'muted' }, sub)),
    box, h('span', { class: 'switch', 'aria-hidden': 'true' }));
}

export async function render(el, ctx) {
  const s = ctx.settings;
  const t = (a, b) => tr(s, a, b);
  let d = normalizeDesign(s.design);

  const grid = h('div', { class: 'tpl-grid' });
  const cards = new Map();

  const layCards = new Map();

  const sync = () => {
    for (const [map, current] of [[cards, d.template], [layCards, d.layout]]) {
      for (const [id, card] of map) {
        const on = id === current;
        card.classList.toggle('active', on);
        card.setAttribute('aria-pressed', String(on));
      }
    }
    classicNote.hidden = d.template !== 'classic';
  };

  const save = async (patch, msg) => {
    const changingTemplate = patch.template && patch.template !== d.template;
    const rearranging = ['layout', 'width', 'dash'].some(k => k in patch && patch[k] !== d[k]);
    if (changingTemplate && motionOn()) {
      const root = document.documentElement;
      root.classList.add('tpl-switching');
      setTimeout(() => root.classList.remove('tpl-switching'), 650);
    }
    const apply = () => { d = applyDesign({ ...d, ...patch }); ctx.settings.design = d; sync(); };
    // A new arrangement morphs smoothly from the old one where the browser can.
    if (rearranging && motionOn() && document.startViewTransition) document.startViewTransition(apply);
    else apply();
    await db.setSetting('design', d);
    if (msg) toast(msg);
  };

  for (const tpl of TEMPLATES) {
    const name = t(tpl.el, tpl.en);
    const card = h('button', { type: 'button', class: 'tpl-card card', 'aria-pressed': 'false', onclick: () => save({ template: tpl.id }, t('Πρότυπο: ', 'Template: ') + name) },
      preview(tpl.id),
      h('span', { class: 'tpl-meta' },
        h('span', { class: 'tpl-name' }, name, h('span', { class: 'tpl-check' }, icon('check'))),
        h('span', { class: 'tpl-desc' }, t(tpl.dEl, tpl.dEn))));
    cards.set(tpl.id, card);
    grid.append(card);
  }

  const classicNote = h('div', { class: 'field' },
    h('span', null, t('Φωτεινό / σκοτεινό (για το Κλασικό)', 'Light / dark (for Classic)')),
    h('div', null, segmented([{ value: 'system', label: t('Αυτόματο', 'Automatic') }, { value: 'light', label: t('Φωτεινό', 'Light') }, { value: 'dark', label: t('Σκοτεινό', 'Dark') }], s.theme,
      async (v) => { applyTheme(v); s.theme = v; await db.setSetting('theme', v); applyDesign(d); })));

  const surprise = () => {
    const others = TEMPLATES.filter(x => x.id !== d.template);
    const pick = others[Math.floor(Math.random() * others.length)];
    save({ template: pick.id }, t('Πρότυπο: ', 'Template: ') + t(pick.el, pick.en));
  };

  el.append(h('div', { class: 'page-head' },
    h('div', null, h('h1', null, 'Design'), h('p', null, t('Διάλεξε πρότυπο και πόσο «ζωντανή» θα είναι η εφαρμογή. Οι αλλαγές φαίνονται αμέσως.', 'Pick a template and how lively the app feels. Changes show instantly.'))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: surprise }, icon('sparkle'), t('Τυχαίο πρότυπο', 'Surprise me')),
      h('button', { class: 'btn ghost', onclick: async () => { await save({ ...DEFAULT_DESIGN }, t('Επαναφορά στα αρχικά', 'Back to defaults')); ctx.go('#/design'); } }, t('Επαναφορά', 'Reset')))));

  el.append(h('section', { class: 'card card-pad' },
    h('div', { class: 'section-title' }, h('h2', null, t('Πρότυπα', 'Templates')), h('span', { class: 'muted', 'data-counts': '' }, TEMPLATES.length + t(' επιλογές', ' options'))),
    grid));

  // ---- Desktop arrangement
  const layGrid = h('div', { class: 'lay-grid' });
  for (const lay of LAYOUTS) {
    const name = t(lay.el, lay.en);
    const card = h('button', { type: 'button', class: 'tpl-card card', 'aria-pressed': 'false', onclick: () => save({ layout: lay.id }, t('Διαρρύθμιση: ', 'Arrangement: ') + name) },
      layoutPreview(lay.id),
      h('span', { class: 'tpl-meta' },
        h('span', { class: 'tpl-name' }, name, h('span', { class: 'tpl-check' }, icon('check'))),
        h('span', { class: 'tpl-desc' }, t(lay.dEl, lay.dEn))));
    layCards.set(lay.id, card);
    layGrid.append(card);
  }
  el.append(h('section', { class: 'card card-pad stack section-gap' },
    h('div', { class: 'section-title', style: { marginBottom: '0' } }, h('h2', null, t('Διαρρύθμιση desktop', 'Desktop arrangement')),
      h('span', { class: 'muted' }, t('Στο κινητό μένει η κάτω μπάρα.', 'Phones keep the bottom bar.'))),
    layGrid,
    h('div', { class: 'grid-2' },
      h('div', { class: 'field' }, h('span', null, t('Πλάτος σελίδας', 'Page width')),
        h('div', null, segmented([{ value: 'normal', label: t('Κανονικό', 'Normal') }, { value: 'center', label: t('Στο κέντρο', 'Centered') }, { value: 'wide', label: t('Όλη η οθόνη', 'Full width') }], d.width, (v) => save({ width: v })))),
      h('div', { class: 'field' }, h('span', null, t('Αρχική: οι υπενθυμίσεις', 'Today: reminders')),
        h('div', null, segmented([{ value: 'right', label: t('Δεξιά', 'Right') }, { value: 'left', label: t('Αριστερά', 'Left') }, { value: 'stack', label: t('Από κάτω', 'Below') }], d.dash, (v) => save({ dash: v })))))));

  const live = h('section', { class: 'card card-pad stack' },
    h('h2', null, t('Ζωντάνια', 'Live effects')),
    switchRow(t('Κίνηση', 'Motion'), t('Οι κάρτες μπαίνουν ομαλά και οι γραμμές αντιδρούν στο ποντίκι.', 'Cards glide in and rows react to the mouse.'), d.motion,
      (v) => save({ motion: v })),
    switchRow(t('Αριθμοί που μετρούν', 'Counting numbers'), t('Ποσά, ποσοστά και πλήθη μετρούν από το μηδέν σε κάθε σελίδα που ανοίγεις.', 'Amounts, percentages and counts run up from zero on every page you open.'), d.numbers,
      async (v) => { await save({ numbers: v }); if (v) animateView(el, { entering: true, cards: false, fmt: ctx.fmt }); }),
    switchRow(t('Ζωντανό φόντο', 'Live background'), t('Χρώματα που κινούνται αργά πίσω από την εφαρμογή.', 'Soft colours drifting slowly behind the app.'), d.ambient,
      (v) => save({ ambient: v })),
    switchRow(t('Ρολόι', 'Clock'), t('Ώρα και ημερομηνία που τρέχουν στην πάνω μπάρα.', 'A running time and date in the top bar.'), d.clock,
      (v) => save({ clock: v })));

  const layout = h('section', { class: 'card card-pad stack' },
    h('h2', null, t('Εμφάνιση', 'Look')),
    h('div', { class: 'field' }, h('span', null, t('Εικονίδια μενού', 'Menu icons')),
      h('div', null, segmented([{ value: 'color', label: t('Χρωματιστά', 'Colourful') }, { value: 'plain', label: t('Απλά', 'Plain') }], d.menu, (v) => save({ menu: v })))),
    h('div', { class: 'field' }, h('span', null, t('Πυκνότητα', 'Density')),
      h('div', null, segmented([{ value: 'comfortable', label: t('Άνετη', 'Comfortable') }, { value: 'compact', label: t('Πυκνή', 'Compact') }], d.density, (v) => save({ density: v })))),
    h('div', { class: 'field' }, h('span', null, t('Γωνίες', 'Corners')),
      h('div', null, segmented([{ value: 'sharp', label: t('Κοφτές', 'Sharp') }, { value: 'soft', label: t('Απαλές', 'Soft') }, { value: 'round', label: t('Στρογγυλές', 'Round') }], d.radius, (v) => save({ radius: v })))),
    classicNote);

  // A small live sample so you see the template on real-looking parts.
  const sample = h('section', { class: 'card design-sample' },
    h('div', { class: 'card-head' }, h('h2', null, t('Ζωντανή προεπισκόπηση', 'Live preview')), h('span', { class: 'live-pill' }, h('span', { class: 'live-dot' }), 'LIVE')),
    h('div', { class: 'kpis three', style: { padding: '8px 20px 4px' } },
      h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Έσοδα', 'Money in')), h('div', { class: 'value in', 'data-count': 1284000, 'data-count-key': 'design-in' }, ctx.fmt(1284000))),
      h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Έξοδα', 'Money out')), h('div', { class: 'value out', 'data-count': 452050, 'data-count-key': 'design-out' }, ctx.fmt(452050))),
      h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t('Κέρδος', 'Profit')), h('div', { class: 'value', 'data-count': 831950, 'data-count-key': 'design-profit' }, ctx.fmt(831950)))),
    h('ul', { class: 'list' },
      h('li', { class: 'row' }, h('span', { class: 'icon-circle in' }, icon('arrowIn')),
        h('div', { class: 'main' }, h('div', { class: 'title' }, t('Συμβουλευτική', 'Consulting')), h('div', { class: 'sub' }, 'Sara · ' + t('σήμερα', 'today'))),
        h('div', { class: 'end amount in' }, '+' + ctx.fmt(62000))),
      h('li', { class: 'row' }, h('div', { class: 'avatar' }, 'ΓΠ'),
        h('div', { class: 'main' }, h('div', { class: 'title' }, t('Τιμολόγιο ΤΠΥ 14', 'Invoice INV-14')), h('div', { class: 'sub' }, t('Λήγει την Παρασκευή', 'Due Friday'))),
        h('div', { class: 'end' }, h('span', { class: 'badge sent' }, t('Απλήρωτο', 'Unpaid'))))),
    h('div', { class: 'actions', style: { padding: '4px 20px 18px' } },
      h('button', { class: 'btn primary', type: 'button' }, icon('plus'), t('Νέο', 'New')),
      h('button', { class: 'btn', type: 'button' }, icon('invoices'), t('Τιμολόγιο', 'Invoice')),
      h('span', { class: 'badge paid' }, t('Πληρωμένο', 'Paid')), h('span', { class: 'badge overdue' }, t('Ληξιπρόθεσμο', 'Overdue'))));

  el.append(h('div', { class: 'two-col section-gap' }, h('div', { class: 'stack', style: { gap: '20px' } }, live, layout), sample));
  sync();
}
