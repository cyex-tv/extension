// @vitest-environment jsdom
// With a full list Kick makes all its rows (about 36) anew for every message: each goes through
// everything again, before the browser paints and with as little work as possible.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/content/app';
import { tagKickLine } from '../src/main/react';
import { DEFAULTS } from '../src/settings';
import { kick } from '../src/sites/kick';
import { KICK_LIVE, kickLiveList } from './site-fixtures';

const ROWS = 36;
const row = (text: string, i = 0) => KICK_LIVE.plain.replace('no badges here', text).replace(/data-index="\d+"/, `data-index="${i}"`);
const list = () => document.querySelector('#chatroom-messages')!;
const first = () => list().querySelector('[data-index]')!;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('rows Kick makes anew', () => {
  it('all have their emotes in the same frame', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'performance', 'Date'] });
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    document.body.innerHTML = kickLiveList([]);
    const app = new App({ site: kick, fetch: async () => ({}), settings: DEFAULTS, sockets: null, features: [] });
    app.index.setSets([{ provider: '7tv', scope: 'global', setId: 'g', emotes: [{ id: '1', name: 'KEKW', provider: '7tv', animated: false, images: [{ url: 'https://cdn.7tv.app/emote/1/1x.webp', width: 32, height: 32, scale: 1 }] }] } as never]);
    app.start();
    await vi.advanceTimersByTimeAsync(100);
    for (let k = 0; k < 2; k++) {
      list().firstElementChild!.innerHTML = Array.from({ length: ROWS }, (_, i) => row(`so good KEKW ${i}`, 200 + i)).join('');
      // One frame, and not the next.
      await vi.advanceTimersByTimeAsync(20);
      expect(list().querySelectorAll('.cyextv-emote')).toHaveLength(ROWS);
    }
    app.stop();
  });

  it('are read from Kick in one walk up their props', () => {
    document.body.innerHTML = kickLiveList([row('good evening')]);
    const message = { id: 'm-1', created_at: '2026-12-23T20:00:00Z', sender: { id: 7, identity: { badges: [{ type: 'moderator' }] } }, ui_metadata: { deleted: 'x' } };
    let reads = 0;
    Object.defineProperty(first().querySelector('button[title]')!, '__reactFiber$t', {
      enumerable: true,
      get: () => (reads++, { memoizedProps: { className: 'x' }, return: { memoizedProps: { message }, return: null } }),
    });
    expect(tagKickLine(first())).toBe(true);
    expect(reads).toBe(1);
    const at = Date.parse(message.created_at);
    expect(['uid', 'sent', 'badges', 'removed'].map((a) => first().getAttribute(`data-cyextv-${a}`))).toEqual(['7', `${at} m-1`, 'moderator', '']);
  });

  it('are searched for the name and the text once, and again when Kick replaces them', () => {
    document.body.innerHTML = kickLiveList([row('good evening')]);
    const line = first();
    const query = [vi.spyOn(line, 'querySelector'), vi.spyOn(line, 'querySelectorAll')];
    for (let i = 0; i < 5; i++) {
      expect(kick.login(line)).toBe('viewer2');
      expect(kick.body(line)!.textContent).toBe('good evening');
    }
    expect(query.reduce((n, q) => n + q.mock.calls.length, 0)).toBe(2);
    line.innerHTML = line.innerHTML.replaceAll('viewer2', 'Nora').replace('good evening', 'new words');
    expect(kick.login(line)).toBe('nora');
    expect(kick.nameElement(line)).toBe(line.querySelector('button[title]'));
    expect(kick.body(line)!.textContent).toBe('new words');
  });
});
