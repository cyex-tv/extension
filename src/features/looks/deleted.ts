// Deleted messages: keeps each message's text, and when the site swaps it for its own notice,
// shows the kept text again in the chosen style. React's nodes are only hidden, never removed.
// A line drawn after its message was deleted (Kick draws rows afresh when you scroll) never had the
// text: there it comes with the message (`info.parts`), when the site's data still has it.
import { EMOTE_CLASS, renderEmotes } from '../../chat/render';
import { Handover } from '../handover';
import type { Feature, FeatureContext, MessageInfo } from '../types';

const KEPT = 'cyextv-kept';
/** The copies, and the ones shown on deleted lines: the site no longer has those words. */
const handover = new Handover<{ kept: WeakMap<Element, Element>; shown: { notice: Element; parts: Element[] }[] }>();

export function deletedCss(style: 'strike' | 'faded' | 'hidden'): string {
  const base = '.cyextv-kept [data-emote-id]>img{display:inline-block;height:calc(1em*28/13);width:auto;vertical-align:middle;margin:0 1px}[data-cyextv-deleted-placeholder]{display:none!important}.cyextv-deleted-note{margin-left:4px;font-size:.85em;color:color-mix(in srgb,currentColor 55%,transparent)}';
  if (style === 'hidden') return `${base}.cyextv-deleted{display:none!important}`;
  if (style === 'faded') return `${base}.cyextv-deleted{opacity:.4}`;
  return `${base}.${KEPT}{color:color-mix(in srgb,currentColor 55%,transparent);text-decoration:line-through}.${KEPT} :is(.${EMOTE_CLASS},[data-emote-id]){opacity:.5}`;
}

export function deleted(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let observer: MutationObserver | null = null;
  let watched: Element | null = null;
  let kept = new WeakMap<Element, Element>();
  /**
   * Where the copies wait: a document with no window. A copy made in the page's own document keeps
   * its emote pictures listening to the viewport, which keeps the copy (and its message) alive
   * after the site removes the line; one in here holds nothing, and only a deleted line's copy is
   * brought into the page.
   */
  let store: Document | null = null;

  const check = (message: Element) => {
    if (!ctx || message.hasAttribute('data-cyextv-deleted')) return;
    const clone = kept.get(message);
    const notice = ctx.site.deletedNotice(message);
    if (!clone || !notice || notice.closest(`.${KEPT}`)) return;
    bringBack(message, notice, ctx.doc.adoptNode(clone));
  };

  const bringBack = (message: Element, notice: Element, words: Element) => {
    if (!ctx) return;
    const wrap = ctx.doc.createElement('span');
    wrap.className = KEPT;
    wrap.append(words);
    // Kick tells a moderator how it went right after the words ("(Deleted)", "(Banned)").
    if (ctx.site.platform === 'kick' && notice.nextElementSibling?.matches('span.font-semibold')) return show(message, notice, [wrap]);
    const note = ctx.doc.createElement('span');
    note.className = 'cyextv-deleted-note';
    note.textContent = '(deleted)';
    show(message, notice, [wrap, note]);
  };

  /** A line that was deleted before it was drawn. */
  const drawnDeleted = (message: Element, info: MessageInfo) => {
    const notice = ctx?.site.deletedNotice(message);
    if (!ctx || !notice) return;
    // Struck through by the site: the words are there. Or nobody knows them: the notice stays.
    if (notice.matches('.line-through') || !info.parts?.length) {
      message.setAttribute('data-cyextv-deleted', '');
      message.classList.add('cyextv-deleted');
      return;
    }
    const { doc, site, index, settings } = ctx;
    const words = doc.createElement('span');
    for (const p of info.parts) {
      if (!p.emote) {
        words.append(p.text);
        continue;
      }
      const emote = doc.createElement('span');
      emote.dataset.emoteId = p.emote;
      emote.dataset.emoteName = p.text;
      const img = doc.createElement('img');
      img.src = `https://files.kick.com/emotes/${p.emote}/fullsize`;
      img.alt = p.text;
      emote.append(img);
      words.append(emote);
    }
    renderEmotes(words, (w) => index.find(w, info.sender ?? undefined), site.skip, { animations: settings.animations, tooltips: settings.tooltips });
    bringBack(message, notice, words);
  };

  const show = (message: Element, notice: Element, parts: Element[]) => {
    message.setAttribute('data-cyextv-deleted', '');
    message.classList.add('cyextv-deleted');
    notice.setAttribute('data-cyextv-deleted-placeholder', '');
    notice.after(...parts);
  };

  // The list can be replaced (channel change, popout reload): follow it.
  const watch = () => {
    if (!ctx) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list === watched) return;
    observer?.disconnect();
    watched = list;
    if (list) observer?.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-cyextv-removed'] });
  };

  return {
    id: 'deleted',
    providedBy: ['7tv', 'bttv', 'ffz'],
    enabled: (s) => s.chat.deleted !== 'site',
    start(c) {
      ctx = c;
      const left = handover.take();
      kept = left?.kept ?? new WeakMap();
      const mode = c.settings.chat.deleted;
      if (mode === 'site') return;
      style = c.doc.createElement('style');
      style.id = 'cyextv-deleted';
      style.textContent = deletedCss(mode);
      c.doc.head.append(style);
      const sel = c.site.messageSelector;
      for (const { notice, parts } of left?.shown ?? []) {
        const message = notice.isConnected && notice.closest(sel);
        if (message) show(message, notice, parts);
      }
      observer = new MutationObserver((records) => {
        watch();
        const seen = new Set<Element>();
        for (const r of records) {
          const t = r.target instanceof Element ? r.target : r.target.parentElement;
          const m = t?.closest(sel);
          if (m && !seen.has(m)) {
            seen.add(m);
            check(m);
          }
        }
      });
      watch();
    },
    // After emotes are drawn, so the kept copy shows them.
    message(message, info) {
      if (!ctx || message.hasAttribute('data-cyextv-deleted')) return;
      if (!watched?.isConnected) watch();
      if (info.deleted) return drawnDeleted(message, info);
      const body = ctx.site.body(message);
      if (!body) return;
      store ??= ctx.doc.implementation.createHTMLDocument('');
      kept.set(message, store.importNode(body, true));
    },
    stop() {
      if (!ctx) return;
      observer?.disconnect();
      observer = null;
      watched = null;
      const { doc } = ctx;
      // Off the page while the rest stops, so nothing is tidied out of them.
      const shown = [...doc.querySelectorAll('[data-cyextv-deleted-placeholder]')].map((notice) => {
        const wrap = notice.nextElementSibling;
        const note = wrap?.nextElementSibling;
        return { notice, parts: [wrap, note].filter((e): e is Element => !!e?.matches(`.${KEPT}, .cyextv-deleted-note`)) };
      });
      handover.leave({ kept, shown });
      doc.querySelectorAll(`.${KEPT}, .cyextv-deleted-note`).forEach((e) => e.remove());
      doc.querySelectorAll('[data-cyextv-deleted-placeholder]').forEach((e) => e.removeAttribute('data-cyextv-deleted-placeholder'));
      doc.querySelectorAll('[data-cyextv-deleted]').forEach((e) => {
        e.removeAttribute('data-cyextv-deleted');
        e.classList.remove('cyextv-deleted');
      });
      style?.remove();
      style = null;
      kept = new WeakMap();
      store = null;
      ctx = null;
    },
  };
}
