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
// Why it used to sound bad, and what is done about it here:
//  • the first voice of the language was taken, often the robotic one → the clearest voice is chosen
//    (natural/neural/online voices first), or the one the person picked in Settings;
//  • with no voice for the language, the browser read Greek with an English voice → we don't speak
//    gibberish: noVoiceFor() lets the app show the text and say how to add the voice;
//  • Chrome cuts long sentences off after ~15 seconds → the text is said one sentence at a time;
//  • the voices list arrives late on first use → we wait for it;
//  • speak() right after cancel() is sometimes dropped → a short pause between them.
let speaking = false, token = 0;
export const isSpeaking = () => speaking;

let opts = { voiceName: '', rate: 1 };
export function setVoiceOptions(o = {}) {
  opts = { voiceName: o.voiceName || '', rate: Math.min(1.5, Math.max(0.6, Number(o.rate) || 1)) };
}

function voicesReady() {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); speechSynthesis.removeEventListener('voiceschanged', done); resolve(speechSynthesis.getVoices()); };
    const t = setTimeout(done, 1500);
    speechSynthesis.addEventListener('voiceschanged', done);
  });
}

// Higher is clearer. Exported for tests.
export function voiceScore(v, lang) {
  const l = String(lang || '').toLowerCase(), base = l.slice(0, 2), vl = String(v.lang || '').toLowerCase().replace('_', '-');
  if (!vl.startsWith(base)) return -1;
  let s = vl === l ? 20 : 10;
  const n = String(v.name || '');
  if (/natural|neural|online|wavenet/i.test(n)) s += 40;
  if (/google/i.test(n)) s += 25;
  if (/premium|enhanced|siri/i.test(n)) s += 20;
  if (/compact|espeak|novelty|whisper|bad news|bells|boing|bubbles|cellos|jester|organ|trinoids|zarvox|albert|fred|junior|ralph/i.test(n)) s -= 30;
  return s;
}

// The voices for a language, clearest first: [{ name, lang, best }]
export async function listVoices(lang) {
  const vs = await voicesReady();
  return vs.map(v => ({ v, s: voiceScore(v, lang) })).filter(x => x.s >= 0).sort((a, b) => b.s - a.s)
    .map((x, i) => ({ name: x.v.name, lang: x.v.lang, best: i === 0 }));
}

async function pickVoice(lang) {
  const vs = await voicesReady();
  const base = String(lang).slice(0, 2).toLowerCase();
  if (opts.voiceName) {
    const mine = vs.find(v => v.name === opts.voiceName && v.lang.toLowerCase().startsWith(base));
    if (mine) return mine;
  }
  let best = null, bs = -1;
  for (const v of vs) { const s = voiceScore(v, lang); if (s > bs) { bs = s; best = v; } }
  return best;
}

// True when this browser has no voice at all for the language (e.g. Windows without the Greek voice).
export async function noVoiceFor(lang) {
  if (isNative() || !('speechSynthesis' in window)) return false;
  const vs = await voicesReady();
  return vs.length > 0 && !vs.some(v => voiceScore(v, lang) >= 0);
}

// Sentences of a comfortable length, so no browser cuts them off. Exported for tests.
export function splitForSpeech(text, max = 200) {
  const out = [];
  const sentences = String(text).replace(/\s+/g, ' ').trim().split(/(?<=[.!?;…:])\s+/);
  for (const s of sentences) {
    if (s.length <= max) { if (s) out.push(s); continue; }
    let cur = '';
    for (const part of s.split(/(?<=,)\s+/)) {
      if (cur && (cur + ' ' + part).length > max) { out.push(cur); cur = part; } else cur = cur ? cur + ' ' + part : part;
    }
    while (cur.length > max) { const cut = cur.lastIndexOf(' ', max); const at = cut > 40 ? cut : max; out.push(cur.slice(0, at)); cur = cur.slice(at).trim(); }
    if (cur) out.push(cur);
  }
  return out;
}

function speakOne(text, lang, voice) {
  return new Promise((resolve) => {
    let guard = null, keep = null;
    const done = () => { clearTimeout(guard); clearInterval(keep); resolve(); };
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice ? voice.lang : lang;
      if (voice) u.voice = voice;
      u.rate = opts.rate;
      u.pitch = 1;
      u.volume = 1;
      u.onend = done;
      u.onerror = done;
      // Some browsers never say "end": stop waiting after a generous guess.
      guard = setTimeout(done, 3000 + text.length * 110 / opts.rate);
      // Chrome pauses long speech by itself; a nudge keeps it going.
      keep = setInterval(() => { try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch {} }, 5000);
      speechSynthesis.speak(u);
    } catch { done(); }
  });
}

// ---------- Natural voice: Azure Neural (optional) ----------
// A real human-sounding voice instead of the system's. Needs a Speech resource key from the Azure
// portal; the text being read is sent to Microsoft to be turned into sound. Anything that goes
// wrong (no internet, wrong key, used-up quota) falls back to the browser's own voice.
export const AZURE_VOICES = {
  el: [{ name: 'el-GR-AthinaNeural', el: 'Αθηνά (γυναίκα)', en: 'Athina (female)' }, { name: 'el-GR-NestorasNeural', el: 'Νέστορας (άντρας)', en: 'Nestoras (male)' }],
  en: [{ name: 'en-US-AvaMultilingualNeural', el: 'Ava (γυναίκα, US)', en: 'Ava (female, US)' }, { name: 'en-US-AndrewMultilingualNeural', el: 'Andrew (άντρας, US)', en: 'Andrew (male, US)' },
    { name: 'en-GB-SoniaNeural', el: 'Sonia (γυναίκα, UK)', en: 'Sonia (female, UK)' }, { name: 'en-GB-RyanNeural', el: 'Ryan (άντρας, UK)', en: 'Ryan (male, UK)' }],
};
let azure = null; // { key, region, voices: { el, en } }
let azureFailed = null; // the reason the last try failed, for Settings
export const azureProblem = () => azureFailed;
export function setAzure(cfg) {
  // The region becomes part of a web address: only plain letters and digits (anti-hack).
  azure = cfg && cfg.key && cfg.region && /^[a-z0-9]{3,30}$/i.test(String(cfg.region).trim()) && /^[A-Za-z0-9]{16,128}$/.test(String(cfg.key).trim()) ? { key: String(cfg.key).trim(), region: String(cfg.region).trim().toLowerCase(), voices: cfg.voices || {} } : null;
  azureFailed = null;
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function azureSsml(text, lang, voice, rate = 1) {
  const pct = Math.round((rate - 1) * 100);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xml(lang)}"><voice name="${xml(voice)}">`
    + `<prosody rate="${pct >= 0 ? '+' : ''}${pct}%">${xml(text)}</prosody></voice></speak>`;
}

const audioCache = new Map(); // same sentence again (e.g. the test) → no new request
async function azureAudio(text, lang) {
  const base = lang.slice(0, 2).toLowerCase() === 'el' ? 'el' : 'en';
  const voice = (azure.voices && azure.voices[base]) || AZURE_VOICES[base][0].name;
  const ckey = `${voice}|${opts.rate}|${text}`;
  if (audioCache.has(ckey)) return audioCache.get(ckey);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  let res;
  try {
    res = await fetch(`https://${encodeURIComponent(azure.region)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Ocp-Apim-Subscription-Key': azure.key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3' },
      body: azureSsml(text, voice.slice(0, 5), voice, opts.rate),
    });
  } finally { clearTimeout(timer); }
  if (!res.ok) {
    const e = new Error('azure ' + res.status);
    e.status = res.status;
    throw e;
  }
  const url = URL.createObjectURL(await res.blob());
  audioCache.set(ckey, url);
  if (audioCache.size > 40) { const [k, u] = audioCache.entries().next().value; audioCache.delete(k); URL.revokeObjectURL(u); }
  return url;
}

let audioEl = null, audioDone = null;
export const azureOn = () => !!azure;
function playUrl(url, mine) {
  return new Promise((resolve, reject) => {
    if (mine !== token) return resolve();
    const a = audioEl = new Audio(url);
    audioDone = resolve; // stopSpeaking() ends the wait
    a.onended = () => resolve();
    a.onerror = () => reject(new Error('audio'));
    a.play().catch(reject);
  });
}

// Pieces of a few sentences: the first is short so the voice starts quickly; the next ones are
// fetched while the earlier ones play.
function azurePieces(text) {
  const out = [];
  let cur = '';
  for (const s of splitForSpeech(text, 400)) {
    const limit = out.length ? 450 : 160;
    if (cur && (cur + ' ' + s).length > limit) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

async function speakAzure(text, lang, mine) {
  const pieces = azurePieces(text);
  const pending = pieces.map(() => null);
  const get = (i) => (pending[i] = pending[i] || azureAudio(pieces[i], lang));
  get(0);
  for (let i = 0; i < pieces.length; i++) {
    if (mine !== token) return;
    try {
      const url = await get(i);
      if (i + 1 < pieces.length) get(i + 1).catch(() => {});
      await playUrl(url, mine);
    } catch (e) {
      e.rest = pieces.slice(i).join(' '); // what is still to be said
      throw e;
    }
  }
}

export function azureErrorText(err, el = true) {
  const s = err && err.status;
  if (s === 401 || s === 403) return el ? 'Λάθος key ή περιοχή (region) Azure.' : 'Wrong Azure key or region.';
  if (s === 429) return el ? 'Τελείωσε το όριο του Azure για τώρα.' : 'The Azure limit is used up for now.';
  if (err && err.name === 'AbortError') return el ? 'Το Azure άργησε πολύ να απαντήσει.' : 'Azure took too long to answer.';
  if (err && /audio|play|NotAllowed/i.test(String(err.message || err.name))) return el ? 'Ο browser δεν άφησε να παίξει ο ήχος.' : 'The browser didn’t allow the sound to play.';
  return el ? 'Δεν έγινε σύνδεση με το Azure (internet;).' : 'Could not reach Azure (internet?).';
}

// For Settings: does this key work? Resolves to null if it does, or the error.
export async function testAzure(cfg, lang) {
  const keep = azure;
  setAzure(cfg);
  if (!azure) { azure = keep; return Object.assign(new Error('bad key format'), { status: 401 }); }
  try { await azureAudio(lang.startsWith('el') ? 'Γεια σου.' : 'Hello.', lang); return null; } catch (e) { return e; } finally { azure = keep; }
}

// Resolves when everything has been said (or could not be, or was stopped).
export async function speakText(text, lang) {
  if (!text) return;
  const mine = ++token;
  speaking = true;
  try {
    if (azure) {
      try {
        if (audioEl) { try { audioEl.pause(); } catch {} }
        await speakAzure(text, lang, mine);
        azureFailed = null;
        return;
      } catch (e) {
        if (mine !== token) return;
        azureFailed = e;
        console.warn('azure voice, using the browser voice instead:', e);
        text = e.rest || text; // the device's voice goes on from where it stopped
        if (!isNative() && await noVoiceFor(lang)) return;
      }
    }
    if (isNative()) {
      const TTS = plugin('TextToSpeech');
      if (!TTS) return;
      try { await TTS.stop(); } catch {}
      for (const part of splitForSpeech(text, 400)) {
        if (mine !== token) return;
        await TTS.speak({ text: part, lang, rate: opts.rate, pitch: 1.0, volume: 1.0, category: 'playback', queueStrategy: 1 }).catch(e => console.warn('speak', e));
      }
      return;
    }
    if (!('speechSynthesis' in window)) return;
    const voice = await pickVoice(lang);
    if (!voice && await noVoiceFor(lang)) return; // better silence than another language's voice
    try { speechSynthesis.cancel(); } catch {}
    await sleep(80);
    for (const part of splitForSpeech(text)) {
      if (mine !== token) return;
      await speakOne(part, lang, voice);
      if (mine !== token) return;
      await sleep(120); // a breath between sentences
    }
  } finally {
    if (mine === token) speaking = false;
  }
}

export function stopSpeaking() {
  token++;
  if (audioEl) { try { audioEl.pause(); } catch {} audioEl = null; }
  if (audioDone) { audioDone(); audioDone = null; }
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
