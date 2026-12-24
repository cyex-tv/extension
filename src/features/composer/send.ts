// What happens when you press Enter in the message box or click Send, before the site sends it:
// - your custom commands (`/name ...`) are expanded first, and only the expansion is sent;
// - Ctrl+Enter (Cmd+Enter) sends and keeps the text in the box, for saying it again;
// - "Bypass duplicate message warning" (Twitch, off by default): Twitch turns down a message identical
//   to the one you sent less than 30 seconds ago. Only then, the message gets a space and the
//   invisible tag character U+E0000 at its end, so Twitch sees a different message while people
//   see the same one (the next repeat goes without it again). cyex.tv's own "Remove invisible
//   characters" takes it off for everyone using the extension.
// Text goes through the site's own box and send (moderation/send.ts), as if typed.
import { boxText, holdBox, holdWhileSent, sendClicked, sendLater } from '../moderation/send';
import type { Feature, FeatureContext } from '../types';
import { expandTyped } from './commands';
import { type LocalLists, localLists } from './lists';

/** Twitch's window for refusing the same message twice. */
export const DUPLICATE_MS = 30_000;
export const BYPASS = ' \u{E0000}';

/** The message to send instead of `text` so Twitch doesn't refuse it as the same as `last`. */
export function varied(text: string, last: { text: string; at: number } | null, now: number): string {
  if (!last || now - last.at >= DUPLICATE_MS) return text;
  const bare = (t: string) => (t.endsWith(BYPASS) ? t.slice(0, -BYPASS.length) : t);
  if (bare(text) !== bare(last.text)) return text;
  // Alternate: with the mark when the last one went without, and the other way round.
  return last.text.endsWith(BYPASS) ? bare(text) : `${bare(text)}${BYPASS}`;
}

/** `keep` is back in the box by then. */
const KEEP_MS = 250;

type Later = (fn: () => void, ms: number) => void;

export function composerSend(lists: LocalLists = localLists, later: Later = (fn, ms) => void setTimeout(fn, ms)): Feature {
  let ctx: FeatureContext | null = null;
  let last: { text: string; at: number } | null = null;

  /** Puts `text` in the box, sends it on the next frame, then puts `keep` back (when given). */
  const send = (box: HTMLElement, text: string, keep: string | null) => {
    if (!ctx) return;
    const session = ctx;
    last = { text, at: ctx.now() };
    // No mod command takes the box, and this for a draft, before it went (and `keep` is back).
    const free = holdBox(session.doc);
    sendLater(session.doc, session.site, box, text, keep, later, () => ctx === session, (pressed) => {
      if (pressed && keep) return later(free, KEEP_MS);
      if (pressed) holdWhileSent(session.doc, box, text, later);
      free();
    });
  };

  /** The site's send button: the same as Enter. */
  const onClick = (e: MouseEvent) => {
    const box = ctx && !e.defaultPrevented ? sendClicked(e, ctx.doc, ctx.site) : null;
    if (box) go(e, box, false);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!ctx || e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || (e as KeyboardEvent & { cyextv?: boolean }).cyextv || e.defaultPrevented) return;
    const { doc, site, settings } = ctx;
    const box = site.chatInput(doc);
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return;
    const ctrl = (e.ctrlKey || e.metaKey) && settings.composer.ctrlEnter;
    if ((e.ctrlKey || e.metaKey) && !ctrl) return;
    go(e, box, ctrl);
  };

  const go = (e: Event, box: HTMLElement, ctrl: boolean) => {
    if (!ctx) return;
    const { doc, site, settings } = ctx;
    const typed = boxText(box).trim();
    if (!typed) return;
    const c = settings.composer;
    const expanded = c.commands ? expandTyped(typed, site.platform, lists.commands.list(), { user: site.self(doc) ?? '', channel: ctx.channel()?.login ?? '' }) : null;
    let text = expanded ?? typed;
    const bypass = c.bypassDuplicate && site.platform === 'twitch';
    if (bypass) text = varied(text, last, ctx.now());
    if (expanded === null && !ctrl && text === typed) {
      // Nothing of ours to do: the site sends it, and we note it for the next comparison.
      last = { text: typed, at: ctx.now() };
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    // An expansion that came out empty is not sent: never the command as typed.
    if (!text) return;
    send(box, text, ctrl ? typed : null);
  };

  return {
    id: 'composerSend',
    enabled: (s) => s.composer.commands || s.composer.ctrlEnter || s.composer.bypassDuplicate,
    start(c) {
      ctx = c;
      last = null;
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('click', onClick, true);
    },
    stop() {
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx = null;
    },
  };
}
