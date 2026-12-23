// Highlights: one colour per message (your name, then people, words, first messages, your own),
// an optional chime, and "words only" marks. Looks follow cyex deck: a tinted line with a bar on
// its left edge. Everything is classes, attributes and our own nodes; the site's are never replaced.
import { textNodes } from '../../chat/render';
import type { Feature, FeatureContext } from '../types';
import { CHIME_WARMUP_MS, Chime } from './chime';
import { Inbox } from './inbox';
import { MentionNotifier } from '../notify/mentions';
import { type Matcher, type Rules, compileRules, ownNames, ranges } from './match';
import { WhenSense, isSilent } from './when';

const STYLE_ID = 'cyextv-highlights';
const CSS = `
[data-cyextv-line] { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); box-shadow: inset 3px 0 var(--cyextv-hl); }
.cyextv-context { color: color-mix(in srgb, currentColor 60%, transparent); font-size: .75em; font-weight: 600; }
.cyextv-word { background: color-mix(in srgb, var(--cyextv-hl) 38%, transparent); color: inherit; border-radius: 2px; }
/* Kick: the row spans the whole list and is padded; the tint goes on the line's own rounded block
   (the one Kick tints on hover), so it lines up with Kick's hover and keeps its corners. */
#chatroom-messages [data-index][data-cyextv-line] { background: none; box-shadow: none; }
#chatroom-messages [data-index][data-cyextv-line] > div > div:first-child { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); box-shadow: inset 3px 0 var(--cyextv-hl); }
@media (hover: hover) { #chatroom-messages [data-index][data-cyextv-line]:hover > div > div:first-child { background: color-mix(in srgb, var(--cyextv-hl) 26%, transparent); } }
#chatroom-messages [data-index] > .cyextv-context { padding: 2px 12px 0; }
/* Contrast themes drop shadows and tints: a highlighted line keeps a rail in the system colour. */
@media (forced-colors: active) {
  [data-cyextv-line]:not(#chatroom-messages [data-index]), #chatroom-messages [data-index][data-cyextv-line] > div > div:first-child { border-inline-start: 3px solid Highlight; margin-inline-start: -3px; } /* the rail sits in the margin: text stays in line with other lines */
  .cyextv-word { outline: 1px solid Highlight; }
}
`;

/**
 * Messages already sent to the inbox. A settings change starts the app over and every line on the
 * page is judged again; a mention that was listed once stays listed once.
 */
const inboxed = new WeakSet<Element>();

/** One text node that was split into plain and marked pieces: the original goes back on stop. */
type Split = { original: Text; pieces: Node[] };

export function highlights(): Feature {
  let splits: Split[] = [];
  let ctx: FeatureContext | null = null;
  let rules: Rules | null = null;
  let chime: Chime | null = null;
  let startedAt = 0;
  let inbox: Inbox | null = null;
  let notifier: MentionNotifier | null = null;
  let sense: WhenSense | null = null;
  let mine = new Set<string>();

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
      startedAt = c.now();
      inbox = c.settings.chat.mentionsInbox && c.local ? new Inbox(c.local) : null;
      notifier = c.settings.notify.mentions && c.send ? new MentionNotifier(c.doc, c.settings.notify, c.send, c.now) : null;
      chime = new Chime(c.doc, c.now, c.settings.chat.sound, c.settings.chat.volume);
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
      const who = { ...info, replyTo: ctx.site.replyTo?.(message) ?? null, redeemed: ctx.site.isRedeemed?.(message) ?? false };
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
          splits.push(...markWords(body, ctx.site.skip, v.matcher));
          // Drop the ones chat has scrolled away.
          if (splits.length > 500) splits = splits.filter((x) => x.pieces[0]?.isConnected);
        }
      }
      // Silent chats (deck's): no sound and no notification there.
      const silent = isSilent(ctx.settings.highlight.muted, channel?.login ?? null);
      // History lines and the backlog (at 0) never chime.
      if (v.sound && !silent && info.at > 0 && ctx.now() - startedAt >= CHIME_WARMUP_MS) chime?.play();
      // Only live ones, not the backlog already on the page at load. Your name always goes to the
      // list; other rules when they say so.
      if (v.show && inbox && info.at > 0 && info.login && channel && !inboxed.has(message)) {
        inboxed.add(message);
        inbox.add({ platform: channel.platform, channel: channel.login, login: info.login, text: info.text, at: info.at });
      }
      // Lines that arrived before this start and are judged again (Kick learning who you are) had their chance: no second alert.
      if (!silent && notifier && info.login && channel && info.at >= startedAt) {
        if (v.kind === 'mention') notifier.mention(channel, info, info.login === ctx.site.self(ctx.doc));
        else if (v.notify) notifier.highlight(channel, info, mine.has(info.login));
      }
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
      for (const { original, pieces } of splits) {
        const first = pieces[0];
        if (first?.parentNode) first.parentNode.insertBefore(original, first);
        for (const n of pieces) n.parentNode?.removeChild(n);
      }
      splits = [];
      chime?.close();
      chime = null;
      inbox?.close();
      inbox = null;
      notifier = null;
      rules = null;
      sense = null;
      ctx = null;
    },
  };
}

/** Wraps each match in `<mark class="cyextv-word">`, inside plain text nodes only. */
function markWords(body: Element, skip: string, re: Matcher): Split[] {
  const doc = body.ownerDocument;
  const done: Split[] = [];
  for (const node of textNodes(body, skip)) {
    const text = node.nodeValue ?? '';
    const found = ranges(re, text);
    if (!found.length) continue;
    const frag = doc.createDocumentFragment();
    const pieces: Node[] = [];
    let at = 0;
    for (const [a, b] of found) {
      if (a > at) pieces.push(doc.createTextNode(text.slice(at, a)));
      const mark = doc.createElement('mark');
      mark.className = 'cyextv-word';
      mark.textContent = text.slice(a, b);
      pieces.push(mark);
      at = b;
    }
    if (at < text.length) pieces.push(doc.createTextNode(text.slice(at)));
    frag.append(...pieces);
    node.replaceWith(frag);
    done.push({ original: node, pieces });
  }
  return done;
}
