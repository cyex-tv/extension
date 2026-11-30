// Recent chat history when a Twitch chat opens, as cyex deck does it: the last messages from the
// recent-messages service (recent-messages.zneix.eu), and where it has none, logs.cyex.app
// stands in ("Fill gaps from logs.cyex.app", on by default). Twitch only: Kick has no such
// service.
//
// Placement: Twitch's chat list belongs to its React code, which adds and trims its own lines;
// lines slipped in among them would be thrown out or shuffled on the next render. So the history
// is our own block just above Twitch's list, inside the same scroll area: it scrolls with chat
// and reads like the top of it, but Twitch's "messages kept" trimming doesn't touch it (it is
// capped here instead), and it is not interleaved with lines Twitch shows itself.
import type { FetchJson } from '../../providers/types';
import type { Feature, FeatureContext } from '../types';
import { type HistoryLine, readHistory } from './irc';
import { HISTORY_CLASS, HISTORY_CSS, historyBlock } from './render';
import { HISTORY_SERVICE_MAX } from '../../settings';

export const RECENT_URL = 'https://recent-messages.zneix.eu/api/v2/recent-messages';
export const LOGS_URL = 'https://logs.cyex.app/channel';
const LOGIN = /^[a-z0-9_]{2,25}$/;
const POLL_MS = 500;
const STYLE_ID = 'cyextv-history-style';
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
export async function loadHistory(fetch: FetchJson, login: string, limit: number, fromLogs: boolean, now: number): Promise<{ lines: HistoryLine[]; source: string }> {
  const recent = await fetch(recentUrl(login, Math.min(limit, HISTORY_SERVICE_MAX)), { fresh: true }).then(recentLines, () => null);
  if (recent) {
    const lines = readHistory(recent, limit);
    // More asked for than the service had: the older part from logs.cyex.app, when allowed.
    if (fromLogs && lines.length < limit && lines.length >= Math.min(limit, HISTORY_SERVICE_MAX)) {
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
  return { lines: [], source: 'recent-messages' };
}

/** A block that survives an app restart (settings saved) for the same channel and length. */
let kept: { block: HTMLElement; key: string } | null = null;
let dropping: (() => void) | null = null;

/** The nearest scrolling ancestor, to keep the view on live chat while the block goes in above it. */
function scroller(el: Element): Element | null {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = n.ownerDocument.defaultView?.getComputedStyle(n).overflowY;
    if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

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
  let stopped = false;
  let doc: Document | null = null;

  const place = (ctx: FeatureContext, block: HTMLElement) => {
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return false;
    const box = scroller(list);
    const fromBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight : 0;
    list.before(block);
    // At the bottom before: stay at the bottom (live chat), not on the block.
    if (box && fromBottom < 30) box.scrollTop = box.scrollHeight;
    return true;
  };

  const tick = (ctx: FeatureContext) => {
    const ch = ctx.channel();
    const list = ctx.site.chatList(ctx.doc);
    if (!ch || !list || !LOGIN.test(ch.login)) return;
    const s = ctx.settings.history;
    const key = `${ch.login}:${s.lines}:${s.fromLogs}`;
    if (kept && kept.key === key && kept.block.isConnected) {
      // Twitch drew a new list (a channel switch inside the page, a popout): follow it.
      if (kept.block.nextElementSibling !== list) place(ctx, kept.block);
      trim(kept.block, ctx.settings.chat.scrollback - ctx.site.messages(list).length);
      return;
    }
    if (loading === key) return;
    loading = key;
    kept?.block.remove();
    kept = null;
    void loadHistory(ctx.fetch!, ch.login, s.lines, s.fromLogs, ctx.now()).then(({ lines, source }) => {
      if (stopped || ctx.channel()?.login !== ch.login) return;
      const block = historyBlock(ctx.doc, lines, ch.login, source, ctx.settings.chat.deleted);
      if (place(ctx, block)) kept = { block, key };
      loading = '';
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
      dropping = null;
      if (ctx.site.platform !== 'twitch' || !ctx.fetch) return;
      if (!ctx.doc.getElementById(STYLE_ID)) {
        const style = ctx.doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = HISTORY_CSS;
        ctx.doc.head.append(style);
      }
      tick(ctx);
      timer = setInterval(() => tick(ctx), POLL_MS);
    },
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      loading = '';
      // Taken down unless a new start (same tick) wants it again.
      const drop = () => {
        if (dropping !== drop) return;
        dropping = null;
        kept?.block.remove();
        kept = null;
        doc?.getElementById(STYLE_ID)?.remove();
        doc?.querySelectorAll(`.${HISTORY_CLASS}`).forEach((b) => b.remove());
      };
      dropping = drop;
      queueMicrotask(drop);
    },
  };
}
