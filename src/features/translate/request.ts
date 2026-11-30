// Translation through Google Translate's free web endpoint (no key), as cyex deck does. One
// message a request, cut to 1200 characters; the answer is read as plain text.
import { TRANSLATE_LANGUAGES } from '../../settings';

export const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
export const TRANSLATE_MAX = 1200;

/** The language to translate into: the setting, else the browser's (as Google names it), else English. */
export function targetLanguage(setting: string, browser: readonly string[]): string {
  const known = TRANSLATE_LANGUAGES.map(([code]) => code).filter(Boolean);
  if (setting && known.includes(setting)) return setting;
  for (const raw of browser) {
    const tag = raw.trim();
    const exact = known.find((k) => k.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    const base = tag.split('-')[0]!.toLowerCase();
    if (base === 'zh') return /tw|hk|mo|hant/i.test(tag) ? 'zh-TW' : 'zh-CN';
    if (base === 'nb' || base === 'nn') return 'no';
    if (base === 'iw') return 'he';
    if (known.includes(base)) return base;
  }
  return 'en';
}

/** The request for one message; null when there is nothing to translate. */
export function translateUrl(text: string, to: string): string | null {
  const t = [...text.replace(/\s+/g, ' ').trim()].slice(0, TRANSLATE_MAX).join('');
  if (!t || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(to)) return null;
  const q = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: to, dt: 't', q: t });
  return `${TRANSLATE_URL}?${q}`;
}

export type Translation = { text: string; from: string };

/** Google's answer: `[[["translated","original",…],…],null,"de",…]`. Null when it isn't that shape. */
export function readTranslation(data: unknown): Translation | null {
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  const text = (data[0] as unknown[])
    .map((part) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
    .join('')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '')
    .trim()
    .slice(0, 4000);
  if (!text) return null;
  const from = typeof data[2] === 'string' && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(data[2]) ? data[2] : '';
  return { text, from };
}

/** A language code's English name ("de" → "German"), or the code itself. */
export function languageName(code: string): string {
  const listed = TRANSLATE_LANGUAGES.find(([c]) => c === code)?.[1];
  if (listed) return listed;
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
