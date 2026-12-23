// Player tweaks (Twitch): skip the mature-content warning, a small stats overlay, and what a click
// on the video does. Each clicks or reads Twitch's own player parts; nothing of the player is
// rewritten. With 7TV installed these are left to it (it has the same switches), unless
// "Run alongside" is on, so two extensions never both react to one click.
import { clickable } from '../cleanup/auto-claim';
import type { Feature, FeatureContext } from '../types';
import { el, onTick, part, partSelector, shadowHost } from './ui';
import { count } from '../people/card-data';

/**
 * "Skip the mature-content warning": clicks Twitch's own "Start watching" on the warning, and
 * nothing else (no setting of Twitch's is changed). Each warning is clicked once.
 */
export function skipMature(): Feature {
  let off: (() => void) | null = null;
  return {
    id: 'skipMature',
    providedBy: ['7tv'],
    enabled: (s) => s.page?.skipMature === true,
    start(ctx) {
      if (!ctx.site.page) return;
      const done = new WeakSet<Element>();
      const check = () => {
        const button = part(ctx.site, ctx.doc, 'matureButton') as HTMLElement | null;
        if (!button || done.has(button) || !clickable(button)) return;
        done.add(button);
        button.click();
      };
      check();
      off = onTick(ctx.doc, check);
    },
    stop() {
      off?.();
      off = null;
    },
  };
}

/** What the overlay shows, and where the numbers came from. */
export type Stats = {
  source: 'player' | 'video';
  latency?: number;
  buffer?: number;
  fps?: number;
  /** Bits a second. */
  bitrate?: number;
  dropped?: number;
  width?: number;
  height?: number;
};

const STAT_KEYS = ['latency', 'buffer', 'fps', 'bitrate', 'dropped', 'width', 'height'] as const;

/**
 * The page script's `data-cyextv-player-stats` (`latency:1.2;fps:60`). The page can write it too,
 * so only known keys with plain numbers count.
 */
export function parseStats(raw: string | null): Stats | null {
  if (!raw || raw.length > 300) return null;
  const out: Stats = { source: 'player' };
  for (const pair of raw.split(';')) {
    const [k, v] = pair.split(':');
    if (!k || v === undefined || !(STAT_KEYS as readonly string[]).includes(k) || !/^\d{1,12}(\.\d{1,4})?$/.test(v)) continue;
    out[k as (typeof STAT_KEYS)[number]] = Number(v);
  }
  return Object.keys(out).length > 1 ? out : null;
}

type FrameCount = { at: number; frames: number };

/**
 * Without Twitch's numbers: what the video element says. The buffer ahead of the play head, the
 * size, dropped frames, and frames a second counted between two looks. Live latency can't be
 * read from a video element; the buffer is its lower bound, so the overlay says "estimate".
 */
export function videoStats(video: HTMLVideoElement, now: number, last: FrameCount | null): { stats: Stats; frames: FrameCount | null } {
  const stats: Stats = { source: 'video' };
  const b = video.buffered;
  if (b && b.length) {
    const ahead = b.end(b.length - 1) - video.currentTime;
    if (Number.isFinite(ahead) && ahead >= 0) stats.buffer = ahead;
  }
  if (video.videoWidth) stats.width = video.videoWidth;
  if (video.videoHeight) stats.height = video.videoHeight;
  const q = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null;
  let frames: FrameCount | null = null;
  if (q) {
    stats.dropped = q.droppedVideoFrames;
    frames = { at: now, frames: q.totalVideoFrames };
    if (last && now > last.at && q.totalVideoFrames >= last.frames) stats.fps = ((q.totalVideoFrames - last.frames) * 1000) / (now - last.at);
  }
  return { stats, frames };
}

const fixed = (n: number, d: number) => n.toFixed(d).replace('.', ',');

/** The overlay's rows, as label and value text. */
export function statRows(s: Stats): [string, string][] {
  const rows: [string, string][] = [];
  if (s.latency !== undefined) rows.push(['Latency', `${fixed(s.latency, 2)} s`]);
  if (s.buffer !== undefined) rows.push([s.source === 'video' && s.latency === undefined ? 'Buffer (latency at least)' : 'Buffer', `${fixed(s.buffer, 2)} s`]);
  if (s.width && s.height) rows.push(['Resolution', `${s.width}×${s.height}`]);
  if (s.fps !== undefined) rows.push(['Frames', `${Math.round(s.fps)} fps`]);
  if (s.bitrate !== undefined) rows.push(['Bitrate', `${count(s.bitrate / 1000)} kbps`]);
  if (s.dropped !== undefined) rows.push(['Dropped', `${count(s.dropped)} frames`]);
  return rows;
}

export const STATS_ID = 'cyextv-player-stats';
const WANT = 'data-cyextv-want-stats';
const STATS_CSS = `
:host { position: absolute; top: 8px; left: 8px; z-index: 5; pointer-events: none; }
.box { padding: 6px 8px; background: color-mix(in srgb, var(--surface) 88%, transparent); color: var(--text); border: 1px solid var(--border);
  border-radius: var(--cx-r-s); font: 12px/1.45 var(--font); min-width: 150px; }
.row { display: flex; justify-content: space-between; gap: 12px; }
.k { color: var(--dim); }
.v { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.src { margin-top: 3px; color: var(--dim); font-size: 11px; }
`;

/**
 * The stats overlay: Twitch's own player numbers (the page script reads them while this asks),
 * else an estimate from the video element. Drawn in the player's top-left corner, never in the way
 * of a click (pointer-events: none), updated once a second.
 */
export function playerStats(): Feature {
  let off: (() => void) | null = null;
  let host: HTMLElement | null = null;
  let ctx: FeatureContext | null = null;
  return {
    id: 'playerStats',
    providedBy: ['7tv'],
    enabled: (s) => s.page?.stats === true,
    start(c) {
      if (!c.site.page) return;
      ctx = c;
      const html = c.doc.documentElement;
      html.setAttribute(WANT, '');
      let frames: FrameCount | null = null;
      let box: HTMLElement | null = null;
      const draw = () => {
        const player = part(c.site, c.doc, 'player');
        const video = part(c.site, c.doc, 'video');
        if (!player || !(video instanceof HTMLVideoElement)) {
          host?.remove();
          return;
        }
        if (!host || !box) {
          const made = shadowHost(c.doc, STATS_ID, c.settings, STATS_CSS);
          host = made.host;
          box = el(c.doc, 'div', 'box');
          box.setAttribute('role', 'group');
          box.setAttribute('aria-label', 'Video stats');
          made.root.append(box);
        }
        if (host.parentElement !== player) player.append(host);
        const fromPlayer = parseStats(html.getAttribute('data-cyextv-player-stats'));
        const local = videoStats(video, c.now(), frames);
        frames = local.frames;
        const stats = fromPlayer ?? local.stats;
        const rows = statRows(stats).map(([k, v]) => {
          const row = el(c.doc, 'div', 'row');
          row.append(el(c.doc, 'span', 'k', k), el(c.doc, 'span', 'v', v));
          return row;
        });
        box.replaceChildren(...rows, el(c.doc, 'div', 'src', stats.source === 'player' ? 'From Twitch’s player' : 'Estimate from the video'));
      };
      draw();
      off = onTick(c.doc, draw);
    },
    stop() {
      off?.();
      off = null;
      host?.remove();
      host = null;
      ctx?.doc.documentElement.removeAttribute(WANT);
      ctx = null;
    },
  };
}

/** Twitch's own double-click (full screen) wins: a single click waits this long first. */
export const CLICK_WAIT_MS = 250;

/**
 * "Clicking the video": pause (or play) or mute (or unmute), through Twitch's own buttons so its
 * controls stay in step; the video element itself only when they aren't there. Only clicks on
 * the video area count, never on the controls, and Twitch's own click there is held back.
 */
export function videoClick(): Feature {
  let ctx: FeatureContext | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const area = (e: Event): Element | null => {
    if (!ctx || !(e.target instanceof Element)) return null;
    const sel = partSelector(ctx.site, 'clickArea');
    if (!sel) return null;
    try {
      const hit = e.target.closest(sel);
      // A button, link or slider over the video (Twitch's own, an extension's) keeps its click.
      return hit && !e.target.closest('button, a, input, [role="slider"], [role="button"]') ? hit : null;
    } catch {
      return null;
    }
  };
  const act = () => {
    timer = null;
    if (!ctx) return;
    const video = part(ctx.site, ctx.doc, 'video');
    if (ctx.settings.page.videoClick === 'pause') {
      const b = part(ctx.site, ctx.doc, 'playPause') as HTMLElement | null;
      if (b) b.click();
      else if (video instanceof HTMLVideoElement) void (video.paused ? video.play().catch(() => {}) : video.pause());
    } else if (ctx.settings.page.videoClick === 'mute') {
      const b = part(ctx.site, ctx.doc, 'muteButton') as HTMLElement | null;
      if (b) b.click();
      else if (video instanceof HTMLVideoElement) video.muted = !video.muted;
    }
  };
  const click = (e: MouseEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !area(e)) return;
    // Ours, not Twitch's: its own click on the video would act as well.
    e.stopPropagation();
    cancel();
    timer = setTimeout(act, CLICK_WAIT_MS);
  };
  const double = (e: MouseEvent) => {
    if (area(e)) cancel();
  };
  return {
    id: 'videoClick',
    providedBy: ['7tv'],
    enabled: (s) => s.page?.videoClick === 'pause' || s.page?.videoClick === 'mute',
    start(c) {
      if (!c.site.page) return;
      ctx = c;
      c.doc.addEventListener('click', click, true);
      c.doc.addEventListener('dblclick', double, true);
    },
    stop() {
      cancel();
      ctx?.doc.removeEventListener('click', click, true);
      ctx?.doc.removeEventListener('dblclick', double, true);
      ctx = null;
    },
  };
}
