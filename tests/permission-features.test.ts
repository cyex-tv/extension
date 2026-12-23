// @vitest-environment jsdom
// Phase 4: recent history, link previews, desktop notifications, translation, and the optional
// permissions behind them.
import { describe, expect, it, vi } from 'vitest';
import { manifest } from '../scripts/manifest.mjs';
import { allowed, createFetcher, optionalOrigin } from '../src/background/fetcher';
import { createNotifier } from '../src/background/notify';
import { IMAGE_MAX, createPreviewer, resolverUrl, resolversFor } from '../src/background/preview';
import { fragments, parseBadges, parseEmotes, parseIrc, readHistory, toLine, unescapeTag } from '../src/features/history/irc';
import { loadHistory, logLines, logsUrl, recentLines, recentUrl } from '../src/features/history/index';
import { historyBlock, lineElement } from '../src/features/history/render';
import { cardElement, type CardData } from '../src/features/links/index';
import { chatterinoPicture, cleanText, decodeEntities, isCyexPicture, parseChatterino, parseCyexCard, tooltipLines } from '../src/features/links/parse';
import { linkKind, refusal, safeUrl, shownHost, trustedHost } from '../src/features/links/url';
import { MENTION_GAP_MS, newlyLive, readNotifyRequest, shouldNotifyMention, LIVE_FORGET_MS } from '../src/features/notify/rules';
import { languageName, readTranslation, targetLanguage, translateUrl } from '../src/features/translate/request';
import { wordsOf } from '../src/features/translate/index';
import { addAction, removeActions } from '../src/features/actions/row';
import { HISTORY_SECTION } from '../src/features/history/schema';
import { LINKS_SECTION } from '../src/features/links/schema';
import { NOTIFY_SECTIONS } from '../src/features/notify/schema';
import { TRANSLATE_SECTION } from '../src/features/translate/schema';
import { getPath } from '../src/options/schema';
import { OPTIONAL_ORIGINS, OPTIONAL_PERMISSIONS, PERMISSION_KEYS, allNeeds, needsFor, unused } from '../src/permissions';
import { DEFAULTS, HISTORY_MAX, type Settings, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const settings = (over: Partial<{ [K in keyof Settings]: Partial<Settings[K]> }> = {}): Settings =>
  merge({ ...DEFAULTS, ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, { ...((DEFAULTS as unknown as Record<string, object>)[k] ?? {}), ...(v as object) }])) });

const PRIV = '@badge-info=subscriber/14;badges=moderator/1,subscriber/12;color=#1E90FF;display-name=Nora;emotes=25:6-10,12-16/emotesv2_abc:18-21;id=1a2b-3c;tmi-sent-ts=1764500000000;user-id=1234;historical=1 :nora!nora@nora.tmi.twitch.tv PRIVMSG #lumen_fox :hello Kappa Kappa LUL!';

describe('history: IRC lines', () => {
  it('reads tags, sender, text and the command', () => {
    const irc = parseIrc(PRIV)!;
    expect(irc.command).toBe('PRIVMSG');
    expect(irc.params).toEqual(['#lumen_fox', 'hello Kappa Kappa LUL!']);
    expect(irc.tags['display-name']).toBe('Nora');
    expect(irc.tags['user-id']).toBe('1234');
  });

  it('unescapes tag values', () => {
    expect(unescapeTag('a\\sb\\:c\\\\d\\')).toBe('a b;c\\d');
    expect(parseIrc('@system-msg=5\\smonths\\:\\sthanks :tmi.twitch.tv USERNOTICE #a :x')!.tags['system-msg']).toBe('5 months; thanks');
  });

  it('reads a message: badges, colour, ID, time, emotes', () => {
    const l = toLine(parseIrc(PRIV)!)!;
    expect(l).toMatchObject({ kind: 'message', login: 'nora', userId: '1234', displayName: 'Nora', color: '#1e90ff', id: '1a2b-3c', at: 1764500000000, action: false, deleted: false, reply: null });
    expect(l.badges).toEqual([
      { name: 'moderator', version: '1' },
      { name: 'subscriber', version: '12' },
    ]);
    expect(l.emotes.map((e) => [e.id, e.start, e.end])).toEqual([
      ['25', 6, 10],
      ['25', 12, 16],
      ['emotesv2_abc', 18, 21],
    ]);
  });

  it('emote positions count code points, so emoji before an emote do not shift it', () => {
    const line = '@emotes=25:3-7;user-id=1 :a!a@a PRIVMSG #c :😀😀 Kappa';
    const l = toLine(parseIrc(line)!)!;
    expect(fragments(l.text, l.emotes)).toEqual([
      { kind: 'text', text: '😀😀 ' },
      { kind: 'emote', id: '25', name: 'Kappa' },
    ]);
  });

  it('drops out-of-range, overlapping, reversed and odd emote ranges and IDs', () => {
    expect(parseEmotes('25:0-4,3-6,9-99,5-2/bad id:0-1/x"y:0-1', 10)).toEqual([{ id: '25', start: 0, end: 4 }]);
    expect(parseBadges('vip/1,bad badge/1,,ok/')).toEqual([
      { name: 'vip', version: '1' },
      { name: 'ok', version: '' },
    ]);
  });

  it('reads /me and replies', () => {
    const me = toLine(parseIrc('@user-id=1;reply-parent-user-login=Pip;reply-parent-msg-body=you\\sthere? :a!a@a PRIVMSG #c :\u0001ACTION waves\u0001')!)!;
    expect(me.action).toBe(true);
    expect(me.text).toBe('waves');
    expect(me.reply).toEqual({ login: 'pip', text: 'you there?' });
  });

  it('marks deleted lines: the service tag, CLEARMSG by ID, CLEARCHAT by person or all', () => {
    const raw = [
      '@id=aa;user-id=1;rm-deleted=1 :a!a@a PRIVMSG #c :gone',
      '@id=bb;user-id=2 :b!b@b PRIVMSG #c :removed later',
      '@id=cc;user-id=3 :c!c@c PRIVMSG #c :timed out later',
      '@id=dd;user-id=4 :d!d@d PRIVMSG #c :stays',
      '@target-msg-id=bb :tmi.twitch.tv CLEARMSG #c :removed later',
      ':tmi.twitch.tv CLEARCHAT #c :c',
      '@id=ee;user-id=3 :c!c@c PRIVMSG #c :after the timeout',
    ];
    const lines = readHistory(raw, 100);
    expect(lines.map((l) => [l.id, l.deleted])).toEqual([
      ['aa', true],
      ['bb', true],
      ['cc', true],
      ['dd', false],
      ['ee', false],
    ]);
    expect(readHistory([...raw.slice(0, 4), ':tmi.twitch.tv CLEARCHAT #c'], 100).every((l) => l.deleted)).toBe(true);
  });

  it('keeps the newest `limit`, skips junk and other commands', () => {
    const raw = ['not irc at all', 42, ':tmi.twitch.tv PING :x', ...Array.from({ length: 5 }, (_, i) => `@user-id=1 :a!a@a PRIVMSG #c :line ${i}`)];
    expect(readHistory(raw, 2).map((l) => l.text)).toEqual(['line 3', 'line 4']);
  });

  it('reads sub notices as notices', () => {
    const l = toLine(parseIrc('@login=pip;system-msg=pip\\ssubscribed\\sfor\\s3\\smonths.;user-id=9 :tmi.twitch.tv USERNOTICE #c :hype')!)!;
    expect(l.kind).toBe('notice');
    expect(l.reply?.text).toBe('pip subscribed for 3 months.');
    expect(l.text).toBe('hype');
  });

  it('builds the service and logs requests and reads their answers', () => {
    expect(recentUrl('lumen_fox', 100)).toBe('https://recent-messages.zneix.eu/api/v2/recent-messages/lumen_fox?limit=100');
    expect(logsUrl('lumen_fox', 50, Date.UTC(2026, 10, 30))).toMatch(/^https:\/\/logs\.cyex\.app\/channel\/lumen_fox\?from=2026-11-29T00%3A00%3A00\.000Z&to=2026-11-30T00%3A00%3A00\.000Z&json=1&reverse=1&limit=50$/);
    expect(recentLines({ messages: ['a'], error: null, error_code: null })).toEqual(['a']);
    expect(recentLines({ messages: ['a'], error_code: 'channel_not_joined' })).toEqual(['a']);
    expect(recentLines({ messages: [], error_code: 'channel_ignored' })).toBeNull();
    expect(recentLines({ messages: [] })).toBeNull();
    expect(logLines({ messages: [{ raw: 'new' }, { raw: 'old' }, { nope: 1 }] })).toEqual(['old', 'new']);
  });

  it('asks logs.cyex.app only when the service has nothing and the switch is on', async () => {
    const asked: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      asked.push(url);
      if (url.includes('zneix')) return { messages: [], error_code: 'channel_ignored' };
      return { messages: [{ raw: '@user-id=1 :a!a@a PRIVMSG #c :from logs' }] };
    });
    const got = await loadHistory(fetch, 'c', 10, true, 0);
    expect(got.source).toBe('logs.cyex.app');
    expect(got.lines.map((l) => l.text)).toEqual(['from logs']);
    asked.length = 0;
    const off = await loadHistory(fetch, 'c', 10, false, 0);
    expect(off.lines).toEqual([]);
    expect(asked.every((u) => u.includes('zneix'))).toBe(true);
  });
});

describe('history: lines on the page', () => {
  const line = (raw: string) => toLine(parseIrc(raw)!)!;

  it('is Twitch-shaped, so the site adapter reads it, and marked as history', () => {
    const el = lineElement(document, line(PRIV), 'strike')!;
    document.body.append(el);
    expect(twitch.messages(document.body)).toContain(el);
    expect(twitch.login(el)).toBe('nora');
    expect(twitch.sender(el)).toBe('1234');
    expect(el.hasAttribute('data-cyextv-history')).toBe(true);
    expect(twitch.body(el)!.querySelectorAll('img').length).toBe(3);
    expect(twitch.body(el)!.querySelector('img')!.getAttribute('src')).toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0');
    el.remove();
  });

  it('never parses markup from the line', () => {
    const el = lineElement(document, line('@user-id=1;display-name=<img\\ssrc=x\\sonerror=alert(1)> :a!a@a PRIVMSG #c :<b>bold</b> <script>x</script>'), 'strike')!;
    expect(el.querySelector('script, b')).toBeNull();
    expect(el.querySelectorAll('img').length).toBe(0);
    expect(el.textContent).toContain('<b>bold</b>');
  });

  it('deleted lines strike, fade or stay out, as the Deleted messages setting says', () => {
    const gone = line('@user-id=1;rm-deleted=1 :a!a@a PRIVMSG #c :x');
    expect(lineElement(document, gone, 'strike')!.dataset.deleted).toBe('strike');
    expect(lineElement(document, gone, 'faded')!.dataset.deleted).toBe('faded');
    expect(lineElement(document, gone, 'hidden')).toBeNull();
  });

  it('the block says where the lines came from, and when there are none', () => {
    const b = historyBlock(document, [line(PRIV)], 'lumen_fox', 'recent-messages', 'strike');
    expect(b.getAttribute('aria-label')).toBe('Earlier messages');
    expect(b.textContent).toContain('Earlier messages, from recent-messages');
    expect(b.textContent).toContain('Live chat');
    expect(historyBlock(document, [], 'x', 'recent-messages', 'strike').textContent).toBe('No earlier messages from recent-messages');
  });
});

describe('links: which links may be previewed', () => {
  it('refuses other schemes, sign-in parts, odd ports and local or private addresses', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'file:///etc/passwd',
      'blob:https://a.com/x',
      'ftp://example.com/',
      'https://user:pw@example.com/',
      'https://example.com:22/',
      'http://localhost/',
      'http://foo.localhost/',
      'http://router.local/',
      'http://intranet/',
      'http://127.0.0.1/',
      'http://2130706433/',
      'http://0x7f.0.0.1/',
      'http://10.1.2.3/',
      'http://172.20.0.1/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[fd00::1]/',
      'http://[::ffff:127.0.0.1]/',
      'not a link',
    ]) {
      expect(refusal(bad), bad).not.toBeNull();
    }
    for (const good of ['https://example.com/a?b=c', 'http://8.8.8.8/', 'https://clips.twitch.tv/Abc', 'https://www.youtube.com/watch?v=x', 'https://example.com:443/']) expect(refusal(good), good).toBeNull();
    expect(refusal(`https://example.com/${'a'.repeat(3000)}`)).toBe('too long');
  });

  it('shows the host as the browser reads it (look-alikes stay punycode), without www', () => {
    expect(shownHost(safeUrl('https://www.Example.com/')!)).toBe('example.com');
    expect(shownHost(safeUrl('https://exаmple.com/')!)).toMatch(/^xn--/);
  });

  it('knows Twitch clips, videos and channels, YouTube and pictures', () => {
    const k = (u: string) => linkKind(new URL(u));
    expect(k('https://clips.twitch.tv/Funny')).toBe('clip');
    expect(k('https://www.twitch.tv/lumen_fox/clip/Funny')).toBe('clip');
    expect(k('https://www.twitch.tv/videos/123')).toBe('vod');
    expect(k('https://www.twitch.tv/lumen_fox')).toBe('channel');
    expect(k('https://www.twitch.tv/directory')).toBe('page');
    expect(k('https://youtu.be/x')).toBe('youtube');
    expect(k('https://i.imgur.com/a.png')).toBe('image');
  });

  it('trusted hosts are whole labels only', () => {
    expect(trustedHost('www.youtube.com')).toBe(true);
    expect(trustedHost('x.com')).toBe(true);
    expect(trustedHost('evil-x.com')).toBe(false);
    expect(trustedHost('x.com.evil.io')).toBe(false);
  });
});

describe('links: resolver answers', () => {
  it('decodes entities without making control characters', () => {
    expect(decodeEntities('a &amp; b &#x41; &#0; &#x1b; &#xd800; &bogus;')).toBe('a & b A    &bogus;');
    expect(cleanText('a‮b\u0007c   d', 100)).toBe('a b c d');
    expect(cleanText('x'.repeat(10), 5)).toBe('xxxx…');
  });

  it('turns Chatterino tooltips into plain lines, no markup', () => {
    expect(tooltipLines('<div><b>Title</b><br>by <b>Someone</b><hr><img src=x onerror=alert(1)><script>evil()</script>Views: 5</div>')).toEqual([
      [{ text: 'Title', bold: true }],
      [
        { text: 'by', bold: false },
        { text: 'Someone', bold: true },
      ],
      [],
      [{ text: 'evil()Views: 5', bold: false }],
    ]);
    expect(tooltipLines('<<<<<<'.repeat(10000))).toEqual([]);
  });

  it('reads Chatterino answers; pictures only through its proxy', () => {
    const card = parseChatterino({ status: 200, link: 'https://www.youtube.com/watch?v=a', tooltip: encodeURIComponent('<b>A video</b><br>Channel'), thumbnail: 'https://i.ytimg.com/vi/a/hq.jpg%0A' })!;
    expect(card.title).toBe('A video');
    expect(card.lines).toEqual([[{ text: 'Channel', bold: false }]]);
    expect(card.picture).toBe(`https://braize.pajlada.com/chatterino/thumbnail/${encodeURIComponent('https://i.ytimg.com/vi/a/hq.jpg')}`);
    expect(card.finalUrl).toBe('https://www.youtube.com/watch?v=a');
    expect(parseChatterino({ status: 404 })).toBeNull();
    expect(chatterinoPicture('http://plain.http/x.jpg')).toBe('');
    expect(chatterinoPicture('https://x.example/\ud83d.png')).toBe('');
    expect(chatterinoPicture(`https://x.example/${'%20'.repeat(80_000)}a`)).toBe('');
    expect(parseChatterino({ status: 200, tooltip: 'x', link: 'javascript:alert(1)' })!.finalUrl).toBe('');
  });

  it('reads cyex cards (v1); a picture not served by cyex is dropped', () => {
    const card = parseCyexCard({ v: 1, site: 'YouTube', title: ' A  video\n', subtitle: 'Someone', text: 'About\u0007 things', thumbnail: 'https://embed.cyex.app/v1/img?u=x', nsfw: true, finalUrl: 'https://www.youtube.com/watch?v=a' })!;
    expect(card).toMatchObject({ site: 'YouTube', title: 'A video', picture: 'https://embed.cyex.app/v1/img?u=x', nsfw: true });
    expect(card.lines).toEqual([[{ text: 'Someone', bold: false }], [{ text: 'About things', bold: false }]]);
    expect(parseCyexCard({ v: 1, title: 'x', thumbnail: 'https://i.ytimg.com/a.jpg' })!.picture).toBe('');
    expect(parseCyexCard({ v: 2, title: 'x' })).toBeNull();
    expect(parseCyexCard({ v: 1 })).toBeNull();
    for (const bad of ['http://embed.cyex.app/v1/img?u=x', 'https://embed.cyex.app/v1/img?u=', 'https://embed.cyex.app.evil.io/v1/img?u=x', 'https://evil.io/https://embed.cyex.app/v1/img?u=x']) expect(isCyexPicture(bad), bad).toBe(false);
  });

  it('cyex asks its own resolver for trusted links only; Chatterino for the rest', () => {
    expect(resolversFor('cyex', new URL('https://www.youtube.com/watch?v=a'))).toEqual(['cyex', 'chatterino']);
    expect(resolversFor('cyex', new URL('https://unknown.example.org/'))).toEqual(['chatterino']);
    expect(resolversFor('chatterino', new URL('https://www.youtube.com/'))).toEqual(['chatterino']);
    expect(resolverUrl('cyex', 'https://a.com/?x=1&y')).toBe('https://embed.cyex.app/v1/card?url=https%3A%2F%2Fa.com%2F%3Fx%3D1%26y');
    expect(resolverUrl('chatterino', 'https://a.com/')).toBe('https://braize.pajlada.com/chatterino/link_resolver/https%3A%2F%2Fa.com%2F');
  });
});

describe('links: the background previewer', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const png = (size: number) => new Response(new Uint8Array(size), { status: 200, headers: { 'content-type': 'image/png' } });

  it('never fetches the link itself, only the resolver and its picture proxy, without cookies', async () => {
    const calls: [string, RequestInit][] = [];
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      if (url.startsWith('https://embed.cyex.app/v1/card')) return json({ v: 1, title: 'Hi', thumbnail: 'https://embed.cyex.app/v1/img?u=p' });
      if (url.startsWith('https://embed.cyex.app/v1/img')) return png(10);
      throw new Error(`unexpected ${url}`);
    }) as unknown as typeof globalThis.fetch;
    const p = createPreviewer({ fetch });
    const a = await p('https://www.youtube.com/watch?v=a#t=1', 'cyex');
    expect(a).toMatchObject({ ok: true, title: 'Hi', host: 'youtube.com', from: 'cyex' });
    expect(a.ok && a.image.startsWith('data:image/png;base64,')).toBe(true);
    expect(calls.every(([u]) => u.startsWith('https://embed.cyex.app/'))).toBe(true);
    expect(calls.every(([, i]) => i.credentials === 'omit' && i.referrerPolicy === 'no-referrer')).toBe(true);
    // Cached: the same link costs nothing the second time.
    await p('https://www.youtube.com/watch?v=a', 'cyex');
    expect(calls.length).toBe(2);
  });

  it('cyex: no card falls back to Chatterino; a 404 is final', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('watch%3Fv%3Dgone')) return json({}, 404);
      if (url.startsWith('https://embed.cyex.app/')) return json({}, 500);
      return json({ status: 200, tooltip: '%3Cb%3EFrom%20Chatterino%3C%2Fb%3E' });
    }) as unknown as typeof globalThis.fetch;
    const p = createPreviewer({ fetch });
    expect(await p('https://www.youtube.com/watch?v=a', 'cyex')).toMatchObject({ ok: true, title: 'From Chatterino', from: 'chatterino' });
    expect(await p('https://www.youtube.com/watch?v=gone', 'cyex')).toEqual({ ok: false, error: 'empty' });
  });

  it('refuses unsafe links before asking anyone, and without permission', async () => {
    const fetch = vi.fn() as unknown as typeof globalThis.fetch;
    const p = createPreviewer({ fetch, granted: async () => false });
    expect(await p('javascript:alert(1)', 'cyex')).toEqual({ ok: false, error: 'not_allowed' });
    expect(await p('http://192.168.0.1/', 'cyex')).toEqual({ ok: false, error: 'not_allowed' });
    expect(await p('https://example.com/', 'chatterino')).toEqual({ ok: false, error: 'no_permission' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('caps answers and pictures', async () => {
    const big = 'x'.repeat(300 * 1024);
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('big-answer')) return new Response(JSON.stringify({ status: 200, tooltip: big }), { status: 200 });
      if (url.includes('/thumbnail/')) return png(IMAGE_MAX + 1);
      return json({ status: 200, tooltip: '%3Cb%3ET%3C%2Fb%3E', thumbnail: 'https://i.ytimg.com/a.jpg' });
    }) as unknown as typeof globalThis.fetch;
    const p = createPreviewer({ fetch });
    expect((await p('https://a.com/big-answer', 'chatterino')).ok).toBe(false);
    const a = await p('https://a.com/ok', 'chatterino');
    expect(a.ok && a.image).toBe('');
  });

  it('times out', async () => {
    const fetch = vi.fn((_: string, init: RequestInit) => new Promise<Response>((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof globalThis.fetch;
    const p = createPreviewer({ fetch, timeoutMs: 20 });
    expect(await p('https://a.com/', 'chatterino')).toEqual({ ok: false, error: 'timeout' });
  });
});

describe('links: the card', () => {
  const data: CardData = { ok: true, url: 'https://evil.example.org/', host: 'evil.example.org', via: 'bit.ly', kind: 'page', site: 'Site', title: '<img src=x onerror=alert(1)>', lines: [[{ text: '<b>x</b>', bold: true }]], image: 'https://not-data/x.png', nsfw: false, from: 'chatterino' };

  it('puts the real host first, says when a shortener hid it, and holds text only', () => {
    const card = cardElement(document, data, 'medium');
    expect(card.firstElementChild!.textContent).toBe('evil.example.org');
    expect(card.textContent).toContain('Shortened link via bit.ly');
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('shows only data: pictures, sized by the setting', () => {
    const card = cardElement(document, { ...data, image: 'data:image/png;base64,AA==' }, 'small');
    expect(card.querySelector('img')!.style.maxHeight).toBe('96px');
  });
});

describe('notifications', () => {
  const n = DEFAULTS.notify;
  const base = { settings: { ...n, mentions: true }, at: 1000, own: false, focused: false, now: 50_000, last: -Infinity };

  it('mentions: live ones from others, while chat is out of view, spaced out', () => {
    expect(shouldNotifyMention(base)).toBe(true);
    expect(shouldNotifyMention({ ...base, settings: n })).toBe(false);
    expect(shouldNotifyMention({ ...base, at: 0 })).toBe(false);
    expect(shouldNotifyMention({ ...base, own: true })).toBe(false);
    expect(shouldNotifyMention({ ...base, focused: true })).toBe(false);
    expect(shouldNotifyMention({ ...base, focused: true, settings: { ...base.settings, onlyUnfocused: false } })).toBe(true);
    expect(shouldNotifyMention({ ...base, last: base.now - MENTION_GAP_MS + 1 })).toBe(false);
    expect(shouldNotifyMention({ ...base, streamerMode: true })).toBe(false);
  });

  it('live: the first look learns, later ones tell what is new, a short blip is no news', () => {
    const seen = new Map<string, number>();
    expect(newlyLive(seen, ['aa', 'bb'], 0, false)).toEqual([]);
    expect(newlyLive(seen, ['aa', 'bb', 'Cc', 'bad name!'], 30_000, true)).toEqual(['cc']);
    // The side bar re-drew without b for a moment: b coming back isn't news.
    expect(newlyLive(seen, ['aa'], 60_000, true)).toEqual([]);
    expect(newlyLive(seen, ['aa', 'bb'], 90_000, true)).toEqual([]);
    // Gone for longer than the forget time: news again.
    expect(newlyLive(seen, ['bb'], 90_000 + LIVE_FORGET_MS / 2, true)).toEqual([]);
    expect(newlyLive(seen, ['bb'], 90_000 + LIVE_FORGET_MS + 1, true)).toEqual([]);
    expect(newlyLive(seen, ['aa', 'bb'], 90_000 + LIVE_FORGET_MS + 2, true)).toEqual(['aa']);
  });

  it('the background checks what the page asks for', () => {
    expect(readNotifyRequest({ kind: 'mention', platform: 'twitch', channel: 'Lumen_Fox', login: 'nora', text: 'hi‮ @me' })).toEqual({ kind: 'mention', platform: 'twitch', channel: 'lumen_fox', login: 'nora', text: 'hi @me' });
    expect(readNotifyRequest({ kind: 'mention', platform: 'youtube', channel: 'a1', login: 'n', text: 'x' })).toBeNull();
    expect(readNotifyRequest({ kind: 'live', platform: 'twitch', channel: '../evil', text: '' })).toBeNull();
    expect(readNotifyRequest({ kind: 'mention', platform: 'kick', channel: 'ab', login: 'n', text: '' })).toBeNull();
  });

  it('shows once across tabs, and not without the permission', async () => {
    const create = vi.fn(async (_id: string, _o: object) => 'id');
    let granted = true;
    const api = { notifications: { create, clear: vi.fn(async () => true), onClicked: { addListener: vi.fn() } }, permissions: { contains: async () => granted }, runtime: { getURL: (p: string) => `ext://${p}` }, tabs: {} } as unknown as ExtApi;
    const notifier = createNotifier({ api: () => api, now: () => 0 });
    const req = { kind: 'live', platform: 'twitch', channel: 'lumen_fox', text: 'Playing Chess' };
    expect(await notifier.show(req, { tab: { id: 1 } })).toBe(true);
    expect(await notifier.show(req, { tab: { id: 2 } })).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toMatchObject({ title: 'lumen_fox is live', message: 'Playing Chess' });
    granted = false;
    expect(await notifier.show({ ...req, channel: 'other' }, {})).toBe(false);
  });
});

describe('translation', () => {
  it('builds one request per message, to the language picked or the browser’s', () => {
    const url = new URL(translateUrl('  Hallo   Welt & du?  ', 'en')!);
    expect(url.origin + url.pathname).toBe('https://translate.googleapis.com/translate_a/single');
    expect(Object.fromEntries(url.searchParams)).toEqual({ client: 'gtx', sl: 'auto', tl: 'en', dt: 't', q: 'Hallo Welt & du?' });
    expect(translateUrl('   ', 'en')).toBeNull();
    expect(translateUrl('x', 'en&evil=1')).toBeNull();
    expect([...new URL(translateUrl('a'.repeat(5000), 'de')!).searchParams.get('q')!].length).toBe(1200);
    expect(targetLanguage('', ['de-AT', 'en'])).toBe('de');
    expect(targetLanguage('', ['zh-Hant-TW'])).toBe('zh-TW');
    expect(targetLanguage('', ['nb-NO'])).toBe('no');
    expect(targetLanguage('', ['xx'])).toBe('en');
    expect(targetLanguage('ja', ['de'])).toBe('ja');
  });

  it('reads Google’s answer as text', () => {
    expect(readTranslation([[['Hello ', 'Hallo ', null], ['world', 'Welt', null]], null, 'de'])).toEqual({ text: 'Hello world', from: 'de' });
    expect(readTranslation({ nope: 1 })).toBeNull();
    expect(readTranslation([[['', '']], null, 'de'])).toBeNull();
    expect(languageName('de')).toBe('German');
  });

  it('sends the words without emotes or pictures', () => {
    const body = document.createElement('span');
    body.innerHTML = '<span class="text-fragment">hola </span><span class="cyextv-emote" data-text="KEKW"><img alt="KEKW"></span><span class="text-fragment"> amigos</span><img alt="Kappa">';
    expect(wordsOf(body)).toBe('hola amigos');
  });

  it('the action row: one button per action, keyboard reachable, removable', () => {
    const line = document.createElement('div');
    const run = vi.fn();
    const b = addAction(line, { id: 'translate', label: 'Translate', icon: 'M0 0', run });
    expect(addAction(line, { id: 'translate', label: 'Translate', icon: 'M0 0', run })).toBe(b);
    expect(b.tagName).toBe('BUTTON');
    expect(b.getAttribute('aria-label')).toBe('Translate');
    b.click();
    expect(run).toHaveBeenCalledOnce();
    document.body.append(line);
    removeActions(document, 'translate');
    expect(line.querySelector('.cyextv-actions')).toBeNull();
    line.remove();
  });
});

describe('optional permissions', () => {
  it('only the picked source’s hosts', () => {
    expect(needsFor('links.enabled', settings({ links: { enabled: true, resolver: 'chatterino' } })).origins).toEqual(['https://braize.pajlada.com/*']);
    expect(needsFor('links.resolver', settings({ links: { enabled: true, resolver: 'cyex' } })).origins).toEqual(['https://embed.cyex.app/*', 'https://braize.pajlada.com/*']);
    expect(needsFor('history.enabled', settings({ history: { enabled: true, fromLogs: false } })).origins).toEqual(['https://recent-messages.zneix.eu/*']);
    expect(needsFor('history.fromLogs', settings({ history: { enabled: true, fromLogs: true } })).origins).toContain('https://logs.cyex.app/*');
    expect(needsFor('notify.live', settings({ notify: { live: true } })).permissions).toEqual(['notifications']);
    expect(allNeeds(DEFAULTS)).toEqual({ permissions: [], origins: ['https://recent-messages.zneix.eu/*'] });
    expect(allNeeds(settings({ history:{enabled:false}, chat: { usercardLogs: 'twitch', usercardNames: false } }))).toEqual({ permissions: [], origins: [] });
  });

  it('gives back what nothing switched on needs', () => {
    const s = settings({ history: {enabled:false}, notify: { live: true }, links: { enabled: true, resolver: 'chatterino' }, chat: { usercardLogs: 'off', usercardNames: false } });
    expect(unused(s)).toEqual({
      origins: [
        'https://recent-messages.zneix.eu/*',
        'https://logs.cyex.app/*',
        'https://embed.cyex.app/*',
        'https://translate.googleapis.com/*',
        // Deck tools, all off by default.
        'https://api.ivr.fi/*',
        'https://roles.tv/*',
        'https://api.ffzap.com/*',
        'https://raw.githubusercontent.com/*',
        'https://flxrs.com/*',
        'https://chatterinohomies.com/*',
        'https://itzalex.github.io/*',
        'https://satorino.satos.cc/*',
      ],
    });
    expect(unused(settings({ notify: { mentions: true } })).permissions).toBeUndefined();
  });

  it('match the manifest, and every permission key is a real setting', () => {
    const m = manifest('chrome', '0.1.0');
    expect([...OPTIONAL_ORIGINS].sort()).toEqual([...m.optional_host_permissions].sort());
    expect([...OPTIONAL_PERMISSIONS]).toEqual(m.optional_permissions);
    for (const k of PERMISSION_KEYS) expect(getPath(DEFAULTS, k), k).not.toBeUndefined();
  });

  it('the background fetch asks optional hosts only once granted, and only on their path', async () => {
    expect(optionalOrigin('https://recent-messages.zneix.eu/api/v2/recent-messages/a')).toBe('https://recent-messages.zneix.eu/*');
    expect(optionalOrigin('https://logs.cyex.app/channel/a?json=1')).toBe('https://logs.cyex.app/*');
    expect(allowed('https://logs.cyex.app/admin')).toBe(false);
    expect(allowed('https://recent-messages.zneix.eu/other')).toBe(false);
    expect(allowed('https://translate.googleapis.com/translate_a/single?q=x')).toBe(true);
    const fetch = vi.fn(async () => new Response('{"messages":[]}', { status: 200 })) as unknown as typeof globalThis.fetch;
    const no = createFetcher(fetch, Date.now, 5000, async () => false);
    expect(await no({ url: 'https://recent-messages.zneix.eu/api/v2/recent-messages/a' })).toEqual({ ok: false, status: 0, error: 'no_permission' });
    expect(fetch).not.toHaveBeenCalled();
    const yes = createFetcher(fetch, Date.now, 5000, async () => true);
    expect(await yes({ url: 'https://recent-messages.zneix.eu/api/v2/recent-messages/a' })).toEqual({ ok: true, data: { messages: [] } });
  });
});

describe('settings', () => {
  it('prefer recent history and leave log access optional', () => {
    expect(DEFAULTS.history).toEqual({ enabled: true, lines: 500, fromLogs: false });
    expect(DEFAULTS.links).toEqual({ enabled: false, thumbnails: 'medium', resolver: 'cyex' });
    expect(DEFAULTS.notify).toEqual({ mentions: false, onlyUnfocused: true, live: false });
    expect(DEFAULTS.translate).toEqual({ enabled: false, to: '' });
  });

  it('merge checks every value', () => {
    const m = merge({ history: { enabled: 'yes', lines: 5000, fromLogs: 0 }, links: { enabled: true, thumbnails: 'huge', resolver: 'evil' }, notify: { live: 1 }, translate: { enabled: true, to: 'xx' } });
    expect(m.history).toEqual({ enabled: true, lines: HISTORY_MAX, fromLogs: false });
    expect(m.links).toEqual({ enabled: true, thumbnails: 'medium', resolver: 'cyex' });
    expect(m.notify.live).toBe(false);
    expect(m.translate).toEqual({ enabled: true, to: '' });
    expect(merge({ history: { lines: -3 } }).history.lines).toBe(50);
    expect(merge({ links: { resolver: 'chatterino' } }).links.resolver).toBe('chatterino');
  });

  it('settings-page items point at real settings', () => {
    const items = [HISTORY_SECTION, LINKS_SECTION, TRANSLATE_SECTION, ...NOTIFY_SECTIONS].flatMap((s) => s.items);
    for (const i of items) if ('key' in i) expect(getPath(DEFAULTS, i.key), i.key).not.toBeUndefined();
  });
});

describe('inside the app', () => {
  it('history lines get drawn like any line but are never news: no notification, no mentions list', async () => {
    const { App } = await import('../src/content/app');
    const { highlights } = await import('../src/features/highlights/highlights');
    const sent: unknown[] = [];
    const stored: Record<string, unknown> = {};
    const local = { get: async (k: string) => ({ [k]: stored[k] }), set: async (o: Record<string, unknown>) => void Object.assign(stored, o) } as unknown as ExtStorageArea;
    const s = settings({ notify: { mentions: true, onlyUnfocused: false } });
    const site = { ...twitch, self: () => 'me' };
    let t = 100_000;
    const app = new App({ site, fetch: (async () => ({})) as never, settings: s, sockets: null, local, features: [highlights()], send: async (m) => void sent.push(m), now: () => t });
    (app as unknown as { channel: unknown }).channel = { platform: 'twitch', id: '1', login: 'lumen_fox' };
    (app as unknown as { startFeatures(): void }).startFeatures();
    const old = lineElement(document, toLine(parseIrc('@user-id=7 :pip!pip@pip PRIVMSG #lumen_fox :hey @me from before')!)!, 'strike')!;
    document.body.append(old);
    app.process(old);
    expect(old.dataset.cyextvHl).toBe('mention');
    expect(sent).toEqual([]);
    // A live one does notify.
    document.body.insertAdjacentHTML('beforeend', '<div data-a-target="chat-line-message" data-a-user="pip"><span class="chat-line__username"><span class="chat-author__display-name">pip</span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">hey @me now</span></span></div>');
    t += 5000;
    app.process(document.body.lastElementChild!);
    expect(sent).toEqual([{ type: 'notify', request: { kind: 'mention', platform: 'twitch', channel: 'lumen_fox', login: 'pip', text: 'hey @me now' } }]);
    app.stop();
    await new Promise((r) => setTimeout(r, 1100));
    expect(JSON.stringify(stored.mentions ?? [])).not.toContain('from before');
    document.body.innerHTML = '';
  });
});
