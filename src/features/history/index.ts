// Recent chat history when a Twitch chat opens, as cyex deck does it: the last messages from the
// recent-messages service (recent-messages.zneix.eu), and where it has none, logs.cyex.app
// stands in ("Fill gaps from logs.cyex.app", optional). Twitch only: Kick has no such
// service.
//
// Placement: Twitch's chat list belongs to its React code, which adds and trims its own lines;
// lines slipped in among them would be thrown out or shuffled on the next render. So the history
// is our own block just above Twitch's list, inside the same scroll area: it scrolls with chat
// and reads like the top of it, but Twitch's "messages kept" trimming doesn't touch it (it is
// capped here instead), and it is not interleaved with lines Twitch shows itself.
import { scrollerOf } from '../../sites/index';
import { LOGS_GRANTED } from '../../permissions';
import type { FetchJson } from '../../providers/types';
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';
import { type HistoryLine, readHistory } from './irc';
import { HISTORY_CLASS, HISTORY_CSS, historyBlock, lineElement } from './render';
import { HISTORY_SERVICE_MAX } from '../../settings';

export const RECENT_URL = 'https://recent-messages.zneix.eu/api/v2/recent-messages';
export const LOGS_URL = 'https://logs.cyex.app/channel';
const LOGIN = /^[a-z0-9_]{2,25}$/;
const POLL_MS = 500;
const STYLE_ID = 'cyextv-history-style';
/** On this device: "Not now" was pressed on the offer to allow recent history (the settings page still has it). */
export const NOT_NOW_KEY = 'historyNotNow';
/** Logs are asked for the last day only. */
const LOGS_SPAN_MS = 24 * 60 * 60_000;

export const recentUrl = (login: string, limit: number) => `${RECENT_URL}/${encodeURIComponent(login)}?limit=${limit}`;
export function logsUrl(login: string, limit: number, now: number): string {
  const q = new URLSearchParams({ from: new Date(now - LOGS_SPAN_MS).toISOString(), to: new Date(now).toISOString(), json: '1', reverse: '1', limit: String(limit) });
  return `${LOGS_URL}/${encodeURIComponent(login)}?${q}`;
}

/** The service's raw lines, or null when it has none for this channel (error, opted out). */
export function recentLines(data: unknown): unknown[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  // "channel_not_joined": still catching up, it sends what it has.
  if (o.error_code !== undefined && o.error_code !== null && o.error_code !== 'channel_not_joined') return null;
  return Array.isArray(o.messages) && o.messages.length ? o.messages : null;
}

/** logs.cyex.app's lines (newest first with reverse=1), oldest first. */
export function logLines(data: unknown): unknown[] {
  if (typeof data !== 'object' || data === null) return [];
  const m = (data as Record<string, unknown>).messages;
  if (!Array.isArray(m)) return [];
  return m.flatMap((x) => (typeof x === 'object' && x !== null && typeof (x as { raw?: unknown }).raw === 'string' ? [(x as { raw: string }).raw] : [])).reverse();
}

/** The history for a channel and where it came from; never throws. */
export async function loadHistory(fetch: FetchJson, login: string, limit: number, fromLogs: boolean, now: number): Promise<{ lines: HistoryLine[]; source: string; permission?: boolean }> {
  let permission = false;
  const recent = await fetch(recentUrl(login, Math.min(limit, HISTORY_SERVICE_MAX)), { fresh: true }).then(recentLines, e => {
    permission = String(e).includes('no_permission');
    return null;
  });
  if (recent) {
    const lines = readHistory(recent, limit);
    // More asked for than the service had: the older part from logs.cyex.app, when allowed.
    if (fromLogs && lines.length < limit) {
      const first = lines[0]?.at ?? now;
      const logs = await fetch(logsUrl(login, limit, now), { fresh: true }).then(logLines, () => []);
      const older = readHistory(logs, limit).filter((l) => l.at > 0 && l.at < first);
      if (older.length) return { lines: [...older.slice(-(limit - lines.length)), ...lines], source: 'recent-messages and logs.cyex.app' };
    }
    return { lines, source: 'recent-messages' };
  }
  if (fromLogs) {
    const logs = await fetch(logsUrl(login, limit, now), { fresh: true }).then(logLines, () => []);
    if (logs.length) return { lines: readHistory(logs, limit), source: 'logs.cyex.app' };
  }
  return { lines: [], source: 'recent-messages', ...(permission ? {permission:true} : {}) };
}

/** A block that survives an app restart (settings saved) for the same channel and length. */
let kept: { block: HTMLElement; key: string } | null = null;
const handover = new Handover<true>();

/**
 * Keeps at most `room` history lines in the block (cyex deck's "Messages kept", for history and
 * live chat together): the oldest go first. Twitch trims its own list; ours is capped here.
 */
export function trim(block: Element, room: number): number {
  const lines = block.querySelectorAll(':scope > [data-cyextv-history]');
  const extra = lines.length - Math.max(0, room);
  for (let i = 0; i < extra; i++) lines[i]!.remove();
  return Math.max(0, extra);
}

export function history(): Feature {
  let timer: ReturnType<typeof setInterval> | null = null;
  let loading = '';
  let lastLive = -1, lastHistory = -1;
  let stopped = false;
  let doc: Document | null = null;

  const retry = () => {
    if (kept?.block.hasAttribute('data-needs-history') || kept?.block.hasAttribute('data-needs-logs')) {
      kept.block.remove();
      kept = null;
    }
    loading = '';
  };
  const place = (ctx: FeatureContext, block: HTMLElement) => {
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return false;
    const box = ctx.site.chatScroller?.(ctx.doc) ?? scrollerOf(list);
    const fromBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight : 0;
    list.before(block);
    // At the bottom before: stay at the bottom (live chat), not on the block.
    if (box && !ctx.doc.documentElement.hasAttribute('data-cyextv-paused')) {
      if (fromBottom < 30) box.scrollTop = box.scrollHeight;
      else box.scrollTop = box.scrollHeight - box.clientHeight - fromBottom;
    }
    return true;
  };

  // Fetch only on request. The timestamp cursor stays stable as live messages arrive.
  const older = (ctx: FeatureContext, block: HTMLElement, login: string, before: number) => {
    const button = ctx.doc.createElement('button');
    button.type = 'button';
    button.textContent = 'Load earlier messages';
    const head = block.firstElementChild!;
    head.append(button);
    button.onclick = async () => {
      if (button.disabled || !ctx.fetch) return;
      const list = ctx.site.chatList(ctx.doc);
      if (!list) return;
      const room = () => ctx.settings.chat.scrollback - ctx.site.messages(list).length -
        block.querySelectorAll('[data-cyextv-history]').length;
      const full = () => {
        button.disabled = false;
        button.textContent = 'Raise “Messages kept” to load more';
        button.onclick = () => ctx.openUsercardSettings?.('chat.scrollback');
      };
      if (room() <= 0) return full();
      button.disabled = true;
      // Keep the label width stable so the header cannot rewrap mid-scroll.
      button.setAttribute('aria-busy', 'true');
      try {
        const limit = Math.min(100, room());
        const data = await ctx.fetch(logsUrl(login, limit, before - 1));
        if (!block.isConnected || ctx.channel()?.login !== login || !list.isConnected) return;
        const page = readHistory(logLines(data), limit).filter(l => l.at > 0 && l.at < before);
        if (!page.length) {
          button.textContent = 'No earlier messages found';
          return;
        }
        const available = room();
        if (available <= 0) return full();
        const rows = page.slice(-available);
        const fragment = ctx.doc.createDocumentFragment();
        for (const line of rows) {
          const el = lineElement(ctx.doc, line, ctx.settings.chat.deleted);
          if (el) fragment.append(el);
        }
        before = rows[0]!.at;
        const box = ctx.site.chatScroller?.(ctx.doc);
        const bottom = box ? box.scrollHeight - box.scrollTop : 0;
        head.after(fragment);
        if (box) box.scrollTop = box.scrollHeight - bottom;
        button.textContent = 'Load earlier messages';
        button.disabled = false;
      } catch (error) {
        if (String(error).includes('no_permission')) {
          block.setAttribute('data-needs-logs','');
          button.textContent = 'Allow logs.cyex.app';
          button.onclick = () => ctx.openUsercardSettings?.('history.enabled');
        } else button.textContent = 'Couldn’t load. Try again';
        button.disabled = false;
      } finally {
        button.removeAttribute('aria-busy');
      }
    };
  };

  const tick = (ctx: FeatureContext) => {
    const ch = ctx.channel();
    const list = ctx.site.chatList(ctx.doc);
    if (!ch || !list || !LOGIN.test(ch.login)) return;
    const s = ctx.settings.history;
    const key = `${ch.login}:${s.lines}:${s.fromLogs}:${ctx.settings.chat.scrollback}:${ctx.settings.chat.deleted}`;
    if (kept && kept.key === key && kept.block.isConnected) {
      // Twitch drew a new list (a channel switch inside the page, a popout): follow it.
      if (kept.block.nextElementSibling !== list) place(ctx, kept.block);
      // No list walks on idle ticks or after Twitch reaches its own line cap.
      if (lastLive !== list.childElementCount || lastHistory !== kept.block.childElementCount) {
        if (kept.block.childElementCount > 1) trim(kept.block, ctx.settings.chat.scrollback - ctx.site.messages(list).length);
        lastLive = list.childElementCount;
        lastHistory = kept.block.childElementCount;
      }
      return;
    }
    if (loading === key) return;
    loading = key;
    lastLive = lastHistory = -1;
    kept?.block.remove();
    kept = null;
    void loadHistory(ctx.fetch!, ch.login, s.lines, s.fromLogs, ctx.now()).then(async ({ lines, source, permission }) => {
      const notNow = permission && !!(await ctx.local?.get(NOT_NOW_KEY).catch(() => null))?.[NOT_NOW_KEY];
      if (stopped || loading !== key) return;
      loading = '';
      if (ctx.channel()?.login !== ch.login) return;
      const block = historyBlock(ctx.doc, lines, ch.login, source, ctx.settings.chat.deleted);
      if (permission && ctx.openUsercardSettings) {
        block.setAttribute('data-needs-history', '');
        const button = ctx.doc.createElement('button');
        button.type = 'button';
        button.textContent = 'Allow recent chat history';
        button.onclick = () => ctx.openUsercardSettings?.('history.enabled');
        const later = ctx.doc.createElement('button');
        later.type = 'button';
        later.textContent = 'Not now';
        // Out of sight at once, its room kept so chat doesn't move; from the next chat on it is gone.
        later.onclick = () => {
          block.style.visibility = 'hidden';
          void ctx.local?.set({ [NOT_NOW_KEY]: true }).catch(() => {});
        };
        block.firstElementChild?.replaceChildren(button, later);
        block.hidden = !!notNow;
      }
      if (s.fromLogs && lines[0]?.at) older(ctx, block, ch.login, lines[0].at);
      if (place(ctx, block)) kept = { block, key };
    });
  };

  return {
    id: 'history',
    // Streamer mode leaves history on: it is the channel's own public chat.
    enabled: (s) => s.history.enabled,
    start(ctx) {
      stopped = false;
      doc = ctx.doc;
      // A stop just before (the settings were saved) keeps the block for this start to reuse.
      handover.take();
      if (ctx.site.platform !== 'twitch' || !ctx.fetch) return;
      if (!ctx.doc.getElementById(STYLE_ID)) {
        const style = ctx.doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = HISTORY_CSS;
        ctx.doc.head.append(style);
      }
      doc.addEventListener(LOGS_GRANTED, retry);
      tick(ctx);
      timer = setInterval(() => tick(ctx), POLL_MS);
    },
    stop() {
      stopped = true;
      doc?.removeEventListener(LOGS_GRANTED, retry);
      if (timer) clearInterval(timer);
      timer = null;
      loading = '';
      // Taken down unless a new start (same tick) wants it again.
      handover.leave(true, () => {
        kept?.block.remove();
        kept = null;
        doc?.getElementById(STYLE_ID)?.remove();
        doc?.querySelectorAll(`.${HISTORY_CLASS}`).forEach((b) => b.remove());
      });
    },
  };
}
