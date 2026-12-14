// Listening and speaking on every platform: the browser's Web Speech API, or — inside the
// phone app (Capacitor) — the phone's own speech recognizer and voice, through two plugins:
// @capacitor-community/speech-recognition and @capacitor-community/text-to-speech.

const cap = () => (typeof window !== 'undefined' && window.Capacitor) || null;
export const isNative = () => { const c = cap(); return !!(c && typeof c.isNativePlatform === 'function' && c.isNativePlatform()); };

// Inside the phone app the plugins are reached with Capacitor's registerPlugin(), the same code a
// bundled app runs. This app has no bundler, so «npm run android:sync» copies Capacitor's browser
// runtime to www/vendor/capacitor.js and loadNative() loads it at start. Without it we fall back to
// what the native side injects (Capacitor.Plugins).
export async function loadNative() {
  const c = cap();
  if (!isNative() || typeof c.registerPlugin === 'function') return;
  await new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'vendor/capacitor.js';
    s.onload = s.onerror = () => resolve();
    document.head.append(s);
  });
  if (typeof cap().registerPlugin !== 'function') console.warn('www/vendor/capacitor.js is missing: run «npm run android:sync».');
}
const registered = {};
export const plugin = (name) => {
  const c = cap();
  if (!c || !isNative()) return null;
  if (registered[name]) return registered[name];
  if (typeof c.registerPlugin === 'function') {
    if (typeof c.isPluginAvailable === 'function' && !c.isPluginAvailable(name)) return null;
    return (registered[name] = c.registerPlugin(name));
  }
  return (c.Plugins && c.Plugins[name]) || null;
};
const WebSR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export const canListen = () => (isNative() ? !!plugin('SpeechRecognition') : !!WebSR);
export const canSpeak = () => (isNative() ? !!plugin('TextToSpeech') : typeof window !== 'undefined' && 'speechSynthesis' in window);

export class SpeechError extends Error {
  constructor(code) { super(code); this.code = code; }
}

let current = null; // the recognition in progress: { stop() }
export const isListening = () => !!current;

export function stopListening() {
  if (current) current.stop();
}

// Listens for one sentence. Resolves with the recognizer's guesses, best first.
// Rejects with SpeechError: no-speech, aborted, not-allowed, audio-capture, network, language-not-supported, unsupported…
export async function listenOnce({ lang, onPartial, onStart } = {}) {
  if (current) { stopListening(); await sleep(250); }
  return isNative() ? nativeListen({ lang, onStart }) : webListen({ lang, onPartial, onStart });
}

async function webListen({ lang, onPartial, onStart }) {
  if (!WebSR) throw new SpeechError('unsupported');
  const rec = new WebSR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.maxAlternatives = 3;
  rec.continuous = false;
  // Newer Chrome can recognise speech on the device itself; use it when it's ready.
  try {
    if (typeof WebSR.available === 'function' && 'processLocally' in rec) {
      const st = await WebSR.available({ langs: [lang], processLocally: true });
      if (st === 'available') rec.processLocally = true;
    }
  } catch {}
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok, value) => {
      if (settled) return;
      settled = true;
      if (current === handle) current = null;
      (ok ? resolve : reject)(value);
    };
    const handle = { stop: () => { try { rec.abort(); } catch {} finish(false, new SpeechError('aborted')); } };
    current = handle;
    rec.onstart = () => onStart && onStart();
    rec.onresult = (e) => {
      const res = e.results[e.results.length - 1];
      if (!res.isFinal) { if (onPartial) onPartial(res[0].transcript); return; }
      const alts = Array.from(res, a => a.transcript.trim()).filter(Boolean);
      if (alts.length) finish(true, alts); else finish(false, new SpeechError('no-speech'));
    };
    rec.onerror = (e) => finish(false, new SpeechError(e.error || 'error'));
    rec.onend = () => finish(false, new SpeechError('no-speech'));
    try { rec.start(); } catch (err) { finish(false, new SpeechError(err && err.name === 'InvalidStateError' ? 'busy' : 'error')); }
  });
}

async function nativeListen({ lang, onStart }) {
  const SR = plugin('SpeechRecognition');
  if (!SR) throw new SpeechError('unsupported');
  const av = await SR.available().catch(() => ({ available: false }));
  if (!av.available) throw new SpeechError('unsupported');
  let perm = await SR.checkPermissions().catch(() => ({}));
  if (perm.speechRecognition !== 'granted') perm = await SR.requestPermissions().catch(() => ({}));
  if (perm.speechRecognition !== 'granted') throw new SpeechError('not-allowed');
  let stopped = false;
  const handle = { stop: () => { stopped = true; SR.stop().catch(() => {}); } };
  current = handle;
  try {
    if (onStart) onStart();
    // partialResults: false → start() answers with the final guesses once you stop talking.
    const r = await SR.start({ language: lang, maxResults: 3, partialResults: false, popup: false });
    if (stopped) throw new SpeechError('aborted');
    const alts = ((r && r.matches) || []).map(s => String(s).trim()).filter(Boolean);
    if (!alts.length) throw new SpeechError('no-speech');
    return alts;
  } catch (e) {
    if (e instanceof SpeechError) throw e;
    if (stopped) throw new SpeechError('aborted');
    const msg = String((e && (e.message || e.code)) || e).toLowerCase();
    throw new SpeechError(/permission|denied|not allowed/.test(msg) ? 'not-allowed'
      : /no match|didn.?t understand|no speech|timeout/.test(msg) ? 'no-speech'
      : /network/.test(msg) ? 'network'
      : /busy/.test(msg) ? 'busy' : 'error');
  } finally {
    if (current === handle) current = null;
  }
}

// ---------- Speaking ----------
let speaking = false;
export const isSpeaking = () => speaking;

function pickVoice(lang) {
  try {
    const vs = speechSynthesis.getVoices();
    const l = lang.toLowerCase(), base = l.slice(0, 2);
    return vs.find(v => v.lang.toLowerCase() === l) || vs.find(v => v.lang.toLowerCase().startsWith(base)) || null;
  } catch { return null; }
}

// Resolves when the sentence has been said (or could not be).
export async function speakText(text, lang) {
  if (!text) return;
  speaking = true;
  try {
    if (isNative()) {
      const TTS = plugin('TextToSpeech');
      if (!TTS) return;
      try { await TTS.stop(); } catch {}
      await TTS.speak({ text, lang, rate: 1.0, pitch: 1.0, volume: 1.0, category: 'playback', queueStrategy: 0 }).catch(e => console.warn('speak', e));
      return;
    }
    if (!('speechSynthesis' in window)) return;
    await new Promise((resolve) => {
      let guard = null;
      const done = () => { clearTimeout(guard); resolve(); };
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang;
        const v = pickVoice(lang);
        if (v) u.voice = v;
        u.onend = done;
        u.onerror = done;
        // Some browsers never say "end": stop waiting after a generous guess.
        guard = setTimeout(done, 2000 + text.length * 90);
        speechSynthesis.speak(u);
      } catch { done(); }
    });
  } finally {
    speaking = false;
  }
}

export function stopSpeaking() {
  if (isNative()) { const TTS = plugin('TextToSpeech'); if (TTS) TTS.stop().catch(() => {}); }
  else { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch {} }
  speaking = false;
}

// ---------- Wake word: listens again and again while the app is on screen ----------
let wake = null;
export const wakeRunning = () => !!wake;

// detect(text) → { rest } | null. isBusy() → true while the app itself is talking or listening.
export function startWakeLoop({ lang, detect, onWake, isBusy = () => false, onState = () => {} }) {
  stopWakeLoop();
  const me = { running: true };
  wake = me;
  (async () => {
    let failures = 0;
    onState('on');
    while (me.running) {
      if (document.hidden || isBusy() || speaking || current) { await sleep(700); continue; }
      try {
        me.listening = true;
        const alts = await listenOnce({ lang: lang() }).finally(() => { me.listening = false; });
        failures = 0;
        if (!me.running) break;
        for (const a of alts) {
          const w = detect(a);
          if (w) { await onWake(w.rest); break; }
        }
      } catch (e) {
        if (['not-allowed', 'service-not-allowed', 'unsupported', 'audio-capture', 'language-not-supported'].includes(e.code)) {
          me.running = false;
          onState('off', e.code);
          break;
        }
        if (!['no-speech', 'aborted', 'busy'].includes(e.code)) failures++;
        await sleep(failures > 3 ? 8000 : 400);
      }
    }
    if (wake === me) wake = null;
  })();
  return () => { me.running = false; };
}

export function stopWakeLoop() {
  if (!wake) return;
  const w = wake;
  w.running = false;
  wake = null;
  if (w.listening) stopListening();
}

// The wake loop's own listening gives way when the app needs the microphone.
export const wakeIsListening = () => !!(wake && wake.listening);
