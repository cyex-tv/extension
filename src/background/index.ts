// The background (a service worker in Chrome, an event page in Firefox): answers content
// scripts' fetches for the providers' APIs, and, once the user switched them on, link previews
// (through a link resolver) and desktop notifications.
import { DEV_BUILD, devBackground } from '../dev/reload';
import { ext } from '../ext';
import { load as readSettings } from '../settings';
import { hasFor } from '../permissions';
import { REPORT } from '../content/reporter';
import { API_ORIGIN as reportOrigin } from '../env';
import { USAGE } from '../usage';
import { usageRequest } from './usage';
import { HEALTH_MESSAGE } from '../health/check';
import { OPEN_PAGE_MESSAGE } from '../menu/button';
import { ONBOARDING_KEY, shouldShow } from '../onboarding/model';
import { CHATTERINO_RESOLVER_ORIGIN, CYEX_RESOLVER_ORIGIN, HAS_PERMISSION_MESSAGE, RELEASE_UNUSED_MESSAGE } from '../permissions';
import { type Request, createFetcher } from './fetcher';
import { FONT_MESSAGE } from '../cosmetics/cyextv';
import { fetchFont } from './fonts';
import { createNotifier } from './notify';
import { startFavoritesSync } from './favorites-messages';
import { answerHasPermission, menuPermissions, presenceRefused, releaseSaved } from './pages';
import { INLINE_PERMISSION_MESSAGE } from '../permissions';
import { createPreviewer } from './preview';

/** Whether the user granted these optional hosts (never throws; no permissions API: no). */
const hasOrigins = (origins: string[]) => ext().permissions?.contains({ origins }).catch(() => false) ?? Promise.resolve(false);

const handle = createFetcher(fetch, Date.now, undefined, (origin) => hasOrigins([origin]));
const preview = createPreviewer({
  granted: (resolver) => hasOrigins(resolver === 'cyex' ? [CYEX_RESOLVER_ORIGIN, CHATTERINO_RESOLVER_ORIGIN] : [CHATTERINO_RESOLVER_ORIGIN]),
});
const notifier = createNotifier({ api: ext });
const access = menuPermissions();

// At the top level: every wake listens again and goes on with what was left unfinished.
const favoritesMessage = startFavoritesSync();

if (DEV_BUILD) devBackground();

// The welcome page, once, on a fresh install (not on updates or browser restarts).
ext().runtime.onInstalled.addListener(({ reason }) => {
  void (async () => {
    const stored = (await ext().storage.local.get(ONBOARDING_KEY))[ONBOARDING_KEY];
    if (shouldShow(reason, stored)) await ext().tabs.create({ url: ext().runtime.getURL('onboarding.html') });
  })().catch(() => {});
});

// The keyboard shortcut for the selector check: ask the open tab's content script to show it.
ext().commands.onCommand.addListener((command) => {
  if (command !== 'selector-check') return;
  void (async () => {
    const [tab] = await ext().tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) await ext().tabs.sendMessage(tab.id, { type: HEALTH_MESSAGE });
  })().catch(() => {});
});

ext().runtime.onMessage.addListener((message, sender, reply) => {
  const m = message as { type?: string; request?: Request; url?: unknown; resolver?: unknown; page?: unknown };
  if (sender.id === ext().runtime.id && m?.type === REPORT && sender.tab?.id != null) {
    const { channel, ticket, hits, leave } = message as { channel: string; ticket?: string; hits: unknown; leave: boolean };
    if (!/^(twitch|kick):\d{1,20}$/.test(channel) ||
        !sender.url?.startsWith(channel.startsWith('twitch:') ? 'https://www.twitch.tv/' : 'https://kick.com/')) return false;
    void readSettings(ext().storage.sync).then(async settings => {
      if (!settings.shareEmoteCounts || !(await hasFor('shareEmoteCounts', settings))) return null;
      return fetch(reportOrigin + '/v1/usage/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', redirect: 'error',
        body: JSON.stringify({ channel, ticket, hits, leave }), signal: AbortSignal.timeout(7000),
      });
    }).then(async r => reply(r?.ok ? await r.json() : { retry: 180 })).catch(() => reply({ retry: 180 }));
    return true;
  }
  if (sender.id === ext().runtime.id && m?.type === USAGE) {
    usageRequest(message as Parameters<typeof usageRequest>[0], sender, reply);
    return true;
  }
  // The menu on Twitch or Kick opens the extension's pages through here (a site's page can't).
  if (sender.id === ext().runtime.id && m?.type === OPEN_PAGE_MESSAGE) {
    // The setup page, or the settings page at one of its own views.
    if (typeof m.page === 'string' && /^(?:onboarding\.html|options\.html#[a-z-]{1,30}\/[a-z-]{1,30})$/.test(m.page)) void ext().tabs.create({ url: ext().runtime.getURL(m.page) }).catch(() => {});
    return false;
  }
  // Only this extension's own pages and content scripts.
  if (sender.id !== ext().runtime.id) return false;
  if (favoritesMessage(message, sender, reply)) return true;
  if (m?.type === 'fetch' && m.request) {
    const request = m.request;
    presenceRefused(request, ext().storage.sync)
      .then((refused) => (refused ? { ok: false as const, status: 0, error: 'no_permission' } : handle(request)))
      .then(reply, () => reply({ ok: false, status: 0, error: 'failed' }));
    return true;
  }
  if (m?.type === FONT_MESSAGE) {
    fetchFont(m.url).then(reply, () => reply(null));
    return true;
  }
  if (m?.type === 'preview') {
    preview(m.url, m.resolver === 'chatterino' ? 'chatterino' : 'cyex').then(reply, () => reply({ ok: false, error: 'failed' }));
    return true;
  }
  if (m?.type === INLINE_PERMISSION_MESSAGE && sender.tab?.id !== undefined) {
    reply(access.take(sender.tab.id, (m as { token?: unknown }).token));
    return false;
  }
  if (m?.type === HAS_PERMISSION_MESSAGE) {
    const query = m as { key?: unknown; settings?: unknown; ask?: boolean };
    const result = query.ask && sender.tab?.id !== undefined
      ? access.ask(sender.tab.id, query) : answerHasPermission(query);
    result.then(reply, () => reply(false));
    return true;
  }
  if (m?.type === RELEASE_UNUSED_MESSAGE) {
    releaseSaved(ext().storage.sync).then(() => reply(true), () => reply(false));
    return true;
  }
  if (m?.type === 'notify') {
    notifier.show(m.request, sender).then(reply, () => reply(false));
    return true;
  }
  return false;
});
