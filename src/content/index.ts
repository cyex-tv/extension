// The content script on Twitch and Kick: picks the site adapter, loads the settings and starts
// the app. When the settings change (the popup), it starts over with the new ones. The app
// starts before any emote provider has answered, so a slow provider never holds chat up.
import type { Answer, Request } from '../background/fetcher';
import { useSevenMirror } from '../providers/cdn';
import { DEV_BUILD, devContent } from '../dev/reload';
import { ext } from '../ext';
import type { FetchJson } from '../providers/types';
import { ACCESS_GRANTED_KEY, LOGS_GRANTED } from '../permissions';
import { HIDDEN_EMOTES_KEY, hiddenEmotes } from '../features/cleanup/hide-emote';
import { NOTES_KEY, notes } from '../features/people/notes';
import { listsChanged, loadLists, localLists } from '../features/composer/lists';
import { migrateEmoteIds } from '../migrate-ids';
import { startHealth } from '../health/index';
import { streamer } from '../features/streamer/state';
import { startMenuButton } from '../menu/button';
import { siteLook } from '../ui/site-tokens';
import { siteToast } from '../ui/site-toast';
import { FAVORITES_KEY, USAGE_KEY, storeFor } from '../features/composer/store';
import { listenForMenu, showMenu } from '../menu/launcher';
import { STORAGE_KEY, type Theme, load, merge } from '../settings';
import { kick } from '../sites/kick';
import { twitch } from '../sites/twitch';
import { loginFromPath } from '../sites/index';
import type { Settings } from '../settings';
import { App } from './app';
import { local, send } from './storage';

/** Addresses this page has had an answer for, and those whose newer answer it is still owed. */
const answered = new Set<string>();
const owed = new Set<string>();
const ANSWERED_MAX = 1000;

export const fetchJson: FetchJson = async (url, init) => {
  const fresh = init?.fresh || owed.has(url);
  const request: Request = { url, ...(init?.method ? { method: init.method } : {}), body: init?.body, ...(fresh ? { fresh: true } : {}) };
  const answer = (await send({ type: 'fetch', request })) as Answer;
  if (!answer.ok) {
    // Something changed there and we couldn't read it. One read leads to the next (a channel, then
    // its set), so everything from that API is asked for anew next time, not taken from the cache.
    if (fresh) for (const u of answered) if (new URL(u).origin === new URL(url).origin) owed.add(u);
    throw new Error(`${answer.error} (${answer.status}) for ${url}`);
  }
  owed.delete(url);
  if (init?.method !== 'POST') {
    if (answered.size >= ANSWERED_MAX) answered.clear();
    answered.add(url);
  }
  return answer.data;
};

let app: App | null = null;

let generation = 0;
let theme: Theme = 'system';
const site = location.hostname.endsWith('kick.com') ? kick : twitch;
let unwatchChannel: (() => void) | undefined;

/** The waits before reading the settings again when the browser couldn't; after the last one the defaults stand in. */
const SETTINGS_RETRY_MS = [1000, 5000, 15_000];

/** The settings, or null when a newer start took over or the running App had better go on with what it has. */
async function readSettings(mine: number): Promise<Settings | null> {
  for (const wait of [...SETTINGS_RETRY_MS, 0]) {
    try {
      const settings = await load(ext().storage.sync);
      return mine === generation ? settings : null;
    } catch (e) {
      if (mine !== generation) return null;
      if (!wait) console.warn('[cyex.tv]', e);
      else await new Promise((r) => setTimeout(r, wait));
      if (mine !== generation) return null;
    }
  }
  return app ? null : merge(undefined);
}

async function start() {
  // Saved twice quickly: only the latest start may finish.
  const mine = ++generation;
  const settings = await readSettings(mine);
  if (!settings) return;
  theme = settings.theme;
  siteLook(document, theme, site.platform);
  unwatchChannel?.();
  unwatchChannel = undefined;
  if (!settings.disabledChannels.length) return applySettings(settings);

  // A disabled channel still needs the menu and a way back on when navigating
  // inside the same tab. Avoid starting chat observers, shortcuts or sockets.
  const disabled = new Set(settings.disabledChannels);
  let previous: boolean | undefined;
  const check = () => {
    const path = location.pathname;
    const owner = site === twitch && path.startsWith('/videos/') ? document.documentElement.dataset.cyextvChannelLogin : null;
    const login = loginFromPath(path) ?? owner?.toLowerCase();
    const off = !!login && disabled.has(`${site.platform}:${login}`);
    if (off === previous) return;
    previous = off;
    if (off) {
      app?.stop({ restoreText: true });
      app = null;
    } else applySettings(settings);
  };
  const observer = new MutationObserver(check);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-cyextv-channel', 'data-cyextv-channel-login'] });
  window.addEventListener('popstate', check);
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('currententrychange', check);
  const timer = navigation ? null : setInterval(check, 500);
  unwatchChannel = () => {
    observer.disconnect();
    window.removeEventListener('popstate', check);
    navigation?.removeEventListener('currententrychange', check);
    if (timer !== null) clearInterval(timer);
  };
  check();
}

function applySettings(settings: Settings) {
  if (app?.updateAppearance(settings)) return;
  // Streamer mode's state outlives the App; the feature only runs when it can switch on.
  streamer.configure(settings.streamer);
  useSevenMirror(settings.sevenMirror);
  const known = app?.known(settings) ?? null;
  const outdated = (url: string) => void send({ type: 'fetch', request: { url, stale: true } satisfies Request }).catch(() => {});
  const next = new App({ known, outdated, openUsercardSettings: (key = 'card.ivr') => openMenu(document.activeElement as HTMLElement ?? document.body, key), site, fetch: fetchJson, settings, local, send });
  app?.stop({ restoreText: true, keepDrawn: !!known?.keepDrawn });
  app = next;
  // Fail open: hidden people, ignores and highlights work at once; emotes and badges are drawn
  // as each provider answers (the background gives up on one after 5 s).
  next.start();
  void next.loadGlobals();
  void next.loadBadges();
}

ext().storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && STORAGE_KEY in changes) void start();
  if (area === 'local') app?.usage?.changed(changes);
  if (area === 'local' && ACCESS_GRANTED_KEY in changes) {
    void app?.loadBadges();
    document.dispatchEvent(new Event(LOGS_GRANTED));
  }
  // Nicknames and notes changed in another tab or on the settings page: redraw, no restart.
  if (area === 'local' && NOTES_KEY in changes) notes.replace(changes[NOTES_KEY]?.newValue);
  if (area === 'local' && HIDDEN_EMOTES_KEY in changes) hiddenEmotes.replace(changes[HIDDEN_EMOTES_KEY]?.newValue);
  if (area === 'local' && (FAVORITES_KEY in changes || USAGE_KEY in changes)) storeFor(local).changed(changes);
  // Quick replies, custom commands and emote aliases.
  listsChanged(localLists, changes, area);
});

window.addEventListener('pagehide', () => app?.usage?.suspend());
window.addEventListener('pageshow', () => app?.usage?.resume());
void notes.load(local);
void loadLists(localLists, local);
const loadedHidden = hiddenEmotes.load(local);

/** Emote IDs stored from before the Snowflakes (ADR 0027): moved once the API answers, retried while it doesn't. */
const MIGRATE_RETRY_MS = 5 * 60_000;
const MIGRATE_TRIES = 6;
async function migrateIds(attempt = 1): Promise<void> {
  const r = await (async () => {
    await loadedHidden;
    return migrateEmoteIds(local, fetchJson, storeFor(local), hiddenEmotes);
  })().catch(() => null);
  if ((!r || r.pending > 0) && attempt < MIGRATE_TRIES) setTimeout(() => void migrateIds(attempt + 1), MIGRATE_RETRY_MS * attempt);
}
void migrateIds();
startHealth(site, () => theme);

// The settings menu: its button is placed now, the menu itself (menu.js) loads on the first press.
listenForMenu();
function openMenu(button: HTMLElement, usercard: boolean | string = false) {
  void showMenu({ opener: button, usercard }).catch((e) => {
    console.warn('[cyex.tv]', e);
    siteToast(document, 'cyextv-reload-note', 'Refresh this page or open settings from the cyex.tv toolbar icon.', { ms: 6000, role: 'alert' });
  });
}
startMenuButton(site, document, openMenu);

start().catch((e) => console.warn('[cyex.tv]', e));

if (DEV_BUILD) devContent();
