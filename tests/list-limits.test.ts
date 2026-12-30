// @vitest-environment jsdom
// What the lists we read may bring: how much, from where, which pictures and which names.
import { describe, expect, it, vi } from 'vitest';
import { ANSWER_MAX_BYTES, createFetcher } from '../src/background/fetcher';
import { EmoteIndex } from '../src/chat/index';
import { bttvBadges, cyexDeck, ffzBadges } from '../src/cosmetics/badges';
import { openPopover } from '../src/features/composer/popover';
import { shadowHost } from '../src/features/page/ui';
import { menuButton, buttonOf } from '../src/menu/button';
import { emote } from '../src/providers/bttv';
import { member } from '../src/providers/cyextv';
import { emoticon } from '../src/providers/ffz';
import { active } from '../src/providers/seventv';
import { emoteName } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';

const URL_7TV = 'https://7tv.io/v3/emote-sets/global';
/** An answer that says it came from `url`, as a followed redirect does. */
const from = (url: string, body = '{"v":1}') => Object.defineProperty(new Response(body), 'url', { value: url });

describe('answers in the background', () => {
  it('stops reading a body over the limit', async () => {
    const chunk = new Uint8Array(4 * 1024 * 1024).fill(32);
    let sent = 0;
    const cancel = vi.fn();
    const body = new ReadableStream({ pull: (c) => (sent += chunk.length, c.enqueue(chunk)), cancel });
    const get = createFetcher((async () => new Response(body)) as typeof fetch);
    expect(await get({ url: URL_7TV })).toEqual({ ok: false, status: 200, error: 'too_large' });
    expect(cancel).toHaveBeenCalled();
    expect(sent).toBeLessThanOrEqual(ANSWER_MAX_BYTES + 3 * chunk.length);
  });

  it('refuses one announced as too large, and reads a large list', async () => {
    const headers = { 'content-length': String(ANSWER_MAX_BYTES + 1) };
    expect(await createFetcher((async () => new Response('{}', { headers })) as typeof fetch)({ url: URL_7TV })).toMatchObject({ ok: false, error: 'too_large' });
    const big = 'é'.repeat(5 * 1024 * 1024);
    const answer = await createFetcher((async () => new Response(JSON.stringify(big))) as typeof fetch)({ url: URL_7TV });
    expect(answer.ok && answer.data === big).toBe(true);
  });

  it('takes a redirect only to the same host or one that is always allowed', async () => {
    const get = (url: string, final: string) => createFetcher((async () => from(final)) as typeof fetch, Date.now, 1000, async () => true)({ url });
    const logs = 'https://logs.cyex.app/channel/nora';
    expect(await get(logs, `${logs}/2026/1`)).toMatchObject({ ok: true });
    expect(await get(URL_7TV, 'https://api.betterttv.net/3/x')).toMatchObject({ ok: true });
    for (const other of ['https://example.org/x', 'http://7tv.io/v3/emote-sets/global', logs]) expect(await get(URL_7TV, other), other).toMatchObject({ ok: false, error: 'not_allowed' });
  });
});

describe('badge pictures', () => {
  it('come only from the list’s own host', async () => {
    const other = 'https://example.org/a.png';
    expect((await bttvBadges(async () => [{ providerId: '1', badge: { svg: other } }])).size).toBe(0);
    expect((await ffzBadges(async () => ({ badges: [{ id: 1, urls: { 1: other } }], users: { 1: [5] } }))).size).toBe(0);
    const ffz = await ffzBadges(async () => ({ badges: [{ id: 1, urls: { 1: '//cdn.frankerfacez.com/badge/1/1', 4: other } }], users: { 1: [5] } }));
    expect(ffz.get('5')![0]!.urls).toEqual(Array(3).fill('https://cdn.frankerfacez.com/badge/1/1'));
    const deck = await cyexDeck(async (url) => (url.endsWith('/users') ? { users: { 7: [{ id: 'custom', images: { '1x': other } }] } } : { badges: [] }));
    expect(deck.size).toBe(0);
  });
});

describe('emote names', () => {
  const bad = ['/x', '.x', '.Pog', ' x', 'x ', 'a b', 'a\nb', 'a\u0000', '\u200bx', '\u202ex', ''];
  const good = ['...', '....', '...but', '!play', ':/', ':tf:', "D:", 'Ü', '👨‍👩‍👧', 'a/b', 'x.y', '<3'];

  it('keeps plain words, leaves out the rest', () => {
    for (const n of bad) expect(emoteName(n), JSON.stringify(n)).toBeUndefined();
    for (const n of good) expect(emoteName(n)).toBe(n);
  });

  const file = { name: '1x.webp', format: 'WEBP', width: 28, height: 28, scale: 1 };
  const make = [
    (name: string) => emote({ id: '1', code: name }),
    (name: string) => emoticon({ id: 1, name, urls: { 1: 'https://cdn.frankerfacez.com/emote/1/1' } }),
    (name: string) => active({ id: '1', name, data: { host: { url: '//cdn.7tv.app/emote/1', files: [file] } } }),
    (name: string) => member({ name, emote: { id: '1', host: 'https://cdn.cyex.tv/emotes/1', files: [file] } }),
  ];
  it('every provider checks them', () => {
    for (const m of make) {
      expect(m('catJAM')?.name).toBe('catJAM');
      for (const n of bad) expect(m(n), JSON.stringify(n)).toBeNull();
    }
  });

  it('are drawn and offered unless Twitch reads them as a cheer, whoever provides them', () => {
    const cheers = ['Cheer500', 'cheer1', 'KAPPA50', '4Head100', 'uni5', 'bobrossCheer5000', 'xCHEER1'];
    const fine = ['Kappa', 'cheer', 'Cheer500x', 'cheer-5', 'catJAM2', '500', 'bobross5000', 'xKappa50'];
    for (const m of make) {
      const emotes = [...cheers, ...fine].map((n) => m(n)!);
      for (const scope of ['channel', 'global', 'personal'] as const) {
        const index = new EmoteIndex([]);
        if (scope === 'personal') index.setPersonal('7', [{ provider: '7tv', scope, emotes }]);
        else index.setSets([{ provider: '7tv', scope, emotes }]);
        const found = (names: string[]) => names.filter((n) => index.find(n, '7'));
        expect([found(cheers), found(fine), [...index.cheers]], scope).toEqual([[], fine, cheers]);
        if (scope !== 'personal') expect(index.all().map((e) => e.name)).toEqual(fine);
      }
    }
  });
});

describe('our parts of the page', () => {
  it('are closed to the page, and the button is still ours to find', () => {
    const attach = vi.spyOn(Element.prototype, 'attachShadow');
    const host = menuButton(document, 'twitch', () => {});
    expect(attach).toHaveBeenCalledWith({ mode: 'closed' });
    expect(buttonOf(host)?.tagName).toBe('BUTTON');
    shadowHost(document, 'x', DEFAULTS, '');
    openPopover(document, 'y', 'system', 'y').close();
    for (const call of attach.mock.calls) expect(call).toEqual([{ mode: 'closed' }]);
    expect(attach).toHaveBeenCalledTimes(3);
    attach.mockRestore();
  });
});
