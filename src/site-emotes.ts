// Twitch's own emotes for the emote menu: the protocol between the content script and the
// page-world script (src/main/site-emotes.ts). The page script asks Twitch which emote sets you
// can use in this channel, through the page's own GraphQL client, as in src/modlogs.ts: we never
// see, copy or send a token. Both directions are DOM events on `document` with a JSON string as
// `detail`; anything on the page can send them, so the content script takes only checked ids,
// short codes and plain names, and builds every picture address itself.
import { DIGITS, EMOTE_ID, RID, cleanText } from './modlogs';

/** Content script to page: "the emotes I can use in this channel". */
export const SITE_EMOTES_REQUEST = 'cyextv:site-emotes';
/** Page to content script: the answer, matched by `rid`. */
export const SITE_EMOTES_REPLY = 'cyextv:site-emotes-reply';

export type SiteEmote = { id: string; name: string };
/** One of Twitch's emote sets; `owner` is the channel it belongs to, null for Twitch's own. */
export type SiteEmoteSet = { owner: { id: string; name: string } | null; emotes: SiteEmote[] };

export type SiteEmotesRequest = { rid: string; channelID: string };
export type SiteEmotesReply = { rid: string; ok: true; sets: SiteEmoteSet[] } | { rid: string; ok: false };

export const MAX_SETS = 2000;
export const MAX_EMOTES = 20000;
/** An emote's code as typed in chat: printable, no spaces. */
const CODE = /^[\x21-\x7e]{1,60}$/;

/**
 * Twitch sends its 14 classic smilies as patterns (`\:-?\)`); these are the codes to type, by
 * emote id. Other pattern emotes are left out.
 */
const SMILIES: Record<string, string> = {
  '1': ':)', '2': ':(', '3': ':D', '4': '>(', '5': ':|', '6': 'O_o', '7': 'B)',
  '8': ':O', '9': '<3', '10': ':/', '11': ';)', '12': ':P', '13': ';P', '14': 'R)',
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readEmote(v: unknown): SiteEmote | null {
  if (!isObj(v) || typeof v.id !== 'string' || !EMOTE_ID.test(v.id)) return null;
  if (v.type === 'SMILIES') return SMILIES[v.id] ? { id: v.id, name: SMILIES[v.id]! } : null;
  return typeof v.token === 'string' && CODE.test(v.token) && !v.token.includes('\\') ? { id: v.id, name: v.token } : null;
}

/** The picture of a Twitch emote, from its checked id. `still` asks for the unmoving one. */
export function siteEmoteUrl(id: string, scale: 1 | 2, still: boolean): string {
  return EMOTE_ID.test(id) ? `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${still ? 'static' : 'default'}/dark/${scale}.0` : '';
}

/** The page's reply, checked field by field; null when it isn't one. */
export function readSiteEmotes(detail: unknown): SiteEmotesReply | null {
  if (typeof detail !== 'string' || detail.length > 4_000_000) return null;
  let v: unknown;
  try {
    v = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.rid !== 'string' || !RID.test(v.rid)) return null;
  if (v.ok !== true || !Array.isArray(v.sets)) return { rid: v.rid, ok: false };
  const sets: SiteEmoteSet[] = [];
  const seen = new Set<string>();
  let left = MAX_EMOTES;
  for (const s of v.sets.slice(0, MAX_SETS)) {
    if (!isObj(s) || !Array.isArray(s.emotes) || left <= 0) continue;
    const o = isObj(s.owner) ? s.owner : null;
    const name = o && typeof o.name === 'string' ? cleanText(o.name).trim().slice(0, 50) : '';
    const owner = o && typeof o.id === 'string' && DIGITS.test(o.id) && name ? { id: o.id, name } : null;
    const emotes: SiteEmote[] = [];
    for (const raw of s.emotes.slice(0, left)) {
      const e = readEmote(raw);
      if (!e || seen.has(e.id)) continue;
      seen.add(e.id);
      emotes.push(e);
    }
    left -= emotes.length;
    if (emotes.length) sets.push({ owner, emotes });
  }
  return { rid: v.rid, ok: true, sets };
}

/** The content script's request, checked by the page script. */
export function readSiteEmotesRequest(detail: unknown): SiteEmotesRequest | null {
  if (typeof detail !== 'string' || detail.length > 200) return null;
  let v: unknown;
  try {
    v = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.rid !== 'string' || !RID.test(v.rid)) return null;
  if (typeof v.channelID !== 'string' || !DIGITS.test(v.channelID)) return null;
  return { rid: v.rid, channelID: v.channelID };
}

let seq = 0;

/** Asks the page script (content-script side); null when no well-formed answer comes in time. */
export function askSiteEmotes(doc: Document, channelID: string, timeoutMs = 8000): Promise<SiteEmoteSet[] | null> {
  const rid = `e${Date.now().toString(36)}${(seq++).toString(36)}`.slice(0, 24);
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: SiteEmoteSet[] | null) => {
      if (done) return;
      done = true;
      doc.removeEventListener(SITE_EMOTES_REPLY, onReply);
      clearTimeout(timer);
      resolve(r);
    };
    const onReply = (e: Event) => {
      const r = readSiteEmotes((e as CustomEvent<unknown>).detail);
      if (r && r.rid === rid) finish(r.ok ? r.sets : null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    doc.addEventListener(SITE_EMOTES_REPLY, onReply);
    const Ev = (doc.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
    doc.dispatchEvent(new Ev(SITE_EMOTES_REQUEST, { detail: JSON.stringify({ rid, channelID }) }));
  });
}
