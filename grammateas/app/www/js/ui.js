// Small DOM helpers. User text always goes in as text nodes, never as HTML.
import { t } from './i18n.js';

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

const ICONS = {
  today: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
  money: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
  invoices: '<path d="M6 2.5h9l4 4V21.5l-2.5-1.5-2.5 1.5-2.5-1.5-2.5 1.5-2.5-1.5L5 21.5V3.5a1 1 0 0 1 1-1z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
  reminders: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  design: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.7 1.8-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15.5" cy="7.8" r="1.2"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowIn: '<path d="M12 4v16M5 13l7 7 7-7"/>',
  arrowOut: '<path d="M12 20V4M5 11l7-7 7 7"/>',
  check: '<path d="M5 12.5 10 17 19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  play: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5"/><path d="M4 5h16"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4 18-7z"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
};

export function icon(name) {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return span.firstChild;
}

// ---------- Modal ----------
export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const dlg = h('dialog', { class: 'modal' + (wide ? ' wide' : '') });
  const close = () => { dlg.close(); };
  dlg.addEventListener('close', () => { dlg.remove(); onClose && onClose(); });
  const foot = h('div', { class: 'modal-foot' });
  for (const a of actions) {
    const b = h('button', { class: 'btn ' + (a.kind || ''), type: a.submit ? 'submit' : 'button' }, a.icon ? icon(a.icon) : null, a.label);
    if (a.left) b.classList.add('left');
    b.addEventListener('click', async (e) => {
      if (a.submit) e.preventDefault();
      const r = a.onClick ? await a.onClick(close) : undefined;
      if (r !== false && a.closes !== false) close();
    });
    foot.appendChild(b);
  }
  const form = h('form', { method: 'dialog', novalidate: true },
    h('div', { class: 'modal-head' }, h('h2', null, title),
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': t('Κλείσιμο', 'Close'), onclick: close }, icon('x'))),
    h('div', { class: 'modal-body' }, body),
    foot);
  // Enter key submits via the primary action.
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const primary = foot.querySelector('button[type="submit"]');
    if (primary) primary.click();
  });
  dlg.appendChild(form);
  document.body.appendChild(dlg);
  dlg.showModal();
  const first = dlg.querySelector('.modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea');
  if (first) first.focus();
  return close;
}

export function confirmDialog(message, { title = t('Είσαι σίγουρος;', 'Are you sure?'), okLabel = t('Ναι', 'Yes'), cancelLabel = t('Άκυρο', 'Cancel'), danger = false } = {}) {
  return new Promise(resolve => {
    let answered = false;
    openModal({
      title,
      body: h('p', { style: { margin: 0 } }, message),
      actions: [
        { label: cancelLabel, onClick: () => { answered = true; resolve(false); } },
        { label: okLabel, kind: danger ? 'danger solid' : 'primary', submit: true, onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}

export function toast(msg, { duration = 2800 } = {}) {
  const t = h('div', { class: 'toast' }, msg);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), duration);
}

// ---------- Form fields ----------
export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', null, label, hint ? h('span', { class: 'hint' }, ' — ' + hint) : null), control);
}

export function selectEl(options, value, attrs = {}) {
  const s = h('select', attrs);
  for (const o of options) {
    const opt = typeof o === 'string' ? { value: o, label: o } : o;
    s.appendChild(h('option', { value: opt.value, selected: String(opt.value) === String(value ?? '') }, opt.label));
  }
  return s;
}

export function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'segmented', role: 'group' });
  for (const o of options) {
    const b = h('button', { type: 'button', class: (o.value === value ? 'on ' : '') + (o.cls || ''), 'aria-pressed': String(o.value === value) }, o.label);
    b.addEventListener('click', () => {
      wrap.querySelectorAll('button').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
      b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
      onChange(o.value);
    });
    wrap.appendChild(b);
  }
  return wrap;
}

export function showError(container, msg) {
  let p = container.querySelector('.error-text');
  if (!p) { p = h('p', { class: 'error-text', role: 'alert' }); container.prepend(p); }
  p.textContent = msg;
}

export function emptyState(emoji, title, text, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'big' }, emoji), h('h3', null, title), h('p', null, text), action || null);
}

export function statusBadge(status) {
  const labels = { draft: t('Πρόχειρο', 'Draft'), sent: t('Απλήρωτο', 'Unpaid'), overdue: t('Ληξιπρόθεσμο', 'Overdue'), paid: t('Πληρωμένο', 'Paid') };
  return h('span', { class: 'badge ' + status }, labels[status] || status);
}

export function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
