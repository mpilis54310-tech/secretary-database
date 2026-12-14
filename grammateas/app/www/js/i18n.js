// Language. New screens (computer link, official invoices, calls) speak Greek or English;
// the app follows the language chosen in Settings → Voice commands ("auto" = the phone's language).

export function voiceLang(settings) {
  if (settings && settings.voiceLang && settings.voiceLang !== 'auto') return settings.voiceLang;
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const langs = (nav && (nav.languages && nav.languages.length ? nav.languages : [nav.language])) || ['en-US'];
  return langs.some(l => /^el/i.test(l || '')) ? 'el-GR' : 'en-US';
}

export const uiLang = (settings) => /^el/i.test(voiceLang(settings)) ? 'el' : 'en';

// tr(settings, 'Ελληνικά', 'English')
export const tr = (settings, el, en) => uiLang(settings) === 'el' ? el : en;
