// Language. The whole app speaks Greek or English.
// Settings → appLang: 'el', 'en' or 'auto' (= the voice language, else the browser's language).

export function voiceLang(settings) {
  if (settings && settings.voiceLang && settings.voiceLang !== 'auto') return settings.voiceLang;
  // Voice on "automatic" follows the app language when one is chosen.
  if (settings && settings.appLang === 'el') return 'el-GR';
  if (settings && settings.appLang === 'en') return 'en-US';
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const langs = (nav && (nav.languages && nav.languages.length ? nav.languages : [nav.language])) || ['en-US'];
  return langs.some(l => /^el/i.test(l || '')) ? 'el-GR' : 'en-US';
}

export const uiLang = (settings) => {
  const a = settings && settings.appLang;
  if (a === 'el' || a === 'en') return a;
  return /^el/i.test(voiceLang(settings)) ? 'el' : 'en';
};

// tr(settings, 'Ελληνικά', 'English')
export const tr = (settings, el, en) => uiLang(settings) === 'el' ? el : en;

// The app's current settings, so any module can translate with t('Ελληνικά', 'English').
let current = null;
export function setI18nSettings(settings) {
  current = settings;
  if (typeof document !== 'undefined') document.documentElement.lang = uiLang(settings);
}
export const t = (el, en) => tr(current, el, en);
export const locale = () => uiLang(current) === 'el' ? 'el-GR' : 'en-GB';
// Greek or English plural: plural(n, 'τιμολόγιο', 'τιμολόγια', 'invoice', 'invoices')
export const plural = (n, el1, elN, en1, enN) => t(n === 1 ? el1 : elN, n === 1 ? en1 : enN);
