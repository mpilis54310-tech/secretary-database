// Anti-hack: a PIN lock in front of the app.
// • The PIN itself is never stored — only a salted, slow hash of it (PBKDF2-SHA256, 210.000 rounds;
//   where the browser has no WebCrypto, e.g. over plain http on the office network, a salted SHA-256
//   repeated 60.000 times).
// • Wrong PINs: after 5 tries a growing wait (30 s, 1 min, 2 min … up to 15 min), kept across reloads.
// • Locks by itself after a few idle minutes, and when you come back after the app was hidden that long.
// • While locked nothing is on the page (the screens are emptied), the voice does not take commands
//   and calls ring without saying what they are about.
// It protects against someone using your computer or phone; it is not encryption of the data on disk.
import * as db from './db.js';
import { h, toast } from './ui.js';
import { t } from './i18n.js';

const ROUNDS = 210000, FALLBACK_ROUNDS = 60000;
let ctxRef = null, locked = false, onUnlock = null, idleTimer = null, hiddenAt = 0;

export const isLocked = () => locked;
export const hasPin = (s) => !!(s && s.lockPinHash && s.lockSalt);
export const validPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

// ---------- Hashing ----------
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => new Uint8Array((s.match(/../g) || []).map(x => parseInt(x, 16)));

// Small SHA-256 for browsers without crypto.subtle.
function sha256(bytes) {
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total);
  m.set(bytes); m[len] = 0x80;
  const bits = len * 8;
  m[total - 4] = bits >>> 24; m[total - 3] = bits >>> 16; m[total - 2] = bits >>> 8; m[total - 1] = bits;
  const w = new Uint32Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += hh;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = H[i] >>> 16; out[4 * i + 2] = H[i] >>> 8; out[4 * i + 3] = H[i]; }
  return out;
}
export const sha256Hex = (text) => hex(sha256(new TextEncoder().encode(text)));

// algo 'pbkdf2' (WebCrypto) or 'sha256x' (fallback). Exported for tests.
export async function hashPin(pin, saltHex, algo) {
  const enc = new TextEncoder();
  if (algo === 'pbkdf2') {
    const key = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: ROUNDS }, key, 256));
  }
  let x = sha256(enc.encode(saltHex + ':' + pin));
  const saltBytes = fromHex(saltHex);
  const buf = new Uint8Array(32 + saltBytes.length);
  for (let i = 0; i < FALLBACK_ROUNDS; i++) { buf.set(x); buf.set(saltBytes, 32); x = sha256(buf); }
  return hex(x);
}
const haveSubtle = () => typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.deriveBits === 'function';
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

// Same length always, so the comparison doesn't leak how much matched.
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function save(patch) {
  for (const [k, v] of Object.entries(patch)) { await db.setSetting(k, v); ctxRef.settings[k] = v; }
}

export async function setPin(pin) {
  if (!validPin(pin)) throw new Error('PIN');
  const salt = randomHex(16), algo = haveSubtle() ? 'pbkdf2' : 'sha256x';
  await save({ lockPinHash: await hashPin(pin, salt, algo), lockSalt: salt, lockAlgo: algo, lockFails: 0, lockUntil: 0 });
}
export async function removePin() {
  await save({ lockPinHash: '', lockSalt: '', lockAlgo: '', lockFails: 0, lockUntil: 0 });
}
export async function checkPin(pin) {
  const s = ctxRef.settings;
  if (!hasPin(s)) return true;
  const algo = s.lockAlgo === 'sha256x' ? 'sha256x' : 'pbkdf2';
  if (algo === 'pbkdf2' && !haveSubtle()) return false;
  return sameHash(await hashPin(pin, s.lockSalt, algo), s.lockPinHash);
}

// Wait after wrong tries: 5 → 30 s, then doubling, at most 15 minutes.
export function lockoutMs(fails) {
  if (fails < 5) return 0;
  return Math.min(15 * 60000, 30000 * 2 ** (fails - 5));
}

// ---------- The lock screen ----------
let screen = null;
export function lock() {
  if (!ctxRef || !hasPin(ctxRef.settings) || locked) return;
  locked = true;
  document.documentElement.dataset.locked = 'on';
  document.getElementById('view')?.replaceChildren(); // nothing readable left on the page
  document.querySelectorAll('dialog[open]').forEach(d => { try { d.close(); } catch {} });
  showScreen();
}

function showScreen() {
  const s = ctxRef.settings;
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 8, 'aria-label': 'PIN', class: 'lock-pin' });
  const msg = h('div', { class: 'lock-msg', role: 'alert' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, t('Ξεκλείδωμα', 'Unlock'));
  let timer = null;
  const waitLeft = () => Math.max(0, (ctxRef.settings.lockUntil || 0) - Date.now());
  const showWait = () => {
    clearInterval(timer);
    const tick = () => {
      const left = waitLeft();
      if (!left) { clearInterval(timer); btn.disabled = false; pin.disabled = false; msg.textContent = ''; pin.focus(); return; }
      btn.disabled = true; pin.disabled = true;
      const sec = Math.ceil(left / 1000);
      msg.textContent = t(`Πολλές λάθος προσπάθειες. Δοκίμασε ξανά σε ${sec} δευτ.`, `Too many wrong tries. Try again in ${sec} s.`);
    };
    tick();
    timer = setInterval(tick, 1000);
  };
  const form = h('form', { class: 'lock-card', onsubmit: async (e) => {
    e.preventDefault();
    if (waitLeft()) return showWait();
    btn.disabled = true;
    const ok = await checkPin(pin.value);
    btn.disabled = false;
    if (ok) {
      clearInterval(timer);
      await save({ lockFails: 0, lockUntil: 0 });
      unlock();
      return;
    }
    const fails = (ctxRef.settings.lockFails || 0) + 1;
    const wait = lockoutMs(fails);
    await save({ lockFails: fails, lockUntil: wait ? Date.now() + wait : 0 });
    pin.value = '';
    pin.classList.remove('shake'); void pin.offsetWidth; pin.classList.add('shake');
    if (wait) showWait();
    else msg.textContent = t(`Λάθος PIN. Απομένουν ${5 - fails} προσπάθειες πριν την αναμονή.`, `Wrong PIN. ${5 - fails} tries left before a wait.`);
  } },
    h('div', { class: 'lock-icon', 'aria-hidden': 'true' }, '🔒'),
    h('h1', null, s.businessName || t('Γραμματέας', 'Secretary')),
    h('p', { class: 'muted' }, t('Κλειδωμένο. Γράψε το PIN σου.', 'Locked. Enter your PIN.')),
    pin, msg, btn);
  screen = h('div', { class: 'lock-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Κλειδωμένο', 'Locked') }, form);
  document.body.appendChild(screen);
  if (waitLeft()) showWait(); else setTimeout(() => pin.focus(), 50);
}

function unlock() {
  locked = false;
  delete document.documentElement.dataset.locked;
  if (screen) { screen.remove(); screen = null; }
  resetIdle();
  if (onUnlock) onUnlock();
}

// ---------- Auto-lock ----------
function idleMs() { return Math.max(1, Number(ctxRef.settings.lockMinutes) || 5) * 60000; }
function resetIdle() {
  clearTimeout(idleTimer);
  if (!hasPin(ctxRef.settings) || locked) return;
  idleTimer = setTimeout(lock, idleMs());
}
export function rearm() { resetIdle(); }

// At start: lock first if there is a PIN, then let the app draw itself on unlock.
export function setupLock(ctx, { render }) {
  ctxRef = ctx;
  onUnlock = render;
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, () => { if (!locked) resetIdle(); }, { passive: true, capture: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= idleMs()) lock();
  });
  if (hasPin(ctx.settings)) { lock(); return true; }
  return false;
}

export function lockNow() {
  if (!hasPin(ctxRef.settings)) { toast(t('Βάλε πρώτα PIN στις Ρυθμίσεις → Ασφάλεια.', 'Set a PIN first in Settings → Security.')); return; }
  lock();
}
