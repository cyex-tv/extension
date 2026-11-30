// Emote changes (cyex deck's "Show emote changes"): a line in chat when a channel adds, removes or
// renames an emote. The live sockets (cyex.tv, 7TV) make the app reload the channel's sets; the
// app compares each provider's set before and after and sends what changed here. BTTV and FFZ
// have no socket of ours, so their changes show when such a reload happens. The line is our own
// node after the site's last line; the site never draws or trims it, so the oldest few go.
import type { EmoteSet, ProviderId } from '../../providers/types';
import type { Feature, FeatureContext } from '../types';

export const EMOTE_CHANGES_EVENT = 'cyextv:emote-changes';
const LINE = 'cyextv-emote-change';
const STYLE_ID = 'cyextv-emote-changes';
/** Names listed per kind of change; the rest are counted. */
export const NAMES_SHOWN = 8;
/** Our lines kept in chat at most; older ones go. */
export const LINES_KEPT = 20;

const LABEL: Record<ProviderId, string> = { cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };

export type EmoteChange = { provider: ProviderId; added: string[]; removed: string[]; renamed: [string, string][] };

/** What changed between two loads of a channel's set (by emote id), or null when nothing did. */
export function emoteChange(before: EmoteSet, after: EmoteSet): EmoteChange | null {
  const old = new Map(before.emotes.map((e) => [e.id, e.name]));
  const now = new Map(after.emotes.map((e) => [e.id, e.name]));
  const added = [...now].filter(([id]) => !old.has(id)).map(([, n]) => n);
  const removed = [...old].filter(([id]) => !now.has(id)).map(([, n]) => n);
  const renamed = [...now].flatMap(([id, n]): [string, string][] => (old.has(id) && old.get(id) !== n ? [[old.get(id)!, n]] : []));
  return added.length || removed.length || renamed.length ? { provider: after.provider, added, removed, renamed } : null;
}

const list = (names: string[]) => (names.length > NAMES_SHOWN ? `${names.slice(0, NAMES_SHOWN).join(', ')} and ${names.length - NAMES_SHOWN} more` : names.join(', '));

/** The line's words: "7TV: added catJAM, removed Foo, renamed Bar to Baz." */
export function changeText(c: EmoteChange): string {
  const parts: string[] = [];
  if (c.added.length) parts.push(`added ${list(c.added)}`);
  if (c.removed.length) parts.push(`removed ${list(c.removed)}`);
  if (c.renamed.length) parts.push(`renamed ${list(c.renamed.map(([a, b]) => `${a} to ${b}`))}`);
  return `${LABEL[c.provider] ?? c.provider} emotes: ${parts.join('; ')}.`;
}

const CSS = `.${LINE}{padding:4px 20px;font-size:12px;line-height:1.5;color:color-mix(in srgb,currentColor 65%,transparent);overflow-wrap:anywhere}`;

export function emoteChanges(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  const lines: HTMLElement[] = [];

  const onChange = (e: Event) => {
    const c = (e as CustomEvent<EmoteChange>).detail;
    if (!ctx || !c || !Array.isArray(c.added)) return;
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return;
    const line = ctx.doc.createElement('div');
    line.className = LINE;
    line.setAttribute('data-cyextv', '');
    line.setAttribute('role', 'note');
    line.textContent = changeText(c);
    list.append(line);
    lines.push(line);
    while (lines.length > LINES_KEPT) lines.shift()!.remove();
  };

  return {
    id: 'emoteChanges',
    enabled: (s) => s.chat.emoteChanges,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      c.doc.addEventListener(EMOTE_CHANGES_EVENT, onChange);
    },
    stop() {
      ctx?.doc.removeEventListener(EMOTE_CHANGES_EVENT, onChange);
      // The lines stay: they are what happened in this chat.
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
