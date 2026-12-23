// Reading the link resolvers' answers, as cyex deck does: cyex's own (embed.cyex.app, a card in
// JSON) and Chatterino's public one (braize.pajlada.com, a tooltip in a small piece of HTML).
// Nothing here renders HTML: the tooltip is cut into plain text lines (bold kept as a flag), every
// string is cleaned and capped, and a picture is kept only when it is the resolver's own proxy
// address, so the page never loads a picture from the link's own host.

export const TITLE_MAX = 200;
export const TEXT_MAX = 400;
export const SITE_MAX = 80;
const LINES_MAX = 8;
/** Resolver answers are small; anything bigger is refused. */
export const ANSWER_MAX = 256 * 1024;

export const CYEX_RESOLVER = 'https://embed.cyex.app';
export const CHATTERINO_RESOLVER = 'https://braize.pajlada.com/chatterino/link_resolver';
export const CHATTERINO_THUMB = 'https://braize.pajlada.com/chatterino/thumbnail';

/** A part of a tooltip line. */
export type Piece = { text: string; bold: boolean };

export type Card = {
  site: string;
  title: string;
  /** Plain lines (Chatterino's tooltip, or cyex's subtitle and text). */
  lines: Piece[][];
  /** The resolver's proxy address of the picture, or empty. */
  picture: string;
  /** Where the link ends up, when the resolver says (https only). */
  finalUrl: string;
  nsfw: boolean;
};

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™' };

/** HTML character references in `s`, decoded; unknown ones stay as written, control characters never come out. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (all, ref: string) => {
    const r = ref.toLowerCase();
    if (r.startsWith('#')) {
      const n = r[1] === 'x' ? parseInt(r.slice(2), 16) : parseInt(r.slice(1), 10);
      if (!Number.isFinite(n) || n < 32 || (n >= 0x7f && n < 0xa0) || (n >= 0xd800 && n <= 0xdfff) || n > 0x10ffff) return '';
      return String.fromCodePoint(n);
    }
    return NAMED[r] ?? all;
  });
}

/** Control and direction-override characters out, white space collapsed, cut to `max` characters. */
export function cleanText(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩​-‏﻿]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : t;
}

const httpsOnly = (u: unknown): string => (typeof u === 'string' && u.startsWith('https://') && !/\s/.test(u) && u.length <= 2048 ? u : '');

/** A picture address cyex's resolver serves itself (`/v1/img?u=…`): the only kind its cards may carry. */
export function isCyexPicture(u: string): boolean {
  const prefix = `${CYEX_RESOLVER}/v1/img?u=`;
  return u.startsWith(prefix) && u.length > prefix.length && !/\s/.test(u);
}

/** Chatterino's picture proxy address for a picture, or empty when the picture isn't https. */
export function chatterinoPicture(raw: string): string {
  // The length first: the pattern is slow on a very long run of %20.
  if (raw.length > 4096) return '';
  const u = raw.trim().replace(/(?:%0[ad]|%20)+$/i, '');
  try {
    return httpsOnly(u) ? `${CHATTERINO_THUMB}/${encodeURIComponent(u)}` : '';
  } catch {
    return ''; // Half an emoji can't be encoded.
  }
}

/** Whether an address is one of the two resolvers' picture proxies (what the background may load). */
export const isResolverPicture = (u: string) => isCyexPicture(u) || (u.startsWith(`${CHATTERINO_THUMB}/https%3A`) && !/\s/.test(u));

/**
 * Chatterino's tooltip as lines: `<b>`/`<strong>` mark bold parts, `<br>`, `<li>`, `<div>` and
 * `<p>` start a line, `<hr>` is a divider (an empty line). Every other tag goes; its text stays.
 * One pass with indexOf, so a broken tooltip costs no more than its length.
 */
export function tooltipLines(html: string): Piece[][] {
  const out: Piece[][] = [[]];
  let bold = 0;
  let at = 0;
  const text = (s: string) => {
    const t = decodeEntities(s.replace(/[\r\n]/g, ''));
    if (!t) return;
    const line = out[out.length - 1]!;
    const last = line[line.length - 1];
    if (last && last.bold === bold > 0) last.text += t;
    else line.push({ text: t, bold: bold > 0 });
  };
  const newLine = () => {
    if (out[out.length - 1]!.length) out.push([]);
  };
  while (at < html.length) {
    const lt = html.indexOf('<', at);
    if (lt < 0) break;
    text(html.slice(at, lt));
    const gt = html.indexOf('>', lt);
    if (gt < 0) {
      at = html.length;
      break;
    }
    const tag = html.slice(lt + 1, gt).trim().toLowerCase();
    const closing = tag.startsWith('/');
    const name = tag.replace(/^\//, '').split(/[\s/]/)[0] ?? '';
    if (name === 'b' || name === 'strong') bold = closing ? Math.max(0, bold - 1) : bold + 1;
    else if (name === 'br' || name === 'li' || name === 'div' || name === 'p') newLine();
    else if (name === 'hr') {
      newLine();
      out.push([]);
    }
    at = gt + 1;
  }
  if (at < html.length) text(html.slice(at));
  // Trim each line, clean its parts, then keep single dividers between lines with text.
  const tidy: Piece[][] = [];
  for (const line of out) {
    const parts = line.map((p) => ({ text: cleanText(p.text, TEXT_MAX), bold: p.bold })).filter((p) => p.text);
    if (!parts.length && (!tidy.length || !tidy[tidy.length - 1]!.length)) continue;
    tidy.push(parts);
  }
  while (tidy.length && !tidy[tidy.length - 1]!.length) tidy.pop();
  return tidy.slice(0, LINES_MAX);
}

/** Chatterino's answer as a card, or null when it has nothing (status other than 200, nothing to show). */
export function parseChatterino(data: unknown): Card | null {
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.status !== 200) return null;
  let tooltip = '';
  try {
    tooltip = typeof o.tooltip === 'string' ? decodeURIComponent(o.tooltip.replace(/\+/g, '%2B')) : '';
  } catch {
    tooltip = '';
  }
  const lines = tooltipLines(tooltip.slice(0, ANSWER_MAX));
  const picture = typeof o.thumbnail === 'string' ? chatterinoPicture(o.thumbnail) : '';
  if (!lines.length && !picture) return null;
  // The first bold part is the title, as Chatterino draws it.
  const first = lines[0];
  const title = first && first.length === 1 && first[0]!.bold ? first[0]!.text : '';
  return { site: '', title: cleanText(title, TITLE_MAX), lines: title ? lines.slice(1) : lines, picture, finalUrl: httpsOnly(o.link), nsfw: false };
}

/**
 * cyex's answer (a v1 card) as a card. `null` means "ask Chatterino's resolver instead" (not a v1
 * card, or nothing in it); a 404 from cyex means "nothing to show" and is told apart by the caller.
 */
export function parseCyexCard(data: unknown): Card | null {
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.v !== 1) return null;
  const title = cleanText(o.title, TITLE_MAX);
  const subtitle = cleanText(o.subtitle, TITLE_MAX);
  const text = cleanText(o.text, TEXT_MAX);
  const thumb = typeof o.thumbnail === 'string' && isCyexPicture(o.thumbnail) ? o.thumbnail : '';
  if (!title && !subtitle && !text && !thumb) return null;
  const lines: Piece[][] = [subtitle, text].filter(Boolean).map((t) => [{ text: t, bold: false }]);
  return { site: cleanText(o.site, SITE_MAX), title, lines, picture: thumb, finalUrl: httpsOnly(o.finalUrl), nsfw: o.nsfw === true };
}
