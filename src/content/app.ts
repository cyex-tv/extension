// The content script's work, apart from the browser: given a site adapter, settings and a way
// to fetch, it keeps the emote index for the current channel and rewrites chat messages as they
// arrive. Personal emotes are looked up in batches for the chatters seen, when the channel
// allows them. Providers whose own extension is installed are left to it unless the user says
// otherwise (`settings.overrideOthers`).
import { EmoteIndex } from '../chat/index';
import { ChannelLive } from '../live/sources';
import type { SocketFactory } from '../live/socket';
import { type BadgeMap, type BadgeProvider, bttvBadges, cyexDeck, ffzBadges } from '../cosmetics/badges';
import { SevenPresence } from '../live/presence';
import { SeventvCosmetics } from '../cosmetics/seventv';
import { ffzRoomBadges, roomBadgeCss } from '../cosmetics/ffz-room';
import { satorinoBadges, chatsenBadges, dankchatBadges, ffzapBadges, homiesBadges } from '../cosmetics/extra-badges';
import { printedEarlier } from '../features/looks/timestamps';
import { BADGE_SETS } from '../features/tools-settings';
import { COSMETICS_URL, CyexCosmetics, FONT_MESSAGE, type PaintCss, USERS_MAX, avifSupported, loadCatalog, lookupUsers, paintCss } from '../cosmetics/cyextv';
import { NAME_FONT_CSS, NameFonts, clearFonts, fontFits, setFont } from '../cosmetics/name-fonts';
import { notes } from '../features/people/notes';
import { CosmeticsLive } from '../live/cosmetics';
import { isActive, placeMotion, setPaused } from '../chat/motion';
import { type ModifierMode, newBudget } from '../chat/modifiers';
import { tokenize } from '../chat/tokenize';
import { type Heard, type HeardLog, heardInfo, heardOn, listenHeard } from './heard';
import { UsageCounter } from './usage';
import { EMOTE_CLASS, STYLES, type RenderOptions, renderEmotes, textOf } from '../chat/render';
import { dropParts, followNode, isSiteText, restoreWords, siteWrote, unswap } from '../chat/text';
import { changedWords } from '../features/looks/clean';
import { PROVIDERS } from '../providers';
import { API as CYEXTV_API, EVENT_PER_CHATTER_MAX, type EventSet, LOOKUP_MAX, cyexChannel, chatterSets, eventSetsById } from '../providers/cyextv';
import type { EmoteSet, FetchJson, ProviderId } from '../providers/types';
import { FEATURES } from '../features/index';
import { EMOTE_CHANGES_EVENT, emoteChange } from '../features/emotes/changes';
import { cameSince, type Feature, type FeatureContext, type MessageInfo, type Other, shouldRun } from '../features/types';
import type { Settings } from '../settings';
import { twitchChatCss, twitchLayoutCss } from '../sites/twitch-appearance';
import { kickCss } from '../sites/kick-appearance';
import { PIN_EVENT } from '../sites/pins';
import { siteLook } from '../ui/site-tokens';
import { type Channel, type Site, loginFromPath } from '../sites/index';

/** The waits before asking a provider that didn't answer again; the last one repeats. */
const RETRY_MS = [5_000, 15_000, 60_000, 300_000];
/** Chatters are looked up in batches: soon after the first new one, then on a slower beat so a busy chat fills each request. */
const FIRST_BATCH_MS = 250;
const NEXT_BATCH_MS = 1500;
/**
 * How long until what a live event changed is read (a chatter's personal or event sets, an event
 * set, the global set): a random time between the two, as everyone who sees it hears of it at once.
 */
export const ASK_AGAIN_MS = [2000, 6000] as const;
const askAgainWait = () => ASK_AGAIN_MS[0] + Math.random() * (ASK_AGAIN_MS[1] - ASK_AGAIN_MS[0]);
/** After a chatter lookup that failed the next one waits this long: a busy server asks for 5 s (`Retry-After`), and not everyone at once. */
export const LOOKUP_HELD_MS = [5000, 7000] as const;
/** Messages waiting for the next flush, at most (a hidden tab can go long without one). */
export const PENDING_MAX = 500;
/** A message that waited longer than this for the features (its channel was unknown) is no news any more. */
const HEARD_LATE_MS = 60_000;
/** Lines drawn before the browser gets its turn, on a page that keeps every line in it (Twitch). */
const SLICE = 16;
const SLICE_MS = 5;
/**
 * Kick draws only the rows near the view (about 36), and all of them anew for each message once its
 * list is full: they are done together, or the words of emotes would show until their turn came.
 */
const SLICE_REDRAWN = 100;
/** Messages heard of that a new App goes through again, for the features' logs. */
const HEARD_AGAIN = 500;
/** Chatters remembered as recently asked about (personal emotes, cyex.tv looks), at most; the oldest go. */
export const SEEN_MAX = 5000;
/** cyex deck's badge spec asks for every 30 minutes; BTTV's and FFZ's lists change as rarely. */
export const BADGE_REFRESH_MS = 30 * 60_000;
/**
 * Our badges in Kick's badge row (a flex row, gap 4px, 4px before the name) look like Kick's own:
 * centred, the row's gap between pictures. Where Kick drew no badges the row we made is
 * `display: contents`, so the 4px before the name comes from our span.
 */
const KICK_BADGE_CSS = `
#chatroom-messages .cyextv-badges{display:inline-flex;align-items:center;align-self:center;gap:4px}
#chatroom-messages .cyextv-badges>img{margin:0;height:calc(1em*18/13);min-height:16px}
#chatroom-messages [data-cyextv="badge-slot"]>.cyextv-badges{margin-inline-end:4px}`;
/** Badge lists that arrive together redraw the chatters on screen once. */
export const SCREEN_RELOOK_MS = 100;
/** Badge lists fetched on a timer; 7TV's arrive over its socket instead. */
const BADGE_SOURCES: Partial<Record<BadgeProvider, (f: FetchJson) => Promise<BadgeMap>>> = {
  cyexdeck: cyexDeck,
  bttv: bttvBadges,
  ffz: ffzBadges,
  // Extra badge sets (Twitch only), each behind its switch and optional host permission.
  ffzap: ffzapBadges,
  chatsen: chatsenBadges,
  dankchat: dankchatBadges,
  homies: homiesBadges,
  satorino: satorinoBadges,
};
const PERSONAL_TTL_MS = 10 * 60_000;
const OWN_AGAIN_MS = 60_000;
/** Event sets kept by ID (ADR 0044), at most; the oldest go. */
const EVENT_CACHE_MAX = 200;
/** cyex.tv cosmetics: an answer stands this long. */
const LOOKS_TTL_MS = 10 * 60_000;
/** One the socket had to let go (a very busy chat) is asked about again sooner: nobody tells us of their changes. */
const LOOKS_LET_GO_MS = 2 * 60_000;
/** The catalog is revalidated (ETag) this often as well as on events. */
export const CATALOG_REFRESH_MS = 30 * 60_000;
/** How often the app checks that it still watches the chat list the site shows. */
export const ROOT_CHECK_MS = 1000;
/**
 * Kick fills a chat it just opened with earlier lines, after we started: for this long, a line whose
 * printed time is an earlier minute is one of those. Not for longer, so a computer whose clock runs
 * fast doesn't make every line look old.
 */
const BACKLOG_MS = 15_000;
const PAINT_PROPS = ['background-image', 'background-clip', '-webkit-background-clip', '-webkit-text-fill-color', 'color', 'filter', 'background-size', 'background-repeat'];

/** When each message first reached us (0: it was already on the page at load); shared across Apps so a restart keeps the times. */
const arrived = new WeakMap<Element, number>();

/** The settings that decide how emotes and badges are drawn: unchanged, the drawn ones can stay. */
const drawnBy = (s: Settings) =>
  JSON.stringify([s.animations, s.animateOnlyFocused, s.tooltips, s.emoteFx, s.order, s.emotes, s.overrideOthers, s.cosmetics, s.badgeSets, s.page?.replay, s.disabledChannels]);

/** What an App knows of the page it runs on. After a settings change the next one takes it over, so chat never goes back to plain text. */
export type Known = {
  channel: Channel;
  globals: Map<ProviderId, EmoteSet>;
  channelSets: Map<ProviderId, EmoteSet>;
  allowPersonal: boolean;
  modifierMode: ModifierMode;
  /** Of the chatters on screen; the others are looked up again when they write. */
  personal: Map<string, EmoteSet>;
  events: Map<string, string[]>;
  eventSets: Map<string, EventSet>;
  /** A live event said these changed, and they weren't read yet. */
  globalStale?: boolean;
  eventsStale?: boolean;
  channelStale?: ProviderId[];
  badges: Map<BadgeProvider, BadgeMap>;
  cyexLooks: CyexCosmetics | null;
  seventvLooks: SeventvCosmetics | null;
  /** Whether the emotes and badges drawn stay as they are under the next settings. */
  keepDrawn: boolean;
};

/** Whether a set that was loaded again is the one we have (nothing to draw again then). */
export function sameSet(a: EmoteSet | undefined, b: EmoteSet): boolean {
  return !!a && a.setId === b.setId && a.emotes.length === b.emotes.length && JSON.stringify(a.emotes) === JSON.stringify(b.emotes);
}

/** What each badge row shows, so one that stays the same isn't drawn again (its pictures would blink). */
const drawnBadges = new WeakMap<Element, string>();

export type AppDeps = {
  /** What the App before this one knew (see `App.known`). */
  known?: Known | null;
  site: Site;
  fetch: FetchJson;
  settings: Settings;
  doc?: Document;
  now?: () => number;
  /** Live updates; tests pass a fake socket, or `null` for none. */
  sockets?: SocketFactory | null;
  /** Per-device storage for features (favourites, usage); null in tests. */
  local?: ExtStorageArea | null;
  /** The chat features to run; the full list by default. */
  features?: Feature[];
  /** Messages to the background (link previews, notifications); none in tests. */
  openUsercardSettings?: (key?: string) => void;
  /** What the background keeps for this address is out of date: the next read asks the API. */
  outdated?: (url: string) => void;
  send?: (message: unknown) => Promise<unknown>;
};

export class App {
  readonly index: EmoteIndex;
  private channel: Channel | null = null;
  /** When the chat list we watch now was found. */
  private listSince = 0;
  /** Sets by provider, filled in as each provider answers (a slow one never holds the others back). */
  private globals = new Map<ProviderId, EmoteSet>();
  private channelSets = new Map<ProviderId, EmoteSet>();
  /** A redraw of the messages on screen is queued (sets arrived after they were drawn). */
  private redrawQueued = false;
  private allowPersonal = false;
  /** What the channel allows of emote modifiers (cyex.tv's channel setting; `all` until read). */
  private modifierMode: ModifierMode = 'all';
  private personalSeen = new Map<string, number>();
  private personalQueue = new Set<string>();
  private personalTimer: ReturnType<typeof setTimeout> | null = null;
  /** Chatters on screen whose personal set changed, until they are asked about again (see `ASK_AGAIN_MS`). */
  private personalChanged = new Set<string>();
  private changedTimer: ReturnType<typeof setTimeout> | null = null;
  /** When each kind of chatter lookup last went out. */
  private personalAt = -Infinity;
  private looksAt = -Infinity;
  /** What each chatter's emotes are made of: their personal set and the IDs of their event sets (newest first). */
  private chatterPersonal = new Map<string, EmoteSet>();
  private chatterEvents = new Map<string, string[]>();
  /** Earned event sets by ID, with their versions. */
  private eventSets = new Map<string, EventSet>();
  private eventTimer: ReturnType<typeof setTimeout> | null = null;
  /** The global set was switched and isn't read yet. */
  private globalTimer: ReturnType<typeof setTimeout> | null = null;
  /** Chatters whose event sets changed to some we don't hold yet: the newest news of each. */
  private holderNews = new Map<string, { ids: string[] }>();
  /** Those of them whose sets aren't asked for yet. */
  private holderWaiting = new Set<string>();
  private holderTimer: ReturnType<typeof setTimeout> | null = null;
  /** The signed-in chatter's ID, once a line of theirs was here: their own changes don't wait. */
  private selfId: string | null = null;
  /** No chatter lookup before this time (one just failed). */
  private personalHeld = -Infinity;
  private observer: MutationObserver | null = null;
  private badges = new Map<BadgeProvider, BadgeMap>();
  private badgeTimer: ReturnType<typeof setInterval> | null = null;
  private live: ChannelLive | null;
  /** 7TV badges and paints seen in the current channel. */
  private presence: SevenPresence | null = null;
  private seventvLooks: SeventvCosmetics | null = null;
  /** cyex.tv badges and paints: the catalog and the chatters seen. */
  private cyexLooks: CyexCosmetics | null = null;
  private cyexLive: CosmeticsLive | null = null;
  /** The fonts names show in; null while switched off. */
  private nameFonts: NameFonts | null = null;
  private unwatchNicks: (() => void) | null = null;
  private looksSeen = new Map<string, number>();
  private looksQueue = new Set<string>();
  private looksGeneration = 0;
  /** Whose look the socket brought since the lookups under way were sent: newer than what those find. */
  private looksHeard = new Map<string, number>();
  /** No look lookup before this time (one just failed). */
  private looksHeld = -Infinity;
  private appearanceStyle: HTMLStyleElement | null = null;
  usage?: UsageCounter;
  private channelRequest = 0;
  private setRequest = 0;
  /** Each provider's newest load of the channel's set. */
  private setLoads = new Map<ProviderId, object>();
  private personalGeneration = 0;
  private looksTimer: ReturnType<typeof setTimeout> | null = null;
  private catalogTimer: ReturnType<typeof setInterval> | null = null;
  /** The catalog may have changed and isn't read yet. */
  private catalogSoon: ReturnType<typeof setTimeout> | null = null;
  private doc: Document;
  /** Set by stop(): queued work (frames, timers, awaits) checks it and quits. */
  private stopped = false;
  /** Lines from before this were counted for emote use by the App that saw them come. */
  private startedAt = 0;
  /** Messages the features have already seen (per App: a new App runs them again). */
  private seen = new WeakSet<Element>();
  private now: () => number;

  constructor(private deps: AppDeps) {
    this.doc = deps.doc ?? document;
    if (deps.send && deps.local) this.usage = new UsageCounter(deps.send);
    this.now = deps.now ?? Date.now;
    this.index = new EmoteIndex(deps.settings.order);
    this.live = deps.sockets === null ? null : new ChannelLive(deps.sockets);
    this.allFeatures = deps.features ?? FEATURES.map((f) => f());
  }

  /** What the next App, under the settings `next`, can start with; null when it had better start from nothing. */
  known(next: Settings): Known | null {
    // The mirror is part of every 7TV picture's address.
    if (this.stopped || !this.observer || !this.channel || next.sevenMirror !== this.settings.sevenMirror) return null;
    const here = new Set(this.onScreen().map((m) => m.dataset.cyextvUid!));
    if (this.selfId) here.add(this.selfId);
    const ofThose = <T>(all: Map<string, T>) => new Map([...all].filter(([id]) => here.has(id)));
    return {
      channel: this.channel,
      globals: new Map(this.globals),
      channelSets: new Map(this.channelSets),
      allowPersonal: this.allowPersonal,
      modifierMode: this.modifierMode,
      personal: ofThose(this.chatterPersonal),
      events: ofThose(this.chatterEvents),
      eventSets: new Map(this.eventSets),
      globalStale: this.globalTimer !== null,
      eventsStale: this.eventTimer !== null || this.failed.has('events'),
      channelStale: this.live?.waiting ?? [],
      badges: new Map(this.badges),
      cyexLooks: this.cyexLooks,
      seventvLooks: this.seventvLooks,
      keepDrawn: drawnBy(next) === drawnBy(this.settings),
    };
  }

  /** Starts with what the App before this one knew. */
  private takeOver(k: Known) {
    this.channel = k.channel;
    this.globals = k.globals;
    this.channelSets = k.channelSets;
    this.allowPersonal = k.allowPersonal;
    this.modifierMode = k.modifierMode;
    this.chatterPersonal = k.personal;
    this.chatterEvents = k.events;
    this.eventSets = k.eventSets;
    this.badges = k.badges;
    if (this.settings.cosmetics.cyextv) this.cyexLooks = k.cyexLooks;
    if (this.seventvCosmeticsOn()) this.seventvLooks = k.seventvLooks;
    this.rebuild();
    for (const id of new Set([...k.personal.keys(), ...k.events.keys()])) this.applyChatter(id);
    if (k.globalStale) this.globalChanged();
    if (k.eventsStale) this.scheduleEventRefresh();
  }

  private allFeatures: Feature[];
  /** The features running now (switched on, not left to another extension). */
  private running: Feature[] = [];

  /** Other emote extensions found on the page. */
  others(): Other[] {
    return (this.doc.documentElement.dataset.cyextvOthers ?? '').split(',').filter((o): o is Other => o === '7tv' || o === 'bttv' || o === 'ffz');
  }

  private featureContext(): FeatureContext {
    return {
      doc: this.doc,
      site: this.deps.site,
      settings: this.settings,
      index: this.index,
      seedSeven: (id, paint, badge) => {
        if (this.seventvCosmeticsOn() && this.seventvLooks?.seed(id, paint, badge)) this.relook([id]);
      },
      cardPaint: id => this.paintFor(id),
      watchCardPaint: listener => {
        this.cardListener = listener;
        return () => { if (this.cardListener === listener) this.cardListener = undefined; };
      },
      nameFont: id => this.fontFor(id),
      now: this.now,
      channel: () => this.channel,
      others: () => this.others(),
      local: this.deps.local ?? null,
      fetch: this.deps.fetch,
      ...(this.deps.openUsercardSettings ? { openUsercardSettings: this.deps.openUsercardSettings } : {}),
      ...(this.deps.send ? { send: this.deps.send } : {}),
    };
  }

  /** Whether the window is in use; only tracked while "animate only when focused" is on. */
  private active = true;
  private focusListeners: (() => void) | null = null;

  /** Animated pictures are on: the setting says so, and (when asked) the window is the one in use. */
  moving(): boolean {
    return this.settings.animations === 'on' && (!this.settings.animateOnlyFocused || this.active);
  }

  private renderOptions(): RenderOptions {
    const s = this.settings;
    return { animations: s.animations, tooltips: s.tooltips, pausable: s.animateOnlyFocused, paused: !this.moving(), effects: s.emoteFx.effects, modifiers: s.emoteFx.modifiers ? this.modifierMode : 'off' };
  }

  /** Freezes or releases the moving pictures and the cyex.tv image paints when the window's focus changes. */
  private watchFocus() {
    if (this.settings.animations !== 'on' || !this.settings.animateOnlyFocused) return;
    const view = this.doc.defaultView;
    this.active = isActive(this.doc);
    // Pictures kept from the run before a settings change were released when it stopped.
    if (!this.active) setPaused(this.doc, true);
    const change = () => {
      const now = isActive(this.doc);
      if (this.stopped || now === this.active) return;
      this.active = now;
      setPaused(this.doc, !now);
      // Image paints of cyex.tv have a still too: draw those names again.
      this.doc.querySelectorAll<HTMLElement>('[data-cyextv-uid]').forEach((m) => {
        const name = this.deps.site.nameElement(m);
        const sender = m.getAttribute('data-cyextv-uid');
        if (!name || !sender || !name.dataset.cyextvPaint?.startsWith('cyextv:')) return;
        this.clearPaint(name);
        this.applyPaint(m, sender);
      });
    };
    view?.addEventListener('focus', change);
    view?.addEventListener('blur', change);
    this.doc.addEventListener('visibilitychange', change);
    this.focusListeners = () => {
      view?.removeEventListener('focus', change);
      view?.removeEventListener('blur', change);
      this.doc.removeEventListener('visibilitychange', change);
    };
  }

  /** (Re)starts the features that should run, given the settings and the other extensions. */
  private startFeatures() {
    for (const f of this.running) f.stop?.();
    const others = this.others();
    this.running = this.allFeatures.filter((f) => shouldRun(f, this.settings, others));
    const ctx = this.featureContext();
    for (const f of this.running) {
      try {
        f.start?.(ctx);
      } catch (e) {
        console.warn('[cyex.tv]', f.id, e);
      }
    }
    // Changed words are put back line by line, as each is judged again (see `process`).
    changedWords.take();
  }

  /** IDs of the features running now. */
  features(): string[] {
    return this.running.map((f) => f.id);
  }

  get settings(): Settings {
    return this.deps.settings;
  }

  /** A color or corner change needn't replace sockets, drafts or chat history. */
  updateAppearance(next: Settings): boolean {
    const { corners, twitchAccent, twitchColor, twitchCorners } = next;
    const updated = { ...this.settings, corners, twitchAccent, twitchColor, twitchCorners };
    if (this.stopped || JSON.stringify(updated) !== JSON.stringify(next)) return false;
    this.deps.settings = updated;
    if (this.observer) this.doc.documentElement.dataset.cyextvCorners = updated.corners;
    this.styleAppearance();
    return true;
  }

  private styleAppearance() {
    const platform = this.deps.site.platform;
    const css = this.disabledHere()
      ? ''
      : platform === 'twitch'
        ? [twitchLayoutCss(this.settings), this.channel ? twitchChatCss(this.settings) : ''].filter(Boolean).join('\n')
        : platform === 'kick'
          ? kickCss(this.settings)
          : '';
    if (!css) {
      this.appearanceStyle?.remove();
      this.appearanceStyle = null;
      return;
    }
    this.appearanceStyle ??= this.doc.createElement('style');
    if (this.appearanceStyle.textContent !== css) this.appearanceStyle.textContent = css;
    if (!this.appearanceStyle.isConnected) (this.doc.head ?? this.doc.documentElement).append(this.appearanceStyle);
  }

  /** Providers whose emotes we draw here: switched on, available on this site, not left to their own extension. */
  enabled(): ProviderId[] {
    const others = (this.doc.documentElement.dataset.cyextvOthers ?? '').split(',').filter(Boolean);
    return this.settings.order.filter(
      (id) =>
        this.settings.emotes[id] &&
        PROVIDERS[id].platforms.includes(this.deps.site.platform) &&
        (this.settings.overrideOthers || !others.includes(id)),
    );
  }

  /** Whether the user switched the extension off for this channel. */
  disabledHere(): boolean {
    return !!this.channel && this.settings.disabledChannels.includes(`${this.channel.platform}:${this.channel.login}`);
  }

  private rebuild() {
    const on = new Set(this.enabled());
    this.index.setSets([...this.globals.values(), ...this.channelSets.values()].filter((s) => on.has(s.provider)));
  }

  /** Sets changed: rebuild the index and, once started, draw the messages on screen again (once per frame). */
  private setsArrived() {
    this.rebuild();
    if (!this.observer || this.redrawQueued || this.stopped) return;
    this.redrawQueued = true;
    later(this.doc, () => {
      this.redrawQueued = false;
      if (this.stopped) return;
      this.draw([...this.deps.site.messages(this.doc), ...this.pins]);
    });
  }

  /** Global sets, each provider on its own: chat runs meanwhile and is redrawn as each one arrives. */
  async loadGlobals(ids = this.enabled()) {
    await Promise.allSettled(
      ids.map(async (id) => {
        const set = await this.orRetry(`global:${id}`, () => PROVIDERS[id].global(this.deps.fetch));
        if (this.stopped || sameSet(this.globals.get(id), set)) return;
        this.globals.set(id, set);
        this.setsArrived();
      }),
    );
  }

  /**
   * Loads that failed, tried again until they answer: `global:<provider>`, `channel:<provider>`,
   * `catalog` (badges and paints), `switched` (the global set after a switch) and `events` (event
   * sets after an edit).
   */
  private failed = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private retriedAt = -Infinity;

  /** Runs a load and notes whether it failed, for the next try. */
  private async orRetry<T>(key: string, load: () => Promise<T>, current = () => !this.stopped): Promise<T> {
    try {
      const got = await load();
      if (current()) this.failed.delete(key);
      return got;
    } catch (e) {
      if (current()) {
        this.failed.add(key);
        this.retrySoon();
      }
      throw e;
    }
  }

  private retrySoon() {
    if (this.retryTimer || this.stopped) return;
    const wait = RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)]!;
    // Spread out, so a provider that comes back isn't met by everyone at once.
    this.retryTimer = setTimeout(() => void this.retry(), wait * (0.8 + Math.random() * 0.4));
  }

  /** Asks again only for what failed. */
  private async retry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.stopped || !this.failed.size) return;
    this.retriedAt = this.now();
    const on = this.enabled();
    const of = (kind: string) => on.filter((id) => this.failed.has(`${kind}:${id}`));
    const [globals, channels, ch] = [of('global'), of('channel'), this.channel];
    const [catalog, switched, events] = [this.failed.has('catalog'), this.failed.has('switched'), this.failed.has('events')];
    this.failed.clear();
    const othersDone = Promise.all([this.loadGlobals(globals), catalog && this.loadCatalog(true), switched && this.reloadCyexGlobal(), events && this.refreshEventSets()]);
    const sets = () => `${this.channelSets.get('7tv')?.setId} ${this.channelSets.get('cyextv')?.setId}`;
    const before = sets();
    if (ch && channels.length && (await this.loadChannel(ch, false, channels)) && sets() !== before) this.watchLive(ch);
    await othersDone;
    if (!this.failed.size) this.retries = 0;
  }

  /** Back online, or the tab is looked at again: no need to sit out the wait. */
  private retryNow = () => {
    if (!this.failed.size || this.doc.hidden) return;
    if (this.now() - this.retriedAt > RETRY_MS[0]!) return void this.retry();
    // Asked a moment ago: not again at once, but soon.
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retries = 0;
    this.retrySoon();
  };

  /** The channel's sets being loaded (see `syncChannel`); tests await it. */
  channelLoad: Promise<void> = Promise.resolve();

  /**
   * Notes a channel change and starts loading its sets, without waiting for them: messages are
   * processed (hidden people, ignores, highlights) at once and redrawn as each provider answers.
   * True when the channel changed.
   */
  async syncChannel(): Promise<boolean> {
    const request = ++this.channelRequest;
    const ch = await this.deps.site.channel();
    if (this.stopped || request !== this.channelRequest) return false;
    if (!ch || (this.channel && ch.id === this.channel.id && ch.platform === this.channel.platform)) return false;
    this.channel = ch;
    for (const key of this.failed) if (key.startsWith('channel:')) this.failed.delete(key);
    this.retries = 0;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.failed.size) this.retrySoon();
    // Standalone channel sync can precede the chat observer and the first draw.
    if (!this.observer) for (const line of this.doc.querySelectorAll('[data-cyextv-uid]')) {
      this.indexLine(line, this.deps.site.sender(line) ?? undefined);
    }
    this.styleAppearance();
    this.presence?.stop();
    this.presence = null;
    this.live?.stop();
    // Another channel: none of the last one's sets, cosmetics or personal-emote permission.
    this.seventvLooks = null;
    this.channelSets = new Map();
    this.allowPersonal = false;
    this.modifierMode = 'all';
    this.clearPersonal();
    this.rebuild();
    this.enterChannel(ch);
    // What came while the channel was still the last one, and for the logs what was heard here before.
    if (this.heard) this.hear(this.heard.of(ch.login), 'old');
    return true;
  }

  /** `waiting`: sets a live event said changed, not read yet by the App before this one. */
  private enterChannel(ch: Channel, waiting?: ProviderId[]) {
    void this.loadRoomBadges(ch);
    if (this.deps.local) this.usage?.watch(ch, this.deps.local,
      this.settings.shareEmoteCounts ? () => this.channel === ch && !this.stopped &&
        !!this.channelSets.get('cyextv')?.emotes.length && !!this.deps.site.chatRoots?.(this.doc).length &&
        !this.replayPage() : undefined);
    this.channelLoad = this.afterChannel(ch, waiting);
  }

  /** A past broadcast or a clip: nothing there is live. */
  private replayPage(): boolean {
    return this.deps.site.replayPage?.(this.doc) ?? /^\/(videos|clip)\//.test(this.doc.location?.pathname ?? '');
  }

  private clearPersonal() {
    this.personalGeneration++;
    if (this.personalTimer) clearTimeout(this.personalTimer);
    this.personalTimer = null;
    this.forgetChanged();
    this.personalQueue.clear();
    this.personalSeen.clear();
    this.chatterPersonal.clear();
    this.chatterEvents.clear();
    this.index.clearPersonal();
    this.cyexLive?.watchSets([]);
  }

  private async afterChannel(ch: Channel, waiting?: ProviderId[]) {
    if (!(await this.loadChannel(ch, false)) || this.stopped) return;
    this.watchLive(ch, waiting);
  }

  /** (Re)loads the current channel's sets, each provider as it answers; false when the channel changed meanwhile. */
  private async loadChannel(ch: Channel, fresh: boolean, only?: ProviderId[]): Promise<boolean> {
    // Asking a few again leaves the others' answers under way alone.
    const request = only ? this.setRequest : ++this.setRequest;
    const current = () => request === this.setRequest && this.channel === ch && !this.stopped;
    await Promise.allSettled(
      (only ?? this.enabled()).map(async (id) => {
        const load = {};
        this.setLoads.set(id, load);
        // Two changes in a row can be answered in the other order: the later load counts.
        const newest = () => current() && this.setLoads.get(id) === load;
        const set = await this.orRetry(`channel:${id}`, () => id === 'cyextv'
          ? cyexChannel(this.deps.fetch, ch.platform, ch.id, fresh, (allow, mode) => {
              if (!newest() || (allow === this.allowPersonal && mode === this.modifierMode)) return;
              if (!allow) this.clearPersonal();
              this.allowPersonal = allow;
              this.modifierMode = mode;
              this.wantOwn();
              if (fresh) this.setsArrived();
            })
          : PROVIDERS[id].channel(this.deps.fetch, ch.platform, ch.id, fresh), newest);
        if (!newest()) return;
        // A live reload: tell chat what changed (the emote changes feature draws a line).
        const before = this.channelSets.get(id);
        if (fresh && before) {
          const change = emoteChange(before, set);
          if (change) this.doc.dispatchEvent(new CustomEvent(EMOTE_CHANGES_EVENT, { detail: change }));
        }
        if (sameSet(before, set)) return;
        this.channelSets.set(id, set);
        this.setsArrived();
      }),
    );
    return current();
  }

  /** Live updates for the channel's cyex.tv and 7TV sets: a change reloads the one that changed. */
  private watchLive(ch: Channel, waiting = this.live?.waiting ?? []) {
    if (this.stopped || !this.live) return;
    const on = this.enabled();
    if (this.seventvLooks === null || !this.seventvCosmeticsOn()) this.seventvLooks = this.seventvCosmeticsOn() ? new SeventvCosmetics(ch.platform) : null;
    const setOf = (p: ProviderId) => this.channelSets.get(p)?.setId;
    const cyex = setOf('cyextv');
    if (!this.presence && (ch.platform === 'twitch' || ch.platform === 'kick') && this.settings.sevenPresence && this.seventvLooks &&
        !this.disabledHere() && !this.doc.documentElement.dataset.cyextvOthers?.split(',').includes('7tv') &&
        !this.replayPage()) {
      this.presence = new SevenPresence(this.doc, ch.id, this.deps.fetch, () => this.deps.site.self(this.doc), this.now, ch.platform);
    }
    const seven = setOf('7tv');
    this.live.watch(
      {
        platform: ch.platform,
        channelId: ch.id,
        cyextvSet: cyex,
        seventvSet: seven,
        cyextv: on.includes('cyextv'),
        seventv: on.includes('7tv'),
        waiting: waiting.filter((id) => on.includes(id)),
        session: id => { if (ch === this.channel) this.presence?.hello(id); },
        seventvCosmetics: this.seventvLooks ?? undefined,
        looks: (ids) => {
          this.relook(ids);
          this.capLooks();
        },
      },
      (changed) => {
        if (this.channel !== ch || this.stopped) return;
        void this.loadChannel(ch, true, changed).then((same) => {
          if (same && !this.stopped && (setOf('7tv') !== seven || setOf('cyextv') !== cyex)) this.watchLive(ch);
        });
      },
    );
  }

  /** 7TV badges and paints are wanted here: switched on, and not left to 7TV's own extension. */
  seventvCosmeticsOn(): boolean {
    const others = (this.doc.documentElement.dataset.cyextvOthers ?? '').split(',');
    return this.settings.cosmetics['7tv'] && (this.settings.overrideOthers || !others.includes('7tv'));
  }

  /** Badge providers switched on that apply on this site, in the order they show. */
  badgeProviders(): BadgeProvider[] {
    const all = (['cyextv', 'cyexdeck', '7tv', 'bttv', 'ffz'] as const).filter((p) => (p === '7tv' ? this.seventvCosmeticsOn() : this.settings.cosmetics[p]));
    // cyex.tv and 7TV cosmetics are keyed by platform and user ID, so they work on Kick too.
    if (this.deps.site.platform !== 'twitch') return all.filter((p) => p === 'cyextv' || p === '7tv');
    // Then the extra badge sets switched on (Twitch IDs only).
    return [...all, ...BADGE_SETS.filter((b) => this.settings.badgeSets?.[b])];
  }

  /** Loads every enabled badge provider's list; a failing one keeps what it had. */
  async loadBadges() {
    const on = this.badgeProviders().filter((p) => BADGE_SOURCES[p]);
    await Promise.allSettled(
      on.map(async (p) => {
        const list = await BADGE_SOURCES[p]!(this.deps.fetch);
        if (this.stopped) return;
        this.badges.set(p, list);
        // Chat was drawn before this list came: put the badges on the chatters on screen, once for
        // the lists that arrive together.
        if (this.observer) this.relookScreenSoon();
      }),
    );
  }

  private screenRelook: ReturnType<typeof setTimeout> | null = null;
  /** Redraws the looks of every chatter on screen, at most once per `SCREEN_RELOOK_MS`. */
  private relookScreenSoon() {
    if (this.screenRelook) return;
    this.screenRelook = setTimeout(() => {
      this.screenRelook = null;
      if (this.stopped || !this.observer) return;
      this.relook([...new Set(this.onScreen().map((m) => m.dataset.cyextvUid ?? ''))]);
    }, SCREEN_RELOOK_MS);
  }

  /** Tagged lines in the chat parts watched (the whole page only while none is known). */
  private onScreen(): HTMLElement[] {
    const scopes: ParentNode[] = this.broad || !this.roots.length ? [this.doc] : this.roots;
    const pins = scopes.includes(this.doc) ? [] : this.pins.filter((p): p is HTMLElement => p.hasAttribute('data-cyextv-uid'));
    return [...scopes.flatMap((r) => [...r.querySelectorAll<HTMLElement>('[data-cyextv-uid]')]), ...pins];
  }

  /** The channel's own FFZ mod and VIP badges, over Twitch's. FFZ's own extension draws them itself. */
  private async loadRoomBadges(ch = this.channel) {
    const id = 'cyextv-ffz-room';
    if (this.roomBadgesOf !== ch) this.doc.getElementById(id)?.remove();
    this.roomBadgesOf = ch;
    if (!ch || ch.platform !== 'twitch' || !this.settings.cosmetics.ffz || this.disabledHere() || this.others().includes('ffz')) return;
    const badges = await ffzRoomBadges(this.deps.fetch, ch.id).catch(() => null);
    // One that fails keeps what it had, until the next round.
    if (!badges || this.stopped || this.channel !== ch) return;
    const css = roomBadgeCss(badges, `${this.deps.site.messageSelector}, .viewer-card, .cyextv-uc-row`);
    const style = this.doc.getElementById(id) ?? this.doc.createElement('style');
    style.id = id;
    if (style.textContent !== css) style.textContent = css;
    if (!css) style.remove();
    else if (!style.isConnected) this.doc.head.append(style);
  }
  private roomBadgesOf: Channel | null = null;

  /** The badges a chatter shows, provider by provider. */
  badgesOf(userId: string) {
    return this.badgeProviders().flatMap((p) => {
      if (p === 'cyextv') {
        const b = this.cyexLooks?.badgeOf(userId);
        return b ? [b] : [];
      }
      if (p === '7tv') {
        const b = this.seventvLooks?.badgeOf(userId);
        return b ? [b] : [];
      }
      return this.badges.get(p)?.get(userId) ?? [];
    });
  }

  /** The paint a chatter shows: cyex.tv's when they have one, else 7TV's. */
  private paintFor(sender: string): { id: string; name: string; source: string; css: PaintCss } | null {
    const cyex = this.settings.cosmetics.cyextv ? this.cyexLooks?.paintOf(sender) : undefined;
    const css = cyex ? paintCss(cyex, { animated: this.moving(), avif: avifSupported() }) : null;
    if (cyex && css) return { id: `cyextv:${cyex.id}`, name: cyex.name, source: 'cyex.tv', css };
    const paint = this.seventvCosmeticsOn() ? this.seventvLooks?.paintOf(sender) : undefined;
    if (!paint) return null;
    return {
      id: paint.id,
      name: paint.name,
      source: '7TV',
      css: { backgroundImage: paint.backgroundImage, backgroundSize: 'cover', backgroundRepeat: '', filter: paint.filter, ...(paint.color ? { color: paint.color } : {}) },
    };
  }

  /** The colour a painted name had before, to give back. */
  private readonly ownColor = new WeakMap<HTMLElement, { shown: string; painted: string; readable?: string }>();

  private clearPaint(name: HTMLElement) {
    if (name.dataset.cyextvPaint === undefined) return;
    const own = this.ownColor.get(name);
    // A name the site reused for someone else (a pinned message replaced in place) has their colour.
    const color = own && name.style.color !== own.painted ? name.style.color : (own?.shown ?? '');
    for (const p of PAINT_PROPS) name.style.removeProperty(p);
    name.style.color = color;
    if (own?.readable !== undefined) name.dataset.cyextvReadable = own.readable;
    delete name.dataset.cyextvPaint;
    delete name.dataset.cyextvPaintName;
  }

  /** A paint (cyex.tv's or 7TV's) on the chatter's name, or none (taking back one that was there). */
  private applyPaint(message: Element, sender: string) {
    const name = this.deps.site.nameElement(message);
    if (!name) return;
    const paint = this.paintFor(sender);
    if ((name.dataset.cyextvPaint ?? '') === (paint?.id ?? '')) return;
    this.clearPaint(name);
    if (!paint) return;
    const own = { shown: name.style.color, painted: '', readable: name.dataset.cyextvReadable };
    this.ownColor.set(name, own);
    // The paint owns the colour now; the readable-colours feature must not put an old one back.
    delete name.dataset.cyextvReadable;
    name.dataset.cyextvPaint = paint.id;
    // The paint's name, for the user card (deck tools) and the hover label.
    name.dataset.cyextvPaintName = `${paint.name.slice(0, 60)} (${paint.source})`;
    const css = paint.css;
    if (css.backgroundImage) {
      name.style.backgroundImage = css.backgroundImage;
      name.style.setProperty('background-size', css.backgroundSize);
      if (css.backgroundRepeat) name.style.setProperty('background-repeat', css.backgroundRepeat);
      name.style.setProperty('-webkit-background-clip', 'text');
      name.style.setProperty('background-clip', 'text');
      if (css.backgroundImage.endsWith('linear-gradient(currentColor, currentColor)')) {
        // Such a paint keeps its colour and hides the text with text-fill-color instead: its flat
        // under-layer is drawn in currentColor (the paint's colour, else the chatter's own), so a
        // picture that fails or has see-through parts leaves the name readable.
        name.style.setProperty('-webkit-text-fill-color', 'transparent');
        if (css.color) name.style.color = css.color;
      } else name.style.color = 'transparent';
    } else if (css.color) name.style.color = css.color;
    if (css.filter) name.style.filter = css.filter;
    own.painted = name.style.color;
  }

  /** The family of a chatter's name font once it is here, or null. */
  private fontFor(sender: string): string | null {
    const font = this.nameFonts && this.cyexLooks?.fontOf(sender);
    return font ? this.nameFonts!.family(font) : null;
  }

  /**
   * The chatter's name font, when it has every letter of the name as shown. After the features: a
   * nickname, or a name drawn with more than the login, keeps the site's font.
   */
  private applyFont(message: Element, sender: string) {
    const name = this.nameFonts && this.deps.site.nameElement(message);
    if (!name) return;
    const login = name.dataset.cyextvName === 'login';
    const shown = login ? (name.dataset.cyextvLogin ?? '') : name.dataset.cyextvName ? '' : (name.textContent?.trim() ?? '');
    const fits = !name.hasAttribute('data-cyextv-nick') && fontFits(shown);
    setFont(name, fits ? this.fontFor(sender) : null, login ? 'login' : 'name');
  }

  private startFonts() {
    const { cosmetics, nameFonts } = this.settings;
    const { send } = this.deps;
    if (!nameFonts || !cosmetics.cyextv || !send) return;
    this.nameFonts = new NameFonts(
      this.doc,
      async (url) => {
        const file = await send({ type: FONT_MESSAGE, url });
        if (typeof file !== 'string') throw new Error('no font');
        return Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer;
      },
      (id) => this.relook(this.cyexLooks?.wearing(id) ?? []),
      this.now,
    );
    // A name whose nickname was taken off shows its font again.
    this.unwatchNicks = notes.subscribe(() => this.relookScreenSoon());
  }

  /** Lines whose words the site changed after they were first drawn. */
  private readonly rewritten = new WeakSet<Element>();
  // A cold page can deliver hundreds of lines and several catalogs together.
  // Merge work for the same node and yield to Twitch between short slices.
  private readonly drawing = new Map<Element, 'full' | 'looks'>();
  private drawingFrame = false;
  private drawTicket = 0;
  private continueDrawing() {
    const ticket = ++this.drawTicket;
    later(this.doc, () => {
      if (ticket === this.drawTicket && !this.stopped) this.drain();
    });
  }
  private draw(lines: Iterable<Element>, mode: 'full' | 'looks' = 'full') {
    for (const line of lines) {
      if (!line.isConnected) continue;
      if (mode === 'full' || !this.drawing.has(line)) this.drawing.set(line, mode);
    }
    if (this.drawing.size > PENDING_MAX) {
      for (const line of this.drawing.keys()) if (!line.isConnected) this.drawing.delete(line);
    }
    if (!this.drawingFrame && this.drawing.size) this.drain();
  }

  private drain = () => {
    this.drawingFrame = true;
    const whole = !!this.deps.site.redrawn;
    const start = performance.now();
    let count = 0;
    try {
      for (const [line, mode] of this.drawing) {
        this.drawing.delete(line);
        if (this.stopped) break;
        if (!line.isConnected) continue;
        if (mode === 'full') this.process(line);
        else this.refreshLook(line);
        if (whole ? ++count >= SLICE_REDRAWN : ++count >= SLICE || performance.now() - start >= SLICE_MS) break;
      }
    } finally {
      this.drawingFrame = !this.stopped && this.drawing.size > 0;
      if (this.drawingFrame) this.continueDrawing();
    }
  };

  // Cosmetic events frequently arrive one user at a time. Index processed lines
  // only. Newly queued lines read the current look on their first draw.
  private readonly bySender = new Map<string, Set<WeakRef<Element>>>();
  private readonly indexed = new WeakMap<Element, { id: string; ref: WeakRef<Element> }>();
  private untilSweep = 256;
  private indexLine(line: Element, id: string | undefined) {
    const previous = this.indexed.get(line);
    if (previous?.id === id) return;
    if (previous) {
      this.bySender.get(previous.id)?.delete(previous.ref);
      this.indexed.delete(line);
    }
    if (!id) return;
    const ref = new WeakRef(line);
    let bucket = this.bySender.get(id);
    if (!bucket) this.bySender.set(id, bucket = new Set());
    bucket.add(ref);
    this.indexed.set(line, { id, ref });
    if (--this.untilSweep > 0) return;
    this.untilSweep = 256;
    for (const [key, entries] of this.bySender) {
      for (const entry of entries) {
        const node = entry.deref();
        if (!node?.isConnected) {
          entries.delete(entry);
          if (node) this.indexed.delete(node);
        }
      }
      if (!entries.size) this.bySender.delete(key);
    }
  }

  private linesFor(users: string[]) {
    const lines: Element[] = [];
    for (const id of new Set(users)) {
      const bucket = this.bySender.get(id);
      if (!bucket) continue;
      for (const ref of bucket) {
        const line = ref.deref();
        if (line?.isConnected && line.getAttribute('data-cyextv-uid') === id) lines.push(line);
      }
    }
    return lines;
  }

  /** A chatter's badge or paint changed: redraw those parts of their messages on screen. */
  private cardListener: ((ids: string[]) => void) | undefined;
  private relook(userIds: string[]) {
    this.cardListener?.(userIds);
    this.draw(this.linesFor(userIds), 'looks');
  }

  private refreshLook(m: Element) {
    const id = m.getAttribute('data-cyextv-uid');
    if (!id) return;
    if (this.settings.page?.replay === false && this.deps.site.replay?.(m)) return;
    const drawn = m.querySelector('.cyextv-badges');
    // A pinned message keeps the site's own badges only.
    if (!this.deps.site.isPin?.(m) && (!drawn || drawnBadges.get(drawn) !== this.badgeKey(id))) {
      drawn?.remove();
      this.placeBadges(m, id);
    }
    // A cyex.tv paint can change under the same ID, so it is drawn again from scratch.
    const name = this.deps.site.nameElement(m);
    if (name?.dataset.cyextvPaint?.startsWith('cyextv:')) this.clearPaint(name);
    this.applyPaint(m, id);
    this.applyFont(m, id);
  }

  private badgeKey(sender: string): string {
    return JSON.stringify([this.moving(), this.badgesOf(sender).map((b) => [b.urls, b.title, b.color])]);
  }

  private placeBadges(message: Element, sender: string) {
    if (message.querySelector('.cyextv-badges')) return;
    // The list first: Kick's adapter makes a slot where a line has none, which only a badge needs.
    const list = this.badgesOf(sender);
    if (list.length === 0) return;
    const slot = this.deps.site.badgeSlot(message);
    if (!slot) return;
    const wrap = this.doc.createElement('span');
    wrap.className = 'cyextv-badges';
    drawnBadges.set(wrap, this.badgeKey(sender));
    for (const b of list) {
      const img = this.doc.createElement('img');
      const set = (u: readonly [string, string, string]) => `${u[0]} 1x, ${u[1]} 2x, ${u[2]} 4x`;
      const urls = b.stills && !this.moving() ? b.stills : b.urls;
      img.src = urls[0];
      img.srcset = set(urls);
      if (b.stills && this.settings.animations === 'on' && this.settings.animateOnlyFocused) {
        placeMotion(img, { moving: { src: b.urls[0], set: set(b.urls) }, still: { src: b.stills[0], set: set(b.stills) } }, !this.moving());
      }
      img.alt = b.title;
      img.dataset.provider = b.provider;
      img.height = 18;
      img.decoding = 'async';
      if (b.color) img.style.backgroundColor = b.color;
      wrap.append(img);
    }
    // Kick's slot is its badge row itself: ours go at its end, right before the name, as Twitch's do.
    if (this.deps.site.platform === 'kick') slot.append(wrap);
    else slot.before(wrap);
  }

  /** A line Kick loaded with the chat: it was sent before we saw it (see BACKLOG_MS). */
  private fromBacklog(message: Element, sent?: number): boolean {
    const now = this.now();
    if (this.deps.site.platform !== 'kick' || now - this.listSince > BACKLOG_MS) return false;
    // Kick's times are whole seconds.
    if (sent) return sent + 1000 <= this.listSince;
    return printedEarlier(this.deps.site.siteTime?.(message)?.textContent ?? '', new Date(now));
  }

  /** The messages of this page known without their lines (Kick), or null. */
  private heard: HeardLog | null = null;
  private unhear: (() => void) | null = null;

  /** Not of the chat we just left. */
  private ofThisChat(m: Heard): boolean {
    return m.channel === (this.channel?.login ?? loginFromPath(this.doc.location?.pathname ?? ''));
  }

  /**
   * Each message once through the features that want them all; a hidden one stops there, as its line
   * does. `again`: what they had before goes through too, with its own time, or as `old`.
   */
  private hear(messages: Iterable<Heard>, again?: 'same' | 'old') {
    // A past broadcast or a clip: nothing there is live, whatever its list looks like.
    if (this.stopped || this.replayPage()) return;
    const off = this.disabledHere();
    const wants = this.running.filter((f) => f.heard || f.words);
    const counting = !!this.usage?.enabled;
    const now = this.now();
    for (const m of messages) {
      if (!this.ofThisChat(m) || (m.passed && !again)) continue;
      const first = !m.passed;
      // Also when nobody wants it now: it isn't news to a feature switched on later.
      m.passed = true;
      if (off || (!wants.length && !counting)) continue;
      const info = heardInfo(m);
      // News counts from the moment the features get it: they may have started since it came.
      if (first) info.at = m.at && now - m.at <= HEARD_LATE_MS ? now : 0;
      else if (again === 'old') info.at = 0;
      let hidden = false;
      for (const f of wants) {
        if (f.heard && guard(f, () => f.heard!(info)) === false) {
          hidden = true;
          break;
        }
        if (!f.words) continue;
        const said = (text: string) => guard(f, () => f.words!(text, info)) ?? text;
        const text = said(info.text);
        if (text === info.text) continue;
        info.text = text;
        info.parts = info.parts?.map((p) => (p.emote ? p : { ...p, text: said(p.text) }));
      }
      if (first && !hidden && info.at && counting) this.usage!.count(this.emotesIn(info), this.channelSets.get('cyextv'));
    }
  }

  /** The cyex.tv emotes a message's words would be drawn as. */
  private emotesIn(info: MessageInfo) {
    const { effects, modifiers } = this.renderOptions();
    const on = modifiers && modifiers !== 'off' ? { modifiers: { mode: modifiers, budget: newBudget() } } : {};
    return (info.parts ?? [])
      .flatMap((p) => (p.emote ? [] : tokenize(p.text, (w) => this.index.find(w, info.sender ?? undefined), { effects, ...on })))
      .flatMap((t) => (t.kind === 'text' ? [] : t.kind === 'emote' ? [t.emote, ...t.overlays] : t.overlays))
      .filter((e) => e.provider === 'cyextv');
  }

  /** The features started over: their logs are filled again. What was news then is not news now (`at`). */
  private hearAgain() {
    if (this.heard) this.hear(this.heard.latest(HEARD_AGAIN), 'same');
  }

  /** The words a deleted line had, as `prepare` would have left them. */
  private wordsOf(m: Heard | undefined, info: MessageInfo) {
    const said = (text: string) => this.running.reduce((t, f) => (f.words ? (guard(f, () => f.words!(t, info)) ?? t) : t), text);
    info.parts = m?.parts.map((p) => (p.emote ? p : { ...p, text: said(p.text) })) ?? [];
    info.text = m ? heardInfo(m).text : '';
  }

  /** Rewrites one message's emotes and adds its sender's badges; queues the sender for a personal-set lookup. */
  process(message: Element) {
    if (this.stopped || this.disabledHere()) return;
    if (this.deps.site.isPin?.(message)) return this.processPin(message);
    // Handled before the page script got to it (a list that just appeared): without its ID it would
    // alert and count by itself, and again when its message is heard.
    if (this.deps.site.sent && !this.seen.has(message) && !this.deps.site.sent(message)) this.deps.site.tagNow?.(message);
    // Chat replay (past broadcasts, clips): our emotes, badges and paints only, and only when
    // switched on. Chat features (highlights, sounds, notifications, mod tools) are for live chat.
    const replay = this.deps.site.replay?.(message) ?? false;
    if (replay && this.settings.page?.replay === false) return;
    const sender = this.deps.site.sender(message) ?? undefined;
    this.indexLine(message, sender);
    const body = this.deps.site.body(message);
    // Features see each message once (a message is processed again when its sender's personal
    // emotes or looks arrive).
    const fresh = !this.seen.has(message);
    /** New words from the site in an old line. */
    const again = !fresh && this.rewritten.delete(message) && !replay;
    // Judged by the site's own words, not by what a rule made of them before.
    if ((fresh || again) && !replay) restoreWords(message);
    // Earlier lines we drew from the chat history count like the backlog at load: never news; so
    // do old lines the site draws again (Kick, scrolling back up).
    const tag = this.deps.site.sent?.(message) ?? null;
    const heard = tag ? this.heard?.get(tag.id) : undefined;
    if (!arrived.has(message)) {
      const old = message.hasAttribute('data-cyextv-history') || this.deps.site.redrawn?.(message);
      arrived.set(message, old ? 0 : (heard?.at ?? (this.fromBacklog(message, tag?.at) ? 0 : this.now())));
    }
    const info: MessageInfo = { sender: sender ?? null, login: fresh || again || this.presence ? this.deps.site.login(message) : null, text: fresh && body ? featureText(body, this.deps.site) : '', at: arrived.get(message)! };
    if (tag) Object.assign(info, { id: heard?.id ?? tag.id, sent: tag.at });
    if (heard ? this.ofThisChat(heard) : !tag && this.heard?.covers(this.channel?.login)) info.told = true;
    else if (tag && fresh && !replay) this.heard?.sawLine(tag.id);
    // Kick's note in place of a deleted message isn't what they wrote.
    const removed = !!tag && (fresh || again) && !replay && !!this.deps.site.deletedNotice(message);
    if (removed) info.deleted = true;
    // The page bridge can attach the sender ID a frame after the text.
    // Presence consumes a pending local send only once, even on redraw.
    if (sender && !replay) this.presence?.message(info.login, sender, info.at);
    if (fresh && replay) this.seen.add(message);
    else if (fresh) {
      this.seen.add(message);
      if (removed) this.wordsOf(heard, info);
      let changed = false;
      for (const f of this.running) {
        if (!f.prepare) continue;
        const r = guard(f, () => f.prepare!(message, info));
        if (r === false) return;
        if (r === true) changed = true;
      }
      // A feature rewrote the words: later features should judge what is shown.
      if (changed && body && !removed) info.text = featureText(body, this.deps.site);
    } else if (again) {
      // Ignored and cleaned like the first ones, but no second alert.
      if (removed) this.wordsOf(heard, info);
      else info.text = body ? featureText(body, this.deps.site) : '';
      for (const f of this.running) if (f.prepare && guard(f, () => f.prepare!(message, info)) === false) return;
    }
    if (sender) {
      this.placeBadges(message, sender);
      this.applyPaint(message, sender);
    }
    if (body) renderEmotes(body, (w) => this.index.find(w, sender), this.deps.site.skip, this.renderOptions());
    if (fresh && !replay && !info.told && !this.rejudged.has(message) && cameSince(info, this.startedAt) && body && this.usage?.enabled) this.usage.observe(body, this.channelSets.get('cyextv'), this.deps.site.messageId(message));
    if (fresh) for (const f of this.running) if (replay ? f.replay : f.message) guard(f, () => (replay ? f.replay!(message) : f.message!(message, info)));
    if (again) for (const f of this.running) if (f.rewritten) guard(f, () => f.rewritten!(message, info));
    if (sender) this.applyFont(message, sender);
    if (sender && fresh && !this.selfId && info.login && info.login === this.deps.site.self(this.doc)) this.knowSelf(sender);
    if (sender && this.allowPersonal) this.wantPersonal(sender);
    if (sender && this.cyexLooks) this.wantLooks(sender);
  }

  /** The messages pinned over chat, and whose emotes and look each was drawn with. */
  private pins: Element[] = [];
  private readonly pinSender = new WeakMap<Element, string | undefined>();
  private pinObserver: MutationObserver | null = null;

  /** A pinned message: its text and its sender's name as in chat, but no badges of ours and none of the chat features. */
  private processPin(pin: Element) {
    const { site } = this.deps;
    const sender = site.sender(pin) ?? undefined;
    const before = this.pinSender.get(pin);
    this.pinSender.set(pin, sender);
    this.indexLine(pin, sender);
    const body = site.body(pin);
    if (before && before !== sender) {
      // Someone else's message in the same card: nothing of the last one's stays.
      body?.querySelectorAll<HTMLElement>(`.${EMOTE_CLASS}[data-text], .cyextv-zw[data-text]`).forEach((el) => unswap(el, el.dataset.text!));
      const name = site.nameElement(pin);
      if (name) {
        this.clearPaint(name);
        setFont(name, null);
      }
    }
    if (body) renderEmotes(body, (w) => this.index.find(w, sender), site.skip, this.renderOptions());
    if (!sender) return;
    this.applyPaint(pin, sender);
    this.applyFont(pin, sender);
    if (this.allowPersonal) this.wantPersonal(sender);
    if (this.cyexLooks) this.wantLooks(sender);
  }

  /** Follows the pinned messages there are now: they come, go and are replaced outside the chat list. */
  private syncPins = () => {
    const pins = this.stopped ? [] : (this.deps.site.pins?.(this.doc) ?? []);
    if (pins.length === this.pins.length && pins.every((p, i) => p === this.pins[i])) return;
    const fresh = pins.filter((p) => !this.pins.includes(p));
    // Nothing waiting in the old observation is lost.
    if (this.pinObserver) this.pinsChanged(this.pinObserver.takeRecords());
    this.pinObserver?.disconnect();
    this.pins = pins;
    for (const p of pins) this.pinObserver?.observe(p, { childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['data-cyextv-uid'] });
    // As for the lines: the channel first.
    if (fresh.length) void this.syncChannel().then(() => !this.stopped && this.draw(fresh));
  };

  /** The site (or the page script) changed a pinned message: it was opened or folded, edited, or is another one. */
  private pinsChanged(records: MutationRecord[]) {
    const changed = new Set<Element>();
    for (const r of records) {
      const pin = this.pins.find((p) => p.contains(r.target));
      let site = r.type === 'attributes';
      if (r.type === 'characterData') {
        site = siteWrote(r.target as Text, r.oldValue);
        if (site) dropParts(r.target);
      }
      for (const n of r.removedNodes) {
        if (n.isConnected) site = followNode(n) || site;
        else if (isSiteText(n)) site = dropParts(n) || site;
      }
      for (const n of r.addedNodes) site ||= n instanceof Element ? !n.matches(`.${EMOTE_CLASS}, .cyextv-zw`) : isSiteText(n);
      if (pin && site) changed.add(pin);
    }
    this.draw(changed);
  }

  /** Takes the viewer's own ID from the page, when it names one and someone is signed in. */
  private readSelf() {
    const id = this.doc.documentElement.dataset.cyextvSelfId;
    if (id && /^\d{1,20}$/.test(id) && this.deps.site.self(this.doc)) this.knowSelf(id);
  }

  /** The viewer's own ID: their personal emotes are looked up before they say anything, to be offered as they type. */
  private knowSelf(id: string) {
    this.selfId = id;
    this.index.setSelf(id);
    this.wantOwn();
  }

  private wantOwn() {
    if (this.stopped || !this.selfId || !this.allowPersonal) return;
    this.cyexLive?.watchSelf(this.selfId);
    this.wantPersonal(this.selfId);
  }

  private ownTimer: ReturnType<typeof setTimeout> | null = null;
  /** The viewer's own lookup failed. They may not write for a while, so it is asked again by itself, not often. */
  private wantOwnLater() {
    this.ownTimer ??= setTimeout(() => {
      this.ownTimer = null;
      this.wantOwn();
    }, OWN_AGAIN_MS + Math.random() * OWN_AGAIN_MS);
  }

  private wantPersonal(userId: string) {
    const seen = this.personalSeen.get(userId);
    if (seen !== undefined && this.now() - seen < PERSONAL_TTL_MS) return;
    remember(this.personalSeen, userId, this.now());
    this.personalQueue.add(userId);
    this.schedulePersonal();
  }

  private schedulePersonal() {
    this.personalTimer ??= setTimeout(() => void this.flushPersonal(), Math.max(this.batchWait(this.personalAt), this.personalHeld - this.now()));
  }

  /** A lookup failed: the next one, a waiting one too, goes a few seconds from now. */
  private holdPersonal() {
    const [from, to] = LOOKUP_HELD_MS;
    this.personalHeld = this.now() + from + Math.random() * (to - from);
    if (this.personalTimer) clearTimeout(this.personalTimer);
    this.personalTimer = null;
    if (this.personalQueue.size) this.schedulePersonal();
  }

  /** Queues a chatter for cyex.tv's badge and paint lookup, unless asked about recently. */
  private wantLooks(userId: string) {
    if (!/^\d{1,20}$/.test(userId)) return;
    const seen = this.looksSeen.get(userId);
    const letGo = this.cyexLive !== null && !this.cyexLive.follows(userId);
    // Followed before they are looked up, so that no change falls in between.
    this.cyexLive?.watchUsers([userId]);
    if (seen !== undefined && this.now() - seen < (letGo ? LOOKS_LET_GO_MS : LOOKS_TTL_MS)) return;
    remember(this.looksSeen, userId, this.now());
    this.looksQueue.add(userId);
    this.looksTimer ??= setTimeout(() => void this.flushLooks(), Math.max(this.batchWait(this.looksAt), this.looksHeld - this.now()));
  }

  private batchWait(last: number): number {
    return this.now() - last < NEXT_BATCH_MS ? NEXT_BATCH_MS : FIRST_BATCH_MS;
  }

  /** Looks up the queued chatters, 100 at a time, and redraws the ones whose look arrived. */
  async flushLooks() {
    this.looksTimer = null;
    this.looksAt = this.now();
    const looks = this.cyexLooks;
    if (this.stopped || !looks) return;
    const ids = [...this.looksQueue];
    if (!ids.length) return;
    const generation = this.looksGeneration;
    this.looksQueue.clear();
    for (let i = 0; i < ids.length; i += USERS_MAX) {
      const batch = ids.slice(i, i + USERS_MAX);
      for (const id of batch) this.looksHeard.delete(id);
      try {
        // Always from the API: a kept answer can be older than the chatter's last change.
        const found = await lookupUsers(this.deps.fetch, looks.platform, batch, true);
        if (this.stopped || this.cyexLooks !== looks || generation !== this.looksGeneration) return;
        this.relook(looks.setUsers(batch.filter((id) => !this.looksHeard.has(id)), found));
        this.capLooks();
      } catch {
        // Try these chatters, and the ones not asked about yet, again on their next message.
        if (generation !== this.looksGeneration || this.stopped) return;
        const [from, to] = LOOKUP_HELD_MS;
        this.looksHeld = this.now() + from + Math.random() * (to - from);
        for (const id of ids.slice(i)) this.looksSeen.delete(id);
        return;
      }
    }
  }

  /** (Re)loads the catalog; `fresh` revalidates it. A failure keeps what we had. */
  async loadCatalog(fresh = false) {
    const looks = this.cyexLooks;
    if (!looks) return;
    try {
      const catalog = await this.orRetry('catalog', () => loadCatalog(this.deps.fetch, fresh), () => !this.stopped && this.cyexLooks === looks);
      if (!catalog || this.stopped || this.cyexLooks !== looks) return;
      const known = looks.setCatalog(catalog);
      // Chatters on screen before the catalog arrived show nothing yet; draw them now.
      const onScreen = [...this.doc.querySelectorAll<HTMLElement>('[data-cyextv-uid]')].map((m) => m.dataset.cyextvUid ?? '');
      this.relook([...new Set([...known, ...onScreen])]);
    } catch {
      // Tried again soon (`orRetry`).
    }
  }

  /** Starts cyex.tv's live socket: cosmetics (the catalog too), earned event sets, and the global set. */
  private startCyexLooks() {
    const looks = this.settings.cosmetics.cyextv ? (this.cyexLooks ?? new CyexCosmetics(this.deps.site.platform)) : null;
    this.cyexLooks = looks;
    if (looks) {
      void this.loadCatalog();
      this.catalogTimer = setInterval(() => void this.loadCatalog(true), CATALOG_REFRESH_MS);
    }
    if (this.deps.sockets === null || (!looks && !this.settings.emotes.cyextv)) return;
    this.cyexLive = new CosmeticsLive(
      this.deps.site.platform,
      {
        event: (type, data) => this.cyexEvent(type, data),
        resync: () => {
          // Events may have been missed: ask for the catalog, the sets and every chatter again.
          this.looksSeen.clear();
          this.looksGeneration++;
          this.personalSeen.clear();
          if (looks) this.catalogChanged();
          this.globalChanged();
          this.scheduleEventRefresh();
          for (const m of this.doc.querySelectorAll<HTMLElement>('[data-cyextv-uid]')) {
            const id = m.dataset.cyextvUid;
            if (!id) continue;
            if (looks) this.wantLooks(id);
            if (this.allowPersonal) this.wantPersonal(id);
          }
          this.wantOwn();
        },
      },
      this.deps.sockets,
      true,
    );
    this.cyexLive.start();
  }

  /** One event from cyex.tv's socket. */
  private cyexEvent(type: string, data: unknown) {
    if (this.stopped) return;
    if (type === 'global.set_changed') {
      this.globalChanged();
    } else if (type.startsWith('set.')) {
      // On this socket only event sets' topics are followed; the sets are few, so ask for them all.
      this.scheduleEventRefresh();
    } else if (type === 'personal.updated') {
      this.holderChanged(data);
    } else if (this.cyexLooks) {
      if (type === 'user.cosmetics_updated') {
        const id = /:(\d{1,20})$/.exec(String((data as { topic?: unknown } | null)?.topic))?.[1];
        if (id) remember(this.looksHeard, id, this.now());
      }
      this.relook(this.cyexLooks.handle(type, data));
      this.capLooks();
    }
  }

  /** The catalog may have changed: as for the global set below. */
  private catalogChanged() {
    this.deps.outdated?.(COSMETICS_URL);
    this.catalogSoon ??= setTimeout(() => {
      this.catalogSoon = null;
      void this.loadCatalog(true);
    }, askAgainWait());
  }

  /** The global set was switched, or may have been: read it after a random wait, and don't take the old one from the cache meanwhile. */
  private globalChanged() {
    this.deps.outdated?.(`${CYEXTV_API}/sets/global`);
    this.globalTimer ??= setTimeout(() => void this.reloadCyexGlobal(), askAgainWait());
  }

  /** The global set was switched (seasonal, ADR 0045): fetch the active one fresh. */
  private async reloadCyexGlobal() {
    // This read covers a switch that was still waiting.
    if (this.globalTimer) clearTimeout(this.globalTimer);
    this.globalTimer = null;
    if (!this.enabled().includes('cyextv')) return;
    try {
      const set = await this.orRetry('switched', () => PROVIDERS.cyextv.global(this.deps.fetch, true));
      if (this.stopped) return;
      this.globals.set('cyextv', set);
      this.setsArrived();
    } catch {
      // Tried again soon (`orRetry`).
    }
  }

  /** `personal.updated` on a chatter's `user:` topic: their event sets (or their personal set) changed. */
  private holderChanged(data: unknown) {
    const d = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const m = /^user:(twitch|kick):(\d{1,20})$/.exec(typeof d.topic === 'string' ? d.topic : '');
    if (!m || m[1] !== this.deps.site.platform || !this.allowPersonal) return;
    const user = m[2]!;
    // Without the IDs it is their personal set that changed.
    if (!Array.isArray(d.event_set_ids)) return this.askAgain(user);
    const ids = [...new Set(d.event_set_ids.filter((i): i is string => typeof i === 'string' && /^[0-9A-Za-z_-]{1,40}$/.test(i)))].slice(0, EVENT_PER_CHATTER_MAX);
    // Newer than what was still waiting or on its way for them.
    const news = { ids };
    this.holderNews.set(user, news);
    this.holderWaiting.delete(user);
    // The sets we hold show (or go) at once: nothing is asked of the server for them.
    this.showHeld(user, ids);
    if (ids.every((i) => this.eventSets.has(i))) return void this.holderNews.delete(user);
    // Your own new set comes at once: only you ask about it now.
    if (user === this.selfId) return void this.fetchHolders([user]);
    this.holderWaiting.add(user);
    this.holderTimer ??= setTimeout(() => {
      this.holderTimer = null;
      const users = [...this.holderWaiting];
      this.holderWaiting.clear();
      void this.fetchHolders(users);
    }, askAgainWait());
  }

  /** Fetches the event sets these chatters got that we don't hold, in one read, and shows them. */
  private async fetchHolders(users: string[]) {
    const asked = users.flatMap((user) => {
      const news = this.holderNews.get(user);
      return news ? [{ user, news }] : [];
    });
    const ch = this.channel;
    const missing = [...new Set(asked.flatMap((a) => a.news.ids.filter((i) => !this.eventSets.has(i))))];
    if (missing.length) {
      try {
        for (const e of (await eventSetsById(this.deps.fetch, missing)).values()) this.keepEvent(e);
      } catch {
        if (this.stopped || this.channel !== ch) return;
        // Their next lookup brings the sets.
        for (const { user, news } of asked) {
          if (this.holderNews.get(user) !== news) continue;
          this.holderNews.delete(user);
          this.personalSeen.delete(user);
        }
        this.holdPersonal();
        if (this.selfId && users.includes(this.selfId)) this.wantOwnLater();
        return;
      }
    }
    if (this.stopped || this.channel !== ch || !this.allowPersonal) return;
    for (const { user, news } of asked) {
      if (this.holderNews.get(user) !== news) continue;
      this.holderNews.delete(user);
      this.showHeld(user, news.ids);
    }
  }

  /** A chatter holds these event sets now: the ones we have are theirs from here on. */
  private showHeld(user: string, ids: string[]) {
    const held = ids.filter((i) => this.eventSets.has(i));
    if (held.length) this.chatterEvents.set(user, held);
    else this.chatterEvents.delete(user);
    this.applyChatter(user);
    this.watchEventSets();
    this.redrawChatters([user]);
  }

  /** Asks about a chatter's personal set again: soon while they have a line on screen, else with their next message. */
  private askAgain(user: string) {
    if (user !== this.selfId && !this.linesFor([user]).length) return void this.personalSeen.delete(user);
    this.personalChanged.add(user);
    this.changedTimer ??= setTimeout(() => {
      this.changedTimer = null;
      const users = [...this.personalChanged];
      this.personalChanged.clear();
      for (const id of users) {
        this.personalSeen.delete(id);
        if (id === this.selfId || this.linesFor([id]).length) this.wantPersonal(id);
      }
    }, askAgainWait());
  }

  private forgetChanged() {
    if (this.changedTimer) clearTimeout(this.changedTimer);
    this.changedTimer = null;
    this.personalChanged.clear();
    if (this.holderTimer) clearTimeout(this.holderTimer);
    this.holderTimer = null;
    this.holderWaiting.clear();
    this.holderNews.clear();
  }

  /** Keeps an event set by ID, the newer version winning. */
  private keepEvent(e: EventSet) {
    const cur = this.eventSets.get(e.id);
    if (cur && cur.version > e.version) return;
    this.eventSets.delete(e.id);
    this.eventSets.set(e.id, e);
    if (this.eventSets.size > EVENT_CACHE_MAX) this.eventSets.delete(this.eventSets.keys().next().value as string);
  }

  private watchEventSets() {
    this.cyexLive?.watchSets([...this.eventSets.keys()]);
  }

  /** A chatter's emotes: their personal set first, then their event sets newest first; the first name wins. */
  private applyChatter(user: string) {
    const sets: EmoteSet[] = [];
    const own = this.chatterPersonal.get(user);
    if (own) sets.push(own);
    for (const id of this.chatterEvents.get(user) ?? []) {
      const e = this.eventSets.get(id);
      if (e) sets.push(e.set);
    }
    this.index.setPersonal(user, sets);
  }

  /** Draws these chatters' messages on screen again. */
  private redrawChatters(users: string[]) {
    this.draw(this.linesFor(users));
  }

  private scheduleEventRefresh() {
    if (this.eventTimer || this.eventSets.size === 0) return;
    this.eventTimer = setTimeout(() => {
      this.eventTimer = null;
      void this.refreshEventSets();
    }, askAgainWait());
  }

  /** Event sets were edited: fetch every one we hold again (by ID, with its new version) and redraw their holders. */
  private async refreshEventSets() {
    const ids = [...this.eventSets.keys()];
    if (this.stopped || ids.length === 0) return;
    let got: Map<string, EventSet>;
    try {
      got = await this.orRetry('events', () => eventSetsById(this.deps.fetch, ids));
    } catch {
      // Tried again soon (`orRetry`).
      return;
    }
    if (this.stopped) return;
    for (const id of ids) {
      const e = got.get(id);
      if (e) this.eventSets.set(id, e);
      else this.eventSets.delete(id);
    }
    const users = [...this.chatterEvents.keys()];
    for (const user of users) {
      const held = this.chatterEvents.get(user)!.filter((i) => this.eventSets.has(i));
      if (held.length) this.chatterEvents.set(user, held);
      else this.chatterEvents.delete(user);
      this.applyChatter(user);
    }
    this.watchEventSets();
    this.redrawChatters(users);
  }

  async flushPersonal() {
    this.personalTimer = null;
    this.personalAt = this.now();
    if (this.stopped || !this.allowPersonal) return;
    const generation = this.personalGeneration;
    const ch = this.channel;
    const ids = [...this.personalQueue];
    this.personalQueue.clear();
    if (!ch || ids.length === 0) return;
    // The API takes 100 chatters a request; a busy chat queues more than that in one batch.
    for (let i = 0; i < ids.length; i += LOOKUP_MAX) {
      const batch = ids.slice(i, i + LOOKUP_MAX);
      // Their `user:` topics tell us when they earn (or lose) an event set, from before we ask on.
      this.cyexLive?.watchUsers(batch);
      let found: Awaited<ReturnType<typeof chatterSets>>;
      try {
        found = await chatterSets(this.deps.fetch, ch.platform, batch);
      } catch {
        if (this.stopped || generation !== this.personalGeneration || this.channel !== ch) return;
        // Try these chatters again on their next message, and those not asked about yet with them;
        // not at once, as the server may be busy.
        for (const id of batch) this.personalSeen.delete(id);
        for (const id of ids.slice(i + LOOKUP_MAX)) this.personalQueue.add(id);
        this.holdPersonal();
        if (this.selfId && ids.includes(this.selfId)) this.wantOwnLater();
        return;
      }
      if (this.stopped || this.channel !== ch || generation !== this.personalGeneration) return;
      for (const e of found.events.values()) this.keepEvent(e);
      for (const id of batch) {
        const own = found.personal.get(id);
        if (own) this.chatterPersonal.set(id, own);
        else this.chatterPersonal.delete(id);
        const held = (found.holders.get(id) ?? []).filter((i) => this.eventSets.has(i));
        if (held.length) this.chatterEvents.set(id, held);
        else this.chatterEvents.delete(id);
        this.applyChatter(id);
      }
      this.capChatters();
      this.watchEventSets();
      // Messages already shown from these chatters get their emotes too.
      this.redrawChatters(batch.filter((id) => found.personal.has(id) || found.holders.has(id)));
    }
  }

  /** What chatters show stays bounded too; nobody on screen loses theirs, and the rest are asked about again. */
  private capLooks() {
    const visible = () => new Set(this.onScreen().map((m) => m.dataset.cyextvUid ?? ''));
    for (const id of this.cyexLooks?.trim(visible) ?? []) this.looksSeen.delete(id);
    this.seventvLooks?.trim(visible);
  }

  /** The maps of what chatters hold stay within SEEN_MAX (the oldest go, as in `remember`). */
  private capChatters() {
    for (const m of [this.chatterPersonal, this.chatterEvents] as Map<string, unknown>[]) {
      while (m.size > SEEN_MAX) {
        const id = m.keys().next().value as string;
        const kept = m.get(id);
        m.delete(id);
        // The viewer's own stay: they are offered while typing. Last in the queue again.
        if (id === this.selfId) m.set(id, kept);
        else this.applyChatter(id);
      }
    }
  }

  /** Starts watching chat: existing messages now, new ones as they arrive. */
  start() {
    this.doc.defaultView?.addEventListener('online', this.retryNow);
    this.doc.addEventListener('visibilitychange', this.retryNow);
    this.stopped = false;
    this.startedAt = this.now();
    const known = this.deps.known;
    if (known) this.takeOver(known);
    siteLook(this.doc, this.settings.theme, this.deps.site.platform);
    this.doc.documentElement.dataset.cyextvCorners = this.settings.corners;
    this.styleAppearance();
    this.startFeatures();
    if (this.deps.site.sent) {
      this.heard = heardOn(this.doc).log;
      this.hearAgain();
      this.unhear = listenHeard(this.doc, this.now, ({ heard, deleted }) => {
        // As for the lines: the channel first.
        void this.syncChannel().then(() => {
          this.hear(heard);
          if (this.stopped || this.disabledHere() || this.replayPage()) return;
          for (const m of deleted) for (const f of this.running) if (f.unsaid) guard(f, () => f.unsaid!(heardInfo(m)));
        });
      });
    }
    const style = this.doc.createElement('style');
    style.id = 'cyextv-styles';
    style.textContent = STYLES + NAME_FONT_CSS + (this.deps.site.platform === 'kick' ? KICK_BADGE_CSS : '');
    if (!this.doc.getElementById(style.id)) this.doc.head.append(style);

    this.watchFocus();
    this.startFonts();
    this.startCyexLooks();
    this.readSelf();
    this.doc.addEventListener('mouseover', this.hover, { passive: true });
    this.doc.addEventListener('mouseout', this.hover, { passive: true });
    this.doc.addEventListener('copy', this.copy);
    // BTTV and FFZ tell nobody of a change: the channel's sets there are read again now and then.
    const quiet = () => this.enabled().filter((id) => id === 'bttv' || id === 'ffz');
    if (this.badgeProviders().length || quiet().length) this.badgeTimer = setInterval(() => {
      // First: FFZ's room badges come with its set, in the same answer.
      if (this.channel && !this.disabledHere()) void this.loadChannel(this.channel, true, quiet());
      void this.loadBadges();
      void this.loadRoomBadges();
    }, BADGE_REFRESH_MS);

    this.pinObserver = new MutationObserver((records) => this.pinsChanged(records));
    this.doc.addEventListener(PIN_EVENT, this.syncPins);

    let pending = new Set<Element>();
    let scheduled = false;
    const flush = () => {
      scheduled = false;
      if (this.stopped) return;
      const batch = pending;
      pending = new Set();
      void this.syncChannel().then(() => {
        if (!this.stopped) this.draw(batch);
      });
    };
    const add = (m: Element) => {
      if (pending.has(m)) return;
      pending.add(m);
      if (pending.size <= PENDING_MAX) return;
      // A tab that can't flush (hidden, a frame never comes) must not keep every message the site
      // already threw away: drop those first, then the oldest.
      for (const old of pending) if (!old.isConnected) pending.delete(old);
      for (const old of pending) {
        if (pending.size <= PENDING_MAX) break;
        pending.delete(old);
      }
    };
    const schedule = () => {
      if (!pending.size || scheduled) return;
      scheduled = true;
      // After the page script's own observer has tagged the new messages.
      later(this.doc, flush);
    };
    // Hidden after a frame was asked for: that frame won't come until the tab is shown again.
    const visibility = () => {
      if (this.stopped || !this.doc.hidden) return;
      if (this.drawingFrame) this.continueDrawing();
      if (pending.size) setTimeout(flush, 16);
    };
    this.doc.addEventListener('visibilitychange', visibility);
    this.pendingSize = () => pending.size;
    this.unwatchVisibility = () => this.doc.removeEventListener('visibilitychange', visibility);
    const lineSelector = this.deps.site.messageSelector;
    const rewritten = (line: Element) => {
      // Not drawn yet: its first draw reads the new words.
      if (!this.seen.has(line)) return;
      this.rewritten.add(line);
      redraw(line);
    };
    const redraw = (line: Element) => later(this.doc, () => line.isConnected && !this.stopped && this.draw([line]));
    const handle = (records: MutationRecord[]) => {
      for (const r of records) {
        if (r.type === 'characterData') {
          // Words from the site itself: ours for the old ones go, and the new ones are drawn.
          const node = r.target as Text;
          // A pinned message's own observer takes those (this one sees them while it watches the whole page).
          if (this.pins.some((p) => p.contains(node))) continue;
          if (!siteWrote(node, r.oldValue)) continue;
          dropParts(node);
          const line = node.data && node.parentElement?.closest(lineSelector);
          if (line && this.deps.site.body(line)?.contains(node)) rewritten(line);
          continue;
        }
        if (r.type === 'attributes') {
          // The page script tagged a sender, or the channel changed.
          if (r.target instanceof Element && r.attributeName === 'data-cyextv-uid') add(r.target);
          if (r.attributeName === 'data-cyextv-channel' || r.attributeName === 'data-cyextv-others') this.restart();
          if (r.attributeName === 'data-cyextv-self') this.selfChanged();
          if (r.attributeName === 'data-cyextv-self-id') this.readSelf();
          continue;
        }
        // Only new rows count: a node added inside a row already seen (Kick re-rendering a tooltip,
        // our own badges and emotes) is skipped before the site adapter queries anything.
        const line = r.target instanceof Element && r.target.closest(lineSelector);
        if (line) {
          let moved = false;
          let replaced = false;
          for (const n of r.removedNodes) {
            // Moved rather than taken out: ours go along.
            if (n.isConnected) moved = followNode(n) || moved;
            else if (isSiteText(n)) replaced = dropParts(n) || !!this.deps.site.body(line)?.contains(r.target) || replaced;
          }
          if (replaced) rewritten(line);
          else if (moved) redraw(line);
          continue;
        }
        r.addedNodes.forEach((n) => {
          if (n instanceof Element && !n.hasAttribute('data-cyextv') && !n.classList.contains(EMOTE_CLASS) && !n.classList.contains('cyextv-badges')) this.deps.site.messages(n).forEach(add);
        });
      }
    };
    let checkingRoots = false;
    this.observer = new MutationObserver((records) => {
      handle(records);
      // Twitch mounts the page over many mutation batches. Discover chat at most once per frame.
      if (this.broad && !checkingRoots && this.deps.site.chatRoots) {
        checkingRoots = true;
        later(this.doc, () => {
          checkingRoots = false;
          if (!this.stopped && this.broad && this.attach(add, handle)) schedule();
        });
      }
      schedule();
    });
    this.attach((m) => add(m), handle);
    // The site can swap its chat list (a channel change inside the page, theatre mode): follow it.
    this.rootTimer = setInterval(() => {
      if (this.stopped) return;
      this.presence?.refresh();
      this.syncPins();
      if (this.attach((m) => add(m), handle)) schedule();
    }, ROOT_CHECK_MS);
    this.deps.site.messages(this.doc).forEach((m) => {
      // Already on the page: no real arrival time (a restart keeps the one it has). Asking the site
      // whether it was drawn again lets it note the newest line on screen (Kick's row index).
      if (!arrived.has(m)) {
        this.deps.site.redrawn?.(m);
        arrived.set(m, 0);
      }
      // At once, in order, before the browser paints: nobody sees the lines without their emotes.
      if (known) this.process(m);
      else add(m);
    });
    this.syncPins();
    if (known) for (const p of this.pins) this.process(p);
    if (known) this.enterChannel(known.channel, known.channelStale);
    scheduled = true;
    later(this.doc, flush);
  }

  /** What the observer watches now: the site's chat parts, or (none found) the whole page. */
  private roots: Element[] = [];
  private broad = false;
  private rootTimer: ReturnType<typeof setInterval> | null = null;

  /** The chat parts the observer watches, for tests and the health panel. */
  watching(): { roots: number; broad: boolean } {
    return { roots: this.roots.length, broad: this.broad };
  }

  /**
   * Points the observer at the site's chat parts (the live list and what sits next to it, a
   * replay list) instead of the whole page: Twitch changes far more of its page every second than
   * chat. With none found it watches the whole page as before, and narrows as soon as chat shows.
   * True when it (re)attached; lines in a new chat part are queued with `add`.
   */
  private attach(add: (m: Element) => void, handle: (r: MutationRecord[]) => void): boolean {
    const obs = this.observer;
    if (!obs || this.stopped) return false;
    const roots = this.deps.site.chatRoots?.(this.doc) ?? [];
    const same = roots.length === this.roots.length && roots.every((r, i) => r === this.roots[i]);
    if (same && (roots.length > 0 || this.broad)) return false;
    // Nothing waiting in the old observation is lost.
    handle(obs.takeRecords());
    obs.disconnect();
    this.roots = roots;
    this.listSince = this.now();
    this.broad = roots.length === 0;
    const meta = ['data-cyextv-channel', 'data-cyextv-others', 'data-cyextv-self', 'data-cyextv-self-id'];
    if (this.broad) {
      obs.observe(this.doc.documentElement, { childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['data-cyextv-uid', ...meta] });
      return true;
    }
    obs.observe(this.doc.documentElement, { attributes: true, attributeFilter: meta });
    for (const r of roots) {
      obs.observe(r, { childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['data-cyextv-uid'] });
      // Lines the new list already has (it was drawn before we looked).
      for (const m of this.deps.site.messages(r)) if (!this.seen.has(m)) add(m);
    }
    return true;
  }

  private unwatchVisibility: (() => void) | null = null;
  private pendingSize: () => number = () => 0;
  /** Messages waiting for the next flush. */
  queued(): number {
    return this.pendingSize() + this.drawing.size;
  }

  private selfQueued = false;
  /**
   * The signed-in login became known or changed (Kick's page script writes `data-cyextv-self`
   * after a fetch): the features that compile rules around it (your name, your own lines, ignores)
   * start again, and the lines on screen are judged again, as after a settings change.
   */
  private selfChanged() {
    if (this.selfQueued || this.stopped) return;
    this.selfQueued = true;
    queueMicrotask(() => {
      this.selfQueued = false;
      if (this.stopped) return;
      this.selfId = null;
      this.index.setSelf(null);
      this.readSelf();
      // A restart under way already started the features before this name came: run again after it.
      if (this.restarting) {
        this.selfAfterRestart = true;
        return;
      }
      this.startFeatures();
      this.hearAgain();
      this.judgeAgain();
    });
  }
  /** The lines on the page go through the features anew: their marks went when the features stopped. */
  private judgeAgain() {
    const lines = this.deps.site.messages(this.doc);
    for (const m of lines) {
      this.seen.delete(m);
      // They were counted for emote use when they came; judging them again isn't a new use.
      this.rejudged.add(m);
    }
    this.draw([...lines, ...this.pins]);
  }
  private selfAfterRestart = false;
  /** Lines judged again: not counted for emote use a second time. */
  private rejudged = new WeakSet<Element>();

  private restarting = false;
  /** It changed again while restarting: once more after that. */
  private restartAgain = false;
  /** The channel or the other extensions changed: reload what depends on them. */
  private restart() {
    if (this.stopped) return;
    if (this.restarting) {
      this.restartAgain = true;
      return;
    }
    this.restarting = true;
    queueMicrotask(async () => {
      if (this.stopped) return;
      this.restartAgain = false;
      this.usage?.stop();
      this.channel = null;
      this.channelRequest++;
      this.channelSets.clear();
      this.allowPersonal = false;
      this.modifierMode = 'all';
      this.seventvLooks = null;
      this.clearPersonal();
      this.rebuild();
      this.styleAppearance();
      this.presence?.stop();
      this.presence = null;
      this.live?.stop();
      this.startFeatures();
      this.hearAgain();
      // Providers load on their own; the channel (and so chat) doesn't wait for them.
      void this.loadGlobals();
      if (!this.stopped) await this.syncChannel().catch((e) => console.warn('[cyex.tv]', e));
      this.restarting = false;
      if (this.restartAgain) return this.restart();
      if (this.selfAfterRestart) {
        this.selfAfterRestart = false;
        this.selfChanged();
      } else if (!this.stopped) this.judgeAgain();
    });
  }

  /** "Animations on hover": swap the still for the animated picture while the pointer is on it. */
  private hover = (e: Event) => {
    if (this.settings.animations !== 'hover') return;
    const img = (e.target as Element | null)?.closest?.(`.${EMOTE_CLASS}`)?.querySelector('img');
    if (!img?.dataset.cyextvAnimated) return;
    const showMoving = e.type === 'mouseover';
    const still = img.dataset.cyextvStill ?? img.src;
    if (showMoving) {
      img.dataset.cyextvStill = still;
      img.dataset.cyextvStillSet = img.srcset;
      img.srcset = img.dataset.cyextvAnimatedSet ?? '';
      img.src = img.dataset.cyextvAnimated;
    } else if (img.dataset.cyextvStill) {
      img.srcset = img.dataset.cyextvStillSet ?? '';
      img.src = img.dataset.cyextvStill;
    }
  };

  /** Copying chat gives the words people typed, not the pictures' alt text. */
  private copy = (e: ClipboardEvent) => {
    const sel = this.doc.getSelection();
    if (!sel || sel.rangeCount === 0 || !e.clipboardData) return;
    const range = sel.getRangeAt(0);
    const frag = range.cloneContents();
    const emotes = frag.querySelectorAll(`.${EMOTE_CLASS}, .cyextv-zw`);
    if (emotes.length === 0) return;
    emotes.forEach((el) => el.replaceWith(this.doc.createTextNode((el as HTMLElement).dataset.text ?? '')));
    frag.querySelectorAll('img[alt]:not(.cyextv-badges img)').forEach((img) => img.replaceWith(this.doc.createTextNode(img.getAttribute('alt')!)));
    const holder = this.doc.createElement('div');
    holder.append(frag);
    e.clipboardData.setData('text/plain', holder.textContent ?? '');
    e.preventDefault();
  };

  /** `restoreText`: emotes become words again. `keepDrawn`: they and the badges stay, for the App that starts right after. */
  stop({ restoreText = false, keepDrawn = false } = {}) {
    this.usage?.stop();
    this.stopped = true;
    this.bySender.clear();
    this.unhear?.();
    this.unhear = null;
    this.drawTicket++;
    this.drawing.clear();
    delete this.doc.documentElement.dataset.cyextvCorners;
    this.appearanceStyle?.remove();
    this.appearanceStyle = null;
    if (this.personalTimer) clearTimeout(this.personalTimer);
    this.personalTimer = null;
    this.forgetChanged();
    this.personalQueue.clear();
    if (this.eventTimer) clearTimeout(this.eventTimer);
    this.eventTimer = null;
    if (this.globalTimer) clearTimeout(this.globalTimer);
    this.globalTimer = null;
    this.chatterPersonal.clear();
    this.chatterEvents.clear();
    this.eventSets.clear();
    if (this.looksTimer) clearTimeout(this.looksTimer);
    this.looksTimer = null;
    this.looksQueue.clear();
    this.looksSeen.clear();
    if (this.catalogTimer) clearInterval(this.catalogTimer);
    this.catalogTimer = null;
    if (this.catalogSoon) clearTimeout(this.catalogSoon);
    this.catalogSoon = null;
    this.cyexLive?.stop();
    this.cyexLive = null;
    this.cyexLooks = null;
    this.unwatchNicks?.();
    this.unwatchNicks = null;
    this.nameFonts?.stop();
    this.nameFonts = null;
    clearFonts(this.doc);
    // Paints first: what a feature did to a name's colour is under them.
    this.doc.querySelectorAll<HTMLElement>('[data-cyextv-paint]').forEach((n) => this.clearPaint(n));
    for (const f of this.running) f.stop?.();
    this.running = [];
    // Restore the exact token, including overlay names and modifiers. A new
    // app may have a different provider order, or the channel may now be off.
    if (restoreText && !keepDrawn) {
      this.doc.querySelectorAll<HTMLElement>(`.${EMOTE_CLASS}[data-provider][data-text], .cyextv-zw[data-text]`).forEach((el) => {
        unswap(el, el.dataset.text!);
      });
    }
    // Our badges go too, so a new App places them again under its settings.
    if (!keepDrawn) {
      this.doc.getElementById('cyextv-ffz-room')?.remove();
      this.doc.querySelectorAll('.cyextv-badges').forEach((n) => n.remove());
      // The badge rows Kick's adapter made for lines without Kick badges.
      this.doc.querySelectorAll('[data-cyextv="badge-slot"]').forEach((n) => n.remove());
    }
    this.presence?.stop();
    this.presence = null;
    this.live?.stop();
    this.observer?.disconnect();
    this.observer = null;
    this.doc.removeEventListener(PIN_EVENT, this.syncPins);
    this.pinObserver?.disconnect();
    this.pinObserver = null;
    this.pins = [];
    if (this.rootTimer) clearInterval(this.rootTimer);
    this.rootTimer = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.failed.clear();
    this.doc.defaultView?.removeEventListener('online', this.retryNow);
    this.doc.removeEventListener('visibilitychange', this.retryNow);
    this.roots = [];
    this.broad = false;
    this.unwatchVisibility?.();
    this.unwatchVisibility = null;
    if (this.badgeTimer) clearInterval(this.badgeTimer);
    if (this.screenRelook) clearTimeout(this.screenRelook);
    this.screenRelook = null;
    // Nothing is left frozen by a stopped App.
    this.focusListeners?.();
    this.focusListeners = null;
    if (this.settings.animations === 'on' && this.settings.animateOnlyFocused) setPaused(this.doc, false);
    this.doc.removeEventListener('mouseover', this.hover);
    this.doc.removeEventListener('mouseout', this.hover);
    this.doc.removeEventListener('copy', this.copy);
  }
}

/** A message body's text as typed: drawn emotes count as their names. */
function featureText(body: Element, site: Site): string {
  return textOf(body, site.pictureWords).replace(/\s+/g, ' ').trim();
}

/** Notes when `id` was asked about, keeping at most SEEN_MAX entries (the oldest go first). */
export function remember(seen: Map<string, number>, id: string, at: number) {
  seen.delete(id);
  seen.set(id, at);
  if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value as string);
}

/** Runs `fn` on the next frame, or soon when the tab is hidden (frames don't run there). */
export function later(doc: Document, fn: () => void) {
  if (doc.hidden || typeof requestAnimationFrame !== 'function') setTimeout(fn, 16);
  else requestAnimationFrame(fn);
}

/** Runs one feature's hook; a feature that throws never stops chat. */
function guard<T>(f: Feature, run: () => T): T | undefined {
  try {
    return run();
  } catch (e) {
    console.warn('[cyex.tv]', f.id, e);
    return undefined;
  }
}
