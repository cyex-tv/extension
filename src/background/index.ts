// The background (a service worker in Chrome, an event page in Firefox): answers content
// scripts' fetches for the providers' APIs, and, once the user switched them on, link previews
// (through a link resolver) and desktop notifications.
import { ext } from '../ext';
import { HEALTH_MESSAGE } from '../health/check';
import { OPEN_PAGE_MESSAGE, OPTIONS_DEEP_LINK, OPTIONS_PENDING_MESSAGE } from '../menu/button';
import { ONBOARDING_KEY, shouldShow } from '../onboarding/model';
import { CHATTERINO_RESOLVER_ORIGIN, CYEX_RESOLVER_ORIGIN, HAS_PERMISSION_MESSAGE, RELEASE_UNUSED_MESSAGE } from '../permissions';
import { type Request, createFetcher } from './fetcher';
import { createNotifier } from './notify';
import { answerHasPermission, createOptionsOpener, menuPermissions, releaseSaved } from './pages';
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
const options = createOptionsOpener({ openOptionsPage: () => ext().runtime.openOptionsPage(), sendMessage: (m) => ext().runtime.sendMessage(m) });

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
  // The menu on Twitch or Kick opens the extension's pages through here (a site's page can't).
  if (sender.id === ext().runtime.id && m?.type === OPEN_PAGE_MESSAGE) {
    if (m.page === 'options.html') void ext().runtime.openOptionsPage().catch(() => {});
    // Deep-linked to a sub-page (`options.html#chat/history`): the options tab (an open one is reused), at that address.
    else if (typeof m.page === 'string' && OPTIONS_DEEP_LINK.test(m.page)) void options.open(m.page);
    else if (m.page === 'onboarding.html') void ext().tabs.create({ url: ext().runtime.getURL('onboarding.html') }).catch(() => {});
    return false;
  }
  // Only this extension's own pages and content scripts.
  if (sender.id !== ext().runtime.id) return false;
  if (m?.type === 'fetch' && m.request) {
    handle(m.request).then(reply, () => reply({ ok: false, status: 0, error: 'failed' }));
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
  if (m?.type === OPTIONS_PENDING_MESSAGE) {
    reply(options.take());
    return false;
  }
  if (m?.type === 'notify') {
    notifier.show(m.request, sender).then(reply, () => reply(false));
    return true;
  }
  return false;
});
