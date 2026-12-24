// Offline screens (Twitch): a subscriber's looping clip where Twitch's still offline picture is.
// Our layer sits inside Twitch's picture element, so it follows its size, stays under Twitch's
// buttons and text, and goes with it in the same frame when the channel goes live. It lives in a
// shadow root: code that looks for the player's own video never finds ours. Twitch's picture
// stays until our first frame is ready, and on any failure.
import { loginFromPath } from '../../sites/index';
import { OFFLINE_TAG } from '../../sites/twitch-offline';
import type { Feature, FeatureContext } from '../types';
import { type OfflineScreen, type ScreenFile, parseScreen, pickFile, playsSmoothly, screenUrl } from './offline-media';
import { el, onTick, part, shadowHost } from './ui';

export const OFFLINE_ID = 'cyextv-offline-screen';
export const OFFLINE_BUTTON_ID = 'cyextv-offline-play';
/** Twitch draws the picture for a moment before a past video starts: only one that stays is looked up. */
export const SETTLE_MS = 500;
/** No first frame by then: Twitch's picture stays. */
export const LOAD_MS = 20_000;
/** 4K playback is watched for this long, in windows of DROP_WINDOW seconds. */
const WATCH_SECONDS = 60;
const DROP_WINDOW = 3;
const DROP_SHARE = 0.1;

const CSS = `
:host { position: absolute; inset: 0; overflow: hidden; pointer-events: none; opacity: 0; background: #19171c; }
:host([data-on]) { opacity: 1; }
img, video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
video:not([data-on]) { opacity: 0; }
`;
// Under Twitch's follow button: the channel's header covers the bottom of the player.
const BUTTON_CSS = `
:host { position: absolute; left: 12px; top: 68px; pointer-events: auto; }
button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: var(--cx-r-c); cursor: pointer; }
button:hover { background: var(--elevated); }
button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
svg { width: 16px; height: 16px; fill: currentColor; }
`;
const PLAY = 'M7 4.5v15l12-7.5z';
const PAUSE = 'M6 4.5h4v15H6zM14 4.5h4v15h-4z';

/** Whether Twitch's own video has, or is getting, something to play. */
function hasSource(v: HTMLVideoElement): boolean {
  return !!v.getAttribute('src') || !!v.srcObject || v.readyState > 0 || !v.paused;
}

/** The offline picture on the page and its channel's ID, or null whenever anything doesn't fit. */
export function findPicture(ctx: FeatureContext, path: string): { picture: HTMLElement; id: string } | null {
  const picture = part(ctx.site, ctx.doc, 'offlinePicture') as HTMLElement | null;
  const player = picture?.closest(ctx.site.page?.player.join(', ') || '*');
  if (!picture || !player) return null;
  const tag = /^([a-z0-9_]{1,25}):(\d{1,20})$/.exec(picture.getAttribute(OFFLINE_TAG) ?? '');
  if (!tag || tag[1] !== loginFromPath(path)) return null;
  const videos = [...player.querySelectorAll('video')];
  if (!videos.length || videos.some(hasSource) || ctx.site.isLive?.(ctx.doc) === true) return null;
  return { picture, id: tag[2]! };
}

/** One offline picture with our screen on it, from the lookup until it is closed. */
class Showing {
  private closed = false;
  private failed = false;
  private host: HTMLElement | null = null;
  private root: ShadowRoot | null = null;
  private buttonHost: HTMLElement | null = null;
  private video: HTMLVideoElement | null = null;
  /** The 1080 file getting ready to take over from a 4K one that drops frames. */
  private next: HTMLVideoElement | null = null;
  private wanted = false;
  private inView = true;
  private view: IntersectionObserver | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private watch: ReturnType<typeof setInterval> | null = null;

  constructor(
    private ctx: FeatureContext,
    readonly picture: HTMLElement,
    readonly id: string,
  ) {
    this.after(SETTLE_MS, () => void this.load().catch(() => this.fail()));
  }

  private after(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private async load() {
    const { ctx } = this;
    const screen = ctx.fetch ? parseScreen(await ctx.fetch(screenUrl(this.id))) : null;
    if (this.closed || !screen) return;
    const win = ctx.doc.defaultView;
    const matches = (q: string) => win?.matchMedia?.(q).matches ?? false;
    const nav = win?.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined;
    const still = !screen.animated || ctx.settings.page.offlineScreens === 'still' || nav?.connection?.saveData === true || matches('(prefers-reduced-data: reduce)');
    const ask = !still && (screen.flashing || matches('(prefers-reduced-motion: reduce)'));
    if ((still || ask) && !screen.poster) return;
    this.mount();
    if (still || ask) {
      await this.poster(screen.poster!);
      if (ask && !this.closed) this.addButton(screen);
    } else {
      this.wanted = true;
      await this.start(screen);
    }
  }

  private mount() {
    const { host, root } = shadowHost(this.ctx.doc, OFFLINE_ID, this.ctx.settings, CSS);
    host.setAttribute('aria-hidden', 'true');
    // The bars in the colour Twitch puts beside its own picture.
    const bars = this.picture.style.backgroundColor;
    if (bars) host.style.backgroundColor = bars;
    this.host = host;
    this.root = root;
    this.picture.append(host);
    const Observer = this.ctx.doc.defaultView?.IntersectionObserver;
    if (Observer) {
      this.view = new Observer((entries) => {
        this.inView = entries[entries.length - 1]?.isIntersecting ?? true;
        this.sync();
      });
      this.view.observe(host);
    }
  }

  private poster(url: string): Promise<void> {
    return new Promise((done, failed) => {
      const img = this.ctx.doc.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.addEventListener('load', () => {
        if (!this.closed) this.host?.setAttribute('data-on', '');
        done();
      });
      img.addEventListener('error', () => failed(new Error('poster')));
      img.src = url;
      this.root?.append(img);
    });
  }

  private async start(screen: OfflineScreen) {
    const win = this.ctx.doc.defaultView;
    const file = await pickFile(screen, this.picture.getBoundingClientRect(), win?.devicePixelRatio || 1, (f) => playsSmoothly(win?.navigator, screen, f));
    if (this.closed) return;
    if (!file) return this.fail();
    this.video = this.clip(file, (v) => {
      v.setAttribute('data-on', '');
      this.host?.setAttribute('data-on', '');
      if (file.height > 1080) this.watchDrops(screen, v);
    }, () => this.fail());
    this.sync();
  }

  /** A looping, silent video of `file`; `ready` once it has drawn a frame. */
  private clip(file: ScreenFile, ready: (v: HTMLVideoElement) => void, failed: () => void): HTMLVideoElement {
    const v = this.ctx.doc.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.disablePictureInPicture = true;
    v.disableRemotePlayback = true;
    v.tabIndex = -1;
    let drawn = false;
    const first = () => {
      if (drawn || this.closed || !v.isConnected) return;
      drawn = true;
      ready(v);
    };
    v.addEventListener('timeupdate', () => v.currentTime > 0 && first());
    v.requestVideoFrameCallback?.(first);
    v.addEventListener('error', () => !this.closed && v.isConnected && failed());
    const late = () => {
      if (drawn || this.closed || !v.isConnected) return;
      // A tab in the background, or a player out of view, draws nothing: that isn't slow.
      if (this.running()) failed();
      else this.after(LOAD_MS, late);
    };
    this.after(LOAD_MS, late);
    v.src = file.url;
    this.root?.append(v);
    return v;
  }

  private running() {
    return this.wanted && this.inView && !this.ctx.doc.hidden;
  }

  /** Plays or pauses, by what is wanted and whether anyone can see it. */
  sync() {
    if (this.closed) return;
    const run = this.running();
    for (const v of [this.video, this.next]) {
      if (!v) continue;
      if (!run) v.pause();
      else if (v.paused) {
        v.play()?.catch((e: unknown) => {
          // The browser forbids playing by itself: Twitch's picture (or our poster) stays.
          if ((e as Error)?.name === 'NotAllowedError' && v === this.video) this.fail();
        });
      }
    }
  }

  private watchDrops(screen: OfflineScreen, v: HTMLVideoElement) {
    const smaller = screen.files.filter((f) => f.height <= 1080).pop();
    if (!smaller || typeof v.getVideoPlaybackQuality !== 'function') return;
    let left = WATCH_SECONDS;
    let from = v.getVideoPlaybackQuality();
    let seconds = 0;
    const end = () => {
      if (this.watch) clearInterval(this.watch);
      this.watch = null;
    };
    end();
    this.watch = setInterval(() => {
      if (!this.running() || v.paused) {
        seconds = 0;
        from = v.getVideoPlaybackQuality();
        return;
      }
      left--;
      if (++seconds < DROP_WINDOW) return;
      const q = v.getVideoPlaybackQuality();
      const total = q.totalVideoFrames - from.totalVideoFrames;
      const dropped = q.droppedVideoFrames - from.droppedVideoFrames;
      seconds = 0;
      from = q;
      if (total >= 20 && dropped / total > DROP_SHARE) {
        end();
        this.next = this.clip(smaller, (n) => {
          n.setAttribute('data-on', '');
          this.video = n;
          this.next = null;
          release(v);
        }, () => {
          if (this.next) release(this.next);
          this.next = null;
        });
        this.sync();
      } else if (left <= 0) end();
    }, 1000);
  }

  /** The play button: the only part of ours that takes the pointer, so it sits over Twitch's click layer. */
  private addButton(screen: OfflineScreen) {
    const { doc, settings } = this.ctx;
    const { host, root } = shadowHost(doc, OFFLINE_BUTTON_ID, settings, BUTTON_CSS);
    const button = el(doc, 'button', '');
    button.type = 'button';
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.append(doc.createElementNS('http://www.w3.org/2000/svg', 'path'));
    button.append(svg);
    const draw = () => {
      const label = this.wanted ? 'Pause offline screen' : screen.flashing ? 'Play offline screen (flashing)' : 'Play offline screen';
      button.setAttribute('aria-label', label);
      button.title = label;
      svg.firstElementChild!.setAttribute('d', this.wanted ? PAUSE : PLAY);
    };
    draw();
    button.addEventListener('click', () => {
      this.wanted = !this.wanted;
      draw();
      if (this.wanted && !this.video) void this.start(screen).catch(() => this.fail());
      else this.sync();
    });
    // Twitch's player acts on clicks, double clicks and the space bar inside it.
    for (const type of ['click', 'dblclick', 'keydown', 'keyup']) {
      host.addEventListener(type, (e) => {
        if (!(e instanceof KeyboardEvent) || e.key === ' ' || e.key === 'Enter') e.stopPropagation();
      });
    }
    root.append(button);
    this.buttonHost = host;
    this.picture.parentElement?.append(host);
  }

  /** Back to Twitch's picture, without another try while this one is on the page. */
  private fail() {
    if (this.closed || this.failed) return;
    this.failed = true;
    this.clear();
  }

  private clear() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    this.view?.disconnect();
    this.view = null;
    this.host?.remove();
    this.buttonHost?.remove();
    for (const v of [this.video, this.next]) if (v) release(v);
    this.host = this.root = this.buttonHost = this.video = this.next = null;
  }

  close() {
    this.closed = true;
    this.clear();
  }
}

/** Stops a video and lets go of its download and decoder. */
function release(v: HTMLVideoElement) {
  v.remove();
  v.pause();
  v.removeAttribute('src');
  v.load();
}

export function offlineScreens(): Feature {
  let stop: (() => void) | null = null;
  return {
    id: 'offlineScreens',
    enabled: (s) => s.page?.offlineScreens !== 'off',
    start(ctx) {
      if (!ctx.site.page?.offlinePicture.length) return;
      const { doc } = ctx;
      const win = doc.defaultView;
      let showing: Showing | null = null;
      let watched: Element | null = null;
      const close = () => {
        showing?.close();
        showing = null;
        observer.disconnect();
        for (const type of MEDIA) watched?.removeEventListener(type, check, true);
        watched = null;
      };
      const check = () => {
        const found = findPicture(ctx, doc.location?.pathname ?? '');
        if (showing && (found?.picture !== showing.picture || found.id !== showing.id)) close();
        if (!found || showing || doc.hidden) return;
        showing = new Showing(ctx, found.picture, found.id);
        // Between ticks: the picture going, another channel in it, or Twitch's video starting.
        const layer = found.picture.parentElement!;
        observer.observe(layer, { childList: true });
        observer.observe(found.picture, { attributes: true, attributeFilter: ['style', OFFLINE_TAG] });
        watched = found.picture.closest(ctx.site.page!.player.join(', '));
        for (const type of MEDIA) watched?.addEventListener(type, check, true);
      };
      const observer = new MutationObserver(check);
      const seen = () => {
        check();
        showing?.sync();
      };
      const again = () => {
        close();
        check();
      };
      const motion = win?.matchMedia?.('(prefers-reduced-motion: reduce)');
      const navigation = (win as (Window & { navigation?: EventTarget }) | null)?.navigation;
      motion?.addEventListener?.('change', again);
      navigation?.addEventListener('currententrychange', check);
      win?.addEventListener('popstate', check);
      doc.addEventListener('visibilitychange', seen);
      const off = onTick(doc, check);
      check();
      stop = () => {
        off();
        close();
        motion?.removeEventListener?.('change', again);
        navigation?.removeEventListener('currententrychange', check);
        win?.removeEventListener('popstate', check);
        doc.removeEventListener('visibilitychange', seen);
      };
    },
    stop() {
      stop?.();
      stop = null;
    },
  };
}

/** What Twitch's video fires when it gets something to play (these don't bubble, so they are caught on the way down). */
const MEDIA = ['loadstart', 'loadedmetadata', 'play', 'playing'] as const;
