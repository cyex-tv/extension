// Highlights: one colour per message (your name, then people, words, first messages, your own),
// an optional chime, and "words only" marks. A highlighted line is a tint over
// the whole line, never a bar on an edge. Everything is classes, attributes and our own nodes; the site's are never replaced.
import { textNodes, textOf } from '../../chat/render';
import { swap, unswap } from '../../chat/text';
import type { Feature, FeatureContext, MessageInfo } from '../types';
import { Alerts } from './alerts';
import { type LineTime, type Matcher, type Rules, type Verdict, compileRules, ownNames, ranges } from './match';
import { WhenSense } from './when';

const STYLE_ID = 'cyextv-highlights';
const CSS = `
[data-cyextv-line] { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); }
.cyextv-context { color: color-mix(in srgb, currentColor 60%, transparent); font-size: .75em; font-weight: 600; }
.cyextv-word { background: color-mix(in srgb, var(--cyextv-hl) 38%, transparent); color: inherit; border-radius: 2px; }
/* Kick: the row spans the whole list and is padded; the tint goes on the line's own rounded block
   (the one Kick tints on hover), so it lines up with Kick's hover and keeps its corners. */
#chatroom-messages [data-index][data-cyextv-line] { background: none; }
#chatroom-messages [data-index][data-cyextv-line] > div > div:first-child { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); }
@media (hover: hover) { #chatroom-messages [data-index][data-cyextv-line]:hover > div > div:first-child { background: color-mix(in srgb, var(--cyextv-hl) 26%, transparent); } }
#chatroom-messages [data-index] > .cyextv-context { padding: 2px 12px 0; }
/* Contrast themes drop tints: a highlighted line gets an even outline in the system colour. */
@media (forced-colors: active) {
  [data-cyextv-line]:not(#chatroom-messages [data-index]), #chatroom-messages [data-index][data-cyextv-line] > div > div:first-child { outline: 1px solid Highlight; outline-offset: -1px; }
  .cyextv-word { outline: 1px solid Highlight; }
}
`;

export function highlights(): Feature {
  /** The marked words: on stop the site's own text nodes go back in their place. */
  let marks: HTMLElement[] = [];
  let ctx: FeatureContext | null = null;
  let rules: Rules | null = null;
  let alerts: Alerts | null = null;
  let sense: WhenSense | null = null;
  let mine = new Set<string>();

  /** The words somebody wrote, with a gap for each of the site's own emotes: on Kick the sender can give one any name, and nobody reads it. */
  const said = (info: MessageInfo, message?: Element) => () => {
    if (info.parts) return info.parts.map((p) => (p.emote ? ' ' : p.text)).join('');
    const body = message && ctx?.site.body(message);
    return body ? textOf(body, () => ' ') : info.text;
  };

  const alert = (v: Verdict, info: MessageInfo, key: Element | string) =>
    alerts?.raise(v, info, key, (n, channel) => {
      if (v.kind === 'mention') n.notify('mention', channel, info, info.login === ctx!.site.self(ctx!.doc));
      else if (v.notify) n.notify('highlight', channel, info, mine.has(info.login!));
    });

  return {
    id: 'highlights',
    enabled: (s) => {
      const c = s.chat;
      const b = s.highlight.builtins;
      return c.mentions || c.firstMessages || c.ownMessages || c.highlights.length > 0 || c.people.length > 0 || b.replies.on || b.redeemed.on;
    },
    start(c) {
      ctx = c;
      rules = compileRules(c.settings.chat, c.site.self(c.doc), c.settings.highlight);
      sense = new WhenSense(c.doc, c.site, c.now);
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      alerts = new Alerts(c, [{ sound: true, show: true, notify: true }]);
      const style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      c.doc.head.append(style);
    },
    message(message, info) {
      if (!ctx || !rules || !sense) return;
      const channel = ctx.channel();
      if (info.login && mine.has(info.login)) sense.sawOwn(ctx.site.badges(message));
      const first = ctx.site.isFirst(message);
      const b = ctx.settings.highlight.builtins;
      const who = { ...info, said: said(info, message), replyTo: (b.replies.on && mine.size && ctx.site.replyTo?.(message)) || null, redeemed: (b.redeemed.on && ctx.site.isRedeemed?.(message)) || false };
      const v = rules.classify(who, first, sense.env(channel?.login ?? null, first));
      if (!v) return;
      const el = message as HTMLElement;
      el.dataset.cyextvHl = v.kind;
      el.style.setProperty('--cyextv-hl', v.color);
      if (!v.wordsOnly) el.dataset.cyextvLine = '';
      if (v.kind === 'first' && !message.querySelector(':scope > .cyextv-context')) {
        const row = ctx.doc.createElement('div');
        row.className = 'cyextv-context';
        row.textContent = 'First message';
        message.prepend(row);
      }
      if (v.wordsOnly && v.matcher) {
        const body = ctx.site.body(message);
        if (body) {
          marks.push(...markWords(body, ctx.site.skip, v.matcher, who.time));
          // Drop the ones chat has scrolled away.
          if (marks.length > 500) marks = marks.filter((m) => m.isConnected);
        }
      }
      if (info.told) return;
      alert(v, info, message);
    },
    heard(info) {
      if (!ctx || !rules || !sense) return;
      if (info.login && mine.has(info.login)) sense.sawOwn(info.badges);
      const v = rules.classify({ ...info, said: said(info) }, false, sense.env(ctx.channel()?.login ?? null, false));
      if (!v) return;
      info.taken = true;
      alert(v, info, info.id);
    },
    stop() {
      const doc = ctx?.doc;
      if (doc) {
        doc.getElementById(STYLE_ID)?.remove();
        doc.querySelectorAll<HTMLElement>('[data-cyextv-hl]').forEach((m) => {
          delete m.dataset.cyextvHl;
          delete m.dataset.cyextvLine;
          m.style.removeProperty('--cyextv-hl');
          m.querySelectorAll(':scope > .cyextv-context').forEach((r) => r.remove());
        });
      }
      // The exact text nodes the page gave us go back; nothing is merged or recreated.
      for (const m of marks) if (m.isConnected) unswap(m, textOf(m));
      marks = [];
      alerts?.close();
      alerts = null;
      rules = null;
      sense = null;
      ctx = null;
    },
  };
}

/** Wraps each match in `<mark class="cyextv-word">`, inside plain text nodes only. */
function markWords(body: Element, skip: string, re: Matcher, time?: LineTime): HTMLElement[] {
  const doc = body.ownerDocument;
  const done: HTMLElement[] = [];
  for (const node of textNodes(body, skip)) {
    const text = node.nodeValue ?? '';
    const found = ranges(re, text, time);
    if (!found.length) continue;
    const parts: (ChildNode | string)[] = [];
    let at = 0;
    for (const [a, b] of found) {
      parts.push(text.slice(at, a));
      const mark = doc.createElement('mark');
      mark.className = 'cyextv-word';
      mark.textContent = text.slice(a, b);
      parts.push(mark);
      done.push(mark);
      at = b;
    }
    swap(node, ...parts, text.slice(at));
  }
  return done;
}
