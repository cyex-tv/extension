// @vitest-environment jsdom
// Lines and names that change after they were drawn: by the site, by a restart, by a paint that goes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { textOf } from '../src/chat/render';
import { App } from '../src/content/app';
import { Store } from '../src/features/composer/store';
import type { Emote } from '../src/providers/types';
import { DEFAULTS, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import { siteToast } from '../src/ui/site-toast';

const HYDRA = { id: '1', name: 'Hydra', provider: '7tv', animated: false, zeroWidth: false, images: [{ url: 'https://cdn.7tv.app/emote/1/1x.webp', scale: 1, width: 28, height: 28 }] } as unknown as Emote;

type Inside = Pick<App, 'start' | 'stop' | 'syncChannel'> & {
  globals: Map<string, unknown>; rebuild(): void; setsArrived(): void; paintFor(id: string): unknown; applyPaint(line: Element, id: string): void;
};
function chat(settings = DEFAULTS, extra: Record<string, unknown> = {}) {
  document.body.innerHTML = '<div class="chat-scrollable-area__message-container"><div class="chat-line__message" data-a-target="chat-line-message" data-cyextv-uid="5"><span class="chat-line__username"><span class="chat-author__display-name" style="color: rgb(200, 100, 50)">Nora</span></span><span data-a-target="chat-line-message-body">hey Hydra you</span></div></div>';
  const app = new App({ doc: document, settings, site: twitch, fetch: async () => null, sockets: null, ...extra } as never) as unknown as Inside;
  return { app, line: document.querySelector('.chat-line__message')!, body: document.querySelector('[data-a-target="chat-line-message-body"]')!, name: document.querySelector<HTMLElement>('.chat-author__display-name')! };
}
const hydra = (app: Inside) => {
  app.globals.set('7tv', { provider: '7tv', scope: 'global', emotes: [HYDRA] });
  app.rebuild();
};
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
afterEach(() => vi.useRealTimers());

describe('a line that changes', () => {
  it('keeps a highlighted word that became an emote when the extension stops', async () => {
    const s = merge({ chat: { highlights: [{ pattern: 'Hydra', regex: false, wholeWord: true, matchCase: false, color: '#ff0000', sound: false, wordsOnly: true }] } } as never);
    const { app, body } = chat(s);
    app.start();
    await vi.waitFor(() => expect(body.querySelector('mark')).not.toBeNull());
    app.globals.set('7tv', { provider: '7tv', scope: 'global', emotes: [HYDRA] });
    app.setsArrived();
    await vi.waitFor(() => expect(body.querySelector('mark .cyextv-emote')).not.toBeNull());
    app.stop({ restoreText: true });
    expect(body.textContent).toBe('hey Hydra you');
  });

  it('follows the site when it empties, moves or rewrites its words', async () => {
    const s = merge({ chat: { cleanInvisible: true } } as never);
    const { app, body } = chat(s);
    hydra(app);
    app.start();
    await vi.waitFor(() => expect(body.querySelector('.cyextv-emote')).not.toBeNull());
    const node = body.firstChild as Text;
    body.insertBefore(node, null);
    await settle();
    expect(textOf(body)).toBe('hey Hydra you');
    node.nodeValue = '';
    await settle();
    expect(body.childNodes).toHaveLength(1);
    expect(textOf(body)).toBe('');
    node.nodeValue = 'no\u{200B} Hydra';
    await settle();
    expect(textOf(body)).toBe('no Hydra');
    expect(body.querySelectorAll('.cyextv-emote')).toHaveLength(1);
    app.stop();
  });
});

describe('new words from the site', () => {
  const rule = { chat: { ignores: [{ pattern: 'secret', regex: false, matchCase: false, hide: false, swap: 'xxx' }] } };
  const spied = (app: Inside) => vi.spyOn(app as unknown as { process(line: Element): void }, 'process');
  async function started(text: string, settings = merge(rule as never)) {
    const { app, line, body } = chat(settings);
    body.textContent = text;
    hydra(app);
    app.start();
    await settle(200);
    return { app, line, body };
  }

  it('are drawn in a line that had nothing of ours', async () => {
    const { app, body } = await started('hello there');
    const seen = spied(app);
    body.firstChild!.nodeValue = 'now Hydra secret @nora';
    await settle(200);
    expect(textOf(body)).toBe('now Hydra xxx @nora');
    expect(body.querySelectorAll('.cyextv-emote')).toHaveLength(1);
    expect(body.querySelectorAll('[data-cyextv-at]')).toHaveLength(1);
    await settle(200);
    expect(seen).toHaveBeenCalledTimes(1);
    app.stop();
  });

  it('are ignored and drawn when they come through the parent', async () => {
    const { app, body } = await started('hi Hydra secret');
    for (const [sent, shown] of [['new secret Hydra', 'new xxx Hydra'], ['plain', 'plain'], ['secret Hydra again', 'xxx Hydra again']] as const) {
      const seen = spied(app);
      body.textContent = sent;
      await settle(200);
      expect(textOf(body)).toBe(shown);
      expect(body.querySelectorAll('.cyextv-emote')).toHaveLength(sent.includes('Hydra') ? 1 : 0);
      expect(seen).toHaveBeenCalledTimes(1);
      seen.mockRestore();
    }
    app.stop();
  });

  it('are not our own writes, nor text outside the message', async () => {
    const { app, line, body } = await started('a secret Hydra');
    line.insertAdjacentHTML('beforeend', '<span class="clock">1</span>');
    await settle(200);
    const seen = spied(app);
    line.querySelector('.clock')!.firstChild!.nodeValue = '2';
    line.querySelector('.clock')!.textContent = '3';
    line.querySelector('.chat-author__display-name')!.firstChild!.nodeValue = 'Nora2';
    await settle(200);
    expect(seen).not.toHaveBeenCalled();
    expect(textOf(body)).toBe('a xxx Hydra');
    app.stop();
  });

  it('keeps the words when your name becomes known and lines are judged again', async () => {
    const s = merge({ chat: { ...rule.chat, highlights: [{ pattern: 'word', regex: false, wholeWord: true, matchCase: false, color: '#ff0000', sound: false, wordsOnly: true }] } } as never);
    const { app, body } = await started('a secret Hydra word', s);
    document.documentElement.setAttribute('data-cyextv-self', 'me');
    await settle(200);
    expect(textOf(body)).toBe('a xxx Hydra word');
    expect(body.querySelectorAll('mark')).toHaveLength(1);
    expect(body.querySelectorAll('.cyextv-emote')).toHaveLength(1);
    document.documentElement.removeAttribute('data-cyextv-self');
    app.stop();
  });
});

it('gives a name its own colour back when its paint goes', () => {
  const { app, line, name } = chat();
  let paint: unknown = { id: 'p', name: 'P', source: '7TV', css: { backgroundImage: 'linear-gradient(red, blue), linear-gradient(currentColor, currentColor)', backgroundSize: 'cover', backgroundRepeat: '', filter: '' } };
  app.paintFor = () => paint;
  app.applyPaint(line, '5');
  expect(name.style.color).toBe('rgb(200, 100, 50)');
  paint = { id: 'q', name: 'Q', source: '7TV', css: { backgroundImage: '', color: 'rgb(1, 2, 3)', filter: '' } };
  app.applyPaint(line, '5');
  expect(name.style.color).toBe('rgb(1, 2, 3)');
  paint = null;
  app.applyPaint(line, '5');
  expect(name.style.color).toBe('rgb(200, 100, 50)');
  expect(name.style.backgroundImage).toBe('');
});

it('gives a name back the readable colour it was shown in', async () => {
  const { app, line, name } = chat();
  document.body.style.backgroundColor = 'rgb(24, 24, 27)';
  name.style.color = 'rgb(0, 0, 120)';
  app.start();
  await vi.waitFor(() => expect(name.dataset.cyextvReadable).toBe('rgb(0, 0, 120)'));
  const shown = name.style.color;
  let paint: unknown = { id: 'p', name: 'P', source: '7TV', css: { backgroundImage: 'linear-gradient(red, blue), linear-gradient(currentColor, currentColor)', backgroundSize: 'cover', backgroundRepeat: '', filter: '' } };
  app.paintFor = () => paint;
  app.applyPaint(line, '5');
  expect(name.style.color).toBe(shown);
  paint = null;
  app.applyPaint(line, '5');
  expect(name.style.color).toBe(shown);
  paint = { id: 'q', name: 'Q', source: '7TV', css: { backgroundImage: '', color: 'rgb(1, 2, 3)', filter: '' } };
  app.applyPaint(line, '5');
  app.stop({ restoreText: true });
  expect(name.style.color).toBe('rgb(0, 0, 120)');
});

it('shows what Undo did in the toast it was pressed in', () => {
  document.body.innerHTML = '';
  siteToast(document, 'mod', 'Banned x', { ms: 5000, action: { label: 'Undo', run: () => siteToast(document, 'mod', 'Unbanned x', { ms: 5000 }) } });
  document.querySelector<HTMLButtonElement>('.cyextv-toast button')!.click();
  expect(document.querySelector('.cyextv-toast')?.textContent).toBe('Unbanned x');
});

it('asks again soon for the next channel after a long outage', async () => {
  vi.useFakeTimers();
  let ch = { platform: 'twitch', id: '1', login: 'a' };
  const at: number[] = [];
  const t0 = Date.now();
  const { app } = chat(DEFAULTS, {
    now: () => Date.now(),
    site: { ...twitch, channel: async () => ch },
    fetch: async (url: string) => {
      if (url.includes('7tv.io') && url.includes('/users/') && ch.id === '2') at.push((Date.now() - t0) / 1000);
      throw new Error('down');
    },
  });
  app.start();
  await vi.advanceTimersByTimeAsync(400_000);
  ch = { platform: 'twitch', id: '2', login: 'b' };
  await app.syncChannel();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(at.length).toBeGreaterThanOrEqual(2);
  expect(at[1]! - at[0]!).toBeLessThan(7);
  app.stop();
});

it('writes a favorite whose first save failed with the next one', async () => {
  const data: Record<string, unknown> = {};
  let full = true;
  const store = new Store({ get: async () => structuredClone(data), set: async (v: object) => { if (full) throw new Error('quota'); Object.assign(data, structuredClone(v)); } } as never);
  await store.ready;
  store.toggleFavorite('a');
  store.bump('a');
  await settle();
  full = false;
  store.toggleFavorite('b');
  await settle();
  expect(store.favorites).toEqual(['a', 'b']);
  expect(Object.values(data)).toEqual([['a', 'b'], { a: 1 }]);
});
