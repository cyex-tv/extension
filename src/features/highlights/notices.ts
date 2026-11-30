// Built-in highlights for the site's notice rows (cyex deck's Subs and gifts, Announcements, Watch
// streaks): the row gets the built-in's colour, and its sound, list entry and notification when
// those are on. Notice rows aren't chat lines, so this watches the chat list itself (only it, and
// only for added rows), and looks at new rows a frame later, once the page script named them.
import type { Channel, NoticeKind } from '../../sites/index';
import { BUILTIN_COLORS, type BuiltinKey } from '../chat-settings';
import type { Feature, FeatureContext } from '../types';
import { CHIME_WARMUP_MS, Chime } from './chime';
import { Inbox } from './inbox';
import { MentionNotifier } from '../notify/mentions';
import { isSilent } from './when';

const KEY: Record<NoticeKind, BuiltinKey> = { sub: 'subs', announcement: 'announcements', streak: 'watchStreaks' };
const KIND: Record<NoticeKind, string> = { sub: 'sub', announcement: 'announcement', streak: 'streak' };
/** How often the chat list is looked for again (the site can swap it). */
export const NOTICE_ROOT_MS = 1000;
const STYLE_ID = 'cyextv-notice-hl';
const CSS = '[data-cyextv-line] { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); box-shadow: inset 3px 0 var(--cyextv-hl); }';

/** The notice's own words, for the mentions list and the notification. */
const words = (row: Element) => (row.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);

export function noticeHighlights(): Feature {
  let ctx: FeatureContext | null = null;
  let observer: MutationObserver | null = null;
  let roots: Element[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let pending: Element[] = [];
  let frame = false;
  let chime: Chime | null = null;
  let inbox: Inbox | null = null;
  let notifier: MentionNotifier | null = null;
  let startedAt = 0;
  let style: HTMLStyleElement | null = null;
  let done = new WeakSet<Element>();

  /** Lights one row up; `live`: it came in now (not there when we started). */
  const mark = (row: Element, live: boolean) => {
    if (!ctx || done.has(row) || !ctx.site.noticeKind) return;
    const kind = ctx.site.noticeKind(row);
    if (!kind) return;
    done.add(row);
    const b = ctx.settings.highlight.builtins[KEY[kind]];
    if (!b.on) return;
    const el = row as HTMLElement;
    el.dataset.cyextvHl = KIND[kind];
    el.dataset.cyextvLine = '';
    el.style.setProperty('--cyextv-hl', b.color || BUILTIN_COLORS[KEY[kind]]);
    if (!live) return;
    const channel: Channel | null = ctx.channel();
    const silent = isSilent(ctx.settings.highlight.muted, channel?.login ?? null);
    if (b.sound && !silent && ctx.now() - startedAt >= CHIME_WARMUP_MS) chime?.play();
    const text = words(row);
    if (!channel || !text) return;
    const at = ctx.now();
    if (b.show && inbox) inbox.add({ platform: channel.platform, channel: channel.login, login: channel.login, text, at });
    if (b.notify && !silent && notifier) notifier.highlight(channel, { sender: null, login: channel.login, text, at }, false);
  };

  const flush = () => {
    frame = false;
    const batch = pending;
    pending = [];
    for (const r of batch) if (r.isConnected) mark(r, true);
  };

  const attach = () => {
    if (!ctx || !observer) return;
    const now = ctx.site.chatRoots?.(ctx.doc) ?? [];
    if (now.length === roots.length && now.every((r, i) => r === roots[i])) return;
    observer.disconnect();
    roots = now;
    for (const r of roots) {
      observer.observe(r, { childList: true, subtree: true });
      for (const row of ctx.site.notices?.(r) ?? []) mark(row, false);
    }
  };

  return {
    id: 'noticeHighlights',
    enabled: (s) => {
      const b = s.highlight.builtins;
      return b.subs.on || b.announcements.on || b.watchStreaks.on;
    },
    start(c) {
      if (!c.site.notices || !c.site.noticeKind) return;
      ctx = c;
      startedAt = c.now();
      const b = c.settings.highlight.builtins;
      const all = [b.subs, b.announcements, b.watchStreaks].filter((x) => x.on);
      if (all.some((x) => x.sound)) chime = new Chime(c.doc, c.now, c.settings.chat.sound, c.settings.chat.volume);
      inbox = c.settings.chat.mentionsInbox && c.local && all.some((x) => x.show) ? new Inbox(c.local) : null;
      notifier = c.settings.notify.mentions && c.send && all.some((x) => x.notify) ? new MentionNotifier(c.doc, c.settings.notify, c.send, c.now) : null;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      observer = new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (n instanceof Element) pending.push(...(c.site.notices?.(n) ?? []));
        if (!pending.length || frame) return;
        frame = true;
        const win = c.doc.defaultView;
        if (win?.requestAnimationFrame && !c.doc.hidden) win.requestAnimationFrame(flush);
        else setTimeout(flush, 16);
      });
      attach();
      timer = setInterval(attach, NOTICE_ROOT_MS);
    },
    stop() {
      observer?.disconnect();
      observer = null;
      if (timer) clearInterval(timer);
      timer = null;
      roots = [];
      pending = [];
      done = new WeakSet();
      ctx?.doc.querySelectorAll<HTMLElement>('[data-cyextv-hl="sub"], [data-cyextv-hl="announcement"], [data-cyextv-hl="streak"]').forEach((m) => {
        delete m.dataset.cyextvHl;
        delete m.dataset.cyextvLine;
        m.style.removeProperty('--cyextv-hl');
      });
      style?.remove();
      style = null;
      chime?.close();
      chime = null;
      inbox?.close();
      inbox = null;
      notifier = null;
      ctx = null;
    },
  };
}
